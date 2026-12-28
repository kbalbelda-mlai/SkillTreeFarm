"use strict";
const biome=document.getElementById('biomeFrame'),tree=document.getElementById('treeFrame');
let mode='biome',publicConfig=null,treeLoaded=false,treeReady=false,owner=false,treeBusy=false;
function send(frame,type,extra={}){frame.contentWindow?.postMessage({stf:'v0.0',type,...extra},'*');}
function frameActive(frame,active){frame.classList.toggle('active',active);frame.classList.toggle('inactive',!active);frame.inert=!active;if(active)frame.removeAttribute('aria-hidden');else frame.setAttribute('aria-hidden','true');}
function showTreeState(){send(biome,'tree-status',{owner,busy:treeBusy});}
function switchMode(target){
 if(!['biome','tree'].includes(target)||target===mode||treeBusy)return;
 if(target==='tree'&&!publicConfig)return;
 mode=target;frameActive(biome,mode==='biome');frameActive(tree,mode==='tree');
 if(target==='tree'){
  send(biome,'activate',{active:false});
  if(!treeLoaded){treeLoaded=true;tree.src="src/tree/index.html";}
  else if(treeReady){send(tree,'configure',{config:publicConfig});send(tree,'activate',{active:true,refresh:true});}
 }else{
  if(treeReady)send(tree,'activate',{active:false});
  send(biome,'activate',{active:true,refresh:true});
 }
}
window.addEventListener('message',e=>{
 const m=e.data;if(!m||m.stf!=='v0.0')return;
 if(e.source===biome.contentWindow){
  if(m.type==='connected'&&typeof m.url==='string'&&typeof m.key==='string'&&!owner&&!treeBusy){
   publicConfig={url:m.url,key:m.key};
   if(treeReady)send(tree,'configure',{config:publicConfig});
  }else if(m.type==='open-tree'&&mode==='biome')switchMode('tree');
  else if(m.type==='sign-out'&&owner&&treeReady&&!treeBusy)send(tree,'sign-out');
 }else if(treeLoaded&&e.source===tree.contentWindow){
  if(m.type==='tree-ready'){
   treeReady=true;if(publicConfig)send(tree,'configure',{config:publicConfig});
   send(tree,'activate',{active:mode==='tree',refresh:false});
  }else if(m.type==='tree-status'){
   owner=m.owner===true;treeBusy=m.busy===true;showTreeState();
  }else if(m.type==='open-biome'&&mode==='tree')switchMode('biome');
  else if(m.type==='signed-out'){owner=false;treeBusy=false;showTreeState();if(mode==='tree')switchMode('biome');else send(biome,'activate',{active:true,refresh:true});}
 }
});
// Advisory diagnostics only. The database, not this controller, authorizes all reads/writes.
window.integratedStatus=()=>({mode,connectionConfigured:!!publicConfig,treeLoaded,treeReady,owner,treeBusy});
frameActive(biome,true);frameActive(tree,false);biome.src="src/biome/index.html";
