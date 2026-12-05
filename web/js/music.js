(() => {
  'use strict';
  const tg=window.Telegram?.WebApp;
  const doc=window.document;
  const $=id=>doc?.getElementById(id);

  const audio=$('musicAudio'),grid=$('musicTracks');
  if(!audio||!grid)return;
  let tracks=[],offset=null,busy=false,loadingTrack=false,activeIndex=-1,activeBlobUrl='';
  const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const time=value=>{const n=Math.max(0,Math.floor(Number(value)||0));return Math.floor(n/60)+':'+String(n%60).padStart(2,'0')};
  function status(message,kind='info'){const el=$('musicStatus');if(el){el.textContent=message;el.dataset.kind=kind}}
  function diagnostic(code,stage,message,extra={}){
    const panel=$('musicDiagnostics'),pre=$('musicDiagnosticText');
    const report={time:new Date().toISOString(),code,stage,message,...extra};
    if(pre)pre.textContent=JSON.stringify(report,null,2);
    if(panel){panel.hidden=false;panel.open=true}
    console.error('[Shytphone Music]',report);
  }
  function unwrap(error,response){
    if(response===undefined){if(error instanceof Error||error?.message||error?.error||error?.description)throw error;return error}
    if(error)throw error;
    let value=response?.result??response;
    for(let i=0;i<7&&value&&!Array.isArray(value.items);i++){
      if(typeof value==='string'){try{value=JSON.parse(value);continue}catch(_){break}}
      const next=value.data??value.result??value.response??value.body??value.payload;
      if(next===undefined||next===value)break;
      value=next;
    }
    if(value?.error){const e=new Error(value.error.message||String(value.error));e.code=value.error.code||'MUSIC_ENDPOINT_ERROR';e.stage=value.error.stage||'endpoint';throw e}
    return value;
  }
  function callMusic(input,timeoutMs=30000){
    return new Promise((resolve,reject)=>{
      if(!tg?.Serverless?.call){const e=new Error('Open Shytphone inside Telegram to access the Music server.');e.code='TELEGRAM_WEBAPP_REQUIRED';e.stage='client';reject(e);return}
      let settled=false;
      const timer=setTimeout(()=>{if(settled)return;settled=true;const e=new Error('Music server request timed out.');e.code='MUSIC_REQUEST_TIMEOUT';e.stage=input.action||'library';reject(e)},timeoutMs);
      try{tg.Serverless.call('music',input,(error,response)=>{if(settled)return;settled=true;clearTimeout(timer);try{resolve(unwrap(error,response))}catch(err){reject(err)}})}
      catch(error){clearTimeout(timer);reject(error)}
    });
  }
  function updatePlayer(){
    const track=tracks[activeIndex];
    $('musicNowTitle').textContent=track?.title||'Choose a song';
    $('musicNowArtist').textContent=track?.artist||'Your music library';
    $('musicArtwork').classList.toggle('is-playing',!!track&&!audio.paused);
    $('musicPlay').textContent=audio.paused?'▶':'Ⅱ';
    $('musicPlay').setAttribute('aria-label',audio.paused?'Play':'Pause');
    $('musicDuration').textContent=time(audio.duration||track?.duration);
    $('musicCurrentTime').textContent=time(audio.currentTime);
    $('musicSeek').value=audio.duration?Math.round(audio.currentTime/audio.duration*1000):0;
  }
  function renderTracks(){
    grid.replaceChildren();
    tracks.forEach((track,index)=>{
      const row=document.createElement('button');row.type='button';
      row.className='music-track '+(index===activeIndex?'active':'');
      row.innerHTML='<span class="music-track-art">♫</span><span class="music-track-copy"><strong>'+esc(track.title||'Untitled track')+'</strong><small>'+esc(track.artist||track.fileName||'Audio file')+'</small></span><span class="music-track-duration">'+time(track.duration)+'</span><span class="music-track-action">'+(index===activeIndex&&!audio.paused?'Ⅱ':'▶')+'</span>';
      row.addEventListener('click',()=>{if(index===activeIndex){if(audio.paused)audio.play().then(updatePlayer).catch(showPlaybackError);else audio.pause();updatePlayer();return}play(index)});
      grid.appendChild(row);
    });
    $('musicCount').textContent=tracks.length+' track'+(tracks.length===1?'':'s');
    $('musicEmpty').classList.toggle('hidden',tracks.length>0);
    $('musicMore').classList.toggle('hidden',offset===null);
  }
  function base64Bytes(raw){
    const binary=atob(raw),bytes=new Uint8Array(binary.length);
    for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    return bytes;
  }
  async function fetchTrackBlob(track){
    const chunks=[];let position=0,total=-1,chunkCount=0;
    while(total<0||position<total){
      const part=await callMusic({action:'chunk',trackId:Number(track.id),offset:position},35000);
      if(!part?.ok||typeof part.chunkBase64!=='string')throw Object.assign(new Error(part?.error?.message||'The server returned an invalid audio chunk.'),{code:part?.error?.code||'INVALID_AUDIO_CHUNK',stage:part?.error?.stage||'audio_chunk'});
      if(total<0)total=Number(part.totalBytes);
      if(!Number.isSafeInteger(total)||total<=0||total>8*1024*1024)throw Object.assign(new Error('The audio file size is missing or exceeds the 8 MB limit.'),{code:'INVALID_AUDIO_SIZE',stage:'audio_chunk'});
      if(Number(part.offset)!==position)throw Object.assign(new Error('The server returned an audio chunk at the wrong offset.'),{code:'AUDIO_CHUNK_OFFSET_MISMATCH',stage:'audio_chunk'});
      const bytes=base64Bytes(part.chunkBase64);
      if(!bytes.length)throw Object.assign(new Error('The server returned an empty audio chunk.'),{code:'EMPTY_AUDIO_CHUNK',stage:'audio_chunk'});
      chunks.push(bytes);position+=bytes.length;chunkCount++;
      if(chunkCount>16)throw Object.assign(new Error('Too many audio chunks were required.'),{code:'AUDIO_CHUNK_LIMIT',stage:'audio_chunk'});
      if(part.nextOffset===null&&position!==total)throw Object.assign(new Error('Audio download ended before the complete file arrived.'),{code:'INCOMPLETE_AUDIO_DOWNLOAD',stage:'audio_chunk'});
      if(part.nextOffset!==null&&Number(part.nextOffset)!==position)throw Object.assign(new Error('Audio chunk sequence is inconsistent.'),{code:'AUDIO_CHUNK_SEQUENCE_ERROR',stage:'audio_chunk'});
    }
    return new Blob(chunks,{type:track.mimeType||'audio/mpeg'});
  }
  async function play(index){
    if(index<0||index>=tracks.length||loadingTrack)return;
    const track=tracks[index];activeIndex=index;updatePlayer();renderTracks();
    if(track.blobUrl){audio.src=track.blobUrl;try{await audio.play();status('Now playing · '+track.title,'info');updatePlayer()}catch(error){showPlaybackError(error)}return}
    loadingTrack=true;status('Downloading '+(track.title||'track')+'…');
    try{
      const blob=await fetchTrackBlob(track);
      track.blobUrl=URL.createObjectURL(blob);
      audio.src=track.blobUrl;audio.currentTime=0;
      await audio.play();
      status('Now playing · '+track.title,'info');updatePlayer();renderTracks();
    }catch(error){
      diagnostic(error.code||'MUSIC_PLAY_REQUEST_FAILED',error.stage||'download_or_playback',error.message||String(error),{trackId:track.id,title:track.title,mimeType:track.mimeType,fileSize:track.fileSize});
      status('Could not load "'+(track.title||'this track')+'". Open Music diagnostics below.','error');
    }finally{loadingTrack=false}
  }
  function showPlaybackError(error){
    const mediaError=audio.error;
    diagnostic('AUDIO_PLAYBACK_FAILED','browser_audio_decode',error?.message||mediaError?.message||'The device could not decode this audio.',{mediaErrorCode:mediaError?.code||0,mimeType:tracks[activeIndex]?.mimeType||''});
    status('Audio could not play on this device. See Music diagnostics.','error');
  }
  async function load(append=false){
    if(busy)return;
    busy=true;status('Loading your music library…');$('musicSync').classList.add('is-loading');
    try{
      const result=await callMusic({offset:append?(offset??0):0});
      if(!Array.isArray(result?.items))throw Object.assign(new Error(result?.diagnostic?.message||'The Music endpoint did not return a track list.'),{code:result?.diagnostic?.code||'INVALID_MUSIC_LIBRARY_RESPONSE',stage:result?.diagnostic?.stage||'library'});
      const incoming=result.items;
      tracks=append?[...tracks,...incoming.filter(x=>!tracks.some(t=>String(t.id)===String(x.id)))]:incoming;
      offset=Number.isSafeInteger(result.nextOffset)?result.nextOffset:null;
      renderTracks();
      const storage=result.storage||{};
      if(result.diagnostic?.code==='MUSIC_DATABASE_READ_FAILED'){
        diagnostic(result.diagnostic.code,result.diagnostic.stage,result.diagnostic.message||'Music database could not be queried.');
        status('Music database error. See diagnostics.','error');return;
      }
      if(storage.status==='check_failed'){
        diagnostic('STORAGE_CHANNEL_CHECK_FAILED','telegram_storage_access',storage.error||'Could not verify the Telegram storage channel.');
        status('Music index loaded, but Telegram storage access check failed.','warning');
      }else if(!tracks.length){
        diagnostic('MUSIC_LIBRARY_EMPTY','library_query','No tracks are indexed for this Telegram account.',{storageStatus:storage.status,storageAdmin:storage.isAdmin});
        status('No tracks found. DM /music to the Shytphone bot, send audio, then /done.','warning');
      }else{
        status(tracks.length+' tracks indexed · Tap a song to download and play'+(storage.isAdmin?'':' · Storage channel admin check: '+storage.status),'info');
        if(storage.isAdmin===false)diagnostic('STORAGE_BOT_NOT_ADMIN','telegram_storage_access','The bot is not an administrator in its configured storage channel.',{storageStatus:storage.status});
      }
    }catch(error){
      diagnostic(error.code||'MUSIC_LIBRARY_LOAD_FAILED',error.stage||'library_request',error.message||String(error));
      status('Music server request failed. Open diagnostics for the exact error.','error');
    }finally{busy=false;$('musicSync').classList.remove('is-loading')}
  }
  $('musicSync').addEventListener('click',()=>{
    tracks.forEach(t=>{if(t.blobUrl)URL.revokeObjectURL(t.blobUrl)});
    tracks=[];offset=null;activeIndex=-1;audio.pause();audio.removeAttribute('src');renderTracks();load();
  });
  $('musicMore').addEventListener('click',()=>{if(offset!==null)load(true)});
  $('musicPlay').addEventListener('click',()=>{if(activeIndex<0){if(tracks.length)play(0);return}if(audio.paused)audio.play().then(updatePlayer).catch(showPlaybackError);else audio.pause();updatePlayer()});
  $('musicPrevious').addEventListener('click',()=>play(Math.max(0,activeIndex-1)));
  $('musicNext').addEventListener('click',()=>{if(tracks.length)play(activeIndex<0?0:(activeIndex+1)%tracks.length)});
  $('musicSeek').addEventListener('input',e=>{if(audio.duration)audio.currentTime=audio.duration*Number(e.target.value)/1000;updatePlayer()});
  $('musicDiagnosticCopy')?.addEventListener('click',async()=>{
    const text=$('musicDiagnosticText')?.textContent||'No diagnostics available.';
    try{await navigator.clipboard.writeText(text);status('Diagnostic report copied.','info')}
    catch(_){status('Could not copy automatically. Select the diagnostic text instead.','warning')}
  });
  audio.addEventListener('timeupdate',updatePlayer);audio.addEventListener('loadedmetadata',updatePlayer);
  audio.addEventListener('play',()=>{updatePlayer();renderTracks()});
  audio.addEventListener('pause',()=>{updatePlayer();renderTracks()});
  audio.addEventListener('ended',()=>{if(activeIndex+1<tracks.length)play(activeIndex+1);else updatePlayer()});
  audio.addEventListener('error',()=>showPlaybackError(new Error('Browser audio error '+(audio.error?.code||'unknown'))));
  window.ShytphoneMusic={open(){if(!tracks.length)load();else renderTracks()},close(){audio.pause()}};
  renderTracks();
})();