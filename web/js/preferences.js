(() => {
  'use strict';
  const tg=window.Telegram?.WebApp;
  const userId=Number(tg?.initDataUnsafe?.user?.id)||0;
  const prefix=userId>0?'shytphone:user:'+userId+':':'shytphone:guest:';
  const keys=['shytphone-launcher-layout-v3','shytphone-widget-todo-v2','shytphone-countdown-v1','shytphone-clock-widget-v1','shytphone-widget-gallery-instances-v1','shytphone-widget-gallery-designs-v1','shytphone-widget-gallery-prefs-v1','shytphone-widget-gallery-migrated-v1','shytphone-removed-home-apps-v1','shytphone-browser-bookmarks-v1','shytphone-recent-apps-v1','shytphone-notes-view-mode-v1','shytphone-rumi-daily-v1'];
  const metaKey=prefix+'shytphone-preferences-sync-v1';
  const backupKey=prefix+'shytphone-preferences-backup-v1';
  let meta;try{meta=JSON.parse(localStorage.getItem(metaKey)||'null')}catch(_){meta=null}
  let revision=Number.isSafeInteger(meta?.revision)?meta.revision:0;
  let dirty=!!meta?.dirty,loaded=false,loading=false,busy=false,conflicted=false,generation=0,timer=null;
  const saveMeta=()=>localStorage.setItem(metaKey,JSON.stringify({revision,dirty}));
  function snapshot(){const result={};for(const key of keys){const value=localStorage.getItem(prefix+key);if(value!==null)result[key]=value}return result}
  function call(input,callback){
    if(!tg?.Serverless?.call){callback(new Error('Telegram unavailable'));return}
    try{tg.Serverless.call('preferences',input,(error,response)=>{
      if(response===undefined){if(error instanceof Error||error?.message||error?.error){callback(error);return}response=error;error=null}
      if(error){callback(error);return}const result=response?.result??response;
      if(result?.error){callback(new Error(result.error));return}callback(null,result);
    })}catch(error){callback(error)}
  }
  function conflict(){
    conflicted=true;
    const msg='Preferences changed on another device. Your settings remain on this device and were not overwritten.';
    console.warn(msg);document.getElementById('preferencesSyncResolve')?.classList.remove('hidden');try{tg?.showAlert?.(msg+' Open Widget Gallery to resolve it.')}catch(_){}
  }
  function flush(){
    if(timer){clearTimeout(timer);timer=null}
    if(!loaded||busy||!dirty||conflicted)return;
    busy=true;const current=generation;
    call({action:'save',data:snapshot(),revision},(error,result)=>{
      busy=false;
      if(error){console.warn('Preferences sync failed',error);return}
      if(result?.conflict){conflict();return}
      if(!result?.ok||!Number.isSafeInteger(result.revision)){console.warn('Invalid preferences sync response');return}
      revision=result.revision;dirty=generation!==current;saveMeta();if(dirty)flush();
    });
  }
  function changed(key){
    if(!keys.includes(key))return;
    dirty=true;generation++;saveMeta();
    if(timer)clearTimeout(timer);timer=setTimeout(flush,500);
  }
  // The Android app / standalone web build has no real Telegram account: platform-bridge.js installs a local
  // Telegram shim whose "cloud" is just a snapshot on this same device. Prompting to "apply synced preferences from
  // your Telegram account" there is meaningless (and looped forever), so only a genuine Telegram session syncs.
  const isLocalShim=!!(tg?.__isSheeshShim||window.Capacitor?.isNativePlatform?.()||window.Capacitor?.Plugins?.SheeshNative);
  function load(){
    if(isLocalShim)return;
    if(!userId||!tg?.Serverless?.call||loading||loaded)return;
    loading=true;call({action:'load'},(error,result)=>{
      loading=false;
      if(error||!result||!Number.isSafeInteger(result.revision)||result.revision<0){console.warn('Preferences load failed',error||result);return}
      loaded=true;
      if(dirty){if(revision!==result.revision){conflict();return}flush();return}
      const local=snapshot();
      if(result.data===null){revision=result.revision;if(Object.keys(local).length){dirty=true;saveMeta();flush()}else saveMeta();return}
      if(!result.data||typeof result.data!=='object'||Array.isArray(result.data)||Object.keys(result.data).some(key=>!keys.includes(key)||typeof result.data[key]!=='string')){loaded=false;console.warn('Invalid preferences data');return}
      if(JSON.stringify(local)===JSON.stringify(result.data)){revision=result.revision;saveMeta();return}
      // Launcher components cache settings at initialization. Ask before
      // replacing local settings and reload so every component sees one state.
      if(confirm('Apply synced preferences from your Telegram account? Current device settings will be backed up and Shytphone will reload.')){
        localStorage.setItem(backupKey,JSON.stringify(local));
        for(const key of keys){if(Object.hasOwn(result.data,key))localStorage.setItem(prefix+key,result.data[key]);else localStorage.removeItem(prefix+key)}
        revision=result.revision;dirty=false;saveMeta();window.location.reload();
      }else{loaded=false}
    });
  }
  function updateBackupButton(){document.getElementById('preferencesSyncBackup')?.classList.toggle('hidden',localStorage.getItem(backupKey)===null)}
  function resolve(){
    if(!conflicted||busy)return;
    const useDevice=confirm('Use preferences from this device? The cloud copy will be backed up on this device before it is replaced.');
    if(!useDevice&&!confirm('Use cloud preferences instead? This device copy will be backed up before it is replaced. Shytphone will reload. Cancel keeps both unchanged.'))return;
    const start=generation;
    call({action:'load'},(error,result)=>{
      if(error||!Number.isSafeInteger(result?.revision)||(result.data!==null&&(!result.data||typeof result.data!=='object'||Array.isArray(result.data)||Object.keys(result.data).some(key=>!keys.includes(key)||typeof result.data[key]!=='string')))){alert('Could not load cloud preferences. Nothing was changed.');return}
      if(start!==generation){alert('Preferences changed while resolving. Please try again.');return}
      const remote=result.data||{},local=snapshot();
      try{localStorage.setItem(backupKey,JSON.stringify(useDevice?remote:local))}catch(_){alert('Could not save a backup on this device. Nothing was changed.');return}
      updateBackupButton();revision=result.revision;loaded=true;conflicted=false;
      document.getElementById('preferencesSyncResolve')?.classList.add('hidden');
      if(useDevice){dirty=true;saveMeta();flush()}else{
        for(const key of keys){if(Object.hasOwn(remote,key))localStorage.setItem(prefix+key,remote[key]);else localStorage.removeItem(prefix+key)}
        dirty=false;saveMeta();window.location.reload();
      }
    });
  }
  document.getElementById('preferencesSyncResolve')?.addEventListener('click',resolve);
  document.getElementById('preferencesSyncBackup')?.addEventListener('click',()=>{
    const data=localStorage.getItem(backupKey);if(data===null)return;
    const url=URL.createObjectURL(new Blob([data],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='shytphone-preferences-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  updateBackupButton();
  window.ShytphonePreferences={changed,load,flush};
  // Replay changes made by earlier scripts (launcher/app) before this module existed.
  if(Array.isArray(window.__shytphonePrefQueue)){const queued=window.__shytphonePrefQueue.splice(0);if(!isLocalShim)queued.forEach(changed)}
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')flush();else if(!loaded)load()});
  window.addEventListener('pagehide',flush);
  load();
})();
