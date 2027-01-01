// WHAT TAKES ROOM ON THE SCREEN IS PUT AWAY (1 Jan 2027): the missions, the trade and the production are kept in one small round « M! », with the number of things in progress in red ;
// on a phone, the + and − of the zoom are kept under the camera. Both open with a touch, and a new mission shows itself for a few seconds.
export function makeRound(X) {
  const B = document.body, $ = (id) => document.getElementById(id), T = () => performance.now() / 1000, S = { open: 0, till: 0, t: 0, seen: null, cam: 0, camT: 0 }, SHOW = 6;
  let b = null, num = null, line = null;
  function build() { const H = $('hudBtns'); if (!H) return false; b = document.createElement('button'); b.id = 'hbMis'; b.type = 'button'; b.innerHTML = '<b>M!</b><i></i>'; b.setAttribute('aria-expanded', 'false'); b.onclick = () => { b.blur(); set(!S.open); }; num = b.lastChild; line = document.createElement('button'); line.id = 'mLine'; line.type = 'button'; line.onclick = () => { line.blur(); set(1); }; H.append(b, line); return true; }
  function set(o, till = 0) { S.open = o ? 1 : 0; S.till = till; B.classList.toggle('mopen', !!o); if (b) b.setAttribute('aria-expanded', o ? 'true' : 'false'); }
  const put = (e, v) => { if (e.textContent !== v) e.textContent = v; };
  function tick(dt) { S.t -= dt; if (S.t > 0) return; S.t = 0.25; if (!b && !build()) return; const q = X.hudState(), L = [q.a, q.j].filter(Boolean), n = L.length + (q.p ? 1 : 0) + q.o, key = L.map((e) => e.k).join('|');
    put(num, n ? String(Math.min(99, n)) : ''); b.classList.toggle('has', n > 0); const t = n ? n + (n > 1 ? ' éléments en cours' : ' élément en cours') : 'Aucune mission en cours'; if (b.title !== 'Missions et métier : ' + t) { b.title = 'Missions et métier : ' + t; b.setAttribute('aria-label', b.title); }
    // the time left and the distance stay readable beside the round
    const e = L[0], s = e && !S.open ? [e.s ? e.s + ' s' : '', e.d ? (e.d < 1000 ? e.d + ' m' : (e.d / 1000).toFixed(1).replace('.', ',') + ' km') : ''].filter(Boolean).join(', ') : ''; put(line, s); line.classList.toggle('on', !!s); line.classList.toggle('hot', !!(e && e.s && e.s <= 10));
    if (S.seen !== null && key && key !== S.seen && L.some((x) => !S.seen.split('|').includes(x.k)) && !S.open) set(1, T() + SHOW); S.seen = key; if (S.open && S.till && T() > S.till) set(0);
    if (S.cam && X.game.freeCam) keep(); if (S.cam && T() > S.camT) cam(0); }
  // ---- the camera and its two zoom buttons (phones)
  function cam(o = !S.cam) { const c = $('tCam'); S.cam = o && c ? 1 : 0; B.classList.toggle('camo', !!S.cam); if (c) { c.classList.toggle('on', !!S.cam); c.setAttribute('aria-expanded', S.cam ? 'true' : 'false'); } if (!S.cam) return; keep(); const r = c.getBoundingClientRect(), d = r.left > innerWidth / 2 ? -1 : 1, w = 46, g = 8; ['tZin', 'tZout', 'tFree'].forEach((id, i) => { const e = $(id); if (!e) return; const x = d < 0 ? r.left - (i + 1) * (w + g) : r.right + g + i * (w + g); Object.assign(e.style, { left: Math.max(4, Math.min(innerWidth - w - 4, x)) + 'px', top: Math.max(4, Math.min(innerHeight - w - 4, r.top + r.height / 2 - w / 2)) + 'px', right: 'auto', bottom: 'auto', width: w + 'px', height: w + 'px' }); }); }
  const keep = () => { S.camT = T() + 7; }; addEventListener('resize', () => { if (S.cam) cam(0); });
  return { S, tick, set, cam, keep };
}
