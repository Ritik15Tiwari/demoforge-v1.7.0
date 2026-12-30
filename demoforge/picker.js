// Script injected into the "pick on page" copy of a publisher page.
// Runs inside a sandboxed iframe (no access to the tool). Talks to the tool only through postMessage.
//
// Page -> tool:   { type:'pd-ready' }
//                 { type:'pd-pick', segs:[[css, idx|0, count], ...], label, hasParent, hasChild }
//                 { type:'pd-removed', id, segs, label }   an element was hidden (remove mode)
//                 { type:'pd-clear' }                       the selection was cleared
// Tool -> page:   { type:'pd-cmd', cmd:'pos', pos:'before'|'after' }  |  'parent'  |  'child'
//                 { type:'pd-cmd', cmd:'mode', mode:'place'|'remove' }
//                 { type:'pd-cmd', cmd:'remove', id }       hide the selected element
//                 { type:'pd-cmd', cmd:'restore', id }      show it again (undo)
//                 { type:'pd-cmd', cmd:'hideSegs', id, segs }  hide the element with these segs (when the picker is reopened)
export const PICKER_SCRIPT = `(function(){
var S='data-pd-s', cur=null, marker=null, pos='after', stack=[], mode='place', gone={};
function mk(css){var e=document.createElement('div');e.setAttribute('data-pd-ui','1');e.style.cssText=css;document.documentElement.appendChild(e);return e;}
var hov=mk('position:fixed;z-index:2147483646;pointer-events:none;box-sizing:border-box;border:2px solid #4f46e5;background:rgba(79,70,229,.16);display:none');
var tip=mk('position:fixed;z-index:2147483647;pointer-events:none;background:#4f46e5;color:#fff;font:600 12px/1.3 ui-monospace,Menlo,Consolas,monospace;padding:3px 7px;border-radius:4px;max-width:80vw;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;display:none');
var sel=mk('position:fixed;z-index:2147483645;pointer-events:none;box-sizing:border-box;border:3px solid #059669;background:rgba(5,150,105,.12);display:none');
function theme(){
  var r=mode==='remove';
  hov.style.borderColor=r?'#dc2626':'#4f46e5';hov.style.background=r?'rgba(220,38,38,.14)':'rgba(79,70,229,.16)';
  tip.style.background=r?'#dc2626':'#4f46e5';
  sel.style.borderColor=r?'#dc2626':'#059669';sel.style.background=r?'rgba(220,38,38,.14)':'rgba(5,150,105,.12)';
}
function pickable(n){while(n&&n.nodeType===1){if(n.hasAttribute&&n.hasAttribute(S))return n;n=n.parentElement;}return null;}
function inUi(n){return !!(n&&n.closest&&n.closest('[data-pd-ui]'));}
function place(b,el){var r=el.getBoundingClientRect();b.style.display='block';b.style.left=r.left+'px';b.style.top=r.top+'px';b.style.width=r.width+'px';b.style.height=r.height+'px';return r;}
function label(el){var t=el.tagName.toLowerCase();if(el.id)t+='#'+el.id;else if(el.classList&&el.classList.length)t+='.'+[].slice.call(el.classList).slice(0,2).join('.');var x=(el.textContent||'').replace(/\\s+/g,' ').trim().slice(0,40);return x?t+'   "'+x+'"':t;}
function showTip(el,r){tip.textContent=(mode==='remove'?'\u2715 remove: ':'')+label(el);tip.style.display='block';var top=r.top-24;if(top<2)top=Math.min(r.bottom+4,innerHeight-24);tip.style.top=top+'px';tip.style.left=Math.max(2,Math.min(r.left,innerWidth-200))+'px';}
document.addEventListener('mousemove',function(e){
  if(inUi(e.target)){return;}
  var el=pickable(e.target);
  if(!el){hov.style.display='none';tip.style.display='none';return;}
  showTip(el,place(hov,el));
},true);
document.addEventListener('mouseleave',function(){hov.style.display='none';tip.style.display='none';},true);
function swallow(e){if(inUi(e.target))return;e.preventDefault();e.stopPropagation();}
['mousedown','mouseup','auxclick','dblclick','submit','contextmenu'].forEach(function(t){document.addEventListener(t,swallow,true);});
document.addEventListener('click',function(e){
  if(inUi(e.target))return;
  e.preventDefault();e.stopPropagation();
  var el=pickable(e.target);
  if(el)choose(el,true);
},true);
function mark(){
  if(marker){marker.remove();marker=null;}
  if(!cur)return;
  if(mode==='remove'){place(sel,cur);return;}
  marker=document.createElement('div');
  marker.setAttribute('data-pd-ui','1');
  marker.style.cssText='box-sizing:border-box;display:flex;align-items:center;justify-content:center;width:100%;max-width:640px;height:200px;margin:12px auto;border:3px dashed #4f46e5;border-radius:8px;background:rgba(79,70,229,.08);color:#4f46e5;font:700 16px system-ui,sans-serif;clear:both;float:none;position:relative;z-index:1';
  marker.textContent='\\u25B6 Your embed goes here';
  if(pos==='before')cur.before(marker);else cur.after(marker);
  place(sel,cur);
}
function segsOf(el){var d;try{d=JSON.parse(el.getAttribute(S));}catch(x){d=[];}return d;}
function findBySegs(segs){var key=JSON.stringify(segs),all=document.querySelectorAll('['+S+']');for(var i=0;i<all.length;i++){if(all[i].getAttribute(S)===key)return all[i];}return null;}
function hide(el,id){
  gone[id]={el:el,prev:el.style.getPropertyValue('display'),prio:el.style.getPropertyPriority('display')};
  el.style.setProperty('display','none','important');
  if(cur&&(cur===el||el.contains(cur))){cur=null;stack=[];if(marker){marker.remove();marker=null;}sel.style.display='none';hov.style.display='none';tip.style.display='none';parent.postMessage({type:'pd-clear'},'*');}
  else refresh();
}
function show(id){
  var g=gone[id];if(!g)return;delete gone[id];
  if(g.prev)g.el.style.setProperty('display',g.prev,g.prio);else g.el.style.removeProperty('display');
  if(!g.el.getAttribute('style'))g.el.removeAttribute('style');
  refresh();
}
function send(){
  var p=pickable(cur.parentElement);
  var d;try{d=JSON.parse(cur.getAttribute(S));}catch(x){d=[];}
  parent.postMessage({type:'pd-pick',segs:d,label:label(cur),hasParent:!!(p&&p!==document.body),hasChild:stack.length>0},'*');
}
function choose(el,reset){
  if(reset)stack=[];
  cur=el;mark();send();
  if(marker&&marker.scrollIntoView)marker.scrollIntoView({block:'nearest',behavior:'smooth'});
}
function refresh(){if(cur)place(sel,cur);}
addEventListener('scroll',refresh,true);addEventListener('resize',refresh);
addEventListener('message',function(e){
  if(e.source!==parent)return;
  var d=e.data||{};if(d.type!=='pd-cmd')return;
  if(d.cmd==='mode'){mode=d.mode==='remove'?'remove':'place';theme();mark();if(cur)send();else sel.style.display='none';}
  else if(d.cmd==='remove'&&cur){var rid=d.id,re=cur;hide(re,rid);parent.postMessage({type:'pd-removed',id:rid,segs:segsOf(re),label:label(re)},'*');}
  else if(d.cmd==='restore'){show(d.id);}
  else if(d.cmd==='hideSegs'){var f=findBySegs(d.segs);if(f)hide(f,d.id);}
  else if(d.cmd==='pos'){pos=d.pos==='before'?'before':'after';mark();if(marker&&marker.scrollIntoView)marker.scrollIntoView({block:'nearest',behavior:'smooth'});}
  else if(d.cmd==='parent'&&cur){var p=pickable(cur.parentElement);if(p&&p!==document.body){stack.push(cur);choose(p,false);}}
  else if(d.cmd==='child'&&stack.length){choose(stack.pop(),false);}
});
parent.postMessage({type:'pd-ready'},'*');
})();`;
