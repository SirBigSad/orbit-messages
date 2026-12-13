// A stand-in for the Android side, so the screens can be tried in a normal browser.
(function () {
  const now = Date.now();
  const min = 60000;
  const me = { id: '1', name: 'Me', me: true };
  const P = (id, name, color, number) => ({ id: id, name: name, first: name.split(' ')[0], color: color, number: number });
  const convs = [
    { id: 'c1', name: 'Dana', rcs: true, unread: true, ts: now - 13 * min, preview: 'Perfect, that\'s the one', people: [me, P('2', 'Dana Lee', '#3E8ED0', '(555) 010-0142')] },
    { id: 'c2', name: 'Mom', rcs: true, unread: true, ts: now - 48 * min, preview: 'Call me when you can', people: [me, P('3', 'Mom', '#E0A030', '(555) 010-0177')] },
    { id: 'c3', name: 'Work crew', group: true, rcs: true, unread: true, ts: now - 90 * min, preview: 'Truck 14 is back on the road', previewName: 'Luis Ortega',
      people: [me, P('4', 'Luis Ortega', '#5B67E0', '555 0100'), P('5', 'Mike', '#D9463E', '555 0101'), P('6', 'Sarah', '#A855F7', '555 0102')] },
    { id: 'c4', name: 'Jake', rcs: true, ts: now - 4 * 60 * min, preview: 'See you Saturday', fromMe: true, lastStatus: 'read', people: [me, P('7', 'Jake', '#7BC043', '(555) 010-0190')] },
    { id: 'c5', name: 'Auto shop', rcs: false, ts: now - 26 * 60 * min, preview: 'Your vehicle is ready for pickup', people: [me, P('8', 'Auto shop', '#6B7280', '55512')] },
    { id: 'c6', name: 'Grandma', rcs: false, ts: now - 3 * 24 * 60 * min, preview: 'Love you!', people: [me, P('9', 'Grandma', '#2BB59A', '(555) 010-0111')] },
    { id: 'c7', name: 'Lake trip', group: true, rcs: true, ts: now - 6 * 24 * 60 * min, preview: 'Who\'s bringing the cooler?', previewName: 'Emma',
      people: [me, P('10', 'Emma', '#E5739B', '1'), P('11', 'Jake', '#7BC043', '2')] },
    { id: 'c8', name: 'Sarah', rcs: true, ts: now - 9 * 24 * 60 * min, preview: 'Thanks again', people: [me, P('12', 'Sarah', '#A855F7', '(555) 010-0155')] }
  ];
  const msgs = {
    c1: [
      { id: 'm1', conv: 'c1', ts: now - 18 * min, from: '2', fromMe: false, sender: 'Dana Lee', status: 'received', text: 'Hey, are the parts in yet?' },
      { id: 'm2', conv: 'c1', ts: now - 17 * min, fromMe: true, status: 'read', text: 'Yep, came in this morning' },
      { id: 'm3', conv: 'c1', ts: now - 16 * min, fromMe: true, status: 'read', media: [{ id: 'img1', key: 'aa', mime: 'image/jpeg', w: 1200, h: 800, thumb: 'th1', thumbKey: 'bb' }] },
      { id: 'm4', conv: 'c1', ts: now - 14 * min, from: '2', fromMe: false, sender: 'Dana Lee', status: 'received', text: 'Perfect, that\'s the one', reply: 'm3', reactions: [{ emoji: '❤️', count: 1, mine: true }] },
      { id: 'm5', conv: 'c1', ts: now - 13 * min, from: '2', fromMe: false, sender: 'Dana Lee', status: 'received', text: 'I\'ll swing by around 3' },
      { id: 'm6', conv: 'c1', ts: now - 12 * min, fromMe: true, status: 'read', text: 'See you at 3' }
    ],
    c3: [
      { id: 'g0', conv: 'c3', ts: now - 2 * 24 * 60 * min, notice: true, text: 'Group created' },
      { id: 'g1', conv: 'c3', ts: now - 100 * min, from: '5', sender: 'Mike', status: 'received', text: 'Anyone know when 14 is done?' },
      { id: 'g2', conv: 'c3', ts: now - 95 * min, fromMe: true, status: 'delivered', text: 'Shop said this afternoon' },
      { id: 'g3', conv: 'c3', ts: now - 90 * min, from: '4', sender: 'Luis Ortega', status: 'received', text: 'Truck 14 is back on the road' }
    ]
  };
  const contacts = {
    top: [{ name: 'Dana Lee', raw: '+15550100142', number: '(555) 010-0142', color: '#3E8ED0' }, { name: 'Mom', raw: '+15550100177', number: '(555) 010-0177', color: '#E0A030' }],
    all: [
      { name: 'Dana Lee', raw: '+15550100142', number: '(555) 010-0142', color: '#3E8ED0' },
      { name: 'Dad', raw: '+15550100100', number: '(555) 010-0100', color: '#22A06B' },
      { name: 'Dan\'s Auto Repair', raw: '+15550100133', number: '(555) 010-0133' },
      { name: 'Daniel Ortiz', raw: '+15550100166', number: '(555) 010-0166', color: '#D9463E' },
      { name: 'Mom', raw: '+15550100177', number: '(555) 010-0177', color: '#E0A030' },
      { name: 'Jake', raw: '+15550100190', number: '(555) 010-0190', color: '#7BC043' },
      { name: 'Sarah', raw: '+15550100155', number: '(555) 010-0155', color: '#A855F7' }
    ]
  };
  const linked = !/unlinked/.test(location.hash);
  const phoneMode = /phone/.test(location.hash);
  let state = { state: linked ? 'connected' : 'unlinked', detail: '', email: phoneMode ? '' : 'you@gmail.com', linked: linked };
  if (phoneMode) state.mode = 'phone';
  const ev = (k, d) => setTimeout(() => window.App && App.event(k, JSON.stringify(d)), 0);
  const done = (id, ok, r) => setTimeout(() => window.App && App.done(id, ok, typeof r === 'string' ? r : JSON.stringify(r)), 60);
  window.__fake = { ev: ev, msgs: msgs, convs: convs };
  window.Native = {
    stateNow: () => JSON.stringify(state),
    prefs: () => JSON.stringify({ keepAlive: true, notify: true, notifReply: true, hideText: false, batteryFree: false, notifAllowed: true }),
    haptic: () => {},
    call(id, method, args) {
      const a = JSON.parse(args || '{}');
      switch (method) {
        case 'state': case 'start': return done(id, true, state);
        case 'convs': return done(id, true, a.folder === 'archive' ? { convs: [] } : { convs: convs, cursor: null });
        case 'msgs': return done(id, true, { msgs: msgs[a.conv] || [], cursor: null, total: (msgs[a.conv] || []).length });
        case 'contacts': return done(id, true, contacts);
        case 'send': {
          const tmp = 'tmp' + Date.now();
          done(id, true, tmp);
          setTimeout(() => ev('msg', { id: 'r' + tmp, tmp: tmp, conv: a.conv, ts: Date.now(), fromMe: true, status: 'sent', text: a.text }), 300);
          setTimeout(() => ev('msg', { id: 'r' + tmp, tmp: tmp, conv: a.conv, ts: Date.now(), fromMe: true, status: 'delivered', text: a.text }), 900);
          return;
        }
        case 'login': setTimeout(() => ev('login_ok', {}), 200); setTimeout(() => ev('pair_emoji', { emoji: '🦊', email: 'you@gmail.com' }), 600); return done(id, true, 'ok');
        case 'startChat': return done(id, true, convs[0]);
        case 'phoneStatus': return done(id, true, { listener: /ready/.test(location.hash), sms: true, send: true, contacts: true, gm: true });
        case 'usePhone': state = { state: 'connected', detail: '', email: '', linked: true, mode: 'phone' }; return done(id, true, state);
        case 'route': return done(id, true, a.conv === 'c1' ? 'gm' : a.conv === 'c5' ? 'sms' : '');
        case 'canRetry': return done(id, true, 'yes');
        case 'retryLink': setTimeout(() => ev('pair_emoji', { emoji: '\uD83E\uDD8A' }), 500); return done(id, true, 'ok');
        default: return done(id, true, 'ok');
      }
    }
  };
})();
