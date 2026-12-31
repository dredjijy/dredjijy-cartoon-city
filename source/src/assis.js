// SITTING DOWN (31 Dec 2026): one single way of sitting for everybody (player, friends, customers, people of the terraces, players of the games room, people of the flats, boss of the factory, beach).
// The seat is measured on the model itself (height of the seat, front edge, back rest, table side); the body is then put ON it: thighs on the seat, knees past the front edge, hands on the table or on the thighs.
// The pose is worked out once per person and per seat, then only put back every frame.
import * as THREE from 'three';
export function makeSeats(X) {
const { PI, sin, cos, atan2, sqrt, max, min, abs, round, floor, ceil, hypot } = Math, V3 = THREE.Vector3, Q4 = THREE.Quaternion;
const IS = /^(I_(KitchenChair|OfficeChair|BarChair|Sofa)|R_(Chair|Armchair|Sofa|Stool)|G_Chair|Chair_\d|Bench_\d)/, TAB = /Table|Desk/;
// measured on the characters (all of them have the same skeleton): height of the hip joint standing, thickness under it once seated, thigh, half depth of the back and of the belly
const HIP = 0.499, UNDER = 0.112, THIGH = 0.21, REAR = 0.2, BELLY = 0.25;

// ---------------------------------------------------------------- the shape of a seat, in the space of its model
const SHP = {}, ST = 0.025;
function shape(n) {
  if (SHP[n] !== undefined) return SHP[n]; const P = X.proto[n]; if (!P || !P.parts) return null;
  const x0 = P.bb.min.x, z0 = P.bb.min.z, nx = max(1, ceil((P.bb.max.x - x0) / ST)), nz = max(1, ceil((P.bb.max.z - z0) / ST)), H = new Float32Array(nx * nz), a = new V3(), b = new V3(), c = new V3();
  for (const p of P.parts) { const pos = p.geo.attributes.position, ix = p.geo.index, N = ix ? ix.count : pos.count, g = (i, v) => v.fromBufferAttribute(pos, ix ? ix.getX(i) : i).applyMatrix4(p.mtx);
    for (let i = 0; i + 2 < N; i += 3) { g(i, a); g(i + 1, b); g(i + 2, c); const D = (b.z - c.z) * (a.x - c.x) + (c.x - b.x) * (a.z - c.z); if (abs(D) < 1e-8) continue;
      const i0 = max(0, floor((min(a.x, b.x, c.x) - x0) / ST - 0.5)), i1 = min(nx - 1, ceil((max(a.x, b.x, c.x) - x0) / ST - 0.5)), j0 = max(0, floor((min(a.z, b.z, c.z) - z0) / ST - 0.5)), j1 = min(nz - 1, ceil((max(a.z, b.z, c.z) - z0) / ST - 0.5));
      for (let j = j0; j <= j1; j++) for (let q = i0; q <= i1; q++) { const x = x0 + (q + 0.5) * ST, z = z0 + (j + 0.5) * ST, u = ((b.z - c.z) * (x - c.x) + (c.x - b.x) * (z - c.z)) / D, v = ((c.z - a.z) * (x - c.x) + (a.x - c.x) * (z - c.z)) / D; if (u < -0.001 || v < -0.001 || u + v > 1.001) continue; const y = u * a.y + v * b.y + (1 - u - v) * c.y, k = j * nx + q; if (y > H[k]) H[k] = y; } } }
  // the seat: the lowest wide surface between 30 cm and 1 m (lower: foot rests; higher: arm rests, back)
  const bin = new Uint16Array(62); for (const h of H) if (h > 0.3 && h < 1.05) bin[round(h / 0.025)]++; const sm = (i) => (bin[i - 1] || 0) + (bin[i] || 0) + (bin[i + 1] || 0); let top = 0; for (let i = 1; i < 61; i++) top = max(top, sm(i)); if (!top) return (SHP[n] = null);
  let k = 1; while (k < 60 && sm(k) < top * 0.45) k++; while (k < 60 && sm(k + 1) > sm(k)) k++;
  let s = 0, w = 0; for (const h of H) if (abs(h - k * 0.025) < 0.04) { s += h; w++; } const y = s / w, cells = [], hi = [], hb = new Uint16Array(80);
  for (let j = 0; j < nz; j++) for (let q = 0; q < nx; q++) { const h = H[j * nx + q], x = x0 + (q + 0.5) * ST, z = z0 + (j + 0.5) * ST; if (abs(h - y) < 0.05) cells.push([x, z]); else if (h > y + 0.12) { hi.push([x, z, h]); hb[min(79, round(h / 0.025))]++; } }
  const mean = (A, i) => A.reduce((t, e) => t + e[i], 0) / max(1, A.length); let flat = 0, fk = 0; for (let i = 1; i < 79; i++) { const v = hb[i - 1] + hb[i] + hb[i + 1]; if (v > flat) { flat = v; fk = i; } }
  let kind = 'tabouret', fx = 0, fz = 1; const dx = mean(hi, 0) - mean(cells, 0), dz = mean(hi, 1) - mean(cells, 1), wx = P.bb.max.x - x0, wz = P.bb.max.z - z0;
  if (hi.length > 12 && max(abs(dx), abs(dz)) > 0.06) { kind = flat > cells.length * 0.5 && hi.every((e) => e[2] < y + 0.42) ? 'table' : 'dossier'; /* a table is wide and low, a back rest is thin or high */ const g = kind === 'table' ? 1 : -1; if (abs(dx) > abs(dz)) { fx = g * Math.sign(dx); fz = 0; } else { fx = 0; fz = g * Math.sign(dz); } }
  else if (max(wx, wz) > 1.25 * min(wx, wz)) { kind = 'banc'; if (wz > wx) { fx = 1; fz = 0; } }
  // depth of the seat (along the look of the person) and the places along its length
  const L = new Map(); for (const [x, z] of cells) { const u = fx * x + fz * z, v = round((fz * x - fx * z) / ST); const e = L.get(v) || L.set(v, [9, -9, 0]).get(v); e[0] = min(e[0], u); e[1] = max(e[1], u); e[2]++; }
  const med = (i) => { const A = [...L.values()].map((e) => e[i]).sort((p, q) => p - q); return A[A.length >> 1]; }; const u0 = med(0) - ST / 2, u1 = med(1) + ST / 2, mid = med(2), V = [...L.keys()].filter((v) => L.get(v)[2] > mid * 0.6).sort((p, q) => p - q);
  let tab = null; if (kind === 'table') tab = { h: fk * 0.025, u: min(...hi.filter((e) => abs(e[2] - fk * 0.025) < 0.05).map((e) => fx * e[0] + fz * e[1])) };
  return (SHP[n] = { y, kind, fx, fz, u0, u1, V, tab });
}
// the place on the seat q {n, x, y, z, rot, k} nearest to the point asked, looking the way asked when the seat has no back
function spot(q, px, pz, h) {
  const S = shape(q.n); if (!S) return null; const k = q.k || 1, r = q.rot || 0, dx = (px - q.x) / k, dz = (pz - q.z) / k, lx = dx * cos(r) - dz * sin(r), lz = dx * sin(r) + dz * cos(r); let { fx, fz, u0, u1 } = S;
  if (S.kind === 'tabouret') { const a = h - r; fx = sin(a); fz = cos(a); } else if (S.kind === 'banc' && sin(h - r) * fx + cos(h - r) * fz < -0.01) { fx = -fx; fz = -fz; [u0, u1] = [-u1, -u0]; }
  const um = (u0 + u1) / 2, ua = fx * lx + fz * lz; let v = 0; if (S.kind !== 'tabouret') { const sg = fx * S.fx + fz * S.fz < 0 ? -1 : 1, va = (fz * lx - fx * lz) * sg / ST, V = S.V, set = new Set(V), room = 6; let best = null; for (const e of V) { let ok = 0; for (let i = -room; i <= room; i++) if (set.has(e + i)) ok++; const c = abs(e - va) + (room * 2 + 1 - ok) * 3; if (!best || c < best[0]) best = [c, e]; } v = best ? best[1] * ST * sg : 0; }
  const sx = fx * um + fz * v, sz = fz * um - fx * v, W = (x, z) => [q.x + (x * cos(r) + z * sin(r)) * k, q.z + (-x * sin(r) + z * cos(r)) * k], [x, z] = W(sx, sz), [ex, ez] = W(fx * max(u0, min(u1, ua)) + fz * v, fz * max(u0, min(u1, ua)) - fx * v);
  return { x, z, h: r + atan2(fx, fz), y: (q.y || 0) + S.y * k, f: (u1 - um) * k, b: S.kind === 'dossier' ? (um - u0) * k : null, kind: S.kind, tab: q.tab || S.tab ? q.tab || { h: (q.y || 0) + S.tab.h * k, d: (S.tab.u - um) * k } : null, away: hypot(px - ex, pz - ez) };
}
const nameOf = (o) => o.userData.name || (o.userData.iput && o.userData.iput.n) || '';
// in a room: the nearest seat (90 cm at most) and the table in front of it
function near(room, px, pz, h) {
  let S = null; for (const o of room.group.children) { const n = nameOf(o); if (!IS.test(n) || o.visible === false) continue; const p = o.position; if (abs(p.x - px) > 2.6 || abs(p.z - pz) > 2.6) continue; const s = spot({ n, x: p.x, y: p.y, z: p.z, rot: o.rotation.y, k: o.scale.x }, px, pz, h); if (s && s.away < 0.9 && (!S || s.away < S.away)) S = s; }
  if (S && !S.tab) S.tab = ahead(room, S); return S;
}
function ahead(room, S) { const dx = sin(S.h), dz = cos(S.h); let T = null; for (const f of room.surf || []) { const [a, b, c, d] = f.rect, up = f.top - S.y; if (up < 0.12 || up > 0.62 || !TAB.test(nameOf(f.o))) continue; for (let t = 0.1; t < 0.75; t += 0.02) { const x = S.x + dx * t, z = S.z + dz * t; if (x > a && x < c && z > b && z < d) { if (!T || t < T.d) T = { h: f.top, d: t }; break; } } } return T; }

// ---------------------------------------------------------------- the body
const p = new V3(), q = new V3(), d = new V3(), e = new V3(), t = new V3(), a = new V3(), n = new V3(), qa = new Q4(), qb = new Q4(), qc = new Q4(), TW = new Q4(), wp = (b, v) => v.setFromMatrixPosition(b.matrixWorld);
function turn(b, qw) { b.getWorldQuaternion(qb); b.parent.getWorldQuaternion(qc).invert(); b.quaternion.copy(qc.multiply(qa.copy(qw).multiply(qb))); b.updateMatrixWorld(true); }
function aim(b, kid, to) { wp(b, p); wp(kid, q); q.sub(p).normalize(); d.copy(to).sub(p).normalize(); turn(b, TW.setFromUnitVectors(q, d)); }
const along = (b, kid, x, y, z) => { if (b && kid) { wp(b, e); aim(b, kid, t.set(e.x + x, e.y + y, e.z + z)); } };
function reach(A, B, C, T, D) { wp(A, a); wp(B, e); wp(C, t); const l1 = a.distanceTo(e), l2 = e.distanceTo(t), v = T.clone().sub(a), D0 = v.length(), L = min(max(D0, abs(l1 - l2) + 0.01), (l1 + l2) * 0.995); v.normalize(); const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = sqrt(max(0, l1 * l1 - x * x)); n.copy(D).addScaledVector(v, -D.dot(v)).normalize(); const E = a.clone().addScaledVector(v, x).addScaledVector(n, h), F = a.clone().addScaledVector(v, L); aim(A, B, E); aim(B, C, F); return D0 - L; }
function bones(o) { const B = {}; o.traverse((b) => { if (b.isBone) B[b.name.replace(/[^A-Za-z]/g, '')] = b; }); return B; }
const HELD = ['Hips', 'UpperLegL', 'UpperLegR', 'LegL', 'LegR', 'FootL', 'FootR', 'ToesL', 'ToesR', 'ArmL', 'ArmR', 'ForeArmL', 'ForeArmR', 'HandL', 'HandR'];
const RB = {}; // the bones of each model
// the bones of the pose as in the model, so that nothing of the walk stays in the legs
function rest(ch) { const m = X.skinned[ch.name], B = ch._sb || (ch._sb = bones(ch.o)), R = m ? RB[ch.name] || (RB[ch.name] = bones(m)) : null; if (R) for (const k of HELD) if (B[k] && R[k]) { B[k].quaternion.copy(R[k].quaternion); B[k].position.copy(R[k].position); } return B; }
// worked out at the origin, looking along +Z, the hip joints at the height HIP. o: spread of the knees, tilt of the thighs, lean of the back, legs stretched, hands {x, y, z} measured from the hips
function work(ch, o) {
  const O = ch.o, P0 = O.position.clone(), Q0 = O.quaternion.clone(), pa = O.parent, off = O.userData.mwOff; O.userData.mwOff = false; /* somebody out of the picture is not worked out any more (charCull): his pose was measured on bones that had not moved, and he stayed badly seated once he came into view */ if (ch.mixer) ch.mixer.update(0); const B = rest(ch); if (pa) pa.remove(O); O.position.set(0, 0, 0); O.quaternion.setFromEuler(new THREE.Euler(o.lean || 0, 0, 0)); O.updateMatrixWorld(true);
  for (const s of ['L', 'R']) { const g = s === 'L' ? 1 : -1, U = B['UpperLeg' + s], K = B['Leg' + s], F = B['Foot' + s], T = B['Toes' + s], N = T ? wp(T, new V3()).sub(wp(F, e)).normalize() : new V3(0, 0, 1); /* the foot as it stands on the ground */ const [tx, ty, tz] = o.thigh(g), [sx, sy, sz] = o.shin(g), [fx, fy, fz] = o.foot(g, N); along(U, K, tx, ty, tz); along(K, F, sx, sy, sz); along(F, T, fx, fy, fz);
    const A = B['Arm' + s], E = B['ForeArm' + s], H = B['Hand' + s]; if (A && E && H) { const [x, y, z] = o.hand(g), c = wp(B.UpperLegL, new V3()); reach(A, E, H, new V3(x, c.y + y, c.z + z), new V3(g * 0.8, o.elbow ?? -0.55, -0.45)); } }
  const hip = wp(B.UpperLegL, new V3()), R = { q: HELD.filter((k) => B[k]).map((k) => [B[k], B[k].quaternion.clone(), B[k].position.clone()]), y: hip.y, z: hip.z, lean: o.lean || 0 }; if (pa) pa.add(O); O.position.copy(P0); O.quaternion.copy(Q0); O.userData.mwOff = off; return R;
}
const level = (g, N) => [N.x, N.y, N.z], upright = (g, N) => [g * 0.2, N.z, -N.y + 0.12]; // foot flat; heel on the ground, toes up
// sitting on the seat S
function chair(ch, S) {
  const stool = S.kind === 'tabouret', deep = S.b !== null && S.f + S.b > 0.52; let u = S.f - (stool ? 0.19 : deep ? 0.21 : 0.17); if (S.tab) u = min(u, S.tab.d - BELLY); if (S.b !== null) u = max(u, REAR - S.b);
  const lean = deep && !S.tab ? -0.12 : 0, sp = stool ? 0.34 : 0.1, T = S.tab && S.tab.d - u < 0.52 ? S.tab : null, hip = S.y + UNDER;
  const R = work(ch, { lean, thigh: (g) => [g * sp, -0.06, 1], shin: (g) => [g * 0.02, -1, 0.14], foot: level, elbow: T ? -0.3 : -0.55, hand: T ? (g) => [g * 0.17, T.h - hip + 0.05, T.d - u + 0.06] : (g) => [g * 0.17, 0.13, 0.12] });
  R.x = S.x + sin(S.h) * (u - R.z); R.Z = S.z + cos(S.h) * (u - R.z); R.Y = hip - R.y; R.h = S.h; return R;
}
// sitting on the ground, at (x, y, z), looking towards h. way 0: legs stretched, leaning back on the hands; 1: knees up, arms round them; 2: legs crossed
function ground(ch, x, y, z, h, way = 0) {
  const R = work(ch, way === 1 ? { lean: 0.02, thigh: (g) => [g * 0.16, 0.62, 0.78], shin: (g) => [g * 0.02, -0.66, 0.76], foot: level, hand: (g) => [g * 0.13, 0.19, 0.24], elbow: -0.35 }
    : way === 2 ? { lean: 0, thigh: (g) => [g * 1, -0.02, 0.72], shin: (g) => [-g * 1, -0.2, 0.3], foot: (g, N) => [-g * 0.8, N.y, 0.6], hand: (g) => [g * 0.27, 0.12, 0.15], elbow: -0.4 }
    : { lean: -0.22, thigh: (g) => [g * 0.14, -0.02, 1], shin: (g) => [g * 0.08, -0.12, 1], foot: upright, hand: (g) => [g * 0.34, 0.11, -0.25], elbow: 0.1 });
  R.x = x; R.Z = z; R.Y = y + UNDER - R.y; R.h = h; R.g = y; hold(ch, R); return R;
}
// lowest points of the body once posed (skin, clothes and hair), measured on the vertices themselves: b back and seat, h head, l r the two legs from the knee down, a the arms; z0 z1: from the head to the feet
const PART = (n) => (/^(Head|Neck)/.test(n) ? 'h' : /^(Arm|ForeArm|Hand|Shoulder)/.test(n) ? 'a' : /^(Leg|Foot|Toes)L/.test(n) ? 'l' : /^(Leg|Foot|Toes)R/.test(n) ? 'r' : 'b');
function lows(ch, lean) {
  const O = ch.o, P0 = O.position.clone(), Q0 = O.quaternion.clone(), pa = O.parent, R = { b: 9, h: 9, l: 9, r: 9, a: 9, z0: 9, z1: -9 }, v = new V3(), off = O.userData.mwOff; O.userData.mwOff = false; if (pa) pa.remove(O); O.position.set(0, 0, 0); O.quaternion.setFromEuler(new THREE.Euler(lean, 0, 0)); O.updateMatrixWorld(true);
  O.traverse((m) => { if (!m.isSkinnedMesh || m.userData.hid) return; const G = m.geometry, A = G.attributes, I = G.index, N = I ? I.count : A.position.count, seen = new Set(), nm = m.skeleton.bones.map((b) => PART(b.name.replace(/[^A-Za-z]/g, ''))); m.skeleton.update();
    for (let k = 0; k < N; k++) { const i = I ? I.getX(k) : k; if (seen.has(i)) continue; seen.add(i); let w = -1, g = 0; for (const c of ['getX', 'getY', 'getZ', 'getW']) if (A.skinWeight[c](i) > w) { w = A.skinWeight[c](i); g = A.skinIndex[c](i); } m.getVertexPosition(i, v).applyMatrix4(m.matrixWorld); const q = nm[g]; if (v.y < R[q]) R[q] = v.y; if (v.z < R.z0) R.z0 = v.z; if (v.z > R.z1) R.z1 = v.z; } });
  if (pa) pa.add(O); O.position.copy(P0); O.quaternion.copy(Q0); O.userData.mwOff = off; return R;
}
// lying on the back, centred on (x, z), the feet towards h: the seat, the heels, the arms and the back of the head all rest on the towel (31 Dec 2026: people hung above it, the head in the air).
// Heads and hair are bigger than the backs: the lean, the slope of the legs and the height of the hands are looked for until everything touches, once per person
const LAID = new Map();
function lie(ch, x, y, z, h, head, knee) {
  const key = ch.name + (head ? 'h' : '') + (knee ? 'k' : ''), K = (g) => knee && g > 0; let q = LAID.get(key), R; const found = !!q; q = q || { lean: -1.43, l: -0.12, r: -0.12, up: 0.72, hy: -0.12 };
  const pose = () => work(ch, { lean: q.lean, thigh: (g) => (K(g) ? [g * 0.1, q.up, 0.68] : [g * 0.12, g > 0 ? q.l : q.r, 1]), shin: (g) => (K(g) ? [0, -0.92, 0.4] : [g * 0.06, g > 0 ? q.l : q.r, 1]), foot: (g, N) => (K(g) ? [0, -0.12, 1] : [g * 0.35, 1, 0.25]), hand: head ? (g) => [g * 0.13, 0.02, -0.7] : (g) => [g * 0.4, q.hy, 0.06], elbow: head ? 0.02 : -0.1 });
  R = pose(); let m = lows(ch, q.lean); if (!found) { for (let i = 0; i < 7; i++) { const f = m.b; q.lean = max(-1.56, min(-1.2, q.lean - (m.h - f) / 0.85 * 0.8)); if (knee) q.up = max(0.2, min(1.6, q.up - (m.l - f) / 0.24 * 0.7)); else q.l = max(-0.5, min(0.3, q.l - (m.l - f) / 0.45 * 0.8)); q.r = max(-0.5, min(0.3, q.r - (m.r - f) / 0.45 * 0.8)); if (!head) q.hy = max(-0.3, min(0.1, q.hy - (m.a - f) * 0.8)); R = pose(); m = lows(ch, q.lean); } LAID.set(key, q); }
  const mid = (m.z0 + m.z1) / 2; R.x = x - sin(h) * mid; R.Z = z - cos(h) * mid; R.Y = y - m.b; R.h = h; R.g = y; R.low = m; hold(ch, R); return R;
}
// every frame, after the animation: only the bones of the pose are put back, the head and the chest go on living
function hold(ch, R, live = true) { const o = ch.o; if (R) ch._sit = R; else R = ch._sit; if (!R) return; o.position.set(R.x, R.Y, R.Z); if (R.lean) o.rotation.order = 'YXZ'; o.rotation.set(R.lean, R.h, 0); if (live || !R.on) { R.on = 1; for (const [b, r, s] of R.q) { b.quaternion.copy(r); b.position.copy(s); } } }
// key: what the person sits on; the pose is worked out again when it changes, and once more when the walk has faded into the sitting animation
function sit(ch, key, find, live = true) {
  let R = ch._sit; const now = performance.now(); if (!R || R.key !== key || (R.again && now > R.again)) { const first = !R || R.key !== key, S = first ? find() : R.S; if (!S) return false; R = chair(ch, S); R.S = S; R.key = key; R.again = first ? now + 700 : 0; ch._sit = R; live = true; }
  hold(ch, null, live); return true;
}
// somebody seated where he is, in a room
const inRoom = (ch, room, live) => { const o = ch.o, k = (ch._sit && ch._sit.key) || { x: o.position.x, z: o.position.z, h: o.rotation.y }; return sit(ch, k, () => near(room, k.x, k.z, k.h) || loose(k.x, 0, k.z, k.h), live); };
// no seat found there: sitting height of a chair, so that nobody stands through the furniture
const loose = (x, y, z, h, up = 0.5) => ({ x, z, h, y: y + up, f: 0.22, b: null, kind: 'chaise', tab: null });
function stand(ch, y) { const R = ch._sit; if (!R) return; ch._sit = null; rest(ch); ch.o.rotation.x = 0; ch.o.rotation.z = 0; ch.o.position.y = y ?? R.g ?? 0; }
return { shape, spot, near, sit, inRoom, loose, ground, lie, lows, hold, stand, work, IS };
}
