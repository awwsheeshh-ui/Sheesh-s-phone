(() => {
  'use strict';
  const tg=window.Telegram?.WebApp;
  const userId=Number(tg?.initDataUnsafe?.user?.id)||0;
  const key='shytphone:simulated-notifications:v1:'+(userId||'guest');
  const quickKey='shytphone:simulated-quick-settings:v1:'+(userId||'guest');
  const $=id=>document.getElementById(id);
  const shade=$('simShade'),panel=$('simShadePanel'),list=$('simNotificationList');
  if(!shade||!panel||!list)return;
  const appInfo={
    Music:{icon:'♫',route:'musicPro'},'Music Pro':{icon:'♫',route:'musicPro'},'To-Do':{icon:'✓',route:'todo'},Notes:{icon:'▤',route:'notes'},'Notes Pro':{icon:'▤',route:'notesPro'},
    Journal:{icon:'✎',route:'journal'},Goals:{icon:'◎',route:'goals'},Habits:{icon:'↻',route:'shytlyf'},
    Plans:{icon:'▣',route:'shytlyf'},Gallery:{icon:'▧',route:'gallery'},System:{icon:'✦',route:''}
  };
  let notifications=[],quick={wifi:true,bluetooth:false,focus:false,battery:false},brightness=85,media={};
  try{const saved=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(saved))notifications=saved.filter(x=>x&&x.id&&x.title).slice(0,40)}catch(_){}
  try{const saved=JSON.parse(localStorage.getItem(quickKey)||'{}');quick={...quick,...saved}}catch(_){}
  const persist=()=>{try{localStorage.setItem(key,JSON.stringify(notifications.slice(0,40)))}catch(_){}};
  function notify({app='System',title='Notification',body='',route,icon,when=Date.now()}={}){
    const info=appInfo[app]||appInfo.System;
    const item={id:'n_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,7),app:String(app).slice(0,32),title:String(title).slice(0,100),body:String(body).slice(0,240),route:route||info.route,icon:icon||info.icon,when:Number(when)||Date.now()};
    notifications.unshift(item);notifications=notifications.slice(0,40);persist();renderNotifications();
    window.dispatchEvent(new CustomEvent('shytphone:notification-added',{detail:item}));
    window.SheeshPlatform?.notifyNative?.({title:item.app+': '+item.title,body:item.body});
    return item.id;
  }
  function relativeTime(value){const seconds=Math.max(0,Math.floor((Date.now()-value)/1000));if(seconds<60)return 'Just now';if(seconds<3600)return Math.floor(seconds/60)+'m ago';if(seconds<86400)return Math.floor(seconds/3600)+'h ago';return Math.floor(seconds/86400)+'d ago'}
  function renderNotifications(){
    list.replaceChildren();
    notifications.forEach(item=>{
      const card=document.createElement('article');card.className='sim-notification';
      const icon=document.createElement('span');icon.className='sim-notification-icon';icon.textContent=item.icon||'✦';
      const main=document.createElement('button');main.type='button';main.className='sim-notification-main';
      const meta=document.createElement('span');meta.className='sim-notification-meta';meta.textContent=item.app+' · '+relativeTime(item.when);
      const title=document.createElement('strong');title.textContent=item.title;
      const body=document.createElement('p');body.textContent=item.body;
      main.append(meta,title);if(item.body)main.append(body);
      main.addEventListener('click',()=>{close();if(item.route)window.ShytphoneOpenApp?.(item.route)});
      const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='sim-notification-dismiss';dismiss.textContent='×';dismiss.setAttribute('aria-label','Dismiss notification');
      dismiss.addEventListener('click',()=>{notifications=notifications.filter(x=>x.id!==item.id);persist();renderNotifications()});
      card.append(icon,main,dismiss);list.appendChild(card);
    });
    const count=notifications.length;
    $('simNotificationCount').textContent=count?count+' notification'+(count===1?'':'s'):'No notifications';
    $('simNotificationEmpty').classList.toggle('hidden',count>0);
    $('simClearNotifications').classList.toggle('hidden',count===0);
  }
  function renderQuick(){document.querySelectorAll('[data-quick]').forEach(button=>{const active=!!quick[button.dataset.quick];button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active))})}
  function updateClock(){const now=new Date();$('simShadeTime').textContent=now.toLocaleTimeString([], {hour:'2-digit',minute:'2-digit'});$('simShadeDate').textContent=now.toLocaleDateString([], {weekday:'long',day:'numeric',month:'long'})}
  function open(){shade.classList.add('open');shade.setAttribute('aria-hidden','false');updateClock();renderNotifications();renderQuick();syncMedia();panel.scrollTop=0}
  function close(){shade.classList.remove('open');shade.setAttribute('aria-hidden','true')}
  function syncMedia(next){
    media=next||window.ShytphoneMusicPro?.getMediaState?.()||media||{};
    const card=$('simMediaCard'),hasTrack=!!media.title;
    card.classList.toggle('hidden',!hasTrack);
    if(!hasTrack)return;
    $('simMediaTitle').textContent=media.title||'Unknown track';
    $('simMediaArtist').textContent=media.artist||'Music Pro';
    $('simMediaState').textContent=media.playing?'Now playing':'Paused';
    $('simMediaPlay').textContent=media.playing?'Ⅱ':'▶';
    $('simMediaPlay').setAttribute('aria-label',media.playing?'Pause':'Play');
    const duration=Math.max(0,Number(media.duration)||0),current=Math.max(0,Number(media.currentTime)||0);
    $('simMediaSeek').value=duration?Math.round(current/duration*1000):0;
  }
  function toggleQuick(name){quick[name]=!quick[name];try{localStorage.setItem(quickKey,JSON.stringify(quick))}catch(_){}renderQuick()}
  document.querySelectorAll('[data-quick]').forEach(button=>button.addEventListener('click',()=>toggleQuick(button.dataset.quick)));
  $('simClearNotifications').addEventListener('click',()=>{notifications=[];persist();renderNotifications()});
  $('simShadeBackdrop').addEventListener('click',close);
  $('simShadeSettings').addEventListener('click',()=>{close();window.ShytphoneOpenApp?.('settings')});
  $('simBrightness').value=brightness;
  $('simBrightness').addEventListener('input',event=>{brightness=Number(event.target.value)||85;document.documentElement.style.setProperty('--sim-screen-brightness',String(brightness/100))});
  $('simMediaPlay').addEventListener('click',()=>window.ShytphoneMusicPro?.togglePlayback?.());
  $('simMediaPrevious').addEventListener('click',()=>window.ShytphoneMusicPro?.previous?.());
  $('simMediaNext').addEventListener('click',()=>window.ShytphoneMusicPro?.next?.());
  $('simMediaOpen').addEventListener('click',()=>{close();window.ShytphoneOpenApp?.('musicPro')});
  $('simMediaSeek').addEventListener('change',event=>{const duration=Math.max(0,Number(media.duration)||0);if(duration)window.ShytphoneMusicPro?.seek?.(duration*Number(event.target.value)/1000)});
  window.addEventListener('shytphone:media',event=>syncMedia(event.detail));
  window.ShytphoneNotifications={notify,open,close,list:()=>notifications.map(x=>({...x}))};
  // This is an in-app gesture: it never requests or controls Android's real notification panel.
  let start=null;
  document.addEventListener('touchstart',event=>{if(event.touches.length!==1)return;const t=event.touches[0];start={x:t.clientX,y:t.clientY,fromPanel:!!event.target.closest('#simShadePanel')}},{passive:true,capture:true});
  document.addEventListener('touchend',event=>{
    if(!start||!event.changedTouches.length){start=null;return}
    const t=event.changedTouches[0],dy=t.clientY-start.y,dx=t.clientX-start.x;
    if(Math.abs(dx)<85){
      if(!shade.classList.contains('open')&&start.y<=42&&dy>75)open();
      else if(shade.classList.contains('open')&&start.fromPanel&&dy< -75)close();
    }
    start=null;
  },{passive:true,capture:true});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&shade.classList.contains('open'))close()});
  updateClock();renderNotifications();renderQuick();setInterval(updateClock,30000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncMedia()});
})();
