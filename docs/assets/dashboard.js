
(function(){
"use strict";
const $=id=>document.getElementById(id);
let dashboardEvents=[];
let timelineLimit=25;
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const date=s=>{if(!s)return"";const d=new Date(s);return Number.isNaN(d.valueOf())?"":new Intl.DateTimeFormat(undefined,{dateStyle:"medium",timeStyle:"short"}).format(d)};
const empty=(el,msg)=>{el.innerHTML='<li class="empty">'+esc(msg)+'</li>'};
async function get(url){const r=await fetch(url,{headers:{Accept:"application/vnd.github+json"},cache:"no-store",signal:AbortSignal.timeout(12000)});if(!r.ok)throw new Error("GitHub API returned "+r.status);return r.json()}
function listItems(el,items,kind){
 if(!items.length){empty(el,"No recent "+kind+" found.");return}
 el.innerHTML=items.map(x=>{
  const title=kind==="commits"?(x.commit?.message||"Commit").split("\n")[0]:(x.title||"Untitled");
  const url=kind==="commits"?x.html_url:x.html_url;
  const repo=x.repository?.full_name||x.repository_url?.split("/").slice(-2).join("/")||"";
  const when=kind==="commits"?(x.commit?.committer?.date||x.commit?.author?.date):(x.updated_at||x.created_at);
  const suffix=kind==="commits"?" · "+(x.sha||"").slice(0,7):" · #"+x.number+" · "+(x.state||"");
  return '<li><a href="'+esc(url)+'" target="_blank" rel="noopener noreferrer">'+esc(title)+'</a><span class="meta">'+esc(repo)+esc(suffix)+' · '+esc(date(when))+'</span></li>';
 }).join("");
}
function renderEvents(el,items,type){
 if(!items.length){empty(el,"No recent "+type.replaceAll("_"," ")+" found in the published activity window.");return}
 el.innerHTML=items.slice(0,8).map(event=>{
  const meta=event.metadata||{};
  const detail=type==="commit"?" · "+String(meta.sha||"").slice(0,7):" · #"+(meta.number||"")+" · "+(meta.action||"");
  return '<li><a href="'+esc(event.url||"#")+'" target="_blank" rel="noopener noreferrer">'+esc(event.title||"Untitled activity")+'</a><span class="meta">'+esc(event.repository)+esc(detail)+' · '+esc(date(event.occurred_at))+'</span></li>';
 }).join("");
}
function populateRepositoryFilter(events){
 const select=$("activity-repository");
 const repositories=[...new Set(events.map(event=>event.repository).filter(Boolean))].sort();
 select.innerHTML='<option value="all">All repositories</option>'+repositories.map(repo=>'<option value="'+esc(repo)+'">'+esc(repo)+'</option>').join("");
}
function renderTimeline(){
 const query=$("activity-search").value.trim().toLowerCase();
 const type=$("activity-type").value;
 const repository=$("activity-repository").value;
 const filtered=dashboardEvents.filter(event=>{
  const matchesType=type==="all"||event.type===type;
  const matchesRepo=repository==="all"||event.repository===repository;
  const matchesText=!query||(event.title+" "+event.repository+" "+event.actor).toLowerCase().includes(query);
  return matchesType&&matchesRepo&&matchesText;
 });
 const shown=filtered.slice(0,timelineLimit);
 const list=$("activity-timeline");
 if(!shown.length){list.innerHTML='<li class="empty">No activity matches these filters.</li>'}
 else list.innerHTML=shown.map(event=>'<li><time datetime="'+esc(event.occurred_at)+'">'+esc(date(event.occurred_at))+'</time><div class="event-title"><a href="'+esc(event.url||"#")+'" target="_blank" rel="noopener noreferrer">'+esc(event.title||"Untitled activity")+'</a><span class="event-meta">'+esc(event.type.replaceAll("_"," "))+' · '+esc(event.repository)+' · '+esc(event.actor||"Unknown actor")+'</span></div></li>').join("");
 $("timeline-count").textContent="Showing "+shown.length+" of "+filtered.length+" matching events";
 $("load-more").hidden=shown.length>=filtered.length;
}
async function loadDashboard(){
 const url="./data/dashboard.json";
 try{
  const response=await fetch(url+"?v="+Date.now(),{cache:"no-store",signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error("Published dashboard data returned HTTP "+response.status);
  const payload=await response.json();
  if(payload.schema_version!==1||!Array.isArray(payload.events))throw new Error("Unsupported dashboard data format");
  const events=payload.events;
  dashboardEvents=events;
  populateRepositoryFilter(events);
  renderTimeline();
  const commits=events.filter(x=>x.type==="commit");
  const prs=events.filter(x=>x.type==="pull_request");
  const issues=events.filter(x=>x.type==="issue");
  const releases=events.filter(x=>x.type==="release");
  renderEvents($("commits-list"),commits,"commit");
  renderEvents($("prs-list"),prs,"pull_request");
  renderEvents($("issues-list"),issues,"issue");
  renderEvents($("releases-list"),releases,"release");
  $("commit-count").textContent=commits.length;
  $("pr-count").textContent=prs.length;
  $("issue-count").textContent=issues.length;
  $("repo-count").textContent=(payload.by_repository||[]).length;
  const quality=payload.data_quality||{};
  const generated=new Date(payload.generated_at);
  const age=Date.now()-generated.getTime();
  const stale=quality.freshness==="stale"||quality.freshness==="unknown"||!Number.isFinite(age)||age>Number(quality.freshness_threshold_hours||36)*60*60*1000;
  const degraded=quality.status==="degraded";
  const health=degraded?" · collection degraded":stale?" · snapshot stale":" · collection healthy";
  $("sync-state").textContent=(stale?"Snapshot may be stale":degraded?"Partial collection":"Generated activity snapshot")+(quality.coverage_percent===undefined?"":" · "+quality.coverage_percent+"% coverage");
  $("updated").textContent="Snapshot generated "+date(payload.generated_at)+health;
 }catch(error){
  for(const id of ["commits-list","prs-list","issues-list","releases-list"])empty($(id),"Could not load published activity: "+error.message);
  $("sync-state").textContent="Activity snapshot unavailable";
  $("updated").textContent="Data feed unavailable";
 }
}
async function loadActivity(){
 const feed=$("activity-feed");
 try{
  const r=await fetch("./activity.json?ts="+Date.now(),{cache:"no-store",signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw new Error("Activity feed returned HTTP "+r.status);
  const payload=await r.json();
  $("activity-date").textContent=payload.date?"Daily capture · "+payload.date+" · generated "+date(payload.generated_at):"No daily capture published yet";
  if(payload.source_url)$("activity-source").href=payload.source_url;
  feed.replaceChildren();
  if(!payload.markdown){feed.innerHTML='<div class="empty">No activity has been published yet. It will appear after the next successful scheduled run.</div>';return}
  let current=null;
  for(const line of payload.markdown.split(/\r?\n/)){
   const heading=line.match(/^### \[([^\]]+)\]\((https?:\/\/[^)]+)\)(.*)$/);
   if(heading){current=document.createElement("article");current.className="repo";const h=document.createElement("h3");const a=document.createElement("a");a.href=heading[2];a.target="_blank";a.rel="noopener noreferrer";a.textContent=heading[1];h.append(a);current.append(h);const p=document.createElement("p");p.textContent=heading[3].replace(/^\s*[·•]\s*/,"");current.append(p);const ul=document.createElement("ul");current.append(ul);feed.append(current);continue}
   if(!current)continue;
   if(line.startsWith("_")&&line.endsWith("_")){const p=document.createElement("p");p.textContent=line.slice(1,-1);current.insertBefore(p,current.querySelector("ul"));continue}
   const item=line.match(/^\s*-\s+(.+)$/);
   if(item){const li=document.createElement("li");const m=item[1].match(/^(.+?) \[([^\]]+)\]\((https?:\/\/[^)]+)\)(.*)$/);if(m){li.append(document.createTextNode(m[1]));const a=document.createElement("a");a.href=m[3];a.target="_blank";a.rel="noopener noreferrer";a.textContent=m[2];li.append(a,document.createTextNode(m[4]))}else li.textContent=item[1];current.querySelector("ul").append(li)}
  }
  $("repo-count").textContent=feed.querySelectorAll(".repo").length;
  if(!feed.children.length)feed.innerHTML='<div class="empty">No repository activity was recorded in the latest daily capture.</div>';
 }catch(e){feed.innerHTML='<div class="empty error">Could not load the daily activity feed: '+esc(e.message)+'</div>';$("activity-date").textContent="Daily feed unavailable";$("repo-count").textContent="—"}
}
$("activity-search").addEventListener("input",()=>{timelineLimit=25;renderTimeline()});
$("activity-type").addEventListener("change",()=>{timelineLimit=25;renderTimeline()});
$("activity-repository").addEventListener("change",()=>{timelineLimit=25;renderTimeline()});
$("load-more").addEventListener("click",()=>{timelineLimit+=25;renderTimeline()});
loadDashboard();loadActivity();
})();
