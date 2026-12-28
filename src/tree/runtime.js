"use strict";
const $=id=>document.getElementById(id), tree=$('tree'), viewport=$('viewport'), sizer=$('sizer'), board=$('board'), dialog=$('courseDialog'), search=$('search'), suggestions=$('suggestions'), toast=$('toast');
// This standalone validation client stores only the public connection in localStorage.
// Auth session, owner data, and link records are held in memory and cleared on logout.
const CONFIG_KEY='skilltreefarm.public-biome.v0.0';
let cfg=null,session=null,refreshPromise=null,ownerReady=false,busy=false,stale=false,generation=0,expiryTimer;
let C={},T={},TECH={},courseList=[],treeCourses={},successors={},states={},progressRows={},evidenceRows={};
function parseConfig(rawUrl,rawKey){
 let u;try{u=new URL(rawUrl.trim());}catch{throw Error('Enter the Supabase Project URL.');}
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(u.origin)||u.pathname!=='/'||u.search||u.hash||u.username||u.password)throw Error('Enter the project URL without an additional path.');
 const key=rawKey.trim();if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)){try{const p=key.split('.');if(p.length!==3||JSON.parse(atob(p[1].replace(/-/g,'+').replace(/_/g,'/'))).role!=='anon')throw Error();}catch{throw Error('Use a publishable key or legacy anon key. Do not use a secret or service-role key.');}}
 return {url:u.origin,key};
}
const allowedBackendMessages=new Set(['Course is locked: prerequisites incomplete','Start this course first','Provide a valid HTTPS Google Drive/Docs file link','Certificate cannot also be project evidence','Register a course certificate before adding evidence','Provide a valid HTTPS evidence link','Evidence record not found','Owner authorization required','Owner authentication required','Unknown course ID']);
class ApiError extends Error{constructor(message,status){super(message);this.status=status;}}
async function request(config,path,{method='GET',body,token,auth=false}={}){
 const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),20000);
 try{
  let res;const headers={apikey:config.key,Accept:'application/json'};
  if(token)headers.Authorization='Bearer '+token;
  if(body!==undefined)headers['Content-Type']='application/json';
  try{res=await fetch(config.url+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:controller.signal});}catch{throw new ApiError('Network request failed. Check your connection and project URL.',0);}
  const raw=await res.text();let data=null;try{data=raw?JSON.parse(raw):null;}catch{if(res.ok)throw Error('Unexpected database response.');}
  if(!res.ok){let msg=auth?'Sign-in or session request rejected. Check the owner credentials and public key.':res.status===401?'Your session is no longer valid.':res.status===403?'Access denied by the database.':res.status===404?'Database endpoint not found. Check the project and schema.':'Database request rejected (HTTP '+res.status+').';
   if(!auth&&allowedBackendMessages.has(data?.message))msg=data.message;
   if(!auth&&data?.code==='23505')msg='This evidence link is already registered.';
   throw new ApiError(msg,res.status);
  }return data;
 }finally{clearTimeout(timeout);}
}
function sessionFrom(payload,expected=null){const uid=payload?.user?.id??expected;if(typeof uid!=='string'||!uid||typeof payload?.access_token!=='string'||typeof payload?.refresh_token!=='string'||!Number.isFinite(Number(payload?.expires_at??payload?.expires_in)))throw Error('Invalid sign-in response.');if(expected&&uid!==expected)throw Error('Session account changed.');const expires=payload.expires_at?Number(payload.expires_at)*1000:Date.now()+Number(payload.expires_in)*1000;return {uid,access:payload.access_token,refresh:payload.refresh_token,expires};}
function scheduleExpiry(){clearTimeout(expiryTimer);if(!session)return;const left=session.expires-Date.now();expiryTimer=setTimeout(()=>{if(session&&Date.now()>=session.expires-1000)expireSession();},Math.max(0,left));}
async function accessToken(){
 if(!session||!cfg)throw new ApiError('Sign in to continue.',401);
 if(session.expires>Date.now()+60000)return session.access;
 if(!refreshPromise){const g=generation,old=session,config=cfg;
  refreshPromise=(async()=>{try{const r=await request(config,'/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:old.refresh},auth:true});if(g!==generation)throw Error('Session closed.');session=sessionFrom(r,old.uid);scheduleExpiry();return session.access;}catch(e){if(g===generation)expireSession();throw new ApiError('Session ended. Sign in again.',401);}finally{if(g===generation)refreshPromise=null;}})();
 }
 return refreshPromise;
}
async function api(path,options={}){const g=generation;const token=await accessToken();if(g!==generation||!cfg)throw Error('Session closed.');const value=await request(cfg,'/rest/v1/'+path,{...options,token});if(g!==generation)throw Error('Session closed.');return value;}
async function rows(table,select,order){const result=[];let offset=0;
 for(let i=0;i<1000;i++){const p=new URLSearchParams({select,order,limit:'500',offset:String(offset)});const chunk=await api(table+'?'+p);if(!Array.isArray(chunk))throw Error('Invalid table response.');if(!chunk.length)return result;result.push(...chunk);offset+=chunk.length;if(offset>100000)throw Error('Too many records for this validation client.');}throw Error('Pagination failed.');
}
async function verifyOwner(){const mine=await rows('owners','user_id','user_id.asc');if(mine.length!==1||mine[0].user_id!==session.uid)throw new ApiError('This account is not the enrolled SkillTreeFarm owner.',403);}
function failLayout(){throw Error('The database catalogue does not match the approved v0.0 layout. Check the project and seed data.');}
const nonempty=x=>typeof x==='string'&&!!x.trim();
function uniqueMap(records,key){const map={};for(const r of records){if(!r||!nonempty(r[key])||Object.hasOwn(map,r[key]))failLayout();map[r[key]]=r;}return map;}
async function loadCatalogue(){
 const [cs,ts,tech,layout,pr]=await Promise.all([rows('courses','course_id,course_name,difficulty,technology_id,tree_id,description','course_id.asc'),rows('trees','tree_id,tree_name','tree_id.asc'),rows('technologies','technology_id,technology_name','technology_id.asc'),rows('tree_layout','course_id,lane_no,display_row','course_id.asc'),rows('prerequisites','course_id,prerequisite_id','course_id.asc,prerequisite_id.asc')]);
 if(cs.length!==744||ts.length!==15||tech.length!==41||layout.length!==744||pr.length!==1266)failLayout();
 const cMap=uniqueMap(cs,'course_id'),tMap=uniqueMap(ts,'tree_id'),techMap=uniqueMap(tech,'technology_id'),lMap=uniqueMap(layout,'course_id');
 const nextC={},nextT={},nextTech={},positions=new Set(),edges=new Set();let cross=0;
 for(const t of ts){if(!/^TREE-\d{3}$/.test(t.tree_id)||!nonempty(t.tree_name))failLayout();nextT[t.tree_id]={Tree_ID:t.tree_id,Tree_Name:t.tree_name};}
 for(const t of tech){if(!Object.hasOwn(ICONS,t.technology_id)||!nonempty(t.technology_name))failLayout();nextTech[t.technology_id]=t.technology_name;}
 for(const c of cs){const l=lMap[c.course_id];if(!/^DC-\d{4}$/.test(c.course_id)||!nonempty(c.course_name)||!Object.hasOwn(tMap,c.tree_id)||!Object.hasOwn(techMap,c.technology_id)||!l||!Number.isInteger(l.lane_no)||l.lane_no<1||l.lane_no>5||!Number.isInteger(l.display_row)||l.display_row<1||!['Beginner','Intermediate','Advanced'].includes(c.difficulty)||typeof c.description!=='string')failLayout();
  const pos=[c.tree_id,l.lane_no,l.display_row].join('|');if(positions.has(pos))failLayout();positions.add(pos);
  nextC[c.course_id]={Course_ID:c.course_id,Course_Name:c.course_name,Tree_ID:c.tree_id,Technology_ID:c.technology_id,Difficulty:c.difficulty,Description:c.description,lane:l.lane_no,row:l.display_row,prereq:[]};
 }
 for(const r of pr){const c=nextC[r.course_id],p=nextC[r.prerequisite_id],key=r.course_id+'|'+r.prerequisite_id;if(!c||!p||c===p||edges.has(key))failLayout();edges.add(key);if(c.Tree_ID===p.Tree_ID&&p.row>=c.row)failLayout();if(c.Tree_ID!==p.Tree_ID)cross++;c.prereq.push(p.Course_ID);}
 if(cross!==315)failLayout();
 // Validate exact ID, position and prerequisite graph fingerprint against the approved data.
 const canon=Object.values(nextC).sort((a,b)=>a.Course_ID.localeCompare(b.Course_ID)).map(c=>[c.Course_ID,c.Tree_ID,c.lane,c.row,c.Technology_ID,[...c.prereq].sort().join(',')].join('|')).join('\n');
 let hash=2166136261;for(let i=0;i<canon.length;i++)hash=Math.imul(hash^canon.charCodeAt(i),16777619)>>>0;
 if(hash!==FROZEN_LAYOUT_HASH)failLayout();
 C=nextC;T=nextT;TECH=nextTech;courseList=Object.values(C);treeCourses={};successors={};for(const id of Object.keys(C))successors[id]=[];
 for(const c of courseList){(treeCourses[c.Tree_ID]??=[]).push(c);for(const p of c.prereq)successors[p].push(c.Course_ID);}
 for(const v of Object.values(treeCourses))v.sort((a,b)=>a.row-b.row||a.lane-b.lane||a.Course_ID.localeCompare(b.Course_ID));
}
function safeLink(raw,drive=false){try{const u=new URL(raw);if(u.protocol!=='https:'||u.username||u.password||u.port)return null;if(drive&&(!['drive.google.com','docs.google.com'].includes(u.hostname)||u.pathname==='/'))return null;return u.href;}catch{return null;}}
async function loadProgress(){
 const [stateData,pr,ev]=await Promise.all([rows('v_course_states','course_id,growth_state,course_status,is_available,unmet_prerequisites,evidence_count','course_id.asc'),rows('course_progress','course_id,certificate_url,certificate_is_public,started_at,completed_at,first_evidence_at','course_id.asc'),rows('project_evidence','evidence_id,course_id,evidence_url,is_public','evidence_id.asc')]);
 const p=uniqueMap(pr,'course_id'),st=uniqueMap(stateData,'course_id'),evMap={},seen=new Set(),next={};if(stateData.length!==744)throw Error('Incomplete owner progression data.');
 for(const r of pr){if(!Object.hasOwn(C,r.course_id)||typeof r.certificate_is_public!=='boolean'||r.certificate_url!==null&&!safeLink(r.certificate_url,true))throw Error('Invalid progression record.');}
 for(const e of ev){if(!Object.hasOwn(p,e.course_id)||!nonempty(e.evidence_id)||seen.has(e.evidence_id)||!safeLink(e.evidence_url)||typeof e.is_public!=='boolean')throw Error('Invalid evidence record.');seen.add(e.evidence_id);(evMap[e.course_id]??=[]).push(e);}
 for(const c of courseList){const id=c.Course_ID,r=st[id],record=p[id],n=evMap[id]?.length??0;if(!r)throw Error('Missing course state.');
  const unmet=c.prereq.filter(x=>!p[x]?.certificate_url).length,expectedGrowth=!record?'Empty':!record.certificate_url?'G1':n?'G3':'G2',expectedStatus=!record?(unmet?'locked':'available'):record.certificate_url?'completed':'started';
  if(r.growth_state!==expectedGrowth||r.course_status!==expectedStatus||r.is_available!==(expectedStatus==='available')||r.unmet_prerequisites!==unmet||r.evidence_count!==n)throw Error('Progress records changed while loading. Refresh to reconcile.');
  next[id]=r.growth_state==='G3'?'bountiful':r.course_status;
 }
 states=next;progressRows=p;evidenceRows=evMap;
}
function clearPrivate(){ownerReady=false;C={};T={};TECH={};courseList=[];treeCourses={};successors={};states={};progressRows={};evidenceRows={};currentCourse=null;currentTree='TREE-001';nextCursor=null;selectedEdges=[];highlighted=null;viewReady=false;board.replaceChildren();sizer.style.width='0px';sizer.style.height='0px';tree.replaceChildren();search.value='';hideSuggestions();$('modalBody').replaceChildren();$('modalTitle').textContent='';$('modalSubtitle').textContent='';$('modalIcon').removeAttribute('src');if(dialog.open)dialog.close();document.title='SkillTreeFarm — Owner Tree Mode';}
function controls(){const enabled=ownerReady&&!busy&&!stale;for(const id of ['tree','search','next','top','zoomIn','zoomOut'])$(id).disabled=!enabled;if(enabled&&viewReady){$('zoomOut').disabled=zoom<=.4;$('zoomIn').disabled=zoom>=1.5;}$('refreshOwner').disabled=!ownerReady||busy;$('logoutOwner').disabled=!session||busy;$('signIn').disabled=busy||!sharedProject||!treeActive;$('connectionState').textContent=busy?'Working…':ownerReady?(stale?'Refresh required':'Owner · Live'):'Signed out';$('gate').hidden=ownerReady;$('viewport').hidden=!ownerReady;reportOwnerState();}
function gateError(msg){$('gateMessage').textContent=msg;}
function modalError(msg){const el=$('operationMessage');if(el)el.textContent=msg;if(msg!=='Saving…')notify(msg);}
function resetSession(){++generation;clearTimeout(expiryTimer);refreshPromise=null;session=null;cfg=null;busy=false;stale=false;clearPrivate();$('password').value='';controls();}
function expireSession(){resetSession();$('email').value='';gateError('Session ended. Sign in again to continue.');}
async function logout(){if(busy)return;const old=session,config=cfg;resetSession();$('email').value='';gateError('Signed out. Private data cleared.');if(old&&config){try{await request(config,'/auth/v1/logout?scope=local',{method:'POST',token:old.access,auth:true});}catch{gateError('Signed out locally. The remote session could not be revoked; its access token will expire.');}}}
async function signIn(email,password,config){
 if(busy)return;busy=true;gateError('Signing in…');controls();const g=++generation;
 try{
  const data=await request(config,'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password},auth:true});if(g!==generation)return;cfg=config;session=sessionFrom(data);scheduleExpiry();
  await verifyOwner();await loadCatalogue();await loadProgress();if(g!==generation)return;
  ownerReady=true;stale=false;$('viewport').hidden=false;
  tree.replaceChildren();for(const t of Object.values(T)){const o=elem('option','',t.Tree_Name);o.value=t.Tree_ID;tree.append(o);}currentTree=Object.hasOwn(T,'TREE-001')?'TREE-001':Object.keys(T)[0];zoom=initialZoom();render();gateError('');
 }catch(e){if(g!==generation)return;const old=session,conf=cfg;resetSession();gateError(e.message);if(old&&conf){try{await request(conf,'/auth/v1/logout?scope=local',{method:'POST',token:old.access,auth:true});}catch{}}}
 finally{if(g===generation){busy=false;controls();}}
}
function rerender(id){const pos={x:viewport.scrollLeft,y:viewport.scrollTop};render();viewport.scrollLeft=pos.x;viewport.scrollTop=pos.y;if(id&&dialog.open&&currentCourse===id)openCourse(id);}
async function refreshOwner(){if(!ownerReady||busy)return;busy=true;controls();const g=generation;const id=currentCourse;try{await verifyOwner();await loadProgress();if(g!==generation)return;stale=false;rerender(id);notify('Live progress refreshed.');}catch(e){if(g!==generation)return;if(e.status===401||e.status===403){resetSession();gateError(e.message);}else{stale=true;notify(e.message);if(id&&dialog.open&&currentCourse===id)openCourse(id);}}finally{if(g===generation){busy=false;controls();if(id&&dialog.open&&currentCourse===id)openCourse(id);}}}
async function mutate(id,rpc,args){
 if(!ownerReady||busy||stale||!Object.hasOwn(C,id))return;const g=generation,oldReady=new Set(successors[id].filter(x=>state(x)==='available'));busy=true;controls();setModalBusy(true);modalError('Saving…');let committed=false;
 try{await api('rpc/'+rpc,{method:'POST',body:args});committed=true;await verifyOwner();await loadProgress();if(g!==generation)return;stale=false;const n=successors[id].filter(x=>!oldReady.has(x)&&state(x)==='available').length;rerender(id);notify(n?n+' new course'+(n===1?' is':'s are')+' ready to start!':'Saved to your farm.');}
 catch(e){if(g!==generation)return;if(e.status===401||e.status===403){resetSession();gateError(e.message);}else if(committed||e.status===0||e.status>=500){stale=true;modalError('The save may have succeeded, but the current state could not be confirmed. Refresh before retrying.');notify('Refresh required before another change.');}else{modalError(e.message);}}
 finally{if(g===generation){busy=false;controls();setModalBusy(stale);}}
}
// The project is selected once from public Biome Mode. Authentication still uses
// the original Supabase owner verification and controlled database operations.
let sharedProject=null,treeActive=false,lastOwnerSignal='';
function treeSignal(type,extra={}){window.parent.postMessage({stf:'v0.0',type,...extra},'*');}
function reportOwnerState(){
 const signature=String(ownerReady)+'|'+String(busy);
 if(signature!==lastOwnerSignal){lastOwnerSignal=signature;treeSignal('tree-status',{owner:ownerReady,busy});}
 $('backBiome').disabled=busy;
}
function setSharedProject(raw){
 if(ownerReady||busy)return;
 try{sharedProject=parseConfig(raw.url,raw.key);$('projectUrl').value=sharedProject.url;$('publicKey').value=sharedProject.key;gateError('');}
 catch{sharedProject=null;$('projectUrl').value='';$('publicKey').value='';gateError('Connect to your farm in Biome Mode first.');}
 controls();
}
function integratedLogout(){
 if(busy||!session)return;
 const completion=logout();
 treeSignal('signed-out');
 void completion;
}
function initAuth(){
 $('loginForm').onsubmit=e=>{e.preventDefault();if(!sharedProject||busy||!treeActive)return;const pw=$('password').value;$('password').value='';void signIn($('email').value.trim(),pw,sharedProject);};
 $('logoutOwner').onclick=integratedLogout;$('refreshOwner').onclick=refreshOwner;
 $('backBiome').onclick=()=>{if(!busy){if(dialog.open)dialog.close();treeSignal('open-biome');}};
 window.addEventListener('message',e=>{
  if(e.source!==window.parent||e.data?.stf!=='v0.0')return;const m=e.data;
  if(m.type==='configure')setSharedProject(m.config);
  else if(m.type==='activate'){treeActive=m.active===true;if(!treeActive){if(dialog.open)dialog.close();hideSuggestions();}else if(ownerReady&&!busy&&m.refresh)void refreshOwner();controls();}
  else if(m.type==='sign-out')integratedLogout();
 });
 controls();treeSignal('tree-ready');
}


const STATE_NAMES={locked:"Locked",available:"Ready to start",started:"Started",completed:"Completed",bountiful:"Bountiful"};
let currentTree='TREE-001',currentCourse=null,zoom=1,boardHeight=0,selectedEdges=[],nextCursor=null,toastTimer,flashTimer,viewReady=false,highlighted=null;
const W=1120,LANE=224,ROW=196,TOP=67,NW=166,NH=155;
const coords=c=>({x:(c.lane-.5)*LANE,y:TOP+(c.row-1)*ROW});
function complete(id){return states[id]==="completed"||states[id]==="bountiful";}
function state(id){return states[id]??"locked";}
function label(id){return STATE_NAMES[state(id)];}
function ext(c){return c.prereq.filter(id=>C[id].Tree_ID!==c.Tree_ID);}
function elem(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function svg(tag,attrs){const e=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs??{}))e.setAttribute(k,v);return e;}
function notify(msg){toast.textContent=msg;toast.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.hidden=true,3200);}

function roundedPath(points,r=8){
 let path='M '+points[0].join(' ');for(let i=1;i<points.length-1;i++){const [x,y]=points[i],prev=points[i-1],next=points[i+1];let len1=Math.hypot(x-prev[0],y-prev[1]),len2=Math.hypot(next[0]-x,next[1]-y);if(!len1||!len2)continue;
 let rr=Math.min(r,len1/2,len2/2);const a=[x+(prev[0]-x)*rr/len1,y+(prev[1]-y)*rr/len1],b=[x+(next[0]-x)*rr/len2,y+(next[1]-y)*rr/len2];path+=' L '+a.join(' ')+' Q '+x+' '+y+' '+b.join(' ');}
 return path+' L '+points.at(-1).join(' ');
}
function route(a,b,i,outIndex,outCount,inIndex,inCount){
 const A=coords(a),B=coords(b),sx=A.x+(outIndex-(outCount-1)/2)*Math.min(8,70/Math.max(1,outCount)),tx=B.x+(inIndex-(inCount-1)/2)*Math.min(9,70/Math.max(1,inCount)),sy=A.y+NH,ty=B.y;
 // Adjacent rows: stay completely in the horizontal corridor.
 if(b.row===a.row+1){const my=sy+(ty-sy)/2+(i%3-1)*5;return roundedPath([[sx,sy],[sx,my],[tx,my],[tx,ty]]);}
 // Long edges are routed through the empty channels between the fixed lanes.
 // For same lane long edges route to the right (left if the right-most lane).
 const dir=b.lane>a.lane?1:b.lane<a.lane?-1:a.lane<5?1:-1;
 const channel=A.x+dir*LANE/2+(i%7-3)*3.8;
 const y1=sy+10+(i%5)*4.2,y2=ty-10-(i%5)*4.2;
 return roundedPath([[sx,sy],[sx,y1],[channel,y1],[channel,y2],[tx,y2],[tx,ty]]);
}
function buildEdges(list){
 const e=svg('svg',{class:'graph',width:W,height:boardHeight,viewBox:`0 0 ${W} ${boardHeight}`,'aria-hidden':'true'});
 const g=svg('g',{class:'edges'}),pairs=[],out={},inc={};
 for(const b of list)for(const id of b.prereq){const a=C[id];if(a.Tree_ID!==currentTree)continue;pairs.push([a,b]);(out[a.Course_ID]??=[]).push(b.Course_ID);(inc[b.Course_ID]??=[]).push(a.Course_ID);}
 selectedEdges=[];
 pairs.forEach(([a,b],i)=>{const d=route(a,b,i,out[a.Course_ID].indexOf(b.Course_ID),out[a.Course_ID].length,inc[b.Course_ID].indexOf(a.Course_ID),inc[b.Course_ID].length);const path=svg('path',{d,class:complete(a.Course_ID)?'satisfied':''});path.dataset.from=a.Course_ID;path.dataset.to=b.Course_ID;g.append(path);selectedEdges.push(path);});
 e.append(g);return e;
}
function stateMark(s){
 const mark=elem('span','state-mark '+s);mark.setAttribute('aria-hidden','true');
 if(s==='locked'){const icon=svg('svg',{viewBox:'0 0 16 16'});icon.append(svg('rect',{x:3,y:7,width:10,height:7,rx:1.5}),svg('path',{d:'M5 7V5a3 3 0 1 1 6 0v2'}));mark.append(icon);}
 else mark.textContent={available:'›',started:'•',completed:'',bountiful:'★'}[s];return mark;
}
function makeNode(c){
 const id=c.Course_ID,s=state(id),pos=coords(c),external=ext(c);
 const n=elem('div','node'+(external.length?' has-external':''));n.dataset.state=s;n.dataset.id=id;n.style.left=(pos.x-NW/2)+'px';n.style.top=pos.y+'px';n.style.setProperty('--phase',(-((Number(id.slice(-4))*0.73)%2.5)).toFixed(2)+'s');
 const b=elem('button','course');b.type='button';b.setAttribute('aria-label',c.Course_Name+' — '+STATE_NAMES[s]);b.title=c.Course_Name+' · '+TECH[c.Technology_ID]+' · '+STATE_NAMES[s];
 const badge=elem('span','badge-shell'),face=elem('span','badge-face'),im=elem('img','badge-icon');im.src=ICONS[c.Technology_ID];im.alt='';im.draggable=false;face.append(im);badge.append(face,stateMark(s));b.append(badge,elem('span','course-name',c.Course_Name),elem('span','state-text',STATE_NAMES[s]));b.onclick=()=>openCourse(id);
 b.addEventListener('mouseenter',()=>highlight(id));b.addEventListener('mouseleave',()=>highlight(null));b.addEventListener('focus',()=>highlight(id));b.addEventListener('blur',()=>highlight(null));
 n.append(b);
 if(external.length){const e=elem('button','external-chip'+(external.some(p=>!complete(p))?' unmet':''),'↗ '+external.length+' other');e.title='View prerequisite'+(external.length>1?'s':'')+' in other skill trees';e.setAttribute('aria-label',e.title+' for '+c.Course_Name);e.onclick=()=>openCourse(id,true);n.append(e);}
 return n;
}
function highlight(id){
 if(highlighted===id)return;highlighted=id;
 for(const path of selectedEdges){const linked=id&&(path.dataset.from===id||path.dataset.to===id);path.classList.toggle('highlight',!!linked);path.classList.toggle('faded',!!id&&!linked);}
}
function sizeBoard(){sizer.style.width=(W*zoom)+'px';sizer.style.height=(boardHeight*zoom)+'px';board.style.width=W+'px';board.style.height=boardHeight+'px';board.style.transform='scale('+zoom+')';$('zoomValue').textContent=Math.round(zoom*100)+'%';$('zoomOut').disabled=zoom<=.4;$('zoomIn').disabled=zoom>=1.5;}
function render(){
 const list=treeCourses[currentTree];if(!ownerReady||!list?.length)return;boardHeight=TOP+(Math.max(...list.map(c=>c.row))-1)*ROW+NH+42;
 board.replaceChildren();highlighted=null;
 const title=elem('h2','tree-title');title.append(elem('span','',T[currentTree].Tree_Name));board.append(title,buildEdges(list));
 const fragment=document.createDocumentFragment();for(const c of list)fragment.append(makeNode(c));board.append(fragment);sizeBoard();
 tree.value=currentTree;document.title='SkillTreeFarm — '+T[currentTree].Tree_Name;viewReady=true;
}
function initialZoom(){return viewport.clientWidth>=W?1:Math.max(.82,Math.min(1,(viewport.clientWidth-10)/W));}
function setZoom(z,center=true){
 const x=(viewport.scrollLeft+viewport.clientWidth/2)/zoom,y=(viewport.scrollTop+viewport.clientHeight/2)/zoom;zoom=Math.max(.4,Math.min(1.5,z));sizeBoard();
 if(center){viewport.scrollLeft=x*zoom-viewport.clientWidth/2;viewport.scrollTop=y*zoom-viewport.clientHeight/2;}
}
function jumpTo(id,flash=true){
 if(!ownerReady||!C[id])return;
 if(C[id].Tree_ID!==currentTree){currentTree=C[id].Tree_ID;nextCursor=null;render();}
 const n=board.querySelector('[data-id="'+id+'"]');if(!n)return;const p=coords(C[id]);
 viewport.scrollTo({left:Math.max(0,p.x*zoom-viewport.clientWidth/2),top:Math.max(0,(p.y+NH/2)*zoom-viewport.clientHeight/2),behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});
 if(flash){n.classList.add('highlight-flash');clearTimeout(flashTimer);flashTimer=setTimeout(()=>n.classList.remove('highlight-flash'),1900);}
}
function changeTree(id){if(!ownerReady||!T[id])return;currentTree=id;nextCursor=null;render();viewport.scrollTo(0,0);}
tree.addEventListener('change',()=>changeTree(tree.value));
$('top').onclick=()=>viewport.scrollTo({top:0,left:0,behavior:'smooth'});
$('zoomOut').onclick=()=>setZoom(zoom/1.18);$('zoomIn').onclick=()=>setZoom(zoom*1.18);
$('next').onclick=()=>{
 let avail=treeCourses[currentTree].filter(c=>state(c.Course_ID)==='available');
 if(!avail.length){avail=courseList.filter(c=>state(c.Course_ID)==='available').sort((a,b)=>a.Tree_ID.localeCompare(b.Tree_ID)||a.row-b.row||a.lane-b.lane);if(!avail.length){notify('No courses are currently ready to start.');return;}notify('No course ready in this tree. Showing the next available course.');}
 const i=avail.findIndex(c=>c.Course_ID===nextCursor);const id=avail[(i+1)%avail.length].Course_ID;jumpTo(id);nextCursor=id;
};
function hideSuggestions(){suggestions.hidden=true;suggestions.replaceChildren();}
function searchResults(){
 if(!ownerReady)return;const q=search.value.trim().toLowerCase();if(!q){hideSuggestions();return;}const terms=q.split(/\s+/);
 let list=courseList.filter(c=>terms.every(t=>(c.Course_Name+' '+c.Course_ID+' '+TECH[c.Technology_ID]+' '+T[c.Tree_ID].Tree_Name).toLowerCase().includes(t)));
 list.sort((a,b)=>Number(!a.Course_Name.toLowerCase().startsWith(q))-Number(!b.Course_Name.toLowerCase().startsWith(q))||a.Course_Name.localeCompare(b.Course_Name));
 suggestions.replaceChildren();
 for(const c of list.slice(0,12)){const b=elem('button','suggestion');b.append(elem('strong','',c.Course_Name),elem('small','',T[c.Tree_ID].Tree_Name+' · '+label(c.Course_ID)));b.onclick=()=>{search.value='';hideSuggestions();jumpTo(c.Course_ID);openCourse(c.Course_ID);};suggestions.append(b);}
 if(!list.length)suggestions.append(elem('p','none','No matching courses.'));
 suggestions.hidden=false;
}
search.oninput=searchResults;search.addEventListener('focus',()=>{if(search.value)searchResults();});search.addEventListener('keydown',e=>{if(e.key==='Escape'){hideSuggestions();search.blur();}else if(e.key==='Enter'){e.preventDefault();suggestions.querySelector('button')?.click();}});
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.search'))hideSuggestions();});
function pill(text,cls){return elem('span','pill '+(cls??''),text);}
function requirementItem(id,main){
 const c=C[id],ok=complete(id),b=elem('button','requirement'+(ok?'':' unmet'));const mark=elem('span','req-symbol',ok?'✓':'○');mark.setAttribute('aria-hidden','true');
 const title=elem('span','req-name',c.Course_Name);title.append(elem('small','',T[c.Tree_ID].Tree_Name+' · '+label(id)));b.append(mark,title,elem('span','req-jump',c.Tree_ID!==main.Tree_ID?'↗':'›'));b.onclick=()=>{dialog.close();jumpTo(id);};b.setAttribute('aria-label','Go to prerequisite '+c.Course_Name+' — '+label(id));return b;
}
function setModalBusy(disabled){for(const e of $('modalBody').querySelectorAll('.owner-mutation'))e.disabled=!!disabled;}
function actionButton(text,handler,primary=false){const b=elem('button','control owner-mutation'+(primary?' next':''),text);b.type='button';b.onclick=handler;return b;}
function linkAnchor(raw,label){const a=elem('a','record-link',label);const link=safeLink(raw);if(link){a.href=link;a.target='_blank';a.rel='noopener noreferrer';}return a;}
function urlInput(value,placeholder,description){const input=elem('input','record-input owner-mutation');input.type='url';input.value=value??'';input.placeholder=placeholder;input.autocomplete='off';input.spellcheck=false;input.setAttribute('aria-label',description);return input;}
function publicCheckbox(value,label){const wrap=elem('label','share-label');const input=elem('input','owner-mutation');input.type='checkbox';input.checked=!!value;wrap.append(input,elem('span','',label));return [wrap,input];}
function showEditor(body,id,st){
 const area=elem('section','progress-editor'),msg=elem('p','operation-message');msg.id='operationMessage';msg.setAttribute('role','status');body.append(area);
 if(st==='locked'){area.append(elem('p','none','Complete all listed prerequisites to unlock this course.'));return;}
 if(st==='available'){area.append(elem('h3','','Course progression'),elem('p','none','Start when you begin the actual course. This permanently plants a sapling in Biome Mode.'),actionButton('Start course',()=>{if(window.confirm('Start this course? This records the actual starting milestone.'))void mutate(id,'start_course',{p_course_id:id});},true),msg);if(stale)msg.textContent='Close this window and refresh before making changes.';setModalBusy(busy||stale);return;}
 const record=progressRows[id],evidence=evidenceRows[id]??[];
 area.append(elem('h3','','Certificate'),elem('p','none','Add your DataCamp completion certificate as a Google Drive or Docs file link.'));
 const cert=elem('div','record-card'),field=urlInput(record?.certificate_url,'https://drive.google.com/file/d/…','Certificate link'),[share,pub]=publicCheckbox(record?.certificate_is_public,'Show certificate link publicly in Biome Mode');
 field.addEventListener('input',()=>{if(field.value.trim()!==record?.certificate_url)pub.checked=false;});
 cert.append(field,share);
 const actions=elem('div','record-actions');actions.append(actionButton('Save certificate',()=>{
  const raw=field.value.trim();if(!safeLink(raw,true)){modalError('Enter a valid HTTPS Google Drive or Docs file link.');return;}
  if(pub.checked&&(!record?.certificate_is_public||raw!==record.certificate_url)&&!window.confirm('Publish this certificate link to anyone who visits your Biome?'))return;
  void mutate(id,'set_course_certificate',{p_course_id:id,p_certificate_url:raw,p_is_public:pub.checked});
 },true));
 if(record?.certificate_url){actions.append(linkAnchor(record.certificate_url,'Open'),actionButton('Remove',()=>{if(window.confirm('Remove the certificate? This returns the plant to a sapling and may lock unstarted dependent courses. Evidence records remain private until a certificate is restored.'))void mutate(id,'set_course_certificate',{p_course_id:id,p_certificate_url:null,p_is_public:false});}));}
 cert.append(actions);area.append(cert);
 area.append(elem('h3','','Project evidence'),elem('p','none','One distinct evidence link earns a bountiful harvest. Each evidence link is private by default.'));
 if(!record?.certificate_url)area.append(elem('p','none','Register a certificate first to add new evidence. Existing evidence is retained but not shown publicly.'));
 for(const [i,r] of evidence.entries()){
  const row=elem('div','record-card'),heading=elem('div','record-heading');heading.append(elem('strong','','Evidence '+(i+1)),pill(r.is_public?'Public':'Private'));row.append(heading,linkAnchor(r.evidence_url,'Open evidence'));
  const [wrap,check]=publicCheckbox(r.is_public,'Show evidence link publicly in Biome Mode');row.append(wrap);
  const tools=elem('div','record-actions');tools.append(actionButton('Save visibility',()=>{if(check.checked&&!r.is_public&&!window.confirm('Publish this evidence link to anyone who visits your Biome?'))return;void mutate(id,'set_project_evidence_visibility',{p_evidence_id:r.evidence_id,p_is_public:check.checked});}),actionButton('Remove',()=>{if(window.confirm('Remove this evidence link? Removing the last evidence returns the plant to singular harvest.'))void mutate(id,'remove_project_evidence',{p_evidence_id:r.evidence_id});}));row.append(tools);area.append(row);
 }
 if(record?.certificate_url){const add=elem('div','record-card'),input=urlInput('','https://…','New project evidence link'),[wrap,check]=publicCheckbox(false,'Show this evidence link publicly');add.append(input,wrap,actionButton('Add evidence',()=>{const raw=input.value.trim();if(!safeLink(raw)){modalError('Enter a valid HTTPS evidence link.');return;}if(check.checked&&!window.confirm('Publish this evidence link to anyone who visits your Biome?'))return;void mutate(id,'add_project_evidence',{p_course_id:id,p_evidence_url:raw,p_is_public:check.checked});},true));area.append(add);}
 area.append(elem('p','privacy-note','Public visibility shares the link through SkillTreeFarm only. Google Drive sharing permissions are managed separately.'),msg);
 if(stale)msg.textContent='Close this window and refresh before making changes.';
 setModalBusy(busy||stale);
}

function openCourse(id,externalOnly=false){
 if(!ownerReady)return;const c=C[id];if(!c)return;currentCourse=id;
 const st=state(id);$('modalTitle').textContent=c.Course_Name;$('modalSubtitle').textContent=T[c.Tree_ID].Tree_Name;$('modalIcon').src=ICONS[c.Technology_ID];
 const body=$('modalBody');body.replaceChildren();
 const tags=elem('div','details');tags.append(pill(STATE_NAMES[st],st),pill(TECH[c.Technology_ID]),pill(c.Difficulty));body.append(tags,elem('p','',c.Description||'No description provided.'));
 body.append(elem('h3','','Prerequisites'));
 if(!c.prereq.length)body.append(elem('p','none','No prerequisite courses required.'));
 else {
  const same=c.prereq.filter(x=>C[x].Tree_ID===c.Tree_ID),cross=ext(c);
  if(same.length){body.append(elem('p','none','Within this skill tree'));for(const p of same)body.append(requirementItem(p,c));}
  if(cross.length){body.append(elem('p','none','From other skill trees'));for(const p of cross)body.append(requirementItem(p,c));}
 }
 showEditor(body,id,st);
 if(!dialog.open)dialog.showModal();
 dialog.scrollTop=0;if(externalOnly){const crossHeading=[...body.querySelectorAll('p')].find(p=>p.textContent==='From other skill trees');crossHeading?.scrollIntoView({block:'nearest'});}
}
$('close').onclick=()=>dialog.close();dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();}});dialog.addEventListener('close',()=>currentCourse=null);
initAuth();
// Keyboard focus and visible glow remain accessible; only viewport sizing changes on resize.
window.addEventListener('resize',()=>{if(viewReady)sizeBoard();});
window.treeStatus=()=>({connected:ownerReady,stale,treeCount:Object.keys(T).length,courseCount:courseList.length});
