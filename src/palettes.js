// Colors and seasonal patterns, copied from the Ticker launcher's Orbit style (src/core.js there),
// so Orbit Messages looks the same as the launcher every month.
(function () {
  'use strict';
  const THEMES = [
    {"key": "Jan", "month": "January", "name": "Frost", "bg": "#0B1118", "disc": "#141920", "ring": "#282E34", "dash": "#373C42", "chip": "#181E25", "chipb": "#30353B", "dock": "#20252C", "muted": "#8B98B0", "soft": "#B0BCD1", "acc": "#7CC4FF", "acctext": "#8CCBFF", "on": "#04121F", "glow": "rgba(124,196,255,.14)", "motif": "snow", "mcol": "#A9D8FF", "motif2": "snow", "mcol2": "#5E8DB8"},
    {"key": "Feb", "month": "February", "name": "Valentine", "bg": "#140B10", "disc": "#1C1418", "ring": "#30282D", "dash": "#3E373B", "chip": "#21181D", "chipb": "#373034", "dock": "#282024", "muted": "#9A8DA2", "soft": "#BDB2C5", "acc": "#FF5C8A", "acctext": "#FF7098", "on": "#22030D", "glow": "rgba(255,92,138,.14)", "motif": "heart", "mcol": "#FF8FB0", "motif2": "heart", "mcol2": "#9E3557"},
    {"key": "Mar", "month": "March", "name": "Clover", "bg": "#09130E", "disc": "#121B16", "ring": "#272F2B", "dash": "#353D39", "chip": "#17201B", "chipb": "#2E3632", "dock": "#1E2722", "muted": "#849BA1", "soft": "#AABEC5", "acc": "#3DDC84", "acctext": "#54E093", "on": "#03180B", "glow": "rgba(61,220,132,.14)", "motif": "clover", "mcol": "#6FE3A1", "motif2": "clover", "mcol2": "#2A8F58"},
    {"key": "Apr", "month": "April", "name": "Showers", "bg": "#0D0F18", "disc": "#151720", "ring": "#2A2C34", "dash": "#393A42", "chip": "#1A1C25", "chipb": "#31333B", "dock": "#22232C", "muted": "#9193B0", "soft": "#B4B7D1", "acc": "#A795FF", "acctext": "#B2A2FF", "on": "#120B2E", "glow": "rgba(167,149,255,.14)", "motif": "drop", "mcol": "#B8AAFF", "motif2": "drop", "mcol2": "#5A6FD8"},
    {"key": "May", "month": "May", "name": "Blossom", "bg": "#140E10", "disc": "#1C1618", "ring": "#302B2D", "dash": "#3E393B", "chip": "#211B1D", "chipb": "#373234", "dock": "#282224", "muted": "#9A94A0", "soft": "#BDB8C4", "acc": "#FF9E7D", "acctext": "#FFAA8D", "on": "#2A0C04", "glow": "rgba(255,158,125,.14)", "motif": "flower", "mcol": "#FFB49A", "motif2": "flower", "mcol2": "#E46FA0"},
    {"key": "Jun", "month": "June", "name": "Sunshine", "bg": "#12100A", "disc": "#1A1813", "ring": "#2E2D27", "dash": "#3D3B36", "chip": "#1F1D17", "chipb": "#36342F", "dock": "#26241F", "muted": "#9A9A9A", "soft": "#BDBDBE", "acc": "#FFD23F", "acctext": "#FFD756", "on": "#221A00", "glow": "rgba(255,210,63,.14)", "motif": "sun", "mcol": "#FFE07A", "motif2": "sun", "mcol2": "#C99A1A"},
    {"key": "Jul", "month": "July", "name": "Fireworks", "bg": "#0A0D18", "disc": "#131520", "ring": "#272A34", "dash": "#363942", "chip": "#171A25", "chipb": "#2F313B", "dock": "#1F222C", "muted": "#9A8B9E", "soft": "#BDB0C1", "acc": "#FF4D5E", "acctext": "#FF6271", "on": "#22030A", "glow": "rgba(255,77,94,.14)", "motif": "star", "mcol": "#FF7A86", "motif2": "star", "mcol2": "#5D8DFF"},
    {"key": "Aug", "month": "August", "name": "Lake", "bg": "#08131A", "disc": "#111B22", "ring": "#262F35", "dash": "#343D43", "chip": "#162027", "chipb": "#2D363C", "dock": "#1D272D", "muted": "#829AAA", "soft": "#A8BDCB", "acc": "#2ED3C6", "acctext": "#47D8CD", "on": "#021B19", "glow": "rgba(46,211,198,.14)", "motif": "wave", "mcol": "#62E3D8", "motif2": "wave", "mcol2": "#2B8FB0"},
    {"key": "Sep", "month": "September", "name": "Harvest", "bg": "#13100A", "disc": "#1B1813", "ring": "#2F2D27", "dash": "#3D3B36", "chip": "#201D17", "chipb": "#36342F", "dock": "#27241F", "muted": "#99969A", "soft": "#BCBABE", "acc": "#F2B33D", "acctext": "#F4BC54", "on": "#221500", "glow": "rgba(242,179,61,.14)", "motif": "leaf", "mcol": "#F5C566", "motif2": "leaf", "mcol2": "#A8742A"},
    {"key": "Oct", "month": "October", "name": "Pumpkin", "bg": "#100B14", "disc": "#18141C", "ring": "#2D2830", "dash": "#3B373E", "chip": "#1D1821", "chipb": "#343037", "dock": "#242028", "muted": "#9A8F97", "soft": "#BDB4BA", "acc": "#FF7A1A", "acctext": "#FF8A35", "on": "#1A0E05", "glow": "rgba(255,122,26,.14)", "motif": "moon", "mcol": "#FFA14D", "motif2": "star", "mcol2": "#9B6BFF"},
    {"key": "Nov", "month": "November", "name": "Ember", "bg": "#140D0A", "disc": "#1C1513", "ring": "#302A27", "dash": "#3E3936", "chip": "#211A17", "chipb": "#37312F", "dock": "#28221F", "muted": "#978E99", "soft": "#BAB3BD", "acc": "#E0683A", "acctext": "#E47A52", "on": "#200904", "glow": "rgba(224,104,58,.14)", "motif": "maple", "mcol": "#E98A5F", "motif2": "maple", "mcol2": "#A1452A"},
    {"key": "Dec", "month": "December", "name": "Evergreen", "bg": "#08140F", "disc": "#111C17", "ring": "#26302C", "dash": "#343E3A", "chip": "#16211C", "chipb": "#2D3733", "dock": "#1D2823", "muted": "#998D9E", "soft": "#BDB1C1", "acc": "#FF5A5F", "acctext": "#FF6E72", "on": "#24050A", "glow": "rgba(255,90,95,.14)", "motif": "ornament", "mcol": "#FF7A7E", "motif2": "star", "mcol2": "#F5C451"}
  ];
  const MOTIFS = {"snow": "<path d=\"M12 2v20 M3.3 7l17.4 10 M3.3 17l17.4-10 M9 3.5l3 2.5 3-2.5 M9 20.5l3-2.5 3 2.5 M3 10.5l3.5 1.5-1 3.5 M21 13.5l-3.5-1.5 1-3.5 M3 13.5l3.5-1.5-1-3.5 M21 10.5l-3.5 1.5 1 3.5\" fill=\"none\" stroke=\"{c}\" stroke-width=\"1.4\" stroke-linecap=\"round\"></path>", "heart": "<path d=\"M12 21s-7.5-4.6-9.6-9.3A5.4 5.4 0 0 1 12 6.3a5.4 5.4 0 0 1 9.6 5.4C19.5 16.4 12 21 12 21z\" fill=\"{c}\"></path>", "clover": "<circle cx=\"12\" cy=\"7.2\" r=\"4.2\" fill=\"{c}\"></circle><circle cx=\"7.4\" cy=\"13.4\" r=\"4.2\" fill=\"{c}\"></circle><circle cx=\"16.6\" cy=\"13.4\" r=\"4.2\" fill=\"{c}\"></circle><path d=\"M12 13q1 5 4 9\" fill=\"none\" stroke=\"{c}\" stroke-width=\"1.6\" stroke-linecap=\"round\"></path>", "drop": "<path d=\"M12 2.5c3.8 5.2 6.5 8.6 6.5 11.8a6.5 6.5 0 0 1-13 0c0-3.2 2.7-6.6 6.5-11.8z\" fill=\"{c}\"></path>", "flower": "<circle cx=\"12\" cy=\"6.5\" r=\"3.6\" fill=\"{c}\"></circle><circle cx=\"17.2\" cy=\"10.3\" r=\"3.6\" fill=\"{c}\"></circle><circle cx=\"15.2\" cy=\"16.5\" r=\"3.6\" fill=\"{c}\"></circle><circle cx=\"8.8\" cy=\"16.5\" r=\"3.6\" fill=\"{c}\"></circle><circle cx=\"6.8\" cy=\"10.3\" r=\"3.6\" fill=\"{c}\"></circle><circle cx=\"12\" cy=\"12\" r=\"2.6\" fill=\"#00000055\"></circle>", "sun": "<circle cx=\"12\" cy=\"12\" r=\"4.6\" fill=\"{c}\"></circle><path d=\"M12 1.5v3 M12 19.5v3 M1.5 12h3 M19.5 12h3 M4.6 4.6l2.1 2.1 M17.3 17.3l2.1 2.1 M4.6 19.4l2.1-2.1 M17.3 6.7l2.1-2.1\" fill=\"none\" stroke=\"{c}\" stroke-width=\"1.8\" stroke-linecap=\"round\"></path>", "star": "<path d=\"M12 2.5l2.8 6 6.5.7-4.9 4.4 1.4 6.4L12 16.8 6.2 20l1.4-6.4-4.9-4.4 6.5-.7z\" fill=\"{c}\"></path>", "wave": "<path d=\"M1 9c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 5-2.5 7.5 0 M1 15.5c2.5-2.5 5-2.5 7.5 0s5 2.5 7.5 0 5-2.5 7.5 0\" fill=\"none\" stroke=\"{c}\" stroke-width=\"1.8\" stroke-linecap=\"round\"></path>", "leaf": "<path d=\"M4.5 19.5C4.5 10 10.5 3.5 20.5 3.5c0 10-6.5 16-16 16z\" fill=\"{c}\"></path><path d=\"M4.5 19.5L14 10\" fill=\"none\" stroke=\"#00000066\" stroke-width=\"1.3\" stroke-linecap=\"round\"></path>", "moon": "<path d=\"M15.5 3a9 9 0 1 0 6 15.4A7.3 7.3 0 0 1 15.5 3z\" fill=\"{c}\"></path>", "maple": "<path d=\"M12 2l2 4.5 3-1.5-.5 4 4.5-.5-2.5 3.5 3 2-4.5 1 .5 3.5-4-2.2V22h-1.5v-5.7l-4 2.2.5-3.5-4.5-1 3-2-2.5-3.5 4.5.5-.5-4 3 1.5z\" fill=\"{c}\"></path>", "ornament": "<circle cx=\"12\" cy=\"14\" r=\"7\" fill=\"{c}\"></circle><path d=\"M10 6.5h4v2h-4z\" fill=\"{c}\"></path><path d=\"M12 3v3.5\" fill=\"none\" stroke=\"{c}\" stroke-width=\"1.4\"></path>"};
  // Faint pattern spots near the top: x as a share of the width, y in px, size, rotation, opacity, which motif.
  const SPOTS = [[0.73, 236, 30, -12, 0.30, 0], [0.88, 284, 18, 18, 0.24, 1], [0.77, 352, 40, 8, 0.20, 0], [0.91, 410, 22, -20, 0.26, 1], [0.64, 404, 16, 28, 0.22, 1], [0.52, 446, 20, -6, 0.18, 0], [0.89, 150, 16, 10, 0.22, 1], [0.69, 300, 12, 0, 0.24, 1], [0.31, 420, 14, 20, 0.16, 1], [0.10, 440, 18, -14, 0.14, 0]];
  function mixHex(a, b, t) {
    const p = (c) => [1, 3, 5].map((i) => parseInt(String(c).slice(i, i + 2), 16) || 0);
    const x = p(a);
    const y = p(b);
    return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('').toUpperCase();
  }
  function rgba(c, alpha) {
    const v = [1, 3, 5].map((i) => parseInt(String(c).slice(i, i + 2), 16) || 0);
    return 'rgba(' + v.join(',') + ',' + alpha + ')';
  }
  // Which month's colors to show: this month, or the one that was kept.
  function themeFor(theme, date) {
    const t = theme || { auto: true, month: 0 };
    const m = !t.auto && t.month >= 1 && t.month <= 12 ? t.month : (date || new Date()).getMonth() + 1;
    return THEMES[m - 1];
  }
  function pattern(theme, width) {
    return SPOTS.map((sp) => {
      const which = sp[5] === 0 ? [theme.motif, theme.mcol] : [theme.motif2, theme.mcol2];
      return { x: Math.round(sp[0] * width - sp[2] / 2), y: sp[1] - Math.round(sp[2] / 2), size: sp[2], rot: sp[3], op: sp[4],
        inner: (MOTIFS[which[0]] || '').split('{c}').join(which[1]) };
    });
  }
  const P = { THEMES: THEMES, MOTIFS: MOTIFS, mixHex: mixHex, rgba: rgba, themeFor: themeFor, pattern: pattern };
  if (typeof window !== 'undefined') window.PALETTES = P;
  if (typeof module !== 'undefined') module.exports = P;
})();
