/* Gallery Pro: an alternate presentation over the shared Gallery media store. */
(function () {
  const $ = id => document.getElementById(id);
  const FAV = 'sheesh-gallery-pro-favs';
  let items = [], tab = 'photos', filter = 'all', album = null, query = '', picked = null, current = null, busy = false;
  let favs = new Set();
  try { favs = new Set(JSON.parse(localStorage.getItem(FAV) || '[]')); } catch (_) {}
  const isVideo = i => i.type === 'video' || /^video\\//.test(i.mimeType || '');
  const name = i => i.fileName || i.caption || 'Untitled';
  const when = i => new Date(i.date < 1e12 ? i.date * 1000 : i.date);
  const shot = i => /screen.?(shot|record)/i.test(name(i) + ' ' + (i.caption || ''));
  const TESTS = { all: () => true, photo: i => !isVideo(i), video: isVideo, shots: shot, fav: i => favs.has(String(i.id)) };
  const LABELS = { all: 'All', photo: 'Photos', video: 'Videos', shots: 'Screenshots', fav: 'Favourites' };
  const status = text => { $('gpStatus').textContent = text || ''; };
  function el(tag, cls, text, onClick) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text) node.textContent = text;
    if (tag === 'button') node.type = 'button';
    if (onClick) node.addEventListener('click', onClick);
    return node;
  }
  function media(item, full) {
    const node = el(isVideo(item) ? 'video' : 'img');
    node.src = item.dataUrl;
    if (isVideo(item)) { node.controls = !!full; node.muted = !full; node.preload = 'metadata'; node.playsInline = true; }
    else { node.alt = name(item); node.loading = 'lazy'; }
    return node;
  }
  const call = (endpoint, input) => new Promise((resolve, reject) => {
    const serverless = window.Telegram?.WebApp?.Serverless;
    if (!serverless?.call) return reject(new Error('Gallery storage is unavailable.'));
    serverless.call(endpoint, input, (error, res) => {
      const raw = res === undefined ? error : res;
      const result = raw?.result ?? raw;
      if (!result || result.error || result instanceof Error) reject(new Error(result?.error || result?.message || 'Request failed'));
      else resolve(result);
    });
  });
  async function load() {
    if (busy) return;
    busy = true; status('Loading…');
    try {
      const all = []; let offset = 0;
      while (offset !== null && offset !== undefined) {
        const res = await call('gallery', { offset });
        all.push(...(res.items || []).filter(i => i && i.dataUrl));
        offset = res.nextOffset > offset ? res.nextOffset : null;
      }
      items = all; status('');
    } catch (error) { status(error.message); }
    busy = false; render();
  }
  function tile(item) {
    const id = String(item.id);
    const node = el('button', 'gp-tile' + (picked?.has(id) ? ' on' : ''), '', () => {
      if (!picked) return open(item);
      picked.has(id) ? picked.delete(id) : picked.add(id);
      render();
    });
    node.setAttribute('aria-label', name(item)); node.appendChild(media(item));
    if (isVideo(item)) node.appendChild(el('span', '', '▶'));
    let hold;
    node.addEventListener('contextmenu', e => { e.preventDefault(); if (!picked) picked = new Set(); picked.add(id); render(); });
    node.addEventListener('touchstart', () => { hold = setTimeout(() => { if (!picked) picked = new Set(); picked.add(id); render(); }, 480); }, {passive:true});
    ['touchend','touchmove','touchcancel'].forEach(type => node.addEventListener(type, () => clearTimeout(hold), {passive:true}));
    return node;
  }
  function render() {
    const body = $('gpBody'); body.textContent = '';
    $('gpTitle').textContent = picked ? picked.size + ' selected' : album ? LABELS[album] : tab === 'albums' ? 'Albums' : 'Photos';
    $('gpSelect').textContent = picked ? 'Cancel' : 'Select';
    $('gpActions').classList.toggle('hidden', !picked);
    $('gpNav').classList.toggle('hidden', !!picked);
    $('gpNav').querySelectorAll('[data-gp-tab]').forEach(b => b.classList.toggle('on', b.dataset.gpTab === tab));
    if (tab === 'albums' && !album) {
      const grid = el('div', 'gp-albums');
      Object.keys(LABELS).forEach(key => {
        const list = items.filter(TESTS[key]);
        const card = el('button', 'gp-album', '', () => { album = key; render(); });
        const cover = el('div'); if (list[0]) cover.appendChild(media(list[0]));
        card.append(cover, el('b', '', LABELS[key]), el('small', '', String(list.length))); grid.appendChild(card);
      });
      body.appendChild(grid); return;
    }
    const list = items.filter(TESTS[album || filter]).filter(i => (name(i) + ' ' + when(i).toDateString()).toLowerCase().includes(query)).sort((a,b) => when(b)-when(a));
    let day = '', grid;
    list.forEach(item => {
      const label = when(item).toLocaleDateString(undefined,{day:'numeric',month:'short',year:'numeric'});
      if (label !== day) { day = label; grid = el('div','gp-grid'); body.append(el('h3','',label),grid); }
      grid.appendChild(tile(item));
    });
    const videos = list.filter(isVideo).length;
    body.appendChild(el('p','gp-count',list.length ? (list.length-videos)+' photos, '+videos+' videos' : 'Nothing here. Tap ＋ or drop files to import.'));
  }
  const selected = () => items.filter(i => picked ? picked.has(String(i.id)) : i === current);
  function favourite() {
    const list = selected(), on = list.some(i => !favs.has(String(i.id)));
    list.forEach(i => on ? favs.add(String(i.id)) : favs.delete(String(i.id)));
    try { localStorage.setItem(FAV, JSON.stringify([...favs])); } catch (_) {}
    if (current) $('gpFav').textContent = on ? '♥' : '♡'; render();
  }
  async function share() {
    try {
      const files = await Promise.all(selected().map(async i => { const blob = await (await fetch(i.dataUrl)).blob(); return new File([blob], name(i), {type:i.mimeType || blob.type}); }));
      if (!files.length) return;
      if (!navigator.share) throw new Error('Sharing is not available on this device.');
      await navigator.share({files});
    } catch (error) { if (error.name !== 'AbortError') alert(error.message || 'Sharing is not available on this device.'); }
  }
  async function remove() {
    const ids = selected().map(i => Number(i.id));
    if (!ids.length || !confirm('Delete '+ids.length+' item(s)? Gallery shares this storage.')) return;
    try { await call('gallery_delete',{ids}); picked=null; close(); await load(); } catch(error) { alert(error.message); }
  }
  function open(item) {
    current=item; $('gpStage').textContent=''; $('gpStage').appendChild(media(item,true));
    $('gpDate').textContent=when(item).toLocaleString(); $('gpFav').textContent=favs.has(String(item.id))?'♥':'♡';
    $('gpEdit').hidden=isVideo(item); $('gpInfo').classList.add('hidden'); $('gpViewer').classList.remove('hidden');
  }
  function close() { current=null; $('gpStage').textContent=''; $('gpViewer').classList.add('hidden'); $('gpEditor').classList.add('hidden'); }
  async function info() {
    const box=$('gpInfo'), item=current, shown=$('gpStage').firstChild;
    if (!box.classList.toggle('hidden')) {
      const width=shown.naturalWidth||shown.videoWidth, height=shown.naturalHeight||shown.videoHeight;
      let size=''; try { size=((await (await fetch(item.dataUrl)).blob()).size/1048576).toFixed(2)+' MB'; } catch(_){}
      box.textContent=[name(item),when(item).toLocaleString(),width?width+' × '+height:'',size,item.mimeType].filter(Boolean).join('\n');
    }
  }
  function draw(turn, mono) {
    const source=$('gpStage').firstChild, canvas=$('gpCanvas');
    const from=canvas.dataset.ready ? canvas : source;
    const w=source.naturalWidth||source.videoWidth, h=source.naturalHeight||source.videoHeight;
    const width=turn?h:w, height=turn?w:h;
    const tmp=document.createElement('canvas'); tmp.width=canvas.width||w; tmp.height=canvas.height||h;
    if(canvas.dataset.ready) tmp.getContext('2d').drawImage(canvas,0,0);
    canvas.width=turn?height:width; canvas.height=turn?width:height;
    const ctx=canvas.getContext('2d'); if(mono)ctx.filter='grayscale(1)';
    if(turn){ctx.translate(canvas.width,0);ctx.rotate(Math.PI/2);}
    ctx.drawImage(from,0,0); canvas.dataset.ready='1';
  }
  function edit() {
    const source=$('gpStage').firstChild;
    if (!source.complete && source.tagName === 'IMG') { source.onload=edit; return; }
    delete $('gpCanvas').dataset.ready; draw(false,false); $('gpEditor').classList.remove('hidden');
  }
  async function save() {
    try { const res=await window.SheeshPlatform.importGalleryDataUrls([$('gpCanvas').toDataURL('image/jpeg',0.92)]); if(res?.failed)throw new Error(res.errors?.[0]||'Could not save the copy.'); close(); await load(); }
    catch(error){alert(error.message);}
  }
  async function pick() {
    try { const res=await window.SheeshPlatform.importGalleryPhotos(); if(!res?.cancelled)await load(); if(res?.failed)status(res.failed+' failed to import'); }
    catch(error){status(error.message);}
  }
  async function drop(files) { await window.ShytphoneGalleryPro.readFiles(files); await load(); }
  const on=(id,fn)=>$(id).addEventListener('click',fn);
  on('gpAdd',pick);
  on('gpSelect',()=>{picked=picked?null:new Set();if(picked)tab='photos';render();});
  on('gpShare',share);on('gpFavSelected',favourite);on('gpDelete',remove);on('gpViewShare',share);on('gpFav',favourite);on('gpEdit',edit);on('gpTrash',remove);on('gpInfoButton',info);on('gpClose',close);
  on('gpRotate',()=>draw(true,false));on('gpMono',()=>draw(false,true));on('gpEditCancel',()=>$('gpEditor').classList.add('hidden'));on('gpSave',save);
  $('gpNav').querySelectorAll('[data-gp-tab]').forEach(b=>b.addEventListener('click',()=>{tab=b.dataset.gpTab;album=null;render();}));
  $('gpSearch').addEventListener('input',e=>{query=e.target.value.trim().toLowerCase();render();});
  $('gpFilter').addEventListener('change',e=>{filter=e.target.value;album=null;tab='photos';render();});
  const view=$('galleryProView'); view.addEventListener('dragover',e=>e.preventDefault()); view.addEventListener('drop',e=>{e.preventDefault();if(e.dataTransfer?.files?.length)drop(e.dataTransfer.files);});
  window.GalleryProApp={
    open(){picked=null;album=null;close();load();},reload:load,
    back(){if(!$('gpEditor').classList.contains('hidden'))$('gpEditor').classList.add('hidden');else if(current)close();else if(picked){picked=null;render();}else if(album){album=null;render();}else return false;return true;}
  };
})();
