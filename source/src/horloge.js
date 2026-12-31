// THE SAME CLOCK FOR EVERYBODY (30 Dec 2026, coop): a game day lasts one real hour, so the hour of the town is worked out from the real time. Nothing has to be sent: two players, whatever the device,
// see the same hour, the same weather, the same event and the same match. The day number stays the player's own (his loans, his rents, his company). Tests keep the former clock (X.SHOT).
export function makeClock(X) {
  const DAY = 1440, { floor } = Math; let OFF = 0; try { OFF = +localStorage.getItem('cc_dt') || 0; } catch (e) {}
  const on = () => !X.SHOT || !!window.__UNIV, now = () => on() ? (Date.now() + OFF) / 1000 * DAY / X.DAY_SEC : X.gameNow(), day = () => floor(now() / DAY);
  // the clock of the device can be wrong: the server gives the right time (ms)
  function server(ms) { const o = ms - Date.now(); if (Math.abs(o - OFF) > 1500) { OFF = o; try { localStorage.setItem('cc_dt', String(Math.round(o))); } catch (e) {} } }
  // every frame: the hour of the player follows the clock of the town. After an absence it goes forward (less than a day), never back
  function follow() { const G = X.GT; let d = (now() % DAY - G.min + DAY) % DAY; if (d > DAY - 60) return; if (d > 5) for (const k of Object.keys(X.L.tickets || {})) X.L.tickets[k] += d; /* a parking ticket does not run out while the player is away */ G.min += d; if (G.min >= DAY) { G.min -= DAY; G.day++; } }
  const rng = (s) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  // weather of a day: same lasting times and same chances as before, drawn from the number of the day
  let W = { d: -1, l: [] }; function weather() { const t = now(), d = floor(t / DAY); if (W.d !== d) { const r = rng(d * 7919 + 5), l = []; let s = r() < 0.6 ? 'clair' : 'nuageux', m = 0; while (m < DAY) { const n = 60 * (s === 'pluie' ? 2 + r() * 4 : 3 + r() * 6); l.push([m, s]); m += n; s = { clair: r() < 0.5 ? 'nuageux' : 'clair', nuageux: r() < 0.55 ? 'pluie' : 'clair', pluie: 'nuageux' }[s]; } W = { d, l }; } const m = t - d * DAY; let i = W.l.length - 1; while (i > 0 && W.l[i][0] > m) i--; return { s: W.l[i][1], left: (W.l[i + 1] ? W.l[i + 1][0] : DAY) - m }; }
  // events of the town: one in every cycle of 5 days (2 days long, then at least one quiet day), never the same twice in a row
  const CY = 5 * DAY; function event(kinds) { const t = now(), c = floor(t / CY), pick = (n) => floor(rng(n * 104729 + 11)() * kinds.length); let k = pick(c); if (kinds[k] === kinds[pick(c - 1)]) k = (k + 1) % kinds.length; /* a kind can be there several times: it comes more often */ const r = rng(c * 15485863 + 3), t0 = c * CY + r() * 2 * DAY; return { id: c, k: kinds[k], t0: X.gameNow() + (t0 - t), r, on: t >= t0 && t < t0 + 2 * DAY }; }
  return { on, now, sec: () => (Date.now() + OFF) / 1000, day, server, follow, weather, event, get off() { return OFF; } };
}
