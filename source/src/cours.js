// YARDS OF THE DEPOTS (26 Dec 2026, « refaire le parking des dépôts : route, asphalte, parking, barrière »). The hall never changes; this file makes everything around it:
// asphalt, kerbs, fence, entrance with its barrier, truck bays, car places, the two loading zones, storage of the goods, lamps, and the trucks that come and go.
// Frame of a yard: u to the right of the hall, v in front of it (the hall is the square of ±6.15 m at the origin, its door on the +v side).
export function makeYards(X) {
const { THREE } = X, PI = Math.PI, HALL = 6.15, ZW = 7, ZD = 2.9, LIFT = 0.06;
// ---- the four plans. ways: the road a truck follows from the public road to the zones and back (right-hand traffic, never a reverse); park: where a truck is already parked
function plan(t, m = 1) {
  const P = { t, m, zones: [], bays: [], cars: [], gates: [], pads: [], boxes: [], goods: [], lamps: [], arrows: [], gaps: [] }; // gaps: way on foot through the fence, beside the door, towards the wood or the quarry [axis, fixed coordinate, from, to]
  const zone = (k, u, v) => P.zones.push({ k, u, v, hw: ZW, hd: ZD });
  const store = (cu, gu, rows = [-6, -2.6, 0.8, 4.2]) => { cu.forEach((u, i) => { for (const [j, v] of [-5.9, -0.7].entries()) { P.boxes.push([u, v, 0, i + j]); if ((i + j) % 2 === 0) P.boxes.push([u, v, 1, i + j + 1]); } }); for (const u of gu) for (const v of rows) P.goods.push([u, v]); };
  if (t === 'foret' || t === 'air') { // one loop around an island of drive-through bays; the road arrives in the middle of the front
    const c = t === 'air' ? -1 : 0, v1 = t === 'air' ? 54 : 57, lv = v1 - (t === 'air' ? 7.4 : 10.2), out = t === 'air' ? null : v1 + 64;
    P.box = [c - 24, -10, c + 24, v1]; zone('un', c + 7.6, 12.6); zone('ld', c - 7.6, 12.6);
    for (let k = 0; k < 4; k++) P.bays.push([c - 7, 22 + k * 5, c + 7, 27 + k * 5, 'u']);
    if (t === 'foret') for (const s of [-1, 1]) for (let k = 0; k < 5; k++) P.cars.push([c + s * (9 + k * 2.9), v1 - 5.6, c + s * (11.9 + k * 2.9), v1 - 0.6, 'v']);
    P.gates.push({ u: c, v: v1, ax: 'u', hw: t === 'air' ? 7 : 6 });
    P.way = [...(out ? [[c + 2, out]] : [[-37, 78], [c + 2, 78]]), [c + 2, lv], [c + 16.5, lv], [c + 16.5, 12.6], [c - 16.5, 12.6], [c - 16.5, lv], [c - 2, lv], ...(out ? [[c - 2, out]] : [[c - 2, 74], [-37, 74]])];
    if (t === 'foret') for (const s of [-1, 1]) P.gaps.push(['v', c + s * 24, 7, 10.2]); P.park = [c, 39.5, 1, 0]; P.arrows.push([c + 2, v1 - 3.4, 0, -1], [c - 2, v1 - 4, 0, 1], [c + 16.5, 31, 0, -1], [c - 16.5, 31, 0, 1]);
    P.pads.push([c - 22.6, -9, -8.6, 6.6], [8.6, -9, c + 22.6, 6.6]); store([-10.6, -13.3, -16], [10.6, 14, 17.4]);
    for (const s of [-1, 1]) P.lamps.push([c + s * 23, -9], [c + s * 23, 18], [c + s * 23, v1 - 8], [c + s * 8.2, v1 - 0.9]); P.lamps.push([c, 20.6], [c, 43.4]); }
  else if (t === 'carriere') { // the road arrives on the side (m: -1 from the left, 1 from the right); same loop, turned a quarter
    const M = (u) => m * u, box = (a, b, c, d) => [Math.min(M(a), M(c)), b, Math.max(M(a), M(c)), d];
    P.box = box(-10, -10, 42, 47); const near = m < 0; zone(near ? 'un' : 'ld', M(10.5), 12.6); zone(near ? 'ld' : 'un', M(25.6), 12.6);
    for (let k = 0; k < 5; k++) P.bays.push([...box(k * 5, 19.6, k * 5 + 5, 33.6), 'v']);
    for (let k = 0; k < 5; k++) P.cars.push([...box(27 + k * 2.9, 41.4, 29.9 + k * 2.9, 46.4), 'v']);
    P.gates.push({ u: M(42), v: 26.5, ax: 'v', hw: 6.5 });
    const far = m < 0 ? 104 : 62, W = m < 0 ? [[far, 28.5], [35.4, 28.5], [35.4, 39.6], [-4.6, 39.6], [-4.6, 12.6], [35.4, 12.6], [35.4, 24.5], [far, 24.5]] : [[far, 24.5], [35.4, 24.5], [35.4, 12.6], [-4.6, 12.6], [-4.6, 39.6], [35.4, 39.6], [35.4, 28.5], [far, 28.5]];
    P.way = W.map(([u, v]) => [M(u), v]); P.park = [M(2.5), 26.6, 0, -1]; P.gaps.push(['v', M(-10), 7, 10.2]);
    P.arrows.push([M(38), near ? 28.5 : 24.5, -m, 0], [M(37.4), near ? 24.5 : 28.5, m, 0], [M(12), 39.6, near ? -m : m, 0], [M(-4.6), 26, 0, near ? -1 : 1]);
    P.pads.push(box(8.6, -9, 40.6, 6.6)); store([10.6, 13.3, 16].map(M), [21, 25, 29, 33, 37].map(M));
    P.lamps.push([M(-9), -9], [M(-9), 20], [M(-9), 46], [M(17), 46], [M(41), -9], [M(41), 18.5], [M(41), 34.5]); }
  else { // station: two entrances on the service road, in on the left, out on the right, so that a long truck only has quarter turns to make; bays with their nose to the back fence
    P.box = [-16, -8, 44, 23]; P.ext = 2.2; zone('un', 5.6, 12.5); zone('ld', 21, 12.5);
    for (let k = 0; k < 6; k++) P.bays.push([14 + k * 5, -7.4, 19 + k * 5, 6.6, 'v', 1]);
    P.gates.push({ u: -9, v: 23, ax: 'u', hw: 6.5 }, { u: 36.5, v: 23, ax: 'u', hw: 7 });
    P.way = [[-58, 31], [-9, 31], [-9, 12.5], [36.5, 12.5], [36.5, 27], [-58, 27]]; P.park = [41.5, -0.4, 0, -1];
    P.arrows.push([-9, 19.6, 0, -1], [36.5, 19.4, 0, 1], [13.3, 19, 1, 0]);
    P.pads.push([-15.2, -7.2, -8.6, 6.6], [8.6, -7.2, 13.2, 6.6]); store([-10.4, -13.3], [10.9], [-5.6, -2.2, 1.2, 4.6]);
    P.lamps.push([-15, -7], [4, 22], [23, 22], [43, 9.4]); }
  return P; }
// ---- where the yards are (known before the world is built: the ground, the woods and the resources leave them their place)
const TURN = (o) => [Math.round(Math.cos(o)), Math.round(Math.sin(o))]; let SITE = null;
const frame = (x, z, rot) => { const [c, s] = TURN(rot || 0); return { at: (u, v) => [x + u * c + v * s, z - u * s + v * c], loc: (X0, Z0) => { const dx = X0 - x, dz = Z0 - z; return [dx * c - dz * s, dx * s + dz * c]; } }; };
const rectOf = (S, m = 0) => { const [a, b, c, d] = S.P.box, p = S.at(a - m, b - m), q = S.at(c + m, d + m); return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]; };
const side = (q) => q.road[0][0] < q.depot[0] ? -1 : 1; // from which side the road of a quarry comes
function sites() { if (SITE) return SITE; const W = X.WORLD; SITE = [];
  const add = (key, t, x, z, rot, m) => SITE.push({ key, t, x, z, rot, ...frame(x, z, rot), P: plan(t, m) });
  for (const f of W.forests) add(f.n, 'foret', f.depot[0], f.depot[1], 0); for (const q of W.quarries) add(q.n, 'carriere', q.depot[0], q.depot[1], 0, side(q)); return SITE; }
