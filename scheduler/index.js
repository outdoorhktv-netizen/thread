function decode(v){const n=String(v||"").replace(/-/g,"+").replace(/_/g,"/");return Uint8Array.from(atob(n+"=".repeat((4-n.length%4)%4)),c=>c.charCodeAt(0))}
async function tokenFor(v,e){const p=String(v||"").split(".");if(p.length!==3||p[0]!=="v1")throw Error("bad_token");const raw=decode(e.THREADS_TOKEN_ENCRYPTION_KEY);if(raw.length!==32)throw Error("bad_key");const k=await crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["decrypt"]);return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:decode(p[1])},k,decode(p[2])))}
function scope(v){try{return JSON.parse(v||"[]").includes("threads_content_publish")}catch{return String(v||"").split(/[ ,]+/).includes("threads_content_publish")}}
async function log(db,id,outcome,msg){await db.prepare("INSERT INTO publish_logs(post_id,outcome,response_summary) VALUES(?,?,?)").bind(id,outcome,String(msg||"").slice(0,500)).run()}
async function fail(db,id,msg){await db.prepare("UPDATE posts SET status='failed',last_error=?,updated_at=datetime('now') WHERE id=? AND status IN ('scheduled','publishing')").bind(String(msg||"排程發布失敗").slice(0,500),id).run();await log(db,id,"error",msg)}
async function failPublishRejection(db,id,msg){await db.prepare("UPDATE posts SET status='failed',media_json=NULL,last_error=?,updated_at=datetime('now') WHERE id=? AND status='publishing'").bind(String(msg||"Threads 明確拒絕發布").slice(0,500),id).run();await log(db,id,"error",msg)}
async function process(db,r,e){
 if(r.client_status!=="active")return;
 if(r.connection_status!=="connected"||!r.threads_user_id){await fail(db,r.id,"Threads 帳戶已斷線");return}
 if(!scope(r.granted_scopes)){await fail(db,r.id,"缺少 threads_content_publish 權限");return}
 let token;try{token=await tokenFor(r.access_token_encrypted,e)}catch{await fail(db,r.id,"Token 解密失敗，請重新連接帳戶");return}
 let m=null;try{m=r.media_json?JSON.parse(r.media_json):null}catch{}
 if(!m?.container_id){
  if(m?.scheduler_lock&&Date.now()-Date.parse(m.locked_at||"")<300000)return;
  const lock=JSON.stringify({scheduler_lock:true,locked_at:new Date().toISOString()});
  const c=await db.prepare("UPDATE posts SET media_json=?,updated_at=datetime('now') WHERE id=? AND status='scheduled' AND (media_json IS NULL OR media_json=?) AND EXISTS (SELECT 1 FROM clients c WHERE c.id=posts.client_id AND c.status='active')").bind(lock,r.id,r.media_json).run();if(!c.meta?.changes)return;
  let res,data;try{res=await fetch("https://graph.threads.com/v1.0/"+encodeURIComponent(r.threads_user_id)+"/threads",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({media_type:"TEXT",text:r.post_text,access_token:token})});data=await res.json()}catch{await fail(db,r.id,"無法連接 Threads API");return}
  if(!res.ok||!data?.id){await fail(db,r.id,data?.error?.message||"建立 Threads 容器失敗");return}
  const created=JSON.stringify({container_id:String(data.id),container_created_at:new Date().toISOString()});
  await db.prepare("UPDATE posts SET media_json=?,last_error=NULL,updated_at=datetime('now') WHERE id=? AND status='scheduled' AND media_json=?").bind(created,r.id,lock).run();await log(db,r.id,"started","Scheduler created media container");return
 }
 const ready=Date.parse(m.container_created_at||"")+30000;if(!Number.isFinite(ready)||Date.now()<ready)return;
 const c=await db.prepare("UPDATE posts SET status='publishing',updated_at=datetime('now') WHERE id=? AND status='scheduled' AND media_json=? AND EXISTS (SELECT 1 FROM clients c WHERE c.id=posts.client_id AND c.status='active')").bind(r.id,r.media_json).run();if(!c.meta?.changes)return;
 let res,data;try{res=await fetch("https://graph.threads.com/v1.0/"+encodeURIComponent(r.threads_user_id)+"/threads_publish",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({creation_id:String(m.container_id),access_token:token})});data=await res.json()}catch{const msg="發布結果未能確認：Threads API 連線中斷。請先到 Threads 帳戶核實，勿直接重試。";await db.prepare("UPDATE posts SET last_error=?,updated_at=datetime('now') WHERE id=? AND status='publishing'").bind(msg,r.id).run();await log(db,r.id,"error",msg);return}
 if(!res.ok){
  const message=data?.error?.message||"Threads 拒絕發布";
  if(res.status===408||res.status>=500){const detail="Meta 回應 HTTP "+res.status+"；伺服器錯誤或逾時不能證明貼文沒有發布。請先到 Threads 帳戶核實，勿直接重試。";await db.prepare("UPDATE posts SET last_error=?,updated_at=datetime('now') WHERE id=? AND status='publishing'").bind(detail,r.id).run();await log(db,r.id,"error","Publish outcome unknown (HTTP "+res.status+"); manual verification required.");return}
  await failPublishRejection(db,r.id,message);return
 }
 if(!data?.id){const msg="Threads 回應未包含貼文 ID，發布結果未能確認。請先到 Threads 帳戶核實，勿直接重試。";await db.prepare("UPDATE posts SET last_error=?,updated_at=datetime('now') WHERE id=? AND status='publishing'").bind(msg,r.id).run();await log(db,r.id,"error",msg);return}
 await db.prepare("UPDATE posts SET status='published',remote_post_id=?,published_at=datetime('now'),last_error=NULL,updated_at=datetime('now') WHERE id=? AND status='publishing'").bind(String(data.id),r.id).run();await log(db,r.id,"success","Scheduler published post "+String(data.id))
}

