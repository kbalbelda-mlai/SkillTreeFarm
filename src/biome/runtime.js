"use strict";
const U=SPEC.world.unit_px, W=SPEC.world.width_px, H=SPEC.world.height_px;
const vp=document.getElementById('viewport'), img=document.getElementById('world'), cv=document.getElementById('motion'), ctx=cv.getContext('2d');

const CENTERS={vineyard:[1398,1034],garden:[3526,790],farm:[1216,2797],orchard:[3830,2250],home:[2432,456]};
const S=SPEC.environment, assets={}; const PI=Math.PI, TAU=2*PI;
const cam={scale:1,x:0,y:0}; let dpr=1, paused=false, simTime=0,last=0,ready=false,frameCount=0,drawCount=0;
const visible={smoke:true,butterfly:true,bird:true,leaf:true,cloud:true};
const points=new Map(); let anchor=null, following=null,clickAnchor=null;
// Authored botanical runtime: all rotations apply around registered world-space pivots.
const PLANT_NAMES=["Rice","Carrot","Turnip","Tomato","Wheat","Daisy","Orange","Lettuce","Radish","Eggplant","Onion","Potato","Corn","Apple","Peach","Cherry","Broccoli","Pear","Mango","Fig","Melon","Kiwi","Blackberry","Watermelon","Apricot","Plum","Lemon","Blueberry","Raspberry","Tulip","Iris","Sunflower","Strawberry","Orchid","Lily","Hydrangea","Grapes","Violet","Dandelion","Rose"];
const STATE_NAMES={empty:"Empty",G1:"Sapling",G2:"Singular Harvest",G3:"Bountiful Harvest"};
const botan={},occlusion={},seedVariants={};let seedImage=null,plantMotion=true,dirty=true,lastPaint=0,drawnPlants=0,partDraws=0;
let counts={empty:0,G1:0,G2:0,G3:0};
const slotList=DYNAMIC.slots.map(s=>({...s,slot_id:'SLOT-'+String(s.i+1).padStart(4,'0'),x:s.ground_x_U*U,y:s.ground_y_U*U}));
const sortedSlots=slotList.slice().sort((a,b)=>a.y-b.y||a.i-b.i);
const scenes=DYNAMIC.scenes;
function hash32(s){let h=2166136261;for(let i=0;i<s.length;i++){h^=s.charCodeAt(i);h=Math.imul(h,16777619);}return h>>>0;}
function random01(seed,salt){let x=hash32(seed+'|'+salt);x^=x>>>16;x=Math.imul(x,0x7feb352d);x^=x>>>15;x=Math.imul(x,0x846ca68b);x^=x>>>16;return (x>>>0)/4294967296;}
for(const s of slotList){let key=s.cell+'|'+s.asset_id;s.phase=TAU*random01(key,'phase');s.duration=4*(.85+.30*random01(key,'duration'));s.amplitude=.85+.30*random01(key,'amp');}
// Read-only public database boundary. No owner session or write operations in Biome Mode.
const CONFIG_KEY='skilltreefarm.public-biome.v0.0';
let connection=null,livePlots=new Map(),liveStates=new Map(),hasSnapshot=false,connectionBusy=false,plotTicket=0,stale=false;
const setup=document.getElementById('connectDialog'), connectForm=document.getElementById('connectForm'), connectionStatus=document.getElementById('connectionStatus'), refreshButton=document.getElementById('refreshLive'), connectButton=document.getElementById('connectButton'), connectError=document.getElementById('connectError');
function safeHttps(value,driveOnly=false){if(typeof value!=='string')return null;try{const u=new URL(value);return u.protocol==='https:'&&!u.username&&!u.password&&(!driveOnly||(['drive.google.com','docs.google.com'].includes(u.hostname)&&u.pathname.length>1))?u.href:null;}catch{return null;}}
function parseConfig(rawUrl,rawKey){
 let u;try{u=new URL(rawUrl.trim());}catch{throw Error('Enter the Supabase Project URL.');}
 if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(u.origin)||u.pathname!=='/'||u.search||u.hash||u.username||u.password)throw Error('Use the project URL, such as https://your-project.supabase.co, without any additional path.');
 const key=rawKey.trim();let legacy=false;
 if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(key)){
  try{const parts=key.split('.');if(parts.length!==3)throw Error();const payload=JSON.parse(atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')));if(payload.role!=='anon')throw Error();legacy=true;}catch{throw Error('Use a publishable key (sb_publishable_…) or the legacy anon key. Never use a secret or service-role key.');}
 }
 return {url:u.origin,key,legacy};
}
async function rpc(cfg,name,args){
 const ctl=new AbortController(),timer=setTimeout(()=>ctl.abort(),15000);
 try{
  const headers={'apikey':cfg.key,'Content-Type':'application/json','Accept':'application/json'};
  if(cfg.legacy)headers.Authorization='Bearer '+cfg.key;
  let res;try{res=await fetch(cfg.url+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(args),credentials:'omit',cache:'no-store',redirect:'error',referrerPolicy:'no-referrer',signal:ctl.signal});}catch{throw Error('Unable to reach the database. Check your network and project URL.');}
  if(!res.ok)throw Error(res.status===401||res.status===403?'Access denied. Check the public key and RPC permissions.':res.status===404?'Public RPC not found. Check the project and Script 07.':'Database request failed (HTTP '+res.status+').');
  try{return await res.json();}catch{throw Error('The database did not return valid JSON.');}
 }finally{clearTimeout(timer);}
}
const validState=st=>['Empty','G1','G2','G3'].includes(st);
const nonempty=x=>typeof x==='string'&&x.trim().length>0;
function validateSnapshot(data){
 const fail=()=>{throw Error('Database layout differs from the frozen v0.0 world. No new data was applied.');};
 if(data?.version!=='v0.0'||!Array.isArray(data.plots)||data.plots.length!==40||!Array.isArray(data.slots)||data.slots.length!==744)fail();
 const plots=new Map(),states=new Map();
 for(const p of data.plots){
  if(!p||!Object.hasOwn(BIOME.plots,p.plot_id)||plots.has(p.plot_id))fail();
  const frozen=BIOME.plots[p.plot_id];
  if(p.crop_id!==frozen.Crop_ID||p.asset_id!==frozen.asset_id||p.plot_zone!==frozen.Plot_Zone||p.harvest_asset_reference!==frozen.Harvest_Asset||!nonempty(p.crop_name)||!nonempty(p.plot_name)||typeof p.plot_description!=='string')fail();
  plots.set(p.plot_id,p);
 }
 for(const r of data.slots){
  if(!r||!Number.isInteger(r.render_index))fail();
  const s=slotList[r.render_index];
  if(!s||s.slot_id!==r.slot_id||s.plot_id!==r.plot_id||states.has(r.slot_id)||!validState(r.growth_state)||!Number.isFinite(r.ground_x_u)||!Number.isFinite(r.ground_y_u)||Math.abs(r.ground_x_u-s.ground_x_U)>1e-8||Math.abs(r.ground_y_u-s.ground_y_U)>1e-8)fail();
  states.set(r.slot_id,r.growth_state==='Empty'?'empty':r.growth_state);
 }
 return {plots,states};
}
function growth(s){return liveStates.get(s.slot_id)??'empty';}
function recount(){counts={empty:0,G1:0,G2:0,G3:0};if(hasSnapshot)for(const s of slotList)counts[growth(s)]++;dirty=true;status();}
function setConnectionStatus(label,isStale=false){connectionStatus.textContent=label;connectionStatus.dataset.stale=String(isStale);}
function updateControls(){plotJump.disabled=!hasSnapshot;refreshButton.disabled=!connection||connectionBusy;connectButton.disabled=connectionBusy;document.getElementById('submitConnect').disabled=connectionBusy;updateIntegratedControls();}
function applySnapshot(snapshot){livePlots=snapshot.plots;liveStates=snapshot.states;hasSnapshot=true;stale=false;recount();const old=plotJump.value;const first=document.createElement('option');first.value='';first.textContent='Find a plot…';plotJump.replaceChildren(first);for(const p of [...livePlots.values()].sort((a,b)=>a.crop_name.localeCompare(b.crop_name))){const opt=document.createElement('option');opt.value=p.plot_id;opt.textContent=p.crop_name+' — '+p.plot_name;plotJump.append(opt);}plotJump.value=livePlots.has(old)?old:'';setConnectionStatus('Live');updateControls();}
function showConnectError(message){connectError.textContent=message;connectError.hidden=false;}
function showSetup(){if(!setup.open){connectError.hidden=true;if(connection){document.getElementById('projectUrl').value=connection.url;document.getElementById('publicKey').value=connection.key;}setup.showModal();}}
async function connectTo(cfg,remember=false){
 if(connectionBusy||mergedOwner||mergedTreeBusy)return false;connectionBusy=true;updateControls();connectError.hidden=true;setConnectionStatus('Connecting…');
 try{const snapshot=validateSnapshot(await rpc(cfg,'get_public_biome_snapshot',{}));connection=cfg;plotTicket++;applySnapshot(snapshot);tellShell('connected',{url:cfg.url,key:cfg.key});try{if(remember)localStorage.setItem(CONFIG_KEY,JSON.stringify({url:cfg.url,key:cfg.key}));else localStorage.removeItem(CONFIG_KEY);}catch{}if(setup.open)setup.close();return true;}
 catch(e){showConnectError(e.message);if(connection){stale=true;setConnectionStatus('Connection issue · last loaded',true);}else setConnectionStatus('Not connected',true);return false;}
 finally{connectionBusy=false;updateControls();}
}
async function refreshSnapshot(){
 if(!connection||connectionBusy)return;connectionBusy=true;updateControls();setConnectionStatus('Refreshing…');
 try{const snapshot=validateSnapshot(await rpc(connection,'get_public_biome_snapshot',{}));applySnapshot(snapshot);if(selectedPlot&&dialog.open)await populatePlot(selectedPlot);}
 catch(e){stale=true;setConnectionStatus('Connection issue · last loaded',true);if(dialog.open){++plotTicket;badgeGrid.replaceChildren();showNotice(e.message+' Refresh to try again.');}}
 finally{connectionBusy=false;updateControls();}
}
connectForm.onsubmit=async e=>{e.preventDefault();try{const cfg=parseConfig(document.getElementById('projectUrl').value,document.getElementById('publicKey').value);await connectTo(cfg,document.getElementById('rememberConnection').checked);}catch(e){showConnectError(e.message);}};
connectButton.onclick=showSetup;refreshButton.onclick=refreshSnapshot;document.getElementById('closeConnect').onclick=()=>setup.close();
async function startConnection(){
 updateControls();
 const preset=window.STF_PUBLIC_CONFIG??{};
 if(preset.projectUrl||preset.publishableKey){
  let fixed;try{fixed=parseConfig(preset.projectUrl,preset.publishableKey);}
  catch{setConnectionStatus('Invalid deployment configuration',true);connectButton.hidden=true;return;}
  // Hosted visitors use the configured public project, not a personal setting.
  connectButton.hidden=true;
  const ok=await connectTo(fixed,false);
  if(!ok){setConnectionStatus('Connection unavailable · reload to retry',true);}
  return;
 }
 let saved=null;try{saved=JSON.parse(localStorage.getItem(CONFIG_KEY)||'null');}catch{}if(saved){try{const cfg=parseConfig(saved.url,saved.key);if(await connectTo(cfg,true))return;}catch{}}showSetup();}