// the ground of the yards of the woods and quarries is level with the road (boxes: centre, half sizes; the bank starts outside the fence)
const banks = () => sites().map((S) => { const r = rectOf(S, 3); return [(r[0] + r[2]) / 2, (r[1] + r[3]) / 2, (r[2] - r[0]) / 2, (r[3] - r[1]) / 2]; });
// a resource that would stand in a yard goes just outside it, on the side of its quarry (no random draw)
function clearOf(pos, k = 0) { for (const S of sites()) { if (S.t !== 'carriere') continue; const r = rectOf(S, 5); if (pos.x > r[0] && pos.x < r[2] && pos.z > r[1] && pos.z < r[3]) { pos.x = S.P.m < 0 ? r[2] + 1.5 + (k % 3) * 2.5 : r[0] - 1.5 - (k % 3) * 2.5; return true; } } return false; }
// ---- building of a yard
const MAT = {}, mats = () => { if (!MAT.a) { const m = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.92, ...o }); Object.assign(MAT, { a: X.asphalt, c: m(0xb9b6ad), w: X.paint, un: m(0x2f7fc4), ld: m(0xdb8420) }); } return MAT; };
const gy = (x, z) => Math.max(0, X.worldH(x, z), X.meshH(x, z)) + LIFT;
function mesher(S) { const G = {}; // everything lies on the ground: cut in small squares that follow it
  const mk = (k, pts, nu, nv) => { const pos = []; for (const [u, v, lift] of pts) { const [x, z] = S.at(u, v); pos.push(x, gy(x, z) + lift, z); } const idx = [], tri = (a, b, c) => idx.push(a, b, c); for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) { const p = i * (nv + 1) + j; tri(p, p + 1, p + nv + 1); tri(p + 1, p + nv + 2, p + nv + 1); }
    const [a, b, c] = [0, 1, 2].map((q) => new THREE.Vector3().fromArray(pos, idx[q] * 3)); if (b.sub(a).cross(c.sub(a)).y < 0) for (let q = 0; q < idx.length; q += 3) { const w = idx[q + 1]; idx[q + 1] = idx[q + 2]; idx[q + 2] = w; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); (G[k] = G[k] || []).push(g); };
  const quad = (k, a0, b0, a1, b1, lift = 0, sg = 3) => { const nu = Math.max(1, Math.ceil((a1 - a0) / sg)), nv = Math.max(1, Math.ceil((b1 - b0) / sg)), pts = []; for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) pts.push([a0 + (a1 - a0) * i / nu, b0 + (b1 - b0) * j / nv, lift]); mk(k, pts, nu, nv); };
  const line = (a0, b0, a1, b1, w = 0.16) => a0 === a1 ? quad('w', a0 - w / 2, Math.min(b0, b1), a0 + w / 2, Math.max(b0, b1), 0.045) : quad('w', Math.min(a0, a1), b0 - w / 2, Math.max(a0, a1), b0 + w / 2, 0.045);
  const arrow = (u, v, du, dv) => { const p = (a, b) => [u + du * a - dv * b, v + dv * a + du * b, 0.045]; mk('w', [p(-1.7, -0.14), p(-1.7, 0.14), p(0.4, -0.14), p(0.4, 0.14)], 1, 1); mk('w', [p(0.4, -0.62), p(0.4, 0.62), p(1.7, -0.02), p(1.7, 0.02)], 1, 1); };
  return { G, quad, line, arrow }; }
