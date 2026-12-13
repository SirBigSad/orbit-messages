// Orbit Messages: the screens. Everything you see is drawn here; all texting goes through
// the engine (Google Messages on this phone) via window.Native.
(function () {
  'use strict';
  const BUILD = '__BUILD__';

  // =====================================================================================
  // Pure helpers (also checked by tests/check.js without a browser)
  // =====================================================================================
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const AV_COLORS = ['#3E8ED0', '#E0A030', '#7BC043', '#A855F7', '#22A06B', '#E5739B', '#2BB59A', '#5B67E0', '#D9463E', '#6B7280'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  function startOfDay(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function clock(ts) {
    const d = new Date(ts);
    let h = d.getHours();
    const m = d.getMinutes();
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return h + ':' + (m < 10 ? '0' : '') + m + ' ' + ap;
  }
  function fmtTime(ts, now) {
    if (!ts) return '';
    now = now || Date.now();
    const days = Math.round((startOfDay(now) - startOfDay(ts)) / 86400000);
    const d = new Date(ts);
    if (days <= 0) return clock(ts);
    if (days === 1) return 'Yesterday';
    if (days < 7) return DAYS[d.getDay()].slice(0, 3);
    if (d.getFullYear() === new Date(now).getFullYear()) return MONTHS[d.getMonth()] + ' ' + d.getDate();
    return (d.getMonth() + 1) + '/' + d.getDate() + '/' + String(d.getFullYear()).slice(2);
  }
  function dayLabel(ts, now) {
    now = now || Date.now();
    const days = Math.round((startOfDay(now) - startOfDay(ts)) / 86400000);
    const d = new Date(ts);
    if (days <= 0) return 'Today';
    if (days === 1) return 'Yesterday';
    if (days < 7) return DAYS[d.getDay()];
    const md = MONTHS[d.getMonth()] + ' ' + d.getDate();
    return d.getFullYear() === new Date(now).getFullYear() ? DAYS[d.getDay()] + ', ' + md : md + ', ' + d.getFullYear();
  }
  function initial(name) {
    const m = String(name || '').match(/[A-Za-z0-9À-ɏЀ-ӿ]/);
    return m ? m[0].toUpperCase() : '#';
  }
  function hashColor(s) {
    let h = 0;
    s = String(s || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
    return AV_COLORS[Math.abs(h) % AV_COLORS.length];
  }
  function validHex(c) { return /^#[0-9a-fA-F]{6}$/.test(String(c || '')); }
  function textOn(hex) {
    if (!validHex(hex)) return '#FFFFFF';
    const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
    const lum = 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    return lum > 0.55 ? '#14100A' : '#FFFFFF';
  }
  function others(conv) { return (conv && conv.people ? conv.people : []).filter((p) => !p.me); }
  function convName(conv) {
    if (!conv) return '';
    if (conv.name) return conv.name;
    const o = others(conv);
    if (o.length) return o.map((p) => p.first || p.name || p.number).join(', ');
    return 'Chat';
  }
  function convColor(conv) {
    const o = others(conv);
    const c = conv && validHex(conv.color) ? conv.color : o[0] && validHex(o[0].color) ? o[0].color : hashColor(convName(conv));
    return c;
  }
  function groupDots(conv) {
    const o = others(conv);
    const out = [];
    for (let i = 0; i < 4; i++) {
      const p = o[i];
      out.push(p ? (validHex(p.color) ? p.color : hashColor(p.name || p.number)) : '#2E3342');
    }
    return out;
  }
  function sortConvs(list) {
    return list.slice().sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) || (b.ts || 0) - (a.ts || 0));
  }
  function visibleConvs(map) {
    return sortConvs(Array.from(map.values()).filter((c) => !c.hidden && !c.archived && (c.ts || c.preview)));
  }
  // Puts a message into a list (oldest first), replacing an earlier copy with the same id or temporary id.
  function mergeMsg(list, m) {
    let i = list.findIndex((x) => x.id === m.id || (m.tmp && (x.tmp === m.tmp || x.id === 'local-' + m.tmp)));
    if (i >= 0) {
      const keepTs = list[i].local && !m.ts ? list[i].ts : m.ts;
      list[i] = Object.assign({}, m, { ts: keepTs || list[i].ts });
      list.sort((a, b) => (a.ts || 0) - (b.ts || 0));
      return list;
    }
    let at = list.length;
    while (at > 0 && (list[at - 1].ts || 0) > (m.ts || 0)) at--;
    list.splice(at, 0, m);
    return list;
  }
  function digits(s) { return String(s || '').replace(/[^0-9+]/g, ''); }
  function looksLikeNumber(q) { const d = digits(q).replace('+', ''); return d.length >= 3 && /^[\s0-9+()\-.]+$/.test(String(q)); }
  function matchContacts(list, q, max) {
    q = String(q || '').trim().toLowerCase();
    const qd = digits(q);
    const out = [];
    const seen = new Set();
    for (const c of list || []) {
      const key = (c.name || '') + '|' + digits(c.raw || c.number);
      if (seen.has(key)) continue;
      const name = String(c.name || '').toLowerCase();
      let score = -1;
      if (!q) score = 5;
      else if (name.startsWith(q)) score = 0;
      else if (name.split(/\s+/).some((w) => w.startsWith(q))) score = 1;
      else if (name.includes(q)) score = 2;
      else if (qd.length >= 3 && digits(c.raw || c.number).includes(qd)) score = 3;
      if (score >= 0) { seen.add(key); out.push({ c: c, s: score }); }
    }
    out.sort((a, b) => a.s - b.s || String(a.c.name).localeCompare(String(b.c.name)));
    return out.slice(0, max || 50).map((x) => x.c);
  }
  function matchConvs(convs, q, max) {
    q = String(q || '').trim().toLowerCase();
    if (!q) return [];
    const qd = digits(q);
    return convs.filter((c) => {
      if (convName(c).toLowerCase().includes(q)) return true;
      return others(c).some((p) => String(p.name || '').toLowerCase().includes(q) || (qd.length >= 3 && digits(p.number).includes(qd)));
    }).slice(0, max || 6);
  }
  // Which chats sit on the wheel for each edge button.
  function wheelSet(convs, group, favs) {
    let list;
    if (group === 'Unread') list = convs.filter((c) => c.unread);
    else if (group === 'Groups') list = convs.filter((c) => c.group);
    else if (group === 'Recent') list = convs;
    else {
      const byId = new Map(convs.map((c) => [c.id, c]));
      list = (favs || []).map((id) => byId.get(id)).filter(Boolean);
      if (list.length < 5) list = list.concat(convs.filter((c) => c.pinned && list.indexOf(c) < 0));
    }
    return list.slice(0, 5);
  }
  // Positions on the thumb wheel. Measured from the hub in the bottom corner.
  function ringLayout(W, H, side) {
    const k = Math.max(0.84, Math.min(1.08, W / 390));
    const hub = { x: side === 'left' ? 60 : W - 60, y: H - 60 };
    const mx = (x) => (side === 'left' ? 2 * hub.x - x : x);
    const at = (deg, r) => {
      const t = deg * Math.PI / 180;
      return { x: mx(hub.x + r * k * Math.cos(t)), y: hub.y + r * k * Math.sin(t) };
    };
    return {
      k: k, hub: hub,
      dock: [182, 211, 240, 269].map((d) => at(d, 118)),
      people: [186, 207, 228, 249, 270].map((d) => at(d, 212)),
      chips: [199, 220, 241, 262].map((d) => at(d, 292)),
      top: hub.y - 292 * k - 24,
      r: { dock: 118 * k, people: 212 * k, chips: 292 * k, disc: 258 * k }
    };
  }
  function parseQuick(text) {
    return String(text || '').split(/\n|,/).map((s) => s.trim()).filter(Boolean).slice(0, 8);
  }
  function linkify(text) {
    return esc(text).replace(/\b(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"])/g, '<a href="#" data-act="openUrl" data-url="$1">$1</a>');
  }
  function pairReason(reason, error) {
    switch (reason) {
      case 'no_devices':
        return 'Google didn\'t find a phone to pair with. In Google Messages, tap your profile picture › Device pairing, and make sure it uses Google account pairing. Then try again.';
      case 'phone_not_found': case 'phone_inactive': case 'phone_not_responding':
        return 'Your phone didn\'t answer. Open Google Messages so it\'s awake and online, then try again.';
      case 'wrong_emoji': return 'That wasn\'t the matching emoji. Try again and tap the one shown here.';
      case 'cancelled': return 'Pairing was cancelled on the phone.';
      case 'timeout': return 'The phone didn\'t confirm in time. Try again.';
      case 'attestation': return 'Google asked this account for an extra security check that apps like this one can\'t complete right now. Open Google Messages on your phone, wait a while, then tap Try again. You won\'t need to sign in again.';
      case 'signin': return 'Google didn\'t finish signing in. Try again.';
    }
    return 'Couldn\'t link' + (error ? ': ' + error : '.');
  }

  const Core = { esc, clock, fmtTime, dayLabel, initial, hashColor, textOn, convName, convColor, groupDots, sortConvs, visibleConvs,
    mergeMsg, digits, looksLikeNumber, matchContacts, matchConvs, wheelSet, ringLayout, parseQuick, linkify, pairReason, others };
  if (typeof window !== 'undefined') window.OrbitCore = Core;
  if (typeof document === 'undefined') return;

  // =====================================================================================
  // Icons
  // =====================================================================================
  const I = {
    back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12 M18 6L6 18', search: 'M11 4a7 7 0 1 1 0 14a7 7 0 1 1 0-14z M20 20l-4-4',
    pencil: 'M4 20l1-4L16 5l3 3L8 19z M14 7l3 3', send: 'M4 12l16-8-6 16-3-7z', archive: 'M3 4h18v4H3z M5 8v12h14V8 M10 12h4',
    gear: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z M12 2v3 M12 19v3 M4.9 4.9l2.1 2.1 M17 17l2.1 2.1 M2 12h3 M19 12h3 M4.9 19.1L7 17 M17 7l2.1-2.1',
    phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
    gallery: 'M4 5h16v14H4z M4 15l5-5 4 4 3-3 4 4', camera: 'M3 8h4l2-3h6l2 3h4v11H3z M12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z',
    file: 'M6 3h9l4 4v14H6z M15 3v4h4', reply: 'M9 14L4 9l5-5 M4 9h10a6 6 0 0 1 6 6v4', copy: 'M9 9h11v11H9z M5 15H4V4h11v1',
    trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13', save: 'M12 4v11 M7 10l5 5 5-5 M5 20h14', ticks: 'M2 13l4 4 8-9 M10 16l1 1 8-9',
    tick: 'M5 12l5 5 9-10', bubble: 'M4 5h16v11H9l-5 4z', ext: 'M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6',
    group: 'M9 11a3 3 0 1 0 0-6a3 3 0 1 0 0 6z M3 20a6 6 0 0 1 12 0 M17 8v6 M14 11h6', pin: 'M10 3h4v5.5l3 3.5H7l3-3.5z M12 12v9',
    arrow: 'M5 12h14 M13 6l6 6-6 6', down: 'M6 9l6 6 6-6', phonedev: 'M7 2h10v20H7z M11 18h2', retry: 'M20 12a8 8 0 1 1-2.3-5.7 M20 4v4h-4',
    smile: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M8.5 14.5a4.5 4.5 0 0 0 7 0 M9 9.5v.5 M15 9.5v.5',
    hand: 'M9 11V5a2 2 0 0 1 4 0v5 M13 10V8a2 2 0 0 1 4 0v4 M17 11a2 2 0 0 1 4 0v3a7 7 0 0 1-7 7h-1a7 7 0 0 1-6-3.5L5 14a2 2 0 0 1 3.4-2l.6 1',
    info: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z M12 11v5 M12 7.5h.01'
  };
  function svg(name, size, sw, extra) {
    return '<svg width="' + (size || 20) + '" height="' + (size || 20) + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="' + (sw || 2) +
      '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' + (extra || '') + '><path d="' + I[name] + '"></path></svg>';
  }
  const PLAY = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5l11 7-11 7z"></path></svg>';

  // =====================================================================================
  // The bridge to the app
  // =====================================================================================
  const Native = window.Native || null;
  let seq = 0;
  const waiting = new Map();
  function call(method, args) {
    return new Promise((resolve, reject) => {
      if (!Native) { reject(new Error('Open this inside the Orbit Messages app')); return; }
      const id = 'c' + (++seq);
      waiting.set(id, { resolve: resolve, reject: reject });
      try { Native.call(id, method, JSON.stringify(args || {})); } catch (e) { waiting.delete(id); reject(e); }
    });
  }
  const callJSON = (m, a) => call(m, a).then((r) => JSON.parse(r));
  function haptic(kind) { try { Native && Native.haptic(kind || 'tick'); } catch (e) { /* ignore */ } }

  // =====================================================================================
  // State
  // =====================================================================================
  const KEY = 'orbit.v1';
  let store = { side: 'right', follow: true, group: 'Recent', favs: [], quick: ['On my way', 'Sounds good', 'Thanks!'], convs: [], contacts: null };
  try { Object.assign(store, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* first run */ }
  let saveTimer = 0;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        store.convs = visibleConvs(S.convs).slice(0, 60);
        localStorage.setItem(KEY, JSON.stringify(store));
      } catch (e) { /* storage full or off */ }
    }, 400);
  }

  const S = {
    st: { state: 'starting', linked: false, email: '' },
    convs: new Map(),
    cursor: null, loadingConvs: false, loaded: false,
    archive: null,
    stack: [{ name: 'home' }],
    thread: null,
    threads: new Map(),
    typing: new Map(),
    contacts: store.contacts, contactsLoading: false,
    pair: { phase: 'idle', emoji: '', reason: '', error: '' },
    prefs: {},
    hold: null,
    compact: false,
    find: { q: '', group: false, chosen: [] },
    upload: ''
  };
  (store.convs || []).forEach((c) => c && c.id && S.convs.set(c.id, c));
  try { S.st = JSON.parse(Native ? Native.stateNow() : '{}'); } catch (e) { /* not in the app */ }
  try { S.prefs = JSON.parse(Native ? Native.prefs() : '{}'); } catch (e) { /* not in the app */ }
  if (!S.st.linked) S.stack = [{ name: 'connect' }];

  const top = () => S.stack[S.stack.length - 1];
  const app = document.getElementById('app');
  const overlay = document.getElementById('overlay');

  // =====================================================================================
  // Colors
  // =====================================================================================
  function palette() {
    const P = window.PALETTES || {};
    if (store.follow && P.months) return P.months[new Date().getMonth()] || P.base;
    return P.base || {};
  }
  function applyTheme() {
    const p = palette();
    const r = document.documentElement.style;
    ['bg', 'disc', 'ring', 'dash', 'chip', 'chipb', 'dock', 'muted', 'soft', 'acc', 'acctext', 'on', 'glow'].forEach((k) => { if (p[k]) r.setProperty('--' + k, p[k]); });
  }

  // =====================================================================================
  // Toasts and confirm
  // =====================================================================================
  let toastTimer = 0;
  function toast(msg) {
    const t = document.getElementById('toast');
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove('show'), 3200);
  }
  function errMsg(e) { return (e && e.message) || String(e || 'Something went wrong'); }
  let confirmCb = null;
  function confirmBox(title, text, yes, danger, cb) {
    confirmCb = cb;
    S.hold = { kind: 'confirm' };
    overlay.innerHTML = '<div class="confirm" data-act="confirmNo"><div class="box" data-stop="1"><b>' + esc(title) + '</b><p>' + esc(text) +
      '</p><div class="btns"><button class="sbtn" data-act="confirmNo">Cancel</button><button class="sbtn' + (danger ? ' danger' : '') +
      '" data-act="confirmYes">' + esc(yes) + '</button></div></div></div>';
  }
  function closeOverlay() { S.hold = null; overlay.innerHTML = ''; document.querySelectorAll('.b.held').forEach((b) => b.classList.remove('held')); }

  // =====================================================================================
  // Avatars
  // =====================================================================================
  function avatar(conv, cls) {
    if (conv && conv.group) {
      return '<span class="av grp ' + (cls || '') + '" aria-hidden="true"><span class="dots">' + groupDots(conv).map((c) => '<i style="background:' + c + '"></i>').join('') + '</span></span>';
    }
    const col = convColor(conv);
    return '<span class="av ' + (cls || '') + '" style="background:' + col + ';color:' + textOn(col) + '" aria-hidden="true">' + esc(initial(convName(conv))) + '</span>';
  }
  function personAvatar(name, color, cls) {
    const col = validHex(color) ? color : hashColor(name);
    return '<span class="av ' + (cls || '') + '" style="background:' + col + ';color:' + textOn(col) + '" aria-hidden="true">' + esc(initial(name)) + '</span>';
  }

  // =====================================================================================
  // Loading data
  // =====================================================================================
  function linkedState(s) { return !!s && s.state !== 'unlinked' && s.state !== 'logged_out'; }

  function loadConvs(more) {
    if (S.loadingConvs || !linkedState(S.st)) return Promise.resolve();
    S.loadingConvs = true;
    return callJSON('convs', { folder: 'inbox', count: more ? 50 : 80, cursor: more && S.cursor ? JSON.stringify(S.cursor) : '' })
      .then((r) => {
        if (!more) {
          const fresh = new Set(r.convs.map((c) => c.id));
          for (const [id, c] of S.convs) if (!fresh.has(id) && !c.archived && (c.ts || 0) > Math.min.apply(null, r.convs.map((x) => x.ts || 0))) S.convs.delete(id);
        }
        r.convs.forEach((c) => S.convs.set(c.id, c));
        S.cursor = r.cursor;
        S.loaded = true;
        save();
      })
      .catch((e) => { if (S.st.state === 'connected') toast('Couldn\'t load chats: ' + errMsg(e)); })
      .finally(() => { S.loadingConvs = false; paint(); });
  }

  function loadContacts() {
    if (S.contactsLoading) return;
    S.contactsLoading = true;
    callJSON('contacts').then((r) => {
      S.contacts = r;
      store.contacts = { top: r.top.slice(0, 20), all: r.all.slice(0, 3000) };
      save();
    }).catch(() => { /* keep the cached list */ }).finally(() => { S.contactsLoading = false; if (top().name === 'find') paintFind(); });
  }

  // =====================================================================================
  // Engine events
  // =====================================================================================
  let lastState = S.st.state;
  function onEvent(kind, d) {
    switch (kind) {
      case 'state': {
        const was = S.st;
        S.st = Object.assign({}, S.st, d, { linked: linkedState(d) });
        if (!S.st.linked && top().name !== 'connect') { S.stack = [{ name: 'connect' }]; mount(); }
        if (d.state === 'logged_out' && was.state !== 'logged_out') toast(d.detail ? 'Unlinked: ' + d.detail : 'Google Messages unlinked this app');
        if (d.state === 'connected' && (lastState !== 'connected' || !S.loaded)) {
          loadConvs();
          if (S.thread) refreshThread();
        }
        lastState = d.state;
        paint();
        break;
      }
      case 'conv':
        if (!d.id) return;
        S.convs.set(d.id, Object.assign({}, S.convs.get(d.id) || {}, d));
        if (S.thread && S.thread.id === d.id) S.thread.conv = S.convs.get(d.id);
        save();
        paintSoon();
        break;
      case 'msg': {
        if (!d.conv) return;
        const t = S.threads.get(d.conv);
        if (t) mergeMsg(t.msgs, d);
        const c = S.convs.get(d.conv);
        if (c && !d.old && (d.ts || 0) >= (c.ts || 0) && !d.notice) {
          c.ts = d.ts; c.fromMe = d.fromMe; c.lastStatus = d.status;
          c.preview = d.text || (d.media && d.media.length ? mediaWord(d.media[0].mime) : c.preview);
          if (!d.fromMe) c.unread = !(S.thread && S.thread.id === d.conv && S.visible);
        }
        if (!d.fromMe) S.typing.delete(d.conv);
        if (S.thread && S.thread.id === d.conv && !d.fromMe && !d.old && S.visible) markRead();
        paintSoon();
        break;
      }
      case 'typing':
        if (d.on) S.typing.set(d.conv, Date.now() + 9000); else S.typing.delete(d.conv);
        paintSoon();
        if (d.on) setTimeout(paintSoon, 9500);
        break;
      case 'resync':
        loadConvs();
        if (S.thread) refreshThread();
        break;
      case 'login_ok':
        S.pair = { phase: 'waiting' };
        paintConnect();
        break;
      case 'login_cancelled':
        S.pair = { phase: 'idle' };
        paintConnect();
        break;
      case 'pair_emoji':
        S.pair = { phase: 'emoji', emoji: d.emoji, email: d.email };
        haptic('confirm');
        paintConnect();
        break;
      case 'pair_done':
        S.pair = { phase: 'done' };
        S.st.linked = true;
        S.stack = [{ name: 'home' }];
        mount();
        toast('Linked to Google Messages');
        call('askNotifications').catch(() => {});
        break;
      case 'pair_failed':
        S.pair = { phase: 'failed', reason: d.reason, error: d.error };
        paintConnect();
        call('canRetry').then((r) => { S.canRetry = r === 'yes'; paintConnect(); }).catch(() => {});
        break;
      case 'phone':
        if (d.battery === 'low') toast('Your phone\'s battery is low');
        break;
      case 'prefs':
        S.prefs = d;
        if (top().name === 'settings') paintSettings();
        break;
      case 'send_failed':
        S.upload = '';
        toast('Not sent: ' + (d.error || 'try again'));
        paintSoon();
        break;
      case 'sent_media':
        S.upload = '';
        paintSoon();
        break;
    }
  }
  function mediaWord(mime) {
    mime = String(mime || '');
    return mime.startsWith('image/') ? 'Photo' : mime.startsWith('video/') ? 'Video' : mime.startsWith('audio/') ? 'Voice message' : 'File';
  }

  window.App = {
    done(id, ok, result) {
      const w = waiting.get(id);
      if (!w) return;
      waiting.delete(id);
      if (ok) w.resolve(result); else w.reject(new Error(result || 'Failed'));
    },
    event(kind, data) {
      let d = {};
      try { d = JSON.parse(data || '{}'); } catch (e) { /* ignore */ }
      try { onEvent(kind, d); } catch (e) { console.error(e); }
    },
    openConv(id) { if (S.st.linked) openThread(id); },
    shareIn(text) {
      S.find = { q: '', group: false, chosen: [], share: text };
      push({ name: 'find', mode: 'share' });
    },
    resumed() {
      S.visible = true;
      try { S.prefs = JSON.parse(Native.prefs()); } catch (e) { /* ignore */ }
      call('state').then((r) => onEvent('state', JSON.parse(r))).catch(() => {});
      if (S.thread) { call('active', { conv: S.thread.id }).catch(() => {}); markRead(); }
      if (top().name === 'settings') paintSettings();
    },
    paused() { S.visible = false; },
    back() { return goBack(); }
  };
  S.visible = true;

  // =====================================================================================
  // Navigation
  // =====================================================================================
  function push(entry) { S.stack.push(entry); mount(); }
  function goBack() {
    if (S.hold) { closeOverlay(); return true; }
    if (S.stack.length > 1) {
      const left = S.stack.pop();
      if (left.name === 'thread') leaveThread();
      mount();
      return true;
    }
    return false;
  }
  function home() {
    if (top().name === 'thread') leaveThread();
    S.stack = [{ name: S.st.linked ? 'home' : 'connect' }];
    mount();
  }

  // One screen is mounted at a time; paint* refreshes only the parts that change, so typing isn't interrupted.
  function mount() {
    closeOverlay();
    const t = top();
    if (t.name === 'home') mountHome();
    else if (t.name === 'thread') mountThread();
    else if (t.name === 'find') mountFind();
    else if (t.name === 'settings') mountSettings();
    else if (t.name === 'archive') mountArchive();
    else mountConnect();
  }
  let paintQueued = false;
  function paintSoon() {
    if (paintQueued) return;
    paintQueued = true;
    requestAnimationFrame(() => { paintQueued = false; paint(); });
  }
  function paint() {
    const t = top().name;
    if (t === 'home') paintHome();
    else if (t === 'thread') paintThread();
    else if (t === 'find') paintFind();
    else if (t === 'settings') paintSettings();
    else if (t === 'archive') paintArchive();
    else if (t === 'connect') paintConnect();
  }

  // =====================================================================================
  // Home: chats + thumb wheel
  // =====================================================================================
  function statusLine() {
    const s = S.st.state;
    if (s === 'connected') return '<div class="status"><span class="dot"></span>Linked to Google Messages' + (S.st.email ? ' · ' + esc(S.st.email) : '') + '</div>';
    if (s === 'connecting' || s === 'starting') return '<div class="status busy"><span class="dot"></span>Connecting…</div>';
    if (s === 'phone_offline') return '<div class="status warn"><span class="dot"></span>Your phone isn\'t answering. Check its connection.</div>';
    if (s === 'other_session') return '<div class="status warn"><span class="dot"></span>Messages for Web is open elsewhere<button class="act" data-act="useHere">Use here</button></div>';
    if (s === 'stopped') return '<div class="status busy"><span class="dot"></span>Paused<button class="act" data-act="reconnect">Connect</button></div>';
    return '<div class="status bad"><span class="dot"></span>Can\'t reach Google Messages<button class="act" data-act="reconnect">Retry</button></div>';
  }
  function chatRow(c) {
    const typing = (S.typing.get(c.id) || 0) > Date.now();
    let prev = typing ? 'typing…' : (c.fromMe ? 'You: ' : (c.group && c.previewName ? c.previewName.split(' ')[0] + ': ' : '')) + (c.preview || '');
    const ticks = !typing && c.fromMe && (c.lastStatus === 'read') ? '<span class="ticks" role="img" aria-label="Read">' + svg('ticks', 16, 2.4) + '</span>' : '';
    if (!typing && c.fromMe && c.lastStatus === 'failed') prev = 'Not sent · ' + (c.preview || '');
    return '<button class="row' + (c.unread ? ' unread' : '') + '" data-act="open" data-id="' + esc(c.id) + '" data-hold="conv">' + avatar(c) +
      '<span class="rbody"><span class="rtop"><span class="rname">' + esc(convName(c)) + '</span><span class="tag' + (c.rcs ? '' : ' sms') + '">' + (c.rcs ? 'RCS' : 'SMS') +
      '</span><span class="grow"></span><span class="rtime">' + esc(fmtTime(c.ts)) + '</span></span><span class="rbot">' + ticks +
      '<span class="rprev' + (typing ? ' typing' : '') + '">' + esc(prev) + '</span>' + (c.unread ? '<span class="udot" role="img" aria-label="Unread"></span>' : '') + '</span></span></button>';
  }
  function mountHome() {
    S.thread = null;
    app.innerHTML = '<div class="screen" id="home"><div class="home-head"><div class="row1"><h1>Messages</h1><span class="unread-count" id="ucount"></span></div><div id="status"></div></div>' +
      '<nav class="list scroll" id="list" aria-label="Chats"></nav><div class="wheel" id="wheel"></div></div>';
    const list = document.getElementById('list');
    list.addEventListener('scroll', () => {
      const c = S.compact ? list.scrollTop > 4 : list.scrollTop > 24;
      if (c !== S.compact) { S.compact = c; document.getElementById('wheel').classList.toggle('compact', c); sizeList(); }
      if (list.scrollTop + list.clientHeight > list.scrollHeight - 300 && S.cursor && !S.loadingConvs) loadConvs(true);
    }, { passive: true });
    S.compact = false;
    paintHome();
  }
  function paintHome() {
    const W = window.innerWidth, H = window.innerHeight;
    const L = ringLayout(W, H, store.side);
    const convs = visibleConvs(S.convs);
    const unread = convs.filter((c) => c.unread).length;
    document.getElementById('ucount').textContent = unread ? unread + ' unread' : '';
    document.getElementById('status').innerHTML = statusLine();
    const list = document.getElementById('list');
    sizeList(L);
    if (!convs.length) {
      list.innerHTML = '<div class="empty">' + (S.loadingConvs || !S.loaded ? 'Loading your chats from Google Messages…' : 'No chats yet. Tap the orange button to start one.') + '</div>';
    } else {
      list.innerHTML = convs.map(chatRow).join('') + (S.cursor ? '<button class="more" data-act="moreConvs">' + (S.loadingConvs ? 'Loading…' : 'Load more chats') + '</button>' : '');
    }
    paintWheel(L, convs);
  }
  // At rest the list stops above the wheel; once you scroll, the wheel tucks away and the list fills the screen.
  function sizeList(L) {
    const list = document.getElementById('list');
    if (!list) return;
    L = L || ringLayout(window.innerWidth, window.innerHeight, store.side);
    const H = window.innerHeight;
    list.classList.toggle('rest', !S.compact);
    list.style.bottom = S.compact ? '0px' : Math.max(0, H - L.top) + 'px';
    list.style.paddingBottom = S.compact ? '120px' : '12px';
  }
  function paintWheel(L, convs) {
    const W = window.innerWidth, H = window.innerHeight;
    const wheel = document.getElementById('wheel');
    const set = wheelSet(convs, store.group, store.favs);
    const hub = L.hub;
    let h = '<svg class="rings part" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' +
      '<circle cx="' + hub.x + '" cy="' + hub.y + '" r="' + L.r.disc + '" fill="var(--disc)"></circle>' +
      '<circle cx="' + hub.x + '" cy="' + hub.y + '" r="' + L.r.dock + '" fill="none" stroke="var(--ring)"></circle>' +
      '<circle cx="' + hub.x + '" cy="' + hub.y + '" r="' + L.r.people + '" fill="none" stroke="var(--ring)"></circle>' +
      '<circle cx="' + hub.x + '" cy="' + hub.y + '" r="' + L.r.chips + '" fill="none" stroke="var(--dash)" stroke-dasharray="2 7"></circle></svg>';
    ['Favorites', 'Unread', 'Groups', 'Recent'].forEach((g, i) => {
      const p = L.chips[i];
      h += '<button class="chip part' + (store.group === g ? ' on' : '') + '" aria-pressed="' + (store.group === g) + '" data-act="group" data-g="' + g + '" style="left:' + p.x + 'px;top:' + p.y + 'px">' + g + '</button>';
    });
    set.forEach((c, i) => {
      const p = L.people[i];
      const inner = c.group ? '<span class="dots">' + groupDots(c).map((x) => '<i style="background:' + x + '"></i>').join('') + '</span>' : esc(initial(convName(c)));
      const col = c.group ? 'var(--dock)' : convColor(c);
      h += '<button class="wapp part" data-act="open" data-id="' + esc(c.id) + '" data-hold="conv" style="left:' + (p.x - 42) + 'px;top:' + (p.y - 28) + 'px" aria-label="' + esc(convName(c) + (c.unread ? ', unread' : '')) + '">' +
        '<span class="wic" style="background:' + col + ';color:' + (c.group ? '#F2F2F5' : textOn(col)) + '">' + inner + (c.unread ? '<span class="wbadge"></span>' : '') + '</span>' +
        '<span class="wlab">' + esc((convName(c).split(/[ ,]/)[0]) || convName(c)) + '</span></button>';
    });
    if (!set.length) {
      const p = L.people[2];
      const msg = store.group === 'Favorites' ? 'Hold a chat and tap "Wheel" to put it here.' : store.group === 'Unread' ? 'All caught up.' : 'No group chats yet.';
      const x = store.side === 'left' ? p.x - 20 : p.x - 150;
      h += '<div class="wempty part" style="left:' + x + 'px;top:' + (p.y - 10) + 'px">' + msg + '</div>';
    }
    const dock = [['find', 'search', 'Search chats'], ['archive', 'archive', 'Archived chats'], ['gmessages', 'ext', 'Open Google Messages'], ['settings', 'gear', 'Settings']];
    dock.forEach((d, i) => {
      const p = L.dock[i];
      h += '<button class="dockb part" data-act="dock" data-to="' + d[0] + '" aria-label="' + d[2] + '" style="left:' + (p.x - 25) + 'px;top:' + (p.y - 25) + 'px">' + svg(d[1], 20) + '</button>';
    });
    h += '<button class="hub" data-act="compose" aria-label="New message" style="left:' + (hub.x - 40) + 'px;top:' + (hub.y - 40) + 'px">' + svg('pencil', 28, 2.4) + '</button>';
    wheel.innerHTML = h;
    wheel.classList.toggle('compact', S.compact);
  }

  // =====================================================================================
  // Archived chats
  // =====================================================================================
  function mountArchive() {
    app.innerHTML = '<div class="screen"><div class="bar"><button class="icb" data-act="back" aria-label="Back">' + svg('back', 20, 2.4) + '</button><h1>Archived</h1></div>' +
      '<div class="hair"></div><nav class="list scroll" id="alist" style="top:84px;padding-bottom:40px" aria-label="Archived chats"></nav></div>';
    paintArchive();
    callJSON('convs', { folder: 'archive', count: 100 }).then((r) => { S.archive = r.convs; paintArchive(); })
      .catch((e) => { S.archive = []; toast(errMsg(e)); paintArchive(); });
  }
  function paintArchive() {
    const el = document.getElementById('alist');
    if (!el) return;
    if (!S.archive) { el.innerHTML = '<div class="empty">Loading…</div>'; return; }
    el.innerHTML = S.archive.length ? sortConvs(S.archive).map(chatRow).join('') : '<div class="empty">Nothing archived. Chats you archive in Google Messages show up here.</div>';
  }

  // =====================================================================================
  // A conversation
  // =====================================================================================
  function openThread(id) {
    const conv = S.convs.get(id) || (S.archive || []).find((c) => c.id === id);
    if (S.thread && S.thread.id === id && top().name === 'thread') return;
    if (top().name === 'thread') { leaveThread(); S.stack.pop(); }
    if (top().name === 'find') S.stack.pop();
    let t = S.threads.get(id);
    if (!t) { t = { id: id, msgs: [], cursor: null, loaded: false, loading: false }; S.threads.set(id, t); }
    t.conv = conv;
    t.reply = null;
    S.thread = t;
    push({ name: 'thread', id: id });
    call('active', { conv: id }).catch(() => {});
    if (!conv) callJSON('conv', { id: id }).then((c) => { S.convs.set(c.id, c); t.conv = c; paintThread(); }).catch(() => {});
    refreshThread();
  }
  function leaveThread() {
    if (S.thread) {
      stopTyping();
      const ta = document.getElementById('ta');
      if (ta) S.thread.draft = ta.value;
    }
    S.thread = null;
    call('active', { conv: '' }).catch(() => {});
  }
  function refreshThread() {
    const t = S.thread;
    if (!t || t.loading) return;
    t.loading = true;
    callJSON('msgs', { conv: t.id, count: 40 }).then((r) => {
      r.msgs.forEach((m) => mergeMsg(t.msgs, m));
      if (!t.loaded) t.cursor = r.cursor;
      t.loaded = true;
    }).catch((e) => toast('Couldn\'t load messages: ' + errMsg(e)))
      .finally(() => { t.loading = false; if (S.thread === t) { paintThread(true); markRead(); } });
  }
  function loadOlder() {
    const t = S.thread;
    if (!t || t.loading || !t.cursor) return;
    t.loading = true;
    const box = document.getElementById('msgs');
    const before = box ? box.scrollHeight - box.scrollTop : 0;
    callJSON('msgs', { conv: t.id, count: 40, cursor: JSON.stringify(t.cursor) }).then((r) => {
      r.msgs.forEach((m) => mergeMsg(t.msgs, m));
      t.cursor = r.msgs.length ? r.cursor : null;
    }).catch(() => { t.cursor = null; })
      .finally(() => {
        t.loading = false;
        if (S.thread === t) {
          paintThread();
          const b = document.getElementById('msgs');
          if (b) b.scrollTop = b.scrollHeight - before;
        }
      });
  }
  function markRead() {
    const t = S.thread;
    if (!t || !S.visible) return;
    const last = [...t.msgs].reverse().find((m) => !m.local && m.id);
    const c = S.convs.get(t.id);
    if (!last || last.fromMe || t.readUpTo === last.id) { if (c && c.unread && last && last.fromMe) c.unread = false; return; }
    t.readUpTo = last.id;
    if (c) c.unread = false;
    call('read', { conv: t.id, msg: last.id }).catch(() => { t.readUpTo = ''; });
  }

  function mountThread() {
    const t = S.thread;
    if (!t) { home(); return; }
    const W = window.innerWidth;
    const hubX = store.side === 'left' ? 60 : W - 60;
    app.innerHTML = '<div class="screen" id="thread"><div class="thead" id="thead"></div><div class="hair"></div>' +
      '<div class="msgs scroll" id="msgs" aria-live="polite"></div>' +
      '<div class="composer" id="composer"><svg class="ring118" width="' + W + '" height="200" viewBox="0 0 ' + W + ' 200" style="left:0;bottom:0" aria-hidden="true"><circle cx="' + hubX + '" cy="140" r="118" fill="none" stroke="var(--ring)"></circle></svg>' +
      '<div id="replybox"></div><div class="upload" id="upload"></div><div class="qr-row" id="qr"></div>' +
      '<div class="inrow" style="flex-direction:' + (store.side === 'left' ? 'row-reverse' : 'row') + '"><div class="inwrap">' +
      '<label class="field"><textarea id="ta" rows="1" placeholder="Message" aria-label="Message"></textarea></label>' +
      '<div class="attach" style="justify-content:' + (store.side === 'left' ? 'flex-end' : 'flex-start') + '">' +
      '<button class="atb" data-act="pick" data-kind="gallery" aria-label="Photo or video">' + svg('gallery', 18) + '</button>' +
      '<button class="atb" data-act="pick" data-kind="camera" aria-label="Camera">' + svg('camera', 18) + '</button>' +
      '<button class="atb" data-act="pick" data-kind="file" aria-label="File">' + svg('file', 18) + '</button></div></div>' +
      '<button class="hub" id="sendb" data-act="send" aria-label="Send">' + svg('send', 28, 2.4) + '</button></div></div></div>';
    const ta = document.getElementById('ta');
    ta.value = t.draft || '';
    ta.addEventListener('input', () => { autosize(ta); typingTick(); sendState(); });
    ta.addEventListener('focus', () => setTimeout(() => scrollBottom(true), 250));
    autosize(ta);
    const box = document.getElementById('msgs');
    box.addEventListener('scroll', () => { if (box.scrollTop < 120) loadOlder(); }, { passive: true });
    paintThread(true);
    sendState();
    layoutThread();
  }
  function autosize(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(106, ta.scrollHeight) + 'px'; layoutThread(); }
  function layoutThread() {
    const comp = document.getElementById('composer');
    const box = document.getElementById('msgs');
    if (!comp || !box) return;
    const near = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
    box.style.bottom = comp.offsetHeight + 'px';
    if (near) box.scrollTop = box.scrollHeight;
  }
  function sendState() {
    const ta = document.getElementById('ta');
    const b = document.getElementById('sendb');
    if (ta && b) b.toggleAttribute('disabled', !ta.value.trim());
  }
  function scrollBottom(force) {
    const box = document.getElementById('msgs');
    if (!box) return;
    if (force || box.scrollHeight - box.scrollTop - box.clientHeight < 160) box.scrollTop = box.scrollHeight;
  }
  let typingSent = 0, typingStop = 0;
  function typingTick() {
    const t = S.thread;
    if (!t || !t.conv || !t.conv.rcs) return;
    const now = Date.now();
    if (now - typingSent > 5000) { typingSent = now; call('typing', { conv: t.id, on: true }).catch(() => {}); }
    clearTimeout(typingStop);
    typingStop = setTimeout(stopTyping, 6000);
  }
  function stopTyping() {
    clearTimeout(typingStop);
    if (typingSent && S.thread) { call('typing', { conv: S.thread.id, on: false }).catch(() => {}); }
    typingSent = 0;
  }

  function statusText(m) {
    switch (m.status) {
      case 'read': return 'Read ' + clock(m.ts);
      case 'delivered': return 'Delivered';
      case 'sent': return 'Sent';
      case 'sending': return 'Sending…';
      case 'failed': return 'Not sent · Tap to retry';
    }
    return '';
  }
  function mediaHTML(m, md) {
    const mime = String(md.mime || '');
    const ratio = md.w && md.h ? md.h / md.w : 0.75;
    const w = 240;
    const h = Math.max(90, Math.min(320, Math.round(w * ratio)));
    const thumb = md.thumb ? { id: md.thumb, key: md.thumbKey, mime: 'image/jpeg' } : { id: md.id, key: md.key, mime: mime };
    const src = '/media?id=' + encodeURIComponent(thumb.id) + '&key=' + encodeURIComponent(thumb.key) + '&mime=' + encodeURIComponent(thumb.mime);
    const data = ' data-mid="' + esc(md.id) + '" data-mkey="' + esc(md.key) + '" data-mime="' + esc(mime) + '" data-name="' + esc(md.name || '') + '"';
    if (mime.startsWith('image/')) {
      return '<button class="media" data-act="view"' + data + ' style="width:' + w + 'px;height:' + h + 'px"><img src="' + esc(src) + '" alt="Photo" loading="lazy"></button>';
    }
    if (mime.startsWith('video/') && md.thumb) {
      return '<button class="media" data-act="saveMedia"' + data + ' style="width:' + w + 'px;height:' + h + 'px" aria-label="Video, tap to save"><img src="' + esc(src) + '" alt=""><span class="play">' + PLAY + '</span></button>';
    }
    return '<button class="filechip" data-act="saveMedia"' + data + '>' + svg(mime.startsWith('audio/') ? 'bubble' : 'file', 18) + '<span>' + esc(md.name || mediaWord(mime)) + '</span>' + svg('save', 16) + '</button>';
  }
  function paintThread(stick) {
    const t = S.thread;
    if (!t || top().name !== 'thread') return;
    const c = t.conv || S.convs.get(t.id) || {};
    const typing = (S.typing.get(t.id) || 0) > Date.now();
    const o = others(c);
    const sub = typing ? '<span class="live">typing…</span>' : c.group ? o.length + ' people' + (c.rcs ? ' · RCS' : ' · MMS') : (c.rcs ? 'RCS' : 'SMS') + (o[0] && o[0].number ? ' · ' + esc(o[0].number) : '');
    const dial = !c.group && o[0] && o[0].number ? '<button class="icb" data-act="dial" data-number="' + esc(o[0].number) + '" aria-label="Call ' + esc(convName(c)) + '">' + svg('phone', 18) + '</button>' : '';
    document.getElementById('thead').innerHTML = '<button class="icb" data-act="back" aria-label="Back to chats">' + svg('back', 20, 2.4) + '</button>' + avatar(c, '') +
      '<div class="who"><b>' + esc(convName(c)) + '</b><span>' + sub + '</span></div>' + dial;

    const box = document.getElementById('msgs');
    const near = stick || box.scrollHeight - box.scrollTop - box.clientHeight < 160;
    const byId = new Map(t.msgs.map((m) => [m.id, m]));
    let h = '';
    if (t.loading && !t.msgs.length) h += '<div class="loading">Loading messages…</div>';
    else if (t.cursor) h += '<div class="loading">' + (t.loading ? 'Loading earlier messages…' : '') + '</div>';
    let lastDay = 0, lastFrom = '', lastOut = -1;
    t.msgs.forEach((m, i) => { if (m.fromMe && !m.notice) lastOut = i; });
    t.msgs.forEach((m, i) => {
      const day = startOfDay(m.ts || Date.now());
      if (day !== lastDay) { h += '<div class="day">' + esc(dayLabel(m.ts || Date.now())) + '</div>'; lastDay = day; lastFrom = ''; }
      if (m.notice) { h += '<div class="notice">' + esc(m.text) + '</div>'; lastFrom = ''; return; }
      if (c.group && !m.fromMe && m.from !== lastFrom) h += '<div class="who-name">' + esc(m.sender || 'Someone') + '</div>';
      const gap = i > 0 && t.msgs[i - 1].fromMe !== m.fromMe ? ' gap' : '';
      let inner = '';
      if (m.reply) {
        const r = byId.get(m.reply);
        const rt = r ? (r.fromMe ? 'You' : (r.sender || convName(c))) + ' · ' + (r.text || (r.media && r.media.length ? mediaWord(r.media[0].mime) : '')) : 'Earlier message';
        inner += '<span class="quote">' + svg('reply', 14, 2.2) + '<span>' + esc(rt) + '</span></span>';
      }
      (m.media || []).forEach((md) => { inner += mediaHTML(m, md); });
      if (m.text) inner += linkify(m.text);
      if (m.link && m.link.url) inner += '<a class="link" href="#" data-act="openUrl" data-url="' + esc(m.link.url) + '"><b>' + esc(m.link.title || m.link.domain || m.link.url) + '</b>' + esc(m.link.domain || '') + '</a>';
      const reacts = (m.reactions || []).length ? '<span class="reacts">' + m.reactions.map((r) => '<button class="react' + (r.mine ? ' mine' : '') + '" data-act="toggleReact" data-id="' + esc(m.id) + '" data-emoji="' + esc(r.emoji) + '">' + esc(r.emoji) + (r.count > 1 ? '<small>' + r.count + '</small>' : '') + '</button>').join('') + '</span>' : '';
      const mediaOnly = !m.text && !m.reply && !m.link && (m.media || []).some((md) => String(md.mime).startsWith('image/') || (md.thumb && String(md.mime).startsWith('video/')));
      const cls = 'b ' + (m.fromMe ? 'out' : 'in') + gap + (mediaOnly ? ' mo' : '') + (m.status === 'sending' || m.local ? ' pending' : '') + (m.status === 'failed' ? ' failed' : '') + (reacts ? ' has-reacts' : '');
      h += '<div class="' + cls + '" data-hold="msg" data-id="' + esc(m.id) + '"' + (m.status === 'failed' ? ' data-act="retry"' : '') + '>' + inner + reacts + '</div>';
      if (i === lastOut || m.status === 'failed') {
        const st = statusText(m);
        if (st) h += '<span class="receipt' + (m.status === 'failed' ? ' failed' : '') + '">' + (m.status === 'read' ? svg('ticks', 14, 2.4, ' style="color:var(--acctext)"') : '') + esc(st) + '</span>';
      }
      lastFrom = m.from;
    });
    if (typing) h += '<div class="typingb" role="img" aria-label="Typing"><i></i><i></i><i></i></div>';
    if (t.loaded && !t.msgs.length) h += '<div class="empty">No messages yet. Say hi.</div>';
    box.innerHTML = h;
    if (near) box.scrollTop = box.scrollHeight;

    // Composer bits that change
    const rb = document.getElementById('replybox');
    if (t.reply) {
      const r = t.reply;
      rb.innerHTML = '<div class="replying">' + svg('reply', 16) + '<span>Replying to ' + esc(r.fromMe ? 'yourself' : (r.sender || convName(c))) + ': ' + esc(r.text || mediaWord(r.media && r.media[0] && r.media[0].mime)) +
        '</span><button class="icb" style="width:32px;height:32px" data-act="cancelReply" aria-label="Cancel reply">' + svg('close', 14, 2.4) + '</button></div>';
    } else rb.innerHTML = '';
    document.getElementById('upload').textContent = S.upload;
    const qr = document.getElementById('qr');
    const quick = (store.quick || []).length ? store.quick : [];
    const qh = quick.map((q) => '<button class="qr" data-act="quick" data-text="' + esc(q) + '">' + esc(q) + '</button>').join('');
    if (qr.innerHTML !== qh) qr.innerHTML = qh;
    if (c.readOnly) {
      document.querySelector('#composer .inrow').style.display = 'none';
      qr.innerHTML = '<div class="readonly">You can\'t reply to this conversation.</div>';
    }
    layoutThread();
  }

  function sendText(text, replyTo) {
    const t = S.thread;
    if (!t) return;
    text = String(text || '').trim();
    if (!text) return;
    const reply = replyTo || (t.reply ? t.reply.id : '');
    const local = { id: 'local-' + Date.now(), local: true, conv: t.id, ts: Date.now(), fromMe: true, status: 'sending', text: text, reply: reply };
    t.msgs.push(local);
    t.reply = null;
    stopTyping();
    haptic('tick');
    paintThread(true);
    call('send', { conv: t.id, text: text, reply: reply }).then((tmp) => {
      local.tmp = tmp;
      // If the real message already arrived, drop the stand-in.
      const real = t.msgs.find((m) => m.tmp === tmp && !m.local);
      if (real) t.msgs.splice(t.msgs.indexOf(local), 1);
      else local.id = 'local-' + tmp;
      const c = S.convs.get(t.id);
      if (c) { c.ts = Date.now(); c.preview = text; c.fromMe = true; c.lastStatus = 'sending'; }
      paintSoon();
    }).catch((e) => {
      local.status = 'failed';
      local.error = errMsg(e);
      toast('Not sent: ' + errMsg(e));
      paintSoon();
    });
  }

  // =====================================================================================
  // Hold menus (Orbit petals)
  // =====================================================================================
  const EMOJI = ['❤️', '👍', '😂', '😮', '😢', '🙏'];
  const MORE_EMOJI = ['🔥', '🎉', '👎', '😡', '✅', '👀'];
  function petalSpots() {
    const H = window.innerHeight, W = window.innerWidth;
    const cy = H - 82;
    const left = store.side === 'right';
    const ax = left ? 119 : W - 119;
    const mx = (x, w) => (left ? x : W - x - w);
    return {
      anchor: { x: mx(87, 64), y: cy - 32 },
      label: { y: cy - 242 },
      pets: [[12, cy - 162], [78, cy - 186, true], [153, cy - 167], [208, cy - 120], [236, cy - 53]].map((p) => ({ x: mx(p[0], p[2] ? 72 : 64), y: p[1], big: !!p[2] })),
      cancel: { x: left ? W - 84 : 36, y: H - 84 },
      ax: ax, cy: cy
    };
  }
  function openHold(kind, id, startX, startY) {
    haptic('long');
    let actions, card;
    if (kind === 'msg') {
      const t = S.thread;
      const m = t && t.msgs.find((x) => x.id === id);
      if (!m || m.local) return;
      const el = document.querySelector('.b[data-id="' + CSS.escape(id) + '"]');
      if (el) el.classList.add('held');
      const c = t.conv || {};
      const mine = new Set((m.reactions || []).filter((r) => r.mine).map((r) => r.emoji));
      const all = EMOJI.concat(S.moreEmoji ? MORE_EMOJI : []);
      card = '<div class="hcard"><div style="display:flex;align-items:center;gap:10px">' + (m.fromMe ? '<b style="font-family:var(--head);font-size:17px;flex:1">You</b>' : '<b style="font-family:var(--head);font-size:17px;flex:1">' + esc(m.sender || convName(c)) + '</b>') +
        '<span class="meta">' + esc(clock(m.ts)) + '</span></div><div class="hb">' + esc(m.text || mediaWord(m.media && m.media[0] && m.media[0].mime)) + '</div>' +
        '<span class="meta">' + (m.sms ? 'SMS/MMS' : 'RCS') + (m.fromMe && m.status ? ' · ' + esc(statusText(m).replace(' · Tap to retry', '')) : '') + '</span>' +
        '<span class="lab">QUICK REACT</span><div class="emojis" role="toolbar" aria-label="Reactions">' +
        all.map((e) => '<button class="emo' + (mine.has(e) ? ' mine' : '') + '" data-act="react" data-id="' + esc(m.id) + '" data-emoji="' + e + '" aria-pressed="' + mine.has(e) + '">' + e + '</button>').join('') +
        (S.moreEmoji ? '' : '<button class="emo" data-act="moreEmoji" data-id="' + esc(m.id) + '" aria-label="More reactions" style="font-size:20px;color:var(--soft)">+</button>') + '</div></div>';
      const hasMedia = m.media && m.media.length;
      actions = [
        { k: 'copy', label: 'Copy', icon: 'copy', ok: !!m.text },
        { k: 'reply', label: 'Reply', icon: 'reply', ok: !c.readOnly, big: true, say: 'Reply to ' + (m.fromMe ? 'yourself' : (m.sender || convName(c)).split(' ')[0]) },
        { k: 'forward', label: 'Forward', icon: 'arrow', ok: !!m.text },
        { k: 'save', label: 'Save', icon: 'save', ok: !!hasMedia },
        { k: 'delete', label: 'Delete', icon: 'trash', ok: true, danger: true }
      ];
      S.hold = { kind: 'msg', id: id, conv: t.id };
    } else {
      const c = S.convs.get(id) || (S.archive || []).find((x) => x.id === id);
      if (!c) return;
      const fav = (store.favs || []).indexOf(id) >= 0;
      const o = others(c);
      card = '<div class="hcard"><div style="display:flex;align-items:center;gap:12px">' + avatar(c) + '<div style="flex:1;min-width:0"><b style="font-family:var(--head);font-size:17px">' + esc(convName(c)) +
        '</b><div class="meta">' + (c.group ? o.length + ' people' : esc(o[0] && o[0].number || '')) + ' · ' + (c.rcs ? 'RCS' : 'SMS') + '</div></div></div>' +
        (c.preview ? '<div class="hb" style="border-color:var(--chipb)">' + esc(c.preview) + '</div>' : '') + '</div>';
      actions = [
        { k: 'wheel', label: fav ? 'Unwheel' : 'Wheel', icon: 'pin', ok: true, say: fav ? 'Take off the wheel' : 'Put on the wheel' },
        { k: 'openc', label: 'Open', icon: 'bubble', ok: true, big: true, say: 'Open ' + convName(c).split(/[ ,]/)[0] },
        { k: 'readc', label: c.unread ? 'Read' : 'Read', icon: 'tick', ok: c.unread },
        { k: 'call', label: 'Call', icon: 'phone', ok: !c.group && !!(o[0] && o[0].number) },
        { k: 'gm', label: 'Messages', icon: 'ext', ok: true }
      ];
      S.hold = { kind: 'conv', id: id };
    }
    const P = petalSpots();
    const shown = actions.filter((a) => a.ok);
    let h = '<div class="hold" id="hold"><div class="hint">' + svg('hand', 18) + 'Slide to an action and let go, or tap one.</div>' + card;
    const bigOne = shown.find((a) => a.big) || shown[0];
    const order = [];
    const slots = P.pets.slice();
    const bigSlot = slots.splice(1, 1)[0];
    shown.forEach((a) => { if (a === bigOne) order.push([a, bigSlot]); });
    shown.filter((a) => a !== bigOne).forEach((a, i) => { if (slots[i]) order.push([a, slots[i]]); });
    order.forEach(([a, s]) => {
      const size = a === bigOne ? 72 : 64;
      h += '<button class="pet' + (a === bigOne ? ' big' : '') + (a.danger ? ' danger' : '') + '" data-act="petal" data-k="' + a.k + '" data-say="' + esc(a.say || a.label) + '" style="left:' + s.x + 'px;top:' + s.y + 'px;width:' + size + 'px;height:' + size + 'px;border-radius:' + size / 2 + 'px">' + svg(a.icon, a === bigOne ? 22 : 20) + esc(a.label) + '</button>';
    });
    h += '<div class="plabel" id="plabel" style="' + (store.side === 'right' ? 'left:32px' : 'right:32px') + ';top:' + P.label.y + 'px">' + esc(bigOne.say || bigOne.label) + '</div>';
    h += '<span class="anchor" style="left:' + P.anchor.x + 'px;top:' + P.anchor.y + 'px" aria-hidden="true">' + svg(kind === 'msg' ? 'bubble' : 'group', 26) + '</span>';
    h += '<button class="cancel" data-act="closeHold" aria-label="Cancel" style="left:' + P.cancel.x + 'px;top:' + P.cancel.y + 'px">' + svg('close', 18, 2.2) + '</button></div>';
    overlay.innerHTML = h;
  }
  function runPetal(k) {
    const hold = S.hold;
    closeOverlay();
    if (!hold) return;
    if (hold.kind === 'msg') {
      const t = S.thread;
      const m = t && t.msgs.find((x) => x.id === hold.id);
      if (!m) return;
      if (k === 'copy') { call('copy', { text: m.text }).then(() => toast('Copied')).catch((e) => toast(errMsg(e))); }
      else if (k === 'reply') { t.reply = m; paintThread(); const ta = document.getElementById('ta'); if (ta) ta.focus(); }
      else if (k === 'forward') { S.find = { q: '', group: false, chosen: [], share: m.text }; push({ name: 'find', mode: 'share' }); }
      else if (k === 'save') { const md = m.media[0]; call('save', { id: md.id, key: md.key, mime: md.mime, name: md.name }).then(toast).catch((e) => toast(errMsg(e))); }
      else if (k === 'delete') {
        confirmBox('Delete this message?', 'It\'s deleted from Google Messages on your phone. The other person still has their copy.', 'Delete', true, () => {
          call('delete', { msg: m.id }).then(() => { t.msgs.splice(t.msgs.indexOf(m), 1); paintThread(); toast('Deleted'); }).catch((e) => toast(errMsg(e)));
        });
      }
    } else {
      const c = S.convs.get(hold.id) || (S.archive || []).find((x) => x.id === hold.id);
      if (!c) return;
      if (k === 'openc') openThread(c.id);
      else if (k === 'wheel') {
        const i = store.favs.indexOf(c.id);
        if (i >= 0) store.favs.splice(i, 1); else { store.favs.unshift(c.id); store.favs = store.favs.slice(0, 5); store.group = 'Favorites'; }
        save(); paint(); toast(i >= 0 ? 'Taken off the wheel' : 'On the wheel');
      } else if (k === 'readc') {
        const t = S.threads.get(c.id);
        const last = t && [...t.msgs].reverse().find((m) => !m.local);
        const id = last ? last.id : c.latestId;
        c.unread = false; paint();
        if (id) call('read', { conv: c.id, msg: id }).catch(() => {});
      } else if (k === 'call') call('dial', { number: others(c)[0].number }).catch((e) => toast(errMsg(e)));
      else if (k === 'gm') call('openGoogleMessages').catch((e) => toast(errMsg(e)));
    }
  }
  function react(msgId, emoji) {
    const t = S.thread;
    const m = t && t.msgs.find((x) => x.id === msgId);
    if (!m) return;
    const mineNow = (m.reactions || []).find((r) => r.mine);
    let action = 'add';
    if (mineNow && mineNow.emoji === emoji) action = 'remove';
    else if (mineNow) action = 'switch';
    // Show it right away; the phone's update follows.
    let rs = (m.reactions || []).map((r) => Object.assign({}, r));
    if (mineNow) { const r = rs.find((x) => x.emoji === mineNow.emoji); r.count--; r.mine = false; }
    if (action !== 'remove') { let r = rs.find((x) => x.emoji === emoji); if (!r) { r = { emoji: emoji, count: 0 }; rs.push(r); } r.count++; r.mine = true; }
    m.reactions = rs.filter((r) => r.count > 0);
    haptic('confirm');
    paintThread();
    call('react', { conv: t.id, msg: m.id, emoji: emoji, action: action }).catch((e) => toast('Reaction not sent: ' + errMsg(e)));
  }

  // Long press, with slide-to-pick.
  let pressTimer = 0, pressEl = null, pressStart = null, holding = false;
  document.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('[data-hold]');
    if (!el || S.hold) return;
    pressEl = el; pressStart = { x: e.clientX, y: e.clientY }; holding = false;
    clearTimeout(pressTimer);
    pressTimer = setTimeout(() => { holding = true; openHold(el.dataset.hold, el.dataset.id, pressStart.x, pressStart.y); }, 430);
  }, { passive: true });
  document.addEventListener('pointermove', (e) => {
    if (pressEl && !holding && pressStart && Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 10) { clearTimeout(pressTimer); pressEl = null; }
    if (holding && S.hold) {
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const pet = under && under.closest && under.closest('.pet');
      document.querySelectorAll('.pet.hot').forEach((p) => { if (p !== pet) p.classList.remove('hot'); });
      if (pet && !pet.classList.contains('hot')) { pet.classList.add('hot'); haptic('tick'); const l = document.getElementById('plabel'); if (l) l.textContent = pet.dataset.say; }
    }
  }, { passive: true });
  function endPress(e) {
    clearTimeout(pressTimer);
    if (holding && S.hold && e) {
      const under = document.elementFromPoint(e.clientX, e.clientY);
      const pet = under && under.closest && under.closest('.pet');
      if (pet && Math.hypot(e.clientX - pressStart.x, e.clientY - pressStart.y) > 30) runPetal(pet.dataset.k);
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 450);
    }
    pressEl = null; holding = false;
  }
  let suppressClick = false;
  document.addEventListener('pointerup', endPress);
  document.addEventListener('pointercancel', () => { clearTimeout(pressTimer); pressEl = null; holding = false; });
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  // =====================================================================================
  // Find a chat / new message / forward
  // =====================================================================================
  function mountFind() {
    const mode = top().mode || 'new';
    const title = mode === 'share' ? 'Send to…' : mode === 'search' ? 'Search' : 'New message';
    app.innerHTML = '<div class="screen" id="find"><div class="bar"><h1>' + title + '</h1><button class="icb" data-act="back" aria-label="Close">' + svg('close', 18, 2.2) + '</button></div>' +
      '<div class="find-top" id="ftop"></div><div class="results" id="results"><div class="inner scroll" id="rinner"></div></div>' +
      '<div class="searchbar" id="sbar"><label><b>' + (mode === 'search' ? svg('search', 18) : 'To') + '</b><input id="fq" type="text" autocomplete="off" placeholder="' + (mode === 'search' ? 'Name or number' : 'Name or number') +
      '" aria-label="Name or number"><button class="clr" data-act="clearFind" aria-label="Clear">' + svg('close', 14, 2.6) + '</button></label>' +
      '<button class="go" data-act="findGo" id="fgo" aria-label="Go">' + svg('arrow', 22, 2.6) + '</button></div></div>';
    const q = document.getElementById('fq');
    q.value = S.find.q || '';
    q.addEventListener('input', () => { S.find.q = q.value; paintFind(); });
    if (!S.contacts || !S.contacts.all || !S.contacts.all.length) loadContacts(); else if (!S.contactsLoading && !S.contactsFresh) { S.contactsFresh = true; loadContacts(); }
    paintFind();
    setTimeout(() => q.focus(), 120);
  }
  function paintFind() {
    const r = document.getElementById('rinner');
    if (!r) return;
    const f = S.find;
    const q = (f.q || '').trim();
    const contacts = S.contacts || { top: [], all: [] };
    const convs = visibleConvs(S.convs);
    // Frequent row
    const ftop = document.getElementById('ftop');
    let fh = '';
    if (f.share) fh += '<div class="replying" style="margin:0">' + svg('arrow', 16) + '<span>' + esc(f.share) + '</span></div>';
    if (f.group) {
      fh += '<span class="lab">NEW GROUP · ' + f.chosen.length + ' PICKED</span><div class="chosen">' + f.chosen.map((c, i) => '<button data-act="unchoose" data-i="' + i + '">' + esc(c.name) + ' ×</button>').join('') + '</div>';
    } else if (!q) {
      const freq = convs.slice(0, 5);
      if (freq.length) {
        fh += '<span class="lab">RECENT</span><div class="freq">' + freq.map((c) => '<button class="fb" data-act="pickConv" data-id="' + esc(c.id) + '">' + avatar(c) + '<span>' + esc(convName(c).split(/[ ,]/)[0]) + '</span></button>').join('') + '</div>';
      }
    }
    ftop.innerHTML = fh;
    const topH = ftop.offsetTop + ftop.offsetHeight + 12;
    const res = document.getElementById('results');
    res.style.top = topH + 'px';
    res.style.bottom = (document.getElementById('sbar').offsetHeight + 28) + 'px';

    let h = '';
    if (!f.group && top().mode !== 'share') {
      h += '<div class="card"><button class="crow" data-act="groupMode"><span class="av" style="background:var(--dock);color:var(--acctext)">' + svg('group', 18) + '</span><span class="t">Start a group chat</span></button></div>';
    }
    const chats = f.group ? [] : matchConvs(convs, q, 5);
    if (chats.length) {
      h += '<div class="card">' + chats.map((c) => '<button class="crow" data-act="pickConv" data-id="' + esc(c.id) + '">' + avatar(c) + '<span class="t">' + esc(convName(c)) + '<span class="sub">' + esc(c.preview || '') + '</span></span><span class="tag' + (c.rcs ? '' : ' sms') + '">' + (c.rcs ? 'RCS' : 'SMS') + '</span></button>').join('') + '</div>';
    }
    const people = q ? matchContacts(contacts.all, q, 30) : (contacts.top && contacts.top.length ? contacts.top : contacts.all.slice(0, 30));
    if (people.length) {
      h += '<div class="card">' + people.map((p) => {
        const on = f.group && f.chosen.some((x) => digits(x.raw) === digits(p.raw || p.number));
        return '<button class="crow" data-act="pickContact" data-raw="' + esc(p.raw || p.number) + '" data-name="' + esc(p.name) + '">' + personAvatar(p.name, p.color) + '<span class="t">' + esc(p.name || p.number) + '<span class="sub">' + esc(p.number) + '</span></span>' +
          (f.group ? '<span class="check' + (on ? ' on' : '') + '">' + (on ? svg('tick', 14, 3) : '') + '</span>' : '') + '</button>';
      }).join('') + '</div>';
    } else if (S.contactsLoading) {
      h += '<div class="empty">Loading contacts…</div>';
    }
    if (looksLikeNumber(q)) {
      h += '<div class="card"><button class="crow" data-act="pickContact" data-raw="' + esc(digits(q)) + '" data-name="' + esc(q) + '"><span class="av" style="background:var(--dock);color:var(--acctext)">' + svg('phone', 16) + '</span><span class="t">' + (f.group ? 'Add ' : 'Text ') + esc(q) + '</span></button></div>';
    }
    if (!h) h = '<div class="empty">No matches.</div>';
    r.innerHTML = h;
    r.scrollTop = r.scrollHeight;
    const go = document.getElementById('fgo');
    if (go) {
      go.style.display = f.group ? '' : (looksLikeNumber(q) ? '' : 'none');
      go.setAttribute('aria-label', f.group ? 'Make the group' : 'Text this number');
    }
  }
  function startChatWith(numbers, name) {
    toast('Opening chat…');
    callJSON('startChat', { numbers: numbers, name: name || '' }).then((c) => {
      S.convs.set(c.id, Object.assign({}, S.convs.get(c.id) || {}, c));
      afterPick(c.id);
    }).catch((e) => toast('Couldn\'t open the chat: ' + errMsg(e)));
  }
  function afterPick(convId) {
    const share = S.find.share;
    S.find = { q: '', group: false, chosen: [] };
    openThread(convId);
    if (share) {
      const ta = document.getElementById('ta');
      if (ta) { ta.value = share; autosize(ta); sendState(); }
    }
  }

  // =====================================================================================
  // Settings
  // =====================================================================================
  function mountSettings() {
    app.innerHTML = '<div class="screen"><div class="bar"><button class="icb" data-act="back" aria-label="Back">' + svg('back', 20, 2.4) + '</button><h1>Settings</h1></div>' +
      '<div class="hair"></div><div class="settings scroll" id="sets"></div></div>';
    paintSettings();
  }
  function sw(key, on, label) {
    return '<button class="sw' + (on ? ' on' : '') + '" role="switch" aria-checked="' + !!on + '" aria-label="' + esc(label) + '" data-act="toggle" data-key="' + key + '"><i></i></button>';
  }
  function paintSettings() {
    const el = document.getElementById('sets');
    if (!el) return;
    const keepScroll = el.scrollTop;
    const p = S.prefs || {};
    const pal = palette();
    const st = S.st.state;
    const words = { connected: 'Linked to Google Messages', connecting: 'Connecting…', starting: 'Connecting…', phone_offline: 'Phone isn\'t answering', other_session: 'Messages for Web is open elsewhere', error: 'Can\'t reach Google Messages', stopped: 'Paused' }[st] || 'Not linked';
    const dot = st === 'connected' ? 'var(--ok)' : st === 'error' ? 'var(--danger)' : '#F5C451';
    const editing = S.editQuick;
    let h = '<div class="scard conn"><div class="top"><span style="width:10px;height:10px;border-radius:50%;background:' + dot + '"></span>' + esc(words) + '</div>' +
      '<span class="ss" style="font-size:13px">' + (S.st.email ? esc(S.st.email) + ' · ' : '') + 'Google account pairing' + (S.st.detail && st !== 'connected' ? ' · ' + esc(S.st.detail) : '') + '</span>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button class="sbtn" data-act="reconnect">Reconnect</button>' + (st === 'other_session' ? '<button class="sbtn" data-act="useHere">Use here</button>' : '') +
      '<button class="sbtn danger" data-act="unlink">Unlink</button></div></div>';
    h += '<div class="sec"><span class="lab">LOOK</span><div class="scard">' +
      '<div class="srow"><span class="st">Thumb side<span class="ss">Where the wheel and send button sit</span></span><div class="seg" role="radiogroup" aria-label="Thumb side">' +
      ['left', 'right'].map((s) => '<button role="radio" aria-checked="' + (store.side === s) + '" class="' + (store.side === s ? 'on' : '') + '" data-act="side" data-side="' + s + '">' + (s === 'left' ? 'Left' : 'Right') + '</button>').join('') + '</div></div>' +
      '<div class="srow"><span class="st">Follow my launcher\'s colors<span class="ss">' + esc(store.follow ? pal.month + ': ' + pal.name : 'Orbit orange, all year') +
      '<span class="swatch" style="background:' + pal.bg + ';box-shadow:0 0 0 1px var(--chipb)"></span><span class="swatch" style="background:' + pal.acc + '"></span><span class="swatch" style="background:' + pal.acctext + '"></span></span></span>' + sw('follow', store.follow, 'Follow my launcher\'s colors') + '</div>' +
      '<button class="srow" data-act="editQuick"><span class="st">Quick replies<span class="ss">' + esc((store.quick || []).join(' · ') || 'None') + '</span></span>' + svg(editing ? 'down' : 'arrow', 18) + '</button>' +
      (editing ? '<div class="srow" style="flex-direction:column;align-items:stretch"><textarea class="qedit" id="qedit" aria-label="Quick replies, one per line">' + esc((store.quick || []).join('\n')) + '</textarea><span class="ss">One per line. Up to 8.</span><button class="sbtn" data-act="saveQuick" style="align-self:flex-end">Save</button></div>' : '') +
      '</div></div>';
    h += '<div class="sec"><span class="lab">NOTIFICATIONS</span><div class="scard">' +
      (p.notifAllowed === false ? '<button class="srow" data-act="askNotif"><span class="st" style="color:var(--acctext)">Allow notifications<span class="ss">Android is blocking them right now</span></span>' + svg('arrow', 18) + '</button>' : '') +
      '<div class="srow"><span class="st">New message alerts</span>' + sw('notify', p.notify !== false, 'New message alerts') + '</div>' +
      '<div class="srow"><span class="st">Reply from the notification</span>' + sw('notifReply', p.notifReply !== false, 'Reply from the notification') + '</div>' +
      '<div class="srow"><span class="st">Hide text on the lock screen</span>' + sw('hideText', !!p.hideText, 'Hide text on the lock screen') + '</div>' +
      '<button class="srow" data-act="gmNotif"><span class="st">Silence Google Messages\' alerts<span class="ss">So you don\'t get every text twice. Texts still arrive.</span></span>' + svg('arrow', 18) + '</button>' +
      '</div></div>';
    h += '<div class="sec"><span class="lab">CONNECTION</span><div class="scard">' +
      '<div class="srow"><span class="st">Keep the link running<span class="ss">Stays connected in the background so alerts arrive</span></span>' + sw('keepAlive', p.keepAlive !== false, 'Keep the link running') + '</div>' +
      (p.batteryFree === false ? '<button class="srow" data-act="battery"><span class="st" style="color:var(--acctext)">Let it run in the background<span class="ss">Stops Android from pausing it to save battery</span></span>' + svg('arrow', 18) + '</button>' : '') +
      '</div></div>';
    h += '<div class="sec"><span class="lab">HELP</span><div class="scard">' +
      '<button class="srow" data-act="copyLog"><span class="st">Copy the troubleshooting log<span class="ss">Paste it to whoever is helping you</span></span>' + svg('copy', 18) + '</button>' +
      '<button class="srow" data-act="clearMedia"><span class="st">Clear saved photos<span class="ss">Frees space; they download again when needed</span></span>' + svg('trash', 18) + '</button>' +
      '<button class="srow" data-act="source"><span class="st">Source code<span class="ss">Build ' + esc(BUILD) + ' · Built on mautrix-gmessages (AGPL-3.0)</span></span>' + svg('ext', 18) + '</button>' +
      '</div></div>';
    el.innerHTML = h;
    el.scrollTop = keepScroll;
  }

  // =====================================================================================
  // Connect to Google Messages
  // =====================================================================================
  function mountConnect() {
    app.innerHTML = '<div class="screen scroll" id="connect"></div>';
    paintConnect();
  }
  function paintConnect() {
    const el = document.getElementById('connect');
    if (!el) return;
    const P = S.pair;
    const art = (still) => '<div class="orbitart' + (still ? ' still' : '') + '"><svg width="100%" height="230" viewBox="0 0 342 230" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' +
      '<circle cx="171" cy="115" r="112" fill="var(--disc)"></circle><circle cx="171" cy="115" r="56" fill="none" stroke="var(--ring)"></circle>' +
      '<circle cx="171" cy="115" r="96" fill="none" stroke="var(--acc)" stroke-width="2" stroke-dasharray="3 6" opacity=".7"></circle>' +
      '<circle cx="171" cy="115" r="112" fill="none" stroke="var(--dash)" stroke-dasharray="2 7"></circle></svg>' +
      '<span class="core">' + svg('phonedev', 30, 1.8) + '</span><span class="moon">' + svg('bubble', 24, 2.2) + '</span></div>';
    let h = '<div class="connect">';
    if (P.phase === 'waiting') {
      h += art(false) + '<h1>Waking up your phone…</h1><p>Signed in. Now Google Messages on this phone needs to say yes. Keep it unlocked and online.</p>' +
        '<button class="big ghost" data-act="cancelLink">Cancel</button>';
    } else if (P.phase === 'emoji') {
      h += '<h1>Tap the matching emoji</h1><p>Google Messages on your phone is showing a few emoji. Tap this one:</p>' +
        '<div class="emoji-big" aria-label="Emoji to tap">' + esc(P.emoji) + '</div>' +
        '<p>If you don\'t see them, open Google Messages and look for the "Pair device" prompt.</p>' +
        '<button class="big ghost" data-act="openGM">' + svg('ext', 18) + 'Open Google Messages</button><button class="big ghost" data-act="cancelLink">Cancel</button>';
    } else {
      h += art(true) + '<h1>Connect to Google Messages</h1><p>Your texts keep going through Google Messages on this phone. This app is the new look on top, with RCS and all.</p>';
      if (P.phase === 'failed') {
        h += '<div class="err">' + esc(pairReason(P.reason, P.error)) + '</div>';
        if (S.canRetry) h += '<button class="big" data-act="retryLink">' + svg('retry', 18, 2.4) + 'Try again</button>';
      }
      if (S.st.state === 'logged_out') h += '<div class="err">Google Messages unlinked this app' + (S.st.detail ? ' (' + esc(S.st.detail) + ')' : '') + '. Link it again below.</div>';
      h += '<ol class="steps">' +
        '<li><span class="n">1</span><span>Google Messages is your default texting app, with RCS chats on</span></li>' +
        '<li><span class="n">2</span><span>In Google Messages: profile picture › <b>Device pairing</b> › use <b>Google account pairing</b> · <a href="#" data-act="openGM">Open it</a></span></li>' +
        '<li><span class="n now">3</span><span style="color:var(--text);font-weight:600">Sign in with the Google account that Messages uses</span></li></ol>' +
        '<button class="big' + (P.phase === 'failed' && S.canRetry ? ' ghost' : '') + '" data-act="login">' + (P.phase === 'failed' && S.canRetry ? 'Sign in again' : 'Sign in with Google' + svg('arrow', 18, 2.4)) + '</button>' +
        '<p class="fine">Then tap the matching emoji on your phone. Keep the phone online: every text goes through it. Opening Messages for Web on a computer will pause this app until you tap "Use here".</p>' +
        (S.showPaste ? '<div class="paste"><p class="fine" style="text-align:left">Advanced: paste Google sign-in cookies for messages.google.com as JSON ({"SID":"…","OSID":"…",…}) or as "name=value; name=value".</p><textarea id="cookies" aria-label="Cookies"></textarea>' +
          '<button class="big ghost" data-act="pasteGo" style="margin-top:10px">Link with these</button></div>' : '<button class="linkbtn fine" data-act="showPaste" style="align-self:center">Trouble signing in?</button>');
    }
    h += '</div>';
    el.innerHTML = h;
  }
  function parseCookies(text) {
    text = String(text || '').trim();
    if (text.startsWith('{')) return JSON.parse(text);
    const out = {};
    text.split(/;\s*|\n/).forEach((part) => {
      const i = part.indexOf('=');
      if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    });
    return out;
  }

  // =====================================================================================
  // Taps
  // =====================================================================================
  const A = {
    back() { goBack(); },
    open(d) { openThread(d.id); },
    compose() { S.find = { q: '', group: false, chosen: [] }; push({ name: 'find', mode: 'new' }); },
    group(d) { store.group = d.g; save(); haptic('tick'); paintHome(); },
    dock(d) {
      haptic('tick');
      if (d.to === 'find') { S.find = { q: '', group: false, chosen: [] }; push({ name: 'find', mode: 'search' }); }
      else if (d.to === 'archive') push({ name: 'archive' });
      else if (d.to === 'settings') { try { S.prefs = JSON.parse(Native.prefs()); } catch (e) { /* ignore */ } push({ name: 'settings' }); }
      else if (d.to === 'gmessages') call('openGoogleMessages').catch((e) => toast(errMsg(e)));
    },
    moreConvs() { loadConvs(true); },
    useHere() { call('useHere').then(() => toast('Using this app for Google Messages')).catch((e) => toast(errMsg(e))); },
    reconnect() { S.st.state = 'connecting'; paint(); call('reconnect').catch((e) => toast('Still can\'t connect: ' + errMsg(e))); },
    send() {
      const ta = document.getElementById('ta');
      if (!ta || !ta.value.trim()) return;
      const text = ta.value;
      ta.value = '';
      autosize(ta); sendState();
      if (S.thread) S.thread.draft = '';
      sendText(text);
    },
    quick(d) { sendText(d.text); },
    cancelReply() { if (S.thread) { S.thread.reply = null; paintThread(); } },
    retry(d) {
      const t = S.thread;
      const m = t && t.msgs.find((x) => x.id === d.id);
      if (!m || m.status !== 'failed') return;
      t.msgs.splice(t.msgs.indexOf(m), 1);
      sendText(m.text, m.reply);
    },
    pick(d) {
      const t = S.thread;
      if (!t) return;
      S.upload = '';
      call('pick', { conv: t.id, kind: d.kind, reply: t.reply ? t.reply.id : '' }).then(() => {
        S.upload = 'Sending…'; t.reply = null; paintThread();
      }).catch((e) => { if (errMsg(e) !== 'cancelled') toast(errMsg(e)); });
    },
    view(d) {
      const src = '/media?id=' + encodeURIComponent(d.mid) + '&key=' + encodeURIComponent(d.mkey) + '&mime=' + encodeURIComponent(d.mime);
      S.hold = { kind: 'viewer' };
      overlay.innerHTML = '<div class="viewer" data-act="closeHold"><img src="' + esc(src) + '" alt="Photo"><div class="vbar"><button class="icb" data-act="closeHold" aria-label="Close">' + svg('close', 18, 2.2) + '</button>' +
        '<button class="icb" data-act="saveMedia" data-mid="' + esc(d.mid) + '" data-mkey="' + esc(d.mkey) + '" data-mime="' + esc(d.mime) + '" data-name="' + esc(d.name || '') + '" aria-label="Save">' + svg('save', 18) + '</button></div></div>';
    },
    saveMedia(d) { call('save', { id: d.mid, key: d.mkey, mime: d.mime, name: d.name }).then(toast).catch((e) => toast(errMsg(e))); },
    openUrl(d) { call('open', { url: d.url }).catch(() => {}); },
    dial(d) { call('dial', { number: d.number }).catch((e) => toast(errMsg(e))); },
    closeHold() { closeOverlay(); },
    petal(d) { runPetal(d.k); },
    react(d) { closeOverlay(); react(d.id, d.emoji); },
    toggleReact(d) { react(d.id, d.emoji); },
    moreEmoji(d) { S.moreEmoji = true; const id = d.id; closeOverlay(); openHold('msg', id); },
    confirmNo() { closeOverlay(); confirmCb = null; },
    confirmYes() { const cb = confirmCb; confirmCb = null; closeOverlay(); if (cb) cb(); },
    // find
    clearFind() { S.find.q = ''; const q = document.getElementById('fq'); if (q) { q.value = ''; q.focus(); } paintFind(); },
    groupMode() { S.find.group = true; S.find.chosen = []; paintFind(); },
    unchoose(d) { S.find.chosen.splice(+d.i, 1); paintFind(); },
    pickConv(d) { afterPick(d.id); },
    pickContact(d) {
      const f = S.find;
      if (f.group) {
        const i = f.chosen.findIndex((x) => digits(x.raw) === digits(d.raw));
        if (i >= 0) f.chosen.splice(i, 1); else f.chosen.push({ raw: d.raw, name: d.name });
        f.q = ''; const q = document.getElementById('fq'); if (q) q.value = '';
        paintFind();
        return;
      }
      startChatWith([d.raw]);
    },
    findGo() {
      const f = S.find;
      if (f.group) {
        if (f.chosen.length < 2) { toast('Pick at least 2 people'); return; }
        startChatWith(f.chosen.map((c) => c.raw), '');
        return;
      }
      if (looksLikeNumber(f.q)) startChatWith([digits(f.q)]);
    },
    // settings
    side(d) { store.side = d.side; save(); paintSettings(); haptic('tick'); },
    toggle(d) {
      const k = d.key;
      if (k === 'follow') { store.follow = !store.follow; save(); applyTheme(); paintSettings(); return; }
      const now = k === 'hideText' ? !S.prefs[k] : S.prefs[k] === false;
      S.prefs[k] = now;
      paintSettings();
      call('setPref', { key: k, value: now }).then(() => { if (k === 'keepAlive' && now && S.prefs.batteryFree === false) call('askBattery'); }).catch((e) => toast(errMsg(e)));
    },
    editQuick() { S.editQuick = !S.editQuick; paintSettings(); },
    saveQuick() { const ta = document.getElementById('qedit'); store.quick = parseQuick(ta ? ta.value : ''); save(); S.editQuick = false; paintSettings(); toast('Saved'); },
    askNotif() { call('askNotifications'); },
    battery() { call('askBattery'); },
    gmNotif() { call('openNotifSettings', { pkg: 'com.google.android.apps.messaging' }).catch((e) => toast(errMsg(e))); },
    copyLog() { call('log').then((log) => call('copy', { text: 'Orbit Messages build ' + BUILD + '\n' + log })).then(() => toast('Log copied')).catch((e) => toast(errMsg(e))); },
    clearMedia() { call('clearMedia').then(() => toast('Cleared')).catch((e) => toast(errMsg(e))); },
    source() { call('open', { url: 'https://github.com/SirBigSad/orbit-messages' }).catch(() => {}); },
    unlink() {
      confirmBox('Unlink from Google Messages?', 'This app stops getting your texts until you link it again. Nothing is deleted from your phone.', 'Unlink', true, () => {
        call('unlink').catch(() => {}).finally(() => {
          S.convs.clear(); S.threads.clear(); store.convs = []; store.contacts = null; S.contacts = null; save();
          S.st = { state: 'unlinked', linked: false }; S.pair = { phase: 'idle' }; S.stack = [{ name: 'connect' }]; mount();
        });
      });
    },
    // connect
    login() { S.pair = { phase: 'signin' }; call('login').catch((e) => { S.pair = { phase: 'failed', reason: 'start', error: errMsg(e) }; paintConnect(); }); },
    cancelLink() { call('cancelLink').catch(() => {}); S.pair = { phase: 'idle' }; paintConnect(); },
    retryLink() {
      S.pair = { phase: 'waiting' }; paintConnect();
      call('retryLink').catch((e) => { S.canRetry = false; S.pair = { phase: 'failed', reason: 'start', error: errMsg(e) }; paintConnect(); });
    },
    openGM() { call('openGoogleMessages').catch((e) => toast(errMsg(e))); },
    showPaste() { S.showPaste = true; paintConnect(); },
    pasteGo() {
      let cookies;
      try { cookies = parseCookies(document.getElementById('cookies').value); } catch (e) { toast('Couldn\'t read those cookies'); return; }
      S.pair = { phase: 'waiting' }; paintConnect();
      call('linkCookies', { cookies: JSON.stringify(cookies) }).catch((e) => { S.pair = { phase: 'failed', reason: 'start', error: errMsg(e) }; paintConnect(); });
    }
  };
  document.addEventListener('click', (e) => {
    if (suppressClick) { suppressClick = false; e.preventDefault(); return; }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.dataset.act === 'confirmNo' && e.target.closest('[data-stop]') && !e.target.closest('button')) return;
    if (el.classList.contains('viewer') && e.target.closest('button')) return;
    e.preventDefault();
    const fn = A[el.dataset.act];
    if (fn) fn(el.dataset, el);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target && e.target.id === 'fq') { e.preventDefault(); A.findGo(); }
  });
  let resizeT = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(() => { if (top().name === 'home') paintHome(); else if (top().name === 'thread') layoutThread(); }, 60);
  });
  // Keep "typing…" and times fresh.
  setInterval(() => { if (top().name === 'home') paintHome(); }, 30000);

  // =====================================================================================
  // Start
  // =====================================================================================
  applyTheme();
  mount();
  if (S.st.linked) {
    call('start').then((r) => onEvent('state', JSON.parse(r))).catch(() => {});
    loadConvs();
  }
})();
