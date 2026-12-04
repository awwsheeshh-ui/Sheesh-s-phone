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
root.innerHTML=head('Records','Your trackers','')+
(rows.length?'<div class="rc-tracker-list">'+rows.map(x=>'<button class="rc-tracker-row" data-kind="'+x.type+'" data-id="'+esc(x.id)+'"><span class="rc-tracker-icon">'+esc(x.icon)+'</span><span class="rc-tracker-copy"><strong>'+esc(x.name)+'</strong><small>'+esc(x.meta)+'</small></span><span class="rc-tracker-arrow">›</span></button>').join('')+'</div>':'<div class="rc-home-empty"><div class="rc-home-empty-icon">＋</div><strong>No trackers added yet</strong><p>Tap + to choose a tracker and set it up.</p></div>');
root.querySelector('[data-back]').onclick=()=>{if(window.Shytphone?.showHome)window.Shytphone.showHome();else root.classList.add('hidden')};
root.querySelector('.rc-top').insertAdjacentHTML('afterend','<button class="rc-create-fab" data-create-type aria-label="Create tracker">＋</button>');root.querySelector('[data-create-type]').onclick=()=>{page='typePicker';render()};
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
const neetChapterSeed={
Biology:['The Living World','Biological Classification','Plant Kingdom','Animal Kingdom','Morphology of Flowering Plants','Anatomy of Flowering Plants','Structural Organisation in Animals','Cell: The Unit of Life','Biomolecules','Cell Cycle and Cell Division','Photosynthesis in Higher Plants','Respiration in Plants','Plant Growth and Development','Breathing and Exchange of Gases','Body Fluids and Circulation','Excretory Products and their Elimination','Locomotion and Movement','Neural Control and Coordination','Chemical Coordination and Integration','Sexual Reproduction in Flowering Plants','Human Reproduction','Reproductive Health','Principles of Inheritance and Variation','Molecular Basis of Inheritance','Evolution','Human Health and Disease','Microbes in Human Welfare','Biotechnology: Principles and Processes','Biotechnology and its Applications','Organisms and Populations','Ecosystem','Biodiversity and Conservation'],
Physics:['Physics and Measurement','Kinematics','Laws of Motion','Work, Energy and Power','Rotational Motion','Gravitation','Properties of Solids and Liquids','Thermodynamics','Kinetic Theory of Gases','Oscillations and Waves','Electrostatics','Current Electricity','Magnetic Effects of Current and Magnetism','Electromagnetic Induction and Alternating Currents','Electromagnetic Waves','Optics','Dual Nature of Matter and Radiation','Atoms and Nuclei','Electronic Devices','Experimental Skills'],
Chemistry:['Some Basic Concepts in Chemistry','Atomic Structure','Chemical Bonding and Molecular Structure','Chemical Thermodynamics','Solutions','Equilibrium','Redox Reactions and Electrochemistry','Chemical Kinetics','Classification of Elements and Periodicity in Properties','p-Block Elements','d- and f-Block Elements','Coordination Compounds','Purification and Characterisation of Organic Compounds','Some Basic Principles of Organic Chemistry','Hydrocarbons','Organic Compounds Containing Halogens','Organic Compounds Containing Oxygen','Organic Compounds Containing Nitrogen','Biomolecules','Principles Related to Practical Chemistry']
};
const seedSubjects=x=>{x.subjects=Object.entries(neetChapterSeed).map(([name,chapters],i)=>({id:uid(),name,icon:['🧬','⚛️','🧪'][i],color:['#159a70','#258cdb','#e58a25'][i],chapters:chapters.map(name=>({id:uid(),name,subtasks:['Reading','PYQ','Revision'].map(t=>({id:uid(),name:t,done:false,history:[]})),manualComplete:false,events:[],seeded:true}))}));x.seedVersion=1};
function createSyllabus(){const body='<form class="rc-form"><label>Syllabus name<input name="name" required placeholder="e.g. NEET 2027"></label><label>Organization<select name="mode"><option value="subjects">Subject-wise</option><option value="all">All chapters in one list</option></select></label><p class="rc-muted">Starts with editable NEET chapter lists. You can rename or remove chapters and add your own.</p></form>';sheet('New syllabus',body,m=>{const f=m.querySelector('form'),name=f.elements.name.value.trim();if(!name)return;const x={id:uid(),name,mode:f.elements.mode.value,subjects:[],chapters:[]};seedSubjects(x);if(x.mode==='all')x.chapters=Object.entries(neetChapterSeed).flatMap(([subject,chapters])=>chapters.map(name=>({id:uid(),name:subject+' · '+name,subject,subtasks:['Reading','PYQ','Revision'].map(t=>({id:uid(),name:t,done:false,history:[]})),manualComplete:false,events:[],seeded:true})));db.syllabi.unshift(x);sid=x.id;save();modal.remove();page='syllabus';render()})}
function syllabusHome(){const x=syllabus();if(!x)return home();const count=syllabusCounts(x),pct=count.total?Math.round(count.done/count.total*100):0;const list=x.mode==='subjects'?subjectsOf(x):[{id:'all',name:'All chapters',icon:'📚',color:'#9b87d5',chapters:x.chapters||[]}];
root.innerHTML=head(x.name,'NEET syllabus · Your progress','<button class="rc-action" data-demo-syllabus>'+(x.demoMode?'Clear demo':'Demo mode')+'</button><button class="rc-action" data-syllabus-edit>•••</button>')+
'<section class="rc-syllabus-hero"><div><small>SYLLABUS COMPLETION</small><strong>'+pct+'%</strong><span>'+count.done+' of '+count.total+' chapters completed</span></div><div class="rc-syllabus-ring" style="--progress:'+pct+'%"><b>'+pct+'%</b></div></section>'+
'<div class="rc-statrow rc-syllabus-stats"><div class="rc-stat"><b>'+count.total+'</b><small>Total chapters</small></div><div class="rc-stat"><b>'+count.done+'</b><small>Completed</small></div><div class="rc-stat"><b>'+count.partial+'</b><small>In progress</small></div></div>'+
'<div class="rc-syllabus-section-head"><div><strong>'+(x.mode==='subjects'?'Your subjects':'Chapter list')+'</strong><small>Tap a card to open its chapters</small></div><button class="rc-primary" data-add-subject>＋ '+(x.mode==='subjects'?'Subject':'Chapter')+'</button></div>'+
(x.mode==='subjects'?'<div class="rc-syllabus-subjects">'+list.map(a=>{const total=(a.chapters||[]).length,done=(a.chapters||[]).filter(chapterDone).length,p=total?Math.round(done/total*100):0;return '<button class="rc-syllabus-subject" data-subject="'+esc(a.id)+'"><span class="rc-syllabus-subject-icon" style="--subject:'+esc(a.color)+'">'+esc(a.icon)+'</span><span class="rc-syllabus-subject-info"><strong>'+esc(a.name)+'</strong><small>'+done+'/'+total+' chapters · '+p+'%</small><i><b style="width:'+p+'%;background:'+esc(a.color)+'"></b></i></span><b class="rc-syllabus-chevron">›</b></button>'}).join('')+'</div>':'<div class="rc-panel rc-syllabus-all-list">'+list[0].chapters.map(c=>'<button class="rc-chapter" data-chapter="'+esc(c.id)+'"><span><strong>'+esc(c.name)+'</strong><small>'+(chapterDone(c)?'Completed':'In progress / Not started')+'</small></span><b>›</b></button>').join('')+'</div>');
root.querySelector('[data-back]').onclick=home;root.querySelector('[data-syllabus-edit]').onclick=()=>editSyllabus(x);root.querySelector('[data-demo-syllabus]').onclick=()=>toggleSyllabusDemo(x);root.querySelector('[data-add-subject]').onclick=()=>x.mode==='subjects'?addSubject(x):addChapter(x,null);root.querySelectorAll('[data-subject]').forEach(b=>b.onclick=()=>{subid=b.dataset.subject;page='syllabusSubject';render()});root.querySelectorAll('[data-chapter]').forEach(b=>b.onclick=()=>{cid=b.dataset.chapter;subid=null;page='syllabusChapter';render()})
}
function syllabusSubject(){const x=syllabus(),a=subject();if(!x||!a)return syllabusHome();const done=(a.chapters||[]).filter(chapterDone).length,total=(a.chapters||[]).length,pct=total?Math.round(done/total*100):0;
root.innerHTML=head(a.name,'NEET chapters · '+done+'/'+total+' complete', '<button class="rc-action" data-sub-edit>•••</button>')+'<section class="rc-syllabus-subject-hero"><div><small>SUBJECT PROGRESS</small><strong>'+pct+'%</strong><span>'+done+' completed · '+(total-done)+' remaining</span></div><div class="rc-progress"><i style="width:'+pct+'%;background:'+esc(a.color)+'"></i></div></section><div class="rc-syllabus-section-head"><div><strong>Chapters</strong><small>Rename, remove or add chapters anytime</small></div><button class="rc-primary" data-add-chapter>＋ Add</button></div>'+
(a.chapters.length?'<div class="rc-syllabus-chapters">'+a.chapters.map((c,i)=>'<button class="rc-syllabus-chapter" data-chapter="'+esc(c.id)+'"><span class="rc-syllabus-chapter-index">'+String(i+1).padStart(2,'0')+'</span><span class="rc-syllabus-chapter-copy"><strong>'+esc(c.name)+'</strong><small>'+(chapterDone(c)?'Completed':(c.subtasks||[]).filter(q=>q.done).length+'/'+(c.subtasks||[]).length+' tasks complete')+'</small></span><span class="rc-syllabus-chapter-status '+(chapterDone(c)?'done':'')+'">'+(chapterDone(c)?'✓':'›')+'</span></button>').join('')+'</div>':'<div class="rc-panel rc-empty">No chapters yet.</div>');
root.querySelector('[data-back]').onclick=()=>{page='syllabus';render()};root.querySelector('[data-add-chapter]').onclick=()=>addChapter(x,a);root.querySelector('[data-sub-edit]').onclick=()=>editSubject(x,a);root.querySelectorAll('[data-chapter]').forEach(b=>b.onclick=()=>{cid=b.dataset.chapter;page='syllabusChapter';render()})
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
root.innerHTML=head(c.name,'Chapter details','<button class="rc-action" data-chapter-edit>•••</button>')+'<section class="rc-syllabus-chapter-hero"><small>CHAPTER PROGRESS</small><strong>'+pct+'%</strong><div class="rc-progress"><i style="width:'+pct+'%"></i></div><span>'+done+' of '+tasks.length+' learning steps completed · '+(complete?'Chapter complete':'In progress')+'</span></section>'+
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
const markParts=q=>Array.isArray(q.subjects)&&q.subjects.length?q.subjects:markSubjects.map(a=>a.id).filter(id=>q.scores?.[id]!==undefined||q.maxima?.[id]!==undefined);
const markTotal=q=>markParts(q).reduce((n,id)=>n+Number(q.scores?.[id]||0),0);
const markMax=q=>markParts(q).reduce((n,id)=>{const a=markSubjects.find(z=>z.id===id);return n+Number(q.maxima?.[id]??a?.max??0)},0);
const markPct=q=>markMax(q)?Math.round(markTotal(q)/markMax(q)*100):0;
const markDate=q=>date(q.date);
let markGraphZoom='normal',markSubjectFilter=['biology','physics','chemistry'];
function toggleMarksDemo(){
if(db.marksTests.some(q=>q.demo)){db.marksTests=db.marksTests.filter(q=>!q.demo);save();page='marksHome';render();return}
const now=new Date();
for(let i=23;i>=0;i--){const d=new Date(now);d.setDate(d.getDate()-i*16);const scores={biology:Math.round(190+Math.random()*165),physics:Math.round(65+Math.random()*105),chemistry:Math.round(70+Math.random()*100)};db.marksTests.push({id:uid(),name:'Demo Test '+String(24-i).padStart(2,'0'),date:d.toISOString().slice(0,10),subjects:['biology','physics','chemistry'],scores,maxima:{biology:360,physics:180,chemistry:180},analysis:'Demo analysis: review mistakes and revise weak chapters.',subjectNotes:{biology:'Demo: revise diagrams and NCERT lines.',physics:'Demo: practise numericals and formula application.',chemistry:'Demo: revise reactions and concepts.'},createdAt:d.toISOString(),demo:true})}
save();page='marksHome';render()
}
function marksHome(){
const tests=[...db.marksTests].sort((a,b)=>(a.date||'').localeCompare(b.date||''));
const scores=tests.map(markTotal),avg=scores.length?Math.round(scores.reduce((a,b)=>a+b,0)/scores.length):'—',best=scores.length?Math.max(...scores):'—';
const hasDemo=db.marksTests.some(q=>q.demo);
root.innerHTML=head('Marks Tracker','NEET score history','<button class="rc-action" data-demo-marks>'+(hasDemo?'Clear demo':'Demo mode')+'</button><button class="rc-primary" data-add-mark>＋ Add test</button>')+
'<div class="rc-statrow rc-mark-statrow"><div class="rc-stat"><b>'+tests.length+'</b><small>Tests</small></div><div class="rc-stat"><b>'+avg+'</b><small>Average / 720</small></div><div class="rc-stat"><b>'+best+'</b><small>Best / 720</small></div></div>'+
'<section class="rc-panel rc-mark-graph-card"><div class="rc-mark-tabs" role="tablist"><button type="button" class="rc-mark-tab is-active" data-mark-tab="total" role="tab" aria-selected="true">Test trend</button><button type="button" class="rc-mark-tab" data-mark-tab="subjects" role="tab" aria-selected="false">Subject-wise</button></div><div class="rc-mark-chart-heading"><div><strong data-chart-title>Test trend</strong><small data-chart-subtitle>Overall marks · Out of 720</small></div><span class="rc-mark-chart-hint">Tap a point for details</span></div><div class="rc-mark-chart-tools" aria-label="Graph zoom"><span>Zoom</span><button type="button" data-zoom="out" aria-label="Zoom out">−</button><output data-zoom-label>100%</output><button type="button" data-zoom="in" aria-label="Zoom in">＋</button><button type="button" data-zoom="reset" aria-label="Reset zoom">Reset</button></div><div class="rc-mark-chart-layout"><div class="rc-mark-yaxis">'+marksYAxis('total')+'</div><div class="rc-mark-chart-scroll"><div class="rc-mark-chart-wrap">'+marksChart(tests,'total',markGraphZoom,markSubjectFilter)+'</div></div></div><div class="rc-mark-subject-filter" hidden>'+markSubjects.map(a=>'<label><input type="checkbox" data-sub-filter="'+a.id+'" checked><i class="rc-mark-dot '+a.id+'"></i>'+a.name+'</label>').join('')+'</div></section>'+
'<div class="rc-section rc-mark-history-heading"><strong>Test history</strong><button class="rc-action" data-add-mark>＋ Add test</button></div>'+
(tests.length?'<div class="rc-panel rc-mark-history">'+[...tests].reverse().map(q=>'<button class="rc-mark-row" data-mark="'+esc(q.id)+'"><span class="rc-mark-row-main"><strong>'+esc(q.name)+'</strong><small>'+markDate(q)+(q.demo?' · Demo':'')+' · '+(markParts(q).length===1?markSubjects.find(a=>a.id===markParts(q)[0])?.name+' only':'Full test')+'</small></span><span class="rc-mark-score"><b>'+markTotal(q)+'</b><small>/ '+markMax(q)+'</small></span><span>›</span></button>').join('')+'</div>':'<div class="rc-panel rc-empty"><strong>No tests added yet</strong><p>Add your first test to start tracking scores and subject-wise progress.</p></div>');
root.querySelector('[data-back]').onclick=home;
root.querySelector('[data-demo-marks]').onclick=toggleMarksDemo;
root.querySelectorAll('[data-add-mark]').forEach(b=>b.onclick=()=>editMarkTest());
root.querySelectorAll('[data-mark]').forEach(b=>b.onclick=()=>{markId=b.dataset.mark;page='marksTest';render()});
let mode='total';
function draw(){
const wrap=root.querySelector('.rc-mark-chart-wrap'),axis=root.querySelector('.rc-mark-yaxis'),filters=root.querySelector('.rc-mark-subject-filter');
if(!wrap||!axis||!filters)return;
wrap.innerHTML=marksChart(tests,mode,markGraphZoom,markSubjectFilter);
axis.innerHTML=marksYAxis(mode,markSubjectFilter);
filters.hidden=mode!=='subjects';
const label=root.querySelector('[data-zoom-label]');if(label)label.textContent=markGraphZoom==='out'?'70%':markGraphZoom==='in'?'130%':'100%';
}
root.querySelectorAll('[data-mark-tab]').forEach(tab=>tab.addEventListener('click',()=>{
mode=tab.dataset.markTab;
root.querySelectorAll('[data-mark-tab]').forEach(t=>{const active=t===tab;t.classList.toggle('is-active',active);t.setAttribute('aria-selected',String(active))});
root.querySelector('[data-chart-title]').textContent=mode==='total'?'Test trend':'Subject-wise performance';
root.querySelector('[data-chart-subtitle]').textContent=mode==='total'?'Overall marks · Out of 720':'Subject marks · Select subjects to compare';
draw();
}));
root.querySelectorAll('[data-zoom]').forEach(btn=>btn.addEventListener('click',()=>{
if(btn.dataset.zoom==='reset')markGraphZoom='normal';
else if(btn.dataset.zoom==='in')markGraphZoom='in';
else markGraphZoom='out';
draw();
}));
root.querySelectorAll('[data-sub-filter]').forEach(c=>c.addEventListener('change',()=>{
const next=Array.from(root.querySelectorAll('[data-sub-filter]:checked')).map(x=>x.dataset.subFilter);
if(!next.length){c.checked=true;return}
markSubjectFilter=next;draw();
}));
const chart=root.querySelector('.rc-mark-chart-wrap');
chart.addEventListener('click',e=>{
const point=e.target.closest('[data-chart-point]');if(!point)return;
const q=tests[Number(point.dataset.chartPoint)];if(!q)return;
chart.querySelector('.rc-mark-point-popover')?.remove();
const br=chart.getBoundingClientRect(),pr=point.getBoundingClientRect(),left=Math.max(6,Math.min(chart.clientWidth-218,pr.left+pr.width/2-br.left-109)),top=Math.max(4,pr.top-br.top-132);
const pop=document.createElement('div');pop.className='rc-mark-point-popover';pop.style.left=left+'px';pop.style.top=top+'px';
pop.innerHTML='<div class="rc-mark-popover-top"><strong>'+esc(q.name)+'</strong><button type="button" data-close>×</button></div><b class="rc-mark-popover-total">'+markTotal(q)+' <small>/ '+markMax(q)+'</small></b><small class="rc-mark-popover-date">'+esc(markDate(q))+' · '+markPct(q)+'%</small><div class="rc-mark-popover-subjects">'+markParts(q).map(id=>{const a=markSubjects.find(z=>z.id===id);return '<span><i class="rc-mark-dot '+id+'"></i>'+a.name+' <b>'+Number(q.scores?.[id]||0)+'/'+Number(q.maxima?.[id]??a.max)+'</b></span>'}).join('')+'</div><button type="button" class="rc-mark-popover-open" data-open>View test details →</button>';
chart.append(pop);pop.querySelector('[data-close]').onclick=()=>pop.remove();pop.querySelector('[data-open]').onclick=()=>{markId=q.id;page='marksTest';render()};
});
draw();
}
function marksYValue(v,mode,maxScale=360){if(mode==='total')return v<=200?222-(Math.max(0,v)/200)*54:166-((Math.min(700,v)-200)/500)*126-(Math.max(0,Math.min(20,v-700))/20)*20;return 222-(Math.max(0,Math.min(maxScale,v))/maxScale)*204}
function marksYAxis(mode,filter=markSubjectFilter){const selected=markSubjects.filter(a=>filter.includes(a.id)),maxScale=selected.length===1?selected[0].max:360,ticks=mode==='total'?[0,50,100,150,200,250,300,350,400,450,500,550,600,650,700,720]:Array.from(new Set([0,50,100,150,200,250,300,350,maxScale])).filter(v=>v<=maxScale).sort((x,y)=>x-y);return '<div class="rc-mark-yaxis-inner">'+ticks.map(v=>'<span style="top:'+marksYValue(v,mode,maxScale)+'px">'+v+'</span>').join('')+(mode==='total'?'<i class="rc-mark-axis-break-fixed"></i>':'')+'</div>'}
function marksChart(tests,mode,zoom='normal',filter=markSubjectFilter){
if(!tests.length)return '<div class="rc-chart-empty">Add tests to see your progress graph.</div>';
const subjects=mode==='subjects',step=zoom==='out'?34:zoom==='in'?76:54,W=Math.max(300,tests.length*step+28),H=260,left=8,right=14,top=18,bottom=222,plotW=W-left-right;
const xAt=i=>left+(tests.length>1?i*plotW/(tests.length-1):plotW/2);
const yTotal=v=>marksYValue(v,'total');
const selected=markSubjects.filter(a=>filter.includes(a.id)),maxScale=selected.length===1?selected[0].max:360;
const ySubject=v=>marksYValue(v,'subjects',maxScale);
const yAt=v=>subjects?ySubject(v):yTotal(v);
const lineFor=id=>{const vals=tests.map(q=>Number(q.scores?.[id]||0)),pts=vals.map((v,i)=>({x:xAt(i),y:yAt(v)}));if(!pts.length)return '';const path=pts.map((p,i)=>(i?'L':'M')+p.x+' '+p.y).join(' '),area=path+' L'+pts[pts.length-1].x+' '+bottom+' L'+pts[0].x+' '+bottom+' Z';return '<path class="rc-mark-area '+id+'" d="'+area+'"/><path class="rc-mark-line '+id+'" d="'+path+'"/>'+pts.map((p,i)=>'<circle class="rc-mark-point '+id+'" data-chart-point="'+i+'" tabindex="0" role="button" aria-label="'+esc(tests[i].name)+', '+vals[i]+' marks" cx="'+p.x+'" cy="'+p.y+'" r="5.5"/>').join('')};
const series=subjects?selected.map(a=>lineFor(a.id)).join(''):lineFor('total');
const xLabels=tests.map((q,i)=>'<text class="rc-mark-x-label" x="'+xAt(i)+'" y="248" text-anchor="middle">'+(i+1)+'</text>').join('');
const gridTicks=subjects?Array.from(new Set([0,50,100,150,200,250,300,350,maxScale])).filter(v=>v<=maxScale):[0,50,100,150,200,250,300,350,400,450,500,550,600,650,700,720];const grid=gridTicks.map(v=>'<line class="rc-mark-gridline" x1="0" y1="'+yAt(v)+'" x2="'+W+'" y2="'+yAt(v)+'"/>').join('');
return '<svg class="rc-chart rc-mark-chart" style="width:'+W+'px;max-width:none" viewBox="0 0 '+W+' '+H+'" role="img" aria-label="'+(subjects?'Subject marks trend':'Overall marks trend')+'">'+grid+series+xLabels+'</svg><div class="rc-mark-legend">'+(subjects?selected: [{id:'total',name:'Total marks'}]).map(a=>'<span><i class="rc-mark-dot '+a.id+'"></i>'+a.name+'</span>').join('')+'</div>';
}
function editMarkTest(q){
const chosen=markParts(q||{});
const body='<form class="rc-form"><label>Test name<input name="name" required placeholder="e.g. Biology Unit Test" value="'+esc(q?.name||'')+'"></label><label>Date<input name="date" type="date" value="'+esc(q?.date||new Date().toISOString().slice(0,10))+'"></label><label class="rc-mark-mode-label">Test type<select name="scope"><option value="all" '+(chosen.length===3?'selected':'')+'>Full test · All subjects</option><option value="single" '+(chosen.length===1?'selected':'')+'>Subject-only test</option><option value="custom" '+(chosen.length===2?'selected':'')+'>Selected subjects</option></select></label><div class="rc-mark-subject-choices">'+markSubjects.map(a=>'<label><input type="checkbox" name="part_'+a.id+'" value="'+a.id+'" '+(chosen.includes(a.id)?'checked':'')+'>'+a.name+'</label>').join('')+'</div><div class="rc-mark-score-fields">'+markSubjects.map(a=>'<div class="rc-mark-input-grid" data-score-row="'+a.id+'"><label>'+a.name+' score<input name="score_'+a.id+'" type="number" min="0" step="1" value="'+esc(q?.scores?.[a.id]??'')+'" placeholder="0"></label><label>Out of<input name="max_'+a.id+'" type="number" min="1" step="1" value="'+esc(q?.maxima?.[a.id]??a.max)+'"></label></div>').join('')+'</div><label>Overall analysis<textarea name="analysis" placeholder="What went well? What should you improve?">'+esc(q?.analysis||'')+'</textarea></label></form>';
sheet(q?'Edit test':'Add test',body,m=>{
const f=m.querySelector('form'),name=f.elements.name.value.trim(),ids=Array.from(m.querySelectorAll('.rc-mark-subject-choices input:checked')).map(c=>c.value);if(!name||!ids.length){alert('Select at least one subject.');return}
const scores={},maxima={};let valid=true;
ids.forEach(id=>{const sc=f.elements['score_'+id].value,ma=f.elements['max_'+id].value;scores[id]=sc===''?0:Number(sc);maxima[id]=Number(ma);if(!Number.isFinite(scores[id])||!Number.isFinite(maxima[id])||maxima[id]<=0||scores[id]<0||scores[id]>maxima[id])valid=false});
if(!valid){alert('Enter valid scores. Each score must be between 0 and its maximum marks.');return}
const data={name,date:f.elements.date.value,subjects:ids,scores,maxima,analysis:f.elements.analysis.value,subjectNotes:q?.subjectNotes||{}};
if(q)Object.assign(q,data);else db.marksTests.unshift({id:uid(),...data,createdAt:new Date().toISOString()});save();modal.remove();if(q){markId=q.id;page='marksTest'}else page='marksHome';render()
});
const form=modal.querySelector('form'),scope=form.elements.scope,choices=modal.querySelector('.rc-mark-subject-choices');
function update(){const checks=Array.from(choices.querySelectorAll('input'));if(scope.value==='all')checks.forEach(c=>c.checked=true);else if(scope.value==='single'){const first=checks.find(c=>c.checked)||checks[0];checks.forEach(c=>c.checked=c===first)}checks.forEach(c=>{const row=form.querySelector('[data-score-row="'+c.value+'"]');row.hidden=!c.checked})}
scope.onchange=update;choices.querySelectorAll('input').forEach(c=>c.onchange=()=>{if(scope.value==='single'&&c.checked)choices.querySelectorAll('input').forEach(z=>{if(z!==c)z.checked=false});if(!Array.from(choices.querySelectorAll('input:checked')).length)c.checked=true;update()});update()
}
function marksTest(){
const q=db.marksTests.find(x=>x.id===markId);if(!q){page='marksHome';return render()}
const total=markTotal(q),max=markMax(q);
root.innerHTML=head(q.name,markDate(q),'<button class="rc-action" data-edit-mark>Edit</button>')+
'<div class="rc-mark-total"><strong>'+total+' <small>/ '+max+'</small></strong><span>'+markPct(q)+'% overall</span></div>'+
'<div class="rc-panel"><strong>Subject-wise performance</strong>'+markParts(q).map(id=>{const a=markSubjects.find(z=>z.id===id),sc=Number(q.scores?.[a.id]||0),ma=Number(q.maxima?.[a.id]??a.max),pct=ma?Math.round(sc/ma*100):0;return '<div class="rc-mark-subject"><div><strong>'+a.name+'</strong><b>'+sc+' / '+ma+'</b></div><div class="rc-progress"><i style="width:'+pct+'%"></i></div><button class="rc-mark-note" data-note="'+a.id+'">'+(q.subjectNotes?.[a.id]?'View / edit analysis':'＋ Add analysis note')+'</button></div>'}).join('')+'</div>'+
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