(() => {
  'use strict';
  const tg=window.Telegram?.WebApp;
  const doc=window.document;
  const $=id=>doc?.getElementById(id);

  const audio=$('musicAudio'),grid=$('musicTracks');
  if(!audio||!grid)return;
  let tracks=[],offset=null,busy=false,loadingTrack=false,activeIndex=-1,activeBlobUrl='',playlists=[],playlistRevision=0,activePlaylistId='',playlistBusy=false,playlistQueue=[],playlistCursor=-1,repeatPlaylist=false;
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
  function mediaControlsEnabled(){return $('musicMediaControls')?.checked!==false}
  function updateMediaSession(){
    const session=navigator.mediaSession;if(!session)return;
    if(!mediaControlsEnabled()){try{session.playbackState='none';session.metadata=null}catch(_){}return}
    const track=tracks[activeIndex];
    try{if(track&&window.MediaMetadata)session.metadata=new window.MediaMetadata({title:track.title||'Untitled track',artist:track.artist||'Shytphone Music',album:'Shytphone',artwork:[]});else session.metadata=null;session.playbackState=track?(audio.paused?'paused':'playing'):'none'}catch(error){diagnostic('MEDIA_SESSION_METADATA_FAILED','media_session',error.message||String(error))}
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
    updateMediaSession();
    const current=tracks[activeIndex];
    window.dispatchEvent(new CustomEvent('shytphone:media',{detail:{title:current?.title||'',artist:current?.artist||'Shytphone Music',playing:!!current&&!audio.paused,currentTime:Number(audio.currentTime)||0,duration:Number(audio.duration)||Number(current?.duration)||0}}));
  }
  function renderTracks(){
    grid.replaceChildren();
    tracks.forEach((track,index)=>{
      const row=document.createElement('div');row.setAttribute('role','group');row.className='music-track '+(index===activeIndex?'active':'');
      row.innerHTML='<span class="music-track-art">♫</span><span class="music-track-copy"><strong>'+esc(track.title||'Untitled track')+'</strong><small>'+esc(track.artist||track.fileName||'Audio file')+'</small></span><span class="music-track-duration">'+time(track.duration)+'</span><span class="music-track-action">'+(index===activeIndex&&!audio.paused?'Ⅱ':'▶')+'</span>';
      const addButton=document.createElement('button');addButton.type='button';addButton.className='music-track-add';addButton.textContent='＋';addButton.disabled=!$('musicAddPlaylistSelect').value;addButton.setAttribute('aria-label','Add to playlist');
      addButton.addEventListener('click',event=>{event.stopPropagation();addTrackToSelectedPlaylist(track.id)});
      row.appendChild(addButton);
      row.addEventListener('click',event=>{if(event.target.closest('.music-track-add'))return;if(index===activeIndex){if(audio.paused)audio.play().then(updatePlayer).catch(showPlaybackError);else audio.pause();updatePlayer();return}play(index)});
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
  function renderPlaylists(){
    const list=$('musicPlaylistList'),select=$('musicAddPlaylistSelect');
    list.replaceChildren();select.replaceChildren(new Option('Select a playlist',''));
    for(const p of playlists){
      select.add(new Option(p.name,p.id));
      const b=document.createElement('button');b.type='button';b.className='music-playlist-card';
      b.textContent=p.name+' · '+p.trackIds.length+' songs';
      b.addEventListener('click',()=>{activePlaylistId=p.id;renderPlaylists()});
      if(p.id===activePlaylistId)b.classList.add('active');
      list.appendChild(b);
    }
    $('musicPlaylistCount').textContent=playlists.length+' playlists';
    if(!playlists.length){const empty=document.createElement('p');empty.textContent='Create a playlist for your favourite songs.';list.appendChild(empty)}
    select.value=activePlaylistId;
    const current=playlists.find(p=>p.id===activePlaylistId);
    $('musicPlaylistDetail').classList.toggle('hidden',!current);
    if(current){
      $('musicPlaylistDetailName').textContent=current.name;
      $('musicPlaylistDetailCount').textContent=current.trackIds.length+' songs';
      const target=$('musicPlaylistTracks');target.replaceChildren();
      for(const id of current.trackIds){
        const track=tracks.find(t=>Number(t.id)===Number(id));if(!track)continue;
        const row=document.createElement('div');row.className='music-playlist-track';
        const playButton=document.createElement('button');playButton.type='button';playButton.textContent='▶ '+track.title;
        playButton.addEventListener('click',()=>play(tracks.indexOf(track)));
        const remove=document.createElement('button');remove.type='button';remove.textContent='Remove';
        remove.addEventListener('click',()=>changePlaylist(current.id,current.trackIds.filter(x=>Number(x)!==Number(id))));
        row.append(playButton,remove);target.appendChild(row);
      }
    }
    $('musicPlaylistDelete').disabled=!current;
    renderTracks();
  }
  async function loadPlaylists(){
    try{
      const r=await callMusic({action:'playlists'});
      playlists=Array.isArray(r.playlists)?r.playlists:[];
      playlistRevision=Number(r.revision)||0;activePlaylistId=playlists[0]?.id||'';
      renderPlaylists();
    }catch(error){diagnostic('PLAYLIST_LOAD_FAILED','playlist_load',error.message||String(error))}
  }
  async function savePlaylistList(next){
    if(playlistBusy)return false;playlistBusy=true;
    try{
      const r=await callMusic({action:'savePlaylists',playlists:next,revision:playlistRevision});
      if(r.conflict){await loadPlaylists();status('Playlist data refreshed after a sync conflict.','warning');return false}
      if(!r.ok)throw new Error('Playlist save was rejected.');
      playlists=next;playlistRevision=r.revision;renderPlaylists();return true;
    }catch(error){diagnostic('PLAYLIST_SAVE_FAILED','playlist_save',error.message||String(error));return false}
    finally{playlistBusy=false}
  }
  async function changePlaylist(id,trackIds){
    const next=playlists.map(p=>p.id===id?{...p,trackIds}:p);await savePlaylistList(next);
  }
  async function addTrackToSelectedPlaylist(id){
    const p=playlists.find(x=>x.id===$('musicAddPlaylistSelect').value);
    if(!p){status('Select a playlist first.','warning');return}
    if(p.trackIds.includes(Number(id))){status('Song already added.','info');return}
    if(await changePlaylistAndSave(p,[...p.trackIds,Number(id)]))status('Song added to '+p.name+'.','info');
  }
  async function changePlaylistAndSave(p,trackIds){
    const next=playlists.map(x=>x.id===p.id?{...x,trackIds}:x);return savePlaylistList(next);
  }
  async function createPlaylist(){
    const name=$('musicPlaylistName').value.trim();if(!name){status('Enter a playlist name.','warning');return}
    if(playlists.some(p=>p.name.toLowerCase()===name.toLowerCase())){status('That playlist already exists.','warning');return}
    const p={id:'pl_'+Date.now().toString(36)+'_'+Math.random().toString(36).slice(2,7),name,trackIds:[],createdAt:Date.now()};
    if(await savePlaylistList([...playlists,p])){$('musicPlaylistName').value='';$('musicPlaylistCreateForm').classList.add('hidden');activePlaylistId=p.id;renderPlaylists()}
  }
  async function deletePlaylist(){
    const p=playlists.find(x=>x.id===activePlaylistId);if(!p)return;
    if(!window.confirm('Delete playlist '+p.name+'? Songs remain in your library.'))return;
    const next=playlists.filter(x=>x.id!==p.id);activePlaylistId=next[0]?.id||'';await savePlaylistList(next);
  }
  async function play(index,keepPlaylistQueue=false){
    if(index<0||index>=tracks.length||loadingTrack)return;
    if(!keepPlaylistQueue){playlistQueue=[];playlistCursor=-1;}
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
  async function playPlaylist(shuffle=false){
    const playlist=playlists.find(p=>p.id===activePlaylistId);if(!playlist)return;
    const wanted=new Set(playlist.trackIds.map(Number));
    while(offset!==null&&playlist.trackIds.some(id=>!tracks.some(t=>Number(t.id)===Number(id)))){
      const before=offset;await load(true);if(offset===before)break;
    }
    playlistQueue=playlist.trackIds.map(id=>tracks.findIndex(t=>Number(t.id)===Number(id))).filter(i=>i>=0);
    if(!playlistQueue.length){status('No songs from this playlist are available in your library.','warning');return}
    if(playlistQueue.length!==wanted.size)status('Some playlist songs are unavailable; playing the available tracks.','warning');
    if(shuffle){for(let i=playlistQueue.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[playlistQueue[i],playlistQueue[j]]=[playlistQueue[j],playlistQueue[i]]}}
    playlistCursor=0;play(playlistQueue[0],true);
  }
  function playNext(){
    if(playlistQueue.length){
      if(playlistCursor+1<playlistQueue.length)playlistCursor++;
      else if(repeatPlaylist)playlistCursor=0;
      else{playlistQueue=[];playlistCursor=-1;updatePlayer();return}
      play(playlistQueue[playlistCursor],true);return;
    }
    if(tracks.length)play(activeIndex<0?0:(activeIndex+1)%tracks.length);
  }
  function playPrevious(){
    if(playlistQueue.length&&playlistCursor>0){playlistCursor--;play(playlistQueue[playlistCursor],true);return}
    if(activeIndex>=0){audio.currentTime=0;updatePlayer()}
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
      renderPlaylists();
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
  $('musicPlaylistCreate').addEventListener('click',()=>{$('musicPlaylistCreateForm').classList.remove('hidden');$('musicPlaylistName').focus()});
  $('musicPlaylistSave').addEventListener('click',createPlaylist);
  $('musicPlaylistCancel').addEventListener('click',()=>{$('musicPlaylistCreateForm').classList.add('hidden');$('musicPlaylistName').value=''});
  $('musicPlaylistName').addEventListener('keydown',event=>{if(event.key==='Enter')createPlaylist()});
  $('musicPlaylistDelete').addEventListener('click',deletePlaylist);
  $('musicPlaylistPlay').addEventListener('click',()=>playPlaylist(false));
  $('musicPlaylistShuffle').addEventListener('click',()=>playPlaylist(true));
  $('musicRepeat').addEventListener('click',()=>{repeatPlaylist=!repeatPlaylist;$('musicRepeat').classList.toggle('active',repeatPlaylist);$('musicRepeat').title='Repeat playlist '+(repeatPlaylist?'on':'off');status('Playlist repeat '+(repeatPlaylist?'on':'off')+'.','info')});
  $('musicAddPlaylistSelect').addEventListener('change',renderTracks);
  const mediaToggle=$('musicMediaControls');
  try{mediaToggle.checked=localStorage.getItem('shytphone.music.mediaControls.v1')!=='off'}catch(_){}
  mediaToggle.addEventListener('change',()=>{try{localStorage.setItem('shytphone.music.mediaControls.v1',mediaToggle.checked?'on':'off')}catch(_){}updateMediaSession();status(mediaToggle.checked?'Media controls enabled where supported.':'Media controls turned off.','info')});
  if(navigator.mediaSession){
    const actions={play:()=>{if(activeIndex>=0)audio.play().then(updatePlayer).catch(showPlaybackError);else if(tracks.length)play(0)},pause:()=>{audio.pause();updatePlayer()},previoustrack:playPrevious,nexttrack:playNext};
    for(const name of Object.keys(actions)){try{navigator.mediaSession.setActionHandler(name,actions[name])}catch(_){}}
  }
  $('musicSync').addEventListener('click',()=>{
    tracks.forEach(t=>{if(t.blobUrl)URL.revokeObjectURL(t.blobUrl)});
    tracks=[];offset=null;activeIndex=-1;audio.pause();audio.removeAttribute('src');renderTracks();load();
  });
  $('musicMore').addEventListener('click',()=>{if(offset!==null)load(true)});
  $('musicPlay').addEventListener('click',()=>{if(activeIndex<0){if(tracks.length)play(0);return}if(audio.paused)audio.play().then(updatePlayer).catch(showPlaybackError);else audio.pause();updatePlayer()});
  $('musicPrevious').addEventListener('click',playPrevious);
  $('musicNext').addEventListener('click',playNext);
  $('musicSeek').addEventListener('input',e=>{if(audio.duration)audio.currentTime=audio.duration*Number(e.target.value)/1000;updatePlayer()});
  $('musicDiagnosticCopy')?.addEventListener('click',async()=>{
    const text=$('musicDiagnosticText')?.textContent||'No diagnostics available.';
    try{await navigator.clipboard.writeText(text);status('Diagnostic report copied.','info')}
    catch(_){status('Could not copy automatically. Select the diagnostic text instead.','warning')}
  });
  audio.addEventListener('timeupdate',updatePlayer);audio.addEventListener('loadedmetadata',updatePlayer);
  audio.addEventListener('play',()=>{updatePlayer();renderTracks();const track=tracks[activeIndex];if(track)window.ShytphoneNotifications?.notify({app:'Music',title:'Now playing',body:(track.title||'Untitled track')+(track.artist?' · '+track.artist:'')})});
  audio.addEventListener('pause',()=>{updatePlayer();renderTracks()});
  audio.addEventListener('ended',playNext);
  audio.addEventListener('error',()=>showPlaybackError(new Error('Browser audio error '+(audio.error?.code||'unknown'))));
  window.ShytphoneMusic={
    open(){if(!tracks.length)load();else renderTracks();loadPlaylists()},
    close(){audio.pause()},
    getMediaState(){const track=tracks[activeIndex];return{title:track?.title||'',artist:track?.artist||'Shytphone Music',playing:!!track&&!audio.paused,currentTime:Number(audio.currentTime)||0,duration:Number(audio.duration)||Number(track?.duration)||0}},
    togglePlayback(){if(activeIndex<0){if(tracks.length)play(0);return}if(audio.paused)audio.play().then(updatePlayer).catch(showPlaybackError);else audio.pause();updatePlayer()},
    next:playNext,previous:playPrevious,
    seek(seconds){if(Number.isFinite(Number(seconds))&&audio.duration)audio.currentTime=Math.max(0,Math.min(audio.duration,Number(seconds)));updatePlayer()}
  };
  renderTracks();
})();