// chain-link fence of the pack along a straight side, its posts on the line of the wire
function fence(S, u0, v0, u1, v1) { const n0 = X.proto.FN_Barbed ? 'FN_Barbed' : 'FN_Fence', B = X.proto[n0], L = Math.abs(u1 - u0) + Math.abs(v1 - v0); if (!B || L < 0.6) return; const sc = 2.4 / B.bb.max.y, w = (B.bb.max.x - B.bb.min.x) * sc, n = Math.max(1, Math.round(L / w)), al = v0 === v1, rot = al ? S.rot : S.rot - PI / 2, zc = (B.bb.min.z + B.bb.max.z) / 2 * sc;
  X.put._raw = 1; X.put._inst = 1; X.put._sx = L / n / w; for (let k = 0; k < n; k++) { const t = (k + 0.5) / n, [x, z] = S.at(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t); X.put(n0, x - Math.sin(rot) * zc, gy(x, z) - 0.02, z - Math.cos(rot) * zc, rot, sc); } X.put._raw = 0; X.put._inst = 0; X.put._sx = 0;
  const a = S.at(u0, v0), b = S.at(u1, v1); X.propCols.push([Math.min(a[0], b[0]) - 0.14, Math.min(a[1], b[1]) - 0.14, Math.max(a[0], b[0]) + 0.14, Math.max(a[1], b[1]) + 0.14]); }
