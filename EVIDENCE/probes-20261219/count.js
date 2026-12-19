const fs=require('fs'),os=require('os'),path=require('path');
const ROOT='C:/Users/x2891/WorkBuddy/2026-11-17-13-27-25/monet-glass-shell';
const {launch,sleep,startServer}=require(path.join(ROOT,'test/cdp.js'));
(async()=>{
 const {srv,port}=await startServer(ROOT); const origin=`http://127.0.0.1:${port}`;
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'mgs-cnt-'));
 const {child,cdp}=await launch(9381,profile,{w:1440,h:900});
 const ev=x=>cdp.eval(x);
 const nav=async u=>{cdp.events.length=0;await cdp.send('Page.navigate',{url:u});await cdp.waitEvent('Page.loadEventFired',8000);await sleep(1800);};
 await nav(origin+'/shell.html'); await ev(`document.getElementById('openSettings').click()`); await sleep(500);
 const out=await ev(`(() => {
   const c = s => document.querySelectorAll(s).length;
   const vis = s => [...document.querySelectorAll(s)].filter(e => e.getBoundingClientRect().width > 0).length;
   const b = [...document.querySelectorAll('button')];
   const kinds = {};
   b.forEach(x => { const k = x.className || 'button'; kinds[k] = (kinds[k]||0)+1; });
   return {
     buttonsTotal: b.length, kinds,
     inputsByType: [...document.querySelectorAll('input')].reduce((o,i)=>{ const k=i.type||'text'; o[k]=(o[k]||0)+1; return o; },{}),
     nav: { railItems: c('.rail-item'), tabs: c('.tab'), snav: c('.snav-item'), back: c('.snav-back') },
     surfaces: { cards: c('.card'), glass: c('.glass'), pcard: c('.pcard'), sections: c('.col-left > section') },
     choiceCards: { preset: c('.preset'), seedcard: c('.seedcard'), wbtn: c('.wbtn') },
     ranges: { global: c('.sl input[type=range]'), slots: c('.slots input[type=range]') },
     segmented: { groups: c('.modeseg'), options: c('.modeseg button') },
     displays: { slidersLabels: c('.sl-h'), aaRows: c('#aaList .r'), palSwatches: c('.pal div'), seedBars: c('.seedcard .bars i'), coverRows: c('.cover'), packRows: c('.pack'), avatar: c('.avatar'), dots: c('.dots i'), kbd: c('kbd'), notes: c('.note') },
     hiddenInputs: { fileInHidden: document.getElementById('fileIn').hidden, packInHidden: document.getElementById('packIn').hidden }
   };
 })()`);
 console.log(JSON.stringify(out,null,1));
 try{cdp.close();child.kill();srv.close();fs.rmSync(profile,{recursive:true,force:true});}catch(e){}
 setTimeout(()=>process.exit(0),300);
})();
