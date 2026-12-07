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
  }
  function accessorySvg(){return window.RumiWardrobeArt?.svg?.(profile.wardrobe)||'';}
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

  /* ------------------------------------------------------------------ pages */
  // Rumi's Home is four genuinely separate pages. Every panel is shown or
  // removed through BOTH the class and the `hidden` attribute so a page can
  // never stay stacked under another one (the old switcher only toggled a
  // class that no stylesheet defined, so nothing visibly changed).
  const PAGES=['home','personality','wardrobe','companion'];
  let activePage='home';
  let requestedPage=null;
  function showTab(name){
    const page=PAGES.includes(name)?name:'home';
    activePage=page;
    root.querySelectorAll('[data-rh-panel]').forEach(p=>{
      const on=p.dataset.rhPanel===page;
      p.classList.toggle('hidden',!on);
      p.hidden=!on;
      p.setAttribute('aria-hidden',String(!on));
    });
    root.querySelectorAll('.rh-tab').forEach(t=>{
      const on=t.dataset.rhTab===page;
      t.classList.toggle('is-active',on);
      t.setAttribute('aria-selected',String(on));
      t.tabIndex=on?0:-1;
    });
    if(page==='companion')window.dispatchEvent(new Event('rumi-home:settings-open'));
    return page;
  }
  root.querySelectorAll('[data-rh-tab]').forEach(btn=>btn.addEventListener('click',()=>showTab(btn.dataset.rhTab)));

  /* ----------------------------------------------------- add to home screen */
  const shortcutBtn=$('#rhAddShortcut'),shortcutFeedback=$('#rhShortcutFeedback');
  async function refreshShortcutSupport(){
    const api=window.SheeshPlatform?.rumiOverlay;
    if(!api?.getShortcutSupport){if(shortcutBtn)shortcutBtn.hidden=true;return}
    try{const res=await api.getShortcutSupport();if(shortcutBtn)shortcutBtn.hidden=res?.supported===false}catch(_){}
  }
  shortcutBtn?.addEventListener('click',async()=>{
    const api=window.SheeshPlatform?.rumiOverlay;
    const say=msg=>{if(shortcutFeedback)shortcutFeedback.textContent=msg};
    if(!api?.createHomeShortcut){say('Home-screen shortcuts are available in the Android app.');return}
    shortcutBtn.disabled=true;
    try{
      // Pins the page that is open right now. The shortcut only launches the
      // app with a route extra: it never starts a second floating companion.
      const res=await api.createHomeShortcut(activePage);
      say(res?.ok?'Shortcut requested — confirm it in your launcher. ✓':res?.supported===false?'This launcher does not support pinned shortcuts.':'Could not add the shortcut right now.');
    }catch(_){say('Could not add the shortcut right now.')}
    shortcutBtn.disabled=false;
  });
  function handleShortcutOpen(event){
    const page=event?.detail?.page||window.__pendingRumiHomePage||'home';
    delete window.__pendingRumiHomePage;
    // Remember the requested page first: openApp() calls RumiHome.open()
    // without arguments, and that call must land on the shortcut's page.
    requestedPage=PAGES.includes(page)?page:'home';
    if(window.ShytphoneOpenApp)window.ShytphoneOpenApp('rumiHome');
    else open(requestedPage);
  }
  window.addEventListener('rumi:open-home',handleShortcutOpen);
  $('#rhSavePersonality').onclick=()=>{profile.rumiName=$('#rhRumiName').value.trim()||'Rumi';profile.userName=$('#rhUserName').value.trim();profile.useUserName=$('#rhUseUserName').checked;profile.intensity=Number($('#rhPersonalityIntensity').value)||3;save();$('#rhPersonalityFeedback').textContent='Saved! I’ll remember that. ♡'};
  $('#rhPersonalityIntensity').oninput=e=>$('#rhIntensityValue').textContent=['','Gentle','Soft','Balanced','Expressive','Full chaos'][Number(e.target.value)]||'Balanced';
  $('#rhClearWardrobe').onclick=()=>{profile.wardrobe={};save()};
  $('#rhRandomOutfit').onclick=()=>{profile.wardrobe={};categories.forEach(c=>{if(Math.random()>.35)profile.wardrobe[c.id]=c.items[Math.floor(Math.random()*c.items.length)][0]});save()};
  $('#rhSaveOutfit').onclick=()=>{const name=prompt('Name this outfit','My favourite look');if(!name?.trim())return;profile.outfits.unshift({name:name.trim().slice(0,32),wardrobe:{...profile.wardrobe}});profile.outfits=profile.outfits.slice(0,20);save()};
  root.querySelectorAll('[data-rh-action]').forEach(btn=>btn.addEventListener('click',async()=>{
    const action=btn.dataset.rhAction;
    try{await window.SheeshPlatform?.rumiOverlay?.performAction?.(action)}catch(_){}
    btn.classList.add('is-pressed');setTimeout(()=>btn.classList.remove('is-pressed'),220);
  }));
  $('#rhHomeCharacter')?.addEventListener('click',async()=>{
    try{await window.SheeshPlatform?.rumiOverlay?.performAction?.('pet')}catch(_){}
  });

  let startupPromise;
  async function open(page){
    try{await startupPromise}catch(_){}
    renderAll();
    const target=page||requestedPage||'home';
    requestedPage=null;
    return showTab(target);
  }
  window.RumiHome={open,showTab,getActivePage:()=>activePage,getProfile:()=>JSON.parse(JSON.stringify(profile)),save,ready:()=>startupPromise};
  applyToCompanion();
  showTab('home');
  refreshShortcutSupport();
  startupPromise=reconcileStartup();
  if(window.__pendingRumiHomePage)handleShortcutOpen();
})();
