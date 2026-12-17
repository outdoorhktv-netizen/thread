(() => {
  const links = [
    { group: "總覽", items: [["/", "總覽 Dashboard"], ["/agency.html", "Agency 總覽"]] },
    { group: "客戶及品牌", items: [["/#clients", "客戶資料管理"], ["/client-operations.html", "客戶營運安全"], ["/client-offboarding.html", "客戶結束服務"], ["/brands.html", "品牌管理"], ["/brand-report.html", "品牌成效報告"]] },
    { group: "Threads 工作台", items: [["/accounts.html", "Threads 帳戶"], ["/posts.html", "貼文管理"], ["/bulk-import.html", "批量匯入草稿"], ["/schedule.html", "發布日曆"]] },
    { group: "數據分析", items: [["/analytics.html", "發布成效分析"], ["/performance.html", "成效追蹤"]] }
  ];
  const current = location.pathname || "/";
  const style = document.createElement("style");
  style.textContent = `
    .layout{grid-template-columns:1fr!important}.layout>aside{display:none!important}
    .td-global-nav{position:sticky;top:0;z-index:1000;background:rgba(11,16,32,.97);backdrop-filter:blur(14px);border-bottom:1px solid #27334a;color:#eef3ff;font:14px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
    .td-nav-inner{max-width:1600px;margin:auto;padding:10px clamp(14px,3vw,32px);display:flex;align-items:center;gap:18px}
    .td-nav-brand{display:flex;align-items:center;gap:9px;color:#eef3ff;text-decoration:none;font-weight:800;white-space:nowrap}
    .td-nav-logo{width:30px;height:30px;border-radius:10px;background:linear-gradient(145deg,#b2a7ff,#6b62d9);display:grid;place-items:center;color:#11152a;font-weight:900}
    .td-nav-links{display:flex;align-items:center;gap:7px;flex-wrap:wrap}
    .td-nav-links a,.td-nav-group>summary{display:block;color:#b9c5da;text-decoration:none;padding:8px 11px;border-radius:8px;font-size:12px;cursor:pointer;list-style:none;white-space:nowrap}
    .td-nav-group>summary::-webkit-details-marker{display:none}.td-nav-group>summary:after{content:"⌄";margin-left:7px;color:#a69aff}
    .td-nav-group{position:relative}.td-nav-group[open]>summary,.td-nav-links a:hover,.td-nav-group>summary:hover{background:#202943;color:#fff}
    .td-nav-menu{position:absolute;top:calc(100% + 7px);left:0;min-width:190px;padding:7px;background:#121a2b;border:1px solid #35415a;border-radius:11px;box-shadow:0 16px 40px #0008;display:grid;gap:3px}
    .td-nav-menu a[aria-current="page"],.td-nav-links>a[aria-current="page"]{background:#282b4b;color:#fff}
    .td-nav-menu a:hover{background:#202943;color:#fff}.td-nav-spacer{flex:1}
    .td-nav-mobile{display:none;border:1px solid #35415a;border-radius:8px;background:#182238;color:#eef3ff;padding:8px 11px}
    @media(max-width:900px){.td-nav-inner{flex-wrap:wrap;gap:10px}.td-nav-spacer{flex:1}.td-nav-mobile{display:block}.td-nav-links{display:none;width:100%;padding-top:7px;border-top:1px solid #27334a}.td-nav-links.td-open{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}.td-nav-group{min-width:0}.td-nav-group>summary{white-space:normal}.td-nav-menu{position:static;min-width:0;box-shadow:none;margin:3px 0 7px}.td-nav-menu a{white-space:normal}}
    @media(max-width:420px){.td-nav-links.td-open{grid-template-columns:1fr}}
  `;
  document.head.appendChild(style);
  const shell=document.createElement("header");shell.className="td-global-nav";
  const inner=document.createElement("div");inner.className="td-nav-inner";
  const brand=document.createElement("a");brand.className="td-nav-brand";brand.href="/";brand.innerHTML='<span class="td-nav-logo">T</span><span>Threads Desk</span>';
  const toggle=document.createElement("button");toggle.className="td-nav-mobile";toggle.type="button";toggle.textContent="功能導航 ☰";toggle.setAttribute("aria-expanded","false");toggle.setAttribute("aria-label","開啟或收起功能導航");
  const spacer=document.createElement("span");spacer.className="td-nav-spacer";
  const nav=document.createElement("nav");nav.className="td-nav-links";nav.setAttribute("aria-label","主要功能導航");
  links.forEach(group=>{const details=document.createElement("details");details.className="td-nav-group";const summary=document.createElement("summary");summary.textContent=group.group;const menu=document.createElement("div");menu.className="td-nav-menu";let active=false;group.items.forEach(([href,label])=>{const a=document.createElement("a");a.href=href;a.textContent=label;if(current===href||(href!=="/"&&current.endsWith(href))){a.setAttribute("aria-current","page");active=true;}menu.appendChild(a);});details.append(summary,menu);if(active)details.open=true;nav.appendChild(details);});
  toggle.addEventListener("click",()=>{const open=nav.classList.toggle("td-open");toggle.setAttribute("aria-expanded",String(open));toggle.textContent=open?"收起導航 ×":"功能導航 ☰";});
  inner.append(brand,spacer,toggle,nav);shell.appendChild(inner);document.body.insertBefore(shell,document.body.firstChild);
})();