const dialog=document.getElementById('plotDialog'), badgeGrid=document.getElementById('badgeGrid'), badgeNotice=document.getElementById('badgeNotice'), plotJump=document.getElementById('plotJump');
let selectedPlot=null;
const byPlot=new Map(Object.keys(BIOME.plots).map(id=>[id,slotList.filter(s=>s.plot_id===id).sort((a,b)=>a.i-b.i)]));
const plotShapes=Object.entries(BIOME.plots).map(([id,p])=>{const polys=p.geometry_px;const points=polys.flat(2);return {id,polys,bounds:[Math.min(...points.map(x=>x[0])),Math.min(...points.map(x=>x[1])),Math.max(...points.map(x=>x[0])),Math.max(...points.map(x=>x[1]))]};});
function inRing(x,y,ring){let inside=false;for(let i=0,j=ring.length-1;i<ring.length;j=i++){const [ax,ay]=ring[i],[bx,by]=ring[j];if((ay>y)!==(by>y)&&x<(bx-ax)*(y-ay)/(by-ay)+ax)inside=!inside;}return inside;}
function plotAt(x,y){for(const {id,polys,bounds:[l,t,r,b]} of plotShapes){if(x<l||x>r||y<t||y>b)continue;for(const rings of polys)if(inRing(x,y,rings[0])&&!rings.slice(1).some(r=>inRing(x,y,r)))return id;}
 for(let i=sortedSlots.length-1;i>=0;i--){const s=sortedSlots[i],st=growth(s);if(st==='empty')continue;const sc=scenes[s.asset_id+'::'+st],g=sc.ground,b=sc.bounds;if(x>=s.x+(b[0]-g[0])*U&&x<=s.x+(b[2]-g[0])*U&&y>=s.y+(b[1]-g[1])*U&&y<=s.y+(b[3]-g[1])*U)return s.plot_id;}return null;
}
function pickPlot(px,py){const id=plotAt((px-cam.x)/cam.scale,(py-cam.y)/cam.scale);if(id)openPlot(id);}
function clearNotice(){badgeNotice.hidden=true;badgeNotice.replaceChildren();}
function showNotice(text){badgeNotice.textContent=text;badgeNotice.hidden=false;}
function openLink(link){window.open(link,'_blank','noopener,noreferrer');}
function openCertificate(row){if(row.certificate_url){openLink(row.certificate_url);return;}showNotice(row.growth_state==='G1'?'Course started. Its certificate will become available after completion.':'The certificate has not been shared publicly.');}
function openProject(row){const links=row.evidence_urls;if(links.length===1){openLink(links[0]);return;}if(!links.length){showNotice('No project evidence has been shared publicly.');return;}badgeNotice.replaceChildren();const heading=document.createElement('div');heading.textContent='Project evidence — '+row.course_name;badgeNotice.append(heading);links.forEach((href,i)=>{const a=document.createElement('a');a.href=href;a.target='_blank';a.rel='noopener noreferrer';a.textContent='Evidence '+(i+1);a.className='evidence-link';badgeNotice.append(a);});badgeNotice.hidden=false;}
function makeBadge(row){
 const tech=row.technology_name,st=row.growth_state;const wrap=document.createElement('div');wrap.className='badge';wrap.dataset.growth=st;
 const b=document.createElement('button');b.type='button';b.className='badge-main';b.title=row.course_name+' – '+tech+' – '+STATE_NAMES[st];b.setAttribute('aria-label',b.title+(row.certificate_url?' — open certificate':st==='G1'?' (in progress)':' — certificate not publicly shared'));
 const ring=document.createElement('span');ring.className='medal';const face=document.createElement('span');face.className='medal-face';
 if(Object.hasOwn(TECH_ICONS,row.technology_id)){const icon=document.createElement('img');icon.className='tech-logo';icon.src=TECH_ICONS[row.technology_id];icon.alt=tech;icon.draggable=false;face.append(icon);}else{const fallback=document.createElement('span');fallback.textContent=tech.slice(0,3);face.append(fallback);}ring.append(face);
 const name=document.createElement('span');name.className='course-name';name.textContent=row.course_name;
 const label=document.createElement('span');label.className='tech-name';label.textContent=tech;b.append(ring,name,label);b.onclick=()=>openCertificate(row);wrap.append(b);
 if(st==='G3'&&row.evidence_urls.length){const star=document.createElement('button');star.className='evidence-star';star.type='button';star.textContent='★';star.title='Open project evidence — '+row.course_name;star.setAttribute('aria-label',star.title);star.onclick=e=>{e?.stopPropagation();openProject(row);};wrap.append(star);}
 return wrap;
}
function validateDiscoveries(id,data){
 if(!Array.isArray(data))throw Error('Invalid discovery response.');
 const slots=new Set(byPlot.get(id).map(s=>s.slot_id)),seen=new Set(),courses=new Set();
 return data.map(r=>{
  if(!r||!slots.has(r.slot_id)||seen.has(r.slot_id)||courses.has(r.course_id)||!nonempty(r.course_id)||!nonempty(r.course_name)||!nonempty(r.technology_name)||!nonempty(r.technology_id)||!['G1','G2','G3'].includes(r.growth_state)||!Array.isArray(r.evidence_urls))throw Error('Discovery response does not match this plot.');
  seen.add(r.slot_id);courses.add(r.course_id);
  return {slot_id:r.slot_id,course_name:r.course_name,technology_id:r.technology_id,technology_name:r.technology_name,growth_state:r.growth_state,certificate_url:r.growth_state==='G1'?null:safeHttps(r.certificate_url,true),evidence_urls:r.growth_state==='G3'?[...new Set(r.evidence_urls.map(x=>safeHttps(x)).filter(Boolean))]:[]};
 });
}
function badgeMessage(message){badgeGrid.replaceChildren();const el=document.createElement('div');el.className='empty-badges';el.textContent=message;badgeGrid.append(el);}
async function populatePlot(id){
 const p=livePlots.get(id);if(!p)return;selectedPlot=id;const ticket=++plotTicket;const cfg=connection;clearNotice();
 document.getElementById('plotTitle').textContent=p.crop_name+' ● '+p.plot_name;document.getElementById('plotDescription').textContent=p.plot_description;
 const crop=document.getElementById('cropIcon'), art=DYNAMIC.botanical_art[p.harvest_asset_reference];if(art){crop.src=art.src;crop.hidden=false;}else crop.hidden=true;
 badgeMessage('Loading discoveries…');dialog.querySelector('.modal-body').scrollTop=0;
 try{
  const discoveries=validateDiscoveries(id,await rpc(cfg,'get_public_plot_discoveries',{p_plot_id:id}));if(ticket!==plotTicket||selectedPlot!==id||cfg!==connection||!dialog.open)return;
  for(const s of byPlot.get(id))liveStates.set(s.slot_id,'empty');for(const r of discoveries)liveStates.set(r.slot_id,r.growth_state);recount();
  badgeGrid.replaceChildren();if(!discoveries.length)badgeMessage('No discoveries yet.');else for(const row of discoveries)badgeGrid.append(makeBadge(row));
 }catch(e){if(ticket!==plotTicket||selectedPlot!==id||!dialog.open)return;badgeMessage('Unable to load discoveries.');showNotice(e.message+' Close and reopen this plot to retry.');}
}
function openPlot(id){if(!hasSnapshot||!livePlots.has(id))return;clearHover();if(!dialog.open)dialog.showModal();return populatePlot(id);}
function closePlot(){if(dialog.open)dialog.close();}
document.getElementById('closePlot').onclick=closePlot;
dialog.addEventListener('close',()=>{++plotTicket;selectedPlot=null;plotJump.value='';clearNotice();badgeGrid.replaceChildren();});
dialog.addEventListener('click',e=>{if(e.target===dialog){const r=dialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)closePlot();}});
plotJump.onchange=()=>{const id=plotJump.value;if(!id||!hasSnapshot)return;const sh=plotShapes.find(x=>x.id===id);if(sh){const [l,t,r,b]=sh.bounds;moveTo((l+r)/2,(t+b)/2,Math.max(cam.scale,1));}openPlot(id);};

