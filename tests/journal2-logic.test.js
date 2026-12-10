// Journal 2 behaviour, run against a small stand-in DOM so it needs no browser.
import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('Journal 2: covers, default page, one-screen create, Monday opening, day flipping, page mark, sync', () => {
  const W='web/js/';

  class Cls { constructor(){this.s=new Set()} add(...a){a.forEach(x=>this.s.add(x))} remove(...a){a.forEach(x=>this.s.delete(x))} toggle(c,f){const on=f===undefined?!this.s.has(c):!!f; on?this.s.add(c):this.s.delete(c); return on} contains(c){return this.s.has(c)} }
  class El {
    constructor(tag='div'){this.tag=tag;this.classList=new Cls();this.style={cssText:''};this.dataset={};this.children=[];this.listeners={};this._q=new Map();this._html='';this.value='';this.scrollTop=0;this.scrollLeft=0;this.attrs={};this.hidden=false;this.parentNode=null}
    set className(v){this.classList=new Cls();String(v).split(/\s+/).filter(Boolean).forEach(c=>this.classList.add(c))} get className(){return [...this.classList.s].join(' ')}
    set innerHTML(v){this._html=String(v);this._q=new Map();this._first=null} get innerHTML(){return this._html}
    get firstChild(){return this._first||(this._first=new El('section'))}
    appendChild(c){this.children.push(c);c.parentNode=this;return c} prepend(c){this.children.unshift(c)} remove(){if(this.parentNode)this.parentNode.children=this.parentNode.children.filter(x=>x!==this)}
    addEventListener(t,f){(this.listeners[t]||=[]).push(f)} removeEventListener(){}
    querySelector(sel){ if(!this._q.has(sel))this._q.set(sel,new El()); return this._q.get(sel)} querySelectorAll(){return []}
    closest(){return null} setAttribute(k,v){this.attrs[k]=v} getAttribute(k){return this.attrs[k]} removeAttribute(k){delete this.attrs[k]} hasAttribute(k){return k in this.attrs}
    getBoundingClientRect(){return{left:0,top:0,width:300,height:500}} focus(){} click(){} animate(){return {}} cloneNode(){return new El(this.tag)} matches(){return false} getContext(){return null}
    contains(){return true} get clientWidth(){return 376} get clientHeight(){return 660}
  }
  const els=new Map(); const byId=id=>{if(!els.has(id))els.set(id,new El());return els.get(id)};
  const store=new Map();
  const document={getElementById:byId,createElement:t=>new El(t),querySelector:()=>null,querySelectorAll:()=>[],addEventListener(){},body:new El(),visibilityState:'visible'};
  const calls=[];
  const server={entries:[],updatedAt:0};
  const tg={initDataUnsafe:{user:{id:5}},Serverless:{call(ep,payload,cb){calls.push([ep,payload]);if(ep==='claude_journal2'){ if(payload.action==='load') return cb(null,{entries:server.entries,updatedAt:server.updatedAt}); if(payload.action==='save'){server.entries=payload.entries;server.updatedAt+=1;return cb(null,{ok:true,updatedAt:server.updatedAt})}} cb(null,{items:[]}) }}};
  const window={document,Telegram:{WebApp:tg},addEventListener(){},matchMedia:()=>({matches:false})};
  window.window=window;
  const ctx=vm.createContext({window,document,navigator:{userAgent:'jsdom'},localStorage:{getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)},setTimeout:(f,t)=>{if((t||0)<2000)f();return 0},clearTimeout(){},console,Blob:class{},URL:{},File:class{},Date,JSON,Math,Number,String,Array,Object,Set,Map,Promise,parseInt,isNaN,Symbol,alert(){},confirm:()=>true});
  ctx.window=window;
  for(const f of ['journal2-assets.js','journal2.js','journal2-editor.js']) vm.runInContext(fs.readFileSync(W+f,'utf8'),ctx,{filename:f});
  const J2=window.ShytphoneJournal2, C=window.ShytphoneJournal2Core;
  assert.ok(J2&&C,'globals exist');
  J2.open();
  assert.equal(C.J.loaded,true);
  const root=byId('journal2View'); const main=C.main;

  // ---- pure date helpers
  assert.equal(C.mondayOf('2026-12-09'),'2026-12-07');   // Wednesday -> Monday
  assert.equal(C.mondayOf('2026-12-07'),'2026-12-07');
  assert.equal(C.mondayOf('2026-12-13'),'2026-12-07');   // Sunday -> that week's Monday
  assert.equal(C.mondayOf('2026-12-14'),'2026-12-14');
  assert.equal(C.addDays('2026-12-31',1),'2027-01-01');
  assert.equal(C.addDays('2026-03-08',1),'2026-03-09');
  assert.equal(C.diffDays('2026-12-07','2026-12-09'),2);
  assert.equal(C.dayLabel('2026-12-09','short'),'Wed');
  assert.equal(C.dayLabel('2026-12-09','long'),'Wednesday');
  assert.equal(C.dayLabel('2026-12-09','date'),'Wed, 9 Dec');

  // ---- click helper for main (home / create / editor screens)
  const click=(a,v,k)=>{const t={dataset:{a,v,k},closest:s=>s==='[data-a]'?t:null};const e={target:t};(main.listeners.click||[]).forEach(f=>f(e))};
  const layer=C.root.children.find(c=>c.classList.contains('jr-layer'));
  const topOverlay=()=>layer.children[layer.children.length-1];
  const overlayClick=(a,v,k)=>{const o=topOverlay();const t={dataset:{a,v,k},closest:s=>s==='[data-a]'?t:null};o.listeners.click.forEach(f=>f({target:t}))};

  // ---- New Journal: cover dialog with cover text, then page style, then it opens
  click('newbook');
  let ov=topOverlay();
  assert.ok(ov.innerHTML.includes('Cover text'),'cover text field present');
  assert.equal((ov.innerHTML.match(/data-a="cover"/g)||[]).length,24,'24 covers');
  assert.ok((ov.innerHTML.match(/data-a="font"/g)||[]).length===3);
  const panel=ov.firstChild;
  panel.querySelector('[data-name]').value='My 2027';
  panel.querySelector('[data-covertext]').value='2027';
  panel.querySelector('[data-cat]').value='Personal';
  overlayClick('cover','10');
  overlayClick('font','1');
  overlayClick('ok');
  assert.equal(C.J.screen,'create');
  assert.ok(!main.innerHTML.includes('data-a="ctab"'),'tabs gone');
  assert.ok(main.innerHTML.includes('Paper style')&&main.innerHTML.includes('>Paper<')&&main.innerHTML.includes('>Templates<'),'single screen has Customize, Paper and Templates');
  assert.ok(main.innerHTML.includes('Save as Default Page'));
  // pick a template as the default page then save
  const firstTpl=C.templatesIn('routine')[0];
  click('set',firstTpl.id,'template');
  // the click helper passes data-k via dataset.k
  const before=C.J.entries.length;
  click('create');
  const book=C.J.entries.find(e=>e.kind==='book');
  assert.ok(book,'book created'); assert.equal(book.title,'My 2027'); assert.equal(book.coverText,'2027'); assert.equal(book.cover,10); assert.equal(book.coverFont,1);
  assert.equal(book.daily,true); assert.equal(book.startDay,C.mondayOf(C.dayKey(new Date())));
  assert.equal(book.defaultPage.template,firstTpl.id,'chosen page saved as default');
  assert.equal(book.mark.on,true);
  assert.equal(C.J.screen,'editor','journal opens');
  assert.equal(C.J.entries.filter(e=>e.kind==='page').length,0,'empty day is only a draft');
  assert.ok(C.J.draft&&C.J.draft.day===C.mondayOf(C.dayKey(new Date())),"opens this week's Monday");
  assert.equal(C.J.draft.page.style.template,firstTpl.id,'draft uses default page');

  // ---- page mark is drawn into the page SVG
  const entry=C.J.draft;
  const svg=C.pageSVG(C.pageData(entry),entry);
  assert.ok(svg.includes('class="jr-mark"'),'mark in svg');
  const mon=C.mondayOf(C.dayKey(new Date()));
  assert.ok(svg.includes('>1 · Mon<'),'page 1, Mon: '+svg.match(/<text class="jr-mark"[^>]*>[^<]*/)?.[0]);
  // day 3 -> Wed page 3
  const wed={...entry,day:C.addDays(mon,2),id:'x3'};
  assert.ok(C.pageSVG(C.pageData(wed),wed).includes('>3 · Wed<'));
  // last day before start -> no number, day still shown
  const pre={...entry,day:C.addDays(mon,-1),id:'x0'};
  assert.ok(C.pageSVG(C.pageData(pre),pre).includes('>Sun<'));
  // mark off
  C.realBook(book.id).mark={...book.mark,on:false};
  assert.ok(!C.pageSVG(C.pageData(entry),entry).includes('jr-mark'));
  C.realBook(book.id).mark={...book.mark,on:true,num:false,day:true,fmt:'long',pos:'tr',size:'l',color:'#f2798f'};
  const s2=C.pageSVG(C.pageData(entry),entry);
  assert.ok(s2.includes('>Monday<')&&s2.includes('text-anchor="end"')&&s2.includes('fill="#f2798f"'));
  C.realBook(book.id).mark={...defaultMarkLike()};
  function defaultMarkLike(){return {on:true,num:true,day:true,fmt:'short',pos:'bc',size:'m',color:'#8c878b'}}

  // ---- editing a draft saves it; opening the next day makes a new draft with the default page
  C.openDay(book.id,mon);              // re-open
  const editorMain=main;
  // simulate a change by pushing the same way commit does
  C.J.draft.page.objects.push({id:'t1',type:'text',text:'hello',x:10,y:10,w:100,h:30,nw:100,nh:30,size:30,color:'#111'});
  // mark dirty through the editor API: applyStyle() uses change() -> dirty
  C.applyStyle({...C.defaultOf(book.id),paper:'dots',template:null});
  C.commit();
  assert.equal(C.J.entries.filter(e=>e.kind==='page').length,1,'edited day saved');
  assert.equal(C.J.draft,null);
  const saved=C.J.entries.find(e=>e.kind==='page');
  assert.equal(saved.day,mon); assert.equal(saved.page.style.paper,'dots');
  // special-day style applied only to that day; next day opens with default page
  C.openDay(book.id,C.addDays(mon,1));
  assert.equal(C.J.draft.page.style.template,firstTpl.id,'next day back to default page');
  assert.equal(C.J.draft.day,C.addDays(mon,1));
  // flipping back never goes before startDay


  // ================= navigation / flipping =================
  const E_day=()=>C.J.draft?C.J.draft.day:(C.J.entries.find(e=>e.id&&e.kind==='page'&&false)||{}).day;
  C.openDay(book.id,mon);
  click('prev');                                            // at the first day: stays
  let toastShown=root.children.some(c=>String(c.className).includes('jr-toast')&&c.textContent.includes('begins'));
  assert.ok(toastShown,'cannot flip before journal start');
  click('next');                                            // Mon -> Tue (Mon has writing, so it is saved)
  assert.equal(C.J.draft.day,C.addDays(mon,1));
  for(let i=0;i<7;i++) click('next');                       // across the week boundary
  assert.equal(C.J.draft.day,C.addDays(mon,8));
  assert.equal(C.dayLabel(C.J.draft.day,'short'),'Tue');
  click('prev'); assert.equal(C.J.draft.day,C.addDays(mon,7),'back across the week to Monday of next week'); 
  for(let i=0;i<7;i++) click('prev');
  assert.equal(C.J.entries.find(e=>e.kind==='page').day,mon,'back to the first day has the saved page');

  // ================= page menu in a daily journal =================
  click('pagemenu');
  const menuHtml=topOverlay().innerHTML;
  for(const want of ['Page style (this day only)','Use default page style','Set as default page','Page number &amp; day','Go to date','Clear this day']) assert.ok(menuHtml.includes(want),'menu has '+want);
  for(const nope of ['>Duplicate<','>Scan<','Import PDF','>New Page<','Go to page']) assert.ok(!menuHtml.includes(nope),'menu lacks '+nope);
  // set the current page's style as the new default
  const items=[...menuHtml.matchAll(/data-v="(\d+)"[^>]*><span>([^<]*)</g)].map(m=>[+m[1],m[2]]);
  const idx=n=>items.find(i=>i[1]===n)[0];
  overlayClick('m',String(idx('Set as default page')));
  assert.equal(book.defaultPage.paper,'dots','default page updated from this page');
  assert.equal(book.defaultPage.template,null);
  C.openDay(book.id,C.addDays(mon,3));
  assert.equal(C.J.draft.page.style.paper,'dots','new day uses the new default');

  // number & day sheet
  click('pagemenu');
  const items2=[...topOverlay().innerHTML.matchAll(/data-v="(\d+)"[^>]*><span>([^<]*)</g)].map(m=>[+m[1],m[2]]);
  overlayClick('m',String(items2.find(i=>i[1]==='Page number &amp; day')[0]));
  let sh=topOverlay().innerHTML; assert.ok(sh.includes('jr-markpos')&&sh.includes('Day style')&&sh.includes('Position'));
  overlayClick('mk','br','pos'); assert.equal(C.getBook(book.id).mark.pos,'br');
  overlayClick('mk','l','size'); assert.equal(C.getBook(book.id).mark.size,'l');
  overlayClick('mk','false','day'); assert.equal(C.getBook(book.id).mark.day,false);
  overlayClick('mk','false','on'); assert.equal(C.getBook(book.id).mark.on,false);
  overlayClick('mk','#2e8bf0','color'); assert.equal(C.getBook(book.id).mark.color,'#2e8bf0');
  overlayClick('mk','true','on'); overlayClick('mk','true','day');

  // ================= home: book menu =================
  C.show('home');
  click('bookmenu',book.id);
  const bm=topOverlay().innerHTML;
  for(const want of ['Edit cover &amp; text','Default page style','Page number &amp; day','Rename']) assert.ok(bm.includes(want),'book menu: '+want);
  const bi=[...bm.matchAll(/data-v="(\d+)"[^>]*><span>([^<]*)</g)].map(m=>[+m[1],m[2]]);
  overlayClick('m',String(bi.find(i=>i[1]==='Default page style')[0]));
  assert.equal(C.J.screen,'create'); assert.ok(main.innerHTML.includes('Set as Default'));
  click('set','lines','paper'); click('create');
  assert.equal(C.J.screen,'home'); assert.equal(C.getBook(book.id).defaultPage.paper,'lines');
  // edit the cover text
  click('bookmenu',book.id);
  const bi2=[...topOverlay().innerHTML.matchAll(/data-v="(\d+)"[^>]*><span>([^<]*)</g)].map(m=>[+m[1],m[2]]);
  overlayClick('m',String(bi2.find(i=>i[1]==='Edit cover &amp; text')[0]));
  const dp=topOverlay().firstChild; dp.querySelector('[data-covertext]').value='JUNE'; dp.querySelector('[data-name]').value='My 2027'; dp.querySelector('[data-cat]').value='Personal';
  overlayClick('ok');
  assert.equal(C.getBook(book.id).coverText,'JUNE'); assert.equal(C.getBook(book.id).cover,10,'cover kept');
  assert.ok(main.innerHTML.includes('jr-covertext')&&main.innerHTML.includes('JUNE'),'cover text on the shelf');

  // ================= sync payload =================
  C.persist();
  const saveCall=calls.filter(c=>c[1].action==='save').pop();
  assert.ok(saveCall,'saved to claude_journal2'); assert.equal(saveCall[0],'claude_journal2');
  assert.ok(saveCall[1].entries.every(e=>!e.draft),'no drafts in synced data');
  assert.ok(!JSON.stringify(saveCall[1].entries).includes('"draft"'));

  // ================= planner (all pages) in a daily journal =================
  C.openDay(book.id,mon);
  click('planner');
  const pl=topOverlay().innerHTML;
  assert.ok(pl.includes('Wed, ')||pl.includes('Mon, '),'planner labels days');
  assert.ok(!pl.includes('data-a="new"'),'no New Page card in daily journals');

});
