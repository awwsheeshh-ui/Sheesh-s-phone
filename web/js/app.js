(() => {
  const tg = window.Telegram?.WebApp;
  try { tg?.ready(); tg?.expand(); } catch (_) {}
  const pages = document.getElementById('pages');
  const dots = [...document.querySelectorAll('.dot')];
  const viewport = document.getElementById('viewport');
  const galleryView = document.getElementById('galleryView');
  const aboutView = document.getElementById('aboutView');
  const galleryGrid = document.getElementById('galleryGrid');
  const galleryStatus = document.getElementById('galleryStatus');
  const galleryCount = document.getElementById('galleryCount');
  let page = 0, startX = 0, startY = 0;
  function showPage(next) {
    page = Math.max(0, Math.min(1, next));
    pages.style.transform = `translateX(-${page * 50}%)`;
    dots.forEach((dot, i) => dot.classList.toggle('active', i === page));
  }
  function openApp(name) {
    galleryView.classList.toggle('hidden', name !== 'gallery');
    aboutView.classList.toggle('hidden', name !== 'about');
    if (name === 'gallery') loadGallery();
    try { tg?.BackButton?.show(); } catch (_) {}
  }
  function closeApp() {
    galleryView.classList.add('hidden'); aboutView.classList.add('hidden');
    try { tg?.BackButton?.hide(); } catch (_) {}
  }
  document.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => openApp(b.dataset.open)));
  document.querySelectorAll('[data-back]').forEach(b => b.addEventListener('click', closeApp));
  document.getElementById('prevPage').addEventListener('click', () => showPage(page - 1));
  document.getElementById('nextPage').addEventListener('click', () => showPage(page + 1));
  dots.forEach(dot => dot.addEventListener('click', () => showPage(Number(dot.dataset.goto))));
  tg?.BackButton?.onClick(closeApp);
  viewport.addEventListener('touchstart', e => { startX=e.changedTouches[0].clientX; startY=e.changedTouches[0].clientY; }, {passive:true});
  viewport.addEventListener('touchend', e => {
    const dx=e.changedTouches[0].clientX-startX, dy=e.changedTouches[0].clientY-startY;
    if(Math.abs(dx)>45 && Math.abs(dx)>Math.abs(dy)*1.2) showPage(page+(dx<0?1:-1));
  }, {passive:true});
  document.getElementById('syncGallery').addEventListener('click', loadGallery);
  function escapeHtml(v){return String(v||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
  function renderGallery(items) {
    galleryCount.textContent=items.length?`${items.length} items`:'Your moments';
    if(!items.length){galleryGrid.innerHTML='<div class="gallery-empty"><span>▧</span><strong>Your gallery starts here</strong><p>Post an image in your storage channel, then tap sync. New posts will appear here.</p></div>';return;}
    galleryGrid.innerHTML=items.map(x=>`<div class="gallery-tile"><img loading="lazy" src="${x.dataUrl}" alt="${escapeHtml(x.caption||'Gallery image')}"><span>${escapeHtml(x.caption||'')}</span></div>`).join('');
  }
  async function loadGallery() {
    const button=document.getElementById('syncGallery'); button.classList.add('busy');
    galleryStatus.textContent='Syncing storage channel…';
    try {
      if(!tg?.initData) throw new Error('Open this mini app inside Telegram to load the gallery.');
      const data=await new Promise((resolve,reject)=>{
        const serverless=tg?.Serverless;
        if(!serverless || typeof serverless.call!=='function') return reject(new Error('Telegram server connection is unavailable. Open Shytphone from its bot.'));
        serverless.call('gallery',{},(err,result)=>{
          if(err) return reject(new Error(err.message||'Gallery could not be loaded.'));
          resolve(result?.result??result);
        });
      });
      if(data?.error) throw new Error(data.error);
      renderGallery(Array.isArray(data.items)?data.items:[]);
      galleryStatus.textContent='Showing the latest indexed images from your storage channel.';
    } catch(error){renderGallery([]);galleryStatus.textContent=error.message||'Could not sync gallery.';}
    finally{button.classList.remove('busy');}
  }
  const now=new Date();
  document.getElementById('clock').textContent=now.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  document.getElementById('topDate').textContent=now.toLocaleDateString([],{weekday:'short',month:'short',day:'numeric'});
  const h=now.getHours();
  document.getElementById('welcomeName').textContent=h<12?'Good morning.':h<18?'Good afternoon.':'Good evening.';
  showPage(0);
})();