function loadImg(src){return new Promise((resolve,reject)=>{let im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(new Error('Unable to load embedded asset'));im.src=src;});}
function makeOcclusion(o){const [l,t,r,b]=o.rect;const path=new Path2D();path.rect(l,t,r-l,b-t);for(const [x,y,w,h] of o.clipRects)path.rect(l+x,t+y,w,h);return {rect:o.rect,path};}
async function loadPlants(){await Promise.all([
 ...Object.entries(DYNAMIC.botanical_art).map(async([id,o])=>{botan[id]={image:await loadImg(o.src),bbox:o.bbox,size:o.size};}),
 ...Object.entries(DYNAMIC.occlusion).map(([id,o])=>{occlusion[id]=makeOcclusion(o);}),
 ...Object.entries(DYNAMIC.seed_occlusion).map(async([id,src])=>{seedVariants[id]=await loadImg(src);}),
 (async()=>{seedImage=await loadImg(DYNAMIC.seedbed_src);})()
]);}
function around(c,p,a){if(!a)return;c.translate(p[0],p[1]);c.rotate(a);c.translate(-p[0],-p[1]);}
function theta(amp,base,phase,scale){return plantMotion?amp*PI/180*scale*Math.sin(base+(phase||0)):0;}
// At far zooms, cache contiguous stationary or shared-parent layer runs in a small
// offscreen canvas. Their hierarchy and relative transforms remain the authored ones.
const runCache=new Map();
function getRuns(key,sc){if(runCache.has(key))return runCache.get(key);let runs=[];
 for(const p of sc.instances){const group=p.group??null,local=p.amplitude_deg!==0;let r=runs[runs.length-1];
 if(!local&&r&&!r.local&&r.group===group)r.items.push(p);
 else runs.push({group,local,items:[p]});}
 const [l,t,r,b]=sc.bounds,rt=U;
 for(const run of runs){if(run.local||run.items.length===1)continue;
  const x0=Math.floor(l*rt)-3,y0=Math.floor(t*rt)-3,x1=Math.ceil(r*rt)+3,y1=Math.ceil(b*rt)+3;
  const can=document.createElement('canvas');can.width=x1-x0;can.height=y1-y0;const c=can.getContext('2d');c.imageSmoothingEnabled=true;c.imageSmoothingQuality='high';
  c.setTransform(rt,0,0,rt,-x0,-y0);
  for(const p of run.items){const m=p.source_pixel_to_world_U;c.save();c.transform(m[0][0],m[1][0],m[0][1],m[1][1],m[0][2],m[1][2]);c.drawImage(botan[p.component_id].image,0,0);c.restore();}
  run.cache=can;run.cacheRect=[x0/rt,y0/rt,can.width/rt,can.height/rt];
 }
 runCache.set(key,runs);return runs;
}
function drawComponent(c,p,phase,amp){const im=botan[p.component_id];if(!im)return;c.save();around(c,p.local_pivot_U,theta(p.amplitude_deg,phase,p.phase_rad,amp));const m=p.source_pixel_to_world_U;c.transform(m[0][0],m[1][0],m[0][1],m[1][1],m[0][2],m[1][2]);c.drawImage(im.image,0,0);c.restore();partDraws++;}
function renderParts(c,s,st,t,cacheAllowed){
 const k=s.asset_id+'::'+st,sc=scenes[k];if(!sc)return;const phase=s.phase+TAU*t/s.duration,amp=s.amplitude;
 c.save();c.translate(s.x,s.y);c.scale(U,U);c.translate(-sc.ground[0],-sc.ground[1]);
 if(cacheAllowed){
  for(const r of getRuns(k,sc)){const g=r.group?sc.groups.find(x=>x.group_id===r.group):null;c.save();if(g)around(c,g.pivot_U,theta(g.amplitude_deg,phase,g.phase_rad,amp));if(r.cache){c.drawImage(r.cache,...r.cacheRect);partDraws++;}else for(const p of r.items)drawComponent(c,p,phase,amp);c.restore();}
 }else{
  for(const p of sc.instances){c.save();const g=p.group?sc.groups.find(x=>x.group_id===p.group):null;if(g)around(c,g.pivot_U,theta(g.amplitude_deg,phase,g.phase_rad,amp));drawComponent(c,p,phase,amp);c.restore();}
 }
 c.restore();
}
function plantBounds(s){return s.rect;}
function rectInView(r){return r[2]>=-cam.x/cam.scale&&r[0]<=(vp.clientWidth-cam.x)/cam.scale&&r[3]>=-cam.y/cam.scale&&r[1]<=(vp.clientHeight-cam.y)/cam.scale;}
function drawPlants(t){drawnPlants=0;partDraws=0;if(!hasSnapshot)return;let inViewSlots=sortedSlots.filter(s=>rectInView(s.rect));
 let useCache=cam.scale*dpr<.72;
 ctx.imageSmoothingQuality=useCache?'medium':'high';
 // Empty seedbeds occupy the ground layer below the plant silhouettes.
 for(const s of inViewSlots){if(growth(s)!=='empty')continue;const im=seedVariants[s.i]??seedImage;if(im)ctx.drawImage(im,Math.round(s.x)-Math.floor(im.width/2),Math.round(s.y-.1*U)-Math.floor(im.height/2));}
 for(const s of inViewSlots){let st=growth(s);if(st==='empty')continue;drawnPlants++;
  const oc=occlusion[s.i];
  if(!oc){renderParts(ctx,s,st,t,useCache);continue;}
  ctx.save();ctx.clip(oc.path,'evenodd');renderParts(ctx,s,st,t,useCache);ctx.restore();
 }

}

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), mod=(x,m)=>((x%m)+m)%m, smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
function minZoom(){return Math.min(vp.clientWidth/W,vp.clientHeight/H);}
function axisClamp(offset,view,world){return world<=view?(view-world)/2:clamp(offset,view-world,0);}
function constrainCamera(){cam.scale=clamp(cam.scale,minZoom(),5);cam.x=axisClamp(cam.x,vp.clientWidth,W*cam.scale);cam.y=axisClamp(cam.y,vp.clientHeight,H*cam.scale);}
function status(){document.getElementById('zoomValue').textContent=Math.round(cam.scale*100)+'%';}
function apply(){constrainCamera();updatePlotHover();dirty=true;img.style.transform='translate('+cam.x+'px,'+cam.y+'px) scale('+cam.scale+')';status();}
let prevView={w:0,h:0};
function resizeCanvas(){dpr=Math.min(2,window.devicePixelRatio||1);cv.width=Math.max(1,Math.round(vp.clientWidth*dpr));cv.height=Math.max(1,Math.round(vp.clientHeight*dpr));prevView={w:vp.clientWidth,h:vp.clientHeight};}
function resizePreservingView(){let x=(prevView.w/2-cam.x)/cam.scale,y=(prevView.h/2-cam.y)/cam.scale;resizeCanvas();moveTo(x,y,cam.scale);}
function fit(){following=null;cam.scale=minZoom();cam.x=(vp.clientWidth-W*cam.scale)/2;cam.y=(vp.clientHeight-H*cam.scale)/2;apply();}
function moveTo(x,y,scale){following=null;cam.scale=clamp(scale,minZoom(),5);cam.x=vp.clientWidth/2-x*cam.scale;cam.y=vp.clientHeight/2-y*cam.scale;apply();}
function home(){moveTo(CENTERS.home[0],CENTERS.home[1],1);}
function zoom(f,x=vp.clientWidth/2,y=vp.clientHeight/2){following=null;let old=cam.scale;cam.scale=clamp(old*f,minZoom(),5);let k=cam.scale/old;cam.x=x-(x-cam.x)*k;cam.y=y-(y-cam.y)*k;apply();}
function jump(n){if(n==='home'){home();return;}const c=CENTERS[n];moveTo(c[0],c[1],Math.max(cam.scale,Math.min(1.5,Math.max(vp.clientWidth/(W*.42),vp.clientHeight/(H*.42)))));}
function closeup(x,y){moveTo(x,y,Math.max(.8,Math.min(1.7,Math.min(vp.clientWidth/410,vp.clientHeight/360))));}


