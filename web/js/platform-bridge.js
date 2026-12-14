/* Sheesh's Phone — Standalone Offline-First Platform Bridge & Telegram Isolation Layer.
 *
 * When running inside a genuine Telegram Mini App (non-empty initData + Serverless.call),
 * the native Telegram WebApp runtime is preserved untouched.
 *
 * When running as a standalone Android Capacitor app or offline web app, this module:
 *  1. Synchronously hydrates localStorage from native Android SQLite (if available) to
 *     protect against WebView origin changes or cache clears.
 *  2. Mirrors localStorage mutations back to native SQLite + DataStore/SharedPreferences.
 *  3. Provides a local offline-first implementation of window.Telegram.WebApp & Serverless.call
 *     for access/PIN, notes, secret notes, todos, goals, shytlyf, sheeshlyf, sheeshlyf2,
 *     claude_journal, claude_journal2, journal_media, gallery, music, and preferences.
 *  4. Exposes window.SheeshPlatform for Android SAF file/folder picking, media imports,
 *     backup export/import, native share, clipboard, haptics, notifications, and back-button routing.
 */
(() => {
  'use strict';

  const existingTg = window.Telegram?.WebApp;
  const hasGenuineTelegram = !!(
    existingTg &&
    !existingTg.__isSheeshShim &&
    typeof existingTg.initData === 'string' &&
    existingTg.initData.length > 0 &&
    typeof existingTg.Serverless?.call === 'function'
  );

  const cap = window.Capacitor;
  const capPlugins = cap?.Plugins || {};
  const isNativeAndroid = !!(cap?.isNativePlatform?.() || cap?.getPlatform?.() === 'android' || window.__SheeshNativeSync);

  const LOCAL_UID = 1;
  const LOCAL_SCOPE = 'shytphone:user:' + LOCAL_UID + ':';
  const GUEST_SCOPE = 'shytphone:guest:';
  const PROFILE_KEY = 'sheeshphone:local-profile:v1';
  const SECURITY_KEY = 'sheeshphone:local-security:v1';
  const NOTE_PIN_KEY = LOCAL_SCOPE + 'sheeshphone-note-settings-v1';

  // ---- 1. Synchronous SQLite KV hydration & guest->user migration ----------
  /* These are `let`, not `const`, on purpose: Capacitor injects its bridge into
     the WebView slightly *after* these scripts start running. Caching the lookup
     once meant that a session which began before the bridge appeared wrote every
     note (and the Secret Notes passcode) into WebView-only localStorage, which
     is exactly the data that disappeared after an app update. They are resolved
     again on a short retry ladder and adopted as soon as they exist. */
  let nativeStorage = capPlugins.SheeshStorage || null;
  let nativeMedia = capPlugins.SheeshMedia || null;
  let nativeDevice = capPlugins.SheeshNative || null;

  const rawSetItem = Storage.prototype.setItem;
  const rawRemoveItem = Storage.prototype.removeItem;
  const rawGetItem = Storage.prototype.getItem;

  function hydrateFromNativeSync(forceOverwrite = false) {
    try {
      const syncBridge = window.__SheeshNativeSync;
      if (!syncBridge || typeof syncBridge.getAllKvJson !== 'function') return;
      const raw = syncBridge.getAllKvJson(LOCAL_SCOPE);
      if (!raw) return;
      const map = JSON.parse(raw);
      if (!map || typeof map !== 'object') return;
      for (const [k, v] of Object.entries(map)) {
        if (typeof k === 'string' && typeof v === 'string' && (forceOverwrite || rawGetItem.call(localStorage, k) === null)) {
          rawSetItem.call(localStorage, k, v);
        }
      }
    } catch (err) {
      console.warn('SQLite sync hydration skipped', err);
    }
  }

  function migrateGuestKeysToLocalUser() {
    if (hasGenuineTelegram) return;
    try {
      if (rawGetItem.call(localStorage, 'sheeshphone-guest-migrated-v1')) return;
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k) keys.push(k);
      }
      for (const k of keys) {
        if (k.startsWith(GUEST_SCOPE)) {
          const suffix = k.slice(GUEST_SCOPE.length);
          const target = LOCAL_SCOPE + suffix;
          if (rawGetItem.call(localStorage, target) === null) {
            const val = rawGetItem.call(localStorage, k);
            if (val !== null) rawSetItem.call(localStorage, target, val);
          }
        }
      }
      rawSetItem.call(localStorage, 'sheeshphone-guest-migrated-v1', '1');
    } catch (_) {}
  }

  if (!hasGenuineTelegram) {
    hydrateFromNativeSync();
    migrateGuestKeysToLocalUser();
  }

  // Mirror localStorage writes to native SQLite asynchronously
  const kvPending = new Map();
  let kvFlushTimer = null;
  function scheduleKvFlush() {
    if (!nativeStorage || kvFlushTimer) return;
    kvFlushTimer = setTimeout(() => {
      kvFlushTimer = null;
      const batch = [...kvPending.entries()];
      kvPending.clear();
      for (const [key, value] of batch) {
        if (value === null) {
          nativeStorage.removeKv({ scope: LOCAL_SCOPE, key }).catch(() => {});
        } else {
          nativeStorage.setKv({ scope: LOCAL_SCOPE, key, value }).catch(() => {});
        }
      }
    }, 120);
  }

  const isMirroredKey = key => {
    const k = String(key);
    return k.startsWith(LOCAL_SCOPE) || k.startsWith('shytphone') || k.startsWith('sheeshphone');
  };
  let storageMirrorInstalled = false;
  function installStorageMirror() {
    if (hasGenuineTelegram || !nativeStorage || storageMirrorInstalled) return;
    storageMirrorInstalled = true;
    window.__sheeshStoragePatched = true;
    const origSet = localStorage.setItem.bind(localStorage);
    const origRemove = localStorage.removeItem.bind(localStorage);
    localStorage.setItem = function (key, value) {
      const str = String(value);
      origSet(key, str);
      if (isMirroredKey(key)) {
        kvPending.set(String(key), str);
        scheduleKvFlush();
      }
    };
    localStorage.removeItem = function (key) {
      origRemove(key);
      if (isMirroredKey(key)) {
        kvPending.set(String(key), null);
        scheduleKvFlush();
      }
    };
  }

  /* Push everything this session wrote before the bridge existed into SQLite. */
  function adoptLateNativeStorage() {
    if (hasGenuineTelegram || !nativeStorage) return;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !isMirroredKey(key)) continue;
        const value = localStorage.getItem(key);
        if (value !== null) kvPending.set(String(key), value);
      }
      scheduleKvFlush();
    } catch (_) {}
  }

  /* Feature snapshots (notes, goals, journal …) written before the bridge
     existed only live in localStorage. Re-home every one of them in SQLite as
     soon as it is available, and only when the local copy is the newer one. */
  function adoptLocalSnapshots() {
    if (hasGenuineTelegram || !nativeStorage) return;
    const prefix = LOCAL_SCOPE + 'sheeshphone:snapshot:';
    const jobs = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith(prefix)) continue;
        const feature = key.slice(prefix.length);
        const local = readJson(key, null);
        if (!local || typeof local !== 'object' || !('data' in local) || !feature) continue;
        jobs.push((async () => {
          let native = null;
          try {
            const res = await nativeStorage.loadSnapshot({ scope: LOCAL_SCOPE, feature });
            if (res && typeof res.data === 'string' && res.data.length > 0) {
              native = { revision: Number(res.revision) || 0, updatedAt: Number(res.updatedAt) || 0 };
            } else if (res && res.data === null) {
              native = { revision: Number(res.revision) || 0, updatedAt: Number(res.updatedAt) || 0 };
            }
          } catch (_) {}
          const stamp = rec => (Number(rec?.updatedAt) || 0) * 1000000 + (Number(rec?.revision) || 0);
          if (native && stamp(native) >= stamp(local)) return;
          try {
            await nativeStorage.saveSnapshot({
              scope: LOCAL_SCOPE,
              feature,
              data: JSON.stringify(local.data),
              revision: Number(local.revision) || 1,
              updatedAt: Number(local.updatedAt) || Math.floor(Date.now() / 1000)
            });
          } catch (_) {}
        })());
      }
    } catch (_) {}
    return Promise.all(jobs).catch(() => {});
  }

  function resolveNativePlugins() {
    if (hasGenuineTelegram) return null;
    const plugins = window.Capacitor?.Plugins || {};
    const hadStorage = !!nativeStorage;
    nativeStorage = nativeStorage || plugins.SheeshStorage || null;
    nativeMedia = nativeMedia || plugins.SheeshMedia || null;
    nativeDevice = nativeDevice || plugins.SheeshNative || null;
    if (nativeStorage && !hadStorage) {
      hydrateFromNativeSync();
      installStorageMirror();
      adoptLateNativeStorage();
      adoptLocalSnapshots();
      restoreNotePinMirror().catch(() => {});
    }
    return nativeStorage;
  }

  if (!hasGenuineTelegram) {
    installStorageMirror();
    // Bounded retry ladder: the bridge is usually there by the first tick.
    for (const delay of [0, 200, 800, 2000, 5000]) setTimeout(resolveNativePlugins, delay);
  }

  // ---- 2. Portable PBKDF2-SHA256 for local PIN security --------------------
  const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function bytesToHex(bytes) {
    return [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  function hexToBytes(hex) {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    return out;
  }
  function randomHex(nBytes = 16) {
    const buf = new Uint8Array(nBytes);
    if (globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(buf);
    } else {
      for (let i = 0; i < nBytes; i++) buf[i] = Math.floor(Math.random() * 256);
    }
    return bytesToHex(buf);
  }
  async function pbkdf2Hex(pin, saltHex, iterations = 120000) {
    if (globalThis.crypto?.subtle) {
      const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: hexToBytes(saltHex), iterations }, key, 256);
      return bytesToHex(new Uint8Array(bits));
    }
    // Fallback deterministic SHA-like mix only if WebCrypto subtle is absent (e.g. non-secure HTTP test origin)
    let acc = pin + ':' + saltHex + ':' + iterations;
    let h1 = 0x811c9dc5, h2 = 0x9e3779b9;
    for (let r = 0; r < 64; r++) {
      for (let i = 0; i < acc.length; i++) {
        const c = acc.charCodeAt(i);
        h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
        h2 = Math.imul(h2 ^ (c + r), 0x85ebca6b) >>> 0;
      }
      acc = h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
    }
    return (acc + acc + acc + acc).slice(0, 64);
  }

  // ---- 3. Browser IndexedDB Media Store (fallback when not on native Android) ---
  const IDB_NAME = 'sheeshphone-media-db';
  const IDB_VERSION = 1;
  let idbPromise = null;
  function openMediaDb() {
    if (idbPromise) return idbPromise;
    if (typeof indexedDB === 'undefined') return Promise.resolve(null);
    idbPromise = new Promise(resolve => {
      try {
        const req = indexedDB.open(IDB_NAME, IDB_VERSION);
        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains('gallery')) db.createObjectStore('gallery', { keyPath: 'id', autoIncrement: true });
          if (!db.objectStoreNames.contains('music')) db.createObjectStore('music', { keyPath: 'id', autoIncrement: true });
          if (!db.objectStoreNames.contains('journal_media')) db.createObjectStore('journal_media', { keyPath: 'id', autoIncrement: true });
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
      } catch (_) { resolve(null); }
    });
    return idbPromise;
  }

  async function idbAdd(storeName, item) {
    const db = await openMediaDb();
    if (!db) throw new Error('Local media database unavailable');
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).add(item);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('Could not save media'));
    });
  }
  async function idbGetAll(storeName) {
    const db = await openMediaDb();
    if (!db) return [];
    return new Promise(resolve => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
      req.onerror = () => resolve([]);
    });
  }
  async function idbGet(storeName, id) {
    const db = await openMediaDb();
    if (!db) return null;
    return new Promise(resolve => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(Number(id));
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    });
  }
  async function idbDelete(storeName, id) {
    const db = await openMediaDb();
    if (!db) return false;
    return new Promise(resolve => {
      const tx = db.transaction(storeName, 'readwrite');
      const req = tx.objectStore(storeName).delete(Number(id));
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
    });
  }

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let out = '';
    for (let i = 0; i < bytes.length; i += 3) {
      const a = bytes[i], hb = i + 1 < bytes.length, hc = i + 2 < bytes.length;
      const b = hb ? bytes[i + 1] : 0, c = hc ? bytes[i + 2] : 0;
      out += BASE64[a >> 2] + BASE64[((a & 3) << 4) | (b >> 4)] +
        (hb ? BASE64[((b & 15) << 2) | (c >> 6)] : '=') +
        (hc ? BASE64[c & 63] : '=');
    }
    return out;
  }

  /* Inverse of arrayBufferToBase64 — the share sheet hands us `data:` URLs, and
     both the media stores and the native bridge expect raw bytes. */
  function base64ToArrayBuffer(base64) {
    const clean = String(base64 || '').replace(/[^A-Za-z0-9+/]/g, '');
    if (!clean) return new ArrayBuffer(0);
    const binary = atob(clean.length % 4 === 0 ? clean : clean.slice(0, clean.length - (clean.length % 4)));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes.buffer;
  }

  /* `data:image/jpeg;base64,xxxx` -> { mimeType, base64 } */
  function splitDataUrl(dataUrl) {
    const match = /^data:([^;,]*)?(?:;[^,]*)?;base64,([\s\S]*)$/i.exec(String(dataUrl || ''));
    if (!match) return null;
    return { mimeType: (match[1] || '').trim().toLowerCase(), base64: match[2] };
  }

  function isVideoMime(mime) { return /^video\//i.test(String(mime || '')); }
  function isGalleryMime(mime) { return /^(image|video)\//i.test(String(mime || '')); }

  // ---- 4. Local Snapshot Store (SQLite on Android, localStorage fallback) ---
  function readJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch (_) { return fallback; }
  }
  function writeJson(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (_) {}
  }

  /**
   * Reads a feature snapshot from whichever copy is newer.
   *
   * SQLite and the WebView mirror can drift apart (a session that started before
   * Capacitor's bridge appeared only had localStorage; a WebView storage reset
   * only leaves SQLite). Whichever copy carries the higher revision survives, and
   * the other side is rewritten from it — so notes, secret notes and the rest
   * heal themselves instead of silently reverting to "nothing here yet".
   */
  async function loadFeatureSnapshot(feature) {
    const localKey = LOCAL_SCOPE + 'sheeshphone:snapshot:' + feature;
    const local = readJson(localKey, null);
    let native = null;
    if (nativeStorage) {
      try {
        const res = await nativeStorage.loadSnapshot({ scope: LOCAL_SCOPE, feature });
        if (res && typeof res.data === 'string' && res.data.length > 0) {
          native = { data: JSON.parse(res.data), revision: Number(res.revision) || 0, updatedAt: Number(res.updatedAt) || 0 };
        } else if (res && res.data === null) {
          native = { data: null, revision: Number(res.revision) || 0, updatedAt: Number(res.updatedAt) || 0 };
        }
      } catch (_) {}
    }
    const usable = rec => rec && typeof rec === 'object' && Object.prototype.hasOwnProperty.call(rec, 'data');
    const stamp = rec => (Number(rec?.updatedAt) || 0) * 1000000 + (Number(rec?.revision) || 0);
    const healNative = async rec => {
      if (!nativeStorage || !usable(rec)) return;
      try {
        await nativeStorage.saveSnapshot({
          scope: LOCAL_SCOPE,
          feature,
          data: JSON.stringify(rec.data),
          revision: Number(rec.revision) || 1,
          updatedAt: Number(rec.updatedAt) || Math.floor(Date.now() / 1000)
        });
      } catch (_) {}
    };
    if (usable(native) && usable(local)) {
      if (stamp(local) > stamp(native)) { healNative(local); return local; }
      writeJson(localKey, native);
      return native;
    }
    if (usable(native)) { writeJson(localKey, native); return native; }
    if (usable(local)) { healNative(local); return local; }
    return { data: null, revision: 0, updatedAt: 0 };
  }

  async function saveFeatureSnapshot(feature, data, expectedRevision = null, expectedUpdatedAt = null) {
    const current = await loadFeatureSnapshot(feature);
    const nextRevision = (Number(current.revision) || 0) + 1;
    const nowSec = Math.floor(Date.now() / 1000);
    const updatedAt = Math.max(nowSec, (Number(current.updatedAt) || 0) + 1);
    if (expectedRevision !== null && current.revision !== 0 && expectedRevision !== current.revision) {
      return { ok: false, conflict: true, revision: current.revision, updatedAt: current.updatedAt };
    }
    if (expectedUpdatedAt !== null && current.updatedAt !== 0 && expectedUpdatedAt !== current.updatedAt) {
      return { ok: false, conflict: true, revision: current.revision, updatedAt: current.updatedAt };
    }
    const record = { data, revision: nextRevision, updatedAt };
    writeJson(LOCAL_SCOPE + 'sheeshphone:snapshot:' + feature, record);
    if (nativeStorage) {
      try {
        const res = await nativeStorage.saveSnapshot({
          scope: LOCAL_SCOPE,
          feature,
          data: JSON.stringify(data),
          revision: nextRevision,
          updatedAt
        });
        if (res && typeof res.revision === 'number') {
          return { ok: true, revision: res.revision, updatedAt: res.updatedAt || updatedAt };
        }
      } catch (_) {}
    }
    return { ok: true, revision: nextRevision, updatedAt };
  }

  // ---- 5. Local Security / Omnitrix Lock State ------------------------------
  let sessionUnlocked = false;
  try { sessionUnlocked = sessionStorage.getItem('sheeshphone:unlocked') === '1'; } catch (_) {}
  function setSessionUnlocked(val) {
    sessionUnlocked = !!val;
    try {
      if (val) sessionStorage.setItem('sheeshphone:unlocked', '1');
      else sessionStorage.removeItem('sheeshphone:unlocked');
    } catch (_) {}
  }

  function readSecurity() {
    return readJson(SECURITY_KEY, { lockEnabled: false, salt: '', pinHash: '', iterations: 120000, failedAttempts: 0, lockedUntil: 0 });
  }
  function writeSecurity(sec) { writeJson(SECURITY_KEY, sec); }

  /* ---- Secret Notes passcode durability -----------------------------------
   * The passcode lives in two places: the SQLite `note_pin_settings` row and a
   * PBKDF2 mirror in the (SQLite-backed) key/value store. Either one alone can
   * disappear with an app update or a WebView storage reset; keeping both lets
   * the surviving copy restore the other instead of asking the person to set a
   * new passcode — and to re-find their secret notes — every single time.
   */
  async function pushNotePinToNative(record) {
    if (!nativeStorage?.restoreNotePin || !record?.salt || !record?.pinHash) return false;
    try {
      const res = await nativeStorage.restoreNotePin({
        scope: LOCAL_SCOPE,
        salt: String(record.salt),
        pinHash: String(record.pinHash),
        iterations: Number(record.iterations) || 120000
      });
      return !!res?.ok;
    } catch (_) { return false; }
  }

  async function restoreNotePinMirror() {
    if (!nativeStorage?.restoreNotePin) return false;
    const mirror = readJson(NOTE_PIN_KEY, null);
    if (!mirror?.salt || !mirror?.pinHash) return false;
    try {
      const st = await nativeStorage.getNotePinState({ scope: LOCAL_SCOPE });
      if (st?.configured) return true; // SQLite is intact; never overwrite it
      return await pushNotePinToNative(mirror);
    } catch (_) { return false; }
  }

  async function handleAccess(input) {
    const action = String(input?.action || 'status');
    let sec = readSecurity();
    if (nativeStorage) {
      try {
        const nativeSec = await nativeStorage.getSecurityState();
        if (nativeSec && typeof nativeSec.configured === 'boolean') {
          sec = {
            ...sec,
            lockEnabled: !!nativeSec.lockEnabled,
            configured: !!nativeSec.configured,
            failedAttempts: Number(nativeSec.failedAttempts) || 0,
            lockedUntil: Number(nativeSec.lockedUntil) || 0
          };
        }
      } catch (_) {}
    }
    const configured = !!(sec.configured || (sec.salt && sec.pinHash));
    const lockEnabled = !!sec.lockEnabled && configured;

    if (action === 'status') {
      return {
        allowed: !lockEnabled || sessionUnlocked,
        unlocked: !lockEnabled || sessionUnlocked,
        isOwner: true,
        configured,
        lockEnabled,
        standalone: true,
        ownerWorkspace: false
      };
    }

    if (action === 'setPin') {
      const pin = String(input?.pin ?? '');
      if (!/^\d{4}$/.test(pin)) {
        const err = new Error('Enter exactly four digits.');
        err.code = 'PIN_INVALID';
        throw err;
      }
      if (nativeStorage) {
        const res = await nativeStorage.savePin({ pin, enableLock: input?.enableLock !== false });
        if (!res?.ok) throw new Error(res?.error || 'Could not save code.');
        setSessionUnlocked(true);
        return { ok: true, configured: true, lockEnabled: input?.enableLock !== false };
      }
      const salt = randomHex(16);
      const pinHash = await pbkdf2Hex(pin, salt, 120000);
      writeSecurity({ lockEnabled: input?.enableLock !== false, salt, pinHash, iterations: 120000, failedAttempts: 0, lockedUntil: 0 });
      setSessionUnlocked(true);
      return { ok: true, configured: true, lockEnabled: input?.enableLock !== false };
    }

    if (action === 'setLockEnabled') {
      const enabled = !!input?.enabled;
      if (enabled && !configured) throw new Error('Set a 4-digit Omnitrix code first.');
      if (nativeStorage) {
        await nativeStorage.setLockEnabled({ enabled });
      }
      sec.lockEnabled = enabled;
      writeSecurity(sec);
      if (!enabled) setSessionUnlocked(true);
      return { ok: true, lockEnabled: enabled, configured };
    }

    if (action === 'lockNow') {
      setSessionUnlocked(false);
      return { ok: true };
    }

    if (action === 'verify') {
      if (!lockEnabled || sessionUnlocked) return { ok: true, unlocked: true };
      const nowSec = Math.floor(Date.now() / 1000);
      if (sec.lockedUntil && sec.lockedUntil > nowSec) {
        return { ok: false, retryAfter: sec.lockedUntil - nowSec };
      }
      const pin = String(input?.pin ?? '');
      if (!/^\d{4}$/.test(pin)) throw new Error('Enter the four-digit Omnitrix code.');
      if (nativeStorage) {
        const res = await nativeStorage.verifyPin({ pin });
        if (res?.ok) { setSessionUnlocked(true); return { ok: true, unlocked: true }; }
        return { ok: false, retryAfter: Number(res?.retryAfter || 0) };
      }
      if (!sec.salt || !sec.pinHash) {
        const err = new Error('The Omnitrix has not been configured yet.');
        err.code = 'PIN_NOT_CONFIGURED';
        throw err;
      }
      const candidate = await pbkdf2Hex(pin, sec.salt, sec.iterations || 120000);
      if (candidate === sec.pinHash) {
        sec.failedAttempts = 0; sec.lockedUntil = 0;
        writeSecurity(sec);
        setSessionUnlocked(true);
        return { ok: true, unlocked: true };
      }
      sec.failedAttempts = (sec.failedAttempts || 0) + 1;
      if (sec.failedAttempts >= 5) {
        sec.failedAttempts = 0;
        sec.lockedUntil = nowSec + 60;
      }
      writeSecurity(sec);
      return { ok: false, retryAfter: sec.lockedUntil > nowSec ? 60 : 0 };
    }

    if (action === 'members') {
      const prof = getLocalProfile();
      return {
        members: [{
          userId: LOCAL_UID,
          firstName: prof.name,
          lastName: '',
          username: prof.handle,
          enabled: true,
          unlocked: true,
          requested: false
        }]
      };
    }

    if (action === 'ownerSessions') return { sessions: [] };
    if (action === 'addMember' || action === 'revokeMember' || action === 'revokeOwnerWorkspace') {
      return { ok: true };
    }
    if (action === 'loginAsOwner') {
      return { ok: true, ownerWorkspace: false };
    }
    return { ok: true };
  }

  // ---- 6. Local Serverless Endpoint Router ---------------------------------
  async function dispatchLocalServerless(endpoint, input) {
    if (endpoint === 'access') return handleAccess(input);

    if (endpoint === 'notes') {
      if (input?.action === 'load') {
        const snap = await loadFeatureSnapshot('notes');
        // Migrate legacy local device notes if snapshot is empty
        let notes = Array.isArray(snap.data) ? snap.data : null;
        if (notes === null) {
          const legacy = readJson(LOCAL_SCOPE + 'shytphone-notes-v1', null) || readJson(LOCAL_SCOPE + 'shytphone-notes-unsynced-v1', null);
          notes = Array.isArray(legacy) ? legacy : [];
          if (notes.length) await saveFeatureSnapshot('notes', notes);
        }
        return { notes, updatedAt: snap.updatedAt || 0 };
      }
      if (input?.action === 'save') {
        const notes = Array.isArray(input.notes) ? input.notes : [];
        const res = await saveFeatureSnapshot('notes', notes, null, input.expectedUpdatedAt ?? null);
        return res.ok ? { ok: true, updatedAt: res.updatedAt } : { ok: false, conflict: !!res.conflict, updatedAt: res.updatedAt };
      }
    }

    if (endpoint === 'note_settings') {
      const act = String(input?.action || 'status');
      const nowSec = Math.floor(Date.now() / 1000);
      const mirror = readJson(NOTE_PIN_KEY, null);
      const mirrorConfigured = !!(mirror && mirror.salt && mirror.pinHash);

      /* Verifies against a stored PBKDF2 record and returns the refreshed copy
         (attempt counters, legacy-hash upgrade) without persisting it. */
      const verifyRecord = async (record, rawPin) => {
        if (!record || !record.salt || !record.pinHash) return { result: { ok: false, retryAfter: 0 }, record };
        if (record.lockedUntil && record.lockedUntil > nowSec) return { result: { ok: false, retryAfter: record.lockedUntil - nowSec }, record };
        const pin = String(rawPin ?? '');
        if (!/^\d{4}$/.test(pin)) return { result: { ok: false, retryAfter: 0 }, record };
        const candidate = record.iterations
          ? await pbkdf2Hex(pin, record.salt, record.iterations)
          : bytesToHex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(record.salt + ':' + pin))));
        if (candidate === record.pinHash) {
          const updated = record.iterations
            ? { ...record, failedAttempts: 0, lockedUntil: 0 }
            : { salt: record.salt, pinHash: await pbkdf2Hex(pin, record.salt, 120000), iterations: 120000, failedAttempts: 0, lockedUntil: 0 };
          return { result: { ok: true, retryAfter: 0 }, record: updated };
        }
        const nextFailed = (Number(record.failedAttempts) || 0) + 1;
        const lockedUntil = nextFailed >= 5 ? nowSec + 60 : 0;
        return { result: { ok: false, retryAfter: lockedUntil > nowSec ? 60 : 0 }, record: { ...record, failedAttempts: nextFailed >= 5 ? 0 : nextFailed, lockedUntil } };
      };
      const verifyAndPersist = async (record, rawPin) => {
        const { result, record: updated } = await verifyRecord(record, rawPin);
        if (updated) writeJson(NOTE_PIN_KEY, updated);
        return result;
      };
      const storePin = async pin => {
        const salt = randomHex(16), iterations = 120000;
        const record = { salt, pinHash: await pbkdf2Hex(pin, salt, iterations), iterations, failedAttempts: 0, lockedUntil: 0 };
        writeJson(NOTE_PIN_KEY, record);
        if (nativeStorage) {
          const pushed = await pushNotePinToNative(record);
          if (!pushed) { try { await nativeStorage.createNotePin({ scope: LOCAL_SCOPE, pin }); } catch (_) {} }
        }
        return record;
      };

      if (act === 'status' || act === 'load') {
        if (nativeStorage) {
          let st = null;
          try { st = await nativeStorage.getNotePinState({ scope: LOCAL_SCOPE }); } catch (_) {}
          if (st?.configured) return { configured: true, failedAttempts: Number(st.failedAttempts) || 0, lockedUntil: Number(st.lockedUntil) || 0 };
          // The SQLite row is gone but the durable mirror survived: restore it.
          if (mirrorConfigured && await pushNotePinToNative(mirror)) return { configured: true, failedAttempts: 0, lockedUntil: 0 };
        }
        return {
          configured: mirrorConfigured,
          failedAttempts: Number(mirror?.failedAttempts) || 0,
          lockedUntil: Number(mirror?.lockedUntil) || 0
        };
      }
      if (act === 'create') {
        const pin = String(input?.pin ?? '');
        if (!/^\d{4}$/.test(pin)) return { ok: false, error: 'Enter exactly 4 numeric digits.' };
        await storePin(pin);
        return { ok: true, configured: true };
      }
      if (act === 'verify') {
        if (mirrorConfigured) return await verifyAndPersist(readJson(NOTE_PIN_KEY, mirror), input?.pin);
        // A passcode created by an older build lives only in the SQLite row.
        if (nativeStorage) { try { return await nativeStorage.verifyNotePin({ scope: LOCAL_SCOPE, pin: String(input?.pin ?? '') }); } catch (_) {} }
        return { ok: false, retryAfter: 0 };
      }
      if (act === 'change') {
        const newPin = String(input?.newPin ?? '');
        if (!/^\d{4}$/.test(newPin)) return { ok: false, error: 'New passcode must be 4 numeric digits.' };
        if (mirrorConfigured) {
          const check = await verifyAndPersist(readJson(NOTE_PIN_KEY, mirror), input?.currentPin);
          if (!check.ok) return { ok: false, retryAfter: check.retryAfter || 0, error: check.retryAfter ? `Too many attempts. Try again in ${check.retryAfter}s.` : 'Current passcode is incorrect.' };
        } else if (nativeStorage) {
          let nativeConfigured = false;
          try { nativeConfigured = !!((await nativeStorage.getNotePinState({ scope: LOCAL_SCOPE }))?.configured); } catch (_) {}
          if (nativeConfigured) {
            let check = { ok: false, retryAfter: 0 };
            try { check = await nativeStorage.verifyNotePin({ scope: LOCAL_SCOPE, pin: String(input?.currentPin ?? '') }); } catch (_) {}
            if (!check?.ok) return { ok: false, retryAfter: check?.retryAfter || 0, error: check?.retryAfter ? `Too many attempts. Try again in ${check.retryAfter}s.` : 'Current passcode is incorrect.' };
          }
        }
        await storePin(newPin);
        return { ok: true, configured: true };
      }
      if (act === 'reset') {
        try { localStorage.removeItem(NOTE_PIN_KEY); } catch (_) {}
        if (nativeStorage) { try { await nativeStorage.resetNotePin({ scope: LOCAL_SCOPE }); } catch (_) {} }
        return { ok: true, configured: false };
      }
    }

    if (endpoint === 'todos') {
      if (input?.action === 'load') {
        const snap = await loadFeatureSnapshot('todos');
        return { data: snap.data, revision: snap.revision };
      }
      if (input?.action === 'save') {
        const res = await saveFeatureSnapshot('todos', input.data, input.revision ?? null, null);
        return res.ok ? { ok: true, revision: res.revision } : { ok: false, conflict: !!res.conflict, revision: res.revision };
      }
    }

    if (endpoint === 'griply') {
      if (input?.action === 'load') {
        const snap = await loadFeatureSnapshot('griply');
        return { data: snap.data, revision: snap.revision, updatedAt: snap.updatedAt || 0 };
      }
      if (input?.action === 'save') {
        const data = input?.data;
        const validator = window.GriplyCore?.validateDocument;
        if (typeof validator !== 'function') return { ok: false, error: 'Griply data validator is unavailable.' };
        const validation = validator(data);
        if (!validation.ok) return { ok: false, error: validation.error || 'Invalid Griply data.' };
        const res = await saveFeatureSnapshot('griply', data, input.revision ?? null, null);
        return res.ok
          ? { ok: true, revision: res.revision, updatedAt: res.updatedAt }
          : { ok: false, conflict: !!res.conflict, revision: res.revision, updatedAt: res.updatedAt };
      }
    }

    if (endpoint === 'goals') {
      if (input?.action === 'load') {
        const snap = await loadFeatureSnapshot('goals');
        const payload = snap.data && typeof snap.data === 'object' ? snap.data : { goals: [], tasks: [] };
        return { goals: Array.isArray(payload.goals) ? payload.goals : [], tasks: Array.isArray(payload.tasks) ? payload.tasks : [], revision: snap.revision };
      }
      if (input?.action === 'save') {
        const res = await saveFeatureSnapshot('goals', { goals: input.goals || [], tasks: input.tasks || [] }, input.revision ?? null, null);
        return res.ok ? { ok: true, revision: res.revision } : { ok: false, conflict: !!res.conflict, revision: res.revision };
      }
    }

    if (endpoint === 'shytlyf' || endpoint === 'sheeshlyf' || endpoint === 'sheeshlyf2') {
      if (input?.action === 'load') {
        const snap = await loadFeatureSnapshot(endpoint);
        return { data: snap.data, updatedAt: snap.updatedAt || 0 };
      }
      if (input?.action === 'save') {
        const res = await saveFeatureSnapshot(endpoint, input.data, null, input.expectedUpdatedAt ?? null);
        return res.ok ? { ok: true, updatedAt: res.updatedAt } : { ok: false, conflict: !!res.conflict, updatedAt: res.updatedAt };
      }
    }

    if (endpoint === 'claude_journal' || endpoint === 'claude_journal2') {
      if (input?.action === 'load') {
        const snap = await loadFeatureSnapshot(endpoint);
        return { entries: Array.isArray(snap.data) ? snap.data : [], updatedAt: snap.updatedAt || 0 };
      }
      if (input?.action === 'save') {
        const entries = Array.isArray(input.entries) ? input.entries : [];
        const res = await saveFeatureSnapshot(endpoint, entries, null, input.expectedUpdatedAt ?? null);
        return res.ok ? { ok: true, updatedAt: res.updatedAt } : { ok: false, conflict: !!res.conflict, updatedAt: res.updatedAt };
      }
    }

    if (endpoint === 'journal_media') {
      const action = input?.action || 'get';
      if (action === 'upload') {
        if (nativeMedia) {
          const res = await nativeMedia.saveJournalMedia({ dataUrl: String(input.dataUrl || '') });
          return res;
        }
        const id = await idbAdd('journal_media', { dataUrl: String(input.dataUrl || ''), createdAt: Date.now() });
        return { id, mimeType: 'image/jpeg', size: String(input.dataUrl || '').length };
      }
      if (action === 'get') {
        const ids = Array.isArray(input?.ids) ? input.ids : [];
        if (nativeMedia) {
          return await nativeMedia.getJournalMedia({ ids });
        }
        const items = [];
        for (const id of ids) {
          const row = await idbGet('journal_media', id);
          if (row?.dataUrl) items.push({ id: row.id, dataUrl: row.dataUrl });
        }
        return { items };
      }
      if (action === 'delete') {
        if (nativeMedia) return await nativeMedia.deleteMedia({ kind: 'journal_media', ids: [Number(input?.id)] });
        await idbDelete('journal_media', input?.id);
        return { ok: true, id: Number(input?.id) };
      }
    }

    if (endpoint === 'gallery') {
      const offset = Number.isSafeInteger(input?.offset) && input.offset >= 0 ? input.offset : 0;
      const limit = 12;
      if (nativeMedia) {
        return await nativeMedia.listGallery({ offset, limit });
      }
      const all = (await idbGetAll('gallery')).sort((a, b) => (b.date || 0) - (a.date || 0));
      const slice = all.slice(offset, offset + limit);
      return {
        items: slice,
        count: slice.length,
        indexedCount: all.length,
        nextOffset: offset + slice.length < all.length ? offset + slice.length : null,
        failedCount: 0,
        failedItems: [],
        isAdmin: true,
        channelStatus: 'local',
        channelError: null,
        standalone: true
      };
    }

    if (endpoint === 'gallery_delete') {
      const ids = Array.isArray(input?.ids) ? input.ids.map(Number).filter(n => Number.isSafeInteger(n) && n > 0) : [];
      if (nativeMedia) return await nativeMedia.deleteMedia({ kind: 'gallery', ids });
      const deleted = [];
      for (const id of ids) {
        if (await idbDelete('gallery', id)) deleted.push(id);
      }
      return { deleted, failed: [] };
    }

    if (endpoint === 'music') {
      if (input?.action === 'playlists') {
        const snap = await loadFeatureSnapshot('music_playlists');
        return { playlists: Array.isArray(snap.data) ? snap.data : [], revision: snap.revision };
      }
      if (input?.action === 'savePlaylists') {
        const playlists = Array.isArray(input.playlists) ? input.playlists : [];
        const res = await saveFeatureSnapshot('music_playlists', playlists, input.revision ?? null, null);
        return res.ok ? { ok: true, revision: res.revision, count: playlists.length } : { ok: false, conflict: !!res.conflict, revision: res.revision };
      }
      if (input?.action === 'chunk') {
        const trackId = Number(input.trackId), offset = Number(input.offset) || 0;
        const CHUNK_BYTES = 1024 * 1024;
        if (nativeMedia) {
          return await nativeMedia.readMusicChunk({ trackId, offset, length: CHUNK_BYTES });
        }
        const row = await idbGet('music', trackId);
        if (!row || !row.buffer) return { error: { code: 'TRACK_NOT_FOUND', message: 'Track not found in local library.' } };
        const buf = row.buffer instanceof ArrayBuffer ? row.buffer : new Uint8Array(row.buffer).buffer;
        const total = buf.byteLength;
        if (offset >= total) return { error: { code: 'INVALID_CHUNK_OFFSET', message: 'Chunk outside track bounds.' } };
        const end = Math.min(total, offset + CHUNK_BYTES);
        return {
          ok: true,
          trackId,
          totalBytes: total,
          offset,
          nextOffset: end < total ? end : null,
          mimeType: row.mimeType || 'audio/mpeg',
          chunkBase64: arrayBufferToBase64(buf.slice(offset, end))
        };
      }
      const offset = Number.isSafeInteger(input?.offset) && input.offset >= 0 ? input.offset : 0;
      const limit = 20;
      if (nativeMedia) {
        return await nativeMedia.listMusic({ offset, limit });
      }
      const all = (await idbGetAll('music')).sort((a, b) => (b.date || 0) - (a.date || 0));
      const slice = all.slice(offset, offset + limit).map(t => ({
        id: t.id,
        title: t.title || t.fileName || 'Untitled track',
        artist: t.artist || '',
        duration: t.duration || 0,
        mimeType: t.mimeType || 'audio/mpeg',
        fileName: t.fileName || '',
        fileSize: t.fileSize || 0,
        storedLocation: 'indexeddb://music/' + t.id,
        dbStatus: 'indexed',
        date: t.date || 0
      }));
      return {
        items: slice,
        count: slice.length,
        indexedCount: all.length,
        nextOffset: offset + slice.length < all.length ? offset + slice.length : null,
        storage: { status: 'local', isAdmin: true, error: null },
        standalone: true,
        diagnostic: { code: 'MUSIC_LOCAL_READY', stage: 'local_library', indexedTracks: all.length, storageStatus: 'local', storageAdmin: true, storageError: null }
      };
    }

    if (endpoint === 'preferences') {
      if (input?.action === 'load') {
        const snap = await loadFeatureSnapshot('preferences');
        return { data: snap.data, revision: snap.revision };
      }
      if (input?.action === 'save') {
        const res = await saveFeatureSnapshot('preferences', input.data, input.revision ?? null, null);
        return res.ok ? { ok: true, revision: res.revision } : { ok: false, conflict: !!res.conflict, revision: res.revision };
      }
    }

    throw new Error('Unknown endpoint: ' + endpoint);
  }

  // ---- 7. Telegram.WebApp Compatibility Shim (when not in real Telegram) ---
  function getLocalProfile() {
    const p = readJson(PROFILE_KEY, null);
    return {
      name: String(p?.name || 'Sheesh').slice(0, 48),
      handle: String(p?.handle || 'sheesh').slice(0, 32)
    };
  }
  function saveLocalProfile(name, handle) {
    const clean = {
      name: String(name || 'Sheesh').trim().slice(0, 48) || 'Sheesh',
      handle: String(handle || 'sheesh').trim().replace(/^@/, '').slice(0, 32) || 'sheesh'
    };
    writeJson(PROFILE_KEY, clean);
    return clean;
  }

  let backCallback = null;
  if (!hasGenuineTelegram) {
    const prof = getLocalProfile();
    window.Telegram = window.Telegram || {};
    window.Telegram.WebApp = {
      __isSheeshShim: true,
      initData: '',
      initDataUnsafe: {
        user: {
          id: LOCAL_UID,
          first_name: prof.name,
          last_name: '',
          username: prof.handle
        }
      },
      platform: isNativeAndroid ? 'android' : 'web',
      version: '7.0',
      ready() {},
      expand() {},
      disableVerticalSwipes() {},
      setHeaderColor() {},
      setBackgroundColor() {},
      openLink(url) {
        if (!/^https?:\/\//i.test(String(url || ''))) return;
        window.open(url, '_blank', 'noopener');
      },
      showAlert(msg) {
        try { alert(String(msg || '')); } catch (_) {}
      },
      showPopup(opts) {
        try { alert(String(opts?.message || opts?.title || '')); } catch (_) {}
      },
      BackButton: {
        show() {},
        hide() {},
        onClick(cb) { backCallback = typeof cb === 'function' ? cb : null; }
      },
      HapticFeedback: {
        impactOccurred(style) {
          if (capPlugins.Haptics?.impact) {
            const map = { light: 'LIGHT', medium: 'MEDIUM', heavy: 'HEAVY', rigid: 'HEAVY', soft: 'LIGHT' };
            capPlugins.Haptics.impact({ style: map[style] || 'LIGHT' }).catch(() => {});
          } else {
            try { navigator.vibrate?.(style === 'heavy' ? 24 : 10); } catch (_) {}
          }
        },
        selectionChanged() {
          if (capPlugins.Haptics?.selectionChanged) capPlugins.Haptics.selectionChanged().catch(() => {});
          else { try { navigator.vibrate?.(5); } catch (_) {} }
        },
        notificationOccurred(type) {
          if (capPlugins.Haptics?.notification) {
            const map = { success: 'SUCCESS', warning: 'WARNING', error: 'ERROR' };
            capPlugins.Haptics.notification({ type: map[type] || 'SUCCESS' }).catch(() => {});
          } else {
            try { navigator.vibrate?.(type === 'error' ? [40, 30, 40] : 18); } catch (_) {}
          }
        }
      },
      Serverless: {
        call(endpoint, input, callback) {
          Promise.resolve()
            .then(() => dispatchLocalServerless(String(endpoint || ''), input || {}))
            .then(result => callback?.(null, { result }))
            .catch(err => callback?.(err instanceof Error ? err : new Error(String(err || 'Request failed'))));
        }
      }
    };
  }

  // ---- 8. Public SheeshPlatform API (SAF, Media Import, Native Features) ---
  function pickBrowserFiles(accept, multiple = true) {
    return new Promise(resolve => {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = accept;
      input.multiple = !!multiple;
      input.style.display = 'none';
      document.body.appendChild(input);
      let settled = false;
      const done = files => {
        if (settled) return;
        settled = true;
        input.remove();
        resolve(files);
      };
      input.addEventListener('change', () => done([...(input.files || [])]));
      window.addEventListener('focus', () => setTimeout(() => { if (!input.files?.length) done([]); }, 400), { once: true });
      input.click();
    });
  }

  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Could not read file'));
      reader.readAsDataURL(file);
    });
  }

  function probeAudioDuration(file) {
    return new Promise(resolve => {
      try {
        const url = URL.createObjectURL(file);
        const audio = document.createElement('audio');
        audio.preload = 'metadata';
        const cleanup = dur => { URL.revokeObjectURL(url); resolve(Number.isFinite(dur) ? Math.round(dur) : 0); };
        audio.onloadedmetadata = () => cleanup(audio.duration);
        audio.onerror = () => cleanup(0);
        setTimeout(() => cleanup(0), 2500);
        audio.src = url;
      } catch (_) { resolve(0); }
    });
  }

  async function importGalleryPhotos() {
    if (nativeMedia) {
      return await nativeMedia.importGalleryPhotos();
    }
    const files = await pickBrowserFiles('image/*,video/*', true);
    if (!files.length) return { imported: 0, cancelled: true };
    let imported = 0;
    for (const file of files) {
      if (!isGalleryMime(file.type)) continue;
      const video = isVideoMime(file.type);
      const dataUrl = await fileToDataUrl(file);
      await idbAdd('gallery', {
        type: video ? 'video' : 'photo',
        mimeType: file.type || (video ? 'video/mp4' : 'image/jpeg'),
        dataUrl,
        caption: file.name.replace(/\.[^.]+$/, ''),
        date: Math.floor(Date.now() / 1000)
      });
      imported++;
    }
    return { imported };
  }

  /**
   * Import media that arrived as `data:` URLs (share sheet, drag & drop).
   * The gallery used to be a localStorage-only side store, so shared media
   * never reached the single Gallery implementation. Everything funnels here.
   * @param {string[]} dataUrls
   */
  async function importGalleryDataUrls(dataUrls) {
    const list = (Array.isArray(dataUrls) ? dataUrls : []).map(splitDataUrl).filter(Boolean)
      .filter(item => isGalleryMime(item.mimeType));
    if (!list.length) return { imported: 0, skipped: 0, failed: 0 };
    if (nativeMedia && !nativeMedia.importSharedMedia) {
      // The native gallery reads its own database, so an IndexedDB fallback here
      // would silently store media nobody can see. Say so instead.
      return { imported: 0, skipped: 0, failed: list.length, errors: ['This app build cannot import shared media. Update Sheesh\'s Phone.'] };
    }
    if (nativeMedia?.importSharedMedia) {
      const res = await nativeMedia.importSharedMedia({
        kind: 'gallery',
        items: list.map((item, index) => ({
          fileName: `shared_${Date.now()}_${index}`,
          mimeType: item.mimeType,
          contentBase64: item.base64
        }))
      });
      return res || { imported: 0, skipped: 0, failed: list.length };
    }
    let imported = 0, failed = 0;
    for (const item of list) {
      try {
        await idbAdd('gallery', {
          type: isVideoMime(item.mimeType) ? 'video' : 'photo',
          mimeType: item.mimeType,
          dataUrl: `data:${item.mimeType};base64,${item.base64}`,
          caption: 'Shared media',
          date: Math.floor(Date.now() / 1000)
        });
        imported++;
      } catch (_) { failed++; }
    }
    return { imported, skipped: 0, failed };
  }

  /**
   * Add tracks handed over by the Android share sheet (already `data:` URLs).
   * Before this existed the v2 player opened and then showed nothing.
   */
  async function importSharedMusic(input) {
    const raw = Array.isArray(input) ? input : (input?.tracks || []);
    const list = raw.map(entry => {
      if (typeof entry === 'string') return splitDataUrl(entry);
      if (entry?.dataUrl) return splitDataUrl(entry.dataUrl);
      if (entry?.contentBase64) return { mimeType: entry.mimeType || 'audio/mpeg', base64: entry.contentBase64, fileName: entry.fileName };
      return null;
    }).filter(Boolean).filter(item => /^audio\//.test(item.mimeType) || !item.mimeType);
    if (!list.length) return { imported: 0, skipped: 0, failed: 0 };
    if (nativeMedia && !nativeMedia.importSharedMedia) {
      return { imported: 0, skipped: 0, failed: list.length, errors: ['This app build cannot store shared audio. Update Sheesh\'s Phone.'] };
    }
    if (nativeMedia?.importSharedMedia) {
      const res = await nativeMedia.importSharedMedia({
        kind: 'music',
        items: list.map((item, index) => ({
          fileName: item.fileName || `shared_track_${Date.now()}_${index}`,
          mimeType: item.mimeType || 'audio/mpeg',
          contentBase64: item.base64
        }))
      });
      return res || { imported: 0, skipped: 0, failed: list.length };
    }
    let imported = 0, failed = 0;
    for (const item of list) {
      try {
        const buffer = base64ToArrayBuffer(item.base64);
        if (!buffer.byteLength) { failed++; continue; }
        const name = item.fileName || `Shared track ${new Date().toLocaleTimeString()}`;
        const cleanName = name.replace(/\.[^.]+$/, '');
        const parts = cleanName.split(' - ');
        await idbAdd('music', {
          fileName: name,
          title: (parts.length > 1 ? parts.slice(1).join(' - ').trim() : cleanName) || 'Untitled track',
          artist: parts.length > 1 ? parts[0].trim() : '',
          duration: 0,
          mimeType: item.mimeType || 'audio/mpeg',
          fileSize: buffer.byteLength,
          date: Math.floor(Date.now() / 1000),
          buffer
        });
        imported++;
      } catch (_) { failed++; }
    }
    return { imported, skipped: 0, failed };
  }

  /** Files dropped onto the player (drag & drop on desktop). */
  async function importLocalMusicFiles(files) {
    const list = Array.from(files || []).filter(file => file && /^audio\//i.test(file.type || ''));
    if (!list.length) return { imported: 0, skipped: 0, failed: 0 };
    if (nativeMedia?.importSharedMedia) {
      const items = [];
      for (const file of list) {
        const buffer = await file.arrayBuffer();
        items.push({ fileName: file.name, mimeType: file.type || 'audio/mpeg', contentBase64: arrayBufferToBase64(buffer) });
      }
      const res = await nativeMedia.importSharedMedia({ kind: 'music', items });
      return res || { imported: 0, skipped: 0, failed: list.length };
    }
    let imported = 0, failed = 0;
    for (const file of list) {
      try {
        const buffer = await file.arrayBuffer();
        const duration = await probeAudioDuration(file);
        const cleanName = file.name.replace(/\.[^.]+$/, '');
        const parts = cleanName.split(' - ');
        await idbAdd('music', {
          fileName: file.name,
          title: (parts.length > 1 ? parts.slice(1).join(' - ').trim() : cleanName) || 'Untitled track',
          artist: parts.length > 1 ? parts[0].trim() : '',
          duration,
          mimeType: file.type || 'audio/mpeg',
          fileSize: file.size,
          date: Math.floor(Date.now() / 1000),
          buffer
        });
        imported++;
      } catch (_) { failed++; }
    }
    return { imported, skipped: 0, failed };
  }

  async function importMusicFiles() {
    if (nativeMedia) {
      return await nativeMedia.importMusicFiles();
    }
    const files = await pickBrowserFiles('audio/*,.mp3,.m4a,.wav,.ogg,.flac,.aac', true);
    if (!files.length) return { imported: 0, cancelled: true };
    let imported = 0;
    for (const file of files) {
      const buffer = await file.arrayBuffer();
      const duration = await probeAudioDuration(file);
      const cleanName = file.name.replace(/\.[^.]+$/, '');
      const parts = cleanName.split(' - ');
      const artist = parts.length > 1 ? parts[0].trim() : '';
      const title = parts.length > 1 ? parts.slice(1).join(' - ').trim() : cleanName;
      await idbAdd('music', {
        fileName: file.name,
        title: title || cleanName || 'Untitled track',
        artist,
        duration,
        mimeType: file.type || 'audio/mpeg',
        fileSize: file.size,
        date: Math.floor(Date.now() / 1000),
        buffer
      });
      imported++;
    }
    return { imported };
  }

  async function importMusicFolder() {
    if (nativeMedia) {
      return await nativeMedia.importMusicFolder();
    }
    return importMusicFiles();
  }

  async function deleteMusicTrack(trackId) {
    if (nativeMedia) return await nativeMedia.deleteMedia({ kind: 'music', ids: [Number(trackId)] });
    return await idbDelete('music', trackId);
  }

  async function exportDocument(filename, content, mimeType = 'application/json') {
    const text = typeof content === 'string' ? content : JSON.stringify(content, null, 2);
    if (nativeStorage) {
      try {
        const bytes = new TextEncoder().encode(text);
        const contentBase64 = arrayBufferToBase64(bytes.buffer);
        const res = await nativeStorage.exportFile({ filename, mimeType, contentBase64 });
        if (res?.ok) return res;
        if (res?.cancelled) return res;
      } catch (err) {
        console.warn('Native SAF export fallback to blob', err);
      }
    }
    const blob = new Blob([text], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return { ok: true };
  }

  async function exportWorkspaceBackup() {
    const data = {};
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(LOCAL_SCOPE) || k.startsWith('shytphone') || k.startsWith('sheeshphone'))) {
        data[k] = localStorage.getItem(k);
      }
    }
    const payload = {
      app: "Sheesh's Phone",
      version: 1,
      exportedAt: new Date().toISOString(),
      kv: data
    };
    const dateTag = new Date().toISOString().slice(0, 10);
    return exportDocument('sheeshs-phone-backup-' + dateTag + '.json', JSON.stringify(payload, null, 2), 'application/json');
  }

  async function importWorkspaceBackup() {
    let raw = '';
    if (nativeStorage) {
      const res = await nativeStorage.pickJsonFile();
      if (res?.cancelled) return { imported: 0, cancelled: true };
      raw = res?.text || '';
    } else {
      const files = await pickBrowserFiles('application/json,.json', false);
      if (!files.length) return { imported: 0, cancelled: true };
      raw = await files[0].text();
    }
    const parsed = JSON.parse(raw);
    const kv = parsed?.kv && typeof parsed.kv === 'object' ? parsed.kv : parsed;
    if (!kv || typeof kv !== 'object' || Array.isArray(kv)) throw new Error('Invalid backup format.');
    let count = 0;
    for (const [k, v] of Object.entries(kv)) {
      if (typeof k !== 'string' || typeof v !== 'string') continue;
      if (k.startsWith('shytphone') || k.startsWith('sheeshphone')) {
        localStorage.setItem(k, v);
        count++;
      }
    }
    return { imported: count };
  }

  async function shareText({ title, text, url }) {
    if (capPlugins.Share?.share) {
      try { await capPlugins.Share.share({ title, text, url }); return true; } catch (_) {}
    }
    if (navigator.share) {
      try { await navigator.share({ title, text, url }); return true; } catch (_) {}
    }
    if (capPlugins.Clipboard?.write) {
      try { await capPlugins.Clipboard.write({ string: [title, text, url].filter(Boolean).join('\n') }); return true; } catch (_) {}
    }
    if (navigator.clipboard?.writeText) {
      try { await navigator.clipboard.writeText([title, text, url].filter(Boolean).join('\n')); return true; } catch (_) {}
    }
    return false;
  }

  async function syncRumiReminders(accountId, reminders, policy) {
    if (!capPlugins.RumiDaily?.syncReminders) return {ok:false, unsupported:true};
    try { return await capPlugins.RumiDaily.syncReminders({accountId:String(accountId||''),payload:JSON.stringify({reminders:Array.isArray(reminders)?reminders:[],policy:policy&&typeof policy==='object'?policy:{}})}); }
    catch (_) { return {ok:false}; }
  }
  async function syncRumiDailyReport(accountId, config, snapshot) {
    if (!capPlugins.RumiDaily?.syncDailyReport) return {ok:false, unsupported:true};
    try {
      return await capPlugins.RumiDaily.syncDailyReport({
        accountId:String(accountId||''),
        config:JSON.stringify(config&&typeof config==='object'?config:{}),
        snapshot:snapshot&&typeof snapshot==='object'?JSON.stringify(snapshot):''
      });
    } catch (_) { return {ok:false}; }
  }
  async function getPendingRumiDailyReports(accountId) {
    try { return await capPlugins.RumiDaily?.getPendingDailyReports?.({accountId:String(accountId||'')}) || {reports:[]}; }
    catch (_) { return {reports:[]}; }
  }
  async function acknowledgeRumiDailyReport(accountId, reportId, date) {
    try { return await capPlugins.RumiDaily?.acknowledgeDailyReport?.({accountId:String(accountId||''),reportId:String(reportId||''),date:String(date||'')}) || {ok:false}; }
    catch (_) { return {ok:false}; }
  }
  async function getRumiReminderStatus() {
    try { return await capPlugins.RumiDaily?.getStatus?.() || {supported:false,notificationsEnabled:false}; }
    catch (_) { return {supported:false,notificationsEnabled:false}; }
  }
  async function requestRumiReminderPermission() {
    try { return await capPlugins.RumiDaily?.requestNotificationPermission?.() || {granted:false}; }
    catch (_) { return {granted:false}; }
  }

  async function notifyNative({ title, body, id }) {
    if (!capPlugins.LocalNotifications) return;
    try {
      const perm = await capPlugins.LocalNotifications.checkPermissions();
      if (perm?.display === 'granted') {
        await capPlugins.LocalNotifications.schedule({
          notifications: [{
            id: Number(id) || Math.floor(Math.random() * 1000000),
            title: String(title || "Sheesh's Phone"),
            body: String(body || ''),
            schedule: { at: new Date(Date.now() + 200) }
          }]
        });
      }
    } catch (_) {}
  }

  function syncThemeWithNative(theme) {
    const isLight = theme === 'light';
    if (capPlugins.StatusBar) {
      try {
        capPlugins.StatusBar.setStyle({ style: isLight ? 'LIGHT' : 'DARK' }).catch(() => {});
        capPlugins.StatusBar.setBackgroundColor({ color: isLight ? '#f2f3f7' : '#11131b' }).catch(() => {});
      } catch (_) {}
    }
    if (nativeDevice?.setSystemBarsTheme) {
      nativeDevice.setSystemBarsTheme({ light: isLight }).catch(() => {});
    }
  }

  // ---- 9. Native Capacitor Lifecycle (Back button, StatusBar, Splash) ------
  let lastBackHandledAt = 0;
  function handleAndroidBack(canGoBack = false) {
    const now = Date.now();
    if (now - lastBackHandledAt < 80) return;
    lastBackHandledAt = now;
    if (typeof window.SheeshNavigateBack === 'function') {
      const handled = window.SheeshNavigateBack();
      if (handled) return;
    } else if (backCallback) {
      backCallback();
      return;
    }
    if (canGoBack) {
      window.history.back();
      return;
    }
    const appPlugin = window.Capacitor?.Plugins?.App || capPlugins.App;
    appPlugin?.minimizeApp?.();
  }

  let capBackAttached = false;
  function attachCapBackListener() {
    const appPlugin = window.Capacitor?.Plugins?.App || capPlugins.App;
    if (!capBackAttached && appPlugin?.addListener) {
      capBackAttached = true;
      appPlugin.addListener('backButton', ({ canGoBack }) => handleAndroidBack(!!canGoBack));
    }
  }
  attachCapBackListener();
  document.addEventListener('DOMContentLoaded', attachCapBackListener, { once: true });
  document.addEventListener('backbutton', () => handleAndroidBack(false));

  if (capPlugins.SplashScreen?.hide) {
    window.addEventListener('load', () => {
      setTimeout(() => capPlugins.SplashScreen.hide().catch(() => {}), 150);
    }, { once: true });
  }

  const getRumiPlugin = () => window.Capacitor?.Plugins?.RumiOverlay || capPlugins.RumiOverlay || null;
  const rumiOverlay = {
    isSupported: () => !!getRumiPlugin(),
    async getStatus() {
      const p = getRumiPlugin();
      return p ? await p.getStatus() : {
        supported: false,
        canDrawOverlays: false,
        notificationGranted: false,
        notificationListenerGranted: false,
        usageAccessGranted: false,
        accessibilityGranted: false,
        running: false,
        enabled: false,
        hidden: false,
        sizeDp: 88,
        opacity: 1,
        speechBubbles: true,
        contextState: 'IDLE',
        settings: {}
      };
    },
    async getMascot() {
      const p = getRumiPlugin();
      return p && p.getMascot ? await p.getMascot() : { mascot: null, unsupported: true };
    },
    async setMascot(mascot) {
      const p = getRumiPlugin();
      return p && p.setMascot ? await p.setMascot({ mascot }) : { ok: false, unsupported: true };
    },
    async openOverlaySettings() {
      const p = getRumiPlugin();
      return p ? await p.openOverlaySettings() : { opened: false };
    },
    async openAppInfo() {
      const p = getRumiPlugin();
      return p ? await p.openAppInfo() : { opened: false };
    },
    async openNotificationListenerSettings() {
      const p = getRumiPlugin();
      return p?.openNotificationListenerSettings ? await p.openNotificationListenerSettings() : { opened: false };
    },
    async openUsageAccessSettings() {
      const p = getRumiPlugin();
      return p?.openUsageAccessSettings ? await p.openUsageAccessSettings() : { opened: false };
    },
    async openAccessibilitySettings() {
      const p = getRumiPlugin();
      return p?.openAccessibilitySettings ? await p.openAccessibilitySettings() : { opened: false };
    },
    async getHomeProfile(accountId) {
      const p = getRumiPlugin();
      return p?.getHomeProfile ? await p.getHomeProfile({ accountId: String(accountId || 'guest') }) : null;
    },
    async saveHomeProfile(profile, accountId) {
      const p = getRumiPlugin();
      return p?.saveHomeProfile ? await p.saveHomeProfile({ profile: profile || {}, accountId: String(accountId || 'guest') }) : { ok: false };
    },
    async getContextSettings() {
      const p = getRumiPlugin();
      return p?.getContextSettings ? await p.getContextSettings() : {};
    },
    async updateContextSettings(cfg) {
      const p = getRumiPlugin();
      return p?.updateContextSettings ? await p.updateContextSettings(cfg || {}) : { ok: false };
    },
    async getAppProfiles() {
      const p = getRumiPlugin();
      return p?.getAppProfiles ? await p.getAppProfiles() : { profiles: [] };
    },
    async saveAppProfile(profile) {
      const p = getRumiPlugin();
      return p?.saveAppProfile ? await p.saveAppProfile(profile || {}) : { ok: false };
    },
    async removeAppProfile(packageName) {
      const p = getRumiPlugin();
      return p?.removeAppProfile ? await p.removeAppProfile({ packageName }) : { ok: false };
    },
    async getContextState() {
      const p = getRumiPlugin();
      return p?.getContextState ? await p.getContextState() : { state: 'IDLE' };
    },
    async reportInAppTyping(active) {
      const p = getRumiPlugin();
      return p?.reportInAppTyping ? await p.reportInAppTyping({ active: !!active }) : { ok: false };
    },
    async syncState(state) {
      const p = getRumiPlugin();
      return p?.syncState ? await p.syncState(state || {}) : { ok: false };
    },
    async requestNotificationPermission() {
      const p = getRumiPlugin();
      return p ? await p.requestNotificationPermission() : { granted: true };
    },
    async startFloating() {
      const p = getRumiPlugin();
      return p ? await p.startFloating() : { ok: false };
    },
    async stopFloating() {
      const p = getRumiPlugin();
      return p ? await p.stopFloating() : { ok: false };
    },
    async setHidden(hidden) {
      const p = getRumiPlugin();
      return p ? await p.setHidden({ hidden: !!hidden }) : { ok: false };
    },
    async resetPosition() {
      const p = getRumiPlugin();
      return p ? await p.resetPosition() : { ok: false };
    },
    async updateConfig(cfg) {
      const p = getRumiPlugin();
      return p ? await p.updateConfig(cfg || {}) : { ok: false };
    },
    /** Ask the single floating companion to show a mood and/or a speech bubble. */
    async react(opts) {
      const p = getRumiPlugin();
      return p?.react ? await p.react(opts || {}) : { ok: false };
    },
    /** Pet / feed / play / sleep / wake on the floating companion. */
    async performAction(action) {
      const p = getRumiPlugin();
      return p?.performAction ? await p.performAction({ action: String(action || '') }) : { ok: false };
    },
    /** Pin a Rumi shortcut to the launcher through Android's shortcut API. */
    async createHomeShortcut(page) {
      const p = getRumiPlugin();
      return p?.createHomeShortcut ? await p.createHomeShortcut({ page: String(page || 'home') }) : { ok: false, supported: false, reason: 'unavailable' };
    },
    async getShortcutSupport() {
      const p = getRumiPlugin();
      return p?.getShortcutSupport ? await p.getShortcutSupport() : { supported: false, pages: [] };
    },
    async getToolkitConfig() {
      const p = getRumiPlugin();
      return p?.getToolkitConfig ? await p.getToolkitConfig() : { openGesture: 'long_press', slots: [], catalog: [] };
    },
    async saveToolkitSlots(slots) {
      const p = getRumiPlugin();
      return p?.saveToolkitSlots ? await p.saveToolkitSlots({ slots }) : { ok: false };
    },
    async restoreToolkitDefaults() {
      const p = getRumiPlugin();
      return p?.restoreToolkitDefaults ? await p.restoreToolkitDefaults() : { ok: false };
    },
    async getQuickActionApps() {
      const p = getRumiPlugin();
      return p?.getQuickActionApps ? await p.getQuickActionApps() : { apps: [] };
    },
    async saveQuickActionSettings(settings) {
      const p = getRumiPlugin();
      return p?.saveQuickActionSettings ? await p.saveQuickActionSettings(settings || {}) : { ok: false };
    },
    async openDeviceAdminSettings() {
      const p = getRumiPlugin();
      return p?.openDeviceAdminSettings ? await p.openDeviceAdminSettings() : { opened: false };
    },
    async consumeQuickNoteDirty() {
      const p = getRumiPlugin();
      return p?.consumeQuickNoteDirty ? await p.consumeQuickNoteDirty() : { dirty: false };
    },
    addQuickNotesListener(cb) {
      const p = getRumiPlugin();
      if (!p?.addListener || typeof cb !== 'function') return () => {};
      const handlePromise = Promise.resolve(p.addListener('rumiQuickNotesUpdated', cb));
      return () => handlePromise.then(h => h?.remove?.()).catch(() => {});
    },
    addStatusListener(cb) {
      const p = getRumiPlugin();
      if (!p?.addListener || typeof cb !== 'function') return () => {};
      const handlePromise = Promise.resolve(p.addListener('rumiStatusChanged', cb));
      return () => handlePromise.then(h => h?.remove?.()).catch(() => {});
    }
  };

  const getBackupPlugin = () => window.Capacitor?.Plugins?.SheeshBackup || capPlugins.SheeshBackup || null;
  const backup = {
    isNativeSupported: () => !!getBackupPlugin(),
    async getStatus() {
      const p = getBackupPlugin();
      if (p?.getStatus) return await p.getStatus();
      return {
        ok: true,
        nativeEngine: false,
        formatVersion: 1,
        localCount: 0,
        localTotalBytes: 0,
        lastBackupTimestamp: 0,
        lastRestoreTimestamp: 0,
        lastStatus: 'Browser preview mode (use Export JSON or Android APK for full encrypted backups)',
        lastError: '',
        schedule: { frequency: 'manual', wifiOnly: true, chargingOnly: false, batteryNotLow: true, autoUploadDrive: false, useDeviceEncryption: false, includeMediaFiles: true },
        modules: [],
        googleDrive: { configured: false, connected: false, scopeGranted: false, accountEmail: '', message: 'Available in Android app' }
      };
    },
    async createBackup(opts = {}) {
      const p = getBackupPlugin();
      if (!p?.createBackup) {
        const res = await exportWorkspaceBackup();
        return { ok: !res?.cancelled, cancelled: !!res?.cancelled, message: res?.cancelled ? 'Cancelled' : 'Exported JSON backup' };
      }
      return await p.createBackup(opts);
    },
    async listBackups(provider = 'local') {
      const p = getBackupPlugin();
      if (!p?.listBackups) return { ok: true, provider, backups: [] };
      return await p.listBackups({ provider });
    },
    async inspectBackup(backupId, provider = 'local') {
      const p = getBackupPlugin();
      if (!p?.inspectBackup) throw new Error('Native backup engine unavailable');
      return await p.inspectBackup({ backupId, provider });
    },
    async restoreBackup(opts = {}) {
      const p = getBackupPlugin();
      if (!p?.restoreBackup) {
        const res = await importWorkspaceBackup();
        return { ok: !res?.cancelled, cancelled: !!res?.cancelled, restoredModules: ['kv_json'] };
      }
      const res = await p.restoreBackup(opts);
      if (res?.ok) {
        hydrateFromNativeSync(true);
      }
      return res;
    },
    async deleteBackup(backupId, provider = 'local', forceDeleteDependents = false) {
      const p = getBackupPlugin();
      if (!p?.deleteBackup) return { ok: false, deleted: false };
      return await p.deleteBackup({ backupId, provider, forceDeleteDependents: !!forceDeleteDependents });
    },
    async exportBackupSaf(backupId) {
      const p = getBackupPlugin();
      if (!p?.exportBackupSaf) return await exportWorkspaceBackup();
      return await p.exportBackupSaf({ backupId });
    },
    async importBackupSaf() {
      const p = getBackupPlugin();
      if (!p?.importBackupSaf) return await importWorkspaceBackup();
      return await p.importBackupSaf();
    },
    async setScheduleConfig(cfg = {}) {
      const p = getBackupPlugin();
      if (!p?.setScheduleConfig) return { ok: false };
      return await p.setScheduleConfig(cfg);
    },
    async connectGoogleDrive() {
      const p = getBackupPlugin();
      if (!p?.connectGoogleDrive) throw new Error('Available in Android app');
      return await p.connectGoogleDrive();
    },
    async disconnectGoogleDrive() {
      const p = getBackupPlugin();
      if (!p?.disconnectGoogleDrive) return { ok: true };
      return await p.disconnectGoogleDrive();
    },
    async uploadBackupToDrive(backupId) {
      const p = getBackupPlugin();
      if (!p?.uploadBackupToDrive) throw new Error('Available in Android app');
      return await p.uploadBackupToDrive({ backupId });
    },
    async signInCloud(email, password) {
      const p = getBackupPlugin();
      if (!p?.signInCloud) throw new Error('Cloud backup is available in the Android app');
      return await p.signInCloud({ email, password });
    },
    async signUpCloud(email, password) {
      const p = getBackupPlugin();
      if (!p?.signUpCloud) throw new Error('Cloud backup is available in the Android app');
      return await p.signUpCloud({ email, password });
    },
    async signOutCloud() {
      const p = getBackupPlugin();
      if (!p?.signOutCloud) return { ok: false };
      return await p.signOutCloud();
    },
    async getCloudStatus() {
      const p = getBackupPlugin();
      if (!p?.getCloudStatus) return { ok: false, connected: false };
      return await p.getCloudStatus();
    }
  };

  // ---- 12. Rumi local AI (LiteRT-LM, on-device) --------------------------
  // Thin wrapper over the native RumiAi Capacitor plugin. Everything heavy
  // (a 2.59 GB model download, engine init, generation) happens natively on a
  // dedicated thread; this layer only forwards calls and normalizes events so
  // the web UI never blocks and never crashes when the module is absent.
  const getRumiAiPlugin = () => window.Capacitor?.Plugins?.RumiAi || capPlugins.RumiAi || null;
  const rumiAi = {
    isSupported: () => !!getRumiAiPlugin(),
    /** True only when the pinned LiteRT-LM JNI library can load on this ABI. */
    async isAvailable() {
      const p = getRumiPluginSafe();
      return p?.isSupported ? await p.isSupported() : { supported: false, reason: 'plugin_absent' };
    },
    /** State, pinned manifest (runtime version, revision, size, sha256), storage, ABI. */
    async getStatus() {
      const p = getRumiPluginSafe();
      return p?.getStatus ? await p.getStatus() : { ok: false, code: 'plugin_absent' };
    },
    async downloadModel() {
      const p = getRumiPluginSafe();
      return p?.downloadModel ? await p.downloadModel() : { ok: false, code: 'plugin_absent' };
    },
    async cancelDownload() {
      const p = getRumiPluginSafe();
      return p?.cancelDownload ? await p.cancelDownload() : { ok: false, code: 'plugin_absent' };
    },
    async verifyModel() {
      const p = getRumiPluginSafe();
      return p?.verifyModel ? await p.verifyModel() : { ok: false, code: 'plugin_absent' };
    },
    /** ModelInfo: function-calling support, context size, minimum runtime. */
    async inspectModel() {
      const p = getRumiPluginSafe();
      return p?.inspectModel ? await p.inspectModel() : { ok: false, code: 'plugin_absent' };
    },
    async deleteModel() {
      const p = getRumiPluginSafe();
      return p?.deleteModel ? await p.deleteModel() : { ok: false, code: 'plugin_absent' };
    },
    async initialize(opts) {
      const p = getRumiPluginSafe();
      return p?.initialize ? await p.initialize(opts || {}) : { ok: false, code: 'plugin_absent' };
    },
    async close() {
      const p = getRumiPluginSafe();
      return p?.close ? await p.close() : { ok: false, code: 'plugin_absent' };
    },
    /**
     * Accepts both `send('text')` and `send({ text })`.
     *
     * The diagnostics screen routes every native call through one helper that
     * passes a single options object, so with positional parameters the model
     * received the literal string "[object Object]" and answered garbage while
     * the operator watched a conversation that looked broken. Both call shapes
     * are real callers, so both have to work.
     */
    async send(input, opts) {
      const p = getRumiPluginSafe();
      const o = typeof input === 'string' ? (opts || {}) : (input || {});
      const text = typeof input === 'string' ? input : String(o.text || '');
      return p?.send ? await p.send({ text, maxOutputTokens: Number(o.maxOutputTokens) || 0 })
        : { ok: false, code: 'plugin_absent' };
    },
    async cancel() {
      const p = getRumiPluginSafe();
      return p?.cancel ? await p.cancel() : { ok: false, code: 'plugin_absent' };
    },
    /** Drops the native conversation thread but keeps the loaded engine. */
    async resetConversation() {
      const p = getRumiPluginSafe();
      return p?.resetConversation ? await p.resetConversation() : { ok: false, code: 'plugin_absent' };
    },
    /** Read-only state snapshot for the model's read-only tools. */
    async syncContext(snapshot) {
      const p = getRumiPluginSafe();
      return p?.syncContext ? await p.syncContext({ json: JSON.stringify(snapshot || {}) }) : { ok: false, code: 'plugin_absent' };
    },
    /** "cpu" (default, proven) or "gpu" (opt-in; native falls back to CPU). */
    async setBackend(pref) {
      const p = getRumiPluginSafe();
      return p?.setBackend ? await p.setBackend({ backend: String(pref || 'cpu') })
        : { ok: false, code: 'plugin_absent' };
    },
    async listTools() {
      const p = getRumiPluginSafe();
      return p?.listTools ? await p.listTools() : { ok: false, tools: [], readOnly: true };
    },
    /**
     * Executes one allow-listed read-only tool; writes are impossible here.
     *
     * Same two-shape rule as send(). With positional parameters the object form
     * reached the tool catalogue as the name "[object Object]", which the
     * allow-list refuses — so every tool the model asked for "failed" and the
     * model was handed an error instead of an answer.
     */
    async executeTool(input, args) {
      const p = getRumiPluginSafe();
      const o = typeof input === 'string' ? { name: input, arguments: args } : (input || {});
      const name = String(o.name || '');
      const raw = o.arguments !== undefined ? o.arguments : args;
      const argsJson = typeof raw === 'string' ? raw : JSON.stringify(raw || {});
      return p?.executeTool ? await p.executeTool({ name, arguments: argsJson })
        : { ok: false, code: 'plugin_absent' };
    },
    /**
     * Returns executed tool results to the model so it can finish its answer.
     *
     * The object form is what the screens send. With positional parameters
     * `results` arrived as undefined and became an empty list, the runtime
     * refused it with no_tool_results, and the "Execute N read-only tools and
     * answer" button did nothing at all — no error on screen, no answer, just a
     * dead button. That silence is the worst possible failure mode here, so the
     * shape is normalised instead of documented.
     */
    async sendToolResults(input, results) {
      const p = getRumiPluginSafe();
      const o = typeof input === 'string' ? { callId: input, results } : (input || {});
      const list = Array.isArray(o.results) ? o.results : (Array.isArray(results) ? results : []);
      return p?.sendToolResults ? await p.sendToolResults({ callId: String(o.callId || 'web'), results: list })
        : { ok: false, code: 'plugin_absent' };
    },
    /** The on-device acceptance gate. Long-running; results come via events. */
    async runAcceptanceTest(opts) {
      const p = getRumiPluginSafe();
      return p?.runAcceptanceTest
        ? await p.runAcceptanceTest({ offline: !!(opts?.offline), skipDownloadIfPresent: opts?.skipDownloadIfPresent !== false })
        : { ok: false, code: 'plugin_absent' };
    },
    async getAcceptanceReport() {
      const p = getRumiPluginSafe();
      return p?.getAcceptanceReport ? await p.getAcceptanceReport() : { ok: false, code: 'no_report' };
    },
    /**
     * Subscribes to native AI events.
     * Returns an unsubscribe function. Safe when the plugin is absent.
     */
    on(handler) {
      const p = getRumiPluginSafe();
      if (!p?.addListener) return () => {};
      const names = ['aiState', 'aiDownloadProgress', 'aiVerify', 'aiModelInfo', 'aiInitialized',
        'aiFirstToken', 'aiToken', 'aiThought', 'aiToolCall', 'aiDone', 'aiCancelled',
        'aiError', 'aiClosed', 'aiAcceptance'];
      const handles = [];
      // addListener resolves asynchronously. An unsubscribe that arrived before
      // the promises resolved used to see an empty handle list, remove nothing,
      // and then the handles landed and stayed registered forever: every quick
      // open/close or short turn leaked a whole generation of listeners. Each
      // leaked generation re-ran its handler on every later event - executing
      // tool calls a second time (the duplicate sendToolResults the runtime
      // then refused as no_pending_tool_turn) and multiplying every log line.
      // A closed subscription therefore removes handles as they arrive, and
      // stops feeding the handler immediately.
      let closed = false;
      names.forEach(name => {
        const promise = p.addListener(name, data => {
          if (closed) return;
          try {
            handler(name, data || {});
          } catch (e) {
            // Never swallow this: a broken handler looks exactly like "the
            // native side stopped sending events", which is unfixable blind.
            try { console.warn(`[rumiAi] handler failed for ${name}`, e); } catch (_) {}
          }
        });
        if (promise?.then) promise.then(h => {
          if (!h) return;
          if (closed) { try { h.remove(); } catch (_) {} } else handles.push(h);
        }).catch(() => {});
      });
      return () => {
        closed = true;
        handles.forEach(h => { try { h.remove(); } catch (_) {} });
        handles.length = 0;
      };
    }
  };
  // API secrets are managed by a dedicated Android Keystore vault. No fallback
  // writes credentials to localStorage, SQLite KV, preferences, or backups.
  const getOrbiSecretPlugin = () => window.Capacitor?.Plugins?.OrbiSecrets || capPlugins.OrbiSecrets || null;
  const orbiSecrets = {
    async set(provider, secret) { const p = getOrbiSecretPlugin(); return p?.save ? await p.save({ provider, secret }) : { ok: false, unsupported: true }; },
    async has(provider) { const p = getOrbiSecretPlugin(); return p?.has ? await p.has({ provider }) : { present: false, unsupported: true }; },
    async get(provider) { const p = getOrbiSecretPlugin(); return p?.get ? await p.get({ provider }) : { secret: '', unsupported: true }; },
    async remove(provider) { const p = getOrbiSecretPlugin(); return p?.remove ? await p.remove({ provider }) : { ok: false, unsupported: true }; }
  };
  // The plugin is optional: never let a missing RumiAi break the bridge.
  const getRumiPluginSafe = () => { try { return getRumiAiPlugin(); } catch (_) { return null; } };

  /** Rumi memory/chat storage + capability bridge. Absent outside the Android build; callers must fall back. */
  const rumiCompanion = {
    isSupported: () => !!capPlugins.RumiCompanion?.loadCollection,
    async load(name) { const p = capPlugins.RumiCompanion; if (!p?.loadCollection) return { ok: false, unsupported: true }; try { const r = await p.loadCollection({ name }); return { ok: true, value: JSON.parse(r.json || 'null'), durability: r.durability }; } catch (e) { return { ok: false, error: String(e && e.message || e) }; } },
    async save(name, value) { const p = capPlugins.RumiCompanion; if (!p?.saveCollection) return { ok: false, unsupported: true }; try { return await p.saveCollection({ name, json: JSON.stringify(value) }); } catch (e) { return { ok: false, error: String(e && e.message || e) }; } },
    async wipeAll() { const p = capPlugins.RumiCompanion; return p?.wipeAll ? await p.wipeAll() : { ok: false, unsupported: true }; },
    async getUsageSample(windowMinutes) { const p = capPlugins.RumiCompanion; return p?.getUsageSample ? await p.getUsageSample({ windowMinutes }) : { ok: false, unsupported: true }; },
    async getReminderCapability() { const p = capPlugins.RumiCompanion; return p?.getReminderCapability ? await p.getReminderCapability() : { ok: false, unsupported: true }; },
    async openExactAlarmSettings() { const p = capPlugins.RumiCompanion; return p?.openExactAlarmSettings ? await p.openExactAlarmSettings() : { ok: false, unsupported: true }; },
    async getBackupBoundary() { const p = capPlugins.RumiCompanion; return p?.getBackupBoundary ? await p.getBackupBoundary() : { ok: false, unsupported: true }; },
    async exportLegacyOrbiData() { const p = capPlugins.RumiCompanion; return p?.exportLegacyOrbiData ? await p.exportLegacyOrbiData() : { ok: false, unsupported: true }; }
  };

  window.SheeshPlatform = {
    isStandalone: !hasGenuineTelegram,
    isNativeAndroid,
    localUserId: LOCAL_UID,
    getProfile: getLocalProfile,
    saveProfile: saveLocalProfile,
    importGalleryPhotos,
    importGalleryDataUrls,
    importMusicFiles,
    importMusicFolder,
    importSharedMusic,
    importLocalMusicFiles,
    deleteMusicTrack,
    requestAudioFocus: () => nativeMedia?.requestAudioFocus?.().catch(() => ({ granted: true })) || Promise.resolve({ granted: true }),
    abandonAudioFocus: () => nativeMedia?.abandonAudioFocus?.().catch(() => ({ ok: true })) || Promise.resolve({ ok: true }),
    exportDocument,
    exportWorkspaceBackup,
    importWorkspaceBackup,
    backup,
    shareText,
    notifyNative,
    syncRumiReminders,
    syncRumiDailyReport,
    getPendingRumiDailyReports,
    acknowledgeRumiDailyReport,
    getRumiReminderStatus,
    requestRumiReminderPermission,
    syncThemeWithNative,
    rumiOverlay,
    rumiAi,
    orbiSecrets,
    rumiCompanion,
    isOnline: () => navigator.onLine !== false,
    callLocal: dispatchLocalServerless
  };
})();
