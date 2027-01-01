// PARKING AND IMPOUND (30 Dec 2026, « il faut définir exactement les zones payantes et gratuites … abonnement … les seules conditions c'est la route ou un trottoir … un décompte si la voiture est mal garée »)
// One question, one answer: where does this vehicle stand? The impound only takes a vehicle left on a road or on a pavement, after a countdown shown on the screen.
//   prive    home of the player (owned or rented), his plots, his company's yard, a place where the game itself put the vehicle: nothing to pay, never towed
//   payant   centre of each of the five towns, marked in blue: places along the streets and car parks of the courtyards: ticket or monthly pass, a fine without them, never towed
//   barriere car park with a barrier: paid at the entrance (included in the pass)
//   gratuit  every other marked place, courtyard car parks, shops, stations, airports, service areas, leisure, depots, farm
//   route / trottoir  forbidden: countdown, then the impound
//   libre    anywhere else (grass, field, yard of a block): tolerated
export const PKF = { hour: 3, gate: 5, month: 300, fine: 25, tow: 75, grace: 20, delay: 120 }; // $, grace in game minutes, delay in real seconds
export function makeParking(X) {
  const { THREE } = X, abs = Math.abs, hypot = Math.hypot, floor = Math.floor, max = Math.max, min = Math.min;
  const STREET = [], LOTS = [], HL = 3.15, HW = 1.65; // half length and half width of a street place (6.25 x 2.4 m), with the tolerance across
  const n$ = (n) => Math.round(n).toLocaleString('fr-FR'), L = () => X.L;
  // ---- filled while the towns are built (no random draw here)
  const bay = (x, z, ox, cx, cz) => STREET.push({ x, z, ox: !!ox, cx, cz, pay: paidZone(x, z) });
  const lot = (x0, z0, x1, z1, n, o) => LOTS.push({ r: [min(x0, x1), min(z0, z1), max(x0, x1), max(z0, z1)], n, ...o, pay: !!(o && o.court) && paidZone((x0 + x1) / 2, (z0 + z1) / 2) });
  // centre of Maple City: 4 x 4 blocks; centre of the other towns: 2 x 2 blocks
  let ZN = null; const zones = () => { if (ZN) return ZN; const b = X.blockC, C = X.WORLD && X.WORLD.cities, M = [b(5) - 28, b(5) - 28, b(8) + 28, b(8) + 28]; if (!C) return [M]; return (ZN = [M, ...Object.values(C).map((c) => [c[0] - 56, c[1] - 56, c[0] + 56, c[1] + 56])]); };
  const paidZone = (x, z) => zones().some((Z) => x > Z[0] && x < Z[2] && z > Z[1] && z < Z[3]);
  const BLKS = [], block = (cx, cz) => BLKS.push([cx, cz]); // paved blocks, those of the villages included
  const inR = (r, x, z, m = 0) => x > r[0] - m && x < r[2] + m && z > r[1] - m && z < r[3] + m;
  // ---- homes of the player: plots (houses, buildings, shops he owns) and the block of each flat he lives in
  let HOME = null, homeAt = -1;
  function homes() { const t = X.now(); if (HOME && t - homeAt < 2 && t >= homeAt) return HOME; homeAt = t; const H = { plots: [], blocks: [] };
    for (const p of X.landMine()) { const [W, D] = X.PLOT_SZ[p.sz]; H.plots.push({ r: X.landR(p, [-W / 2, -D / 2, W / 2, D / 2]), n: X.landName(p) }); }
    for (const q of L().props || []) { const u = X.doors[q.uid]; if (!u || q.mode === 'invest' || (u.of && u.of.plot)) continue; const g = grid(u.x, u.z); if (g) H.blocks.push({ cx: g.cx, cz: g.cz, n: X.uName(u) }); }
    return (HOME = H); }
  // ---- town grids: blocks of 48 m (pavement 4 m wide all around) and streets of 8 m between them
  function grid(x, z) { const P = X.P; for (const [tx, tz, h, n] of X.grids()) { const lx = x - tx + h, lz = z - tz + h; if (lx < -4 || lz < -4 || lx > 2 * h + 4 || lz > 2 * h + 4) continue;
    const i = floor(lx / P), j = floor(lz / P), mx = lx - i * P, mz = lz - j * P, cx = tx - h + (i + 0.5) * P, cz = tz - h + (j + 0.5) * P; return { cx, cz, street: i < 0 || j < 0 || i >= n || j >= n || mx < 4 || mz < 4 || mx > P - 4 || mz > P - 4, side: max(abs(mx - P / 2), abs(mz - P / 2)) > 20 }; } return null; }
  const R = (k, n, o) => ({ k, n, ...o });
  function where(x, z, car) {
    if (x > 5000) return R('prive', 'Garage privé'); // rooms and underground car parks are built far from the map
    if (car && car.okAt && hypot(x - car.okAt[0], z - car.okAt[1]) < 3) return R('prive', 'Déposé ici, autorisé');
    const H = homes(), G = grid(x, z), mine = G && H.blocks.find((b) => abs(b.cx - G.cx) < 1 && abs(b.cz - G.cz) < 1);
    for (const p of H.plots) if (inR(p.r, x, z, 0.3)) return R('prive', 'Chez toi, ' + p.n);
    for (const b of STREET) { const u = b.ox ? z - b.z : x - b.x, v = b.ox ? x - b.x : z - b.z; if (abs(u) > HL + 0.3 || abs(v) > HW) continue; return mine ? R('prive', 'Place de résident') : b.pay ? R('payant', 'Place de rue, centre-ville') : R('gratuit', 'Place de rue'); }
    for (const q of LOTS) if (inR(q.r, x, z)) return q.gate ? R('barriere', q.n, { gate: q.gate }) : mine && q.court ? R('prive', 'Parking de ta résidence') : q.pay ? R('payant', 'Parking de cour, centre-ville') : R('gratuit', q.n);
    for (const y of X.yards) if (abs(x - y.x) < 20 && abs(z - y.z) < 20) return y.access() && !y.open ? R('prive', y.label) : R('gratuit', y.label);
    const dep = X.YD.at(x, z); if (dep) return R('gratuit', 'Cour du dépôt');
    if (G && G.street) return R('route', 'sur la route'); if (X.onRoadway(x, z)) return R('route', 'sur la route');
    for (const j of X.jobLots) if (abs(x - j.cx) < 20 && abs(z - j.cz) < 20) return R('gratuit', 'Parking de service');
    const s = X.LEI.SITES.find((p) => abs(x - p.x) < p.w / 2 && abs(z - p.z) < p.d / 2); if (s) return R('gratuit', 'Parking public');
    if (G) return G.side ? R('trottoir', 'sur un trottoir') : R('libre', 'hors de la rue');
    const W = X.WORLD, F = W.farm && W.farm.rect; for (const A of W.aires || []) if (abs(x - A.x) < 85 && abs(z - A.z) < 85) return R('gratuit', A.n); if (F && inR(F, x, z)) return R('gratuit', 'Valley Farm');
    { const b = BLKS.find((q) => abs(x - q[0]) < 24 && abs(z - q[1]) < 24); if (b) return max(abs(x - b[0]), abs(z - b[1])) > 20 ? R('trottoir', 'sur un trottoir') : R('libre', 'hors de la rue'); }
    if (X.paveAt(x, z)) return R('trottoir', 'sur un trottoir'); return R('libre', 'hors de la rue'); }
  const BAD = { route: 1, trottoir: 1 };
  // ---- what is paid: ticket of the vehicle, monthly pass (all the vehicles, every paid place and every barrier car park)
  const pass = () => { const p = L().pab; return !!(p && p.on); }, left = (car) => X.ticketUntil(car) - X.gameNow();
  function subscribe() { if (pass()) { L().pab.stop = 0; X.toast('Abonnement repris', 'ok', 1600); X.saveGame(true); return true; } if (!X.payBill(PKF.month, 'Stationnement')) { X.banner('Pas assez d’argent pour l’abonnement (' + PKF.month + ' $)', 1800); return false; }
    L().pab = { on: 1, price: PKF.month, since: X.GT.day, due: X.GT.day + X.MONTH }; for (const s of L().parkedCars || []) s.fined = false; X.phoneNotify('🅿️ Parking', 'Abonnement actif : toutes les places payantes et les parkings à barrière, pour tous tes véhicules. Prochain prélèvement jour ' + L().pab.due); X.toast('Abonnement stationnement actif', 'ok', 2000); X.saveGame(true); return true; }
  function cancel() { if (!pass()) return; L().pab.stop = 1; X.phoneNotify('🅿️ Parking', 'Abonnement arrêté : il reste valable jusqu’au jour ' + L().pab.due); X.saveGame(true); }
  function monthly() { const p = L().pab; if (!p || !p.on || X.GT.day < p.due) return; if (p.stop) { p.on = 0; X.phoneNotify('🅿️ Parking', 'Abonnement terminé'); return; } if (X.payBill(PKF.month, 'Stationnement')) { p.due += X.MONTH; X.phoneNotify('🅿️ Parking', 'Abonnement du mois : −' + PKF.month + ' $'); } else { p.on = 0; X.phoneNotify('🅿️ Parking', 'Abonnement impayé : il est arrêté, prends un ticket pour les places payantes'); } }
  function pay(car, h) { if (!car || !X.payMoney(PKF.hour * h)) return false; const k = X.carKey(car), T = L().tickets = L().tickets || {}; T[k] = max(T[k] || 0, X.gameNow()) + h * 60; for (const s of L().parkedCars || []) if (s.car === car) s.fined = false; X.phoneNotify('🅿️ Parking', 'Stationnement payé : ' + h + ' h (' + (car.name || 'véhicule') + ')'); ui(); return true; }
  // ---- state of one parked vehicle, worked out again when it has moved or every 2 s
  function look(car) { const p = car.obj.position, c = car.pk, t = X.now(); if (c && t - c.t < 2 && t >= c.t && abs(c.x - p.x) < 0.3 && abs(c.z - p.z) < 0.3) return c.w; const w = where(p.x, p.z, car); car.pk = { x: p.x, z: p.z, t, w }; return w; }
  const rec = (car) => (L().parkedCars || []).find((s) => s.car === car);
  function state(car) { const w = look(car), s = rec(car); if (BAD[w.k]) return { w, s: 'mal', left: max(0, PKF.delay - (car.badT || 0)) }; if (w.k !== 'payant') return { w, s: 'ok' }; if (pass()) return { w, s: 'ok', abo: 1 }; const l = left(car); if (l > 0) return { w, s: 'ok', ticket: l }; return { w, s: s && s.fined ? 'amende' : 'du', left: s ? max(0, PKF.grace - (X.gameNow() - s.since)) * X.MINUTE : 0 }; }
  const mine = () => X.cars().filter((c) => c.owned && c !== X.player.inCar);
  // ---- the player leaves a vehicle
  function parked(car) { const p = car.obj.position; L().parkedCars = (L().parkedCars || []).filter((s) => s.car !== car); car.pk = null; car.badT = 0; if (car.okAt && hypot(p.x - car.okAt[0], p.z - car.okAt[1]) >= 3) car.okAt = undefined; L().street = null; if (!car.owned) return; const w = look(car);
    if (w.k === 'payant') { const s = { car, x: p.x, z: p.z, since: X.gameNow(), fined: false }; L().parkedCars.push(s); L().street = s; const l = Math.round(left(car)); if (pass() || l > 0) X.toast(pass() ? 'Place payante, comprise dans ton abonnement' : 'Ticket encore valable ' + l + ' min', 'ok', 2200); }
    else if (w.k === 'prive') X.toast(w.n + ' : rien à payer', 'ok', 1700); else if (w.k === 'barriere') X.toast('Parking payé à l’entrée', 'ok', 1700); else if (w.k === 'gratuit') X.toast(w.n + ' : gratuit', 'ok', 1700); tick(0); }
  // ---- every frame: tickets, then the countdown of the vehicles left on a road or a pavement
  function tickets() { const now = X.gameNow(), P = X.player, l = L(); l.parkedCars = (l.parkedCars || []).filter((s) => P.inCar !== s.car && hypot(s.car.obj.position.x - s.x, s.car.obj.position.z - s.z) <= 3); if (l.street && !l.parkedCars.includes(l.street)) l.street = null; if (pass()) return;
    for (const s of l.parkedCars) if (!s.fined && look(s.car).k === 'payant' && now > max(X.ticketUntil(s.car), s.since + PKF.grace)) { s.fined = true; l.fines += PKF.fine; X.phoneNotify('🚓 Police', 'Amende stationnement : ' + PKF.fine + ' $ (' + (s.car.name || 'véhicule') + ', place payante sans ticket)'); X.banner('Amende de stationnement : ' + PKF.fine + ' $', 2200); } }
  let uiT = 0;
  const RINGS = new Set();
  function tick(dt) { const me = X.player.inCar; if (me && me.badT) me.badT = 0; for (const c of [...RINGS]) if (c === me || !X.cars().includes(c)) ring(c, 0); // driven again, sold, given back
    for (const car of X.cars().slice()) { if (!car.owned || X.player.inCar === car || X.helped(car)) { car.badT = 0; ring(car, 0); continue; } /* helped: a breakdown lorry is on its way for it */
      const w = look(car); if (!BAD[w.k]) { car.badT = 0; ring(car, 0); continue; }
      const t0 = car.badT || 0; if (!t0) { car.badT = 0.001; X.phoneNotify('🚓 Police', (car.name || 'Ton véhicule') + ' est mal garé, ' + w.n + '. Déplace-le dans les 2 minutes ou la fourrière l’emmène'); }
      car.badT += dt; ring(car, 1); if (t0 < PKF.delay - 30 && car.badT >= PKF.delay - 30) { X.phoneNotify('🚓 Police', (car.name || 'Ton véhicule') + ' part en fourrière dans 30 secondes'); X.banner('Fourrière dans 30 secondes', 1800); } if (car.badT > PKF.delay) tow(car, w); }
    uiT -= dt; if (uiT <= 0) { uiT = 0.2; ui(); } }
  function tow(car, w) { car.badT = 0; ring(car, 0); X.scene.remove(car.obj); const A = X.cars(), i = A.indexOf(car); if (i >= 0) A.splice(i, 1); const l = L(); (l.impound = l.impound || []).push({ car, fine: PKF.tow }); if (l.street && l.street.car === car) l.street = null; const n = X.cargoN(car);
    if (n) X.phoneNotify('🚓 Fourrière', 'Ton véhicule chargé (' + n + ' unités) est en fourrière : le chargement est conservé, récupère-le en payant l’amende');
    X.phoneNotify('🚨 Fourrière', (car.name || 'Ton véhicule') + ' a été enlevé, il était ' + w.n + '. Amende ' + PKF.tow + ' $, récupère-le au commissariat'); X.banner('Ton véhicule est parti en fourrière (amende ' + PKF.tow + ' $)', 3500); }
  // red ring of the game on the ground, under a vehicle that will be towed
  function ring(car, on) { let m = car.pkRing; if (!on) { if (m) { X.scene.remove(m); car.pkRing = null; RINGS.delete(car); } return; } if (!m) { m = car.pkRing = X.stopRing(0xff3b30); RINGS.add(car); if (!m.parent) X.scene.add(m); } const p = car.obj.position, k = 1.35 + 0.16 * Math.sin(performance.now() / 170); m.position.set(p.x, p.y - 0.24, p.z); m.scale.setScalar(k); }
  // ---- the strip on the screen: the vehicle in danger first, then the one to pay; in the vehicle, what the place is
  let el = null, sig = '', still = 0, act = null;
  const mmss = (s) => { s = Math.ceil(s); return floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function bar() { if (el) return el; el = document.createElement('div'); el.id = 'pkBar'; el.innerHTML = '<i><b>P</b></i><div><strong></strong><span></span></div><em></em><button type="button"></button><u><s></s></u>'; el.querySelector('button').onclick = (e) => { e.stopPropagation(); if (act) act(); }; (document.getElementById('hud') || document.body).append(el); return el; }
  function show(k, t, s, clock, btn, fn, pc) { const e = bar(); act = fn || null; const g = k + '|' + t + '|' + s + '|' + (btn || ''); if (g !== sig) { sig = g; e.className = 'on ' + k + (clock ? ' ck' : ''); e.querySelector('strong').textContent = t; e.querySelector('span').textContent = s; const b = e.querySelector('button'); b.textContent = btn || ''; b.style.display = btn ? '' : 'none'; } const c = e.querySelector('em'); if (c.textContent !== (clock || '')) c.textContent = clock || ''; e.querySelector('s').style.transform = 'scaleX(' + (pc === undefined ? 0 : max(0, min(1, pc))) + ')'; }
  const hide = () => { if (sig) { sig = ''; act = null; bar().className = ''; } };
  const far = (car) => hypot(car.obj.position.x - X.player.pos.x, car.obj.position.z - X.player.pos.z);
  function ui() { if (!X.game.on || document.body.classList.contains('sport')) return hide(); const me = X.player.inCar, V = mine().map((car) => ({ car, st: state(car) })), bad = V.filter((v) => v.st.s === 'mal').sort((a, b) => a.st.left - b.st.left);
    if (bad.length) { const { car, st } = bad[0], more = bad.length > 1 ? ' et ' + (bad.length - 1) + ' autre' + (bad.length > 2 ? 's' : '') : '', d = far(car); return show('mal' + (st.left < 30 ? ' vite' : ''), 'Fourrière dans', (car.name || 'Ton véhicule') + more + ', ' + st.w.n, mmss(st.left), d > 14 || X.inside() ? 'GPS' : '', () => X.gpsSet(car.obj.position.x, car.obj.position.z, car.name || 'Mon véhicule'), st.left / PKF.delay); }
    const due = V.find((v) => v.st.s === 'du'); if (due) { const { car, st } = due, ok = X.BKC.can(PKF.hour); return show('du', 'Place payante, amende dans', (car.name || 'Ton véhicule'), mmss(st.left), ok ? 'Payer 1 h' : 'Voir', () => (ok ? pay(car, 1) : X.openApp()), st.left / (PKF.grace * X.MINUTE)); }
    if (me && me.owned && abs(me.speed) < 0.6 && !X.inside()) { still += 0.2; if (still >= 0.4) { const p = me.obj.position, w = where(p.x, p.z, me), T = { payant: ['pay', 'Place payante', pass() ? 'Comprise dans ton abonnement' : left(me) > 0 ? 'Ticket encore valable ' + Math.round(left(me)) + ' min' : PKF.hour + ' $ par heure'], barriere: ['pay', 'Parking à barrière', pass() ? 'Compris dans ton abonnement' : 'Payé à l’entrée'], gratuit: ['ok', 'Place gratuite', w.n], prive: ['ok', 'Place privée', w.n] }[w.k]; if (T) return show(T[0], T[1], T[2]); } } else still = 0;
    hide(); }
  // ---- maps: paid streets in blue, car parks with a P (blue: barrier, green: free)
  function draw(g, toC, s, u = 1) { g.save(); g.lineWidth = 2 * u; g.setLineDash([7 * u, 5 * u]); for (const Z of zones()) { const [a, b] = toC(Z[0], Z[1]), [c, d] = toC(Z[2], Z[3]); g.fillStyle = 'rgba(33,118,230,.20)'; g.fillRect(a, b, c - a, d - b); g.strokeStyle = '#1e6fe0'; g.strokeRect(a, b, c - a, d - b); } g.setLineDash([]);
    if (s >= 0.3) { const r = min(8, 4.5 + s * 3) * u; g.font = '800 ' + r * 1.45 + 'px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; for (const q of LOTS) { const [x, y] = toC((q.r[0] + q.r[2]) / 2, (q.r[1] + q.r[3]) / 2); if (x < -20 || y < -20 || x > g.canvas.width + 20 || y > g.canvas.height + 20) continue; g.fillStyle = q.gate || q.pay ? '#1e6fe0' : '#2e8b45'; g.beginPath(); g.roundRect ? g.roundRect(x - r, y - r, 2 * r, 2 * r, r * 0.4) : g.rect(x - r, y - r, 2 * r, 2 * r); g.fill(); g.fillStyle = '#fff'; g.fillText('P', x, y + r * 0.08); }
      if (s >= 0.9) for (const q of STREET) { const [x, y] = toC(q.x, q.z), w = (q.ox ? 2.4 : 6) * s * u, h = (q.ox ? 6 : 2.4) * s * u; g.fillStyle = q.pay ? '#1e6fe0' : '#2e8b45'; g.fillRect(x - w / 2, y - h / 2, w, h); } } g.restore(); }
  // ---- parking application of the phone
  const PLACE = { prive: 'Privé', payant: 'Payant', barriere: 'Barrière', gratuit: 'Gratuit', route: 'Interdit', trottoir: 'Interdit', libre: 'Toléré' };
  function app(s) { const q = X.q, V = mine().map((car) => ({ car, st: state(car) })).sort((a, b) => 'mal du amende ok'.indexOf(a.st.s) - 'mal du amende ok'.indexOf(b.st.s) || far(a.car) - far(b.car)), T = V[0], imp = L().impound || [], p = L().pab;
    if (T && T.st.s === 'mal') q.hero(s, { ic: 'warn', k: 'Mal garé, fourrière dans', v: mmss(T.st.left), sub: (T.car.name || 'Ton véhicule') + ', ' + T.st.w.n, tone: 'bad' }); else if (T && T.st.s === 'du') q.hero(s, { ic: 'ticket', k: 'Place payante sans ticket', v: 'Amende dans ' + mmss(T.st.left), sub: (T.car.name || 'Ton véhicule') + ', ' + PKF.hour + ' $ par heure', tone: 'bad' }); else q.hero(s, { ic: 'ticket', k: 'Stationnement', v: V.length ? 'Tout est en règle' : 'Aucun véhicule garé', sub: imp.length ? imp.length + ' en fourrière, à récupérer au commissariat' : pass() ? 'Abonnement actif' : 'La fourrière ne prend que sur la route et les trottoirs' });
    const todo = V.filter((v) => v.st.s !== 'ok' || v.st.ticket), calm = V.filter((v) => !todo.includes(v)); if (todo.length) { const c = q.card(s, 'À surveiller', 'warn'); for (const { car, st } of todo) { q.kv(c, car.name || 'Véhicule', st.s === 'mal' ? 'Fourrière ' + mmss(st.left) : st.s === 'du' ? 'Sans ticket' : st.s === 'amende' ? 'Amende reçue' : 'Ticket ' + Math.round(st.ticket) + ' min', st.s === 'ok' ? 'ok' : 'bad'); q.text(c, st.w.n.charAt(0).toUpperCase() + st.w.n.slice(1) + ', à ' + q.dist(far(car)), 'dim');
        if (st.w.k === 'payant' && !st.abo) { const g = q.grid(c); for (const h of [1, 3, 6]) q.btn(g, h + ' h · ' + PKF.hour * h + ' $', () => pay(car, h), !X.BKC.can(PKF.hour * h), h === 1); }
        q.act(c, { ic: 'pin', t: 'GPS vers ce véhicule', fn: () => X.gpsSet(car.obj.position.x, car.obj.position.z, car.name || 'Mon véhicule') }); } }
    { const c = q.card(s, 'Abonnement', 'card', pass() ? 'actif' : PKF.month + ' $ par mois'); q.text(c, 'Toutes les places payantes et les parkings à barrière, pour tous tes véhicules.'); if (pass()) { q.kv(c, p.stop ? 'Se termine' : 'Prochain prélèvement', 'jour ' + p.due); if (p.stop) q.btn(c, 'Reprendre l’abonnement', subscribe, false, true); else q.btn(c, 'Arrêter l’abonnement', cancel); } else q.btn(c, 'S’abonner, ' + PKF.month + ' $', subscribe, X.M.money + max(0, L().bank) < PKF.month, true); }
    if (calm.length) { const c = q.card(s, 'Bien garés', 'check', 'touche pour le GPS'); for (const { car, st } of calm.slice(0, 14)) q.act(c, { ic: 'pin', t: car.name || 'Véhicule', sub: st.w.n + ', à ' + q.dist(far(car)), meta: st.abo ? 'Abonné' : PLACE[st.w.k], fn: () => X.gpsSet(car.obj.position.x, car.obj.position.z, car.name || 'Mon véhicule') }); }
    { const c = q.card(s, 'Où se garer', 'info'); for (const [k, n, v] of [['pay', 'Places bleues, centre des villes', PKF.hour + ' $ / h'], ['pay', 'Parkings à barrière', PKF.gate + ' $ l’entrée'], ['ok', 'Places blanches et autres parkings', 'gratuit'], ['ok', 'Chez toi, loué ou acheté', 'gratuit'], ['bad', 'Route et trottoir', 'fourrière']]) { const r = q.kv(c, n, v, k === 'pay' ? '' : k); r.classList.add('pkz', k); } }
    const near = (f) => LOTS.filter(f).map((l) => ({ l, x: (l.r[0] + l.r[2]) / 2, z: (l.r[1] + l.r[3]) / 2 })).sort((a, b) => hypot(a.x - X.player.pos.x, a.z - X.player.pos.z) - hypot(b.x - X.player.pos.x, b.z - X.player.pos.z))[0]; const c = q.card(s, 'Trouver une place', 'pin');
    for (const [n, f] of [['Parking gratuit le plus proche', (l) => !l.gate && !l.pay && !l.zone], ['Parking à barrière le plus proche', (l) => l.gate]]) { const k = near(f); if (k) q.act(c, { ic: 'pin', t: n, meta: q.dist(hypot(k.x - X.player.pos.x, k.z - X.player.pos.z)), fn: () => X.gpsSet(k.x, k.z, k.l.n) }); } }
  return { STREET, LOTS, BLKS, bay, lot, block, where, grid, paidZone, zones, state, look, pass, subscribe, cancel, monthly, pay, parked, tickets, tick, ui, draw, app, homes, bad: (car) => !!BAD[look(car).k], gateFree: (l) => pass() && LOTS.some((q) => q.gate === l), mine };
}