const GOODS = { foret: ['WoodStock_1', 'K_Wood_Log_Stack'], carriere: ['K_Stone_Chunks_Large', 'K_Stone_Bricks_Stack_Large'], rail: ['K_Containers_Box_Large', 'K_Containers_Crate_Large', 'K_Containers_Pile_Medium'], air: ['K_Containers_Crate_Large', 'K_Containers_Pile_Medium', 'K_Containers_Box_Large'] };
function build(E) { // E: { d (the depot), net, name }
  const D = E.d, t = E.net === 'h' ? D.kind : E.net, S0 = sites().find((s) => s.key === D.name && s.t === t), S = S0 || { key: E.name, t, x: D.cx, z: D.cz, ...frame(D.cx, D.cz, D.rot), P: plan(t) }; S.rot = D.rot || 0;
  const P = S.P, M = mats(), { G, quad, line, arrow } = mesher(S), [a0, b0, a1, b1] = P.box;
  // the ground of the quarry follows the bank around the yard
  if (t === 'carriere') { const q = X.WORLD.quarries.find((o) => o.n === D.name), r = rectOf(S, 16), c = [Math.max(r[0], q.rect[0]), Math.max(r[1], q.rect[1]), Math.min(r[2], q.rect[2]), Math.min(r[3], q.rect[3])], p = S.loc(c[0], c[1]), o = S.loc(c[2], c[3]); MAT['q' + D.name] = new THREE.MeshStandardMaterial({ color: q.ground, roughness: 1 }); quad('q' + D.name, Math.min(p[0], o[0]), Math.min(p[1], o[1]), Math.max(p[0], o[0]), Math.max(p[1], o[1]), -0.03, 2.5); }
  quad('a', a0, b0, a1, b1); for (const g of P.gates) g.ax === 'u' ? quad('a', g.u - g.hw, g.v, g.u + g.hw, g.v + (P.ext || 0.9)) : quad('a', Math.min(g.u, g.u + P.m * 0.9), g.v - g.hw, Math.max(g.u, g.u + P.m * 0.9), g.v + g.hw);
  // kerb at the foot of the fence, quay around the hall, paved ground of the storage
  const E4 = [['u', b0, a0, a1], ['u', b1, a0, a1], ['v', a0, b0, b1], ['v', a1, b0, b1]]; // [axis, fixed coordinate, from, to]
  for (const [ax, w, s0, s1] of E4) { const cut = P.gates.filter((g) => g.ax === ax && Math.abs((ax === 'u' ? g.v : g.u) - w) < 0.1).map((g) => [(ax === 'u' ? g.u : g.v) - g.hw, (ax === 'u' ? g.u : g.v) + g.hw]).concat(P.gaps.filter((g) => g[0] === ax && Math.abs(g[1] - w) < 0.1).map((g) => [g[2], g[3]])).sort((p, q) => p[0] - q[0]); let s = s0; const inn = w === (ax === 'u' ? b0 : a0) ? [w, w + 0.5] : [w - 0.5, w];
    for (const [p, q] of [...cut, [s1, s1]]) { if (p - s > 0.5) { ax === 'u' ? quad('c', s, inn[0], p, inn[1], 0.03) : quad('c', inn[0], s, inn[1], p, 0.03); ax === 'u' ? fence(S, s, w, p, w) : fence(S, w, s, w, p); } s = q; } }
  quad('c', -8.6, b0 + 0.5, 8.6, 9.2, 0.016); for (const p of P.pads) quad('c', ...p, 0.016);
  // zones: the same two as at the farm. Blue: unload into the depot; orange: load from it
  for (const z of P.zones) { quad(z.k, z.u - z.hw, z.v - z.hd, z.u + z.hw, z.v + z.hd, 0.03); for (const s of [-1, 1]) { line(z.u - z.hw, z.v + s * z.hd, z.u + z.hw, z.v + s * z.hd); line(z.u + s * z.hw, z.v - z.hd, z.u + s * z.hw, z.v + z.hd); }
    const q = X.textPlaque(z.k === 'un' ? 'Dépôt : vider ici' : 'Dépôt : charger ici', z.k === 'un' ? '#1565c0' : '#d9670b', 6.4), [x, zz] = S.at(z.u, z.v); q.rotation.order = 'YXZ'; q.rotation.y = S.rot; q.rotation.x = -PI / 2; q.position.set(x, gy(x, zz) + 0.06, zz); }
  // truck bays (open at both ends, or closed by the fence), car places
  for (const [u0, v0, u1, v1, ax] of P.bays) if (ax === 'u') { line(u0, v0, u1, v0); line(u0, v1, u1, v1); } else { line(u0, v0, u0, v1); line(u1, v0, u1, v1); }
  for (const [u0, v0, u1, v1] of P.cars) { line(u0, v0, u0, v1); line(u1, v0, u1, v1); }
  for (const g of P.gates) if (P.gates.length < 2) g.ax === 'u' ? line(g.u, g.v - 6.4, g.u, g.v - 0.8) : line(g.u - P.m * 6.4, g.v, g.u - P.m * 0.8, g.v); for (const a of P.arrows) arrow(...a);
  for (const [k, list] of Object.entries(G)) { const m = X.merge(list, false); for (const g of list) g.dispose(); if (k === 'a') { const p = m.attributes.position, ix = m.index, v = (i) => { const q = ix.getX(i); return [p.getX(q), p.getY(q), p.getZ(q)]; }; for (let i = 0; i + 2 < ix.count; i += 3) X.surfTri(v(i), v(i + 1), v(i + 2)); } const o = new THREE.Mesh(m, M[k]); o.receiveShadow = true; X.scene.add(o); }
  // containers of the pack in rows, goods of the zone on pallets, lamps
  const has = (n) => X.proto[n], CT = ['Container_1_1', 'Container_1_2', 'Container_1_3', 'Container_1_4'].filter(has), GD = (GOODS[t] || []).filter(has);
  if (CT.length) for (const [u, v, up, c] of P.boxes) { const [x, z] = S.at(u, v); X.put(CT[c % CT.length], x, gy(x, z) + up * 1.95, z, S.rot); }
  P.goods.forEach(([u, v], i) => { const [x, z] = S.at(u, v), y = gy(x, z); if (has('Pallet_1_1')) X.put('Pallet_1_1', x, y, z, S.rot, 1.6); const n = GD[i % GD.length]; if (n) X.put(n, x, y + 0.27, z, S.rot + (n === 'WoodStock_1' ? PI / 2 : 0), t === 'foret' ? 1.1 : t === 'carriere' ? 1.2 : 1.35); });
  for (const [u, v] of P.lamps) { const [x, z] = S.at(u, v); if (has('StreetLamp_3_A')) X.put('StreetLamp_3_A', x, gy(x, z), z, S.rot, 1.25); }
  { const [x, z] = S.at(0, HALL + 0.1), q = X.textPlaque('DÉPÔT', '#6d4c41', 4.2); q.position.set(x, gy(x, z) + 4.6, z); q.rotation.y = S.rot; X.SIGNLOG.push({ k: 'enseigne', x, z, y: gy(x, z) + 4.6, text: 'DÉPÔT' }); }
  // barriers: they rise by themselves when a vehicle comes
  const GT = []; for (const g of P.gates) { const [cx, cz] = S.at(g.u, g.v), lot = { x: cx, z: cz, priv: true, yard: true, access: () => true, label: E.name }; for (const s of [-1, 1]) { const [x, z] = g.ax === 'u' ? S.at(g.u + s * g.hw, g.v) : S.at(g.u, g.v + s * g.hw), rot = g.ax === 'u' ? S.rot - s * PI / 2 : S.rot + (s > 0 ? PI : 0), o = X.makeGate(x, z, rot, lot); if (!o) continue; o.g.position.y = gy(x, z); o.len = g.hw - 0.05; if (o.pivot) o.pivot.scale.z = o.len / o.full; GT.push(o); X.propCols.push([x - 0.3, z - 0.3, x + 0.3, z + 0.3]); } }
  { const y = gy(D.pos.x, D.pos.z) + 0.05; D.pos.y = y; D.mk.position.y = y; } // the ring of the menu, on the quay in front of the door
  const k = { ...E, S, P, t, gates: GT, busy: {}, nextPnj: 0, way: way(P.way.map(([u, v]) => S.at(u, v)), S) }; for (const z of P.zones) { const [x, zz] = S.at(z.u, z.v); k['s_' + z.k] = k.way.near(x, zz); } D.kit = k; YARDS.push(k); const q = [S.at(a0, b0), S.at(a1, b0), S.at(a1, b1), S.at(a0, b1)]; X.avoid(q, rectOf(S, 1)); return k; }
