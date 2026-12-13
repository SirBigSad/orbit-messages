// Checks the screens' logic without a browser. Run: node tests/check.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const root = path.join(__dirname, '..');
const ctx = { window: {}, console: console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'src/palettes.js'), 'utf8'), ctx);
vm.runInContext(fs.readFileSync(path.join(root, 'src/app.js'), 'utf8'), ctx);
const C = ctx.window.OrbitCore;
const P = ctx.window.PALETTES;
let n = 0;
function t(name, fn) { fn(); n++; }
// Values from the sandbox are a different realm, so compare plain copies.
const eq = (a, b, msg) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), b, msg);

t('palettes match the launcher', () => {
  assert.strictEqual(P.THEMES.length, 12);
  for (const m of P.THEMES) for (const k of ['bg', 'acc', 'acctext', 'on', 'chip', 'chipb', 'dock', 'disc', 'ring', 'dash']) assert.match(m[k], /^#[0-9A-F]{6}$/i, m.key + ' ' + k);
  for (const m of P.THEMES) assert.ok(P.MOTIFS[m.motif] && P.MOTIFS[m.motif2], m.key + ' motifs');
  eq(P.themeFor({ auto: true }, new Date(2026, 11, 13)).key, 'Dec');
  eq(P.themeFor({ auto: false, month: 4 }, new Date(2026, 11, 13)).key, 'Apr');
  eq(P.pattern(P.THEMES[11], 390).length, 10);
  eq(P.mixHex('#000000', '#FFFFFF', 0.5), '#808080');
});

t('times', () => {
  const now = new Date(2026, 11, 13, 15, 0).getTime();
  assert.strictEqual(C.clock(new Date(2026, 11, 13, 13, 47).getTime()), '1:47 PM');
  assert.strictEqual(C.clock(new Date(2026, 11, 13, 0, 5).getTime()), '12:05 AM');
  assert.strictEqual(C.fmtTime(new Date(2026, 11, 13, 9, 0).getTime(), now), '9:00 AM');
  assert.strictEqual(C.fmtTime(new Date(2026, 11, 12, 9, 0).getTime(), now), 'Yesterday');
  assert.strictEqual(C.fmtTime(new Date(2026, 11, 9, 9, 0).getTime(), now), 'Wed');
  assert.strictEqual(C.fmtTime(new Date(2026, 10, 2, 9, 0).getTime(), now), 'Nov 2');
  assert.strictEqual(C.fmtTime(new Date(2025, 0, 2, 9, 0).getTime(), now), '1/2/25');
  assert.strictEqual(C.dayLabel(new Date(2026, 11, 13, 1, 0).getTime(), now), 'Today');
});

t('names and colors', () => {
  const dm = { id: '1', name: '', people: [{ id: '1', name: 'Me', me: true }, { id: '2', name: 'Dana Lee', first: 'Dana', number: '+1 555-0142', color: '#3E8ED0' }] };
  assert.strictEqual(C.convName(dm), 'Dana');
  assert.strictEqual(C.convColor(dm), '#3E8ED0');
  assert.strictEqual(C.initial('  dana'), 'D');
  assert.strictEqual(C.initial('+1 555'), '1');
  assert.strictEqual(C.initial(''), '#');
  assert.strictEqual(C.textOn('#E0A030'), '#14100A');
  assert.strictEqual(C.textOn('#3E8ED0'), '#FFFFFF');
  assert.strictEqual(C.groupDots({ people: [{ me: true }, { name: 'a', color: '#111111' }] }).length, 4);
});

t('sorting and merging', () => {
  const map = new Map([['a', { id: 'a', ts: 5, preview: 'x' }], ['b', { id: 'b', ts: 9, preview: 'y' }], ['c', { id: 'c', ts: 1, pinned: true, preview: 'z' }],
    ['d', { id: 'd', ts: 20, archived: true, preview: 'q' }], ['e', { id: 'e', ts: 0, preview: '' }]]);
  eq(Array.from(C.visibleConvs(map), (c) => c.id), ['c', 'b', 'a']);
  const list = [{ id: 'm1', ts: 1 }, { id: 'local-T1', local: true, ts: 3, text: 'hi' }];
  C.mergeMsg(list, { id: 'm2', ts: 2 });
  eq(list.map((m) => m.id), ['m1', 'm2', 'local-T1']);
  C.mergeMsg(list, { id: 'real', tmp: 'T1', ts: 4, text: 'hi', status: 'sent' });
  eq(list.map((m) => m.id), ['m1', 'm2', 'real']);
  C.mergeMsg(list, { id: 'm2', ts: 2, status: 'read' });
  assert.strictEqual(list.length, 3);
  assert.strictEqual(list[1].status, 'read');
});

t('contacts and search', () => {
  const people = [{ name: 'Dana Lee', raw: '+15550142', number: '(555) 0142' }, { name: 'Dad', raw: '+15550100' }, { name: 'Brandon', raw: '+15550999' }, { name: 'Dana Lee', raw: '+15550142' }];
  eq(C.matchContacts(people, 'da').map((p) => p.name), ['Dad', 'Dana Lee']);
  eq(C.matchContacts(people, 'lee').map((p) => p.name), ['Dana Lee']);
  eq(C.matchContacts(people, '0999').map((p) => p.name), ['Brandon']);
  assert.ok(C.looksLikeNumber('(555) 123-4567'));
  assert.ok(!C.looksLikeNumber('Dana'));
  assert.strictEqual(C.digits('+1 (555) 123'), '+1555123');
  const convs = [{ id: 'x', name: 'Work crew', group: true, people: [{ name: 'Luis', number: '555 0100' }] }, { id: 'y', name: 'Mom', people: [] }];
  eq(C.matchConvs(convs, 'luis').map((c) => c.id), ['x']);
  eq(C.matchConvs(convs, '0100').map((c) => c.id), ['x']);
});

t('wheel', () => {
  const convs = [{ id: 'a', unread: true }, { id: 'b', group: true }, { id: 'c', pinned: true }, { id: 'd' }, { id: 'e' }, { id: 'f' }];
  eq(C.wheelSet(convs, 'unread', []).map((c) => c.id), ['a']);
  eq(C.wheelSet(convs, 'groups', []).map((c) => c.id), ['b']);
  eq(C.wheelSet(convs, 'recent', []).length, 6);
  eq(C.wheelSet(convs, 'pinned', ['d', 'zz']).map((c) => c.id), ['d', 'c']);
  const L = C.ringLayout(390, 844, 'right');
  eq(L.hub, { x: 330, y: 784 });
  assert.ok(Math.abs(L.people[4].x - 330) < 0.5 && Math.abs(L.people[4].y - 572) < 0.5);
  assert.strictEqual(L.r.disc, 258);
  const R = C.ringLayout(390, 844, 'left');
  assert.ok(Math.abs(R.people[0].x - (390 - L.people[0].x)) < 0.5);
  for (const p of L.chips.concat(L.people)) assert.ok(p.x > 0 && p.x < 390 && p.y > 0 && p.y < 844);
  const small = C.ringLayout(360, 740, 'right');
  for (const p of small.chips) assert.ok(p.x > 20, 'chip fits on a narrow phone');
  // Same spin rules as the launcher: 5 on the arc, fading past the ends.
  assert.strictEqual(C.slotAngle(0, 0), 186);
  assert.strictEqual(C.slotAngle(2, 1), 207);
  assert.strictEqual(C.slotFade(228), 1);
  assert.strictEqual(C.slotFade(176 - 14), 0);
  assert.strictEqual(C.maxOffset(3), 0);
  assert.strictEqual(C.maxOffset(9), 4);
  const g = C.wheelGeo(390, 844, 'right');
  assert.strictEqual(g.s, 1);
  assert.strictEqual(C.wheelGeo(500, 844, 'right').s, 1.1);
  const lit = C.lightVars(g, 330 - 212, 784);
  eq(lit['--lx'], '88%');
});

t('old settings carry over', () => {
  const m = C.migrate({ group: 'Favorites', favs: ['x'], follow: true, icons: 'weird', haptics: 'loud' });
  eq([m.group, m.pins, m.icons, m.haptics, m.side, m.theme.auto, m.theme.pattern], ['pinned', ['x'], 'pro', 'light', 'right', true, true]);
  assert.ok(!('favs' in m) && !('follow' in m));
});

t('text', () => {
  eq(C.parseQuick('On my way\nThanks!, Sounds good\n\n'), ['On my way', 'Thanks!', 'Sounds good']);
  assert.strictEqual(C.esc('<b>"x"&</b>'), '&lt;b&gt;&quot;x&quot;&amp;&lt;/b&gt;');
  const l = C.linkify('see https://example.com/a?b=1. ok <x>');
  assert.ok(l.includes('data-url="https://example.com/a?b=1"') && l.includes('&lt;x&gt;'));
  assert.ok(C.pairReason('no_devices').includes('Device pairing'));
  assert.ok(C.pairReason('other', 'boom').includes('boom'));
});

console.log('All ' + n + ' screen checks passed');
