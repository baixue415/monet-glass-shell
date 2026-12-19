const fs=require('fs'),os=require('os'),path=require('path');
const ROOT='C:/Users/x2891/WorkBuddy/2026-11-17-13-27-25/monet-glass-shell';
const {launch,sleep,startServer}=require(path.join(ROOT,'test/cdp.js'));
(async()=>{
 const {srv,port}=await startServer(ROOT); const origin=`http://127.0.0.1:${port}`;
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'mgs-ext-'));
 const {child,cdp}=await launch(9382,profile,{w:1440,h:900});
 const ev=x=>cdp.eval(x);
 const nav=async u=>{cdp.events.length=0;await cdp.send('Page.navigate',{url:u});await cdp.waitEvent('Page.loadEventFired',8000);await sleep(1500);};
 await nav(origin+'/shell.html');
 const out={};
 // Q34: 按住空格后失去 keyup（模拟窗口失焦/切走）
 out.spaceLostKeyup=await ev(`(async () => {
   const r={};
   document.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',key:' ',bubbles:true}));
   await new Promise(r=>setTimeout(r,120));
   r.afterDown={comparing:document.body.classList.contains('comparing'),alpha:document.getElementById('vAlpha').textContent, shownAlpha:__glass.state.params.alpha};
   window.dispatchEvent(new Event('blur'));
   await new Promise(r=>setTimeout(r,120));
   r.afterBlur={comparing:document.body.classList.contains('comparing'),alpha:__glass.state.params.alpha, label:document.getElementById('vAlpha').textContent};
   document.getElementById('openSettings').click();
   await new Promise(r=>setTimeout(r,200));
   r.afterOpenSettings={comparing:document.body.classList.contains('comparing'),alpha:__glass.state.params.alpha, sliderVal:document.querySelector('.sl[data-k=alpha] input').value};
   return r;
 })()`);
 // modeSeg for ?mode=bogus + URL ?a=150/?a=-5 confirm
 await nav(origin+'/shell.html?mode=bogus');
 out.modeBogus=await ev(`({ mode:__glass.state.mode, active: __glass.state.mode, btnsOn:[...document.querySelectorAll('#modeSeg button')].map(b=>b.dataset.mode+':'+b.classList.contains('on')), ind:document.querySelector('#modeSeg .ind').style.transform, light:document.body.classList.contains('light') })`);
 // ratio vs ok contradiction on ?a=abc
 await nav(origin+'/shell.html?a=abc');
 out.alphaAbc=await ev(`(() => { const s=__glass.state; const r=s.results[2]; return { alpha:s.params.alpha, sample:{name:r.name,ratio:r.ratio,ok:r.ok,adjusted:r.adjusted,rcAlpha:r.alpha}, all:s.results.map(x=>x.ratio.toFixed(1)+':'+x.ok).slice(0,4), hint:document.getElementById('hintBar').textContent, aaFoot:document.getElementById('aaFoot').textContent, aaFirst:document.querySelector('#aaList .r') ? document.querySelector('#aaList .r').textContent : null }; })()`);
 console.log(JSON.stringify(out,null,1));
 try{cdp.close();child.kill();srv.close();fs.rmSync(profile,{recursive:true,force:true});}catch(e){}
 setTimeout(()=>process.exit(0),300);
})();
