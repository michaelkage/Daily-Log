(function(){
"use strict";
const $=id=>document.getElementById(id);
const state={events:[],limit:15};
const esc=value=>String(value??"").replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]));
const date=value=>{
 if(!value)return "Date unavailable";
 const parsed=new Date(value);
 return Number.isNaN(parsed.valueOf())?"Date unavailable":new Intl.DateTimeFormat("en-GB",{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Lagos"}).format(parsed)+" WAT";
};
const typeName=type=>({commit:"Commit",pull_request:"Pull request",issue:"Issue",release:"Release"}[type]||"Activity");
const repoName=value=>String(value||"").split("/").pop()||"Unknown project";
const actorLabel=event=>event.actor?" · by "+event.actor:"";
function renderRecent(events){
 const root=$("recent-activity");
 const featured=events.filter(event=>String(event.repository||"").toLowerCase()!=="michaelkage/daily-log");
 const recent=(featured.length?featured:events).slice(0,6);
 if(!recent.length){root.innerHTML='<li class="empty">No recent activity was found in this snapshot.</li>';return}
 root.innerHTML=recent.map(event=>'<li><time datetime="'+esc(event.occurred_at)+'">'+esc(date(event.occurred_at))+'</time><div class="activity-main"><a href="'+esc(event.url||"#")+'" target="_blank" rel="noopener noreferrer">'+esc(event.title||"Untitled activity")+'</a><span class="activity-meta">'+esc(repoName(event.repository))+' · '+esc(typeName(event.type))+esc(actorLabel(event))+'</span></div><span class="event-kind">'+esc(typeName(event.type))+'</span></li>').join("");
}
function renderProjects(repositories){
 const root=$("project-highlights");
 if(!repositories.length){root.innerHTML='<p class="empty">No project activity is available for this period.</p>';return}
 const selected=repositories.filter(item=>String(item.repository||"").toLowerCase()!=="michaelkage/daily-log").slice(0,6),max=Math.max(1,...selected.map(item=>Number(item.count)||0));
 root.innerHTML=selected.map(item=>{
  const count=Number(item.count)||0,share=Math.max(0,Math.min(100,count/max*100));
  return '<article class="project-item"><div class="project-item-head"><a href="./repository.html?repo='+encodeURIComponent(item.repository)+'">'+esc(repoName(item.repository))+'</a><strong>'+count.toLocaleString()+'</strong></div><div class="project-track" role="img" aria-label="'+esc(count+' recorded events')+'"><div class="project-fill" style="width:'+share+'%"></div></div></article>';
 }).join("");
}
function renderTimeline(){
 const query=$("activity-search").value.trim().toLowerCase();
 const type=$("activity-type").value;
 const repository=$("activity-repository").value;
 const filtered=state.events.filter(event=>{
  const text=[event.title,event.repository,event.actor].join(" ").toLowerCase();
  return (type==="all"||event.type===type)&&(repository==="all"||event.repository===repository)&&(!query||text.includes(query));
 });
 const shown=filtered.slice(0,state.limit),root=$("activity-timeline");
 if(!shown.length)root.innerHTML='<li class="empty">Nothing matches those filters. Try a different search.</li>';
 else root.innerHTML=shown.map(event=>'<li><time datetime="'+esc(event.occurred_at)+'">'+esc(date(event.occurred_at))+'</time><div class="event-title"><a href="'+esc(event.url||"#")+'" target="_blank" rel="noopener noreferrer">'+esc(event.title||"Untitled activity")+'</a><span class="event-meta">'+esc(typeName(event.type))+' · '+esc(event.repository||"Unknown project")+esc(actorLabel(event))+'</span></div></li>').join("");
 $("timeline-count").textContent="Showing "+shown.length+" of "+filtered.length+" matching events";
 $("load-more").hidden=shown.length>=filtered.length;
}
function populateRepositories(events){
 const select=$("activity-repository");
 const repos=[...new Set(events.map(event=>event.repository).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 select.innerHTML='<option value="all">All projects</option>'+repos.map(repo=>'<option value="'+esc(repo)+'">'+esc(repoName(repo))+'</option>').join("");
}
function setHealth(payload){
 const quality=payload.data_quality||{},line=document.querySelector(".status-line");
 const generated=new Date(payload.generated_at),age=Date.now()-generated.getTime();
 const threshold=Number(quality.freshness_threshold_hours||36)*3600000;
 const stale=quality.freshness==="stale"||quality.freshness==="unknown"||!Number.isFinite(age)||age>threshold;
 const degraded=quality.status==="degraded";
 line.classList.toggle("is-stale",stale);
 line.classList.toggle("is-degraded",!stale&&degraded);
 $("health-label").textContent=stale?"Snapshot may be out of date":degraded?"Collection partially complete":"Collection is up to date";
 $("updated").textContent="Last updated "+date(payload.generated_at)+(quality.coverage_percent===undefined?"":" · "+quality.coverage_percent+"% coverage");
 $("window-label").textContent="Last "+(payload.window?.days||90)+" days";
}
async function load(){
 try{
  const response=await fetch("./data/dashboard.json?v="+Date.now(),{cache:"no-store",signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw new Error("The published activity snapshot could not be reached.");
  const payload=await response.json();
  if(payload.schema_version!==1||!Array.isArray(payload.events))throw new Error("The activity snapshot has an unsupported format.");
  state.events=payload.events.slice().sort((a,b)=>new Date(b.occurred_at)-new Date(a.occurred_at));
  const counts=payload.counts||{};
  $("total-count").textContent=Number(counts.total??state.events.length).toLocaleString();
  $("commit-count").textContent=Number(counts.commit??state.events.filter(e=>e.type==="commit").length).toLocaleString();
  $("pr-count").textContent=Number(counts.pull_request??state.events.filter(e=>e.type==="pull_request").length).toLocaleString();
  $("repo-count").textContent=(payload.by_repository||[]).length.toLocaleString();
  renderRecent(state.events);
  renderProjects(payload.by_repository||[]);
  populateRepositories(state.events);
  renderTimeline();
  setHealth(payload);
 }catch(error){
  $("health-label").textContent="Activity data unavailable";
  $("updated").textContent=error.message;
  $("recent-activity").innerHTML='<li class="empty error">The latest updates could not be loaded. Please try again later.</li>';
  $("project-highlights").innerHTML='<p class="empty error">Project activity is temporarily unavailable.</p>';
  $("activity-timeline").innerHTML='<li class="empty error">The activity history could not be loaded.</li>';
 }
}
$("activity-search").addEventListener("input",()=>{state.limit=15;renderTimeline()});
$("activity-type").addEventListener("change",()=>{state.limit=15;renderTimeline()});
$("activity-repository").addEventListener("change",()=>{state.limit=15;renderTimeline()});
$("load-more").addEventListener("click",()=>{state.limit+=15;renderTimeline()});
load();
})();