function local(e){const r=vp.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
function startAnchor(){const a=[...points.values()];anchor=a.length===1?{x:a[0].x,y:a[0].y,cx:cam.x,cy:cam.y}:a.length>=2?{dist:Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y),mx:(a[0].x+a[1].x)/2,my:(a[0].y+a[1].y)/2,scale:cam.scale,cx:cam.x,cy:cam.y}:null;}
let interactionMode='click',maxPointerTravel=0,wasMulti=false,hoveredPlot=null,lastHoverPointer=null;
function setHoveredPlot(id){if(hoveredPlot===id)return;hoveredPlot=id;vp.classList.toggle('plot-hover',!!id);dirty=true;}
function clearHover(){lastHoverPointer=null;setHoveredPlot(null);}
function updatePlotHover(){if(!hasSnapshot||interactionMode!=='click'||dialog.open||points.size||!lastHoverPointer){setHoveredPlot(null);return;}
 const {x,y}=lastHoverPointer;
 setHoveredPlot(x>=0&&y>=0&&x<vp.clientWidth&&y<vp.clientHeight?plotAt((x-cam.x)/cam.scale,(y-cam.y)/cam.scale):null);
}
function drawPlotHover(){
 if(!hoveredPlot||interactionMode!=='click'||dialog.open)return;
 const shape=plotShapes.find(s=>s.id===hoveredPlot);if(!shape)return;
 ctx.save();ctx.beginPath();for(const rings of shape.polys)for(const ring of rings){
 if(!ring.length)continue;ctx.moveTo(ring[0][0],ring[0][1]);for(let i=1;i<ring.length;i++)ctx.lineTo(ring[i][0],ring[i][1]);ctx.closePath();
 }
 ctx.strokeStyle='#80CEFF';ctx.lineWidth=3.5/cam.scale;ctx.lineJoin='round';ctx.lineCap='round';ctx.shadowBlur=0;ctx.globalAlpha=1;ctx.stroke();ctx.restore();
}
const modeClick=document.getElementById('modeClick'),modePan=document.getElementById('modePan');
function setMode(mode){clearHover();interactionMode=mode==='pan'?'pan':'click';modeClick.setAttribute('aria-pressed',String(interactionMode==='click'));modePan.setAttribute('aria-pressed',String(interactionMode==='pan'));vp.classList.toggle('pan-mode',interactionMode==='pan');points.clear();anchor=null;clickAnchor=null;vp.classList.remove('drag');}
modeClick.onclick=()=>setMode('click');modePan.onclick=()=>setMode('pan');
vp.addEventListener('pointerdown',e=>{
 if(e.target.closest('.map-controls'))return;clearHover();following=null;
 if(!points.size){clickAnchor=local(e);maxPointerTravel=0;wasMulti=false;}else{wasMulti=true;clickAnchor=null;}
 vp.setPointerCapture(e.pointerId);points.set(e.pointerId,local(e));startAnchor();if(interactionMode==='pan'||points.size>1)vp.classList.add('drag');
});
vp.addEventListener('pointermove',e=>{
 if(!points.has(e.pointerId)){
  if(e.pointerType==='touch'||e.target.closest('.map-controls')){clearHover();return;}
  lastHoverPointer=local(e);updatePlotHover();return;
 }
 points.set(e.pointerId,local(e));const a=[...points.values()];if(!anchor)return;
 if(clickAnchor)maxPointerTravel=Math.max(maxPointerTravel,Math.hypot(a[0].x-clickAnchor.x,a[0].y-clickAnchor.y));
 if(a.length===1){if(interactionMode!=='pan')return;cam.x=anchor.cx+a[0].x-anchor.x;cam.y=anchor.cy+a[0].y-anchor.y;}
 else if(a.length>=2&&anchor.dist>0){wasMulti=true;const mx=(a[0].x+a[1].x)/2,my=(a[0].y+a[1].y)/2,dist=Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y);cam.scale=clamp(anchor.scale*dist/anchor.dist,minZoom(),5);const k=cam.scale/anchor.scale;cam.x=mx-(anchor.mx-anchor.cx)*k;cam.y=my-(anchor.my-anchor.cy)*k;}
 apply();
});
function endPointer(e){if(!points.has(e.pointerId))return;const p=local(e);if(e.type==='pointerup'&&interactionMode==='click'&&!wasMulti&&points.size===1&&clickAnchor&&maxPointerTravel<6&&Math.hypot(p.x-clickAnchor.x,p.y-clickAnchor.y)<6)pickPlot(p.x,p.y);clickAnchor=null;points.delete(e.pointerId);startAnchor();if(!points.size)vp.classList.remove('drag');}
vp.addEventListener('pointerup',endPointer);vp.addEventListener('pointercancel',endPointer);vp.addEventListener('pointerleave',clearHover);
vp.addEventListener('wheel',e=>{if(e.target.closest('.map-controls'))return;e.preventDefault();const p=local(e);zoom(e.deltaY<0?1.12:1/1.12,p.x,p.y);},{passive:false});
document.getElementById('home').onclick=home;document.getElementById('zin').onclick=()=>zoom(1.25);document.getElementById('zout').onclick=()=>zoom(.8);
setMode('click');

