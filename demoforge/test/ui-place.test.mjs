import { JSDOM, VirtualConsole } from 'jsdom';
import fs from 'fs';
const html = fs.readFileSync(new URL('../public/index.html', import.meta.url),'utf8');
const calls = [];
const vc = new VirtualConsole(); vc.on('jsdomError', (e)=>{ console.log('JSDOM ERROR', e.message); process.exitCode=1; });
const dom = new JSDOM(html, { url:'http://localhost:3000/', runScripts:'dangerously', pretendToBeVisual:true, virtualConsole: vc,
  beforeParse(w){ w.matchMedia=()=>({matches:false}); w.fetch = async (u, o)=>{ calls.push([u, o && o.body ? JSON.parse(o.body) : null]);
      if(u==='/api/config') return { ok:true, json: async()=>({netlify:false,vercel:false,cloudflare:false}) };
      if(u==='/api/pick') return { ok:true, json: async()=>({ id:'abc', url:'/pick/abc/index.html' }) };
      return { ok:false, json: async()=>({error:'x'}) }; };
    w.HTMLElement.prototype.scrollIntoView = function(){}; } });
const w = dom.window, $ = (id)=>w.document.getElementById(id);
const ok=(c,m)=>{ console.log(c?'✓':'✗', m); if(!c) process.exitCode=1; };
const tick=()=>new Promise(r=>setTimeout(r,20));
const fromFrame = (data)=>{ const ev = new w.MessageEvent('message', { data, source: $('pickFrame').contentWindow }); w.dispatchEvent(ev); };

const fromMobile = (data)=>{ w.dispatchEvent(new w.MessageEvent('message', { data, source: $('pickFrameM').contentWindow })); };

// 1. no URL -> friendly message, modal stays closed
$('pickBtn').click(); await tick();
ok($('pickModal').classList.contains('hide') && /Enter the publisher page URL/.test($('err').textContent), 'Pick without a URL shows a message and does not open');

// 2. single-page output: one picker instance, closes after Use
$('mode').value='responsive'; $('mode').dispatchEvent(new w.Event('change'));
ok($('pkTabs').classList.contains('hide'), 'no Desktop/Mobile tabs for a single responsive page');
$('url').value = 'https://pub.example/story';
$('pickBtn').click(); await tick(); await tick();
const pickCall = calls.find(c=>c[0]==='/api/pick');
ok(!$('pickModal').classList.contains('hide'), 'modal opens');
ok(pickCall && pickCall[1].device==='desktop' && pickCall[1].url==='https://pub.example/story', 'asks the server for a desktop picker copy of the URL');
ok(/\/pick\/abc\/index\.html\?t=/.test($('pickFrame').src), 'loads the picker copy in the iframe');
ok($('pickFrame').getAttribute('sandbox')==='allow-scripts', 'iframe is sandboxed (no same-origin)');
fromFrame({type:'pd-ready'});
ok($('pickOver').classList.contains('hide'), 'loading overlay hides when picker is ready');
fromFrame({type:'pd-pick', segs:[['article.post',0,1],['p',2,5]], label:'p  "two"', hasParent:true, hasChild:false});
ok($('pickSel').textContent==='article.post p[2]', 'shows the selector: '+$('pickSel').textContent);
ok(/2 of 5/.test($('pickNote').textContent), 'explains it is match 2 of 5');
ok(!$('pUse').disabled && !$('pParent').disabled && $('pChild').disabled, 'buttons enabled/disabled correctly');
document_radio: { const r=w.document.querySelector('input[name=ppos][value=before]'); r.checked=true; r.dispatchEvent(new w.Event('change')); }
$('pUse').click();
ok($('selector').value==='article.post p[2]', 'selector field filled');
ok($('position').value==='before', 'position set to Before');
ok($('preset').value==='custom', 'preset dropdown switched to custom');
ok($('pickModal').classList.contains('hide'), 'modal closes after Use');

// 3. second open reuses the loaded copy (no second server call)
const n = calls.filter(c=>c[0]==='/api/pick').length;
$('pickBtn').click(); await tick();
ok(calls.filter(c=>c[0]==='/api/pick').length===n, 'reopening reuses the same picker copy');
$('pickClose').click();

// 4. index base 0 + mobile pick
$('indexBase').value='0'; $('mode').value='separate'; $('mode').dispatchEvent(new w.Event('change'));
ok(!$('mobSelWrap').classList.contains('hide'), 'mobile selector row visible in separate mode');
$('pickBtnM').click(); await tick(); await tick(); await tick();
const picks = calls.filter(c=>c[0]==='/api/pick');
ok(picks.some(c=>c[1].device==='mobile'), 'mobile button asks for a mobile picker copy');
ok(!$('pkTabs').classList.contains('hide'), 'Desktop / Mobile tabs shown for separate pages');
ok(!$('pickWrapM').classList.contains('hide') && $('pickWrap').classList.contains('hide'), 'the mobile instance is the one in view');
ok($('pickWrapM').style.width==='430px', 'mobile picker is phone-width');
fromMobile({type:'pd-ready'});
ok($('pickOverM').classList.contains('hide'), 'mobile loading overlay hides when its picker is ready');
fromMobile({type:'pd-pick', segs:[['.list',0,1],['li',3,6]], label:'li', hasParent:true, hasChild:true});
ok($('pickSel').textContent==='.list li[2]', 'counting from 0 shows li[2] for the 3rd item: '+$('pickSel').textContent);
ok(/Use for mobile/.test($('pUse').textContent), 'button says Use for mobile');
$('pUse').click();
ok($('mobileSelector').value==='.list li[2]', 'mobile selector field filled');
ok($('selector').value==='article.post p[2]', 'desktop selector untouched');
ok(!$('pickModal').classList.contains('hide'), 'modal stays open so the other page can be picked');
// the desktop instance has its own selection
$('pkTabD').click();
ok($('pickSel').textContent==='Nothing selected yet' && /Use for desktop/.test($('pUse').textContent), 'desktop tab has its own (empty) selection');
fromFrame({type:'pd-pick', segs:[['h1',0,1]], label:'h1', hasParent:true, hasChild:false});
$('pUse').click();
ok($('selector').value==='h1' && $('mobileSelector').value==='.list li[2]', 'each page keeps its own selector');
$('pDone').click();
ok($('pickModal').classList.contains('hide'), 'Done closes the picker');

// 5. messages from other windows are ignored
const before = $('pickSel').textContent;
w.dispatchEvent(new w.MessageEvent('message', { data:{type:'pd-pick',segs:[['evil',0,1]],label:'x'}, source:w }));   // w is not one of our two frames
ok($('pickSel').textContent===before, 'messages from other windows are ignored');
// 6. server error shown inside modal
w.fetch = async (u)=> ({ ok:false, json: async()=>({ error:'The site blocked every automated browser', code:'BLOCKED' }) });
$('mode').value='responsive'; $('mode').dispatchEvent(new w.Event('change'));
$('url').value='https://other.example/a'; $('pickBtn').click(); await tick(); await tick();
ok(/blocked/.test($('pickOver').textContent) && !$('pickOver').classList.contains('hide'), 'a blocked site shows the error in the modal');
ok($('uploadBox').open===true, 'and opens the Upload saved page box');
setTimeout(()=>process.exit(process.exitCode||0),150);
