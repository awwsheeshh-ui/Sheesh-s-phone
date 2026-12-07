/* Rumi's Home — identity, personality and wardrobe UI. */
(() => {
  'use strict';
  const root=document.getElementById('rumiHomeView');
  if(!root||window.RumiHome)return;
  const tgUserId=Number(window.Telegram?.WebApp?.initDataUnsafe?.user?.id)||0;
  const ACCOUNT_ID=tgUserId>0?String(tgUserId):'guest';
  const KEY=(tgUserId>0?'shytphone:user:'+tgUserId+':':'shytphone:guest:')+'shytphone-rumi-home-profile-v1';
  const traits=[
    ['playful','🎈','Playful','Teasing, silly and full of energy.'],
    ['sweet','💗','Sweet','Gentle, affectionate and caring.'],
    ['chaotic','🌀','Chaotic','Unpredictable little troublemaker.'],
    ['sassy','😼','Sassy','Witty, cheeky and sarcastic.'],
    ['shy','🌸','Shy','Bashful, soft-spoken and adorable.'],
    ['sleepy','🌙','Sleepy','Relaxed, lazy and nap-loving.'],
    ['curious','🔎','Curious','Observant and endlessly inquisitive.'],
    ['dramatic','🎭','Dramatic','Theatrical reactions and big feelings.']
  ];
  const categories=[
    {id:'headwear',label:'Hats',items:[['beanie','Beanie','🧢'],['cap','Cap','🧢'],['bucket','Bucket hat','👒']]},
    {id:'glasses',label:'Glasses',items:[['round','Round','👓'],['square','Square','🕶️'],['shades','Sunglasses','😎']]},
    {id:'neck',label:'Neck',items:[['scarf','Scarf','🧣'],['bow','Bow','🎀'],['bandana','Bandana','🔻']]},
    {id:'outfit',label:'Outfits',items:[['hoodie','Hoodie','🧥'],['sweater','Sweater','🧶'],['dress','Dress','👗'],['pajamas','Pajamas','🌙']]},
    {id:'headphones',label:'Audio',items:[['headphones','Headphones','🎧'],['gaming','Gaming set','🎮']]},
    {id:'hairpin',label:'Hairpins',items:[['clip','Hair clip','📎'],['ribbon','Ribbon','🎀'],['star','Star pin','⭐']]}
  ];
  const defaults=()=>({version:1,rumiName:'Rumi',userName:'',useUserName:true,personalities:['playful','sweet'],intensity:3,wardrobe:{},outfits:[]});
  function normalizeWardrobe(value){const source=value&&typeof value==='object'?value:{};const clean={...source};categories.forEach(c=>{const chosen=source[c.id];clean[c.id]=c.items.some(item=>item[0]===chosen)?chosen:undefined;if(clean[c.id]===undefined)delete clean[c.id]});return clean}
  function normalizeProfile(value){const source=value&&typeof value==='object'?value:{};const base={...defaults(),...source};base.rumiName=String(base.rumiName||'Rumi').trim().slice(0,24)||'Rumi';base.userName=String(base.userName||'').trim().slice(0,32);base.useUserName=base.useUserName!==false;base.personalities=Array.isArray(base.personalities)?[...new Set(base.personalities.filter(id=>traits.some(t=>t[0]===id)))]:['playful','sweet'];base.intensity=Math.max(1,Math.min(5,Number(base.intensity)||3));base.wardrobe=normalizeWardrobe(base.wardrobe);base.outfits=Array.isArray(base.outfits)?base.outfits.filter(o=>o&&typeof o==='object'&&typeof o.name==='string'&&o.wardrobe&&typeof o.wardrobe==='object').slice(0,20).map(o=>({...o,name:o.name.slice(0,32),wardrobe:normalizeWardrobe(o.wardrobe)})):[];return base}
  let profile=load(),activeCategory='headwear';
  function load(){try{return normalizeProfile(JSON.parse(localStorage.getItem(KEY)||'null')||defaults())}catch(_){return defaults()}}
  const $=s=>root.querySelector(s);
  const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function save(){profile=normalizeProfile(profile);try{localStorage.setItem(KEY,JSON.stringify(profile))}catch(_){};window.SheeshPlatform?.rumiOverlay?.saveHomeProfile?.(profile,ACCOUNT_ID).catch(()=>{});applyToCompanion();renderHome();renderTraits();renderWardrobe();renderOutfits()}
  function saveBrowserProfile(value){try{localStorage.setItem(KEY,JSON.stringify(value))}catch(_){}}
  async function reconcileStartup(){
    const native=window.SheeshPlatform?.rumiOverlay;
    if(!native||typeof native.getHomeProfile!=='function')return 'plugin-missing';
    let result;
    try{result=await native.getHomeProfile(ACCOUNT_ID)}catch(_){return 'native-read-failed'}
    if(!result||typeof result!=='object'||Array.isArray(result))return 'native-read-invalid';
    const status=typeof result.status==='string'?result.status:null;
    const nativeProfile=status?result.profile:result;
    const empty=status==='empty'||(!status&&Object.keys(result).length===0);
    if(empty){
      try{const saved=await native.saveHomeProfile?.(profile,ACCOUNT_ID);return saved?.ok===false?'native-write-failed':'browser-seeded'}catch(_){return 'native-write-failed'}
    }
    if(status==='owned'||(!status&&nativeProfile?.ownerAccountId===ACCOUNT_ID)){
      if(!nativeProfile||typeof nativeProfile!=='object'||Array.isArray(nativeProfile)||nativeProfile.ownerAccountId!==ACCOUNT_ID)return 'native-profile-invalid';
      profile=normalizeProfile(nativeProfile);
      saveBrowserProfile(profile);
      applyToCompanion();
      return 'native-restored';
    }
    // Mismatched, unbound legacy, or malformed native state is intentionally not
    // copied into this account and is never overwritten by local defaults at startup.
    return status||'native-profile-unbound';
  }
  function selectedNames(){return traits.filter(t=>profile.personalities.includes(t[0])).map(t=>t[2])}
  function renderHome(){
    const name=profile.rumiName||'Rumi',user=profile.userName.trim();
    $('#rhHeroName').textContent=name;
    $('#rhHeroPersonality').textContent=selectedNames().slice(0,3).join(' · ')||'Finding her vibe';
    $('#rhGreeting').textContent='Hewwooo'+(user&&profile.useUserName?', '+user:'')+'! 💗';
    $('#rhSubGreeting').textContent='Welcome to '+name+"'s little corner.";
    $('#rhRandomNote').textContent=([
      'I made this little place ours. Don’t mess it up. (You can add fairy lights.)',
      'I have a very important question. Can I have snacks?',
      'You came to visit me! I was definitely not napping.',
      'I picked an outfit. Actually… you should pick one.',
      'This is our tiny corner of the universe. I like it here.'
    ])[Math.floor(Math.random()*5)];
  }
  function accessorySvg(){
    const w=profile.wardrobe||{};let out='';
    if(w.outfit==='hoodie')out+='<path d="M58 116Q100 99 142 116L160 168Q100 185 40 168Z" fill="#b9a4e8" stroke="#6b463f" stroke-width="3"/><path d="M81 121Q100 145 119 121M100 137v25" fill="none" stroke="#6b463f" stroke-width="2.5"/>';
    if(w.outfit==='sweater')out+='<path d="M49 118Q100 102 151 118L158 166Q100 180 42 166Z" fill="#e9a7bd" stroke="#6b463f" stroke-width="3"/><path d="M51 137h98M51 145h98" stroke="#fff2f3" stroke-width="3" opacity=".8"/>';
    if(w.outfit==='dress')out+='<path d="M77 113Q100 123 123 113L151 169Q100 187 49 169Z" fill="#f4b7c9" stroke="#6b463f" stroke-width="3"/><path d="M85 121l15 10 15-10" fill="none" stroke="#fff" stroke-width="3"/>';
    if(w.outfit==='pajamas')out+='<path d="M55 117Q100 104 145 117L155 168Q100 182 45 168Z" fill="#a9c8e9" stroke="#6b463f" stroke-width="3"/><g fill="#fff"><circle cx="76" cy="143" r="3"/><circle cx="100" cy="151" r="3"/><circle cx="124" cy="140" r="3"/></g>';
    if(w.headwear==='beanie')out+='<path d="M43 70Q48 24 100 23Q152 24 157 70Q100 59 43 70Z" fill="#e99ab5" stroke="#6b463f" stroke-width="3"/><path d="M45 66Q100 57 155 66L153 78Q100 69 47 78Z" fill="#f8c7d8" stroke="#6b463f" stroke-width="2"/><circle cx="100" cy="23" r="7" fill="#fff0f5" stroke="#6b463f" stroke-width="2"/>';
    if(w.headwear==='cap')out+='<path d="M48 67Q56 30 101 31Q139 31 151 65L112 68Q77 58 48 67Z" fill="#8fb9dc" stroke="#6b463f" stroke-width="3"/><path d="M105 62Q146 59 165 73Q139 83 107 72Z" fill="#6f9fc7" stroke="#6b463f" stroke-width="2"/>';
    if(w.headwear==='bucket')out+='<path d="M48 65Q52 29 100 29Q148 29 152 65L166 76Q100 91 34 76Z" fill="#e8c6a4" stroke="#6b463f" stroke-width="3"/><path d="M53 61h94" stroke="#fff1d9" stroke-width="5"/>';
    if(w.glasses==='round')out+='<g fill="none" stroke="#6b463f" stroke-width="4"><circle cx="73" cy="111" r="13"/><circle cx="127" cy="111" r="13"/><path d="M86 109q14-8 28 0"/></g>';
    if(w.glasses==='square')out+='<g fill="none" stroke="#6b463f" stroke-width="4"><rect x="57" y="98" width="32" height="25" rx="5"/><rect x="111" y="98" width="32" height="25" rx="5"/><path d="M89 108h22"/></g>';
    if(w.glasses==='shades')out+='<g fill="#473d55" stroke="#6b463f" stroke-width="3"><rect x="56" y="100" width="34" height="22" rx="8"/><rect x="110" y="100" width="34" height="22" rx="8"/><path d="M90 108h20"/></g>';
    if(w.neck==='scarf')out+='<path d="M67 145Q100 158 133 145L129 158Q100 170 71 158Z" fill="#e78da9" stroke="#6b463f" stroke-width="2.5"/><path d="M120 155l12 24-14-4-6-17Z" fill="#e78da9" stroke="#6b463f" stroke-width="2"/>';
    if(w.neck==='bow')out+='<g stroke="#6b463f" stroke-width="2"><path d="M96 145Q75 126 67 144Q72 160 98 151Z" fill="#f08eae"/><path d="M104 145Q125 126 133 144Q128 160 102 151Z" fill="#f08eae"/><circle cx="100" cy="148" r="6" fill="#f6bfd1"/></g>';
    if(w.neck==='bandana')out+='<path d="M70 143Q100 156 130 143L100 178Z" fill="#9fc7df" stroke="#6b463f" stroke-width="2.5"/>';
    if(w.headphones==='headphones'||w.headphones==='gaming')out+='<path d="M43 102V83Q43 42 100 42Q157 42 157 83V102" fill="none" stroke="'+(w.headphones==='gaming'?'#8e7ad0':'#6b463f')+'" stroke-width="9" stroke-linecap="round"/><rect x="34" y="91" width="18" height="35" rx="8" fill="#d5b9ed" stroke="#6b463f" stroke-width="2"/><rect x="148" y="91" width="18" height="35" rx="8" fill="#d5b9ed" stroke="#6b463f" stroke-width="2"/>';
    if(w.hairpin==='clip')out+='<g stroke="#6b463f" stroke-width="2"><path d="M130 65l18 8M128 72l18 8" stroke="#e98eaa" stroke-width="5" stroke-linecap="round"/></g>';
    if(w.hairpin==='ribbon')out+='<path d="M133 64Q119 48 115 62Q117 74 135 69Q151 51 153 65Q150 78 135 70Z" fill="#e98eaa" stroke="#6b463f" stroke-width="2"/>';
    if(w.hairpin==='star')out+='<path d="M137 55l5 10 11 2-8 7 2 11-10-5-10 5 2-11-8-7 11-2Z" fill="#ffe08a" stroke="#6b463f" stroke-width="2"/>';
    return out;
  }
  function renderCharacter(el){
    if(!el)return;
    const art=window.ShytCompanionArt?.svg?.()||'<div class="rh-fallback">♡</div>';
    el.innerHTML=art;
    const layer=document.createElementNS('http://www.w3.org/2000/svg','svg');
    layer.setAttribute('viewBox','0 0 200 200');layer.setAttribute('class','rh-accessory-layer');layer.setAttribute('aria-hidden','true');
    layer.innerHTML=accessorySvg();el.appendChild(layer);
  }
  function renderTraits(){
    const grid=$('#rhTraitGrid');if(!grid)return;
    grid.innerHTML=traits.map(t=>'<button type="button" class="rh-trait '+(profile.personalities.includes(t[0])?'is-selected':'')+'" data-trait="'+t[0]+'" aria-pressed="'+profile.personalities.includes(t[0])+'"><span>'+t[1]+'</span><span><b>'+t[2]+'</b><small>'+t[3]+'</small></span></button>').join('');
    grid.querySelectorAll('[data-trait]').forEach(btn=>btn.onclick=()=>{const id=btn.dataset.trait;profile.personalities=profile.personalities.includes(id)?profile.personalities.filter(x=>x!==id):[...profile.personalities,id];renderTraits()});
    $('#rhRumiName').value=profile.rumiName;$('#rhUserName').value=profile.userName;$('#rhUseUserName').checked=profile.useUserName;
    $('#rhPersonalityIntensity').value=String(profile.intensity);$('#rhIntensityValue').textContent=['','Gentle','Soft','Balanced','Expressive','Full chaos'][profile.intensity]||'Balanced';
  }
  function renderWardrobe(){
    renderCharacter($('#rhWardrobeCharacter'));
    const cat=$('#rhWardrobeCategories'),items=$('#rhWardrobeItems');if(!cat||!items)return;
    cat.innerHTML=categories.map(c=>'<button type="button" data-category="'+c.id+'" class="'+(activeCategory===c.id?'is-active':'')+'">'+c.label+'</button>').join('');
    cat.querySelectorAll('[data-category]').forEach(b=>b.onclick=()=>{activeCategory=b.dataset.category;renderWardrobe()});
    const current=categories.find(c=>c.id===activeCategory);
    items.innerHTML='<button type="button" class="rh-item '+(!profile.wardrobe[activeCategory]?'is-selected':'')+'" data-item=""><span>✕</span><b>None</b></button>'+current.items.map(it=>'<button type="button" class="rh-item '+(profile.wardrobe[activeCategory]===it[0]?'is-selected':'')+'" data-item="'+it[0]+'"><span>'+it[2]+'</span><b>'+it[1]+'</b></button>').join('');
    items.querySelectorAll('[data-item]').forEach(b=>b.onclick=()=>{if(b.dataset.item)profile.wardrobe[activeCategory]=b.dataset.item;else delete profile.wardrobe[activeCategory];save()});
    const count=Object.keys(profile.wardrobe).length;$('#rhWardrobeLookName').textContent=count?count+' item'+(count===1?'':'s')+' selected':'Everyday Rumi';
    renderCharacter($('#rhHomeCharacter'));
    window.ShytphoneCompanion?.setWardrobeOverlay?.('<svg viewBox="0 0 200 200" class="sc-wardrobe-overlay" aria-hidden="true">'+accessorySvg()+'</svg>');
  }
  function renderOutfits(){
    const el=$('#rhSavedOutfits');if(!el)return;
    if(!profile.outfits.length){el.innerHTML='<p class="rh-muted">No saved outfits yet.</p>';return}
    el.innerHTML=profile.outfits.map((o,i)=>'<div class="rh-saved-row"><strong>'+safe(o.name)+'</strong><button type="button" data-wear="'+i+'">Wear</button><button type="button" data-delete="'+i+'" aria-label="Delete outfit">×</button></div>').join('');
    el.querySelectorAll('[data-wear]').forEach(b=>b.onclick=()=>{profile.wardrobe={...profile.outfits[Number(b.dataset.wear)].wardrobe};save()});
    el.querySelectorAll('[data-delete]').forEach(b=>b.onclick=()=>{profile.outfits.splice(Number(b.dataset.delete),1);save()});
  }
  function applyToCompanion(){
    window.ShytphoneCompanion?.configureProfile?.({rumiName:profile.rumiName,userName:profile.userName,useUserName:profile.useUserName,personalities:profile.personalities,intensity:profile.intensity});
    window.ShytphoneCompanion?.setWardrobeOverlay?.('<svg viewBox="0 0 200 200" class="sc-wardrobe-overlay" aria-hidden="true">'+accessorySvg()+'</svg>');
  }
  function renderAll(){renderHome();renderTraits();renderWardrobe();renderOutfits();applyToCompanion()}
  root.querySelectorAll('[data-rh-tab]').forEach(btn=>btn.addEventListener('click',()=>showTab(btn.dataset.rhTab)));
  function showTab(name){root.querySelectorAll('[data-rh-panel]').forEach(p=>p.classList.toggle('hidden',p.dataset.rhPanel!==name));root.querySelectorAll('.rh-tab').forEach(t=>t.classList.toggle('is-active',t.dataset.rhTab===name));if(name==='companion')window.dispatchEvent(new Event('rumi-home:settings-open'))}
  $('#rhSavePersonality').onclick=()=>{profile.rumiName=$('#rhRumiName').value.trim()||'Rumi';profile.userName=$('#rhUserName').value.trim();profile.useUserName=$('#rhUseUserName').checked;profile.intensity=Number($('#rhPersonalityIntensity').value)||3;save();$('#rhPersonalityFeedback').textContent='Saved! I’ll remember that. ♡'};
  $('#rhPersonalityIntensity').oninput=e=>$('#rhIntensityValue').textContent=['','Gentle','Soft','Balanced','Expressive','Full chaos'][Number(e.target.value)]||'Balanced';
  $('#rhClearWardrobe').onclick=()=>{profile.wardrobe={};save()};
  $('#rhRandomOutfit').onclick=()=>{profile.wardrobe={};categories.forEach(c=>{if(Math.random()>.35)profile.wardrobe[c.id]=c.items[Math.floor(Math.random()*c.items.length)][0]});save()};
  $('#rhSaveOutfit').onclick=()=>{const name=prompt('Name this outfit','My favourite look');if(!name?.trim())return;profile.outfits.unshift({name:name.trim().slice(0,32),wardrobe:{...profile.wardrobe}});profile.outfits=profile.outfits.slice(0,20);save()};
  root.querySelectorAll('[data-rh-action]').forEach(btn=>btn.addEventListener('click',async()=>{
    const action=btn.dataset.rhAction;
    try{await window.Capacitor?.Plugins?.RumiOverlay?.performAction?.({action})}catch(_){}
    btn.classList.add('is-pressed');setTimeout(()=>btn.classList.remove('is-pressed'),220);
  }));
  $('#rhHomeCharacter')?.addEventListener('click',async()=>{
    try{await window.Capacitor?.Plugins?.RumiOverlay?.performAction?.({action:'pet'})}catch(_){}
  });

  let startupPromise;
  async function open(){try{await startupPromise}catch(_){}renderAll();showTab('home')}
  window.RumiHome={open,showTab,getProfile:()=>JSON.parse(JSON.stringify(profile)),save,ready:()=>startupPromise};
  applyToCompanion();
  startupPromise=reconcileStartup();
})();
