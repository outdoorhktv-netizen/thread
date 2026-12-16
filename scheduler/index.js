function decode(v){const n=String(v||"").replace(/-/g,"+").replace(/_/g,"/");return Uint8Array.from(atob(n+"=".repeat((4-n.length%4)%4)),c=>c.charCodeAt(0))}
async function tokenFor(v,e){const p=String(v||"").split(".");if(p.length!==3||p[0]!=="v1")throw Error("bad_token");const raw=decode(e.THREADS_TOKEN_ENCRYPTION_KEY);if(raw.length!==32)throw Error("bad_key");const k=await crypto.subtle.importKey("raw",raw,{name:"AES-GCM"},false,["decrypt"]);return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:decode(p[1])},k,decode(p[2])))}
function scope(v){try{return JSON.parse(v||"[]").includes("threads_content_publish")}catch{return String(v||"").split(/[ ,]+/).includes("threads_content_publish")}}
async function log(db,id,outcome,msg){await db.prepare("INSERT INTO publish_logs(post_id,outcome,response_summary) VALUES(?,?,?)").bind(id,outcome,String(msg||"").slice(0,500)).run()}
async function fail(db,id,msg){await db.prepare("UPDATE posts SET status='failed',last_error=?,updated_at=datetime('now') WHERE id=? AND status IN ('scheduled','publishing')").bind(String(msg||"排程發布失敗").slice(0,500),id).run();await log(db,id,"error",msg)}
async function process(db,r,e){
 if(r.connection_status!=="connected"||!r.threads_user_id){await fail(db,r.id,"Threads 帳戶已斷線");return}
 if(!scope(r.granted_scopes)){await fail(db,r.id,"缺少 threads_content_publish 權限");return}
 let token;try{token=await tokenFor(r.access_token_encrypted,e)}catch{await fail(db,r.id,"Token 解密失敗，請重新連接帳戶");return}
 let m=null;try{m=r.media_json?JSON.parse(r.media_json):null}catch{}
 if(!m?.container_id){
  if(m?.scheduler_lock&&Date.now()-Date.parse(m.locked_at||"")<300000)return;
  const lock=JSON.stringify({scheduler_lock:true,locked_at:new Date().toISOString()});
  const c=await db.prepare("UPDATE posts SET media_json=?,updated_at=datetime('now') WHERE id=? AND status='scheduled' AND (media_json IS NULL OR media_json=?)").bind(lock,r.id,r.media_json).run();if(!c.meta?.changes)return;
  let res,data;try{res=await fetch("https://graph.threads.com/v1.0/"+encodeURIComponent(r.threads_user_id)+"/threads",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({media_type:"TEXT",text:r.post_text,access_token:token})});data=await res.json()}catch{await fail(db,r.id,"無法連接 Threads API");return}
  if(!res.ok||!data?.id){await fail(db,r.id,data?.error?.message||"建立 Threads 容器失敗");return}
  const created=JSON.stringify({container_id:String(data.id),container_created_at:new Date().toISOString()});
  await db.prepare("UPDATE posts SET media_json=?,last_error=NULL,updated_at=datetime('now') WHERE id=? AND status='scheduled' AND media_json=?").bind(created,r.id,lock).run();await log(db,r.id,"started","Scheduler created media container");return
 }
 const ready=Date.parse(m.container_created_at||"")+30000;if(!Number.isFinite(ready)||Date.now()<ready)return;
 const c=await db.prepare("UPDATE posts SET status='publishing',updated_at=datetime('now') WHERE id=? AND status='scheduled' AND media_json=?").bind(r.id,r.media_json).run();if(!c.meta?.changes)return;
 let res,data;try{res=await fetch("https://graph.threads.com/v1.0/"+encodeURIComponent(r.threads_user_id)+"/threads_publish",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({creation_id:String(m.container_id),access_token:token})});data=await res.json()}catch{await fail(db,r.id,"發布時無法連接 Threads API");return}
 if(!res.ok||!data?.id){await fail(db,r.id,data?.error?.message||"Threads 發布失敗");return}
 await db.prepare("UPDATE posts SET status='published',remote_post_id=?,published_at=datetime('now'),last_error=NULL,updated_at=datetime('now') WHERE id=? AND status='publishing'").bind(String(data.id),r.id).run();await log(db,r.id,"success","Scheduler published post "+String(data.id))
}
async function run(e){
 const q=await e.DB.prepare("SELECT p.id,p.post_text,p.status,p.media_json,a.threads_user_id,a.access_token_encrypted,a.granted_scopes,a.connection_status FROM posts p JOIN threads_accounts a ON a.id=p.threads_account_id AND a.client_id=p.client_id JOIN clients c ON c.id=p.client_id WHERE p.status='scheduled' AND p.scheduled_at<=datetime('now') AND c.status='active' ORDER BY p.scheduled_at LIMIT 10").all();
 for(const r of q.results||[]){try{await process(e.DB,r,e)}catch(err){await fail(e.DB,r.id,err?.message||"Scheduler error")}}
}
export default {async scheduled(_event,env,ctx){ctx.waitUntil(run(env))},async fetch(){return new Response("Threads Desk Scheduler is running.")}}
