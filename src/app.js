// Orbit Messages: the screens. Everything you see is drawn here; all texting goes through
// the engine (Google Messages on this phone) via window.Native.
// The look and the moves are the Ticker launcher's Orbit style: same colors, Glow Pro icons,
// spinning wheel, petals, sheets, controls and haptics.
(function () {
  'use strict';
  const BUILD = '__BUILD__';
  const PAL = (typeof window !== 'undefined' && window.PALETTES) || null;

  // =====================================================================================
  // Pure helpers (also checked by tests/check.js without a browser)
  // =====================================================================================
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const AV_COLORS = ['#3E8ED0', '#E0A030', '#7BC043', '#A855F7', '#22A06B', '#E5739B', '#2BB59A', '#5B67E0', '#D9463E', '#6B7280'];
  // The wheel, measured exactly like the launcher's: angles in degrees from the hub.
  const RING = { dock: [182, 211, 240, 269], first: 186, step: 21, shown: 5, edge: [199, 220, 241, 262] };
  const GROUPS = [['pinned', 'Pinned'], ['unread', 'Unread'], ['groups', 'Groups'], ['recent', 'Recent']];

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
    return conv && validHex(conv.color) ? conv.color : o[0] && validHex(o[0].color) ? o[0].color : hashColor(convName(conv));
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
    const i = list.findIndex((x) => x.id === m.id || (m.tmp && (x.tmp === m.tmp || x.id === 'local-' + m.tmp)));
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
  // Which chats sit on the wheel for each edge button. The ring spins, so there can be more than 5.
  function wheelSet(convs, group, pins) {
    let list;
    if (group === 'unread') list = convs.filter((c) => c.unread);
    else if (group === 'groups') list = convs.filter((c) => c.group);
    else if (group === 'recent') list = convs;
    else {
      const byId = new Map(convs.map((c) => [c.id, c]));
      list = (pins || []).map((id) => byId.get(id)).filter(Boolean);
      convs.forEach((c) => { if (c.pinned && list.indexOf(c) < 0) list.push(c); });
    }
    return list.slice(0, 20);
  }
  function wheelGeo(w, h, side) {
    const s = Math.max(0.86, Math.min(1.1, (Number(w) || 390) / 390));
    const W = Number(w) || 390;
    return { cx: side === 'left' ? 60 : W - 60, cy: (Number(h) || 844) - 60, s: s, r1: 118 * s, r2: 212 * s, r3: 292 * s, side: side === 'left' ? 'left' : 'right' };
  }
  function polar(g, r, deg) {
    const t = deg * Math.PI / 180;
    const x = g.cx + r * Math.cos(t);
    return { x: g.side === 'left' ? 2 * g.cx - x : x, y: g.cy + r * Math.sin(t) };
  }
  const slotAngle = (i, offset) => RING.first + (i - offset) * RING.step;
  function slotFade(deg) {
    const lo = RING.first - 10;
    const hi = RING.first + RING.step * (RING.shown - 1) + 10;
    if (deg < lo) return Math.max(0, 1 - (lo - deg) / 14);
    if (deg > hi) return Math.max(0, 1 - (deg - hi) / 14);
    return 1;
  }
  const maxOffset = (n) => Math.max(0, n - RING.shown);
  // Glow Pro lighting: the side of a disc facing the hub is lit.
  function lightVars(g, x, y) {
    const dx = g.cx - x;
    const dy = g.cy - y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len;
    const uy = dy / len;
    return { '--lx': Math.round(50 + ux * 38) + '%', '--ly': Math.round(50 + uy * 38) + '%', '--rd': Math.round(Math.atan2(ux, -uy) * 180 / Math.PI) + 'deg' };
  }
  function ringLayout(W, H, side) {
    const g = wheelGeo(W, H, side);
    return {
      k: g.s, hub: { x: g.cx, y: g.cy }, geo: g,
      dock: RING.dock.map((d) => polar(g, g.r1, d)),
      people: [0, 1, 2, 3, 4].map((i) => polar(g, g.r2, slotAngle(i, 0))),
      chips: RING.edge.map((d) => polar(g, g.r3, d)),
      top: g.cy - g.r3 - 24,
      r: { dock: g.r1, people: g.r2, chips: g.r3, disc: g.r3 - 34 }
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
  // Old saved settings use different names; bring them up to date.
  function migrate(st) {
    const map = { Favorites: 'pinned', Pinned: 'pinned', Unread: 'unread', Groups: 'groups', Recent: 'recent' };
    if (map[st.group]) st.group = map[st.group];
    if (!GROUPS.some((g) => g[0] === st.group)) st.group = 'recent';
    if (!st.theme || typeof st.theme !== 'object') st.theme = { auto: true, pattern: true, month: 0 };
    if (st.favs && !st.pins) st.pins = st.favs;
    delete st.favs;
    delete st.follow;
    if (st.icons !== 'color') st.icons = 'pro';
    if (['off', 'light', 'strong'].indexOf(st.haptics) < 0) st.haptics = 'light';
    if (st.side !== 'left') st.side = 'right';
    return st;
  }

  const Core = { esc, clock, fmtTime, dayLabel, initial, hashColor, textOn, convName, convColor, groupDots, sortConvs, visibleConvs, mergeMsg, digits,
    looksLikeNumber, matchContacts, matchConvs, wheelSet, wheelGeo, polar, slotAngle, slotFade, maxOffset, lightVars, ringLayout, parseQuick, linkify,
    pairReason, others, migrate, RING };
  if (typeof window !== 'undefined') window.OrbitCore = Core;
  if (typeof document === 'undefined') return;

  // =====================================================================================
  // Icons (same drawing style as the launcher's)
  // =====================================================================================
  const I = {
    back: 'M15 5l-7 7 7 7', close: 'M6 6l12 12 M18 6L6 18', search: 'M11 4a7 7 0 1 1 0 14a7 7 0 1 1 0-14z M20 20l-4-4',
    pencil: 'M4 20l1-4L16 5l3 3L8 19z M14 7l3 3', send: 'M4 12l16-8-6 16-3-7z', archive: 'M3 4h18v4H3z M5 8v12h14V8 M10 12h4',
    gear: 'M10.3 2.5h3.4l.5 2.6 1.8.8 2.2-1.5 2.4 2.4-1.5 2.2.8 1.8 2.6.5v3.4l-2.6.5-.8 1.8 1.5 2.2-2.4 2.4-2.2-1.5-1.8.8-.5 2.6h-3.4l-.5-2.6-1.8-.8-2.2 1.5-2.4-2.4 1.5-2.2-.8-1.8-2.6-.5v-3.4l2.6-.5.8-1.8-1.5-2.2 2.4-2.4 2.2 1.5 1.8-.8z M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0 -6z',
    phone: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
    gallery: 'M4 5h16v14H4z M4 15l5-5 4 4 3-3 4 4', camera: 'M3 8h4l2-3h6l2 3h4v11H3z M12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z',
    file: 'M6 3h9l4 4v14H6z M15 3v4h4', reply: 'M9 14L4 9l5-5 M4 9h10a6 6 0 0 1 6 6v4', copy: 'M9 9h11v11H9z M5 15H4V4h11v1',
    trash: 'M4 7h16 M9 7V4h6v3 M6 7l1 13h10l1-13', save: 'M12 4v11 M7 10l5 5 5-5 M5 20h14', ticks: 'M2 13l4 4 8-9 M10 16l1 1 8-9',
    tick: 'M5 12l5 5 9-10', check: 'M5 12l5 5 9-10', bubble: 'M4 5h16v11H9l-5 4z', ext: 'M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6',
    group: 'M9 11a3 3 0 1 0 0-6a3 3 0 1 0 0 6z M3 20a6 6 0 0 1 12 0 M17 8v6 M14 11h6', pin: 'M10 3h4v5.5l3 3.5H7l3-3.5z M12 12v9',
    unpin: 'M10 3h4v5.5l3 3.5H7l3-3.5z M12 12v9 M4 4l16 16', arrow: 'M5 12h14 M13 6l6 6-6 6', down: 'M6 9l6 6 6-6',
    phonedev: 'M7 2h10v20H7z M11 18h2', retry: 'M20 12a8 8 0 1 1-2.3-5.7 M20 4v4h-4', palette: 'M12 3a9 9 0 0 0 0 18c1.3 0 2-.8 2-1.8 0-1.5-1.5-1.8-1.5-3.2 0-1 .8-1.8 2-1.8H17a4 4 0 0 0 4-4C21 6.5 17 3 12 3z M7.5 9.8a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 1 0 0 -2.4z M9.5 5.8a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 1 0 0 -2.4z M14.5 5.8a1.2 1.2 0 1 0 0 2.4a1.2 1.2 0 1 0 0 -2.4z',
    hand: 'M9 11V5a2 2 0 0 1 4 0v5 M13 10V8a2 2 0 0 1 4 0v4 M17 11a2 2 0 0 1 4 0v3a7 7 0 0 1-7 7h-1a7 7 0 0 1-6-3.5L5 14a2 2 0 0 1 3.4-2l.6 1',
    read: 'M3 10l9-6 9 6-9 6z M3 10v10h18V10', fwd: 'M15 14l5-5-5-5 M20 9H10a6 6 0 0 0-6 6v4', chevron: 'M9 5l7 7-7 7'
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

  // =====================================================================================
  // Saved settings and state
  // =====================================================================================
  const KEY = 'orbit.v1';
  let store = { side: 'right', theme: { auto: true, pattern: true, month: 0 }, icons: 'pro', haptics: 'light', group: 'recent', pins: [],
    quick: ['On my way', 'Yes', 'Call you'], convs: [], contacts: null };
  try { Object.assign(store, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* first run */ }
  store = migrate(store);
  let saveTimer = 0;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        store.convs = visibleConvs(S.convs).slice(0, 60);
        localStorage.setItem(KEY, JSON.stringify(store));
      } catch (e) { /* storage full or off */ }
    }, 300);
  }
  function buzz(kind) { if (store.haptics !== 'off' && Native) { try { Native.haptic(kind || 'tick', store.haptics); } catch (e) { /* ignore */ } } }

  const S = {
    st: { state: 'starting', linked: false, email: '' },
    convs: new Map(), cursor: null, loadingConvs: false, loaded: false,
    archive: null,
    stack: [{ name: 'home' }],
    thread: null, threads: new Map(), typing: new Map(),
    contacts: store.contacts, contactsLoading: false,
    pair: { phase: 'idle' },
    prefs: {},
    petals: null, sheet: null, viewer: false,
    compact: false, offset: 0, ringList: [],
    find: { q: '', group: false, chosen: [] },
    upload: '', visible: true, preview: 0
  };
  (store.convs || []).forEach((c) => c && c.id && S.convs.set(c.id, c));
  try { S.st = JSON.parse(Native ? Native.stateNow() : '{}'); } catch (e) { /* not in the app */ }
  try { S.prefs = JSON.parse(Native ? Native.prefs() : '{}'); } catch (e) { /* not in the app */ }
  if (!S.st.linked) S.stack = [{ name: 'connect' }];

  const top = () => S.stack[S.stack.length - 1];
  const $ = (id) => document.getElementById(id);
  const app = $('app');
  let geo = wheelGeo(window.innerWidth, window.innerHeight, store.side);

  // =====================================================================================
  // Colors: the launcher's month themes and seasonal pattern
  // =====================================================================================
  function theme() {
    if (!PAL) return null;
    return S.preview ? PAL.THEMES[S.preview - 1] : PAL.themeFor(store.theme);
  }
  function applyTheme() {
    const t = theme();
    if (!t) return;
    const r = document.documentElement.style;
    ['bg', 'disc', 'ring', 'dash', 'chip', 'chipb', 'dock', 'muted', 'soft', 'acc', 'acctext', 'on', 'glow'].forEach((k) => r.setProperty('--' + k, t[k]));
    r.setProperty('--ulight', PAL.mixHex(t.dock, t.acc, 0.34));
    r.setProperty('--udark', PAL.mixHex(t.bg, t.dock, 0.3));
    r.setProperty('--uedge', PAL.rgba(t.chipb, 0.6));
    r.setProperty('--glow2', PAL.rgba(t.acc, 0.55));
    // Lists are lit from the hub's corner too.
    const lit = lightVars(geo, store.side === 'left' ? 0 : window.innerWidth, window.innerHeight);
    Object.keys(lit).forEach((k) => r.setProperty(k, lit[k]));
    paintPattern();
  }
  function paintPattern() {
    const el = $('pattern');
    const t = theme();
    if (!el || !t) return;
    el.innerHTML = store.theme.pattern ? PAL.pattern(t, window.innerWidth).map((p) =>
      '<svg width="' + p.size + '" height="' + p.size + '" viewBox="0 0 24 24" style="left:' + p.x + 'px;top:' + p.y + 'px;opacity:' + p.op + ';transform:rotate(' + p.rot + 'deg)">' + p.inner + '</svg>').join('') : '';
  }

  // =====================================================================================
  // Toast (launcher style)
  // =====================================================================================
  let toastTimer = 0;
  function toast(msg) {
    let t = $('toast');
    if (!t) { t = document.createElement('div'); t.id = 'toast'; t.className = 'toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.className = 'toast';
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
  }
  function errMsg(e) { return (e && e.message) || String(e || 'Something went wrong'); }

  // =====================================================================================
  // Avatars: Glow Pro discs like the launcher's icons, or plain colors
  // =====================================================================================
  function styleAttr(vars) { return vars ? ' style="' + Object.keys(vars).map((k) => k + ':' + vars[k]).join(';') + '"' : ''; }
  function bub(conv, vars, extra) {
    const pro = store.icons !== 'color';
    if (conv && conv.group) {
      if (pro) {
        const o = others(conv).slice(0, 4);
        let cells = o.map((p) => '<span class="ml">' + esc(initial(p.first || p.name || p.number)) + '</span>').join('');
        for (let i = o.length; i < 4; i++) cells += '<i></i>';
        return '<span class="bub uic"' + styleAttr(vars) + ' aria-hidden="true"><span class="rim"></span><span class="fgrid">' + cells + '</span>' + (extra || '') + '</span>';
      }
      return '<span class="bub" aria-hidden="true"><span class="fgrid">' + groupDots(conv).map((c) => '<i style="background:' + c + '"></i>').join('') + '</span>' + (extra || '') + '</span>';
    }
    return letterBub(convName(conv), convColor(conv), vars, extra);
  }
  function letterBub(name, color, vars, extra) {
    if (store.icons !== 'color') {
      return '<span class="bub uic"' + styleAttr(vars) + ' aria-hidden="true"><span class="rim"></span><span class="glt">' + esc(initial(name)) + '</span>' + (extra || '') + '</span>';
    }
    const col = validHex(color) ? color : hashColor(name);
    return '<span class="bub" style="background:' + col + ';color:' + textOn(col) + '" aria-hidden="true">' + esc(initial(name)) + (extra || '') + '</span>';
  }
  function glyphBub(icon, vars) {
    if (store.icons !== 'color') {
      return '<span class="bub uic"' + styleAttr(vars) + ' aria-hidden="true"><span class="rim"></span><svg class="gl" viewBox="0 0 24 24"><path d="' + I[icon] + '"></path></svg></span>';
    }
    return '<span class="bub" aria-hidden="true">' + svg(icon, 20) + '</span>';
  }

  // =====================================================================================
  // Loading data
  // =====================================================================================
  function phone() { return S.st && S.st.mode === 'phone'; }
  function linkedState(s) { return !!s && s.state !== 'unlinked' && s.state !== 'logged_out'; }

  function loadConvs(more) {
    if (S.loadingConvs || !linkedState(S.st)) return Promise.resolve();
    S.loadingConvs = true;
    return callJSON('convs', { folder: 'inbox', count: more ? 50 : 80, cursor: more && S.cursor ? JSON.stringify(S.cursor) : '' })
      .then((r) => {
        if (!more && r.convs.length) {
          const fresh = new Set(r.convs.map((c) => c.id));
          const oldest = Math.min.apply(null, r.convs.map((x) => x.ts || 0));
          for (const [id, c] of S.convs) if (!fresh.has(id) && !c.archived && (c.ts || 0) > oldest) S.convs.delete(id);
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
        if (d.state === 'logged_out' && was.state !== 'logged_out') toast('Google Messages unlinked this app');
        if (d.state === 'connected' && (lastState !== 'connected' || !S.loaded)) { loadConvs(); if (S.thread) refreshThread(); }
        lastState = d.state;
        paint();
        if (S.sheet && S.sheet.type === 'settings') renderSheet();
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
        if (S.thread && S.thread.id === d.conv) paintRoute();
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
      case 'login_ok': S.pair = { phase: 'waiting' }; paintConnect(); break;
      case 'login_cancelled': S.pair = { phase: 'idle' }; paintConnect(); break;
      case 'pair_emoji': S.pair = { phase: 'emoji', emoji: d.emoji }; buzz('click'); paintConnect(); break;
      case 'pair_done':
        S.pair = { phase: 'done' };
        S.st.linked = true;
        S.stack = [{ name: 'home' }];
        mount();
        toast('Linked to Google Messages');
        buzz('heavy');
        call('askNotifications').catch(() => {});
        break;
      case 'pair_failed':
        S.pair = { phase: 'failed', reason: d.reason, error: d.error };
        paintConnect();
        call('canRetry').then((r) => { S.canRetry = r === 'yes'; paintConnect(); }).catch(() => {});
        break;
      case 'phone_status':
        S.phone = d;
        if (top().name === 'connect') paintConnect();
        if (S.sheet && S.sheet.type === 'settings') renderSheet();
        break;
      case 'phone': if (d.battery === 'low') toast('Your phone\'s battery is low'); break;
      case 'prefs': S.prefs = d; if (S.sheet) renderSheet(); break;
      case 'send_failed': S.upload = ''; toast('Not sent: ' + (d.error || 'try again')); paintSoon(); break;
      case 'sent_media': S.upload = ''; paintSoon(); break;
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
    shareIn(text) { S.find = { q: '', group: false, chosen: [], share: text }; push({ name: 'find', mode: 'share' }); },
    resumed() {
      S.visible = true;
      try { S.prefs = JSON.parse(Native.prefs()); } catch (e) { /* ignore */ }
      applyTheme();
      call('state').then((r) => onEvent('state', JSON.parse(r))).catch(() => {});
      if (S.thread) { call('active', { conv: S.thread.id }).catch(() => {}); markRead(); }
      if (S.sheet) renderSheet();
    },
    paused() { S.visible = false; },
    back() { return goBack(); }
  };

  // =====================================================================================
  // Navigation: home stays underneath; chats, search and the rest rise over it
  // =====================================================================================
  function push(entry) { S.stack.push(entry); mount(); }
  function goBack() {
    if (S.viewer) { closeViewer(); return true; }
    if (S.petals) { closePetals(); return true; }
    if (S.sheet) { closeSheet(); return true; }
    if (S.stack.length > 1) {
      const left = S.stack.pop();
      if (left.name === 'thread') leaveThread();
      mount(true);
      return true;
    }
    return false;
  }
  function mount(back) {
    closePetals();
    const t = top();
    if (t.name === 'home') mountHome(back);
    else if (t.name === 'thread') mountThread();
    else if (t.name === 'find') mountFind();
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
    else if (t === 'archive') paintArchive();
    else if (t === 'connect') paintConnect();
  }

  // =====================================================================================
  // Home: chats on top, the thumb wheel in the corner
  // =====================================================================================
  function statusLabel() {
    const s = S.st.state;
    if (phone()) {
      return s === 'needs' ? '<div class="tlabel warn">Notification access is off<button class="act" data-act="phoneSetup">Fix</button></div>'
        : '<div class="tlabel">On this phone · via Google Messages</div>';
    }
    if (s === 'connected') return '<div class="tlabel">Linked · ' + esc(S.st.email || 'Google Messages') + '</div>';
    if (s === 'connecting' || s === 'starting') return '<div class="tlabel busy">Connecting…</div>';
    if (s === 'phone_offline') return '<div class="tlabel warn">Phone isn\'t answering</div>';
    if (s === 'other_session') return '<div class="tlabel warn">Open elsewhere<button class="act" data-act="useHere">Use here</button></div>';
    if (s === 'stopped') return '<div class="tlabel busy">Paused<button class="act" data-act="reconnect">Connect</button></div>';
    return '<div class="tlabel bad">Can\'t reach Google Messages<button class="act" data-act="reconnect">Retry</button></div>';
  }
  function chatRow(c) {
    const typing = (S.typing.get(c.id) || 0) > Date.now();
    let prev = typing ? 'typing…' : (c.fromMe ? 'You: ' : (c.group && c.previewName ? c.previewName.split(' ')[0] + ': ' : '')) + (c.preview || '');
    const ticks = !typing && c.fromMe && c.lastStatus === 'read' ? '<span class="ticks" role="img" aria-label="Read">' + svg('ticks', 16, 2.4) + '</span>' : '';
    if (!typing && c.fromMe && c.lastStatus === 'failed') prev = 'Not sent · ' + (c.preview || '');
    return '<button class="row' + (c.unread ? ' unread' : '') + '" data-act="open" data-id="' + esc(c.id) + '" data-hold="conv">' + bub(c) +
      '<span class="rbody"><span class="rtop"><span class="rname">' + esc(convName(c)) + '</span><span class="tag' + (c.rcs ? '' : ' sms') + '">' + (c.rcs ? 'RCS' : 'SMS') +
      '</span><span class="grow"></span><span class="rtime">' + esc(fmtTime(c.ts)) + '</span></span><span class="rbot">' + ticks +
      '<span class="rprev' + (typing ? ' typing' : '') + '">' + esc(prev) + '</span>' + (c.unread ? '<span class="udot" role="img" aria-label="Unread"></span>' : '') + '</span></span></button>';
  }
  function mountHome(back) {
    S.thread = null;
    app.innerHTML = '<div id="home"' + (back ? ' class="back"' : '') + '><div class="pattern" id="pattern"></div>' +
      '<div class="top" id="hometop"><div class="toprow"><span id="status"></span><button class="gear" data-act="settings" aria-label="Settings">' + svg('gear', 20, 1.8) + '</button></div>' +
      '<div class="title"><h1>Messages</h1><span id="newline"></span></div></div>' +
      '<nav class="list scroll rest" id="list" aria-label="Chats"></nav><div class="wheel" id="wheel"></div></div>';
    const list = $('list');
    list.addEventListener('scroll', () => {
      const c = S.compact ? list.scrollTop > 4 : list.scrollTop > 24;
      if (c !== S.compact) { S.compact = c; $('wheel').classList.toggle('compact', c); sizeList(); }
      if (list.scrollTop + list.clientHeight > list.scrollHeight - 300 && S.cursor && !S.loadingConvs) loadConvs(true);
    }, { passive: true });
    S.compact = false;
    paintPattern();
    paintHome(true);
  }
  function sizeList() {
    const list = $('list');
    const head = $('hometop');
    if (!list || !head) return;
    const L = ringLayout(window.innerWidth, window.innerHeight, store.side);
    list.style.top = (head.offsetTop + head.offsetHeight + 10) + 'px';
    list.classList.toggle('rest', !S.compact);
    list.style.bottom = S.compact ? '0px' : Math.max(0, window.innerHeight - L.top) + 'px';
    list.style.paddingBottom = S.compact ? '120px' : '12px';
  }
  function paintHome(fresh) {
    const convs = visibleConvs(S.convs);
    const unread = convs.filter((c) => c.unread).length;
    $('status').innerHTML = statusLabel();
    $('newline').outerHTML = unread
      ? '<button class="newline" id="newline" data-act="group" data-g="unread">' + svg('down', 16, 2.4) + unread + ' unread</button>'
      : '<span class="newline calm" id="newline">' + svg('check', 16, 2.4) + (S.loaded || convs.length ? 'All caught up' : 'Loading your chats…') + '</span>';
    const list = $('list');
    if (!convs.length) {
      list.innerHTML = '<div class="caught">' + (S.loadingConvs || !S.loaded ? 'Loading your chats from Google Messages…' : '<span class="cico">' + svg('bubble', 28) + '</span><b>No chats yet</b>Tap the big button to start one.') + '</div>';
    } else {
      list.innerHTML = convs.map(chatRow).join('') + (S.cursor ? '<button class="more" data-act="moreConvs">' + (S.loadingConvs ? 'Loading…' : 'More chats') + '</button>' : '');
    }
    sizeList();
    paintWheel(fresh);
  }
  function paintWheel(animate) {
    const W = window.innerWidth, H = window.innerHeight;
    geo = wheelGeo(W, H, store.side);
    const wheel = $('wheel');
    if (!wheel) return;
    S.ringList = wheelSet(visibleConvs(S.convs), store.group, store.pins);
    S.offset = Math.max(0, Math.min(maxOffset(S.ringList.length), Math.round(S.offset)));
    let h = '<svg class="rings part" width="' + W + '" height="' + H + '" viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true">' +
      '<circle cx="' + geo.cx + '" cy="' + geo.cy + '" r="' + (geo.r3 - 34) + '" fill="var(--disc)"></circle>' +
      '<circle cx="' + geo.cx + '" cy="' + geo.cy + '" r="' + geo.r1 + '" fill="none" stroke="var(--ring)"></circle>' +
      '<circle cx="' + geo.cx + '" cy="' + geo.cy + '" r="' + geo.r2 + '" fill="none" stroke="var(--ring)"></circle>' +
      '<circle cx="' + geo.cx + '" cy="' + geo.cy + '" r="' + geo.r3 + '" fill="none" stroke="var(--dash)" stroke-dasharray="2 7"></circle></svg>';
    GROUPS.forEach((g, i) => {
      const p = polar(geo, geo.r3, RING.edge[i]);
      h += '<button class="chip part' + (store.group === g[0] ? ' on' : '') + '" aria-pressed="' + (store.group === g[0]) + '" data-act="group" data-g="' + g[0] + '" style="left:' + p.x + 'px;top:' + p.y + 'px">' + g[1] + '</button>';
    });
    h += '<div id="ring" class="part' + (animate ? ' ring-in' : '') + '">';
    S.ringList.forEach((c, n) => {
      const first = convName(c).split(/[ ,]/)[0] || convName(c);
      h += '<button class="app" data-n="' + n + '" data-act="open" data-id="' + esc(c.id) + '" aria-label="' + esc(convName(c) + (c.unread ? ', unread' : '')) + '">' +
        bub(c, null, c.unread ? '<span class="badge dot"></span>' : '') + '<span class="lab">' + esc(first) + '</span></button>';
    });
    if (!S.ringList.length) {
      const p = polar(geo, geo.r2, RING.first + RING.step * 2);
      const msg = store.group === 'pinned' ? 'Hold a chat and slide to Pin to put it here.' : store.group === 'unread' ? 'All caught up.' : 'No group chats yet.';
      h += '<div class="wempty" style="left:' + (store.side === 'left' ? p.x - 20 : p.x - 150) + 'px;top:' + (p.y - 10) + 'px">' + msg + '</div>';
    }
    h += '</div>';
    const dock = [['find', 'search', 'Search chats'], ['archive', 'archive', 'Archived chats'], ['newgroup', 'group', 'New group'], ['gmessages', 'ext', 'Open Google Messages']];
    dock.forEach((d, i) => {
      const p = polar(geo, geo.r1, RING.dock[i]);
      h += '<button class="dock part" data-act="dock" data-to="' + d[0] + '" aria-label="' + d[2] + '" style="left:' + (p.x - 25) + 'px;top:' + (p.y - 25) + 'px">' + glyphBub(d[1], lightVars(geo, p.x, p.y)) + '</button>';
    });
    h += '<button class="hub" data-act="compose" aria-label="New message" style="left:' + (geo.cx - 40) + 'px;top:' + (geo.cy - 40) + 'px">' + svg('pencil', 28, 2.4) + '</button>';
    wheel.innerHTML = h;
    wheel.classList.toggle('compact', S.compact);
    placeRing();
  }
  // Puts each ring item at its angle for the current spin; items past the arc fade out.
  function placeRing() {
    document.querySelectorAll('#ring .app[data-n]').forEach((el) => {
      const i = Number(el.dataset.n);
      const deg = slotAngle(i, S.offset);
      const fade = slotFade(deg);
      const p = polar(geo, geo.r2, deg);
      el.style.left = (p.x - 42) + 'px';
      el.style.top = (p.y - 28) + 'px';
      const b = el.querySelector('.bub.uic');
      if (b) { const v = lightVars(geo, p.x, p.y); Object.keys(v).forEach((k) => b.style.setProperty(k, v[k])); }
      el.style.opacity = String(fade);
      el.style.visibility = fade > 0.02 ? 'visible' : 'hidden';
      el.style.pointerEvents = fade > 0.6 ? 'auto' : 'none';
    });
  }
  let spinAnim = 0;
  function settleRing(target) {
    cancelAnimationFrame(spinAnim);
    const from = S.offset;
    const to = Math.max(0, Math.min(maxOffset(S.ringList.length), Math.round(target)));
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 220);
      const e = 1 - Math.pow(1 - k, 3);
      S.offset = from + (to - from) * e;
      placeRing();
      if (k < 1) spinAnim = requestAnimationFrame(step);
    };
    spinAnim = requestAnimationFrame(step);
  }
  function setGroup(g) {
    if (g === store.group) { if (S.compact) { $('list').scrollTop = 0; } return; }
    store.group = g;
    S.offset = 0;
    save();
    buzz('tick');
    paintWheel(true);
  }
  function wheelAngle(x, y) {
    const mx = geo.side === 'left' ? 2 * geo.cx - x : x;
    return Math.atan2(y - geo.cy, mx - geo.cx);
  }
  function inWheelBand(x, y) {
    const mx = geo.side === 'left' ? 2 * geo.cx - x : x;
    const d = Math.hypot(mx - geo.cx, y - geo.cy);
    return d > geo.r2 - 56 && d < geo.r2 + 48 && y < geo.cy + 10 && mx < geo.cx + 10;
  }

  // =====================================================================================
  // Archived chats
  // =====================================================================================
  function backBtn() { return '<button class="gear" style="margin:0" data-act="back" aria-label="Back">' + svg('back', 20, 2.4) + '</button>'; }
  function mountArchive() {
    app.innerHTML = '<div class="overlay" id="archive"><div class="ohead">' + backBtn() + '<h2>Archived</h2></div><nav class="scroll" id="alist" style="flex:1;min-height:0;margin:0 -16px;padding:0 16px 30px"></nav></div>';
    paintArchive();
    callJSON('convs', { folder: 'archive', count: 100 }).then((r) => { S.archive = r.convs; paintArchive(); })
      .catch((e) => { S.archive = []; toast(errMsg(e)); paintArchive(); });
  }
  function paintArchive() {
    const el = $('alist');
    if (!el) return;
    if (!S.archive) { el.innerHTML = '<div class="dempty">Loading…</div>'; return; }
    el.innerHTML = S.archive.length ? sortConvs(S.archive).map(chatRow).join('') : '<div class="caught"><span class="cico">' + svg('archive', 28) + '</span><b>Nothing archived</b>Chats you archive in Google Messages show up here.</div>';
  }

  // =====================================================================================
  // A chat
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
    buzz('tick');
    push({ name: 'thread', id: id });
    call('active', { conv: id }).catch(() => {});
    if (!conv) callJSON('conv', { id: id }).then((c) => { S.convs.set(c.id, c); t.conv = c; paintThread(); }).catch(() => {});
    refreshThread();
  }
  function leaveThread() {
    if (S.thread) {
      stopTyping();
      const ta = $('ta');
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
    const box = $('msgs');
    const before = box ? box.scrollHeight - box.scrollTop : 0;
    callJSON('msgs', { conv: t.id, count: 40, cursor: JSON.stringify(t.cursor) }).then((r) => {
      r.msgs.forEach((m) => mergeMsg(t.msgs, m));
      t.cursor = r.msgs.length ? r.cursor : null;
    }).catch(() => { t.cursor = null; })
      .finally(() => {
        t.loading = false;
        if (S.thread === t) { paintThread(); const b = $('msgs'); if (b) b.scrollTop = b.scrollHeight - before; }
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
    if (!t) { S.stack = [{ name: 'home' }]; mount(true); return; }
    const W = window.innerWidth;
    const left = store.side === 'left';
    const hubX = left ? 60 : W - 60;
    const atb = (kind, icon, label) => '<button class="dock" data-act="pick" data-kind="' + kind + '" aria-label="' + label + '">' + glyphBub(icon) + '</button>';
    app.innerHTML = '<div class="overlay" id="thread"><div class="ohead" id="thead"></div>' +
      '<div class="msgs scroll" id="msgs" aria-live="polite"></div>' +
      '<div class="composer" id="composer"><svg class="ring118" width="' + W + '" height="200" viewBox="0 0 ' + W + ' 200" aria-hidden="true"><circle cx="' + hubX + '" cy="140" r="' + (118 * geo.s) + '" fill="none" stroke="var(--ring)"></circle></svg>' +
      '<div id="replybox"></div><div class="upload" id="upload"></div><div class="qrs" id="qr"></div>' +
      '<div class="inrow" id="inrow" style="flex-direction:' + (left ? 'row-reverse' : 'row') + '"><div class="inwrap">' +
      '<label class="reply"><textarea id="ta" rows="1" placeholder="Message" aria-label="Message"></textarea></label>' +
      (phone() ? '<div class="route" id="route" style="justify-content:' + (left ? 'flex-end' : 'flex-start') + '"></div></div>'
        : '<div class="attach" style="justify-content:' + (left ? 'flex-end' : 'flex-start') + '">' +
      atb('gallery', 'gallery', 'Photo or video') + atb('camera', 'camera', 'Camera') + atb('file', 'file', 'File') + '</div></div>') +
      '<button class="hub" id="sendb" data-act="send" aria-label="Send">' + svg('send', 28, 2.4) + '</button></div></div></div>';
    const ta = $('ta');
    ta.value = t.draft || '';
    ta.addEventListener('input', () => { autosize(ta); typingTick(); sendState(); });
    ta.addEventListener('focus', () => setTimeout(() => scrollBottom(true), 250));
    autosize(ta);
    const box = $('msgs');
    box.addEventListener('scroll', () => { if (box.scrollTop < 120) loadOlder(); }, { passive: true });
    paintThread(true);
    sendState();
    paintRoute();
  }
  // On-this-phone mode: say how a reply to this chat will leave.
  function paintRoute() {
    const t = S.thread;
    if (!t || !phone()) return;
    call('route', { conv: t.id }).then((r) => {
      const el = $('route');
      if (!el || S.thread !== t) return;
      t.route = r;
      el.innerHTML = r === 'gm' ? svg('check', 14, 2.6) + '<span>Replies go through Google Messages</span>'
        : r === 'sms' ? '<span>No fresh alert from this chat, so a reply goes as a plain text (SMS)</span>'
          : '<span>Nothing to reply through yet.</span><button class="linkbtn" data-act="openGM">Open Google Messages</button>';
    }).catch(() => {});
  }
  function autosize(ta) { ta.style.height = 'auto'; ta.style.height = Math.min(106, ta.scrollHeight) + 'px'; }
  function sendState() { const ta = $('ta'); const b = $('sendb'); if (ta && b) b.disabled = !ta.value.trim(); }
  function scrollBottom(force) {
    const box = $('msgs');
    if (box && (force || box.scrollHeight - box.scrollTop - box.clientHeight < 160)) box.scrollTop = box.scrollHeight;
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
    if (typingSent && S.thread) call('typing', { conv: S.thread.id, on: false }).catch(() => {});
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
  function mediaHTML(md) {
    const mime = String(md.mime || '');
    const ratio = md.w && md.h ? md.h / md.w : 0.75;
    const w = 240;
    const h = Math.max(90, Math.min(320, Math.round(w * ratio)));
    const thumb = md.thumb ? { id: md.thumb, key: md.thumbKey, mime: 'image/jpeg' } : { id: md.id, key: md.key, mime: mime };
    const src = '/media?id=' + encodeURIComponent(thumb.id) + '&key=' + encodeURIComponent(thumb.key) + '&mime=' + encodeURIComponent(thumb.mime);
    const data = ' data-mid="' + esc(md.id) + '" data-mkey="' + esc(md.key) + '" data-mime="' + esc(mime) + '" data-name="' + esc(md.name || '') + '"';
    if (mime.startsWith('image/')) return '<button class="media" data-act="view"' + data + ' style="width:' + w + 'px;height:' + h + 'px"><img src="' + esc(src) + '" alt="Photo" loading="lazy"></button>';
    if (mime.startsWith('video/') && md.thumb) {
      return '<button class="media" data-act="saveMedia"' + data + ' style="width:' + w + 'px;height:' + h + 'px" aria-label="Video, tap to save"><img src="' + esc(src) + '" alt=""><span class="play">' + PLAY + '</span></button>';
    }
    return '<button class="filechip" data-act="saveMedia"' + data + '>' + svg(mime.startsWith('audio/') ? 'bubble' : 'file', 18) + '<span>' + esc(md.name || mediaWord(mime)) + '</span>' + svg('save', 16) + '</button>';
  }
  function paintThread(stick) {
    const t = S.thread;
    if (!t || top().name !== 'thread' || !$('msgs')) return;
    const c = t.conv || S.convs.get(t.id) || {};
    const typing = (S.typing.get(t.id) || 0) > Date.now();
    const o = others(c);
    const sub = typing ? '<span class="live">typing…</span>' : c.group ? o.length + ' people · ' + (c.rcs ? 'RCS' : 'MMS') : (c.rcs ? 'RCS' : 'SMS') + (o[0] && o[0].number ? ' · ' + esc(o[0].number) : '');
    const dial = !c.group && o[0] && o[0].number ? '<button class="gear" style="margin:0" data-act="dial" data-number="' + esc(o[0].number) + '" aria-label="Call ' + esc(convName(c)) + '">' + svg('phone', 18) + '</button>' : '';
    $('thead').innerHTML = backBtn() + bub(c) + '<div class="who"><b>' + esc(convName(c)) + '</b><span>' + sub + '</span></div>' + dial;

    const box = $('msgs');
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
      (m.media || []).forEach((md) => { inner += mediaHTML(md); });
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
    if (t.loaded && !t.msgs.length) h += '<div class="caught"><span class="cico">' + svg('bubble', 28) + '</span><b>No messages yet</b>Say hi.</div>';
    box.innerHTML = h;
    if (near) box.scrollTop = box.scrollHeight;

    const rb = $('replybox');
    if (t.reply) {
      const r = t.reply;
      rb.innerHTML = '<div class="replying">' + svg('reply', 16) + '<span>Replying to ' + esc(r.fromMe ? 'yourself' : (r.sender || convName(c))) + ': ' + esc(r.text || mediaWord(r.media && r.media[0] && r.media[0].mime)) +
        '</span><button class="xs" data-act="cancelReply" aria-label="Cancel reply">' + svg('close', 14, 2.4) + '</button></div>';
    } else rb.innerHTML = '';
    $('upload').textContent = S.upload;
    const qr = $('qr');
    if (c.readOnly) {
      $('inrow').style.display = 'none';
      qr.innerHTML = '<div class="readonly">You can\'t reply to this conversation.</div>';
    } else {
      $('inrow').style.display = '';
      const qh = (store.quick || []).map((q) => '<button class="qr" data-act="quick" data-text="' + esc(q) + '">' + esc(q) + '</button>').join('');
      if (qr.innerHTML !== qh) qr.innerHTML = qh;
    }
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
    buzz('click');
    paintThread(true);
    call('send', { conv: t.id, text: text, reply: reply }).then((tmp) => {
      local.tmp = tmp;
      const real = t.msgs.find((m) => m.tmp === tmp && !m.local);
      if (real) t.msgs.splice(t.msgs.indexOf(local), 1);
      else local.id = 'local-' + tmp;
      const c = S.convs.get(t.id);
      if (c) { c.ts = Date.now(); c.preview = text; c.fromMe = true; c.lastStatus = 'sending'; }
      paintSoon();
    }).catch((e) => {
      local.status = 'failed';
      toast('Not sent: ' + errMsg(e));
      paintSoon();
    });
  }
  function react(msgId, emoji) {
    const t = S.thread;
    const m = t && t.msgs.find((x) => x.id === msgId);
    if (!m) return;
    const mineNow = (m.reactions || []).find((r) => r.mine);
    let action = 'add';
    if (mineNow && mineNow.emoji === emoji) action = 'remove';
    else if (mineNow) action = 'switch';
    const rs = (m.reactions || []).map((r) => Object.assign({}, r));
    if (mineNow) { const r = rs.find((x) => x.emoji === mineNow.emoji); r.count--; r.mine = false; }
    if (action !== 'remove') { let r = rs.find((x) => x.emoji === emoji); if (!r) { r = { emoji: emoji, count: 0 }; rs.push(r); } r.count++; r.mine = true; }
    m.reactions = rs.filter((r) => r.count > 0);
    buzz('click');
    paintThread();
    call('react', { conv: t.id, msg: m.id, emoji: emoji, action: action }).catch((e) => toast('Reaction not sent: ' + errMsg(e)));
  }

  // =====================================================================================
  // Hold for actions: petals around your thumb (the launcher's layout and moves)
  // =====================================================================================
  const EMOJI = ['❤️', '👍', '😂', '😮', '😢', '🙏'];
  const MORE_EMOJI = ['🔥', '🎉', '👎', '😡', '✅', '👀'];
  function petalSet(kind, id) {
    const P = (pid, text, icon, cls) => ({ id: pid, text: text, icon: icon, cls: cls || '' });
    if (kind === 'msg') {
      const m = S.thread && S.thread.msgs.find((x) => x.id === id);
      if (!m || m.local) return null;
      const c = (S.thread.conv || {});
      const list = [];
      if (!c.readOnly) list.push(P('reply', 'Reply', 'reply'));
      if (m.text) list.push(P('copy', 'Copy', 'copy'), P('forward', 'Forward', 'fwd'));
      if (m.media && m.media.length) list.push(P('save', 'Save', 'save'));
      if (!phone()) list.push(P('delete', 'Delete', 'trash', 'danger'));
      return list;
    }
    const c = S.convs.get(id) || (S.archive || []).find((x) => x.id === id);
    if (!c) return null;
    const pinned = (store.pins || []).indexOf(id) >= 0;
    const list = [P('pin', pinned ? 'Unpin' : 'Pin', pinned ? 'unpin' : 'pin')];
    if (c.unread) list.push(P('read', 'Read', 'read'));
    const o = others(c);
    if (!c.group && o[0] && o[0].number) list.push(P('call', 'Call', 'phone'));
    list.push(P('gm', 'Messages', 'ext'));
    return list;
  }
  function openPetals(kind, id, el) {
    const set = petalSet(kind, id);
    if (!set) return;
    const target = el.querySelector('.bub') || el;
    const br = target.getBoundingClientRect();
    const x = br.left + br.width / 2;
    const y = br.top + Math.min(br.height, 120) / 2;
    const W = window.innerWidth, H = window.innerHeight;
    const toward = Math.atan2(H * 0.45 - y, W / 2 - x) * 180 / Math.PI;
    const step = 27;
    const radius = 142 * geo.s;
    const fan = (dir) => set.map((p, k) => {
      const tt = (dir + (k - (set.length - 1) / 2) * step) * Math.PI / 180;
      return Object.assign({}, p, { x: Math.max(38, Math.min(W - 38, x + radius * Math.cos(tt))), y: Math.max(38, Math.min(H - 38, y + radius * Math.sin(tt))) });
    });
    let pts = fan(toward);
    let card, held;
    if (kind === 'msg') {
      const t = S.thread;
      const m = t.msgs.find((q) => q.id === id);
      const c = t.conv || {};
      el.classList.add('held');
      const mine = new Set((m.reactions || []).filter((r) => r.mine).map((r) => r.emoji));
      const all = EMOJI.concat(S.moreEmoji ? MORE_EMOJI : []);
      const who = m.fromMe ? 'You' : (m.sender || convName(c));
      held = m.fromMe ? glyphBub('bubble') : letterBub(who, c.group ? hashColor(who) : convColor(c));
      card = '<div class="phead">' + held + '<div><div class="pname">' + esc(who) + '</div><div class="psub">' + esc(clock(m.ts)) + ' · ' + (m.sms ? 'SMS' : 'RCS') +
        (m.fromMe && m.status ? ' · <b>' + esc(statusText(m).replace(' · Tap to retry', '')) + '</b>' : '') + '</div></div></div>' +
        (m.text || (m.media && m.media.length) ? '<div class="pnote">' + esc(m.text || mediaWord(m.media[0].mime)) + '</div>' : '') +
        (phone() ? '' : '<span class="slab">QUICK REACT</span><div class="emojis" role="toolbar" aria-label="Reactions">' +
        all.map((e) => '<button class="emo' + (mine.has(e) ? ' mine' : '') + '" data-act="react" data-id="' + esc(m.id) + '" data-emoji="' + e + '" aria-pressed="' + mine.has(e) + '">' + e + '</button>').join('') +
        (S.moreEmoji ? '' : '<button class="emo" data-act="moreEmoji" data-id="' + esc(m.id) + '" aria-label="More reactions" style="font-size:20px;color:var(--soft)">+</button>') + '</div>');
    } else {
      const c = S.convs.get(id) || (S.archive || []).find((q) => q.id === id);
      const o = others(c);
      held = bub(c);
      card = '<div class="phead">' + bub(c) + '<div><div class="pname">' + esc(convName(c)) + '</div><div class="psub">' + (c.rcs ? 'RCS' : 'SMS') +
        (c.group ? ' · ' + o.length + ' people' : o[0] && o[0].number ? ' · ' + esc(o[0].number) : '') + (c.unread ? ' · <b>unread</b>' : '') + '</div></div></div>' +
        (c.preview ? '<div class="pnote">' + esc((c.fromMe ? 'You: ' : '') + c.preview) + '</div>' : '');
    }
    const topCard = y > H * 0.5;
    let h = '<div class="petals" id="petals"><div class="phint" style="' + (topCard ? 'top:44px' : 'bottom:40px') + '">' + svg('hand', 18) + 'Slide to an action, then let go.</div>' +
      '<div class="pcard" style="' + (topCard ? 'top:78px' : 'bottom:74px') + '">' + card + '</div>' +
      '<svg class="pline" width="' + W + '" height="' + H + '" aria-hidden="true"><path id="pline" d="" stroke="var(--acc)" stroke-width="2" stroke-dasharray="4 5" stroke-linecap="round" fill="none"></path></svg>' +
      '<div class="pheld" style="left:' + x + 'px;top:' + y + 'px">' + held + '</div>';
    let layer = $('petalwrap');
    if (!layer) { layer = document.createElement('div'); layer.id = 'petalwrap'; document.body.appendChild(layer); }
    layer.innerHTML = h + '</div>';
    // A tall card (a message with its reactions) can reach the petals: swing the fan away from it.
    const cr = layer.querySelector('.pcard').getBoundingClientRect();
    const hits = (list) => list.some((p) => p.x + 40 > cr.left && p.x - 40 < cr.right && p.y + 40 > cr.top && p.y - 40 < cr.bottom);
    if (hits(pts)) {
      const tries = [-toward, 180 - toward, 90, -90, 0, 180].map((d) => fan(d));
      pts = tries.find((t) => !hits(t)) || pts;
    }
    S.petals = { kind: kind, id: id, x: x, y: y, pts: pts, hot: -1 };
    const wrap = $('petals');
    pts.forEach((p, k) => {
      wrap.insertAdjacentHTML('beforeend', '<button class="pet ' + p.cls + '" data-act="petal" data-n="' + k + '" style="left:' + p.x + 'px;top:' + p.y + 'px;animation-delay:' + (k * 25) + 'ms">' + svg(p.icon, 20) + esc(p.text) + '</button>');
    });
    buzz('click');
  }
  function hotPetal(px, py) {
    const pe = S.petals;
    if (!pe) return;
    let best = -1;
    let bd = 52;
    pe.pts.forEach((p, k) => { const d = Math.hypot(px - p.x, py - p.y); if (d < bd) { bd = d; best = k; } });
    if (best === pe.hot) return;
    pe.hot = best;
    document.querySelectorAll('#petals .pet').forEach((b, k) => b.classList.toggle('hot', k === best));
    const line = $('pline');
    if (line) line.setAttribute('d', best >= 0 ? 'M' + pe.x + ' ' + pe.y + 'L' + pe.pts[best].x + ' ' + pe.pts[best].y : '');
    if (best >= 0) buzz('tick');
  }
  function closePetals() {
    if (!S.petals) return;
    S.petals = null;
    const layer = $('petalwrap');
    if (layer) layer.innerHTML = '';
    document.querySelectorAll('.b.held').forEach((b) => b.classList.remove('held'));
  }
  function runPetal(k) {
    const pe = S.petals;
    if (!pe || !pe.pts[k]) return;
    const id = pe.pts[k].id;
    closePetals();
    buzz('click');
    if (pe.kind === 'msg') {
      const t = S.thread;
      const m = t && t.msgs.find((x) => x.id === pe.id);
      if (!m) return;
      if (id === 'copy') call('copy', { text: m.text }).then(() => toast('Copied')).catch((e) => toast(errMsg(e)));
      else if (id === 'reply') { t.reply = m; paintThread(); const ta = $('ta'); if (ta) ta.focus(); }
      else if (id === 'forward') { S.find = { q: '', group: false, chosen: [], share: m.text }; push({ name: 'find', mode: 'share' }); }
      else if (id === 'save') { const md = m.media[0]; call('save', { id: md.id, key: md.key, mime: md.mime, name: md.name }).then(toast).catch((e) => toast(errMsg(e))); }
      else if (id === 'delete') {
        confirmSheet('Delete this message?', 'It\'s deleted from Google Messages on your phone. The other person keeps their copy.', 'Delete', () => {
          call('delete', { msg: m.id }).then(() => { const i = t.msgs.indexOf(m); if (i >= 0) t.msgs.splice(i, 1); paintThread(); toast('Deleted'); }).catch((e) => toast(errMsg(e)));
        });
      }
      return;
    }
    const c = S.convs.get(pe.id) || (S.archive || []).find((x) => x.id === pe.id);
    if (!c) return;
    if (id === 'pin') {
      const i = store.pins.indexOf(c.id);
      if (i >= 0) { store.pins.splice(i, 1); toast('Taken off the wheel'); } else { store.pins.unshift(c.id); toast('Pinned ' + convName(c)); }
      save();
      paint();
    } else if (id === 'read') {
      const t = S.threads.get(c.id);
      const last = t && [...t.msgs].reverse().find((m) => !m.local);
      const mid = last ? last.id : c.latestId;
      c.unread = false; paint();
      if (mid) call('read', { conv: c.id, msg: mid }).catch(() => {});
    } else if (id === 'call') call('dial', { number: others(c)[0].number }).catch((e) => toast(errMsg(e)));
    else if (id === 'gm') call('openGoogleMessages').catch((e) => toast(errMsg(e)));
  }

  // =====================================================================================
  // Touch: spin, hold, slide (the launcher's rules)
  // =====================================================================================
  const HOLD_MS = 450;
  let pt = null, holdTimer = 0, swallowAt = 0;
  function clearHold() { clearTimeout(holdTimer); holdTimer = 0; }
  document.addEventListener('pointerdown', (e) => {
    clearHold();
    const x = e.clientX, y = e.clientY;
    if (S.petals) { pt = { kind: 'petals', x0: x, y0: y }; return; }
    if (S.sheet || S.viewer) { pt = null; return; }
    const ringEl = e.target.closest('#ring .app');
    const holdEl = e.target.closest('[data-hold]');
    pt = { x0: x, y0: y, x: x, y: y, moved: false, kind: 'screen', el: null, off0: S.offset };
    if (top().name === 'home' && !S.compact && (ringEl || (inWheelBand(x, y) && !e.target.closest('.chip, .hub, .dock, .gear, .row')))) {
      pt.kind = 'wheel';
      pt.el = ringEl;
      pt.a0 = wheelAngle(x, y);
      if (ringEl) {
        holdTimer = setTimeout(() => {
          holdTimer = 0;
          if (!pt || pt.moved) return;
          swallowAt = Date.now();
          openPetals('conv', ringEl.dataset.id, ringEl);
          pt.kind = 'hold';
        }, HOLD_MS);
      }
      return;
    }
    if (holdEl) {
      pt.kind = 'row';
      pt.el = holdEl;
      holdTimer = setTimeout(() => {
        holdTimer = 0;
        if (!pt || pt.moved) return;
        swallowAt = Date.now();
        openPetals(holdEl.dataset.hold, holdEl.dataset.id, holdEl);
        pt.kind = 'hold';
      }, HOLD_MS);
    }
  });
  document.addEventListener('pointermove', (e) => {
    if (!pt) return;
    const x = e.clientX, y = e.clientY;
    pt.x = x; pt.y = y;
    const far = Math.hypot(x - pt.x0, y - pt.y0) > 10;
    if (far && !pt.moved) { pt.moved = true; if (pt.kind !== 'hold') clearHold(); }
    if (pt.kind === 'hold' || pt.kind === 'petals') { hotPetal(x, y); return; }
    if (pt.kind === 'wheel' && pt.moved) {
      const n = S.ringList.length;
      let delta = (wheelAngle(x, y) - pt.a0) * 180 / Math.PI;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      const max = maxOffset(n);
      let off = pt.off0 - delta / RING.step;
      if (off < 0) off = off / 3;
      if (off > max) off = max + (off - max) / 3;
      if (Math.round(off) !== Math.round(S.offset)) buzz('tick');
      S.offset = off;
      cancelAnimationFrame(spinAnim);
      placeRing();
      swallowAt = Date.now();
    }
  });
  document.addEventListener('pointerup', (e) => {
    clearHold();
    const p = pt;
    pt = null;
    if (!p) return;
    if (p.kind === 'petals') {
      const k = Array.prototype.findIndex.call(document.querySelectorAll('#petals .pet'), (b) => b.contains(e.target));
      if (k >= 0) { swallowAt = Date.now(); runPetal(k); }
      else if (!e.target.closest('.pcard')) { swallowAt = Date.now(); closePetals(); }
      return;
    }
    if (p.kind === 'hold') {
      swallowAt = Date.now();
      if (S.petals && S.petals.hot >= 0) runPetal(S.petals.hot);
      // Let go without sliding: the petals stay so you can tap one.
      return;
    }
    if (p.kind === 'wheel' && p.moved) { swallowAt = Date.now(); settleRing(S.offset); }
  });
  document.addEventListener('pointercancel', () => {
    clearHold();
    if (pt && pt.kind === 'wheel' && pt.moved) settleRing(S.offset);
    if (pt && pt.kind !== 'hold' && pt.kind !== 'petals') pt = null;
  });
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  // =====================================================================================
  // Find a chat / new message / new group / forward (the launcher's search layout)
  // =====================================================================================
  function mountFind() {
    const mode = top().mode || 'new';
    const title = mode === 'share' ? 'Send to…' : mode === 'search' ? 'Search' : S.find.group ? 'New group' : 'New message';
    app.innerHTML = '<div class="overlay" id="find"><div class="ohead"><h2 id="ftitle">' + title + '</h2><span class="count" id="fcount"></span></div>' +
      '<div id="ftop" style="display:flex;flex-direction:column;gap:10px;flex-shrink:0"></div><div class="sres" id="sres"></div>' +
      '<div class="sbar"><label class="sfield">' + (mode === 'search' ? svg('search', 18) : '<b>To</b>') + '<input id="fq" type="text" autocomplete="off" placeholder="Name or number" aria-label="Name or number">' +
      '<button class="qclear" data-act="clearFind" aria-label="Clear">' + svg('close', 14, 2.6) + '</button></label>' +
      '<button class="sclose" data-act="findGo" id="fgo" aria-label="Close">' + svg('down', 24, 2.6) + '</button></div></div>';
    const q = $('fq');
    q.value = S.find.q || '';
    q.addEventListener('input', () => { S.find.q = q.value; paintFind(); });
    if (!S.contacts || !S.contacts.all || !S.contacts.all.length) loadContacts(); else if (!S.contactsLoading && !S.contactsFresh) { S.contactsFresh = true; loadContacts(); }
    paintFind();
    setTimeout(() => q.focus(), 140);
  }
  function paintFind() {
    const r = $('sres');
    if (!r) return;
    const f = S.find;
    const q = (f.q || '').trim();
    const contacts = S.contacts || { top: [], all: [] };
    const convs = visibleConvs(S.convs);
    $('ftitle').textContent = top().mode === 'share' ? 'Send to…' : top().mode === 'search' ? 'Search' : f.group ? 'New group' : 'New message';
    $('fcount').textContent = f.group && f.chosen.length ? f.chosen.length + ' picked' : '';
    let fh = '';
    if (f.share) fh += '<div class="replying" style="margin:0">' + svg('fwd', 16) + '<span>' + esc(f.share) + '</span></div>';
    if (f.group) {
      if (f.chosen.length) fh += '<div style="display:flex;gap:8px;flex-wrap:wrap">' + f.chosen.map((c, i) => '<button class="rec on" data-act="unchoose" data-i="' + i + '">' + esc(c.name) + ' ×</button>').join('') + '</div>';
    } else if (!q) {
      const recent = convs.slice(0, 8);
      if (recent.length) {
        fh += '<span class="slab">RECENT</span><div class="ibubs">' + recent.map((c) => '<button class="ibub" data-act="pickConv" data-id="' + esc(c.id) + '">' + bub(c) + '<span class="lab">' + esc(convName(c).split(/[ ,]/)[0]) + '</span></button>').join('') + '</div>';
      }
    }
    $('ftop').innerHTML = fh;

    let h = '';
    if (!f.group && top().mode === 'new') {
      h += '<div class="card"><button class="srow2" data-act="groupMode"><span class="ci" style="color:var(--acctext)">' + svg('group', 18) + '</span><span class="st"><span>Start a group chat</span></span></button></div>';
    }
    const chats = f.group ? [] : matchConvs(convs, q, 5);
    if (chats.length) {
      h += '<div class="card">' + chats.map((c) => '<button class="srow2" data-act="pickConv" data-id="' + esc(c.id) + '">' + bub(c) + '<span class="st"><span>' + esc(convName(c)) + '</span><small>' + esc(c.preview || '') + '</small></span><span class="tag' + (c.rcs ? '' : ' sms') + '">' + (c.rcs ? 'RCS' : 'SMS') + '</span></button>').join('') + '</div>';
    }
    const people = q ? matchContacts(contacts.all, q, 30) : (contacts.top && contacts.top.length ? contacts.top : (contacts.all || []).slice(0, 30));
    if (people.length) {
      h += '<div class="card">' + people.map((p) => {
        const on = f.group && f.chosen.some((x) => digits(x.raw) === digits(p.raw || p.number));
        return '<button class="srow2" data-act="pickContact" data-raw="' + esc(p.raw || p.number) + '" data-name="' + esc(p.name) + '">' + letterBub(p.name, p.color) + '<span class="st"><span>' + esc(p.name || p.number) + '</span><small>' + esc(p.number) + '</small></span>' +
          (f.group ? '<span class="check' + (on ? ' on' : '') + '">' + (on ? svg('check', 14, 3) : '') + '</span>' : '') + '</button>';
      }).join('') + '</div>';
    } else if (S.contactsLoading) h += '<div class="dempty">Loading contacts…</div>';
    if (looksLikeNumber(q)) {
      h += '<div class="card"><button class="srow2" data-act="pickContact" data-raw="' + esc(digits(q)) + '" data-name="' + esc(q) + '"><span class="ci" style="color:var(--acctext)">' + svg('phone', 16) + '</span><span class="st"><span>' + (f.group ? 'Add ' : 'Text ') + esc(q) + '</span></span></button></div>';
    }
    if (!h) h = '<div class="dempty">No matches.</div>';
    r.innerHTML = h;
    r.scrollTop = r.scrollHeight;
    const go = $('fgo');
    const ready = f.group ? f.chosen.length >= 2 : looksLikeNumber(q);
    go.innerHTML = ready ? svg('arrow', 22, 2.6) : svg('down', 24, 2.6);
    go.setAttribute('aria-label', ready ? (f.group ? 'Make the group' : 'Text this number') : 'Close');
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
    if (share) { const ta = $('ta'); if (ta) { ta.value = share; autosize(ta); sendState(); } }
  }

  // =====================================================================================
  // Sheets: settings, colors, confirm (the launcher's bottom sheets)
  // =====================================================================================
  let confirmCb = null;
  function openSheet(s) {
    S.sheet = s;
    let w = $('sheetwrap');
    if (!w) { w = document.createElement('div'); w.id = 'sheetwrap'; document.body.appendChild(w); }
    w.innerHTML = '<div class="scrim" data-act="closeSheet"></div><div class="sheet" id="sheet" role="dialog" aria-modal="true"></div>';
    renderSheet();
    buzz('tick');
  }
  function closeSheet() {
    if (!S.sheet) return;
    S.sheet = null;
    S.preview = 0;
    applyTheme();
    const sh = $('sheet');
    const w = $('sheetwrap');
    if (sh) { sh.classList.add('leaving'); setTimeout(() => { if (!S.sheet && w) w.innerHTML = ''; }, 160); } else if (w) w.innerHTML = '';
  }
  function confirmSheet(title, text, yes, cb) {
    confirmCb = cb;
    openSheet({ type: 'confirm', title: title, text: text, yes: yes });
  }
  function tog(act, on, label) {
    return '<button class="tog' + (on ? ' on' : '') + '" role="switch" aria-checked="' + !!on + '" aria-label="' + esc(label) + '" data-act="' + act + '"><i></i></button>';
  }
  function sw(act, title, on, sub) {
    return '<div class="srow"><span class="stack"><span>' + esc(title) + '</span>' + (sub ? '<span class="ssub">' + esc(sub) + '</span>' : '') + '</span>' + tog(act, on, title) + '</div>';
  }
  function seg(act, opts, cur) {
    return '<div class="seg" role="group">' + opts.map((o) => '<button data-act="' + act + '" data-v="' + o[0] + '" aria-pressed="' + (cur === o[0]) + '">' + o[1] + '</button>').join('') + '</div>';
  }
  function renderSheet() {
    const sh = $('sheet');
    if (!sh || !S.sheet) return;
    const keep = sh.scrollTop;
    const s = S.sheet;
    let h = '<div class="grab"></div>';
    if (s.type === 'confirm') {
      h += '<h3 class="stitle">' + esc(s.title) + '</h3><p class="snote">' + esc(s.text) + '</p><div class="bbtns"><button class="bb" data-act="closeSheet">Cancel</button><button class="bb warn" data-act="confirmYes">' + esc(s.yes) + '</button></div>';
    } else if (s.type === 'colors') {
      const cur = PAL.themeFor(store.theme);
      h += '<h3 class="stitle">Colors</h3>' +
        sw('t-auto', 'Change with the month', store.theme.auto, store.theme.auto ? 'Switches on the 1st. Now: ' + cur.month + ', ' + cur.name : 'Keeping ' + cur.month + ', ' + cur.name + ' all year') +
        sw('t-pat', 'Seasonal pattern', store.theme.pattern, 'Faint shapes behind your chats') +
        '<div class="slabel">' + (store.theme.auto ? 'TAP A MONTH TO PREVIEW IT' : 'TAP A MONTH TO KEEP IT') + '</div><div class="months">' +
        PAL.THEMES.map((t, i) => {
          const m = i + 1;
          const on = S.preview ? S.preview === m : (cur === t);
          return '<button class="mtile" data-act="t-month" data-m="' + m + '" aria-pressed="' + on + '" style="background:' + t.bg + ';border-color:' + (on ? t.acc : t.chipb) + '">' +
            '<i style="background:' + t.acc + '"></i><span class="stack"><span>' + t.month + '</span><span style="color:' + t.acctext + '">' + t.name + '</span></span></button>';
        }).join('') + '</div><p class="snote" style="margin-top:12px">The same 12 looks as your launcher. Set them the same way here to keep the two matched.</p>' +
        '<div class="bbtns"><button class="bb solid" data-act="settings">Done</button></div>';
    } else {
      const p = S.prefs || {};
      const st = S.st.state;
      const words = { connected: 'Linked to Google Messages', connecting: 'Connecting…', starting: 'Connecting…', phone_offline: 'Phone isn\'t answering', other_session: 'Messages for Web is open elsewhere', error: 'Can\'t reach Google Messages', stopped: 'Paused' }[st] || 'Not linked';
      const t = theme();
      h += '<h3 class="stitle">Settings</h3>' + (phone()
        ? '<div class="bcard"><div class="bhead"><span class="bico' + (st === 'connected' ? ' ok' : ' bad') + '">' + svg(st === 'connected' ? 'check' : 'phonedev', 18, 2.2) + '</span>' +
          '<span class="stack"><span class="bt">' + (st === 'connected' ? 'Running on this phone' : 'Notification access is off') + '</span><span class="ssub">Through Google Messages\' alerts. No sign-in.</span></span></div>' +
          '<div class="bbtns"><button class="bb' + (st === 'connected' ? '' : ' solid') + '" data-act="phoneSetup">Check setup</button><button class="bb warn" data-act="unlink">Turn off</button></div></div>'
        : '') + (phone() ? '<div hidden>' : '') +
        '<div class="bcard"><div class="bhead"><span class="bico' + (st === 'connected' ? ' ok' : st === 'error' ? ' bad' : '') + '">' + svg(st === 'connected' ? 'check' : 'phonedev', 18, 2.2) + '</span>' +
        '<span class="stack"><span class="bt">' + esc(words) + '</span><span class="ssub">' + (S.st.email ? esc(S.st.email) + ' · ' : '') + 'Google account pairing' + (S.st.detail && st !== 'connected' ? ' · ' + esc(S.st.detail) : '') + '</span></span></div>' +
        '<div class="bbtns"><button class="bb" data-act="reconnect">Reconnect</button>' + (st === 'other_session' ? '<button class="bb solid" data-act="useHere">Use here</button>' : '') + '<button class="bb warn" data-act="unlink">Unlink</button></div></div>' + (phone() ? '</div>' : '') +
        '<div class="slabel">LOOK</div>' +
        '<button class="srow" data-act="colors"><span class="stack"><span>Colors</span><span class="ssub">' + (store.theme.auto ? 'Changes with the month · ' : 'Kept · ') + esc(t.month + ', ' + t.name) + '</span></span><span class="sub">' + svg('palette', 18) + '</span></button>' +
        '<div class="srow static col"><span class="stack"><span>Chat icons</span><span class="ssub">Glow Pro, like your launcher\'s app icons, or each person\'s color</span></span>' + seg('icons', [['pro', 'Glow Pro'], ['color', 'Colors']], store.icons) + '</div>' +
        '<div class="srow static col"><span class="stack"><span>Thumb side</span><span class="ssub">Where the wheel and send button sit</span></span>' + seg('side', [['left', 'Left'], ['right', 'Right']], store.side) + '</div>' +
        '<div class="slabel">FEEL</div>' +
        '<div class="srow static col"><span class="stack"><span>Vibration</span><span class="ssub">Taps as you spin, hold and slide</span></span>' + seg('haptics', [['off', 'Off'], ['light', 'Light'], ['strong', 'Strong']], store.haptics) + '</div>' +
        '<div class="slabel">QUICK REPLIES</div>' +
        (S.editQuick ? '<div class="srow static col"><textarea class="qedit" id="qedit" aria-label="Quick replies, one per line">' + esc((store.quick || []).join('\n')) + '</textarea><span class="ssub">One per line, up to 8.</span><div class="bbtns"><button class="bb" data-act="editQuick">Cancel</button><button class="bb solid" data-act="saveQuick">Save</button></div></div>'
          : '<button class="srow" data-act="editQuick"><span class="stack"><span>Quick replies</span><span class="ssub">' + esc((store.quick || []).join(' · ') || 'None') + '</span></span><span class="sub">' + svg('pencil', 16) + '</span></button>') +
        '<div class="slabel">NOTIFICATIONS</div>' +
        (p.notifAllowed === false ? '<button class="srow" data-act="askNotif"><span class="stack"><span>Allow notifications</span><span class="ssub">Android is blocking them right now</span></span><span class="sub go">Allow</span></button>' : '') +
        sw('p-notify', 'New message alerts', p.notify !== false) +
        sw('p-notifReply', 'Reply from the notification', p.notifReply !== false) +
        sw('p-hideText', 'Hide text on the lock screen', !!p.hideText) +
        '<button class="srow" data-act="gmNotif"><span class="stack"><span>Silence Google Messages\' alerts</span><span class="ssub">' + (phone() ? 'Set them to Silent, not off. Orbit reads your texts from them.' : 'So each text doesn\'t alert twice. Texts still arrive.') + '</span></span><span class="sub">' + svg('chevron', 18) + '</span></button>' +
        (phone() ? sw('p-hideGoogle', 'Clear Google Messages\' alerts for me', !!p.hideGoogle, 'Tidier, but replies may fall back to plain SMS more often') : '') +
        '<div class="slabel">CONNECTION</div>' +
        (phone() ? '' : sw('p-keepAlive', 'Keep the link running', p.keepAlive !== false, 'Stays connected in the background so alerts arrive')) +
        (p.batteryFree === false ? '<button class="srow" data-act="battery"><span class="stack"><span>Let it run in the background</span><span class="ssub">Stops Android from pausing it to save battery</span></span><span class="sub go">Fix</span></button>' : '') +
        '<div class="slabel">HELP</div>' +
        '<button class="srow" data-act="copyLog"><span class="stack"><span>Copy the troubleshooting log</span><span class="ssub">Paste it to whoever is helping you</span></span><span class="sub">' + svg('copy', 18) + '</span></button>' +
        '<button class="srow" data-act="clearMedia"><span class="stack"><span>Clear saved photos</span><span class="ssub">They download again when needed</span></span><span class="sub">' + svg('trash', 18) + '</span></button>' +
        '<button class="srow" data-act="source"><span class="stack"><span>Source code</span><span class="ssub">github.com/SirBigSad/orbit-messages</span></span><span class="sub">' + svg('ext', 18) + '</span></button>' +
        '<div class="sfoot">Orbit Messages build ' + esc(BUILD) + '. Built on mautrix-gmessages, AGPL-3.0.</div>';
    }
    sh.innerHTML = h;
    sh.scrollTop = keep;
  }

  // =====================================================================================
  // Connect to Google Messages
  // =====================================================================================
  function mountConnect() {
    app.innerHTML = '<div class="overlay" id="connect"></div>';
    paintConnect();
  }
  function paintConnect() {
    const el = $('connect');
    if (!el) return;
    const P = S.pair;
    const art = (still) => '<div class="orbitart' + (still ? ' still' : '') + '"><svg width="100%" height="230" viewBox="0 0 342 230" preserveAspectRatio="xMidYMid meet" aria-hidden="true">' +
      '<circle cx="171" cy="115" r="112" fill="var(--disc)"></circle><circle cx="171" cy="115" r="56" fill="none" stroke="var(--ring)"></circle>' +
      '<circle cx="171" cy="115" r="96" fill="none" stroke="var(--acc)" stroke-width="2" stroke-dasharray="3 6" opacity=".8"></circle>' +
      '<circle cx="171" cy="115" r="112" fill="none" stroke="var(--dash)" stroke-dasharray="2 7"></circle></svg>' +
      '<span class="core">' + glyphBub('phonedev') + '</span><span class="moon">' + svg('bubble', 24, 2.2) + '</span></div>';
    let h = '';
    if (P.phase === 'waiting') {
      h += art(false) + '<h1 class="ctitle">Waking up your phone…</h1><p class="ctext">Signed in. Now Google Messages on this phone needs to say yes. Keep it unlocked and online.</p>' +
        '<button class="big ghost" data-act="cancelLink">Cancel</button>';
    } else if (P.phase === 'emoji') {
      h += '<h1 class="ctitle" style="margin-top:20px">Tap the matching emoji</h1><p class="ctext">Google Messages on your phone is showing a few emoji. Tap this one:</p>' +
        '<div class="emoji-big" aria-label="Emoji to tap">' + esc(P.emoji) + '</div>' +
        '<p class="ctext">If you don\'t see them, open Google Messages and look for the "Pair device" prompt.</p>' +
        '<button class="big ghost" data-act="openGM">' + svg('ext', 18) + 'Open Google Messages</button><button class="big ghost" data-act="cancelLink">Cancel</button>';
    } else if (P.phase === 'phone') {
      const ps = S.phone || {};
      const row = (ok, title, sub, act, word) => '<li><span class="n' + (ok ? ' done' : ' now') + '">' + (ok ? svg('check', 14, 3) : '!') + '</span><span style="flex:1"><b style="color:var(--text)">' + title + '</b><br>' + sub + '</span>' +
        (ok ? '' : '<button class="bb solid" style="flex:none;padding:0 14px;height:38px" data-act="' + act + '">' + word + '</button>') + '</li>';
      h += '<h1 class="ctitle" style="margin-top:20px">Set up on this phone</h1><p class="ctext">No sign-in. Orbit reads new texts from Google Messages\' alerts on this phone and replies through them, so RCS chats stay RCS.</p>' +
        (ps.gm === false ? '<div class="err">Google Messages isn\'t installed on this phone. Orbit needs it.</div>' : '') +
        '<div class="card"><ol class="steps">' +
        row(!!ps.listener, 'Notification access', 'Lets Orbit see new texts and reply to them', 'grantListener', 'Turn on') +
        row(!!ps.sms && !!ps.contacts && !!ps.send, 'Texts and contacts', 'For your older SMS, people\'s names and plain-text replies', 'grantPerms', 'Allow') +
        '</ol></div>' +
        '<p class="fine" style="text-align:left">If Android says <b>Restricted setting</b> or the switch is greyed out: open App info, tap the three dots in the top corner, choose <b>Allow restricted settings</b>, then come back and try again.</p>' +
        '<button class="big ghost" data-act="appInfo">' + svg('ext', 18) + 'Open App info</button>' +
        '<button class="big" data-act="usePhone"' + (ps.listener ? '' : ' disabled style="opacity:.45"') + '>Start' + svg('arrow', 18, 2.4) + '</button>' +
        '<p class="fine">Keep Google Messages as your texting app and leave its notifications on. You can set them to Silent.</p>' +
        '<button class="big ghost" data-act="phoneBack">Back</button>';
    } else {
      h += art(true) + '<h1 class="ctitle">Connect to Google Messages</h1><p class="ctext">Your texts keep going through Google Messages on this phone. This app is the new look on top, with RCS and all.</p>';
      if (P.phase === 'failed') {
        h += '<div class="err">' + esc(pairReason(P.reason, P.error)) + '</div>';
        if (S.canRetry) h += '<button class="big" data-act="retryLink">' + svg('retry', 18, 2.4) + 'Try again</button>';
      }
      if (S.st.state === 'logged_out') h += '<div class="err">Google Messages unlinked this app. Link it again below.</div>';
      h += '<button class="big" data-act="phoneSetup">Set up on this phone' + svg('arrow', 18, 2.4) + '</button>' +
        '<p class="fine">No sign-in needed. Works through Google Messages\' alerts.</p>' +
        '<div class="slab" style="margin-top:6px">OR PAIR WITH YOUR GOOGLE ACCOUNT</div>' +
        '<div class="card"><ol class="steps">' +
        '<li><span class="n">1</span><span>Google Messages is your default texting app, with RCS chats on</span></li>' +
        '<li><span class="n">2</span><span>In Google Messages: profile picture › <b>Device pairing</b> › use <b>Google account pairing</b> · <a href="#" data-act="openGM">Open it</a></span></li>' +
        '<li><span class="n now">3</span><span style="color:var(--text);font-weight:600">Sign in with the Google account that Messages uses</span></li></ol></div>' +
        '<button class="big ghost" data-act="login">' + (P.phase === 'failed' && S.canRetry ? 'Sign in again' : 'Sign in with Google' + svg('arrow', 18, 2.4)) + '</button>' +
        '<p class="fine">Then tap the matching emoji on your phone. Keep the phone online: every text goes through it. Opening Messages for Web on a computer pauses this app until you tap "Use here".</p>' +
        (S.showPaste ? '<div class="paste"><p class="fine" style="text-align:left">Advanced: paste Google sign-in cookies for messages.google.com as JSON ({"SID":"…","OSID":"…",…}) or as "name=value; name=value".</p><textarea id="cookies" aria-label="Cookies"></textarea>' +
          '<button class="big ghost" data-act="pasteGo" style="margin-top:10px">Link with these</button></div>' : '<button class="linkbtn fine" data-act="showPaste" style="align-self:center">Trouble signing in?</button>');
    }
    el.innerHTML = h;
  }
  function parseCookies(text) {
    text = String(text || '').trim();
    if (text.startsWith('{')) return JSON.parse(text);
    const out = {};
    text.split(/;\s*|\n/).forEach((part) => { const i = part.indexOf('='); if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim(); });
    return out;
  }

  // =====================================================================================
  // Photo viewer
  // =====================================================================================
  function openViewer(d) {
    const src = '/media?id=' + encodeURIComponent(d.mid) + '&key=' + encodeURIComponent(d.mkey) + '&mime=' + encodeURIComponent(d.mime);
    S.viewer = true;
    let w = $('viewwrap');
    if (!w) { w = document.createElement('div'); w.id = 'viewwrap'; document.body.appendChild(w); }
    w.innerHTML = '<div class="viewer" data-act="closeViewer"><img src="' + esc(src) + '" alt="Photo"><div class="vbar"><button class="gear" style="margin:0" data-act="closeViewer" aria-label="Close">' + svg('close', 18, 2.2) + '</button>' +
      '<button class="gear" style="margin:0" data-act="saveMedia" data-mid="' + esc(d.mid) + '" data-mkey="' + esc(d.mkey) + '" data-mime="' + esc(d.mime) + '" data-name="' + esc(d.name || '') + '" aria-label="Save">' + svg('save', 18) + '</button></div></div>';
  }
  function closeViewer() { S.viewer = false; const w = $('viewwrap'); if (w) w.innerHTML = ''; }

  // =====================================================================================
  // Taps
  // =====================================================================================
  const A = {
    back() { goBack(); },
    open(d) { openThread(d.id); },
    compose() { S.find = { q: '', group: false, chosen: [] }; push({ name: 'find', mode: 'new' }); },
    group(d) { setGroup(d.g); },
    dock(d) {
      buzz('tick');
      if (d.to === 'find') { S.find = { q: '', group: false, chosen: [] }; push({ name: 'find', mode: 'search' }); }
      else if (d.to === 'archive') push({ name: 'archive' });
      else if (d.to === 'newgroup') { S.find = { q: '', group: true, chosen: [] }; push({ name: 'find', mode: 'new' }); }
      else if (d.to === 'gmessages') call('openGoogleMessages').catch((e) => toast(errMsg(e)));
    },
    settings() { try { S.prefs = JSON.parse(Native.prefs()); } catch (e) { /* ignore */ } S.preview = 0; applyTheme(); openSheet({ type: 'settings' }); },
    colors() { openSheet({ type: 'colors' }); },
    closeSheet() { closeSheet(); },
    closeViewer() { closeViewer(); },
    confirmYes() { const cb = confirmCb; confirmCb = null; closeSheet(); if (cb) cb(); },
    moreConvs() { loadConvs(true); },
    useHere() { call('useHere').then(() => toast('Using this app for Google Messages')).catch((e) => toast(errMsg(e))); },
    reconnect() { S.st.state = 'connecting'; paint(); call('reconnect').catch((e) => toast('Still can\'t connect: ' + errMsg(e))); },
    send() {
      const ta = $('ta');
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
      call('pick', { conv: t.id, kind: d.kind, reply: t.reply ? t.reply.id : '' }).then(() => { S.upload = 'Sending…'; t.reply = null; paintThread(); })
        .catch((e) => { if (errMsg(e) !== 'cancelled') toast(errMsg(e)); });
    },
    view(d) { openViewer(d); },
    saveMedia(d) { call('save', { id: d.mid, key: d.mkey, mime: d.mime, name: d.name }).then(toast).catch((e) => toast(errMsg(e))); },
    openUrl(d) { call('open', { url: d.url }).catch(() => {}); },
    dial(d) { call('dial', { number: d.number }).catch((e) => toast(errMsg(e))); },
    petal(d) { runPetal(+d.n); },
    react(d) { closePetals(); react(d.id, d.emoji); },
    toggleReact(d) { react(d.id, d.emoji); },
    moreEmoji(d) {
      S.moreEmoji = true;
      const id = d.id;
      closePetals();
      const el = document.querySelector('.b[data-id="' + CSS.escape(id) + '"]');
      if (el) openPetals('msg', id, el);
    },
    // find
    clearFind() { S.find.q = ''; const q = $('fq'); if (q) { q.value = ''; q.focus(); } paintFind(); },
    groupMode() { S.find.group = true; S.find.chosen = []; paintFind(); },
    unchoose(d) { S.find.chosen.splice(+d.i, 1); paintFind(); },
    pickConv(d) { afterPick(d.id); },
    pickContact(d) {
      const f = S.find;
      if (f.group) {
        const i = f.chosen.findIndex((x) => digits(x.raw) === digits(d.raw));
        if (i >= 0) f.chosen.splice(i, 1); else f.chosen.push({ raw: d.raw, name: d.name });
        f.q = ''; const q = $('fq'); if (q) q.value = '';
        buzz('tick');
        paintFind();
        return;
      }
      startChatWith([d.raw]);
    },
    findGo() {
      const f = S.find;
      if (f.group && f.chosen.length >= 2) { startChatWith(f.chosen.map((c) => c.raw), ''); return; }
      if (!f.group && looksLikeNumber(f.q)) { startChatWith([digits(f.q)]); return; }
      goBack();
    },
    // settings
    side(d) { store.side = d.v; save(); geo = wheelGeo(window.innerWidth, window.innerHeight, store.side); applyTheme(); buzz('tick'); renderSheet(); paint(); },
    icons(d) { store.icons = d.v; save(); buzz('tick'); renderSheet(); paint(); },
    haptics(d) { store.haptics = d.v; save(); buzz('click'); renderSheet(); },
    't-auto'() {
      const cur = PAL.themeFor(store.theme);
      store.theme.auto = !store.theme.auto;
      if (!store.theme.auto) store.theme.month = S.preview || PAL.THEMES.indexOf(cur) + 1;
      S.preview = 0; save(); buzz('tick'); applyTheme(); renderSheet();
    },
    't-pat'() { store.theme.pattern = !store.theme.pattern; save(); buzz('tick'); applyTheme(); renderSheet(); },
    't-month'(d) {
      const m = +d.m;
      if (store.theme.auto) S.preview = S.preview === m ? 0 : m;
      else { store.theme.month = m; save(); }
      buzz('tick'); applyTheme(); renderSheet();
    },
    editQuick() { S.editQuick = !S.editQuick; renderSheet(); },
    saveQuick() { const ta = $('qedit'); store.quick = parseQuick(ta ? ta.value : ''); save(); S.editQuick = false; renderSheet(); toast('Saved'); },
    askNotif() { call('askNotifications'); },
    battery() { call('askBattery'); },
    gmNotif() { call('openNotifSettings', { pkg: 'com.google.android.apps.messaging' }).catch((e) => toast(errMsg(e))); },
    copyLog() { call('log').then((log) => call('copy', { text: 'Orbit Messages build ' + BUILD + '\n' + log })).then(() => toast('Log copied')).catch((e) => toast(errMsg(e))); },
    clearMedia() { call('clearMedia').then(() => toast('Cleared')).catch((e) => toast(errMsg(e))); },
    source() { call('open', { url: 'https://github.com/SirBigSad/orbit-messages' }).catch(() => {}); },
    unlink() {
      confirmSheet(phone() ? 'Turn off Orbit on this phone?' : 'Unlink from Google Messages?', phone() ? 'Orbit stops showing your texts until you set it up again. Nothing is deleted, and Google Messages keeps working.' : 'This app stops getting your texts until you link it again. Nothing is deleted from your phone.', phone() ? 'Turn off' : 'Unlink', () => {
        call('unlink').catch(() => {}).finally(() => {
          S.convs.clear(); S.threads.clear(); store.convs = []; store.contacts = null; S.contacts = null; save();
          S.st = { state: 'unlinked', linked: false }; S.pair = { phase: 'idle' }; S.stack = [{ name: 'connect' }]; mount();
        });
      });
    },
    // connect
    phoneSetup() {
      closeSheet();
      S.pair = { phase: 'phone' };
      if (top().name !== 'connect') S.stack.push({ name: 'connect' });
      mount();
      callJSON('phoneStatus').then((r) => { S.phone = r; paintConnect(); }).catch(() => {});
    },
    phoneBack() {
      S.pair = { phase: 'idle' };
      if (S.st.linked && S.stack.length > 1) goBack(); else paintConnect();
    },
    grantListener() { call('grantListener').catch((e) => toast(errMsg(e))); },
    grantPerms() { call('grantPerms').catch((e) => toast(errMsg(e))); },
    appInfo() { call('appInfo').catch((e) => toast(errMsg(e))); },
    usePhone() {
      if (!(S.phone && S.phone.listener)) { toast('Turn on notification access first'); return; }
      call('usePhone').then((r) => {
        S.pair = { phase: 'idle' };
        S.convs.clear(); S.threads.clear(); S.loaded = false;
        S.st = Object.assign(JSON.parse(r), { linked: true });
        lastState = S.st.state;
        S.stack = [{ name: 'home' }];
        mount();
        loadConvs();
        toast('Orbit is running on this phone');
        buzz('heavy');
      }).catch((e) => toast(errMsg(e)));
    },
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
      try { cookies = parseCookies($('cookies').value); } catch (e) { toast('Couldn\'t read those cookies'); return; }
      S.pair = { phase: 'waiting' }; paintConnect();
      call('linkCookies', { cookies: JSON.stringify(cookies) }).catch((e) => { S.pair = { phase: 'failed', reason: 'start', error: errMsg(e) }; paintConnect(); });
    }
  };
  // Settings switches for the Android side.
  ['notify', 'notifReply', 'hideText', 'hideGoogle', 'keepAlive'].forEach((k) => {
    A['p-' + k] = () => {
      const now = k === 'hideText' || k === 'hideGoogle' ? !S.prefs[k] : S.prefs[k] === false;
      S.prefs[k] = now;
      buzz('tick');
      renderSheet();
      call('setPref', { key: k, value: now }).then(() => { if (k === 'keepAlive' && now && S.prefs.batteryFree === false) call('askBattery'); }).catch((e) => toast(errMsg(e)));
    };
  });
  document.addEventListener('click', (e) => {
    if (Date.now() - swallowAt < 350) { e.preventDefault(); e.stopPropagation(); return; }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    if (el.classList.contains('viewer') && e.target.closest('button')) return;
    e.preventDefault();
    const fn = A[el.dataset.act];
    if (fn) fn(el.dataset, el);
  }, true);
  document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target && e.target.id === 'fq') { e.preventDefault(); A.findGo(); } });
  let resizeT = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeT);
    resizeT = setTimeout(() => {
      geo = wheelGeo(window.innerWidth, window.innerHeight, store.side);
      if (top().name === 'home') { paintPattern(); paintHome(); }
      else if (top().name === 'thread') scrollBottom();
    }, 80);
  });
  // Keep times, "typing…" and the month fresh.
  setInterval(() => { if (top().name === 'home' && !pt) paintHome(); if (!S.sheet) applyTheme(); }, 30000);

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