window.addEventListener('resize',resizePreservingView);
function loadSprite([id,entry]){return new Promise((resolve,reject)=>{let im=new Image();im.onload=()=>{assets[id]={image:im,bbox:entry.bbox};resolve();};im.onerror=()=>reject(new Error('Cannot decode '+id));im.src=entry.src;});}
function part(id,x,y,width,opts={}){
 const p=assets[id];if(!p)return;
 const [sx,sy,sw,sh]=p.bbox,h=width*sh/sw;
 const ax=opts.ax??.5,ay=opts.ay??.5,scaleX=opts.scaleX??1,scaleY=opts.scaleY??1;
 ctx.save();ctx.translate(x,y);ctx.rotate(opts.rot??0);ctx.scale(scaleX,scaleY);ctx.globalAlpha=clamp(opts.alpha??1,0,1);
 ctx.drawImage(p.image,sx,sy,sw,sh,-ax*width,-ay*h,width,h);ctx.restore();drawCount++;
}
function inView(x,y,pad){return x+pad>=-cam.x/cam.scale&&x-pad<=(vp.clientWidth-cam.x)/cam.scale&&y+pad>=-cam.y/cam.scale&&y-pad<=(vp.clientHeight-cam.y)/cam.scale;}
function smoke(t){
 const [x,y]=SPEC.chimney_socket_px,sp=S.smoke;
 if(!inView(x,y-70,180))return;
 let puffs=Array.from({length:sp.puffs},(_,i)=>({i,p:mod(t/sp.period_s+i/sp.puffs,1)})).sort((a,b)=>b.p-a.p);
 for(const {i,p} of puffs){let a=smooth(p/.11)*(1-smooth((p-.52)/.48))*.80,w=(.16+.30*p)*U, drift=(.13*p+.23*p*p)*U+Math.sin(p*PI*1.6+i*.45)*6*p;
  part(sp.components[i],x+drift,y-(.035+sp.rise_U*p)*U,w,{ay:1,rot:.13*p,alpha:a});}
}
function butterflies(t){S.butterfly.instances.forEach((a,i)=>{
 const age=mod(t+a.phase_s,a.cycle_s);if(age>a.flight_s)return;
 const alpha=smooth(age/1.2)*smooth((a.flight_s-age)/1.1),q=TAU*(t+a.phase_s)/a.period_s;
 const x=(a.center_U[0]+a.radius_U[0]*Math.sin(q)+.22*Math.sin(q*2.2+i))*U;
 const y=(a.center_U[1]+a.radius_U[1]*Math.sin(q*1.28+i*.9)+.13*Math.sin(q*3.6))*U;
 if(!inView(x,y,60))return;
 const rot=.22*Math.cos(q)+.14*Math.sin(q*1.7);
 ctx.save();ctx.translate(x,y);ctx.rotate(rot);
 const flap=.17+.83*Math.pow(Math.abs(Math.cos(TAU*(3.2+i*.15)*t+i*1.41)),.75);
 const wing=S.butterfly.wing_width_U*U*(1+.06*(i%4)),bw=S.butterfly.body_width_U*U*(1+.06*(i%4));
 part('ENV-056-02',-bw*.19,0,wing,{ax:.94,ay:.57,scaleX:flap,rot:-.10*(1-flap),alpha});
 part('ENV-056-03',bw*.19,0,wing,{ax:.06,ay:.57,scaleX:flap,rot:.10*(1-flap),alpha});
 part('ENV-056-01',0,0,bw,{ay:.56,alpha});ctx.restore();
});}
function birdPosition(a,i,t){const age=mod(t+a.phase_s,a.cycle_s),p=age/a.flight_s,margin=1.2*U;return {age,p,x:a.direction===1?-margin+p*(W+2*margin):W+margin-p*(W+2*margin),y:(a.base_y_U+1.20*Math.sin(TAU*p+i)+.27*Math.sin(TAU*p*2.4))*U};}
function birds(t){S.bird.instances.forEach((a,i)=>{
 const {age,p,x,y}=birdPosition(a,i,t);if(age>a.flight_s)return;
 if(!inView(x,y,100))return;
 const alpha=smooth(age/1.4)*smooth((a.flight_s-age)/1.4);
 const phase=TAU*(2.25+i*.13)*t+i*.7, flap=Math.sin(phase), glide=smooth((Math.sin(t*.58+i)+.05)*2);
 const flapMix=1-.72*glide, f=flap*flapMix;
 ctx.save();ctx.translate(x,y);ctx.scale(a.direction,1);ctx.rotate(.05*Math.cos(TAU*p)+.04*f);
 const bw=S.bird.body_width_U*U,ww=S.bird.wing_width_U*U;
 part('ENV-059-04',-bw*.37,bw*.055,S.bird.tail_width_U*U,{ax:.10,ay:.50,scaleX:-1,rot:.08*Math.cos(phase*.5),alpha});
 part('ENV-059-02',-bw*.03,-bw*.03,ww*.87,{ax:.13,ay:.6,scaleX:-1,scaleY:.74+.19*f,rot:-.43-.64*f,alpha});
 part('ENV-059-01',0,0,bw,{ay:.5,alpha});
 part('ENV-059-03',-bw*.035,bw*.05,ww,{ax:.12,ay:.65,scaleX:-1,scaleY:.74+.23*f,rot:.08+.78*f,alpha});
 ctx.restore();
});}
function leaves(t){S.leaf.instances.forEach((a,i)=>{
 const age=mod(t+a.phase_s,a.cycle_s);if(age>a.fall_s)return;
 const p=age/a.fall_s,alpha=smooth(p/.10)*(1-smooth((p-.86)/.14))*.93;
 const gust=.35*Math.sin(TAU*p*1.1+i*.71)+.50*Math.sin(TAU*p*.58+i*.3);
 const dir=i%3===0?-1:1;
 const x=(a.center_U[0]+dir*(3.1+.42*(i%4))*p+gust)*U;
 const y=(a.center_U[1]-.20+1.12*p+.27*Math.sin(TAU*p*1.5+i*.9)-.20*Math.sin(TAU*p*.7))*U;
 if(!inView(x,y,48))return;
 const rotate=dir*(-.6+2.25*p)+Math.sin(TAU*p*2.6+i*.9)*.52;
 part(i%2?'ENV-058-02':'ENV-058-01',x,y,(.13+.025*(i%3))*U,{rot:rotate,scaleX:.64+.36*Math.abs(Math.cos(TAU*p*1.7+i)),alpha});
});}
function cloudPosition(a,i,t){const width=a.width_U*U,p=mod(t/a.period_s+a.phase,1);return {width,x:-width/2+p*(W+width),y:a.y_U*U+12*Math.sin(TAU*p+i)};}
function clouds(t){S.cloud.instances.forEach((a,i)=>{
 const {width,x,y}=cloudPosition(a,i,t);
 if(!inView(x,y,width))return;
 part(a.component,x,y,width,{alpha:a.opacity});
});}
function draw(t){
 ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,cv.width,cv.height);
 ctx.setTransform(dpr*cam.scale,0,0,dpr*cam.scale,dpr*cam.x,dpr*cam.y);ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';
 drawCount=0;
 // Ambient airborne layers; clip to world, so nothing escapes the map.
 ctx.save();ctx.beginPath();ctx.rect(0,0,W,H);ctx.clip();drawPlants(t);
 if(visible.leaf)leaves(t);if(visible.butterfly)butterflies(t);if(visible.smoke)smoke(t);if(visible.bird)birds(t);if(visible.cloud)clouds(t);drawPlotHover();ctx.restore();
}
function loop(ms){if(last&&!paused&&!document.hidden){simTime+=Math.min((ms-last)/1000,.12);}last=ms;
 if(ready&&(dirty||(!paused&&ms-lastPaint>=(cam.scale*dpr<.72?33:16)))){lastPaint=ms;dirty=false;if(following){const b=following==='bird'?birdPosition(S.bird.instances[0],0,simTime):cloudPosition(S.cloud.instances[0],0,simTime);if(following==='bird'&&b.age>S.bird.instances[0].flight_s){following=null;}else{cam.x=vp.clientWidth/2-b.x*cam.scale;cam.y=vp.clientHeight/2-b.y*cam.scale;constrainCamera();img.style.transform='translate('+cam.x+'px,'+cam.y+'px) scale('+cam.scale+')';}}draw(simTime);frameCount++;}
 requestAnimationFrame(loop);
}
async function boot(){
 resizeCanvas();home();
 recount();const worldLoad=new Promise((res,rej)=>{img.onload=()=>res();img.onerror=()=>rej(new Error('World base could not be loaded'));img.src=DYNAMIC.background_src;});
 try{await Promise.all([worldLoad,loadPlants(),...Object.entries(ART).map(loadSprite)]);ready=true;document.getElementById('loading').hidden=true;requestAnimationFrame(loop);await startConnection();}
 catch(e){document.getElementById('loading').textContent=e.message;console.error(e);}
}
window.previewInfo=()=>({ready,simTime,paused,visible:{...visible},frameCount,drawCount,world:[W,H],scale:cam.scale,mode:'live',hasSnapshot,stale,assets:Object.keys(assets).length,source:SPEC.source,chimney:SPEC.chimney_socket_px,plants:drawnPlants,partDraws,counts:{...counts},slotCount:slotList.length,sceneCount:Object.keys(scenes).length,botanicalComponents:Object.keys(botan).length,selectedPlot,interactionMode,hoveredPlot,plotCount:Object.keys(BIOME.plots).length,plantMotion});
// Integrated navigation uses only public configuration and advisory UI state.
// Owner JWTs and private course records never cross the Tree Mode boundary.
let mergedActive=true,mergedOwner=false,mergedTreeBusy=false,refreshRequested=false;
const aboutDialog=document.getElementById('aboutDialog'),ownerEntry=document.getElementById('ownerEntry'),ownerExit=document.getElementById('ownerExit');
function tellShell(type,extra={}){window.parent.postMessage({stf:'v0.0',type,...extra},'*');}
function drainPublicRefresh(){
 if(!mergedActive||connectionBusy||!connection||!refreshRequested)return;
 refreshRequested=false;void refreshSnapshot();
}
function updateIntegratedControls(){
 ownerEntry.disabled=!hasSnapshot||connectionBusy||mergedTreeBusy;
 ownerEntry.textContent=mergedOwner?'Tree Mode':'Owner access';
 ownerEntry.setAttribute('aria-label',mergedOwner?'Switch to Tree Mode':'Open owner sign in');
 ownerExit.hidden=!mergedOwner;ownerExit.disabled=mergedTreeBusy||connectionBusy;
 if(mergedOwner||mergedTreeBusy){connectButton.disabled=true;connectButton.title='Sign out of Tree Mode before changing the database connection.';}else connectButton.title='Database connection settings';
 if(refreshRequested&&!connectionBusy&&mergedActive)queueMicrotask(drainPublicRefresh);
}
document.getElementById('aboutButton').onclick=()=>{if(!aboutDialog.open){aboutDialog.showModal();document.getElementById('aboutBody').scrollTop=0;}};
document.getElementById('closeAbout').onclick=()=>aboutDialog.close();
aboutDialog.addEventListener('click',e=>{if(e.target===aboutDialog){const r=aboutDialog.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)aboutDialog.close();}});
ownerEntry.onclick=()=>{if(!hasSnapshot||connectionBusy)return;tellShell('open-tree');};
ownerExit.onclick=()=>{if(mergedOwner&&!mergedTreeBusy)tellShell('sign-out');};
window.addEventListener('message',e=>{
 if(e.source!==window.parent||e.data?.stf!=='v0.0')return;
 const m=e.data;
 if(m.type==='tree-status'){mergedOwner=m.owner===true;mergedTreeBusy=m.busy===true;updateControls();}
 else if(m.type==='activate'){
  mergedActive=m.active===true;paused=!mergedActive;dirty=true;
  if(!mergedActive){clearHover();if(aboutDialog.open)aboutDialog.close();closePlot();}
  else if(m.refresh){refreshRequested=true;drainPublicRefresh();}
  updateControls();
 }
});

boot();
