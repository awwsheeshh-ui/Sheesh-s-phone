/* Orbies — pet care, identity, personality and wardrobe UI.
 *
 * Everything persisted here lives inside the single Home profile
 * (`shytphone-rumi-home-profile-v1`), which is already mirrored to the native
 * Android store and covered by the Home-profile backup module. The pet state
 * (`pet`) and the `moments` log are additive, optional fields, so older
 * profiles and older backups keep loading unchanged. */
(() => {
  'use strict';
  const root = document.getElementById('rumiHomeView');
  if (!root || window.RumiHome) return;

  const tgUserId = Number(window.Telegram?.WebApp?.initDataUnsafe?.user?.id) || 0;
  const ACCOUNT_ID = tgUserId > 0 ? String(tgUserId) : 'guest';
  const KEY = (tgUserId > 0 ? 'shytphone:user:' + tgUserId + ':' : 'shytphone:guest:') + 'shytphone-rumi-home-profile-v1';

  /* ------------------------------------------------------------------ data */
  const traits = [
    ['playful', '🎈', 'Playful', 'Teasing, silly and full of energy.'],
    ['sweet', '💗', 'Sweet', 'Gentle, affectionate and caring.'],
    ['chaotic', '🌀', 'Chaotic', 'Unpredictable little troublemaker.'],
    ['sassy', '😼', 'Sassy', 'Witty, cheeky and sarcastic.'],
    ['shy', '🌸', 'Shy', 'Bashful, soft-spoken and adorable.'],
    ['sleepy', '🌙', 'Sleepy', 'Relaxed, lazy and nap-loving.'],
    ['curious', '🔎', 'Curious', 'Observant and endlessly inquisitive.'],
    ['dramatic', '🎭', 'Dramatic', 'Theatrical reactions and big feelings.']
  ];
  const categories = [
    { id: 'headwear', label: 'Hats', items: [['beanie', 'Beanie', '🧢'], ['cap', 'Cap', '🧢'], ['bucket', 'Bucket hat', '👒']] },
    { id: 'glasses', label: 'Glasses', items: [['round', 'Round', '👓'], ['square', 'Square', '🕶️'], ['shades', 'Sunglasses', '😎']] },
    { id: 'neck', label: 'Neck', items: [['scarf', 'Scarf', '🧣'], ['bow', 'Bow', '🎀'], ['bandana', 'Bandana', '🔻']] },
    { id: 'outfit', label: 'Outfits', items: [['hoodie', 'Hoodie', '🧥'], ['sweater', 'Sweater', '🧶'], ['dress', 'Dress', '👗'], ['pajamas', 'Pajamas', '🌙']] },
    { id: 'headphones', label: 'Audio', items: [['headphones', 'Headphones', '🎧'], ['gaming', 'Gaming set', '🎮']] },
    { id: 'hairpin', label: 'Hairpins', items: [['clip', 'Hair clip', '📎'], ['ribbon', 'Ribbon', '🎀'], ['star', 'Star pin', '⭐']] }
  ];
  const wardrobeCatalogs = {
    rumi: categories,
    blue: [
      { id: 'headwear', label: 'Headwear', items: [['bubble-hood', 'Bubble hood', '🫧'], ['comet-cap', 'Comet cap', '🚀'], ['cloud-crown', 'Cloud crown', '☁️']] },
      { id: 'glasses', label: 'Visors', items: [['starlight-visor', 'Starlight visor', '🛡️'], ['pixel-shades', 'Pixel shades', '🕶️']] },
      { id: 'neck', label: 'Neckwear', items: [['orbit-scarf', 'Orbit scarf', '🪐'], ['lightning-bib', 'Lightning bib', '⚡']] },
      { id: 'outfit', label: 'Shells', items: [['aqua-shell', 'Aqua shell', '💧'], ['cosmic-shell', 'Cosmic shell', '🌌'], ['holo-shell', 'Holo shell', '✨']] },
      { id: 'headphones', label: 'Extras', items: [['starbuds', 'Star buds', '🎧'], ['comet-pack', 'Comet pack', '☄️']] }
    ],
    grey: [
      { id: 'headwear', label: 'Headwear', items: [['moon-beret', 'Moon beret', '🌙'], ['fog-cap', 'Fog cap', '☁️'], ['crystal-halo', 'Crystal halo', '💎']] },
      { id: 'glasses', label: 'Eyewear', items: [['frost-goggles', 'Frost goggles', '🥽'], ['silver-monocle', 'Silver monocle', '🔘']] },
      { id: 'neck', label: 'Neckwear', items: [['comet-collar', 'Comet collar', '☄️'], ['mist-bow', 'Mist bow', '🎀']] },
      { id: 'outfit', label: 'Capes', items: [['mist-cape', 'Mist cape', '🌫️'], ['meteor-cape', 'Meteor cape', '🌠'], ['aurora-cape', 'Aurora cape', '🌈']] },
      { id: 'headphones', label: 'Extras', items: [['moon-bell', 'Moon bell', '🔔'], ['orbit-satchel', 'Orbit satchel', '🪐']] }
    ]
  };
  const orbieIds = ['rumi', 'blue', 'grey'];
  const activeOrbie = () => orbieIds.includes(window.SheeshMascot?.active?.()) ? window.SheeshMascot.active() : 'rumi';
  const catalogFor = id => wardrobeCatalogs[id] || wardrobeCatalogs.rumi;
  const wardrobeFor = (id = activeOrbie()) => profile.wardrobes[id];
  const looksFor = (id = activeOrbie()) => profile.savedLooks[id];
  const INTENSITY = ['', 'Gentle', 'Soft', 'Balanced', 'Expressive', 'Full chaos'];
  const MAX_OUTFITS = 20;
  const MAX_MOMENTS = 10;

  const snacks = [
    { id: 'berry', icon: '🍓', name: 'Strawberry', full: 18, happy: 6, energy: 0, xp: 2 },
    { id: 'rice', icon: '🍙', name: 'Rice ball', full: 32, happy: 2, energy: 4, xp: 2 },
    { id: 'cake', icon: '🍰', name: 'Cake slice', full: 14, happy: 18, energy: 0, xp: 3 },
    { id: 'milk', icon: '🥛', name: 'Warm milk', full: 10, happy: 4, energy: 14, xp: 2 }
  ];
  const gifts = [
    { icon: '✨', name: 'a shiny button', happy: 16, full: 0, energy: 0 },
    { icon: '🍰', name: 'a tiny cake', happy: 8, full: 24, energy: 0 },
    { icon: '🧶', name: 'a warm blanket', happy: 10, full: 0, energy: 18 },
    { icon: '🌸', name: 'a pressed flower', happy: 20, full: 0, energy: 0 },
    { icon: '⭐', name: 'a lucky star', happy: 14, full: 6, energy: 10 }
  ];

  /* Dialogue. `{u}` becomes ", <your name>" only when Rumi may use it. */
  const LINES = {
    playful: {
      pet: ['Hehe, again again!', 'Boop! Now it’s your turn{u}!'],
      feed: ['Nom nom — race you to the next one!', 'Snack time is the best time!'],
      play: ['Catch me if you can{u}!', 'Wheee! Again, again!'],
      sleep: ['Fiiine… five minutes. No peeking!'],
      wake: ['Good morning! What are we breaking today?'],
      gift: ['Ooh, a present{u}! Open it, open it!']
    },
    sweet: {
      pet: ['That feels so nice, thank you{u} ♡', 'You’re so gentle with me.'],
      feed: ['This is lovely, thank you for taking care of me{u}.', 'Mmm, you always know what I need.'],
      play: ['Playing with you is my favourite thing{u}.', 'I’m so happy right now ♡'],
      sleep: ['Good night{u}. Stay close, okay?'],
      wake: ['Hi{u}! I dreamt about you.'],
      gift: ['For me{u}? You’re too kind ♡']
    },
    chaotic: {
      pet: ['PET ACCEPTED. Chaos levels dropping… ish.', 'Do that again or I’ll steal your socks.'],
      feed: ['I will eat this and then THE WALLS.', 'Snacks! Dinner! Both! Neither!'],
      play: ['I have no idea what we’re doing but YES.', 'Zoomies activated!'],
      sleep: ['Sleeping is just chaos with the lights off.'],
      wake: ['I’m awake! Did I miss anything? Probably not.'],
      gift: ['A gift?! I’ll hide it somewhere I’ll forget.']
    },
    sassy: {
      pet: ['Finally. Took you long enough{u}.', 'Fine, you may continue.'],
      feed: ['Hmm. Acceptable. I’ve had better.', 'About time you fed me{u}.'],
      play: ['You’re lucky I’m in a good mood{u}.', 'Try to keep up, okay?'],
      sleep: ['I’m not tired, I’m just resting my eyes. Dramatically.'],
      wake: ['Oh, you’re back. How nice.'],
      gift: ['Hm. Not bad{u}. Not bad at all.']
    },
    shy: {
      pet: ['Ah— t-thank you…', '*blushes* …that’s nice.'],
      feed: ['Um… thank you for the food{u}.', 'I’ll… eat it quietly, okay?'],
      play: ['Ehehe… that was fun, actually.', 'C-can we do that again?'],
      sleep: ['Good night… please don’t go far.'],
      wake: ['Oh! H-hi{u}…'],
      gift: ['For… me? Really? Thank you…']
    },
    sleepy: {
      pet: ['Mmm… don’t stop… zzz…', 'So cozy… ten more minutes…'],
      feed: ['Yum… chewing… sleeping… chewing…', 'Food, then nap. Perfect plan.'],
      play: ['Okay… but slowly{u}.', 'A tiny game… then a tiny nap.'],
      sleep: ['Finally. Wake me for snacks.'],
      wake: ['Is it morning already…?'],
      gift: ['A blanket would’ve been better, but thanks…']
    },
    curious: {
      pet: ['Interesting! Why does that feel so good?', 'Ooh, your hands are warm. Hmm.'],
      feed: ['What’s in this? It’s delicious!', 'I’m analysing the flavour… 10/10.'],
      play: ['What if we try it a different way{u}?', 'Let’s see what happens!'],
      sleep: ['I wonder what I’ll dream about…'],
      wake: ['Hi{u}! Did anything interesting happen?'],
      gift: ['What is it?! Where did you find it?!']
    },
    dramatic: {
      pet: ['Oh, the tenderness! I may faint{u}.', 'At last, someone understands me.'],
      feed: ['I was FADING AWAY! You saved my life{u}!', 'Behold — the most magnificent snack!'],
      play: ['This is the best day of my entire life!', 'The stage is ours{u}!'],
      sleep: ['Farewell, cruel world… until morning.'],
      wake: ['I live again! The world is mine!'],
      gift: ['A GIFT?! I shall treasure it forever{u}!']
    }
  };
  const GENERIC = {
    pet: ['That feels nice{u}.'],
    feed: ['Thank you for the snack{u}!'],
    play: ['That was fun{u}!'],
    sleep: ['Good night{u}.'],
    wake: ['Good morning{u}!'],
    gift: ['A gift for me{u}? Thank you!'],
    full: ['I’m stuffed! Maybe later{u}.', 'No more food, I might pop!'],
    tired: ['I’m too sleepy to play right now…', 'Can we nap first{u}?'],
    asleep: ['Shh… she’s sleeping. 💤'],
    greetMorning: ['Good morning{u}!'],
    greetDay: ['Hewwooo{u}!'],
    greetEvening: ['Good evening{u}.'],
    greetNight: ['It’s late{u}… are you okay?'],
    hungry: ['My tummy is rumbling…'],
    lonely: ['I missed you…']
  };

  /* ---------------------------------------------------------------- helpers */
  const $ = s => root.querySelector(s);
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const safe = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
  const pad = n => String(n).padStart(2, '0');
  const dayKey = (d = new Date()) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const yesterdayKey = () => { const d = new Date(); d.setDate(d.getDate() - 1); return dayKey(d); };
  const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
  const pickOne = list => list[Math.floor(Math.random() * list.length)];

  /* ------------------------------------------------------------ pet model */
  function defaultPet(now = Date.now()) {
    return { fullness: 80, happy: 80, energy: 85, bond: 0, updatedAt: now, sleeping: false, streak: 0, lastCareDay: '', lastGiftDay: '', cares: 0 };
  }
  function normalizePet(value) {
    const s = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const base = defaultPet();
    const now = Date.now();
    const updatedAt = num(s.updatedAt, now);
    return {
      fullness: clamp(Math.round(num(s.fullness, base.fullness)), 0, 100),
      happy: clamp(Math.round(num(s.happy, base.happy)), 0, 100),
      energy: clamp(Math.round(num(s.energy, base.energy)), 0, 100),
      bond: clamp(Math.round(num(s.bond, 0)), 0, 100000),
      updatedAt: updatedAt > 0 && updatedAt <= now + 60000 ? updatedAt : now,
      sleeping: s.sleeping === true,
      streak: clamp(Math.round(num(s.streak, 0)), 0, 99999),
      lastCareDay: DAY_RE.test(s.lastCareDay) ? s.lastCareDay : '',
      lastGiftDay: DAY_RE.test(s.lastGiftDay) ? s.lastGiftDay : '',
      cares: clamp(Math.round(num(s.cares, 0)), 0, 1000000)
    };
  }
  /** Needs drift with real time: the pet is projected, never ticked by a timer. */
  function projectPet(pet, now = Date.now()) {
    const hours = clamp((now - pet.updatedAt) / 3600000, 0, 72);
    const next = { ...pet, updatedAt: now };
    if (hours <= 0) return next;
    if (pet.sleeping) {
      const energy = pet.energy + 14 * hours;
      next.fullness = pet.fullness - 2 * hours;
      next.happy = pet.happy - 0.5 * hours;
      if (energy >= 100) { next.energy = 100; next.sleeping = false; } else next.energy = energy;
    } else {
      next.fullness = pet.fullness - 4 * hours;
      next.happy = pet.happy - 3 * hours - (pet.fullness < 20 ? 3 * hours : 0);
      next.energy = pet.energy - 2 * hours;
    }
    for (const k of ['fullness', 'happy', 'energy']) next[k] = clamp(Math.round(next[k]), 0, 100);
    return next;
  }
  function levelInfo(xp) {
    let level = 1, need = 20, left = Math.max(0, xp);
    while (left >= need && level < 99) { left -= need; level++; need = 20 + (level - 1) * 10; }
    const titles = ['New friends', 'Buddies', 'Besties', 'Partners in crime', 'Soulmates', 'Inseparable'];
    return { level, into: left, need, title: titles[Math.min(titles.length - 1, Math.floor((level - 1) / 2))] };
  }
  function moodOf(pet) {
    if (pet.sleeping) return { id: 'sleeping', icon: '💤', label: 'Sleeping' };
    if (pet.fullness < 20) return { id: 'hungry', icon: '🍽️', label: 'Hungry' };
    if (pet.energy < 20) return { id: 'tired', icon: '🥱', label: 'Sleepy' };
    if (pet.happy < 25) return { id: 'lonely', icon: '🥺', label: 'Lonely' };
    const avg = (pet.fullness + pet.happy + pet.energy) / 3;
    if (avg >= 80) return { id: 'glowing', icon: '✨', label: 'Glowing' };
    if (avg >= 55) return { id: 'content', icon: '😊', label: 'Content' };
    return { id: 'meh', icon: '😐', label: 'Okay' };
  }
  function timeOfDay(date = new Date()) {
    const h = date.getHours();
    if (h >= 5 && h < 11) return { id: 'dawn', label: 'GOOD MORNING', greet: 'greetMorning' };
    if (h >= 11 && h < 17) return { id: 'day', label: 'GOOD AFTERNOON', greet: 'greetDay' };
    if (h >= 17 && h < 21) return { id: 'dusk', label: 'GOOD EVENING', greet: 'greetEvening' };
    return { id: 'night', label: 'LATE NIGHT', greet: 'greetNight' };
  }
  function ago(t) {
    const m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 1) return 'just now';
    if (m < 60) return m + ' min ago';
    const h = Math.round(m / 60);
    if (h < 24) return h + ' h ago';
    const d = Math.round(h / 24);
    return d === 1 ? 'yesterday' : d + ' days ago';
  }

  /* ------------------------------------------------------------- profile */
  const defaults = () => ({ version: 1, rumiName: 'Rumi', userName: '', useUserName: true, personalities: ['playful', 'sweet'], intensity: 3, wardrobe: {}, outfits: [], wardrobes: { rumi: {}, blue: {}, grey: {} }, savedLooks: { rumi: [], blue: [], grey: [] }, pet: defaultPet(), moments: [] });
  function normalizeWardrobe(value, orbie = 'rumi') {
    const source = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const clean = {};
    catalogFor(orbie).forEach(c => { if (c.items.some(item => item[0] === source[c.id])) clean[c.id] = source[c.id]; });
    return clean;
  }
  function normalizeMoments(value) {
    if (!Array.isArray(value)) return [];
    return value
      .filter(m => m && typeof m === 'object' && typeof m.text === 'string' && Number.isFinite(Number(m.t)))
      .slice(0, MAX_MOMENTS)
      .map(m => ({ t: Number(m.t), icon: String(m.icon || '✦').slice(0, 4), text: m.text.slice(0, 90) }));
  }
  function normalizeProfile(value) {
    const source = value && typeof value === 'object' ? value : {};
    const base = { ...defaults(), ...source };
    base.rumiName = String(base.rumiName || 'Rumi').trim().slice(0, 24) || 'Rumi';
    base.userName = String(base.userName || '').trim().slice(0, 32);
    base.useUserName = base.useUserName !== false;
    base.personalities = Array.isArray(base.personalities) ? [...new Set(base.personalities.filter(id => traits.some(t => t[0] === id)))] : ['playful', 'sweet'];
    base.intensity = clamp(Number(base.intensity) || 3, 1, 5);
    const sourceWardrobes = source.wardrobes && typeof source.wardrobes === 'object' ? source.wardrobes : {};
    const sourceLooks = source.savedLooks && typeof source.savedLooks === 'object' ? source.savedLooks : {};
    base.wardrobes = {};
    base.savedLooks = {};
    orbieIds.forEach(id => {
      const legacyWardrobe = id === 'rumi' ? source.wardrobe : null;
      const rawWardrobe = Object.prototype.hasOwnProperty.call(sourceWardrobes, id) ? sourceWardrobes[id] : legacyWardrobe;
      base.wardrobes[id] = normalizeWardrobe(rawWardrobe, id);
      const rawLooks = Object.prototype.hasOwnProperty.call(sourceLooks, id) ? sourceLooks[id] : (id === 'rumi' ? source.outfits : []);
      base.savedLooks[id] = Array.isArray(rawLooks)
        ? rawLooks.filter(o => o && typeof o === 'object' && typeof o.name === 'string' && o.wardrobe && typeof o.wardrobe === 'object').slice(0, MAX_OUTFITS).map(o => ({ name: o.name.slice(0, 32), wardrobe: normalizeWardrobe(o.wardrobe, id) }))
        : [];
    });
    // Keep the original Rumi-only fields readable for older app versions and backups.
    base.wardrobe = { ...base.wardrobes.rumi };
    base.outfits = base.savedLooks.rumi.map(o => ({ name: o.name, wardrobe: { ...o.wardrobe } }));
    base.pet = normalizePet(source.pet);
    base.moments = normalizeMoments(source.moments);
    return base;
  }
  function load() {
    try { return normalizeProfile(JSON.parse(localStorage.getItem(KEY) || 'null') || defaults()); } catch (_) { return defaults(); }
  }
  let profile = load();
  let activeCategory = 'headwear';
  let draft = { traits: [...profile.personalities] };
  let snackOpen = false;
  let bubbleTimer = 0;

  function saveBrowserProfile(value) { try { localStorage.setItem(KEY, JSON.stringify(value)); } catch (_) {} }
  /** Write to browser + native stores without touching the companion or the UI. */
  function persist() {
    profile.wardrobe = { ...profile.wardrobes.rumi };
    profile.outfits = profile.savedLooks.rumi.map(o => ({ name: o.name, wardrobe: { ...o.wardrobe } }));
    profile = normalizeProfile(profile);
    saveBrowserProfile(profile);
    try { window.SheeshPlatform?.rumiOverlay?.saveHomeProfile?.(profile, ACCOUNT_ID)?.catch?.(() => {}); } catch (_) {}
  }
  function save() {
    persist();
    applyToCompanion();
    renderHome();
    renderTraits();
    renderWardrobe();
    renderOutfits();
  }

  async function reconcileStartup() {
    const native = window.SheeshPlatform?.rumiOverlay;
    if (!native || typeof native.getHomeProfile !== 'function') return 'plugin-missing';
    let result;
    try { result = await native.getHomeProfile(ACCOUNT_ID); } catch (_) { return 'native-read-failed'; }
    if (!result || typeof result !== 'object' || Array.isArray(result)) return 'native-read-invalid';
    const status = typeof result.status === 'string' ? result.status : null;
    const nativeProfile = status ? result.profile : result;
    const empty = status === 'empty' || (!status && Object.keys(result).length === 0);
    if (empty) {
      try { const saved = await native.saveHomeProfile?.(profile, ACCOUNT_ID); return saved?.ok === false ? 'native-write-failed' : 'browser-seeded'; } catch (_) { return 'native-write-failed'; }
    }
    if (status === 'owned' || (!status && nativeProfile?.ownerAccountId === ACCOUNT_ID)) {
      if (!nativeProfile || typeof nativeProfile !== 'object' || Array.isArray(nativeProfile) || nativeProfile.ownerAccountId !== ACCOUNT_ID) return 'native-profile-invalid';
      profile = normalizeProfile(nativeProfile);
      draft = { traits: [...profile.personalities] };
      saveBrowserProfile(profile);
      applyToCompanion();
      renderAll();
      return 'native-restored';
    }
    // Mismatched, unbound legacy, or malformed native state is intentionally not
    // copied into this account and is never overwritten by local defaults at startup.
    return status || 'native-profile-unbound';
  }

  /* ------------------------------------------------------------- dialogue */
  function formatLine(text, { forPreview = false } = {}) {
    const user = (forPreview ? ($('#rhUserName')?.value.trim() || '') : profile.userName.trim());
    const allowed = forPreview ? $('#rhUseUserName')?.checked !== false : profile.useUserName;
    const intensity = forPreview ? clamp(Number($('#rhPersonalityIntensity')?.value) || 3, 1, 5) : profile.intensity;
    let out = text.replace(/\{u\}/g, user && allowed ? ', ' + user : '');
    if (intensity <= 2) out = out.replace(/!+/g, '.');
    else if (intensity >= 4 && !/[✨💗♡]/.test(out)) out += pickOne([' ✨', ' 💗']);
    return out;
  }
  function pickLine(kind, ids, opts) {
    const chosen = (ids && ids.length ? ids : ['sweet']).filter(id => LINES[id]?.[kind]);
    const pool = chosen.flatMap(id => LINES[id][kind]);
    const list = pool.length && (kind in LINES.sweet) ? pool : GENERIC[kind] || GENERIC.pet;
    return formatLine(pickOne(list), opts);
  }
  const say = (text, ms = 4600) => {
    const el = $('#rhBubble');
    if (!el) return;
    el.textContent = text;
    el.classList.add('is-on');
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => el.classList.remove('is-on'), ms);
  };

  /* ---------------------------------------------------------------- render */
  const selectedNames = () => traits.filter(t => profile.personalities.includes(t[0])).map(t => t[2]);
  const currentPet = () => projectPet(profile.pet);

  function describeLook(wardrobe, catalog = catalogFor()) {
    const parts = [];
    catalog.forEach(c => { const it = c.items.find(i => i[0] === wardrobe[c.id]); if (it) parts.push(it[1]); });
    return parts;
  }
  function accessorySvg(orbie = activeOrbie()) {
    const wardrobe = wardrobeFor(orbie);
    if (orbie === 'rumi') return window.RumiWardrobeArt?.svg?.(wardrobe) || '';
    const color = orbie === 'blue' ? '#78c9ff' : '#bec8da';
    const accent = orbie === 'blue' ? '#375f9e' : '#586477';
    let svg = '';
    const hat = wardrobe.headwear || '';
    if (hat === 'bubble-hood') svg += '<path d="M45 80Q48 30 100 30Q152 30 155 80" fill="none" stroke="#a8eaff" stroke-width="13"/><circle cx="56" cy="43" r="8" fill="#fff" opacity=".8"/><circle cx="143" cy="42" r="7" fill="#fff" opacity=".7"/>';
    if (hat === 'comet-cap' || hat === 'fog-cap') svg += '<path d="M50 72Q58 35 104 38Q137 39 150 67L103 73Z" fill="' + color + '" stroke="' + accent + '" stroke-width="4"/><path d="M100 68Q143 60 163 76Q133 88 104 78Z" fill="' + accent + '"/>';
    if (hat === 'cloud-crown' || hat === 'crystal-halo') svg += '<path d="M58 56Q60 39 76 48Q83 26 100 47Q118 24 126 49Q146 39 145 61Z" fill="' + color + '" stroke="' + accent + '" stroke-width="3"/>';
    if (hat === 'moon-beret') svg += '<ellipse cx="98" cy="43" rx="44" ry="15" fill="#c5b8f2" stroke="' + accent + '" stroke-width="3"/><path d="M128 35a9 9 0 1 0 12 12 10 10 0 0 1-12-12" fill="#fff1a8"/>';
    if (wardrobe.glasses) svg += '<g fill="none" stroke="' + accent + '" stroke-width="5"><rect x="54" y="89" width="37" height="27" rx="10"/><rect x="109" y="89" width="37" height="27" rx="10"/><path d="M91 98q9-7 18 0"/></g>';
    if (wardrobe.neck) svg += '<path d="M67 145Q100 160 133 145L126 163Q100 176 74 163Z" fill="' + color + '" stroke="' + accent + '" stroke-width="3"/><circle cx="100" cy="158" r="7" fill="#fff"/>';
    if (wardrobe.outfit) svg += '<path d="M49 130Q100 111 151 130L158 169Q100 186 42 169Z" fill="' + color + '" fill-opacity=".86" stroke="' + accent + '" stroke-width="3"/><path d="M66 145Q100 157 134 145" fill="none" stroke="#fff" stroke-width="3" opacity=".8"/>';
    if (wardrobe.headphones) svg += '<path d="M45 100V82Q45 43 100 43Q155 43 155 82V100" fill="none" stroke="' + accent + '" stroke-width="8"/><rect x="38" y="91" width="18" height="29" rx="8" fill="' + color + '"/><rect x="144" y="91" width="18" height="29" rx="8" fill="' + color + '"/>';
    return svg;
  }
  function renderCharacter(el) {
    if (!el) return;
    // A selected jelly mascot paints its own live preview; Rumi's art is never drawn at the same time.
    const orbie = activeOrbie();
    if (orbie !== 'rumi' && window.SheeshMascot?.paint(el, { wardrobeSvg: accessorySvg(orbie) })) return;
    window.SheeshMascot?.release?.(el);
    const art = window.ShytCompanionArt?.svg?.() || '<div class="rh-fallback">♡</div>';
    el.innerHTML = art;
    const layer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    layer.setAttribute('viewBox', '0 0 200 200');
    layer.setAttribute('class', 'rh-accessory-layer');
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = accessorySvg('rumi');
    el.appendChild(layer);
  }
  function renderMeters() {
    const pet = currentPet();
    const info = levelInfo(pet.bond);
    const rows = [
      ['fullness', '🍓', 'Fullness', pet.fullness, pet.fullness + '%'],
      ['happy', '💗', 'Happiness', pet.happy, pet.happy + '%'],
      ['energy', '⚡', 'Energy', pet.energy, pet.energy + '%'],
      ['bond', '✦', 'Bond · Lv ' + info.level + ' ' + info.title, Math.round((info.into / info.need) * 100), info.into + ' / ' + info.need + ' xp']
    ];
    const box = $('#rhMeters');
    if (box) {
      box.innerHTML = rows.map(r => '<div class="rh-meter rh-meter-' + r[0] + (r[0] !== 'bond' && r[3] < 25 ? ' is-low' : '') + '"><span class="rh-meter-ico" aria-hidden="true">' + r[1] + '</span><div class="rh-meter-body"><div class="rh-meter-top"><b>' + safe(r[2]) + '</b><span>' + safe(r[4]) + '</span></div><div class="rh-bar" role="progressbar" aria-label="' + safe(r[2]) + '" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + r[3] + '"><i style="width:' + r[3] + '%"></i></div></div></div>').join('');
    }
    const mood = moodOf(pet);
    const set = (sel, text) => { const el = $(sel); if (el) el.textContent = text; };
    set('#rhMoodPill', mood.icon + ' ' + mood.label);
    set('#rhStatusChip', mood.label);
    set('#rhLevelPill', 'Lv ' + info.level);
    const scene = $('#rhScene');
    if (scene) { scene.dataset.sleeping = String(pet.sleeping); scene.dataset.mood = mood.id; }
    const sleepBtn = $('[data-rh-action="sleep"]');
    if (sleepBtn) {
      sleepBtn.querySelector('span').textContent = pet.sleeping ? '☀️' : '🌙';
      sleepBtn.querySelector('b').textContent = pet.sleeping ? 'Wake' : 'Sleep';
      sleepBtn.setAttribute('aria-pressed', String(pet.sleeping));
    }
    // streak only counts while it is still alive (cared for today or yesterday)
    const alive = pet.lastCareDay === dayKey() || pet.lastCareDay === yesterdayKey();
    const streak = alive ? pet.streak : 0;
    set('#rhStreakNum', String(streak));
    set('#rhStreakNote', pet.lastCareDay === dayKey() ? 'Cared for today ✓' : streak ? 'Care for her today to keep it!' : 'Care for her today to start one.');
    const giftBtn = $('#rhGiftBtn');
    const claimed = pet.lastGiftDay === dayKey();
    if (giftBtn) giftBtn.classList.toggle('is-claimed', claimed);
    set('#rhGiftTitle', claimed ? 'Gift opened' : 'Daily gift');
    set('#rhGiftNote', claimed ? 'Come back tomorrow' : 'Tap to open');
  }
  function renderMoments() {
    const list = $('#rhMoments');
    if (!list) return;
    const clear = $('#rhClearMoments');
    if (clear) clear.hidden = !profile.moments.length;
    list.innerHTML = profile.moments.length
      ? profile.moments.map(m => '<li><span class="rh-moment-ico" aria-hidden="true">' + safe(m.icon) + '</span><span class="rh-moment-text">' + safe(m.text) + '</span><time>' + safe(ago(m.t)) + '</time></li>').join('')
      : '<li class="rh-moment-empty">Nothing yet. Pet, feed or play with her to make a memory.</li>';
  }
  function renderSnacks() {
    const tray = $('#rhSnackTray');
    if (!tray) return;
    tray.hidden = !snackOpen;
    const feedBtn = $('[data-rh-action="feed"]');
    if (feedBtn) feedBtn.setAttribute('aria-expanded', String(snackOpen));
    if (!snackOpen) return;
    tray.innerHTML = snacks.map(s => '<button type="button" data-snack="' + s.id + '"><span aria-hidden="true">' + s.icon + '</span><b>' + safe(s.name) + '</b><small>+' + s.full + ' full' + (s.happy ? ' · +' + s.happy + ' ♡' : '') + (s.energy ? ' · +' + s.energy + ' ⚡' : '') + '</small></button>').join('');
    tray.querySelectorAll('[data-snack]').forEach(b => { b.onclick = () => act('feed', b.dataset.snack); });
  }
  function renderHome() {
    const name = profile.rumiName || 'Rumi';
    const user = profile.userName.trim();
    const tod = timeOfDay();
    const set = (sel, text) => { const el = $(sel); if (el) el.textContent = text; };
    const mascot = activeOrbie();
    const jelly = mascot !== 'rumi';
    const mascotName = mascot === 'grey' ? 'GREY' : mascot === 'blue' ? 'BLUE' : name;
    set('#rhHeroName', jelly ? mascotName : name);
    set('#rhHeroPersonality', jelly ? 'Bouncy · Curious · Easily startled' : (selectedNames().slice(0, 3).join(' · ') || 'Finding her vibe'));
    set('#rhGreeting', jelly ? 'Boing! Hi' + (user && profile.useUserName ? ', ' + user : '') + '! 💙' : 'Hewwooo' + (user && profile.useUserName ? ', ' + user : '') + '! 💗');
    set('#rhSubGreeting', jelly ? "I'm " + mascotName + "! …is this where the humans keep their pictures?" : 'Welcome to ' + name + "'s little corner.");
    set('#rhTodLabel', tod.label);
    set('#rhHeaderEyebrow', jelly ? mascotName + "'S LITTLE CORNER" : name.toUpperCase() + "'S LITTLE CORNER");
    const scene = $('#rhScene');
    if (scene) scene.dataset.tod = tod.id;
    const look = describeLook(wardrobeFor(), catalogFor());
    set('#rhLookSummary', look.length ? look.join(' · ') : 'Everyday ' + name);
    renderMeters();
    renderMoments();
    renderSnacks();
  }

  /* Personality page works on a draft so an accidental tap never changes her. */
  function draftIsDirty() {
    const same = draft.traits.length === profile.personalities.length && draft.traits.every(id => profile.personalities.includes(id));
    return !(same
      && ($('#rhRumiName')?.value.trim() || 'Rumi') === profile.rumiName
      && ($('#rhUserName')?.value.trim() || '') === profile.userName
      && $('#rhUseUserName')?.checked === profile.useUserName
      && (Number($('#rhPersonalityIntensity')?.value) || 3) === profile.intensity);
  }
  function renderVoice(shuffle = true) {
    const el = $('#rhVoiceLine');
    if (!el) return;
    const kinds = ['pet', 'feed', 'play', 'gift'];
    el.textContent = '“' + pickLine(pickOne(kinds), draft.traits, { forPreview: true }) + '”';
    if (shuffle) el.classList.remove('is-pop'), void el.offsetWidth, el.classList.add('is-pop');
  }
  function renderDirty() {
    const dirty = draftIsDirty();
    const btn = $('#rhDiscardPersonality');
    if (btn) btn.disabled = !dirty;
    const save = $('#rhSavePersonality');
    if (save) save.classList.toggle('has-changes', dirty);
  }
  function syncPersonalityInputs() {
    $('#rhRumiName').value = profile.rumiName;
    $('#rhUserName').value = profile.userName;
    $('#rhUseUserName').checked = profile.useUserName;
    $('#rhPersonalityIntensity').value = String(profile.intensity);
    $('#rhIntensityValue').textContent = INTENSITY[profile.intensity] || 'Balanced';
  }
  function renderTraits({ resetInputs = false } = {}) {
    const grid = $('#rhTraitGrid');
    if (!grid) return;
    grid.innerHTML = traits.map(t => {
      const on = draft.traits.includes(t[0]);
      return '<button type="button" class="rh-trait ' + (on ? 'is-selected' : '') + '" data-trait="' + t[0] + '" aria-pressed="' + on + '"><span aria-hidden="true">' + t[1] + '</span><span><b>' + t[2] + '</b><small>' + t[3] + '</small></span></button>';
    }).join('');
    grid.querySelectorAll('[data-trait]').forEach(btn => {
      btn.onclick = () => {
        const id = btn.dataset.trait;
        draft.traits = draft.traits.includes(id) ? draft.traits.filter(x => x !== id) : [...draft.traits, id];
        renderTraits();
        renderVoice();
      };
    });
    if (resetInputs) syncPersonalityInputs();
    const count = $('#rhTraitCount');
    if (count) count.textContent = draft.traits.length ? draft.traits.length + ' trait' + (draft.traits.length === 1 ? '' : 's') + ' picked' : 'No traits picked — she’ll stay her neutral self.';
    renderDirty();
  }

  function renderWardrobe() {
    const orbie = activeOrbie(), wardrobe = wardrobeFor(orbie), catalog = catalogFor(orbie), looks = looksFor(orbie);
    const id = $('#rhWardrobeOrbie'); if (id) id.textContent = orbie === 'rumi' ? profile.rumiName : orbie.toUpperCase();
    renderCharacter($('#rhWardrobeCharacter'));
    const cat = $('#rhWardrobeCategories'), items = $('#rhWardrobeItems');
    if (!cat || !items) return;
    if (!catalog.some(c => c.id === activeCategory)) activeCategory = catalog[0].id;
    cat.innerHTML = catalog.map(c => '<button type="button" data-category="' + c.id + '" class="' + (activeCategory === c.id ? 'is-active' : '') + '" aria-pressed="' + (activeCategory === c.id) + '">' + c.label + (wardrobe[c.id] ? '<i aria-hidden="true"></i>' : '') + '</button>').join('');
    cat.querySelectorAll('[data-category]').forEach(b => { b.onclick = () => { activeCategory = b.dataset.category; renderWardrobe(); }; });
    const current = catalog.find(c => c.id === activeCategory);
    const query = ($('#rhWardrobeSearch')?.value || '').trim().toLocaleLowerCase();
    const results = query
      ? catalog.flatMap(c => c.items.filter(it => (it[1] + ' ' + c.label).toLocaleLowerCase().includes(query)).map(it => ({ category: c, item: it })))
      : current.items.map(item => ({ category: current, item }));
    const none = query ? '' : '<button type="button" class="rh-item ' + (!wardrobe[activeCategory] ? 'is-selected' : '') + '" data-category="' + activeCategory + '" data-item=""><span aria-hidden="true">✕</span><b>None</b></button>';
    items.innerHTML = none + (results.length ? results.map(({ category, item: it }) => '<button type="button" class="rh-item ' + (wardrobe[category.id] === it[0] ? 'is-selected' : '') + '" data-category="' + category.id + '" data-item="' + it[0] + '"><span aria-hidden="true">' + it[2] + '</span><b>' + safe(it[1]) + '</b>' + (query ? '<small>' + safe(category.label) + '</small>' : '') + '</button>').join('') : '<p class="rh-empty-search">No pieces match “' + safe(query) + '”.</p>');
    items.querySelectorAll('[data-item]').forEach(b => {
      b.onclick = () => { const category = b.dataset.category || activeCategory; activeCategory = category; if (b.dataset.item) wardrobe[category] = b.dataset.item; else delete wardrobe[category]; save(); };
    });
    const worn = describeLook(wardrobe, catalog);
    const saved = looks.find(o => sameLook(o.wardrobe, wardrobe) && worn.length);
    const lookName = $('#rhWardrobeLookName');
    if (lookName) lookName.textContent = saved ? saved.name : worn.length ? worn.length + ' item' + (worn.length === 1 ? '' : 's') + ' selected' : 'Everyday ' + (orbie === 'rumi' ? profile.rumiName : orbie.toUpperCase());
    const wornBox = $('#rhWorn');
    if (wornBox) wornBox.innerHTML = worn.length ? worn.map(w => '<span class="rh-chip">' + safe(w) + '</span>').join('') : '<span class="rh-muted">Nothing on yet — pick a piece below.</span>';
    renderCharacter($('#rhHomeCharacter'));
    window.ShytphoneCompanion?.setWardrobeOverlay?.('<svg viewBox="0 0 200 200" class="sc-wardrobe-overlay" aria-hidden="true">' + accessorySvg('rumi') + '</svg>');
  }
  function sameLook(a, b) {
    const ka = Object.keys(a || {}).sort(), kb = Object.keys(b || {}).sort();
    return ka.length === kb.length && ka.every((k, i) => k === kb[i] && a[k] === b[k]);
  }
  function lookEmoji(wardrobe, catalog = catalogFor()) {
    const out = [];
    catalog.forEach(c => { const it = c.items.find(i => i[0] === wardrobe[c.id]); if (it) out.push(it[2]); });
    return out.slice(0, 5).join(' ') || '·';
  }
  function renderOutfits() {
    const el = $('#rhSavedOutfits');
    if (!el) return;
    const count = $('#rhSavedCount');
    if (count) count.textContent = looksFor().length + ' / ' + MAX_OUTFITS;
    if (!looksFor().length) { el.innerHTML = '<p class="rh-muted">No saved outfits yet.</p>'; return; }
    el.innerHTML = looksFor().map((o, i) => {
      const current = Object.keys(o.wardrobe).length && sameLook(o.wardrobe, wardrobeFor());
      return '<div class="rh-saved-row' + (current ? ' is-current' : '') + '"><span class="rh-saved-emoji" aria-hidden="true">' + safe(lookEmoji(o.wardrobe, catalogFor())) + '</span><strong>' + safe(o.name) + (current ? ' <em>· wearing</em>' : '') + '</strong><button type="button" data-wear="' + i + '"' + (current ? ' disabled' : '') + '>Wear</button><button type="button" data-delete="' + i + '" aria-label="Delete ' + safe(o.name) + '">×</button></div>';
    }).join('');
    el.querySelectorAll('[data-wear]').forEach(b => {
      b.onclick = () => {
        const o = looksFor()[Number(b.dataset.wear)];
        if (!o) return;
        profile.wardrobes[activeOrbie()] = { ...o.wardrobe };
        save();
        wardrobeNote('Now wearing “' + o.name + '”.');
      };
    });
    el.querySelectorAll('[data-delete]').forEach(b => {
      b.onclick = () => {
        const o = looksFor().splice(Number(b.dataset.delete), 1)[0];
        save();
        if (o) wardrobeNote('Deleted “' + o.name + '”.');
      };
    });
  }
  const wardrobeNote = msg => { const el = $('#rhWardrobeFeedback'); if (el) el.textContent = msg; };

  function applyToCompanion() {
    window.ShytphoneCompanion?.configureProfile?.({ rumiName: profile.rumiName, userName: profile.userName, useUserName: profile.useUserName, personalities: profile.personalities, intensity: profile.intensity });
    window.ShytphoneCompanion?.setWardrobeOverlay?.('<svg viewBox="0 0 200 200" class="sc-wardrobe-overlay" aria-hidden="true">' + accessorySvg('rumi') + '</svg>');
  }
  function renderAll() {
    draft = { traits: [...profile.personalities] };
    renderHome();
    renderTraits({ resetInputs: true });
    renderVoice(false);
    renderWardrobe();
    renderOutfits();
    applyToCompanion();
  }

  /* ----------------------------------------------------------------- pages */
  // Orbies is four genuinely separate pages. Every panel is shown or
  // removed through BOTH the class and the `hidden` attribute so a page can
  // never stay stacked under another one.
  const PAGES = ['home', 'personality', 'wardrobe', 'companion'];
  let activePage = 'home';
  let requestedPage = null;
  function showTab(name) {
    const page = PAGES.includes(name) ? name : 'home';
    activePage = page;
    root.querySelectorAll('[data-rh-panel]').forEach(p => {
      const on = p.dataset.rhPanel === page;
      p.classList.toggle('hidden', !on);
      p.hidden = !on;
      p.setAttribute('aria-hidden', String(!on));
    });
    root.querySelectorAll('.rh-tab').forEach(t => {
      const on = t.dataset.rhTab === page;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    });
    const screen = root.querySelector('.rh-screen');
    if (screen) screen.scrollTop = 0;
    if (page === 'home') renderHome();
    if (page === 'companion') window.dispatchEvent(new Event('rumi-home:settings-open'));
    return page;
  }
  root.querySelectorAll('[data-rh-tab]').forEach(btn => btn.addEventListener('click', () => showTab(btn.dataset.rhTab)));
  // arrow keys move between tabs (WAI-ARIA tabs pattern)
  $('.rh-tabs')?.addEventListener('keydown', e => {
    const i = PAGES.indexOf(activePage);
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const page = PAGES[(next + PAGES.length) % PAGES.length];
    showTab(page);
    root.querySelector('.rh-tab[data-rh-tab="' + page + '"]')?.focus();
  });
  /* Companion panel is split into a second, inline "capsule" of sub-tabs so
     permissions, privacy and the floating-Orbie controls are not buried in one
     endless scroll. Same WAI-ARIA behaviour as the primary tabs. */
  const SUBPAGES = ['basics', 'floating', 'ai', 'context', 'extras', 'privacy'];
  let activeSubPage = 'basics';
  function showCompanionSubTab(name) {
    const page = SUBPAGES.includes(name) ? name : 'basics';
    activeSubPage = page;
    root.querySelectorAll('[data-rh-subpanel]').forEach(p => {
      const on = p.dataset.rhSubpanel === page;
      p.classList.toggle('hidden', !on);
      p.classList.toggle('is-active', on);
      p.hidden = !on;
      p.setAttribute('aria-hidden', String(!on));
    });
    root.querySelectorAll('.rh-subtab').forEach(t => {
      const on = t.dataset.rhSubtab === page;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
    });
    const screen = root.querySelector('.rh-screen');
    const panel = root.querySelector('[data-rh-panel="companion"]');
    const tabs = root.querySelector('.rh-subtabs');
    if (screen && panel && tabs) {
      const offset = tabs.getBoundingClientRect().top - screen.getBoundingClientRect().top + screen.scrollTop - 6;
      if (screen.scrollTop > offset) screen.scrollTop = Math.max(0, offset);
    }
    return page;
  }
  root.querySelectorAll('[data-rh-subtab]').forEach(btn => btn.addEventListener('click', () => showCompanionSubTab(btn.dataset.rhSubtab)));
  $('.rh-subtabs')?.addEventListener('keydown', e => {
    const i = SUBPAGES.indexOf(activeSubPage);
    const next = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
    if (next === null) return;
    e.preventDefault();
    const page = SUBPAGES[(next + SUBPAGES.length) % SUBPAGES.length];
    showCompanionSubTab(page);
    root.querySelector('.rh-subtab[data-rh-subtab="' + page + '"]')?.focus();
  });
  // The companion sub-tabs must be in a known state even before the first click.
  showCompanionSubTab(activeSubPage);

  // needs drift with real time, so refresh the numbers whenever she is looked at
  let lastRefresh = 0;
  const refreshIfStale = () => { if (Date.now() - lastRefresh > 15000) { lastRefresh = Date.now(); renderMeters(); renderMoments(); } };
  root.addEventListener('pointerdown', refreshIfStale, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !root.classList.contains('hidden')) refreshIfStale(); });

  /* ------------------------------------------------------- care & actions */
  function addMoment(icon, text) {
    profile.moments.unshift({ t: Date.now(), icon, text });
    profile.moments = profile.moments.slice(0, MAX_MOMENTS);
  }
  function burst(symbols, count = 7) {
    const fx = $('#rhFx');
    if (!fx) return;
    for (let i = 0; i < count; i++) {
      const el = document.createElement('span');
      el.textContent = pickOne(symbols);
      el.style.left = 28 + Math.random() * 44 + '%';
      el.style.animationDelay = i * 70 + 'ms';
      el.style.setProperty('--dx', Math.round((Math.random() - 0.5) * 70) + 'px');
      fx.appendChild(el);
      setTimeout(() => el.remove(), 1700 + i * 70);
    }
  }
  function nativeAction(action) {
    try { window.SheeshPlatform?.rumiOverlay?.performAction?.(action)?.catch?.(() => {}); } catch (_) {}
  }
  /** Marks a day of care and extends the streak. Returns true on the first care of a day. */
  function markCare(pet) {
    const today = dayKey();
    if (pet.lastCareDay === today) return false;
    pet.streak = pet.lastCareDay === yesterdayKey() ? pet.streak + 1 : 1;
    pet.lastCareDay = today;
    return true;
  }
  function act(kind, snackId) {
    snackOpen = false;
    const ids = profile.personalities;
    const pet = currentPet();
    const levelBefore = levelInfo(pet.bond).level;
    let line = '', moment = null, fx = null, gain = 0, native = kind, changed = true;

    if ((kind === 'feed' || kind === 'play') && pet.sleeping) { line = pickLine('asleep'); changed = false; native = null; }
    else if (kind === 'feed') {
      const snack = snacks.find(s => s.id === snackId) || snacks[0];
      if (pet.fullness >= 95) { line = pickLine('full'); changed = false; native = null; }
      else {
        pet.fullness = clamp(pet.fullness + snack.full, 0, 100);
        pet.happy = clamp(pet.happy + snack.happy, 0, 100);
        pet.energy = clamp(pet.energy + snack.energy, 0, 100);
        gain = snack.xp;
        line = pickLine('feed', ids);
        moment = [snack.icon, 'You gave ' + profile.rumiName + ' ' + (/^[aeiou]/i.test(snack.name) ? 'an ' : 'a ') + snack.name.toLowerCase()];
        fx = [snack.icon, '✨', '💗'];
      }
    } else if (kind === 'play') {
      if (pet.energy < 12) { line = pickLine('tired'); changed = false; native = null; }
      else {
        pet.happy = clamp(pet.happy + 15, 0, 100);
        pet.energy = clamp(pet.energy - 12, 0, 100);
        pet.fullness = clamp(pet.fullness - 5, 0, 100);
        gain = 4;
        line = pickLine('play', ids);
        moment = ['🎈', 'You played together'];
        fx = ['🎈', '♫', '✨', '⭐'];
      }
    } else if (kind === 'sleep') {
      if (pet.sleeping) {
        pet.sleeping = false;
        line = pickLine('wake', ids);
        moment = ['☀️', profile.rumiName + ' woke up'];
        fx = ['☀️', '✨'];
        native = 'wake';
      } else {
        pet.sleeping = true;
        line = pickLine('sleep', ids);
        moment = ['🌙', profile.rumiName + ' went to sleep'];
        fx = ['💤', '🌙', '✨'];
        native = 'sleep';
      }
    } else { // pet
      pet.happy = clamp(pet.happy + (pet.sleeping ? 3 : 9), 0, 100);
      gain = pet.sleeping ? 1 : 2;
      line = pet.sleeping ? 'Mmm… 💤' : pickLine('pet', ids);
      fx = ['💗', '♡', '✨'];
      native = pet.sleeping ? null : 'pet';
      if (pet.cares % 5 === 4) moment = ['💗', 'You gave ' + profile.rumiName + ' a cuddle'];
    }

    if (changed) {
      if (kind !== 'sleep') pet.cares += 1;
      const firstToday = kind !== 'sleep' ? markCare(pet) : false;
      pet.bond = clamp(pet.bond + gain + (firstToday ? 3 : 0), 0, 100000);
      pet.updatedAt = Date.now();
      profile.pet = pet;
      const info = levelInfo(pet.bond);
      if (info.level > levelBefore) {
        line = 'Level up! We’re ' + info.title + ' now 💞';
        moment = ['💞', 'Bond grew to Lv ' + info.level + ' · ' + info.title];
        fx = ['💞', '✨', '⭐', '💗'];
      } else if (firstToday && pet.streak > 1) {
        moment = moment || ['🔥', pet.streak + ' day streak'];
      }
      if (moment) addMoment(moment[0], moment[1]);
      persist();
    }
    say(line);
    if (fx) burst(fx);
    if (native) nativeAction(native);
    renderHome();
    return changed;
  }
  function claimGift() {
    const pet = currentPet();
    if (pet.lastGiftDay === dayKey()) {
      say('You already opened today’s gift. Come back tomorrow! 🎁');
      return false;
    }
    const gift = pickOne(gifts);
    const before = levelInfo(pet.bond).level;
    pet.happy = clamp(pet.happy + gift.happy, 0, 100);
    pet.fullness = clamp(pet.fullness + gift.full, 0, 100);
    pet.energy = clamp(pet.energy + gift.energy, 0, 100);
    pet.lastGiftDay = dayKey();
    markCare(pet);
    pet.bond = clamp(pet.bond + 8, 0, 100000);
    pet.updatedAt = Date.now();
    profile.pet = pet;
    const info = levelInfo(pet.bond);
    addMoment(gift.icon, 'Daily gift: ' + gift.name);
    if (info.level > before) addMoment('💞', 'Bond grew to Lv ' + info.level + ' · ' + info.title);
    persist();
    say(pickLine('gift', profile.personalities) + ' (' + gift.name + ' ' + gift.icon + ')');
    burst([gift.icon, '🎁', '✨', '💗'], 9);
    renderHome();
    return true;
  }

  root.querySelectorAll('[data-rh-action]').forEach(btn => btn.addEventListener('click', () => {
    const action = btn.dataset.rhAction;
    btn.classList.add('is-pressed');
    setTimeout(() => btn.classList.remove('is-pressed'), 220);
    if (action === 'feed') {
      if (currentPet().sleeping) { act('feed'); return; }
      snackOpen = !snackOpen;
      renderSnacks();
      return;
    }
    act(action);
  }));
  $('#rhHomeCharacter')?.addEventListener('click', () => act('pet'));
  $('#rhGiftBtn')?.addEventListener('click', claimGift);
  $('#rhClearMoments')?.addEventListener('click', () => { profile.moments = []; persist(); renderMoments(); });

  /* ----------------------------------------------------------- personality */
  const readInputs = () => ({
    rumiName: $('#rhRumiName').value.trim() || 'Rumi',
    userName: $('#rhUserName').value.trim(),
    useUserName: $('#rhUseUserName').checked,
    intensity: Number($('#rhPersonalityIntensity').value) || 3
  });
  $('#rhSavePersonality').onclick = () => {
    Object.assign(profile, readInputs(), { personalities: [...draft.traits] });
    save();
    renderTraits({ resetInputs: true });
    $('#rhPersonalityFeedback').textContent = 'Saved! I’ll remember that. ♡';
    say(pickLine('pet', profile.personalities));
  };
  $('#rhDiscardPersonality').onclick = () => {
    draft = { traits: [...profile.personalities] };
    renderTraits({ resetInputs: true });
    renderVoice();
    $('#rhPersonalityFeedback').textContent = 'Changes discarded.';
  };
  $('#rhVoiceShuffle').onclick = () => renderVoice();
  $('#rhPersonalityIntensity').oninput = e => {
    $('#rhIntensityValue').textContent = INTENSITY[Number(e.target.value)] || 'Balanced';
    renderDirty();
    renderVoice();
  };
  ['#rhRumiName', '#rhUserName'].forEach(sel => $(sel).addEventListener('input', () => { renderDirty(); }));
  $('#rhUseUserName').addEventListener('change', () => { renderDirty(); renderVoice(false); });

  /* -------------------------------------------------------------- wardrobe */
  $('#rhWardrobeSearch')?.addEventListener('input', () => renderWardrobe());
  $('#rhWardrobeSearch')?.addEventListener('search', () => renderWardrobe());
  $('#rhClearWardrobe').onclick = () => { profile.wardrobes[activeOrbie()] = {}; save(); wardrobeNote('All accessories removed.'); };
  $('#rhRandomOutfit').onclick = () => {
    const catalog = catalogFor(); profile.wardrobes[activeOrbie()] = {};
    catalog.forEach(c => { if (Math.random() > 0.35) wardrobeFor()[c.id] = pickOne(c.items)[0]; });
    if (!Object.keys(wardrobeFor()).length) { const c = pickOne(catalog); wardrobeFor()[c.id] = pickOne(c.items)[0]; }
    save();
    wardrobeNote('Ta-da! A surprise look ✨');
  };
  $('#rhOutfitForm').addEventListener('submit', e => {
    e.preventDefault();
    if (!Object.keys(wardrobeFor()).length) { wardrobeNote('Pick at least one item before saving a look.'); return; }
    if (looksFor().length >= MAX_OUTFITS) { wardrobeNote('You can keep up to ' + MAX_OUTFITS + ' looks. Delete one first.'); return; }
    const input = $('#rhOutfitName');
    const name = input.value.trim().slice(0, 32) || 'Look ' + (looksFor().length + 1);
    looksFor().unshift({ name, wardrobe: { ...wardrobeFor() } });
    input.value = '';
    save();
    wardrobeNote('Saved “' + name + '”.');
  });

  /* ------------------------------------------------- add to home screen */
  const shortcutBtn = $('#rhAddShortcut'), shortcutFeedback = $('#rhShortcutFeedback');
  async function refreshShortcutSupport() {
    const api = window.SheeshPlatform?.rumiOverlay;
    if (!api?.getShortcutSupport) { if (shortcutBtn) shortcutBtn.hidden = true; return; }
    try { const res = await api.getShortcutSupport(); if (shortcutBtn) shortcutBtn.hidden = res?.supported === false; } catch (_) {}
  }
  shortcutBtn?.addEventListener('click', async () => {
    const api = window.SheeshPlatform?.rumiOverlay;
    const note = msg => { if (shortcutFeedback) shortcutFeedback.textContent = msg; };
    if (!api?.createHomeShortcut) { note('Home-screen shortcuts are available in the Android app.'); return; }
    shortcutBtn.disabled = true;
    try {
      // Pins the page that is open right now. The shortcut only launches the
      // app with a route extra: it never starts a second floating companion.
      const res = await api.createHomeShortcut(activePage);
      note(res?.ok ? 'Shortcut requested — confirm it in your launcher. ✓' : res?.supported === false ? 'This launcher does not support pinned shortcuts.' : 'Could not add the shortcut right now.');
    } catch (_) { note('Could not add the shortcut right now.'); }
    shortcutBtn.disabled = false;
  });
  function handleShortcutOpen(event) {
    const page = event?.detail?.page || window.__pendingRumiHomePage || 'home';
    delete window.__pendingRumiHomePage;
    // Remember the requested page first: openApp() calls RumiHome.open()
    // without arguments, and that call must land on the shortcut's page.
    requestedPage = PAGES.includes(page) ? page : 'home';
    if (window.ShytphoneOpenApp) window.ShytphoneOpenApp('rumiHome');
    else open(requestedPage);
  }
  window.addEventListener('rumi:open-home', handleShortcutOpen);

  /* ------------------------------------------------------------------ boot */
  let startupPromise;
  async function open(page) {
    try { await startupPromise; } catch (_) {}
    renderAll();
    lastRefresh = Date.now();
    const target = page || requestedPage || 'home';
    requestedPage = null;
    const shown = showTab(target);
    if (shown === 'home') {
      const pet = currentPet();
      const mood = moodOf(pet);
      const greetKind = pet.sleeping ? 'asleep' : mood.id === 'hungry' ? 'hungry' : mood.id === 'lonely' ? 'lonely' : mood.id === 'tired' ? 'tired' : timeOfDay().greet;
      say(pickLine(greetKind, profile.personalities), 5200);
    }
    return shown;
  }
  window.SheeshMascot?.onChange?.(() => {
    activeCategory = catalogFor()[0].id;
    renderHome(); renderWardrobe(); renderOutfits();
  });

  window.RumiHome = {
    open, showTab, save, ready: () => startupPromise,
    getActivePage: () => activePage,
    getProfile: () => JSON.parse(JSON.stringify(profile)),
    getPet: () => ({ ...currentPet() }),
    act, claimGift,
    renderCharacters: () => { renderHome(); renderWardrobe(); }
  };
  applyToCompanion();
  renderAll();
  showTab('home');
  refreshShortcutSupport();
  startupPromise = reconcileStartup();
  if (window.__pendingRumiHomePage) handleShortcutOpen();
})();
