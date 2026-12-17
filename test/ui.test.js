const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {JSDOM, VirtualConsole} = require('jsdom');
const data = require('../data/roster.json');
const {ShareCodec} = require('../src/state');
const html = fs.readFileSync(require.resolve('../speed-tiers.html'),'utf8');
const LS='speedtiers.v1';
async function app(options={}) {
  const errors=[];
  const vc = new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(html,{url:'https://pizzacatz.github.io/speed-tiers/'+(options.hash||''),runScripts:'dangerously',virtualConsole:vc,beforeParse(w){
    w.ResizeObserver=class{observe(){}};
    w.CSS={escape:globalThis.CSS?.escape || (x=>String(x).replace(/[^a-z0-9_-]/gi,'\\$&'))};
    w.TextEncoder=TextEncoder;w.TextDecoder=TextDecoder;w.CompressionStream=CompressionStream;w.DecompressionStream=DecompressionStream;w.Blob=Blob;
    // jsdom does not implement dialog top-layer behavior; test app event/state wiring here.
    w.HTMLDialogElement.prototype.showModal=function(){this.open=true;this.querySelector('button,input,select')?.focus();};
    w.HTMLDialogElement.prototype.close=function(){this.open=false;};
    w.confirm=()=>true;
    if(options.saved)w.localStorage.setItem(LS,JSON.stringify(options.saved));
    if(options.raw)w.localStorage.setItem(LS,options.raw);
    if(options.blockStorage)w.Storage.prototype.setItem=()=>{throw new Error('quota');};
  }});
  const w=dom.window,d=w.document;
  const q=s=>d.querySelector(s);
  const click=s=>{assert(q(s),s);q(s).click();};
  const input=(s,v)=>{const e=q(s);assert(e,s);e.value=v;e.dispatchEvent(new w.Event('input',{bubbles:true}));};
  if (!options.compare) click('#viewTiers');
  const flush=()=>w.dispatchEvent(new w.Event('pagehide'));
  const state=()=>{flush();return JSON.parse(w.localStorage.getItem(LS));};
  return {w,d,q,click,input,flush,state,errors,close:()=>w.close()};
}
test('fresh app renders current roster, pins anchors and targets, and keeps targets fixed',async t=>{
  const a=await app();t.after(a.close);
  assert.equal(a.d.querySelectorAll('tr[data-row]').length,378);assert.equal(a.q('#regulation').textContent,'M-D');
  a.input('#search','Garchomp');
  const row=[...a.d.querySelectorAll('tr[data-row]')].find(r=>r.querySelector('.name').textContent==='Garchomp');
  row.querySelector('[data-act=pin]').click();
  assert(a.q('.acard'));assert.match(a.q('#guide').textContent,/✓/);
  a.input('#search','Swampert-Mega');a.click('[data-w=rain]');a.click('td[data-col=max] button');
  const before=a.q('.tchip b').textContent;
  a.click('[data-w=""]');assert.equal(a.q('.tchip b').textContent,before);
  a.click('.acard .fld[data-k=priority] [data-step="-1"]');assert.match(a.q('[data-tline]').textContent,/higher priority/);
  assert.equal(a.state().targets.length,1);assert.deepEqual(a.errors,[]);
});
test('named setup save, load preview, cancel, restore and share round-trip',async t=>{
  const a=await app();t.after(a.close);
  a.input('#search','Jolteon');a.click('tr[data-row] [data-act=pin]');
  a.click('#btnSetups');a.input('#saveName','Rain team 🌧');a.click('#saveNamed');
  assert.equal(JSON.parse(a.w.localStorage.getItem('speedtiers.setups.v1')).length,1);
  a.click('[data-close]');a.click('#btnTR');
  a.click('#btnSetups');a.click('[data-load]');assert.equal(a.state().field.trickRoom,true);
  a.click('#applySetup');assert.equal(a.state().field.trickRoom,false);
  a.click('#btnSetups');a.click('#restorePrevious');a.click('#applySetup');assert.equal(a.state().field.trickRoom,true);
  a.click('#btnShare');
  for(let i=0;i<50&&!a.q('#shareURL');i++)await new Promise(r=>setTimeout(r,10));
  assert(a.q('#shareURL'),a.q('#notice').textContent);
  const hash=new URL(a.q('#shareURL').value).hash;
  const b=await app({hash});t.after(b.close);
  for(let i=0;i<50&&!b.q('#applySetup');i++)await new Promise(r=>setTimeout(r,10));
  assert(b.q('#applySetup'));assert.equal(b.state().anchors.length,0); // preview never mutates state
  b.click('#applySetup');assert.equal(b.state().name,'Rain team 🌧');assert.equal(b.state().anchors.length,1);assert.equal(b.state().field.trickRoom,true);
  assert.deepEqual(a.errors,[]);assert.deepEqual(b.errors,[]);
});
test('keyboard focus survives row updates and returns after dialog closes',async t=>{
  const a=await app();t.after(a.close);a.input('#search','Garchomp');
  const pin=a.q('tr[data-row] [data-act=pin]');pin.focus();pin.click();assert.equal(a.d.activeElement.dataset.act,'pin');
  const name=a.q('tr[data-row] .name');name.focus();name.click();assert(a.q('dialog[open]'));
  a.input('#ovCtl input[type=number]','10');a.click('[data-close]');assert.equal(a.d.activeElement.dataset.act,'edit');
  assert.deepEqual(a.errors,[]);
});
test('last column remains visible and cannot be deleted',async t=>{
  const a=await app();t.after(a.close);
  for(const id of ['min','base','scarf','tw'])a.click(`.colchip[data-col=${id}] [data-act=eye]`);
  a.click('.colchip[data-col=max] [data-act=eye]');assert.match(a.q('#notice').textContent,/at least one/);
  assert.equal(a.state().columns.filter(c=>c.visible).length,1);
  assert.deepEqual(a.errors,[]);
});
test('malformed shared state and storage failures preserve a usable app',async t=>{
  const code=await ShareCodec.encode({format:'speed-tiers-link',version:1,state:{v:2,rows:[]}});
  const a=await app({hash:'#setup='+code});t.after(a.close);
  for(let i=0;i<50&&!a.q('#notice').textContent;i++)await new Promise(r=>setTimeout(r,10));
  assert.match(a.q('#notice').textContent,/has not changed/);assert.equal(a.state().rows.length,378);
  const b=await app({blockStorage:true});t.after(b.close);b.click('#btnTR');b.flush();assert.match(b.q('#notice').textContent,/storage is unavailable/);assert.equal(b.q('#btnTR').getAttribute('aria-pressed'),'true');
  const c=await app({raw:'{broken'});t.after(c.close);c.flush();assert.equal(c.w.localStorage.getItem(LS+'.recovery'),'{broken');
  assert.deepEqual(a.errors,[]);assert.deepEqual(b.errors,[]);assert.deepEqual(c.errors,[]);
});
test('JSON file import validates first, previews valid files, and permits cancel',async t=>{
  const a=await app();t.after(a.close);a.click('#btnTR');const before=a.state();
  const native=a.d.createElement.bind(a.d);let fileInput;
  a.d.createElement=(tag,...args)=>{const el=native(tag,...args);if(tag==='input'){fileInput=el;el.click=()=>{};}return el;};
  a.click('#btnImport');Object.defineProperty(fileInput,'files',{value:[{size:50,text:async()=>JSON.stringify({v:2,rows:[]})}]});await fileInput.onchange();
  assert.match(a.q('#notice').textContent,/Import rejected/);assert.deepEqual(a.state(),before);
  const incoming=structuredClone(before);incoming.name='Imported setup';incoming.field.trickRoom=false;
  a.click('#btnImport');Object.defineProperty(fileInput,'files',{value:[{size:5000,text:async()=>JSON.stringify(incoming)}]});await fileInput.onchange();
  assert(a.q('#applySetup'));assert.equal(a.state().field.trickRoom,true);a.click('[data-close]');assert.deepEqual(a.state(),before);
  a.click('#btnImport');Object.defineProperty(fileInput,'files',{value:[{size:5000,text:async()=>JSON.stringify(incoming)}]});await fileInput.onchange();a.click('#applySetup');
  assert.equal(a.state().name,'Imported setup');assert.equal(a.state().field.trickRoom,false);
  assert.deepEqual(JSON.parse(a.w.localStorage.getItem(LS+'.previous')),before);assert.deepEqual(a.errors,[]);
});
test('hover comparisons reserve space and remain readable after leaving the table',async t=>{
  const a=await app();t.after(a.close);
  a.input('#search','Garchomp');a.click('tr[data-row] [data-act=pin]');
  const pane=a.q('[data-hov]');
  const height=a.w.getComputedStyle(pane).height;
  assert.notEqual(height,'auto');assert.notEqual(height,'');
  assert.equal(a.w.getComputedStyle(pane).overflow,'auto');
  assert.equal(a.w.getComputedStyle(a.q('.acard')).flexShrink,'0');
  assert.match(pane.textContent,/Hover or focus/);
  a.input('#search','Jolteon');
  a.q('tr[data-row] .name').dispatchEvent(new a.w.MouseEvent('mouseover',{bubbles:true}));
  const result=pane.textContent;
  assert.match(result,/Jolteon/);assert.match(result,/compare/);
  assert.equal(a.w.getComputedStyle(pane).height,height);
  pane.scrollTop=20;
  a.q('tr[data-row] td.cell').dispatchEvent(new a.w.MouseEvent('mouseover',{bubbles:true}));
  assert.equal(pane.scrollTop,20); // moving within one row does not redraw the comparison
  a.q('#tbl').dispatchEvent(new a.w.MouseEvent('mouseleave'));
  a.q('th').dispatchEvent(new a.w.MouseEvent('mouseover',{bubbles:true}));
  pane.focus();
  assert.equal(pane.textContent,result);assert.equal(pane.scrollTop,20);
  a.input('#search','Lucario');a.q('tr[data-row] .name').focus();
  assert.match(pane.textContent,/Lucario/);assert.equal(pane.scrollTop,0);
  assert.equal(a.w.getComputedStyle(pane).height,height);
  assert.deepEqual(a.errors,[]);
});
test('Compare defaults to a focused matchup; hovering never changes selection',async t=>{
  const a=await app({compare:true});t.after(a.close);
  assert.equal(a.q('#compareView').hidden,false);assert.equal(a.q('#tiersView').hidden,true);
  assert.equal(a.d.querySelectorAll('[data-rival]').length,378);
  assert.match(a.q('#cmpMine').textContent,/Garchomp/);assert.match(a.q('#cmpOpponent').textContent,/Lucario-Mega-Z/);
  const initial=a.q('#cmpResult').textContent;
  a.q('[data-rival=jolteon]').dispatchEvent(new a.w.MouseEvent('mouseover',{bubbles:true}));
  assert.equal(a.q('#cmpResult').textContent,initial);assert.equal(a.state().compare.opponent.ent,'lucariomegaz');
  a.q('[data-rival=jolteon]').focus();a.click('[data-rival=jolteon]');
  assert.equal(a.d.activeElement.dataset.rival,'jolteon');assert.equal(a.state().compare.opponent.ent,'jolteon');
  assert.equal(a.q('#cmpOpponent [data-speedval]').textContent,'200');
  a.click('#cmpMine .fld[data-k=item] .pill');assert.match(a.q('#cmpResult h2').textContent,/You move first/);
  assert.equal(a.q('#cmpMine [data-speedval]').textContent,'253');
  a.click('#btnTR');assert.match(a.q('#cmpResult h2').textContent,/opponent moves first/);
  a.click('#viewTiers');assert.equal(a.q('#compareView').hidden,true);a.click('#viewCompare');assert.equal(a.state().compare.mine.spec.item,'scarf');
  assert.deepEqual(a.errors,[]);
});
test('Compare supports species search, set options, presets and shared setup restoration',async t=>{
  const a=await app({compare:true});t.after(a.close);
  a.click('#cmpMine [data-choose]');a.input('#chooseSearch','Jolteon');a.click('[data-pick=jolteon]');
  assert.equal(a.state().compare.mine.ent,'jolteon');assert.equal(a.d.activeElement.dataset.choose,'mine');
  a.input('#cmpMine .fld[data-k=sp] input','999');assert.equal(a.q('#cmpMine .fld[data-k=sp] input').value,'32');
  a.click('#cmpMine .fld[data-k=para] .pill');assert.equal(a.q('#cmpMine [data-speedval]').textContent,'300');
  a.input('#cmpSearch','Garchomp');assert.equal(a.d.querySelectorAll('[data-rival]').length,3);
  a.click('[data-rival=garchompmegaz]');
  a.click('#cmpPreset [data-preset=min]');
  assert.equal(a.q('#cmpOpponent [data-speedval]').textContent,'153');
  a.click('#cmpOpponent .fld[data-k=priority] [data-step="1"]');assert.equal(a.state().compare.preset,'custom');assert.equal(a.q('#cmpPreset [aria-pressed=true]'),null);assert.match(a.q('#cmpSuggestions').textContent,/higher priority/);
  a.click('#btnShare');
  for(let i=0;i<50&&!a.q('#shareURL');i++)await new Promise(r=>setTimeout(r,10));
  const b=await app({compare:true,hash:new URL(a.q('#shareURL').value).hash});t.after(b.close);
  for(let i=0;i<50&&!b.q('#applySetup');i++)await new Promise(r=>setTimeout(r,10));
  b.click('#applySetup');assert.deepEqual(b.state().compare,a.state().compare);assert.equal(b.q('#compareView').hidden,false);
  assert.deepEqual(a.errors,[]);assert.deepEqual(b.errors,[]);
});
test('Speed buttons, alignment pill, stage arrows and switches edit a set in one click',async t=>{
  const a=await app({compare:true});t.after(a.close);
  const speed=()=>a.q('#cmpMine [data-speedval]').textContent, spec=()=>a.state().compare.mine.spec;
  const dbl=s=>{a.click(s);a.click(s);a.q(s).dispatchEvent(new a.w.MouseEvent('dblclick',{bubbles:true}));};
  assert.equal(speed(),'169');
  a.click('#cmpMine [data-speed=min]');assert.equal(speed(),'134');assert.deepEqual([spec().sp,spec().align],[0,1]); // one click keeps the alignment
  dbl('#cmpMine [data-speed=min]');assert.equal(speed(),'109');assert.deepEqual([spec().sp,spec().align],[0,-1]);
  assert.equal(a.q('#cmpMine .fld[data-k=align] .pill').textContent,'Speed ▼');
  a.click('#cmpMine [data-speed=up]');assert.equal(speed(),'110');
  a.click('#cmpMine [data-speed=down]');assert.equal(speed(),'109');assert.equal(spec().sp,0);
  a.click('#cmpMine [data-speed=down]');assert.equal(speed(),'109'); // already at the floor
  a.click('#cmpMine [data-speed=max]');assert.equal(speed(),'138');assert.deepEqual([spec().sp,spec().align],[32,-1]);
  dbl('#cmpMine [data-speed=max]');assert.equal(speed(),'169');assert.equal(a.q('#cmpMine .fld[data-k=sp] input').value,'32');
  // A down step lands on the fewest SP that gives the new Speed.
  a.click('#cmpMine [data-speed=down]');const lower=Number(speed());assert(lower<169);
  a.click('#cmpMine [data-speed=down]');a.click('#cmpMine [data-speed=up]');assert.equal(Number(speed()),lower);
  const align=()=>a.click('#cmpMine .fld[data-k=align] .pill'); // one pill flips Neutral → Speed ▲ → Speed ▼
  align();assert.equal(spec().align,-1);align();assert.equal(spec().align,0);assert.equal(a.q('#cmpMine .fld[data-k=align] .pill').textContent,'Neutral');align();assert.equal(spec().align,1);align();align();
  a.click('#cmpMine .fld[data-k=stage] [data-step="1"]');assert.equal(spec().stage,1);assert.equal(a.q('#cmpMine .fld[data-k=stage] output').textContent,'+1');
  a.click('#cmpMine .fld[data-k=stage] [data-step="-1"]');a.click('#cmpMine .fld[data-k=stage] [data-step="-1"]');assert.equal(spec().stage,-1);
  const before=Number(speed());
  a.click('#cmpMine .fld[data-k=tailwind] .pill');assert.equal(a.state().field.tailwind.A,true);assert.equal(Number(speed()),before*2);
  assert.equal(a.q('#cmpMine .fld[data-k=tailwind] .pill').getAttribute('aria-pressed'),'true');
  assert.equal(a.q('#cmpOpponent .fld[data-k=tailwind] .pill').getAttribute('aria-pressed'),'false');
  assert.equal(a.d.querySelectorAll('#cmpMine .seg, #cmpMine [role=switch]').length,0);
  assert.deepEqual(a.errors,[]);
});
test('a suggested change applies to your set in one click',async t=>{
  const a=await app({compare:true});t.after(a.close);
  assert.match(a.q('#cmpResult h2').textContent,/opponent moves first/);
  const button=[...a.d.querySelectorAll('#cmpSuggestions [data-sugg]')].find(b=>/Choice Scarf/.test(b.textContent));
  assert(button);button.click();
  assert.equal(a.state().compare.mine.spec.item,'scarf');assert.match(a.q('#cmpResult h2').textContent,/You move first/);
  assert.equal(a.q('#cmpMine .fld[data-k=item] .pill').textContent,'Scarf');
  assert.deepEqual(a.errors,[]);
});
test('anchors are columns that reorder only from their grip, and edit in place',async t=>{
  const a=await app();t.after(a.close);
  for(const name of ['Garchomp','Jolteon']){a.input('#search',name);[...a.d.querySelectorAll('tr[data-row]')].find(r=>r.querySelector('.name').textContent===name).querySelector('[data-act=pin]').click();}
  const cards=()=>[...a.d.querySelectorAll('.acards > .acard')];
  assert.equal(cards().length,2);assert.equal(a.d.querySelectorAll('[draggable=true]:not(.grip)').length,0);
  const drag=el=>{const ev=new a.w.Event('dragstart',{bubbles:true,cancelable:true});ev.dataTransfer={setData(){},setDragImage(){}};el.dispatchEvent(ev);return ev;};
  assert.equal(drag(cards()[0].querySelector('.aname')).defaultPrevented,true);
  const first=cards()[0].dataset.anchor;
  assert.equal(drag(cards()[0].querySelector('.grip')).defaultPrevented,false);
  const drop=new a.w.Event('drop',{bubbles:true,cancelable:true});cards()[1].dispatchEvent(drop);
  assert.equal(cards()[1].dataset.anchor,first);
  const grip=cards()[1].querySelector('.grip');grip.focus();
  grip.dispatchEvent(new a.w.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));
  assert.equal(cards()[0].dataset.anchor,first);assert.equal(a.d.activeElement.dataset.act,'grip');
  const card=cards()[0];card.querySelector('[data-speed=min]').click();card.querySelector('[data-speed=min]').dispatchEvent(new a.w.MouseEvent('dblclick',{bubbles:true}));
  assert.equal(card.isConnected,true);assert.equal(card.querySelector('[data-speedval]').textContent,'109');
  assert.equal(a.state().anchors[0].spec.align,-1);
  const chip=a.q('.colchip[data-col=min]');assert.equal(drag(chip.querySelector('[data-act=sort]')).defaultPrevented,true);
  chip.querySelector('.grip').dispatchEvent(new a.w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}));
  assert.deepEqual(a.state().columns.slice(0,2).map(c=>c.id),['base','min']);
  assert.deepEqual(a.errors,[]);
});
test('list sections resize from their handle and remember the height',async t=>{
  const a=await app();t.after(a.close);
  const bar=a.q('.resizer[data-resize=tableRegion]'),region=a.q('#tableRegion');
  region.getBoundingClientRect=()=>({height:500});
  bar.dispatchEvent(new a.w.KeyboardEvent('keydown',{key:'ArrowDown',bubbles:true,cancelable:true}));
  assert.equal(region.style.height,'524px');assert.equal(JSON.parse(a.w.localStorage.getItem('speedtiers.ui.v1')).tableRegion,524);
  const down=new a.w.Event('pointerdown',{cancelable:true});down.clientY=100;down.pointerId=1;bar.dispatchEvent(down);
  const move=new a.w.Event('pointermove');move.clientY=40;bar.dispatchEvent(move);bar.dispatchEvent(new a.w.Event('pointerup'));
  assert.equal(region.style.height,'440px');assert.equal(a.d.body.classList.contains('resizing'),false);
  bar.dispatchEvent(new a.w.Event('dblclick'));assert.equal(region.style.height,'');
  assert.equal(a.state().colWidths.tableRegion,undefined);assert.deepEqual(a.errors,[]);
});
test('row overrides cycle through inherit and leave unset fields inherited',async t=>{
  const a=await app();t.after(a.close);a.input('#search','Garchomp');
  const row=[...a.d.querySelectorAll('tr[data-row]')].find(r=>r.querySelector('.name').textContent==='Garchomp');
  row.querySelector('.name').click();
  const ov=()=>a.state().rows.find(r=>r.id===row.dataset.row).ov;
  assert.equal(a.q('#ovCtl .fld[data-k=tailwind] .pill').textContent,'Tailwind: inherit');
  a.click('#ovCtl .fld[data-k=tailwind] .pill');a.click('#ovCtl .fld[data-k=align] .pill');a.click('#ovCtl .fld[data-k=align] .pill');
  assert.deepEqual(ov(),{align:1,tailwind:true});
  a.click('#ovCtl .fld[data-k=tailwind] .pill');assert.deepEqual(ov(),{align:1,tailwind:false});assert.equal(a.q('#ovCtl .fld[data-k=tailwind] .pill').textContent,'Tailwind: off');
  a.click('#ovCtl .fld[data-k=tailwind] .pill');assert.deepEqual(ov(),{align:1});
  a.click('#ovCtl .fld[data-k=stage] [data-step="1"]');assert.equal(ov().stage,1);a.click('#ovCtl .fld[data-k=stage] [data-clear]');assert.deepEqual(ov(),{align:1});
  assert.deepEqual(a.errors,[]);
});
test('pills reserve their widest label and the Speed number shows outside boosts and drops',async t=>{
  const a=await app({compare:true});t.after(a.close);
  assert.deepEqual(a.q('#cmpMine .fld[data-k=align] .pill').dataset.widest.split('\n'),['Neutral','Speed ▲','Speed ▼']);
  assert.deepEqual(a.q('#cmpMine .fld[data-k=item] .pill').dataset.widest.split('\n'),['No item','Scarf','Iron Ball']);
  const tone=()=>a.q('#cmpMine [data-speedval]').dataset.tone;
  assert.equal(tone(),'');a.click('#cmpMine [data-speed=min]');assert.equal(tone(),''); // SP and alignment are the stat itself
  a.click('#cmpMine .fld[data-k=item] .pill');assert.equal(tone(),'up');
  a.click('#cmpMine .fld[data-k=item] .pill');assert.equal(tone(),'down');
  a.click('#cmpMine .fld[data-k=item] .pill');assert.equal(tone(),'');
  a.click('#cmpMine .fld[data-k=para] .pill');assert.equal(tone(),'down');
  a.click('#cmpMine .fld[data-k=tailwind] .pill');assert.equal(tone(),''); // ×2 then ×0.5 cancels out
  a.click('#btnTR');assert.equal(tone(),''); // re-rendering keeps the tone
  assert.deepEqual(a.errors,[]);
});
test('the anchors section collapses to a summary and remembers it',async t=>{
  const a=await app();t.after(a.close);
  a.input('#search','Garchomp');[...a.d.querySelectorAll('tr[data-row]')].find(r=>r.querySelector('.name').textContent==='Garchomp').querySelector('[data-act=pin]').click();
  assert.equal(a.q('#btnDockToggle').getAttribute('aria-expanded'),'true');
  a.click('#btnDockToggle');
  assert.equal(a.q('.acard'),null);assert.match(a.q('.achip').textContent,/Garchomp 169/);
  assert.equal(a.q('#dock').classList.contains('collapsed'),true);assert.equal(a.d.activeElement.id,'btnDockToggle');
  assert.equal(JSON.parse(a.w.localStorage.getItem('speedtiers.ui.v1')).dockCollapsed,true);
  a.click('#btnTR');assert.equal(a.q('.acard'),null); // other edits keep it collapsed
  assert.match(a.q('thead').textContent,/vs Garchomp/);
  a.click('#btnDockToggle');assert(a.q('.acard'));assert.equal(a.state().anchors.length,1);
  assert.deepEqual(a.errors,[]);
});
test('anchors sort by turn order, and non-default pills are colour-coded',async t=>{
  const a=await app();t.after(a.close);
  for(const name of ['Lucario','Jolteon','Garchomp','Aerodactyl']){a.input('#search',name);[...a.d.querySelectorAll('tr[data-row]')].find(r=>r.querySelector('.name').textContent===name).querySelector('[data-act=pin]').click();}
  const order=()=>[...a.d.querySelectorAll('.acard .aname')].map(x=>x.textContent);
  assert.deepEqual(order(),['Lucario','Jolteon','Garchomp','Aerodactyl']);
  a.click('#btnSortAnchors');assert.deepEqual(order(),['Aerodactyl','Jolteon','Garchomp','Lucario']); // Aerodactyl and Jolteon tie at 200
  a.click('#btnTR');a.click('#btnSortAnchors');assert.deepEqual(order(),['Lucario','Garchomp','Aerodactyl','Jolteon']);
  a.click('#btnTR');
  const card=()=>[...a.d.querySelectorAll('.acard')].find(c=>c.querySelector('.aname').textContent==='Lucario');
  a.click('#btnSortAnchors');card().querySelector('.fld[data-k=priority] [data-step="1"]').click();
  a.click('#btnSortAnchors');assert.equal(order()[0],'Lucario'); // priority moves before Speed
  const tone=k=>card().querySelector(`.fld[data-k=${k}]`).dataset.tone, press=k=>card().querySelector(`.fld[data-k=${k}] .pill`).click();
  assert.deepEqual(['align','item','tailwind','para','side','priority','stage'].map(tone),['up','','','','','up','']);
  press('item');assert.equal(tone('item'),'up');press('item');assert.equal(tone('item'),'down');
  press('tailwind');assert.equal(tone('tailwind'),'up');press('para');assert.equal(tone('para'),'down');
  press('side');assert.equal(tone('side'),'a');press('side');assert.equal(tone('side'),'b');press('side');assert.equal(tone('side'),'');
  card().querySelector('.fld[data-k=stage] [data-step="-1"]').click();assert.equal(tone('stage'),'down');
  press('align');assert.equal(tone('align'),'down');press('align');assert.equal(tone('align'),'');
  assert.deepEqual(a.errors,[]);
});
test('each Pokémon has its own reset',async t=>{
  const a=await app({compare:true});t.after(a.close);
  for(const k of ['item','tailwind','para'])a.click(`#cmpMine .fld[data-k=${k}] .pill`);
  a.click('#cmpMine [data-speed=min]');a.click('#cmpMine .fld[data-k=stage] [data-step="1"]');
  a.click('#cmpOpponent .fld[data-k=para] .pill');a.click('#cmpPreset [data-preset=min]');a.click('#cmpOpponent .fld[data-k=stage] [data-step="1"]');
  a.click('#cmpMine [data-reset]');
  assert.deepEqual(a.state().compare.mine.spec,{sp:32,align:1});assert.equal(a.state().field.tailwind.A,false);
  assert.equal(a.q('#cmpMine [data-speedval]').textContent,'169');assert.equal(a.d.activeElement.closest('#cmpMine')?.id,'cmpMine');
  assert.equal(a.state().compare.opponent.spec.stage,1); // the other side is untouched
  a.click('#cmpOpponent [data-reset]');
  assert.deepEqual(a.state().compare.opponent.spec,{sp:0,align:-1});assert.equal(a.state().compare.preset,'min');
  a.click('#viewTiers');
  for(const name of ['Garchomp','Jolteon']){a.input('#search',name);[...a.d.querySelectorAll('tr[data-row]')].find(r=>r.querySelector('.name').textContent===name).querySelector('[data-act=pin]').click();}
  const before=structuredClone(a.state().anchors);
  const card=()=>a.q('.acard');
  card().querySelector('.fld[data-k=item] .pill').click();card().querySelector('[data-speed=min]').click();card().querySelector('.fld[data-k=side] .pill').click();
  a.d.querySelectorAll('.acard')[1].querySelector('.fld[data-k=para] .pill').click();
  assert.notDeepEqual(a.state().anchors[0].spec,before[0].spec);
  card().querySelector('[data-act=reset]').focus();card().querySelector('[data-act=reset]').click();
  assert.deepEqual(a.state().anchors[0].spec,before[0].spec);assert.equal(card().querySelector('[data-speedval]').textContent,'169');
  assert.equal(a.state().anchors[1].spec.para,true);assert.equal(a.d.activeElement.dataset.act,'reset');
  assert.deepEqual(a.errors,[]);
});
test('the Speed box shows the share of 32 SP spent, in the card colour',async t=>{
  const a=await app({compare:true});t.after(a.close);
  const bar=h=>a.q(h+' .spBar').style.getPropertyValue('--sp');
  assert.equal(bar('#cmpMine'),'100.00%');
  a.input('#cmpMine .fld[data-k=sp] input','16');assert.equal(bar('#cmpMine'),'50.00%');
  a.click('#cmpMine [data-speed=min]');assert.equal(bar('#cmpMine'),'0.00%');
  a.click('#cmpMine [data-speed=up]');assert.equal(bar('#cmpMine'),'3.13%');
  a.click('#cmpPreset [data-preset=base]');assert.equal(bar('#cmpOpponent'),'0.00%');
  a.click('#viewTiers');a.input('#search','Jolteon');a.click('tr[data-row] [data-act=pin]');
  const anchor=a.state().anchors[0];
  assert.equal(a.q('.acard').style.getPropertyValue('--card'),anchor.color);assert.equal(bar('.acard'),'100.00%');
  a.q('.acard [data-speed=down]').click();assert.equal(bar('.acard'),(a.state().anchors[0].spec.sp/32*100).toFixed(2)+'%');
  assert.deepEqual(a.errors,[]);
});
