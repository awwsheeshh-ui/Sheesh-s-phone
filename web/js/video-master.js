/* Offline Video Master library. No network or advertising. */
(() => {
  'use strict';
  const root = document.getElementById('videoMasterView');
  if (!root) return;
  const native = () => window.Capacitor?.Plugins?.VideoMaster;
  let videos = [], folder = '', tab = 'Folders', query = '', searching = false, sort = 'Title', desc = false, grid = true, panel = '', error = '';
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const icon = (name, size=22) => {
    const paths = {back:'M15 5l-7 7 7 7',search:'M20 20l-5-5 M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0',layout:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',folder:'M2 6h8l2 3h10v12H2z',play:'M8 4l13 8-13 8z',more:'M12 5h.1 M12 12h.1 M12 19h.1',plus:'M12 4v16 M4 12h16',video:'M3 5h18v14H3z M10 9l5 3-5 3z',history:'M12 3a9 9 0 1 1-9 9 M12 7v5l4 2 M2 4v5h5',sort:'M4 6h16 M4 12h11 M4 18h6',close:'M5 5l14 14 M19 5L5 19',list:'M3 5h18 M3 12h18 M3 19h18'};
    return '<svg width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+(paths[name]||paths.video)+'"/></svg>';
  };
  const button = (act, label, glyph) => '<button class="vm-icon" data-vm="'+act+'" aria-label="'+label+'">'+icon(glyph)+'</button>';
  const folderOf = v => { if (v.folder) return String(v.folder).replace(/\/$/, ''); const s = String(v.uri || ''); try { const id = decodeURIComponent(s.split('/').pop()); const path = id.split(':').pop().split('/'); path.pop(); return path.join('/') || 'Videos'; } catch (_) { return 'Videos'; } };
  const nameOf = v => String(v.name || 'Video');
  const bytes = n => n >= 1048576 ? (n/1048576).toFixed(1)+' MB' : Math.max(1,Math.round(n/1024))+' KB';
  const sorted = arr => arr.slice().sort((a,b) => (desc?-1:1)*(sort==='Size' ? a.size-b.size : sort==='Added' ? a.added-b.added : nameOf(a).localeCompare(nameOf(b))));
  const get = async method => { try { if (!native()) throw Error('Android video access is unavailable.'); const r = await native()[method](); videos = r.videos || []; error = ''; } catch(e) { error = e.message || 'Unable to access videos.'; } render(); };
  const tile = v => '<div class="vm-video"><button class="vm-thumb" data-vm="play" data-uri="'+esc(v.uri)+'" aria-label="Play '+esc(nameOf(v))+'">'+icon('play',30)+'</button><div class="vm-vrow"><button class="vm-name" data-vm="play" data-uri="'+esc(v.uri)+'">'+esc(nameOf(v))+'<small>'+bytes(v.size||0)+'</small></button><button class="vm-icon" data-vm="item" data-uri="'+esc(v.uri)+'" aria-label="Video options">'+icon('more',18)+'</button></div></div>';
  function render() {
    const groups = [...new Set(videos.map(folderOf))].sort();
    const matches = sorted(videos.filter(v => (!folder || folderOf(v)===folder) && (!query || nameOf(v).toLowerCase().includes(query.toLowerCase()))));
    let body = '';
    if (tab==='Folders' && !folder && !query) {
      body = '<div class="vm-grid '+(!grid?'vm-list':'')+'">'+groups.map(f => '<button class="vm-folder" data-vm="folder" data-folder="'+esc(f)+'">'+icon('folder',46)+'<span>'+esc(f.split('/').pop())+'</span><small>'+videos.filter(v=>folderOf(v)===f).length+' videos</small></button>').join('')+'</div>';
    } else body = '<div class="vm-grid '+(!grid?'vm-list':'')+'">'+matches.map(tile).join('')+'</div>';
    if (!videos.length) body = '<div class="vm-empty">'+icon('video',48)+'<h3>Your video library</h3><p>Scan device videos or add files to watch offline.</p><button class="vm-primary" data-vm="add">Add videos</button></div>';
    else if (!matches.length) body = '<div class="vm-empty">No videos found.</div>';
    root.innerHTML = '<header class="vm-head">'+button('back','Back','back')+'<strong>'+esc(folder?folder.split('/').pop():tab)+'</strong><span class="vm-spacer"></span>'+button('search','Search','search')+button('layout','View and sort','layout')+button('scan','Scan device videos','video')+'</header>'+
      (searching?'<input class="vm-search" placeholder="Search videos" value="'+esc(query)+'">':'')+
      '<div class="vm-shortcuts"><button data-vm="add">'+icon('plus')+'<small>Add videos</small></button><button data-vm="layout">'+icon('sort')+'<small>View / sort</small></button></div>'+
      '<main class="vm-body">'+body+'</main><button class="vm-fab" data-vm="add" aria-label="Add videos">'+icon('plus',26)+'</button>'+
      '<nav class="vm-nav">'+['Folders','Videos'].map(t=>'<button data-vm="tab" data-tab="'+t+'" class="'+(tab===t?'active':'')+'">'+icon(t==='Folders'?'folder':'video')+'<small>'+t+'</small></button>').join('')+'</nav>'+
      (error?'<p class="vm-error">'+esc(error)+'</p>':'')+ (panel?'<div class="vm-overlay"><div class="vm-dialog">'+panel+'</div></div>':'');
    const input=root.querySelector('.vm-search');
    if(input) input.oninput=()=>{ const pos=input.selectionStart; query=input.value; render(); const n=root.querySelector('.vm-search'); n?.focus(); n?.setSelectionRange(pos,pos); };
  }
  root.addEventListener('click', async e => {
    const b=e.target.closest('[data-vm]'); if(!b) return;
    const a=b.dataset.vm;
    if(a==='add') { await get('add'); return; }
    if(a==='scan') { await get('scan'); return; }
    if(a==='play') { try { await native().play({uri:b.dataset.uri}); } catch(err) { error=err.message; render(); } return; }
    if(a==='folder') { folder=b.dataset.folder; render(); return; }
    if(a==='tab') { tab=b.dataset.tab; folder=''; query=''; searching=false; render(); return; }
    if(a==='search') { searching=true; render(); root.querySelector('.vm-search')?.focus(); return; }
    if(a==='back') { if(!back()) window.SheeshCloseApp?.(); return; }
    if(a==='layout') { panel='<h3>View mode</h3><button data-vm="mode" data-mode="folders">Folders</button><button data-vm="mode" data-mode="videos">Videos</button><h3>Layout</h3><button data-vm="grid">Grid</button><button data-vm="list">List</button><h3>Sort</h3>'+['Title','Added','Size'].map(s=>'<button data-vm="sort" data-sort="'+s+'">'+s+(sort===s?' ✓':'')+'</button>').join('')+'<button data-vm="reverse">'+(desc?'Descending':'Ascending')+'</button><button data-vm="dismiss">Done</button>'; render(); return; }
    if(a==='item') { panel='<h3>Video options</h3><button data-vm="remove" data-uri="'+esc(b.dataset.uri)+'">Remove from library</button><button data-vm="dismiss">Cancel</button>'; render(); return; }
    if(a==='remove') { try { const r=await native().remove({uri:b.dataset.uri}); videos=r.videos||[]; } catch(err) { error=err.message; } }
    if(a==='mode') { tab=b.dataset.mode==='folders'?'Folders':'Videos'; folder=''; }
    if(a==='grid') grid=true;
    if(a==='list') grid=false;
    if(a==='sort') sort=b.dataset.sort;
    if(a==='reverse') desc=!desc;
    panel=''; render();
  });
  function back() { if(panel) panel=''; else if(searching) { searching=false; query=''; } else if(folder) folder=''; else return false; render(); return true; }
  window.VideoMasterApp = { open:()=>get('list'), back };
})();
