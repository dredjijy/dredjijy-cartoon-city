// ================================================================ people in the shops (26 Dec 2026)
// Customers come in by the door, go round the shelves, look, queue at the counter and leave; the passers-by of the street go from one
// shop to another. People behind a counter, at a desk, or seated are never touched here.
export function makeClients(X) {
  const { THREE } = X, { PI, hypot, atan2, abs, min, max, floor, ceil, round, random } = Math, CELL = 0.25, V = 1.25;
  const rr = (a, b) => a + random() * (b - a), pick = (l) => l[floor(random() * l.length)];
  const PUBLIC = (d) => d && !d.unit && ((d.type === 'lobby' && d.kind === 'appart') || d.type === 'service' || d.type === 'epicerie' || d.type === 'jouets' || (d.plot && d.service === 'cafe')) && !d.pub && !['police', 'hospital', 'usine'].includes(d.service);
  // ---------------- walkable grid of a room, reached from its door
  function nav(R) {
    const nx = ceil(R.w / CELL), nz = ceil(R.d / CELL), ok = new Uint8Array(nx * nz).fill(1), cut = (c, m) => { for (let i = max(0, floor((c[0] - R.ox - m) / CELL)); i <= min(nx - 1, floor((c[2] - R.ox + m) / CELL)); i++) for (let j = max(0, floor((c[1] - R.oz - m) / CELL)); j <= min(nz - 1, floor((c[3] - R.oz + m) / CELL)); j++) ok[j * nx + i] = 0; };
    for (const c of R.cols) if (c) cut(c, 0.24); for (const g of R.gates || []) cut(g, 0.05); // the doorways of the back rooms: staff only
    for (const n of R.npcs) if (!n.cust) { const p = n.o.position; cut([p.x - 0.75, p.z - 0.75, p.x + 0.75, p.z + 0.75], 0); }
    const N = { R, nx, nz, ok, at: (i, j) => [R.ox + (i + 0.5) * CELL, R.oz + (j + 0.5) * CELL], cell: (x, z) => [max(0, min(nx - 1, floor((x - R.ox) / CELL))), max(0, min(nz - 1, floor((z - R.oz) / CELL)))] };
    const [si, sj] = nearCell(N, R.spawn.x, R.spawn.z, 1.6) || [0, 0], D = new Int32Array(nx * nz).fill(-1), q = [sj * nx + si]; D[q[0]] = 0;
    for (let h = 0; h < q.length; h++) { const k = q[h], i = k % nx, j = (k - i) / nx; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const I = i + a, J = j + b, K = J * nx + I; if (I < 0 || J < 0 || I >= nx || J >= nz || D[K] >= 0 || !ok[K]) continue; D[K] = D[k] + 1; q.push(K); } }
    N.D = D; N.size = q.length; return N;
  }
  // nearest free cell of a place (reached from the door once the grid is known)
  const nearCell = (N, x, z, r = 1.2) => { const [ci, cj] = N.cell(x, z), m = ceil(r / CELL); let best = null, bd = 1e9; for (let i = max(0, ci - m); i <= min(N.nx - 1, ci + m); i++) for (let j = max(0, cj - m); j <= min(N.nz - 1, cj + m); j++) { const K = j * N.nx + i; if (!N.ok[K] || (N.D && N.D[K] < 0)) continue; const [px, pz] = N.at(i, j), d = hypot(px - x, pz - z); if (d < bd && d <= r) { bd = d; best = [i, j]; } } return best; };
  const clear = (N, a, b) => { const d = hypot(b[0] - a[0], b[1] - a[1]), n = ceil(d / (CELL * 0.5)); for (let k = 1; k < n; k++) { const [i, j] = N.cell(a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n); if (!N.ok[j * N.nx + i]) return false; } return true; };
  function path(N, x0, z0, x1, z1) {
    const a = nearCell(N, x0, z0, 2.5), b = nearCell(N, x1, z1, 1.2); if (!a || !b) return null; const { nx, nz, ok } = N, s = a[1] * nx + a[0], e = b[1] * nx + b[0], P = new Int32Array(nx * nz).fill(-1), q = [s]; P[s] = s;
    for (let h = 0; h < q.length && P[e] < 0; h++) { const k = q[h], i = k % nx, j = (k - i) / nx; for (const [u, v] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) { const I = i + u, J = j + v, K = J * nx + I; if (I < 0 || J < 0 || I >= nx || J >= nz || P[K] >= 0 || !ok[K] || (u && v && (!ok[j * nx + I] || !ok[J * nx + i]))) continue; P[K] = k; q.push(K); } }
    if (P[e] < 0) return null; const cells = []; for (let k = e; k !== s; k = P[k]) cells.push(N.at(k % nx, (k - k % nx) / nx)); cells.push([x0, z0]); cells.reverse();
    const out = []; let i = 0; while (i < cells.length - 1) { let j = min(cells.length - 1, i + 60); while (j > i + 1 && !clear(N, cells[i], cells[j])) j--; out.push(cells[j]); i = j; } return out;
  }
  // ---------------- what there is to look at: the furniture, shelves and vehicles of the room, or the points given by its plan (R.poi)
  const NOPOI = /^(I_(Bar|Office|PC|Door|Wall|Floor|Catpet|Flower|Pot|Toilet|KitchenChair|Clock|Picture|Lamp)|P_|K_Containers|Bench|Fence)/;
  function pois(N) {
    const R = N.R, out = []; if (R.poi) { for (const p of R.poi) if (nearCell(N, R.ox + p.x, R.oz + p.z, 0.9)) out.push({ x: R.ox + p.x, z: R.oz + p.z, face: p.face }); if (out.length > 2) return out; }
    const list = []; for (const s of R.surf || []) { const n = s.o && s.o.userData.iput && s.o.userData.iput.n; if (!n || NOPOI.test(n) || s.top < 0.45) continue; list.push(s.rect); } for (const s of R.shelves || []) out.push({ x: s.x, z: s.z, face: null });
    for (const r of list) { const cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2; for (const [x, z] of [[cx, r[3] + 0.55], [cx, r[1] - 0.55], [r[0] - 0.55, cz], [r[2] + 0.55, cz]]) if (nearCell(N, x, z, 0.3)) out.push({ x, z, face: atan2(cx - x, cz - z) }); }
    if (out.length < 3) { const h = R.hallBox || [R.w * 0.28, R.w * 0.72, R.d * 0.72, R.d * 0.88]; for (let k = 0; k < 6; k++) { const x = R.ox + rr(h[0], h[1]), z = R.oz + rr(h[2], h[3]); if (nearCell(N, x, z, 0.6)) out.push({ x, z, face: rr(-PI, PI) }); } }
    return out.length > 60 ? out.sort(() => random() - 0.5).slice(0, 60) : out;
  }
  // ---------------- the shop: how many people, where they queue
  const night = () => X.GT.min < 7 * 60 || X.GT.min > 21.5 * 60;
  const places = (S) => { if (S.most != null) return X.MOBILE ? min(S.most, 5) : S.most; const a = S.N.size * CELL * CELL, base = a < 45 ? 2 : a < 120 ? 3 : a < 260 ? 5 : 7, c = X.MOBILE ? min(base, 4) : base; return max(1, round((night() ? 0.4 : 1) * c)); };
  function queueSpots(S) { const R = S.R, c = R.counter; if (!c) return []; let st = null, bd = 3; for (const n of R.npcs) if (!n.cust) { const d = hypot(n.o.position.x - c.x, n.o.position.z - c.z); if (d < bd) { bd = d; st = n.o.position; } } const ux = st ? c.x - st.x : 0, uz = st ? c.z - st.z : 1, l = hypot(ux, uz) || 1, o = []; S.faceQ = atan2(-ux / l, -uz / l);
    for (let k = 0; k < 4; k++) { const x = c.x + ux / l * (k * 0.95 - 0.1), z = c.z + uz / l * (k * 0.95 - 0.1); if (nearCell(S.N, x, z, 0.35)) o.push([x, z]); else break; } return o; }
  function open(R, door) { if (R.shop) return R.shop; if (!R.spawn) return null; const S = R.shop = { R, door, L: [], t: rr(2, 8), pool: [] }; S.N = nav(R); if (S.N.size < 40) { R.shop = { dead: 1 }; return null; } S.P = pois(S.N); S.Q = queueSpots(S); S.q = [];
    for (const ch of R.npcs) if (ch.cust) { const c = { ch, m: ch.name, todo: [] }; S.L.push(c); plan(S, c, 1 + floor(random() * 2)); if (!nearCell(S.N, ch.o.position.x, ch.o.position.z, 0.8)) { const p = pick(S.P); ch.o.position.set(p.x, 0, p.z); } look(c, rr(1, 5)); } return S; }
  const anim = (c, clip) => { if (c.clip === clip) return; c.clip = clip; c.ch.mixer.stopAllAction(); X.play(c.ch, clip); };
  function look(c, t) { c.st = 'look'; c.t = t; anim(c, pick(['LookingAround-loop', 'Idle_A-loop', 'Idle_B-loop'])); }
  function plan(S, c, n) { c.todo = []; const P = S.P.slice(); for (let k = 0; k < n && P.length; k++) { const i = floor(random() * P.length); c.todo.push(P.splice(i, 1)[0]); } c.buy = S.Q.length > 0 && random() < (S.R.lifts ? 0.2 : 0.75); }
  function go(S, c, x, z, st) { const p = path(S.N, c.ch.o.position.x, c.ch.o.position.z, x, z); if (!p) { look(c, 2); return false; } c.path = p; c.st = st; anim(c, 'Walk_A-loop'); c.stuck = 0; return true; }
  function next(S, c) { const p = c.todo.shift(); if (p) { c.face = p.face; if (go(S, c, p.x, p.z, 'walk')) return; }
    if (!p && c.buy) { c.buy = false; if (S.q.length < S.Q.length) { S.q.push(c); const [x, z] = S.Q[S.q.length - 1]; c.qi = S.q.length - 1; if (go(S, c, x, z, 'toq')) return; S.q.splice(S.q.indexOf(c), 1); } }
    if (!p) { c.leaving = 1; const l = S.R.lifts, i = l && (c.lift == null || random() < 0.2) ? floor(random() * l.length) : -1; c.up = i; if (i >= 0) go(S, c, l[i].x, l[i].z - 0.35, 'out'); else go(S, c, S.R.exit.x, S.R.exit.z, 'out'); } }
  function arrive(S) { const names = Object.keys(X.skinned).filter((n) => !/^(PoliceMan|Mayor|Character_Z_)/.test(n)); if (!names.length) return; const w = X.peds.find((p) => p.away && p.shop === (S.door.of || S.door).id && !p.in); let c = S.pool.pop();
    if (!c) { const seen = new Set(S.R.npcs.map((n) => n.name)), fresh = names.filter((n) => !seen.has(n)), m = w && names.includes(w.name) ? w.name : pick(fresh.length ? fresh : names), ch = X.makeChar(m); ch.cust = 1; ch.name = m; c = { ch, m }; S.R.group.add(ch.o); S.R.npcs.push(ch); } c.ch.o.visible = true; c.leaving = 0; c.ped = w && w.name === c.m ? w : null; if (c.ped) { c.ped.in = 1; c.ped.lt = 1e9; }
    S.L.push(c); plan(S, c, S.R.lifts ? floor(random() * 2) : 2 + floor(random() * 3)); c.lift = null; c.up = -1; c.face = null; c.want = null; c.paid = 0; if (X.onArrive) X.onArrive(S, c);
    if (S.R.lifts && random() < 0.5) { c.lift = floor(random() * S.R.lifts.length); const q = S.R.lifts[c.lift]; q.hold = 4; c.ch.o.visible = false; c.ch.o.position.set(q.x, 0, q.z - 0.35); c.st = 'lift'; return; } // hall of a block of flats: somebody comes down
    c.ch.o.position.set(S.R.exit.x, 0, S.R.exit.z); next(S, c); }
  function gone(S, c) { if (X.onGone) X.onGone(S, c); c.ch.o.visible = false; S.L.splice(S.L.indexOf(c), 1); S.pool.push(c); if (c.ped) { c.ped.in = 0; c.ped.lt = rr(0, 2); c.ped = null; } if (S.pool.length > 3) S.pool.unshift(S.pool.pop()); }
  function tick(dt) {
    const I = X.inside; if (!I || !I.room || !PUBLIC(I.door)) { if (tick.S) { for (const c of tick.S.L) if (c.ped) { c.ped.in = 0; c.ped.lt = rr(2, 20); c.ped = null; } tick.S = null; } return; }
    const S = open(I.room, I.door); if (!S) return; tick.S = S; const me = X.player.pos; if (share(S, dt)) return;
    if ((S.t -= dt) <= 0) { S.t = S.every ? S.every * rr(0.7, 1.3) : rr(5, 13); if (S.L.length < places(S)) arrive(S); }
    for (const c of S.L.slice()) { const o = c.ch.o, p = o.position;
      if (c.st === 'lift') { const q = S.R.lifts[c.leaving ? c.up : c.lift]; q.hold = max(q.hold, 1.2); if (q.k > 0.9) { if (c.leaving) { gone(S, c); q.hold = 0.8; } else { o.visible = true; next(S, c); } } continue; }
      if (c.st === 'look' || c.st === 'pay') { c.t -= dt; if (c.face != null) turn(o, c.face, dt); if (c.t <= 0) { if (c.st === 'pay') { S.q.splice(S.q.indexOf(c), 1); S.q.forEach((q, i) => { if (q.st === 'wait' && q.qi !== i) { q.qi = i; go(S, q, ...S.Q[i], 'toq'); } }); if (X.onPay) X.onPay(S, c); c.todo = []; c.buy = false; } next(S, c); } continue; }
      if (c.st === 'wait') { turn(o, S.faceQ, dt); if (S.q.indexOf(c) === 0 && c.qi === 0) { c.st = 'pay'; c.face = S.faceQ; c.t = rr(3, 6); anim(c, 'Idle_A-loop'); } else { const i = S.q.indexOf(c); if (i >= 0 && i !== c.qi) { c.qi = i; go(S, c, ...S.Q[i], 'toq'); } } continue; }
      const q = c.path && c.path[0]; if (!q) { if (c.st === 'out') { if (c.up >= 0) { c.st = 'lift'; anim(c, 'Idle_A-loop'); turn(o, PI, 1); } else gone(S, c); continue; } if (c.st === 'toq') { c.st = 'wait'; anim(c, 'Idle_A-loop'); continue; } look(c, rr(3, 9)); continue; }
      const dx = q[0] - p.x, dz = q[1] - p.z, d = hypot(dx, dz); if (d < 0.06) { c.path.shift(); continue; } const s = min(d, V * dt), nx = p.x + dx / d * s, nz = p.z + dz / d * s;
      // give way: someone (or the player) right in front
      let hold = hypot(me.x - nx, me.z - nz) < 0.55 && hypot(me.x - nx, me.z - nz) < hypot(me.x - p.x, me.z - p.z); if (!hold) for (const e of S.L) if (e !== c && e.ch.o.visible) { const g = e.ch.o.position, a = hypot(g.x - nx, g.z - nz); if (a < 0.5 && a < hypot(g.x - p.x, g.z - p.z) && (e.st !== 'walk' || S.L.indexOf(e) < S.L.indexOf(c))) { hold = true; break; } }
      if (hold && (c.stuck += dt) < 1.6) { turn(o, atan2(dx, dz), dt); continue; } if (!hold) c.stuck = max(0, c.stuck - dt); p.x = nx; p.z = nz; turn(o, atan2(dx, dz), dt * 1.6); }
  }
  // ---------------- several friends in the same shop: the customers of one of them (the owner, otherwise the first arrived) are the ones they all see. Sent twice a second at most, and only what changes
  const SH = { t: 0, sig: '', sent: new Map(), n: 0, P: new Map(), from: 0, heard: 0, k: 0 }, CL = ['Walk_A-loop', 'LookingAround-loop', 'Idle_A-loop', 'Idle_B-loop'], r2 = (v) => round(v * 100) / 100, cnow = () => performance.now() / 1000;
  const aim = (c) => { const p = c.ch.o.position, q = c.path && c.path[0]; return { x: p.x, z: p.z, tx: q ? q[0] : p.x, tz: q ? q[1] : p.z, c: max(0, CL.indexOf(c.clip)), h: c.st === 'wait' || c.st === 'pay' ? (tick.S.faceQ || 0) : c.face != null ? c.face : c.ch.o.rotation.y }; };
  function share(S, dt) { const C = X.COOP; if (!C || !C.on()) { if (SH.P.size) release(S); return false; } const g = C.together(); if (!g.n) { if (SH.P.size) release(S); SH.sig = ''; return false; } if (g.lead !== C.S.id) { if (SH.from === g.lead && SH.S === S) { follow(S, dt); return true; } return false; /* his first message has not come yet */ }
    if (SH.P.size) release(S); const now = cnow(); if (now < SH.t) return false; SH.t = now + 0.5; const R = S.R, rs = SH.sig !== g.sig ? 1 : 0; if (rs) { SH.sig = g.sig; SH.sent.clear(); } const l = [], go2 = [], k = ++SH.k;
    for (const c of S.L) { if (!c.ch.o.visible) continue; const id = c.sid || (c.sid = ++SH.n), a = aim(c), e = SH.sent.get(id); if (e) { e.k = k; const d = hypot(e.tx - e.x, e.tz - e.z) || 1, q = min(d, V * (now - e.t)), px = e.x + (e.tx - e.x) / d * q, pz = e.z + (e.tz - e.z) / d * q; if (e.c === a.c && hypot(e.tx - a.tx, e.tz - a.tz) < 0.05 && hypot(px - a.x, pz - a.z) < 0.4) continue; } SH.sent.set(id, { ...a, t: now, k }); l.push([id, e ? 0 : c.ch.name || c.m, r2(a.x - R.ox), r2(a.z - R.oz), r2(a.tx - R.ox), r2(a.tz - R.oz), a.c, r2(a.h)]); }
    for (const [id, e] of SH.sent) if (e.k !== k) { go2.push(id); SH.sent.delete(id); } if (rs || l.length || go2.length) C.send(['i', C.here(), round(performance.now()), rs, l, go2]); return false; }
  function heard(p, m) { const C = X.COOP, S = tick.S; if (!S || !X.inside || m[2] !== C.here()) return; const g = C.together(); if (g.lead !== p.id) return; const R = S.R; if (SH.S !== S || SH.from !== p.id || m[4]) { if (SH.S && SH.S !== S) SH.P.clear(); for (const q of SH.P.values()) put(S, q); SH.P.clear(); for (const c of S.L) { c.ch.o.visible = false; if (X.onGone) X.onGone(S, c); if (c.ped) { c.ped.in = 0; c.ped.lt = rr(2, 20); c.ped = null; } S.pool.push(c); } S.L.length = 0; S.q.length = 0; SH.S = S; SH.from = p.id; } const t = cnow() - C.late(p, m[3]);
    for (const [id, n, x, z, tx, tz, c, h] of m[5]) { let q = SH.P.get(id); if (!q) { if (!n) continue; const name = X.skinned[n] ? n : Object.keys(X.skinned)[0], i = S.pool.findIndex((w) => (w.ch.name || w.m) === name); let w; if (i >= 0) w = S.pool.splice(i, 1)[0]; else { const ch = X.makeChar(name); ch.cust = 1; ch.name = name; w = { ch, m: name, todo: [] }; R.group.add(ch.o); R.npcs.push(ch); } w.clip = null; q = { w, ex: 0, ez: 0 }; w.ch.o.visible = true; w.ch.o.position.set(R.ox + x, 0, R.oz + z); SH.P.set(id, q); } const o = q.w.ch.o.position; Object.assign(q, { x: R.ox + x, z: R.oz + z, tx: R.ox + tx, tz: R.oz + tz, h, t }); const d = hypot(q.tx - q.x, q.tz - q.z) || 1, s = min(d, V * max(0, cnow() - t)); q.ex = o.x - (q.x + (q.tx - q.x) / d * s); q.ez = o.z - (q.z + (q.tz - q.z) / d * s); if (hypot(q.ex, q.ez) > 4) q.ex = q.ez = 0; anim(q.w, CL[c]); }
    for (const id of m[6]) { const q = SH.P.get(id); if (q) { SH.P.delete(id); put(S, q); } } }
  const put = (S, q) => { q.w.ch.o.visible = false; S.pool.push(q.w); };
  function follow(S, dt) { const k = Math.exp(-dt * 3.5), t = cnow(); for (const q of SH.P.values()) { const d = hypot(q.tx - q.x, q.tz - q.z), s = min(d, V * max(0, t - q.t)), o = q.w.ch.o; q.ex *= k; q.ez *= k; o.position.set(q.x + (d ? (q.tx - q.x) / d * s : 0) + q.ex, 0, q.z + (d ? (q.tz - q.z) / d * s : 0) + q.ez); turn(o, d > 0.05 && s < d ? atan2(q.tx - q.x, q.tz - q.z) : q.h, dt); } }
  function release(S) { for (const q of SH.P.values()) { if (SH.S !== S) continue; const c = q.w; c.todo = []; c.leaving = 0; c.ped = null; c.up = -1; c.lift = null; S.L.push(c); plan(S, c, 1); look(c, rr(1, 4)); } SH.P.clear(); SH.from = 0; SH.S = null; } // the guide has left the shop: his customers carry on by themselves
  const turn = (o, a, dt) => { const d = atan2(Math.sin(a - o.rotation.y), Math.cos(a - o.rotation.y)); o.rotation.y += d * min(1, dt * 7); };
  // ---------------- the street: every passer-by has a next shop on his block, walks to its door, goes in, comes out later and goes on to another one
  const RING = new Map(); function shopsOf(p) { const k = p.cx + ',' + p.cz; let l = RING.get(k); if (!l) { l = []; for (const d of X.doors) { if (d.unit || d.house || !(d.service || d.type === 'resto' || d.type === 'epicerie' || d.type === 'jouets' || d.type === 'appart')) continue; /* shops, offices and blocks of flats */ if (abs(d.x - p.cx) > 24 || abs(d.z - p.cz) > 24) continue; let bs = 0, bd = 1e9; for (let s = 0; s < 4; s += 0.04) { const q = X.perimPos(22, s), e = hypot(p.cx + q[0] - d.x, p.cz + q[1] - d.z); if (e < bd) { bd = e; bs = s; } } if (bd < 9) l.push({ d, s: bs }); } RING.set(k, l); } return l; }
  function goal(p) { const l = shopsOf(p); if (!l.length) return; const g = l.length > 1 ? pick(l.filter((q) => q.d.id !== p.shop0)) : l[0]; if (!g) return; const a = ((g.s - p.s) % 4 + 4) % 4; p.goal = g; p.dir = a <= 2 ? 1 : -1; }
  function ped(p, dt) { // true: this passer-by is on his way to or from a door
    if (!p.err) { if (!p.goal || !p.walking) return false; const a = ((p.goal.s - p.s) % 4 + 4) % 4, d = min(a, 4 - a) * p.off * 2; if (d > 1.2) return false; p.err = { d: p.goal.d, in: 1 }; p.goal = null; }
    const e = p.err, o = p.o.position, b = e.in ? [e.d.x, e.d.z] : (() => { const q = X.perimPos(p.off, p.s); return [p.cx + q[0], p.cz + q[1]]; })(), dx = b[0] - o.x, dz = b[1] - o.z, d = hypot(dx, dz), s = min(d, p.speed * dt);
    if (d < 0.15 || d > 14) { if (e.in && d <= 14) { p.away = true; p.o.visible = false; X.pedAttach(p); p.shop = p.shop0 = e.d.id; p.lt = e.d.type === 'appart' ? rr(8, 22) : rr(12, 35); e.in = 0; } else p.err = null; return true; }
    o.x += dx / d * s; o.z += dz / d * s; p.o.rotation.y = atan2(dx, dz); return true; }
  function back(p) { p.shop = null; p.o.position.set(p.err ? p.err.d.x : p.o.position.x, p.o.position.y, p.err ? p.err.d.z : p.o.position.z); }
  return { SH, heard, tick, open, ped, goal, back, PUBLIC, nav, path, pois, shopsOf };
}