const YARDS = [];
// ---- questions the game asks
const inBox = (k, x, z, m = 0) => { const [u, v] = k.S.loc(x, z), [a, b, c, d] = k.P.box; return u > a - m && u < c + m && v > b - m && v < d + m; };
function bay(x, z) { for (const k of YARDS) { if (Math.abs(x - k.d.cx) > 90 || Math.abs(z - k.d.cz) > 90) continue; const [u, v] = k.S.loc(x, z); for (const q of k.P.zones) if (Math.abs(u - q.u) < q.hw + 0.4 && Math.abs(v - q.v) < q.hd + 0.6) return { k, kind: q.k }; } return null; }
const at = (x, z) => YARDS.find((k) => inBox(k, x, z, 0.5));
const near = (x, z, m) => YARDS.some((k) => inBox(k, x, z, m));
// ---- the way of the trucks: the plan's points with rounded corners, read by distance
function way(pts, S) { const Q = [pts[0]]; for (let i = 1; i + 1 < pts.length; i++) { const [p, c, n] = [pts[i - 1], pts[i], pts[i + 1]], l1 = Math.hypot(c[0] - p[0], c[1] - p[1]), l2 = Math.hypot(n[0] - c[0], n[1] - c[1]), r = Math.min(8.4, (i === 1 ? l1 : l1 / 2), (i + 2 === pts.length ? l2 : l2 / 2)), a = [c[0] + (p[0] - c[0]) / l1 * r, c[1] + (p[1] - c[1]) / l1 * r], b = [c[0] + (n[0] - c[0]) / l2 * r, c[1] + (n[1] - c[1]) / l2 * r], o = [a[0] + b[0] - c[0], a[1] + b[1] - c[1]];
    for (let k = 0; k <= 12; k++) { const h = k / 12 * PI / 2, s = Math.sin(h), q = Math.cos(h); Q.push([o[0] + (a[0] - o[0]) * q + (b[0] - o[0]) * s, o[1] + (a[1] - o[1]) * q + (b[1] - o[1]) * s]); } } Q.push(pts[pts.length - 1]);
  const T = [0]; for (let i = 1; i < Q.length; i++) T.push(T[i - 1] + Math.hypot(Q[i][0] - Q[i - 1][0], Q[i][1] - Q[i - 1][1])); const len = T[T.length - 1];
  const pos = (s) => { if (s <= 0 || s >= len) { const [a, b] = s <= 0 ? [Q[0], Q[1]] : [Q[Q.length - 2], Q[Q.length - 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, d = s <= 0 ? s : l + s - len; return [a[0] + (b[0] - a[0]) / l * d, a[1] + (b[1] - a[1]) / l * d]; } let i = 1; while (T[i] < s) i++; const t = (s - T[i - 1]) / (T[i] - T[i - 1] || 1); return [Q[i - 1][0] + (Q[i][0] - Q[i - 1][0]) * t, Q[i - 1][1] + (Q[i][1] - Q[i - 1][1]) * t]; };
  return { len, pos, near: (x, z) => { let b = 0, d = 1e9; for (let s = 0; s <= len; s += 0.25) { const p = pos(s), e = Math.hypot(p[0] - x, p[1] - z); if (e < d) { d = e; b = s; } } return b; } }; }
// ---- trucks: real ones of the pack, chosen for what each depot handles (logs, tippers, containers, boxes). The coach « Truck_001 » had been taken for a truck.
const FLEET = { foret: ['Truck_008', 'Truck_028', 'Truck_030'], carriere: ['Construction_005', 'Construction_008', 'Truck_021'], rail: ['Truck_019', 'Truck_005', 'Truck_023'], air: ['Truck_006', 'Truck_030', 'Truck_023'], ferme: ['Truck_030'] };
const TRUCKS = [], asked = new Set(), LEN = {};
const ready = (k) => FLEET[k.t].map((n) => 'V_' + n).filter((n) => X.proto[n]);
function lengthOf(o, n) { if (!LEN[n]) { const r = o.rotation.y; o.rotation.y = 0; o.updateMatrixWorld(true); const s = new THREE.Box3().setFromObject(o).getSize(new THREE.Vector3()); o.rotation.y = r; if (s.z > 1) LEN[n] = [s.z, s.x]; } return LEN[n] || [8, 2.2]; }
function place(t) { const h = t.len * 0.3, a = t.k.way.pos(t.s + h), b = t.k.way.pos(t.s - h), x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2; t.o.position.set(x, gy(x, z) + 0.24, z); t.o.rotation.y = Math.atan2(a[0] - b[0], a[1] - b[1]) + PI; }
function spawn(k, zone, why, stay, stopped, pk) { const L = ready(k); if (!L.length) return null; const own = why === 'pickup' && pk ? X.pickTruck(pk) : null, n = own ? own.n : why === 'pickup' && X.proto.V_Truck_030 ? 'V_Truck_030' : L[Math.floor(Math.random() * L.length)], o = own && own.o ? own.o : X.makeObject(n); X.scene.add(o); // the company's own lorry, with its logo
  const t = { k, bay: zone, why, o, model: n, s: 0, v: 0, wait: stay, seg: 'in', stop: k['s_' + zone] }; [t.len, t.wid] = lengthOf(o, n); if (stopped) { t.s = t.stop; t.seg = 'wait'; } place(t); TRUCKS.push(t); k.busy[zone] = t; return t; }
function parkOne(k) { const L = ready(k); if (!L.length) return; k.parked = 1; const [u, v, du, dv] = k.P.park, [x, z] = k.S.at(u, v); if (X.cars().some((c) => c && c.obj && Math.hypot(c.obj.position.x - x, c.obj.position.z - z) < 8)) return; const [x2, z2] = k.S.at(u + du, v + dv), n = L[X.hash(k.name) % L.length], o = X.makeObject(n); o.position.set(x, gy(x, z) + 0.24, z); o.rotation.y = Math.atan2(x2 - x, z2 - z) + PI; X.scene.add(o); const [len, wid] = lengthOf(o, n); TRUCKS.push({ k, why: 'parked', seg: 'parked', o, model: n, len, wid }); }
function gone(t) { X.scene.remove(t.o); const i = TRUCKS.indexOf(t); if (i >= 0) TRUCKS.splice(i, 1); if (t.k.busy[t.bay] === t) delete t.k.busy[t.bay]; if (t.why === 'parked') t.k.parked = 0; }
// something in front of the truck: the player, one of his vehicles, another truck
function blocked(t) { const r = t.o.rotation.y, fx = -Math.sin(r), fz = -Math.cos(r), x = t.o.position.x, z = t.o.position.z, hit = (px, pz, m) => { const dx = px - x, dz = pz - z, a = dx * fx + dz * fz, b = Math.abs(dx * fz - dz * fx); return a > 0 && a < t.len / 2 + 5 && b < m; }; const p = X.player.pos; if (hit(p.x, p.z, 2.4)) return true;
  for (const c of X.cars()) if (c && c.obj && c.obj.parent && hit(c.obj.position.x, c.obj.position.z, 2.4)) return true; for (const o of TRUCKS) if (o !== t && o.k === t.k && o.seg !== 'parked' && o.s > t.s && o.s - t.s < (o.len + t.len) / 2 + 3) return true; return false; }
// a vehicle left in the way does not stop a truck for ever (1 Jan 2027): it hoots, waits a few seconds, then goes past it at walking pace
function held(t, dt) { if (t.pass > 0) { t.pass -= dt; return false; } if (!blocked(t)) { t.held = 0; return false; } t.held = (t.held || 0) + dt; if (t.held > 2 && !t.beep) { t.beep = 1; X.hoot(t.o.position.x, t.o.position.z); } if (t.held > 7) { t.held = 0; t.beep = 0; t.pass = 6; } return true; }
// 30 Dec 2026, coop: the trucks of the other companies follow the time of the town, so that the friends see the same ones: one trip in every two minutes and a half at each depot, its hour, its bay, its truck and its stay drawn from the number of the trip
const SLOT = 150, slotOf = (k, n) => { let s = (X.hash(k.name) + n * 7919) | 0; const r = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }, L = FLEET[k.t]; return { t0: n * SLOT + r() * 60, zone: r() < 0.5 ? 'un' : 'ld', model: 'V_' + L[Math.floor(r() * L.length)], stay: 25 + r() * 35 }; };
function slots(k, car) { const T = X.CLK().sec(), c = Math.floor(T / SLOT); k.did = (k.did || []).filter((n) => n >= c - 2); for (const n of [c - 1, c]) { if (k.did.includes(n)) continue; const q = slotOf(k, n), age = T - q.t0; if (age < 0 || !X.proto[q.model]) continue; k.did.push(n); const p = X.player.pos, pv = car ? bay(p.x, p.z) : null; if (k.busy[q.zone] || (pv && pv.k === k && pv.kind === q.zone) || age > 240) continue; const [sx, sz] = k.way.pos(0); if (age < 2 && Math.hypot(sx - p.x, sz - p.z) < 14) continue; const o = X.makeObject(q.model); X.scene.add(o); const t = { k, bay: q.zone, why: 'pnj', o, model: q.model, s: 0, v: 0, wait: q.stay, seg: 'in', stop: k['s_' + q.zone] }; [t.len, t.wid] = lengthOf(o, q.model); TRUCKS.push(t); k.busy[q.zone] = t; for (let a = 0; a < age && TRUCKS.includes(t); a += 0.2) move(t, Math.min(0.2, age - a), false); if (TRUCKS.includes(t)) place(t); } } // (arriving at the depot in the middle of a trip: the truck is where it should be)
function move(t, dt, stop) { if (t.seg === 'wait') { if ((t.wait -= dt) <= 0) { t.seg = 'out'; if (t.k.busy[t.bay] === t) delete t.k.busy[t.bay]; } return; } const left = (t.seg === 'in' ? t.stop : t.k.way.len) - t.s, top = stop ? 0 : t.seg === 'in' ? Math.min(6.5, 0.5 + Math.sqrt(2 * 1.6 * Math.max(0, left))) : 6.5; t.v += Math.max(-9 * dt, Math.min(1.8 * dt, top - t.v)); if (t.v < 0.02) t.v = 0; t.s += t.v * dt; if (t.seg === 'in' && t.s >= t.stop - 0.05) { t.s = t.stop; t.v = 0; t.seg = 'wait'; } else if (t.seg === 'out' && t.s >= t.k.way.len) gone(t); }
function update(dt) { if (!YARDS.length) return; const now = X.gameNow(), co = X.company(), p = X.player.pos;
  for (const k of YARDS) { const d = X.inside() ? 1e9 : Math.hypot(k.d.cx - p.x, k.d.cz - p.z), on = d < 260; if (k.on !== on) { k.on = on; for (const g of k.gates) g.g.visible = on; }
    if (!on) { if (TRUCKS.length) for (const t of TRUCKS.filter((t) => t.k === k)) gone(t); continue; }
    if (!asked.has(k.t)) { asked.add(k.t); for (const n of FLEET[k.t]) X.loadVeh(n).catch(() => {}); }
    if (!k.parked) parkOne(k);
    const car = X.player.inCar; for (const g of k.gates) if ((car && Math.hypot(car.obj.position.x - g.lot.x, car.obj.position.z - g.lot.z) < 24) || TRUCKS.some((t) => t.k === k && t.seg !== 'parked' && t.seg !== 'wait' && Math.hypot(t.o.position.x - g.lot.x, t.o.position.z - g.lot.z) < 18)) g.open = Math.max(g.open, 1.5);
    // the player's pickup: the truck is at the depot around the middle of the round trip
    if (k.net === 'h' && co && co.pickups) for (const q of co.pickups) { if (q.from !== k.d.name) continue; const mid = (q.t0 + q.due) / 2, a = mid - 8, b = mid + 8; if (now >= a - 10 && now < b && !TRUCKS.some((t) => t.pk === q)) { if (k.busy.ld && k.busy.ld.why !== 'pickup') gone(k.busy.ld); const t = spawn(k, 'ld', 'pickup', 0, now >= a, q); if (t) { t.pk = q; t.until = b; } } }
    // trucks of other companies, now and then, for a zone where the player is not; never appearing under his eyes
    if (X.CLK().on()) slots(k, car); else if (X.nowS() > k.nextPnj && ready(k).length) { const [sx, sz] = k.way.pos(0), pv = car ? bay(p.x, p.z) : null, free = ['un', 'ld'].filter((b) => !k.busy[b] && !(pv && pv.k === k && pv.kind === b)); k.nextPnj = X.nowS() + 60 + Math.random() * 90; if (free.length && TRUCKS.filter((t) => t.k === k && t.seg !== 'parked').length < 2 && Math.hypot(sx - p.x, sz - p.z) > 30) spawn(k, free[Math.floor(Math.random() * free.length)], 'pnj', 25 + Math.random() * 35, false); } }
  for (const t of TRUCKS.slice()) { if (t.seg === 'parked') continue;
    if (t.seg === 'wait') { if (t.why === 'pickup' ? now >= t.until || !(co && co.pickups && co.pickups.includes(t.pk)) : (t.wait -= dt) <= 0) { t.seg = 'out'; if (t.k.busy[t.bay] === t) delete t.k.busy[t.bay]; } continue; }
    const end = t.seg === 'in' ? t.stop : t.k.way.len, left = end - t.s, stop = held(t, dt), top = stop ? 0 : t.seg === 'in' ? Math.min(6.5, 0.5 + Math.sqrt(2 * 1.6 * Math.max(0, left))) : 6.5; t.v += Math.max(-9 * dt, Math.min(1.8 * dt, top - t.v)); if (t.v < 0.02) t.v = 0; t.s += t.v * dt; t.stuck = stop ? (t.stuck || 0) + dt : 0;
    if (t.seg === 'in' && t.s >= t.stop - 0.05) { t.s = t.stop; t.v = 0; t.seg = 'wait'; } else if (t.seg === 'out' && t.s >= t.k.way.len) { gone(t); continue; } else if (t.stuck > 90 && t.why !== 'pickup' && Math.hypot(t.o.position.x - p.x, t.o.position.z - p.z) > 40) { gone(t); continue; }
    place(t); } }
// solid trucks: a point (walker) or a vehicle (two points along it) is pushed out of the body
function pushOut(q, r) { let hit = false; for (const t of TRUCKS) { const o = t.o.position, dx = q.x - o.x, dz = q.z - o.z; if (Math.abs(dx) > 11 || Math.abs(dz) > 11) continue; const h = t.o.rotation.y, s = Math.sin(h), c = Math.cos(h), a = dx * s + dz * c, b = dx * c - dz * s, L = t.len / 2 + r, W = t.wid / 2 + r; if (Math.abs(a) >= L || Math.abs(b) >= W) continue; const ea = L - Math.abs(a), eb = W - Math.abs(b); if (eb < ea) { const m = (b < 0 ? -1 : 1) * eb; q.x += c * m; q.z -= s * m; } else { const m = (a < 0 ? -1 : 1) * ea; q.x += s * m; q.z += c * m; } hit = true; } return hit; }
const V = { x: 0, z: 0 };
function pushCar(o, len = 4) { let hit = false; const h = o.rotation.y, fx = -Math.sin(h), fz = -Math.cos(h), e = Math.max(0.6, len / 2 - 1); for (const k of len > 7 ? [-1, 0, 1] : [-1, 1]) { const x = V.x = o.position.x + fx * e * k, z = V.z = o.position.z + fz * e * k; if (pushOut(V, 1)) { o.position.x += V.x - x; o.position.z += V.z - z; hit = true; } } return hit; }
// ---- control (tests only): what a yard would cover
function check(k, PL, own) { const bad = {}, inc = (n, w) => { const b = bad[n] || (bad[n] = [0]); b[0]++; if (w && b.length < 4 && !b.includes(w)) b.push(w); }, [a, b, c, d] = k.P.box; const dist = (x, z, P2) => { let m = 1e9; for (let i = 0; i + 1 < P2.length; i++) { const [ax, az] = P2[i], dx = P2[i + 1][0] - ax, dz = P2[i + 1][1] - az, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1))); m = Math.min(m, Math.hypot(x - ax - dx * t, z - az - dz * t)); } return m; };
  for (let u = a; u <= c; u += 1.5) for (let v = b; v <= d; v += 1.5) { const [x, z] = k.S.at(u, v); for (const r of X.roads()) { const m = dist(x, z, r.closed ? r.pts.concat([r.pts[0]]) : r.pts); if (r.rail ? m < 5 : m < r.w / 2 - 0.4) inc(r.rail ? 'rail' : 'route'); } if (X.placed.some((q) => x > q.x0 && x < q.x1 && z > q.z0 && z < q.z1)) inc('batiment'); if (X.WORLD.lakes.some(([, lx, lz, lr]) => Math.hypot(x - lx, (z - lz) / 0.75) < lr + 3)) inc('eau'); }
  PL.forEach((q, i) => { if (!own(i) && inBox(k, q[1], q[3], 0)) inc('objet', q[0]); }); for (const n of X.nodes()) if (inBox(k, n.pos.x, n.pos.z, 0.5)) inc('ressource', n.res); return bad; }
return { sites, banks, clearOf, build, YARDS, TRUCKS, bay, at, near, update, pushOut, pushCar, check, FLEET, plan, gy }; }