async function captureSnapshots(e){
 const slotDate=new Date();slotDate.setUTCHours(Math.floor(slotDate.getUTCHours()/6)*6,0,0,0);
 const capturedAt=slotDate.toISOString().slice(0,19).replace("T"," ");
 const accounts=await e.DB.prepare("SELECT id,threads_user_id,access_token_encrypted FROM threads_accounts WHERE connection_status='connected' AND threads_user_id IS NOT NULL AND access_token_encrypted IS NOT NULL AND (granted_scopes LIKE '%threads_manage_insights%')").all();
 for(const account of accounts.results||[]){
  let token;try{token=await tokenFor(account.access_token_encrypted,e)}catch{continue}
  const posts=await e.DB.prepare("SELECT id,remote_post_id FROM posts WHERE threads_account_id=? AND status='published' AND remote_post_id IS NOT NULL ORDER BY published_at DESC LIMIT 50").bind(account.id).all();
  for(const post of posts.results||[]){
   try{
    const u=new URL("https://graph.threads.com/v1.0/"+encodeURIComponent(post.remote_post_id)+"/insights");
    u.searchParams.set("metric","views,likes,replies,reposts,quotes,shares");u.searchParams.set("access_token",token);
    const response=await fetch(u.toString());const payload=await response.json();
    if(!response.ok||!Array.isArray(payload?.data))continue;
    const values=Object.fromEntries(["views","likes","replies","reposts","quotes","shares"].map(k=>{
     const item=payload.data.find(x=>x.name===k);const n=Number(item?.values?.[0]?.value??item?.total_value?.value);
     return [k,Number.isFinite(n)?n:null];
    }));
    await e.DB.prepare(`INSERT INTO post_insight_snapshots
     (post_id,threads_account_id,remote_post_id,captured_at,views,likes,replies,reposts,quotes,shares)
     VALUES(?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(post_id,captured_at) DO UPDATE SET
     views=excluded.views,likes=excluded.likes,replies=excluded.replies,
     reposts=excluded.reposts,quotes=excluded.quotes,shares=excluded.shares`)
     .bind(post.id,account.id,post.remote_post_id,capturedAt,values.views,values.likes,values.replies,values.reposts,values.quotes,values.shares).run();
   }catch{}
  }
 }
}

async function run(e){
 const q=await e.DB.prepare("SELECT p.id,p.post_text,p.status,p.media_json,a.threads_user_id,a.access_token_encrypted,a.granted_scopes,a.connection_status,c.status AS client_status FROM posts p JOIN threads_accounts a ON a.id=p.threads_account_id AND a.client_id=p.client_id JOIN clients c ON c.id=p.client_id WHERE p.status='scheduled' AND p.scheduled_at<=datetime('now') AND c.status='active' AND (c.backlog_hold_before IS NULL OR datetime(p.scheduled_at) > datetime(c.backlog_hold_before)) ORDER BY p.scheduled_at LIMIT 10").all();
 for(const r of q.results||[]){try{await process(e.DB,r,e)}catch(err){const current=await e.DB.prepare("SELECT status FROM posts WHERE id=?").bind(r.id).first();if(current?.status==="publishing"){const msg="發布程序中斷，結果未能確認。請先到 Threads 帳戶核實，勿直接重試。";await e.DB.prepare("UPDATE posts SET last_error=?,updated_at=datetime('now') WHERE id=? AND status='publishing'").bind(msg,r.id).run();await log(e.DB,r.id,"error",msg)}else{await fail(e.DB,r.id,err?.message||"Scheduler error")}}}
}
export default {async scheduled(event,env,ctx){ctx.waitUntil(event.cron==="0 */6 * * *"?captureSnapshots(env):run(env))},async fetch(){return new Response("Threads Desk Scheduler is running.")}}
