(() => {
'use strict';
const root=document.getElementById('recordsView');if(!root)return;
const tg=window.Telegram?.WebApp,uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const user=Number(tg?.initDataUnsafe?.user?.id)||0,key='shytphone:'+(user?'user:'+user+':':'guest:')+'progress-records-v1';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let db={trackers:[],syllabi:[],revisionItems:[],marksTests:[]},page='home',tid=null,rid=null,sid=null,subid=null,cid=null,markId=null,modal=null;
try{const x=JSON.parse(localStorage.getItem(key)||'{}');if(Array.isArray(x.trackers))db.trackers=x.trackers;if(Array.isArray(x.syllabi))db.syllabi=x.syllabi;if(Array.isArray(x.revisionItems))db.revisionItems=x.revisionItems;if(Array.isArray(x.marksTests))db.marksTests=x.marksTests}catch(_){}
const save=()=>localStorage.setItem(key,JSON.stringify(db)),t=()=>db.trackers.find(x=>x.id===tid),r=()=>t()?.records.find(x=>x.id===rid);
const date=d=>d?new Date(d+'T00:00:00').toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'}):'No date';
const metrics=x=>(x.fields||[]).filter(f=>f.type==='number');
function head(title,sub,action=''){return '<header class="rc-top"><button class="rc-back" data-back>‹</button><div><h1>'+esc(title)+'</h1><p class="rc-muted">'+esc(sub||'')+'</p></div>'+action+'</header>'}
function sheet(title,html,done){modal?.remove();modal=document.createElement('div');modal.className='rc-overlay';modal.innerHTML='<section class="rc-sheet"><h2>'+esc(title)+'</h2>'+html+'<div class="rc-actions"><button class="rc-action" data-cancel>Cancel</button><button class="rc-primary" data-save>Save</button></div></section>';root.append(modal);modal.addEventListener('click',e=>{if(e.target===modal)modal.remove()});modal.querySelector('[data-cancel]').onclick=()=>modal.remove();modal.querySelector('[data-save]').onclick=()=>done(modal)}
function home(){page='home';tid=rid=null;render()}
function openTracker(id){tid=id;rid=null;page='tracker';render()}
function openRecord(id){rid=id;page='record';render()}
function render(){if(page==='home')homeRender();else if(page==='tracker')trackerRender();else if(page==='record')recordRender();else if(page==='syllabus')syllabusHome();else if(page==='syllabusSubject')syllabusSubject();else if(page==='syllabusChapter')syllabusChapter();else if(page==='revisionBacklog')revisionBacklog();else if(page==='revisionItem')revisionItem();else if(page==='typePicker')typePicker();else if(page==='marksHome')marksHome();else if(page==='marksTest')marksTest()}
function homeRender(){
const syllabusRows=db.syllabi.map(x=>({id:x.id,type:'syllabus',name:x.name,icon:'📚',meta:(x.mode==='subjects'?x.subjects.length+' subjects':'All chapters')+' · '+syllabusCounts(x).done+'/'+syllabusCounts(x).total+' complete'}));
const customRows=db.trackers.map(x=>({id:x.id,type:'custom',name:x.name,icon:x.icon||'📈',meta:x.records.length+' records'}));
const marksRows=db.marksTests.length?[{id:'marks',type:'marks',name:'Marks Tracker',icon:'📊',meta:db.marksTests.length+' tests'}]:[];
const rows=[...syllabusRows,...customRows,...marksRows];
if(db.revisionItems.length)rows.push({id:'revision',type:'revision',name:'Revision Backlog',icon:'↻',meta:db.revisionItems.filter(q=>q.status!=='revised').length+' topics to revise'});
root.innerHTML=head('Records','Your trackers','<button class="rc-create-icon" data-create-type aria-label="Create tracker" title="Create tracker">＋</button>')+
(rows.length?'<div class="rc-tracker-list">'+rows.map(x=>'<button class="rc-tracker-row" data-kind="'+x.type+'" data-id="'+esc(x.id)+'"><span class="rc-tracker-icon">'+esc(x.icon)+'</span><span class="rc-tracker-copy"><strong>'+esc(x.name)+'</strong><small>'+esc(x.meta)+'</small></span><span class="rc-tracker-arrow">›</span></button>').join('')+'</div>':'<div class="rc-home-empty"><div class="rc-home-empty-icon">＋</div><strong>No trackers added yet</strong><p>Tap + to choose a tracker and set it up.</p></div>');
root.querySelector('[data-back]').onclick=()=>{if(window.Shytphone?.showHome)window.Shytphone.showHome();else root.classList.add('hidden')};
root.querySelector('[data-create-type]').onclick=()=>{page='typePicker';render()};
root.querySelectorAll('[data-kind]').forEach(b=>b.onclick=()=>{const id=b.dataset.id,kind=b.dataset.kind;if(kind==='syllabus'){sid=id;page='syllabus';render()}else if(kind==='custom')openTracker(id);else if(kind==='marks'){page='marksHome';render()}else{page='revisionBacklog';render()}});
}
function typePicker(){
const types=[
{id:'syllabus',icon:'📚',name:'Syllabus Tracker',desc:'Subjects, chapters and completion'},
{id:'marks',icon:'📊',name:'Marks Tracker',desc:'Test scores, subject analysis and trends'},
{id:'custom',icon:'⚙️',name:'Custom Progress Tracker',desc:'Build your own fields and progress graphs'},
{id:'revision',icon:'↻',name:'Revision Backlog',desc:'Collect topics that need another review'}
];
root.innerHTML=head('Create tracker','Choose what you want to track')+
'<div class="rc-type-list">'+types.map(x=>'<button class="rc-type-option '+(x.soon?'coming-soon':'')+'" data-type="'+x.id+'"><span class="rc-type-icon">'+x.icon+'</span><span class="rc-type-copy"><strong>'+x.name+'</strong><small>'+x.desc+'</small></span>'+(x.soon?'<small class="rc-coming-label">Coming soon</small>':'<b>›</b>')+'</button>').join('')+'</div>';
root.querySelector('[data-back]').onclick=home;
root.querySelectorAll('[data-type]').forEach(b=>b.onclick=()=>{const type=b.dataset.type;if(type==='syllabus')createSyllabus();else if(type==='custom')createTracker();else if(type==='revision'){page='revisionBacklog';render()}else if(type==='marks'){page='marksHome';render()}});
}
function marksComingSoon(){
root.innerHTML=head('Marks Tracker','Coming soon')+'<div class="rc-panel rc-empty"><strong>Marks Tracker is on the way</strong><p>This tracker will have custom test names, total and subject-wise scores, analysis notes, and performance graphs.</p></div>';
root.querySelector('[data-back]').onclick=()=>{page='typePicker';render()};
}
function createTracker(){
const body='<form class="rc-form"><label>Tracker name<input name="name" required placeholder="e.g. Mock Test Performance"></label><label>Description (optional)<textarea name="desc" placeholder="What do you want to track?"></textarea></label><label>Icon<select name="icon">'+['📈','🧪','📚','🎯','🧠','🏁','📝','🌱','⚡','📊'].map(x=>'<option>'+x+'</option>').join('')+'</select></label><p class="rc-muted">You can add custom fields, choose a graph metric and set a cover later from tracker settings.</p></form>';
sheet('New custom tracker',body,m=>{
const f=m.querySelector('form'),name=f.elements.name.value.trim();if(!name)return;
const x={id:uid(),name,description:f.elements.desc.value,icon:f.elements.icon.value,cover:'',fields:[],metricId:'',records:[]};
db.trackers.unshift(x);save();modal.remove();openTracker(x.id)
});
}
function trackerRender(){
const x=t();if(!x)return home();const metric=x.fields.find(f=>f.id===x.metricId)||metrics(x)[0],pts=metric?x.records.map(q=>({v:Number(q.values[metric.id]),r:q})).filter(q=>Number.isFinite(q.v)):[],vs=pts.map(q=>q.v),hi=Math.max(1,...vs),lo=Math.min(0,...vs),avg=vs.length?(vs.reduce((a,b)=>a+b,0)/vs.length).toFixed(1):'—';
let chart='<div class="rc-panel rc-empty"><strong>No graph yet</strong><p>Add a numeric field and select it as the progress metric.</p></div>';
if(pts.length){const W=320,H=130,p=22,xy=pts.map((q,i)=>({x:p+(pts.length>1?i*(W-2*p)/(pts.length-1):0),y:H-p-(q.v-lo)/(hi-lo||1)*(H-2*p)})),path=xy.map((q,i)=>(i?'L':'M')+q.x+' '+q.y).join(' ');chart='<div class="rc-panel"><div class="rc-section"><strong>'+esc(metric.name)+' trend</strong><small class="rc-muted">'+pts.length+' records</small></div><svg class="rc-chart" viewBox="0 0 '+W+' '+H+'"><path d="'+path+'" fill="none" stroke="#bca7f2" stroke-width="3"/>'+xy.map(q=>'<circle cx="'+q.x+'" cy="'+q.y+'" r="4" fill="#e4d8ff"/>').join('')+'<text x="22" y="12">'+hi+'</text><text x="22" y="126">'+lo+'</text></svg></div>'}
root.innerHTML=head(x.name,x.description,'<button class="rc-action" data-demo-custom>'+(x.demoMode?'Clear demo':'Demo mode')+'</button><button class="rc-action" data-edit>•••</button>')+(x.cover?'<img class="rc-cover" src="'+x.cover+'">':'')+
'<div class="rc-statrow"><div class="rc-stat"><b>'+x.records.length+'</b><small>Records</small></div><div class="rc-stat"><b>'+(vs.length?Math.max(...vs):'—')+'</b><small>Best</small></div><div class="rc-stat"><b>'+avg+'</b><small>Average</small></div></div>'+chart+
'<div class="rc-section"><strong>Records</strong><button class="rc-primary" data-add-record>＋ Add record</button></div>'+
(x.records.length?'<div class="rc-panel">'+[...x.records].sort((a,b)=>(b.date||'').localeCompare(a.date||'')).map(q=>'<div class="rc-row"><button data-r="'+esc(q.id)+'"><strong>'+esc(q.title)+'</strong><small>'+date(q.date)+' · '+(metric&&Number.isFinite(Number(q.values[metric.id]))?esc(q.values[metric.id])+' '+esc(metric.name):'Open details')+'</small></button><span>›</span></div>').join('')+'</div>':'<div class="rc-panel rc-empty"><strong>No records yet</strong><p>Add your first entry. Each record opens its own detail page.</p></div>');
root.querySelector('[data-back]').onclick=home;root.querySelector('[data-add-record]').onclick=()=>addRecord(x);root.querySelectorAll('[data-r]').forEach(b=>b.onclick=()=>openRecord(b.dataset.r));root.querySelector('[data-edit]').onclick=()=>editTracker(x);root.querySelector('[data-demo-custom]').onclick=()=>toggleCustomDemo(x)
}

function toggleCustomDemo(x){
if(x.demoMode){x.records=x.records.filter(q=>!q.demo);x.fields=x.fields.filter(q=>!q.demo);x.metricId=x.fields.some(q=>q.id===x.metricId)?x.metricId:'';x.demoMode=false;save();render();return}
let metric=x.fields.find(q=>q.id===x.metricId&&q.type==='number')||x.fields.find(q=>q.type==='number');
if(!metric){metric={id:uid(),name:'Demo score',type:'number',options:[],demo:true};x.fields.push(metric);x.metricId=metric.id}
const now=new Date();
for(let i=23;i>=0;i--){const d=new Date(now);d.setDate(d.getDate()-i*15);const v=Math.round(35+Math.random()*65);const values={};x.fields.forEach(f=>{values[f.id]=f.id===metric.id?v:f.type==='checkbox'?Math.random()>.5:f.type==='date'?d.toISOString().slice(0,10):f.type==='number'?Math.round(Math.random()*100):f.type==='select'?(f.options?.[0]||'Demo'): 'Demo'});x.records.push({id:uid(),title:'Demo record '+(24-i),date:d.toISOString().slice(0,10),notes:'Sample data generated for preview. This is demo-only.',values,demo:true})}
x.demoMode=true;save();render()
}

function editTracker(x){
const body='<form class="rc-form"><label>Name<input name="name" value="'+esc(x.name)+'"></label><label>Description<textarea name="desc">'+esc(x.description)+'</textarea></label><label>Graph metric<select name="metric"><option value="">None</option>'+metrics(x).map(f=>'<option value="'+f.id+'" '+(x.metricId===f.id?'selected':'')+'>'+esc(f.name)+'</option>').join('')+'</select></label><strong>Fields</strong><div>'+x.fields.map(f=>'<div class="rc-row"><span>'+esc(f.name)+' · '+f.type+'</span><button type="button" data-del="'+f.id+'">Remove</button></div>').join('')+'</div><button type="button" class="rc-action" data-field-add>Add field</button><button type="button" class="rc-action" data-delete>Delete tracker</button></form>';
sheet('Edit tracker',body,m=>{const f=m.querySelector('form');x.name=f.elements.name.value.trim()||x.name;x.description=f.elements.desc.value;x.metricId=f.elements.metric.value;save();modal.remove();render()});
modal.querySelectorAll('[data-del]').forEach(b=>b.onclick=()=>{const id=b.dataset.del;x.fields=x.fields.filter(f=>f.id!==id);x.records.forEach(r=>delete r.values[id]);save();modal.remove();editTracker(x)});
modal.querySelector('[data-field-add]').onclick=()=>{modal.remove();addField(x)};
modal.querySelector('[data-delete]').onclick=()=>{if(confirm('Delete tracker and all its records?')){db.trackers=db.trackers.filter(q=>q.id!==x.id);save();modal.remove();home()}};
}
function addField(x){sheet('Add field','<form class="rc-form"><label>Field name<input name="name" required></label><label>Type<select name="type"><option value="number">Number</option><option value="text">Text</option><option value="date">Date</option><option value="select">Choice</option><option value="checkbox">Checkbox</option></select></label><label data-opts hidden>Choices<input name="opts" placeholder="Done, In progress, Not started"></label></form>',m=>{const f=m.querySelector('form'),name=f.elements.name.value.trim();if(!name)return;x.fields.push({id:uid(),name,type:f.elements.type.value,options:f.elements.opts.value.split(',').map(q=>q.trim()).filter(Boolean)});save();modal.remove();editTracker(x)});modal.querySelector('[name=type]').onchange=e=>modal.querySelector('[data-opts]').hidden=e.target.value!=='select'}
function addRecord(x){
const body='<form class="rc-form"><label>Record title<input name="title" required placeholder="e.g. Test 01"></label><label>Date<input name="date" type="date" value="'+new Date().toISOString().slice(0,10)+'"></label>'+x.fields.map(f=>'<label>'+esc(f.name)+(f.type==='select'?'<select name="v_'+f.id+'"><option value="">Choose</option>'+f.options.map(o=>'<option>'+esc(o)+'</option>').join('')+'</select>':f.type==='checkbox'?'<input type="checkbox" name="v_'+f.id+'">':'<input name="v_'+f.id+'" type="'+(f.type==='number'?'number':f.type==='date'?'date':'text')+'" step="any">')+'</label>').join('')+'<label>Notes<textarea name="notes"></textarea></label></form>';
sheet('Add record',body,m=>{const f=m.querySelector('form'),title=f.elements.title.value.trim();if(!title)return;const values={};x.fields.forEach(q=>{const el=f.elements['v_'+q.id];values[q.id]=q.type==='checkbox'?el.checked:el.value});x.records.unshift({id:uid(),title,date:f.elements.date.value,notes:f.elements.notes.value,values});save();modal.remove();render()})
}
function recordRender(){
const x=t(),q=r();if(!x||!q)return openTracker(x?.id);
root.innerHTML=head(q.title,date(q.date),'<button class="rc-action" data-edit-record>Edit</button>')+'<div class="rc-panel"><div class="rc-section"><strong>Record details</strong><span class="rc-muted">'+esc(x.name)+'</span></div>'+x.fields.map(f=>'<div class="rc-row"><span><small>'+esc(f.name)+'</small><strong>'+esc(f.type==='checkbox'?(q.values[f.id]?'Complete':'Incomplete'):(q.values[f.id]||'—'))+'</strong></span></div>').join('')+(q.notes?'<div class="rc-row"><span><small>Notes</small><strong>'+esc(q.notes)+'</strong></span></div>':'')+'</div><button class="rc-action" data-delete-record>Delete record</button>';
root.querySelector('[data-back]').onclick=()=>openTracker(x.id);root.querySelector('[data-edit-record]').onclick=()=>editRecord(x,q);root.querySelector('[data-delete-record]').onclick=()=>{if(confirm('Delete this record?')){x.records=x.records.filter(a=>a.id!==q.id);save();openTracker(x.id)}}
}
function editRecord(x,q){
const body='<form class="rc-form"><label>Title<input name="title" value="'+esc(q.title)+'"></label><label>Date<input name="date" type="date" value="'+esc(q.date)+'"></label>'+x.fields.map(f=>'<label>'+esc(f.name)+(f.type==='select'?'<select name="v_'+f.id+'"><option value="">Choose</option>'+f.options.map(o=>'<option '+(q.values[f.id]===o?'selected':'')+'>'+esc(o)+'</option>').join('')+'</select>':f.type==='checkbox'?'<input type="checkbox" name="v_'+f.id+'" '+(q.values[f.id]?'checked':'')+'>':'<input name="v_'+f.id+'" type="'+(f.type==='number'?'number':f.type==='date'?'date':'text')+'" value="'+esc(q.values[f.id]??'')+'">')+'</label>').join('')+'<label>Notes<textarea name="notes">'+esc(q.notes)+'</textarea></label></form>';
sheet('Edit record',body,m=>{const f=m.querySelector('form');q.title=f.elements.title.value.trim()||q.title;q.date=f.elements.date.value;q.notes=f.elements.notes.value;x.fields.forEach(a=>{const el=f.elements['v_'+a.id];q.values[a.id]=a.type==='checkbox'?el.checked:el.value});save();modal.remove();render()})
}

// SYLLABUS TRACKER — stored separately from custom progress trackers.
const subjectsOf=x=>Array.isArray(x.subjects)?x.subjects:[];
const allChapters=x=>x.mode==='subjects'?subjectsOf(x).flatMap(a=>a.chapters||[]):(x.chapters||[]);
const chapterDone=c=>!!c.manualComplete||((c.subtasks||[]).length>0&&(c.subtasks||[]).every(q=>q.done));
function syllabusCounts(x){const a=allChapters(x);return {total:a.length,done:a.filter(chapterDone).length,partial:a.filter(c=>!chapterDone(c)&&(c.subtasks||[]).some(q=>q.done)).length}}
const syllabus=()=>db.syllabi.find(x=>x.id===sid),subject=()=>subjectsOf(syllabus()||{}).find(x=>x.id===subid),chapter=()=>{const x=syllabus();return x?.mode==='subjects'?subject()?.chapters?.find(q=>q.id===cid):x?.chapters?.find(q=>q.id===cid)};
function completionEvent(c,was){const now=chapterDone(c);if(now!==was){c.events=c.events||[];c.events.push({done:now,at:new Date().toISOString()})}}
function createSyllabus(){const body='<form class="rc-form"><label>Syllabus name<input name="name" required placeholder="e.g. NEET 2027"></label><label>Organization<select name="mode"><option value="subjects">Subject-wise</option><option value="all">All chapters in one list</option></select></label><p class="rc-muted">You can add, rename and reorganize everything later.</p></form>';sheet('New syllabus',body,m=>{const f=m.querySelector('form'),name=f.elements.name.value.trim();if(!name)return;const x={id:uid(),name,mode:f.elements.mode.value,subjects:[],chapters:[]};db.syllabi.unshift(x);sid=x.id;save();modal.remove();page='syllabus';render()})}
function syllabusHome(){const x=syllabus();if(!x)return home();const count=syllabusCounts(x),pct=count.total?Math.round(count.done/count.total*100):0;const list=x.mode==='subjects'?subjectsOf(x):[{id:'all',name:'All chapters',icon:'📚',color:'#9b87d5',chapters:x.chapters||[]}];
root.innerHTML=head(x.name,'Syllabus overview','<button class="rc-action" data-demo-syllabus>'+(x.demoMode?'Clear demo':'Demo mode')+'</button><button class="rc-action" data-syllabus-edit>•••</button>')+
'<div class="rc-statrow"><div class="rc-stat"><b>'+count.total+'</b><small>Added chapters</small></div><div class="rc-stat"><b>'+count.done+'</b><small>Completed</small></div><div class="rc-stat"><b>'+pct+'%</b><small>Progress</small></div></div>'+
'<div class="rc-panel"><div class="rc-section"><strong>Overall completion</strong><b>'+pct+'%</b></div><div class="rc-progress"><i style="width:'+pct+'%"></i></div><div class="rc-muted rc-legend">'+count.partial+' in progress · '+(count.total-count.done-count.partial)+' not started</div></div>'+
'<div class="rc-panel"><strong>Added vs completed chapters</strong><div class="rc-bars"><div><span>Added</span><b>'+count.total+'</b></div><div><span>Completed</span><b>'+count.done+'</b></div></div><div class="rc-chartbar"><i style="width:'+(count.total?count.done/count.total*100:0)+'%"></i></div></div>'+
'<div class="rc-section"><strong>'+(x.mode==='subjects'?'Subjects':'Chapters')+'</strong><button class="rc-primary" data-add-subject>'+(x.mode==='subjects'?'＋ Add subject':'＋ Add chapter')+'</button></div>'+
(list.length?'<div class="rc-grid">'+list.map(a=>'<button class="rc-card" data-subject="'+esc(a.id)+'"><span class="rc-glyph" style="background:'+esc(a.color||'#8d79c8')+'22;color:'+esc(a.color||'#8d79c8')+'">'+esc(a.icon||'📚')+'</span><strong>'+esc(a.name)+'</strong><small>'+(a.chapters||[]).filter(chapterDone).length+'/'+(a.chapters||[]).length+' chapters complete</small></button>').join('')+'</div>':'<div class="rc-panel rc-empty">No chapters yet. Add your first one.</div>');
root.querySelector('[data-back]').onclick=home;root.querySelector('[data-syllabus-edit]').onclick=()=>editSyllabus(x);root.querySelector('[data-demo-syllabus]').onclick=()=>toggleSyllabusDemo(x);root.querySelector('[data-add-subject]').onclick=()=>x.mode==='subjects'?addSubject(x):addChapter(x,null);root.querySelectorAll('[data-subject]').forEach(b=>b.onclick=()=>{subid=b.dataset.subject;page='syllabusSubject';render()});
}

function toggleSyllabusDemo(x){
if(x.demoMode){x.subjects=(x.subjects||[]).filter(a=>!a.demo);x.chapters=(x.chapters||[]).filter(a=>!a.demo);x.demoMode=false;save();render();return}
const makeChapter=(name)=>({id:uid(),name,subtasks:['Reading','PYQ','Revision'].map((t,i)=>({id:uid(),name:t,done:i===0||Math.random()>.55,history:[]})),manualComplete:false,events:[],demo:true});
if(x.mode==='subjects'){[['Biology','🧬','#d58cb1'],['Physics','⚛️','#8d9bd5'],['Chemistry','🧪','#7bb6a7']].forEach(([name,icon,color])=>x.subjects.push({id:uid(),name:'Demo '+name,icon,color,chapters:['Foundations','Core concepts','Applications','Practice set','Revision'].map(makeChapter),demo:true}))}
else x.chapters.push(...['Foundations','Core concepts','Applications','Practice set','Revision','Final review'].map(makeChapter));
x.demoMode=true;save();render()
}

function editSyllabus(x){sheet('Syllabus settings','<form class="rc-form"><label>Name<input name="name" value="'+esc(x.name)+'"></label><button type="button" class="rc-action" data-delete-syllabus>Delete syllabus</button></form>',m=>{x.name=m.querySelector('[name=name]').value.trim()||x.name;save();modal.remove();render()});modal.querySelector('[data-delete-syllabus]').onclick=()=>{if(confirm('Delete this syllabus and all its subjects, chapters and history?')){db.syllabi=db.syllabi.filter(q=>q.id!==x.id);save();modal.remove();home()}}}
function addSubject(x){const body='<form class="rc-form"><label>Subject name<input name="name" required placeholder="e.g. Biology"></label><label>Icon or logo<input name="icon" value="📘" maxlength="8"></label><label>Colour<input name="color" type="color" value="#9b87d5"></label></form>';sheet('Add subject',body,m=>{const f=m.querySelector('form'),name=f.elements.name.value.trim();if(!name)return;const q={id:uid(),name,icon:f.elements.icon.value||'📘',color:f.elements.color.value,chapters:[]};x.subjects.push(q);save();modal.remove();subid=q.id;page='syllabusSubject';render()})}
function syllabusSubject(){const x=syllabus(),a=subject();if(!x||!a)return syllabusHome();const done=(a.chapters||[]).filter(chapterDone).length,total=(a.chapters||[]).length,pct=total?Math.round(done/total*100):0;
root.innerHTML=head(a.name,'Subject · '+done+'/'+total+' chapters complete',x.mode==='subjects'?'<button class="rc-action" data-sub-edit>•••</button>':'')+'<div class="rc-panel"><div class="rc-section"><strong>Subject progress</strong><b>'+pct+'%</b></div><div class="rc-progress"><i style="width:'+pct+'%;background:'+esc(a.color)+'"></i></div></div><div class="rc-section"><strong>Chapters</strong><button class="rc-primary" data-add-chapter>＋ Add chapter</button></div>'+
(a.chapters.length?'<div class="rc-panel">'+a.chapters.map(c=>'<button class="rc-chapter" data-chapter="'+esc(c.id)+'"><span><strong>'+esc(c.name)+'</strong><small>'+(chapterDone(c)?'Completed':(c.subtasks||[]).filter(q=>q.done).length+'/'+(c.subtasks||[]).length+' tasks · '+((c.subtasks||[]).length?'In progress':'Not started'))+'</small></span><b>'+(chapterDone(c)?'✓':'›')+'</b></button>').join('')+'</div>':'<div class="rc-panel rc-empty">No chapters added yet.</div>');
root.querySelector('[data-back]').onclick=()=>{page='syllabus';render()};root.querySelector('[data-add-chapter]').onclick=()=>addChapter(x,a);root.querySelector('[data-sub-edit]')?.addEventListener('click',()=>editSubject(x,a));root.querySelectorAll('[data-chapter]').forEach(b=>b.onclick=()=>{cid=b.dataset.chapter;page='syllabusChapter';render()})
}
function editSubject(x,a){const body='<form class="rc-form"><label>Subject name<input name="name" value="'+esc(a.name)+'"></label><label>Icon or logo<input name="icon" value="'+esc(a.icon)+'"></label><label>Colour<input name="color" type="color" value="'+esc(a.color)+'"></label><button type="button" class="rc-action" data-delete-subject>Delete subject</button></form>';sheet('Edit subject',body,m=>{const f=m.querySelector('form');a.name=f.elements.name.value.trim()||a.name;a.icon=f.elements.icon.value||'📘';a.color=f.elements.color.value;save();modal.remove();render()});modal.querySelector('[data-delete-subject]').onclick=()=>{if(confirm('Delete this subject and all its chapters/history?')){x.subjects=x.subjects.filter(q=>q.id!==a.id);save();modal.remove();page='syllabus';render()}}}
function addChapter(x,a){const body='<form class="rc-form"><label>Chapter name<input name="name" required placeholder="Enter chapter name"></label><label>Initial subtasks<input name="tasks" value="Reading, PYQ, Revision" placeholder="Comma-separated task names"></label><p class="rc-muted">These are editable starter tasks. You can add, rename or remove tasks later.</p></form>';sheet('Add chapter',body,m=>{const f=m.querySelector('form'),name=f.elements.name.value.trim();if(!name)return;const c={id:uid(),name,subtasks:f.elements.tasks.value.split(',').map(q=>q.trim()).filter(Boolean).map(name=>({id:uid(),name,done:false,history:[]})),manualComplete:false,events:[]};if(x.mode==='subjects')a.chapters.push(c);else x.chapters.push(c);save();modal.remove();if(x.mode==='subjects'){cid=c.id;page='syllabusChapter'}else{cid=c.id;page='syllabusChapter'}render()})}
function syllabusChapter(){const x=syllabus(),c=chapter();if(!x||!c)return x?.mode==='subjects'?syllabusSubject():syllabusHome();const tasks=c.subtasks||[],done=tasks.filter(q=>q.done).length,pct=tasks.length?Math.round(done/tasks.length*100):(c.manualComplete?100:0),complete=chapterDone(c),events=(c.events||[]).slice().reverse();
root.innerHTML=head(c.name,'Chapter details','<button class="rc-action" data-chapter-edit>•••</button>')+'<div class="rc-panel"><div class="rc-section"><strong>Chapter progress</strong><b>'+pct+'%</b></div><div class="rc-progress"><i style="width:'+pct+'%"></i></div><div class="rc-muted">'+done+'/'+tasks.length+' subtasks completed · '+(complete?'Chapter complete':'Not complete')+'</div></div>'+
'<div class="rc-section"><strong>Subtasks</strong><button class="rc-primary" data-add-task>＋ Add task</button></div>'+
(tasks.length?'<div class="rc-panel">'+tasks.map(q=>'<div class="rc-task"><button class="rc-check '+(q.done?'done':'')+'" data-toggle-task="'+esc(q.id)+'">'+(q.done?'✓':'')+'</button><span><strong>'+esc(q.name)+'</strong><small>'+(q.done?'Completed '+esc(q.history?.filter(h=>h.done).slice(-1)[0]?.at?new Date(q.history.filter(h=>h.done).slice(-1)[0].at).toLocaleDateString():''):'Pending')+'</small></span><button class="rc-more" data-task-edit="'+esc(q.id)+'">•••</button></div>').join('')+'</div>':'<div class="rc-panel rc-empty">No subtasks. You can still mark this chapter complete manually.</div>')+
'<div class="rc-panel"><div class="rc-section"><strong>Chapter completion</strong><span class="rc-muted">'+(complete?'Completed':'Incomplete')+'</span></div><button class="rc-action rc-wide" data-manual>'+ (c.manualComplete?'Remove manual completion':'Mark chapter complete manually')+'</button></div>'+
'<div class="rc-panel"><strong>Completion history</strong>'+(events.length?events.map(e=>'<div class="rc-history"><span>'+(e.done?'Chapter completed':'Chapter reopened')+'</span><small>'+esc(new Date(e.at).toLocaleString())+'</small></div>').join(''):'<p class="rc-muted">No chapter completion events yet.</p>')+'</div>';
root.querySelector('[data-back]').onclick=()=>{page=x.mode==='subjects'?'syllabusSubject':'syllabus';render()};root.querySelector('[data-chapter-edit]').onclick=()=>editChapter(x,c);root.querySelector('[data-add-task]').onclick=()=>addTask(c);root.querySelectorAll('[data-toggle-task]').forEach(b=>b.onclick=()=>{const q=tasks.find(z=>z.id===b.dataset.toggleTask),was=chapterDone(c);q.done=!q.done;q.history=q.history||[];q.history.push({done:q.done,at:new Date().toISOString()});completionEvent(c,was);save();render()});root.querySelector('[data-manual]').onclick=()=>{const was=chapterDone(c);c.manualComplete=!c.manualComplete;completionEvent(c,was);save();render()};root.querySelectorAll('[data-task-edit]').forEach(b=>b.onclick=()=>editTask(c,b.dataset.taskEdit))
}
function editChapter(x,c){const body='<form class="rc-form"><label>Chapter name<input name="name" value="'+esc(c.name)+'"></label><button type="button" class="rc-action" data-delete-chapter>Delete chapter</button></form>';sheet('Edit chapter',body,m=>{c.name=m.querySelector('[name=name]').value.trim()||c.name;save();modal.remove();render()});modal.querySelector('[data-delete-chapter]').onclick=()=>{if(confirm('Delete this chapter and its completion history?')){if(x.mode==='subjects'){const a=subject();a.chapters=a.chapters.filter(q=>q.id!==c.id);page='syllabusSubject'}else{x.chapters=x.chapters.filter(q=>q.id!==c.id);page='syllabus'}save();modal.remove();render()}}}
function addTask(c){sheet('Add subtask','<form class="rc-form"><label>Task name<input name="name" required placeholder="e.g. NCERT revision"></label></form>',m=>{const name=m.querySelector('[name=name]').value.trim();if(!name)return;c.subtasks.push({id:uid(),name,done:false,history:[]});save();modal.remove();render()})}
function editTask(c,id){const q=c.subtasks.find(z=>z.id===id);if(!q)return;sheet('Edit subtask','<form class="rc-form"><label>Task name<input name="name" value="'+esc(q.name)+'"></label><button type="button" class="rc-action" data-remove-task>Remove task</button></form>',m=>{q.name=m.querySelector('[name=name]').value.trim()||q.name;save();modal.remove();render()});modal.querySelector('[data-remove-task]').onclick=()=>{if(confirm('Remove this subtask and its history?')){const was=chapterDone(c);c.subtasks=c.subtasks.filter(z=>z.id!==id);completionEvent(c,was);save();modal.remove();render()}}}


function revisionBacklog(){
const items=db.revisionItems||[],pending=items.filter(q=>q.status!=='revised'),done=items.length-pending.length;
const subjects=['Biology','Physics','Chemistry','Other'];
root.innerHTML=head('Revision Backlog','Topics collected for another review','<button class="rc-action" data-demo-revision>'+(db.revisionItems.some(q=>q.demo)?'Clear demo':'Demo mode')+'</button><button class="rc-primary" data-add-revision>＋ Add topic</button>')+
'<div class="rc-statrow"><div class="rc-stat"><b>'+pending.length+'</b><small>To revise</small></div><div class="rc-stat"><b>'+done+'</b><small>Revised</small></div><div class="rc-stat"><b>'+items.length+'</b><small>Total topics</small></div></div>'+
'<div class="rc-panel rc-backlog-tools"><label>Subject<select data-filter-subject><option value="all">All subjects</option>'+subjects.map(s=>'<option>'+s+'</option>').join('')+'</select></label><label>Status<select data-filter-status><option value="all">All statuses</option><option value="pending">To revise</option><option value="revising">In progress</option><option value="revised">Revised</option></select></label></div>'+
'<div data-revision-list></div>';
const list=root.querySelector('[data-revision-list]');
function draw(){const sf=root.querySelector('[data-filter-subject]').value,st=root.querySelector('[data-filter-status]').value;const shown=items.filter(q=>(sf==='all'||q.subject===sf)&&(st==='all'||q.status===st)).sort((a,b)=>({high:0,medium:1,low:2}[a.priority]??1)-({high:0,medium:1,low:2}[b.priority]??1)||String(b.createdAt).localeCompare(String(a.createdAt)));
list.innerHTML=shown.length?'<div class="rc-panel">'+shown.map(q=>'<button class="rc-backlog-item" data-revision="'+esc(q.id)+'"><span class="rc-rev-dot '+esc(q.status)+'"></span><span class="rc-rev-main"><strong>'+esc(q.topic)+'</strong><small>'+esc(q.subject)+' · '+(q.sourceTest?'From '+esc(q.sourceTest):'Added manually')+'</small></span><span class="rc-rev-meta"><small class="rc-priority '+esc(q.priority)+'">'+esc(q.priority||'medium')+'</small><b>›</b></span></button>').join('')+'</div>':'<div class="rc-panel rc-empty"><strong>No matching topics</strong><p>Add a topic you want to revisit. Test analysis notes can be connected here when Marks Tracker is added.</p></div>'}
root.querySelector('[data-back]').onclick=home;root.querySelector('[data-add-revision]').onclick=()=>editRevision();root.querySelector('[data-demo-revision]').onclick=()=>toggleRevisionDemo();root.querySelector('[data-filter-subject]').onchange=draw;root.querySelector('[data-filter-status]').onchange=draw;list.onclick=e=>{const b=e.target.closest('[data-revision]');if(b){subid=b.dataset.revision;page='revisionItem';render()}};draw()
}

function toggleRevisionDemo(){
const demos=(db.revisionItems||[]).filter(q=>q.demo);
if(demos.length){db.revisionItems=db.revisionItems.filter(q=>!q.demo);save();render();return}
const topics=['Cell cycle checkpoints','Plant growth regulators','Molecular basis of inheritance','Electrostatics','Current electricity','Chemical bonding','Human reproduction','Evolution','Ray optics','Coordination compounds','Biomolecules','Thermodynamics','Genetics practice','Organic reaction mechanisms','Semiconductors','Ecology revision','Waves and oscillations','Human physiology'];
const subjects=['Biology','Physics','Chemistry'];
const now=new Date();
topics.forEach((topic,i)=>{const d=new Date(now);d.setDate(d.getDate()-i*19);const status=['pending','revising','revised'][i%3];db.revisionItems.push({id:uid(),topic,subject:subjects[i%3],note:'Demo note: revisit key concepts and practise questions.',priority:['high','medium','low'][i%3],sourceTest:'Demo Test '+(Math.floor(i/3)+1),dueDate:'',status,createdAt:d.toISOString(),history:[],demo:true})});
save();render()
}

function editRevision(q){
const editing=!!q,body='<form class="rc-form"><label>Topic / concept<input name="topic" required placeholder="e.g. Plant growth regulators" value="'+esc(q?.topic||'')+'"></label><label>Subject<select name="subject">'+['Biology','Physics','Chemistry','Other'].map(s=>'<option '+((q?.subject||'Biology')===s?'selected':'')+'>'+s+'</option>').join('')+'</select></label><label>Why revisit it?<textarea name="note" placeholder="What did you miss or what should you revise?">'+esc(q?.note||'')+'</textarea></label><label>Priority<select name="priority">'+['high','medium','low'].map(s=>'<option '+((q?.priority||'medium')===s?'selected':'')+'>'+s+'</option>').join('')+'</select></label><label>Source test (optional)<input name="source" placeholder="e.g. Test 01" value="'+esc(q?.sourceTest||'')+'"></label><label>Next revision date (optional)<input name="due" type="date" value="'+esc(q?.dueDate||'')+'"></label></form>';
sheet(editing?'Edit revision topic':'Add to revision backlog',body,m=>{const f=m.querySelector('form'),topic=f.elements.topic.value.trim();if(!topic)return;const data={topic,subject:f.elements.subject.value,note:f.elements.note.value.trim(),priority:f.elements.priority.value,sourceTest:f.elements.source.value.trim(),dueDate:f.elements.due.value};if(q)Object.assign(q,data);else db.revisionItems.unshift({id:uid(),...data,status:'pending',createdAt:new Date().toISOString(),history:[]});save();modal.remove();page='revisionBacklog';render()})
}
function revisionItem(){
const q=(db.revisionItems||[]).find(x=>x.id===subid);if(!q){page='revisionBacklog';return render()}
const labels={pending:'To revise',revising:'In progress',revised:'Revised'};
root.innerHTML=head(q.topic,q.subject+' · '+labels[q.status||'pending'],'<button class="rc-action" data-edit-revision>Edit</button>')+
'<div class="rc-panel"><div class="rc-section"><strong>Revision status</strong><span class="rc-muted">'+labels[q.status||'pending']+'</span></div><div class="rc-rev-status">'+['pending','revising','revised'].map(s=>'<button class="'+((q.status||'pending')===s?'active':'')+'" data-status="'+s+'">'+labels[s]+'</button>').join('')+'</div></div>'+
(q.note?'<div class="rc-panel"><strong>What to revisit</strong><p class="rc-note-text">'+esc(q.note)+'</p></div>':'')+
'<div class="rc-panel rc-rev-details">'+(q.sourceTest?'<div><small>Source test</small><strong>'+esc(q.sourceTest)+'</strong></div>':'')+'<div><small>Priority</small><strong class="rc-priority '+esc(q.priority)+'">'+esc(q.priority||'medium')+'</strong></div>'+(q.dueDate?'<div><small>Next revision</small><strong>'+date(q.dueDate)+'</strong></div>':'')+'<div><small>Added</small><strong>'+date((q.createdAt||'').slice(0,10))+'</strong></div></div>'+
'<div class="rc-panel"><strong>Revision history</strong>'+((q.history||[]).length?q.history.slice().reverse().map(h=>'<div class="rc-history"><span>'+labels[h.status]+'</span><small>'+esc(new Date(h.at).toLocaleString())+'</small></div>').join(''):'<p class="rc-muted">No revision updates yet.</p>')+'</div><button class="rc-action rc-danger" data-delete-revision>Delete topic</button>';
root.querySelector('[data-back]').onclick=()=>{page='revisionBacklog';render()};root.querySelector('[data-edit-revision]').onclick=()=>editRevision(q);root.querySelectorAll('[data-status]').forEach(b=>b.onclick=()=>{const status=b.dataset.status;if(status!==q.status){q.status=status;q.history=q.history||[];q.history.push({status,at:new Date().toISOString()});if(status==='revised')q.revisedAt=new Date().toISOString();save();render()}});root.querySelector('[data-delete-revision]').onclick=()=>{if(confirm('Delete this revision topic?')){db.revisionItems=db.revisionItems.filter(x=>x.id!==q.id);save();page='revisionBacklog';render()}}
}


/* MARKS TRACKER — NEET defaults, editable maxima per test. */
const markSubjects=[{id:'biology',name:'Biology',max:360},{id:'physics',name:'Physics',max:180},{id:'chemistry',name:'Chemistry',max:180}];
const markTotal=q=>markSubjects.reduce((n,a)=>n+Number(q.scores?.[a.id]||0),0);
const markMax=q=>markSubjects.reduce((n,a)=>n+Number(q.maxima?.[a.id]??a.max),0);
const markPct=q=>markMax(q)?Math.round(markTotal(q)/markMax(q)*100):0;
const markDate=q=>date(q.date);
function marksHome(){
const tests=[...db.marksTests].sort((a,b)=>(a.date||'').localeCompare(b.date||''));
const scores=tests.map(markTotal),avg=scores.length?Math.round(scores.reduce((a,b)=>a+b,0)/scores.length):'—',best=scores.length?Math.max(...scores):'—';
root.innerHTML=head('Marks Tracker','NEET score history','<button class="rc-action" data-demo-marks>'+(db.marksTests.some(q=>q.demo)?'Clear demo':'Demo mode')+'</button><button class="rc-primary" data-add-mark>＋ Add test</button>')+
'<div class="rc-statrow rc-mark-statrow"><div class="rc-stat"><b>'+tests.length+'</b><small>Tests</small></div><div class="rc-stat"><b>'+avg+'</b><small>Average / 720</small></div><div class="rc-stat"><b>'+best+'</b><small>Best / 720</small></div></div>'+
'<section class="rc-panel rc-mark-graph-card"><div class="rc-mark-tabs" role="tablist"><button type="button" class="rc-mark-tab is-active" data-mark-tab="total" role="tab" aria-selected="true">Test trend</button><button type="button" class="rc-mark-tab" data-mark-tab="subjects" role="tab" aria-selected="false">Subject-wise</button></div><div class="rc-mark-chart-heading"><div><strong data-chart-title>Test trend</strong><small data-chart-subtitle>Overall marks · Out of 720</small></div><span class="rc-mark-chart-hint">Tap a point for details</span></div><div class="rc-mark-chart-scroll"><div class="rc-mark-chart-wrap">'+marksChart(tests,'total')+'</div></div></section>'+
'<div class="rc-section rc-mark-history-heading"><strong>Test history</strong><button class="rc-action" data-add-mark>＋ Add test</button></div>'+
(tests.length?'<div class="rc-panel rc-mark-history">'+[...tests].reverse().map(q=>'<button class="rc-mark-row" data-mark="'+esc(q.id)+'"><span class="rc-mark-row-main"><strong>'+esc(q.name)+'</strong><small>'+markDate(q)+(q.demo?' · Demo':'')+'</small></span><span class="rc-mark-score"><b>'+markTotal(q)+'</b><small>/ '+markMax(q)+'</small></span><span>›</span></button>').join('')+'</div>':'<div class="rc-panel rc-empty"><strong>No tests added yet</strong><p>Add your first test to start tracking scores and subject-wise progress.</p></div>');
root.querySelector('[data-back]').onclick=home;
root.querySelector('[data-demo-marks]').onclick=toggleMarksDemo;
root.querySelectorAll('[data-add-mark]').forEach(b=>b.onclick=()=>editMarkTest());
root.querySelectorAll('[data-mark]').forEach(b=>b.onclick=()=>{markId=b.dataset.mark;page='marksTest';render()});
root.querySelectorAll('[data-mark-tab]').forEach(tab=>tab.onclick=()=>{
 const mode=tab.dataset.markTab;
 root.querySelectorAll('[data-mark-tab]').forEach(t=>{const on=t===tab;t.classList.toggle('is-active',on);t.setAttribute('aria-selected',String(on))});
 root.querySelector('[data-chart-title]').textContent=mode==='total'?'Test trend':'Subject-wise performance';
 root.querySelector('[data-chart-subtitle]').textContent=mode==='total'?'Overall marks · Out of 720':'Subject scores · Percentage scale';
 root.querySelector('.rc-mark-chart-wrap').innerHTML=marksChart(tests,mode);
});
root.querySelector('.rc-mark-chart-wrap').addEventListener('click',e=>{
 const point=e.target.closest('[data-chart-point]');if(!point)return;
 const idx=Number(point.dataset.chartPoint),q=tests[idx];if(!q)return;
 root.querySelector('.rc-mark-point-popover')?.remove();
 const box=root.querySelector('.rc-mark-chart-wrap'),boxRect=box.getBoundingClientRect(),ptRect=point.getBoundingClientRect();
 const left=Math.max(8,Math.min(box.clientWidth-224,ptRect.left+ptRect.width/2-boxRect.left-112));
 const top=Math.max(8,ptRect.top-boxRect.top-132);
 const details='<div class="rc-mark-popover-top"><strong>'+esc(q.name)+'</strong><button type="button" data-close-mark-popover aria-label="Close">×</button></div><b class="rc-mark-popover-total">'+markTotal(q)+' <small>/ '+markMax(q)+'</small></b><small class="rc-mark-popover-date">'+esc(markDate(q))+' · '+markPct(q)+'%</small><div class="rc-mark-popover-subjects">'+markSubjects.map(a=>'<span><i class="rc-mark-dot '+a.id+'"></i>'+a.name+' <b>'+Number(q.scores?.[a.id]||0)+'/'+Number(q.maxima?.[a.id]??a.max)+'</b></span>').join('')+'</div><button type="button" class="rc-mark-popover-open" data-open-mark="'+esc(q.id)+'">View test details →</button>';
 const pop=document.createElement('div');pop.className='rc-mark-point-popover';pop.style.left=left+'px';pop.style.top=top+'px';pop.innerHTML=details;box.append(pop);
 pop.querySelector('[data-close-mark-popover]').onclick=()=>pop.remove();
 pop.querySelector('[data-open-mark]').onclick=()=>{markId=q.id;page='marksTest';render()};
});
if(root._marksPopoverCloser)root.removeEventListener('click',root._marksPopoverCloser);root._marksPopoverCloser=e=>{if(!e.target.closest('.rc-mark-chart-wrap'))root.querySelector('.rc-mark-point-popover')?.remove()};root.addEventListener('click',root._marksPopoverCloser);
}
function toggleMarksDemo(){
if(db.marksTests.some(q=>q.demo)){db.marksTests=db.marksTests.filter(q=>!q.demo);save();render();return}
const now=new Date();
for(let i=23;i>=0;i--){const d=new Date(now);d.setDate(d.getDate()-i*16);const scores={biology:Math.round(190+Math.random()*165),physics:Math.round(65+Math.random()*105),chemistry:Math.round(70+Math.random()*100)};db.marksTests.push({id:uid(),name:'Demo Test '+String(24-i).padStart(2,'0'),date:d.toISOString().slice(0,10),scores,maxima:{biology:360,physics:180,chemistry:180},analysis:'Demo analysis: review mistakes and revise weak chapters.',subjectNotes:{biology:'Demo: revise diagrams and NCERT lines.',physics:'Demo: practise numericals and formula application.',chemistry:'Demo: revise reactions and concepts.'},createdAt:d.toISOString(),demo:true})}
save();render()
}
function marksChart(tests,mode){
const ordered=tests;
if(!ordered.length)return '<div class="rc-chart-empty">Add tests to see your progress graph.</div>';
const subjects=mode==='subjects',W=Math.max(340,ordered.length*54+62),H=252,left=42,right=16,top=18,bottom=220,plotW=W-left-right;
const xAt=i=>left+(ordered.length>1?i*plotW/(ordered.length-1):plotW/2);
const yTotal=v=>v<=200?bottom-(Math.max(0,v)/200)*48:154-((Math.min(720,v)-200)/520)*112;
const ySubject=v=>bottom-(Math.max(0,Math.min(100,v))/100)*(bottom-top);
const yAt=v=>subjects?ySubject(v):yTotal(v);
const ticks=subjects?[0,20,40,60,80,100]:[0,50,100,150,200,250,300,350,400,450,500,550,600,650,700,720];
const grid=ticks.map(v=>{const y=yAt(v);return '<line class="rc-mark-gridline" x1="'+left+'" y1="'+y+'" x2="'+(W-right)+'" y2="'+y+'"/><text class="rc-mark-axis-label" x="'+(left-9)+'" y="'+(y+3)+'" text-anchor="end">'+(subjects?v+'%':v)+'</text>'}).join('');
const axisBreak=subjects?'':'<path class="rc-mark-axis-break" d="M'+(left-4)+' 163 l8 -5 M'+(left-4)+' 168 l8 -5"/>';
const lineFor=(id,color)=>{const vals=ordered.map(q=>subjects?(Number(q.scores?.[id]||0)/Math.max(1,Number(q.maxima?.[id]??markSubjects.find(a=>a.id===id).max))*100):markTotal(q));const pts=vals.map((v,i)=>({x:xAt(i),y:yAt(v)}));const path=pts.map((p,i)=>(i?'L':'M')+p.x+' '+p.y).join(' ');const area=path+' L'+pts[pts.length-1].x+' '+bottom+' L'+pts[0].x+' '+bottom+' Z';return '<path class="rc-mark-area '+id+'" d="'+area+'"/><path class="rc-mark-line '+id+'" d="'+path+'"/>'+pts.map((p,i)=>'<circle class="rc-mark-point '+id+'" data-chart-point="'+i+'" tabindex="0" role="button" aria-label="'+esc(ordered[i].name)+', '+(subjects?Math.round(vals[i])+' percent':markTotal(ordered[i])+' marks')+'" cx="'+p.x+'" cy="'+p.y+'" r="5.5"/>').join('')};
const series=subjects?markSubjects.map(a=>lineFor(a.id,a.id)).join(''):lineFor('total','total');
const xLabels=ordered.map((q,i)=>'<text class="rc-mark-x-label" x="'+xAt(i)+'" y="241" text-anchor="middle">'+(i+1)+'</text>').join('');
const legend=subjects?'<div class="rc-mark-legend">'+markSubjects.map(a=>'<span><i class="rc-mark-dot '+a.id+'"></i>'+a.name+'</span>').join('')+'</div>':'<div class="rc-mark-legend"><span><i class="rc-mark-dot total"></i>Total marks</span></div>';
return '<svg class="rc-chart rc-mark-chart" style="width:'+W+'px;max-width:none" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+(subjects?'Subject-wise marks trend':'Overall marks trend')+'">'+grid+axisBreak+series+xLabels+'</svg>'+legend;
}
function editMarkTest(q){
const editing=!!q,body='<form class="rc-form"><label>Test name<input name="name" required placeholder="e.g. Full Syllabus Test 01" value="'+esc(q?.name||'')+'"></label><label>Date<input name="date" type="date" value="'+esc(q?.date||new Date().toISOString().slice(0,10))+'"></label><div class="rc-mark-form-heading">Subject scores and maximum marks</div>'+
markSubjects.map(a=>'<div class="rc-mark-input-grid"><label>'+a.name+' score<input name="score_'+a.id+'" type="number" min="0" step="1" value="'+esc(q?.scores?.[a.id]??'')+'" placeholder="0"></label><label>Out of<input name="max_'+a.id+'" type="number" min="1" step="1" value="'+esc(q?.maxima?.[a.id]??a.max)+'"></label></div>').join('')+
'<p class="rc-muted">Default total: Biology 360 + Physics 180 + Chemistry 180 = 720. You can change maximum marks for this test.</p><label>Overall analysis<textarea name="analysis" placeholder="What went well? What should you improve?">'+esc(q?.analysis||'')+'</textarea></label></form>';
sheet(editing?'Edit test':'Add test',body,m=>{
const f=m.querySelector('form'),name=f.elements.name.value.trim();if(!name)return;
const scores={},maxima={};let valid=true;
markSubjects.forEach(a=>{const sc=f.elements['score_'+a.id].value,ma=f.elements['max_'+a.id].value;scores[a.id]=sc===''?0:Number(sc);maxima[a.id]=Number(ma);if(!Number.isFinite(scores[a.id])||!Number.isFinite(maxima[a.id])||maxima[a.id]<=0||scores[a.id]<0||scores[a.id]>maxima[a.id])valid=false});
if(!valid){alert('Enter valid scores. Each score must be between 0 and its maximum marks.');return}
const data={name,date:f.elements.date.value,scores,maxima,analysis:f.elements.analysis.value,subjectNotes:q?.subjectNotes||{}};
if(q)Object.assign(q,data);else db.marksTests.unshift({id:uid(),...data,createdAt:new Date().toISOString()});
save();modal.remove();if(q){markId=q.id;page='marksTest';render()}else{page='marksHome';render()}
});
}
function marksTest(){
const q=db.marksTests.find(x=>x.id===markId);if(!q){page='marksHome';return render()}
const total=markTotal(q),max=markMax(q);
root.innerHTML=head(q.name,markDate(q),'<button class="rc-action" data-edit-mark>Edit</button>')+
'<div class="rc-mark-total"><strong>'+total+' <small>/ '+max+'</small></strong><span>'+markPct(q)+'% overall</span></div>'+
'<div class="rc-panel"><strong>Subject-wise performance</strong>'+markSubjects.map(a=>{const sc=Number(q.scores?.[a.id]||0),ma=Number(q.maxima?.[a.id]??a.max),pct=ma?Math.round(sc/ma*100):0;return '<div class="rc-mark-subject"><div><strong>'+a.name+'</strong><b>'+sc+' / '+ma+'</b></div><div class="rc-progress"><i style="width:'+pct+'%"></i></div><button class="rc-mark-note" data-note="'+a.id+'">'+(q.subjectNotes?.[a.id]?'View / edit analysis':'＋ Add analysis note')+'</button></div>'}).join('')+'</div>'+
'<div class="rc-panel"><strong>Overall analysis</strong><p class="rc-note-text">'+(q.analysis?esc(q.analysis):'<span class="rc-muted">No overall analysis added.</span>')+'</p></div>'+
'<button class="rc-action rc-danger" data-delete-mark>Delete test</button>';
root.querySelector('[data-back]').onclick=()=>{page='marksHome';render()};root.querySelector('[data-edit-mark]').onclick=()=>editMarkTest(q);
root.querySelectorAll('[data-note]').forEach(b=>b.onclick=()=>editSubjectNote(q,b.dataset.note));
root.querySelector('[data-delete-mark]').onclick=()=>{if(confirm('Delete this test and its analysis?')){db.marksTests=db.marksTests.filter(x=>x.id!==q.id);save();page='marksHome';render()}};
}
function editSubjectNote(q,id){
const sub=markSubjects.find(a=>a.id===id),body='<form class="rc-form"><label>'+sub.name+' analysis<textarea name="note" placeholder="Topics to revise, mistakes, concepts to practise...">'+esc(q.subjectNotes?.[id]||'')+'</textarea></label></form>';
sheet(sub.name+' analysis',body,m=>{q.subjectNotes=q.subjectNotes||{};q.subjectNotes[id]=m.querySelector('[name=note]').value;save();modal.remove();render()});
}

function open(){root.classList.remove('hidden');page='home';render()}
function close(){modal?.remove();root.classList.add('hidden')}
window.ShytphoneRecords={open,close,home};render();
})();