// WHOLE HEADS, HAIR LAID ON THEM, HATS, GLASSES (1 Jan 2027)
// Under their own hair most faces of the packs have no nape, no temples, sometimes no top at all: with a short haircut one saw through the head, and the hair of another, made for another head, let the skin through.
//   whole(name)      closes the head of a face, and gives its size in every direction from its centre
//   hair(H, F, lid)  the hair of H laid on the head of F: each point keeps the distance it had above the skin of its own head
//   lid              the plane of a hat: what is above is cut off, nothing can come out through the hat
//   glasses          the ones some faces wear, and the ones of the packs, at the right height and width of each face
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
export function makeTetes(X, T) { // T: { info, isSkin, skinnedOf, SKULL }
const { PI, sin, cos, min, max, abs, floor, hypot, asin, atan2 } = Math, V3 = THREE.Vector3, M4 = THREE.Matrix4, Q4 = THREE.Quaternion;
const { info, isSkin, skinnedOf, SKULL } = T;
const mainAt = (I) => I.m.findIndex((e) => !e.hair && !e.metal), hairAt = (I) => I.m.findIndex((e) => e.hair && !e.hat);

// ---------------------------------------------------------------- the pieces of a head: skin all round, ears, eyes, glasses, the rest (nose, mouth)
function parts(name) {
  const I = info(name); if (I.pt) return I.pt; const e = I.m[mainAt(I)], ix = e.head, P = e.P, K = new Map(), W = new Map(), par = [], f = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  const id = (i) => { let w = W.get(i); if (w === undefined) { const k = P[i * 3].toFixed(3) + ',' + P[i * 3 + 1].toFixed(3) + ',' + P[i * 3 + 2].toFixed(3); w = K.get(k); if (w === undefined) { w = par.length; par.push(w); K.set(k, w); } W.set(i, w); } return w; };
  for (let t = 0; t < ix.length; t += 3) { const a = f(id(ix[t])), b = f(id(ix[t + 1])), c = f(id(ix[t + 2])); par[a] = b; par[f(c)] = f(b); }
  const C = new Map(); for (let t = 0; t < ix.length; t += 3) { const r = f(id(ix[t])); let c = C.get(r); if (!c) C.set(r, c = { ix: [], b: [9, 9, 9, -9, -9, -9], s: 0 }); if (isSkin(name, e.strip[ix[t]])) c.s++; for (let q = 0; q < 3; q++) { const i = ix[t + q]; c.ix.push(i); for (let j = 0; j < 3; j++) { c.b[j] = min(c.b[j], P[i * 3 + j]); c.b[j + 3] = max(c.b[j + 3], P[i * 3 + j]); } } }
  const R = { shell: [], ears: [], eyes: [], specs: [], rest: [] };
  for (const c of C.values()) { const b = c.b, w = b[3] - b[0], d = b[5] - b[2], x = (b[0] + b[3]) / 2, y = (b[1] + b[4]) / 2 - I.ey, sk = c.s * 6 > c.ix.length; R[sk && w > 0.3 ? 'shell' : sk && abs(x) > 0.12 ? 'ears' : !sk && w < 0.12 && d < 0.09 && abs(y) < 0.06 && b[5] > 0.1 ? 'eyes' : !sk && abs(y) < 0.09 && b[4] - b[1] < 0.2 ? 'specs' : 'rest'].push(...c.ix); }
  return (I.pt = R);
}

// ---------------------------------------------------------------- distances from the centre of the head (0, height of the eyes, 0)
let HIT = -1; // triangle of the last answer
function rays(P, ix, cy) { // the farthest surface met in a direction, 0 if none
  const n = ix.length / 3, D = new Float32Array(n * 13);
  for (let t = 0; t < n; t++) { const o = t * 13, q = [0, 1, 2].map((k) => { const i = ix[t * 3 + k] * 3; return [P[i], P[i + 1] - cy, P[i + 2]]; }), u = q.map((v) => { const r = hypot(...v) || 1; return v.map((z) => z / r); }), m = [0, 1, 2].map((k) => u[0][k] + u[1][k] + u[2][k]), l = hypot(...m); D.set([...q[0], q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2], q[2][0] - q[0][0], q[2][1] - q[0][1], q[2][2] - q[0][2], m[0] / (l || 1), m[1] / (l || 1), m[2] / (l || 1), l < 0.3 ? -2 : min(...u.map((v) => (v[0] * m[0] + v[1] * m[1] + v[2] * m[2]) / l)) - 0.002], o); }
  return (x, y, z) => { let best = 0; HIT = -1; for (let t = 0, o = 0; t < n; t++, o += 13) { if (x * D[o + 9] + y * D[o + 10] + z * D[o + 11] < D[o + 12]) continue; const ax = D[o], ay = D[o + 1], az = D[o + 2], bx = D[o + 3], by = D[o + 4], bz = D[o + 5], cx = D[o + 6], cy2 = D[o + 7], cz = D[o + 8], px = y * cz - z * cy2, py = z * cx - x * cz, pz = x * cy2 - y * cx, det = bx * px + by * py + bz * pz; if (abs(det) < 1e-12) continue; const a = -(ax * px + ay * py + az * pz) / det; if (a < -1e-4 || a > 1.0001) continue; const qx = az * by - ay * bz, qy = ax * bz - az * bx, qz = ay * bx - ax * by, b = (x * qx + y * qy + z * qz) / det; if (b < -1e-4 || a + b > 1.0001) continue; const r = (cx * qx + cy2 * qy + cz * qz) / det; if (r > best) { best = r; HIT = t; } } return best; };
}
const NA = 64, NE = 33, DIR = []; for (let j = 0; j < NE; j++) for (let i = 0; i < NA; i++) { const e = -PI / 2 + (PI * j) / (NE - 1), a = (2 * PI * i) / NA; DIR.push([sin(a) * cos(e), sin(e), cos(a) * cos(e)]); }
function at(R, x, y, z) { const r = hypot(x, y, z) || 1, v = ((asin(max(-1, min(1, y / r))) + PI / 2) / PI) * (NE - 1), u = ((atan2(x, z) / (2 * PI) + 1) % 1) * NA, j = min(NE - 2, floor(v)), i = floor(u) % NA, k = (i + 1) % NA, fu = u - floor(u), fv = v - j; return (R[j * NA + i] * (1 - fu) + R[j * NA + k] * fu) * (1 - fv) + (R[(j + 1) * NA + i] * (1 - fu) + R[(j + 1) * NA + k] * fu) * fv; }
function fill(R) { const un = []; for (let i = 0; i < R.length; i++) if (!R[i]) un.push(i); if (!un.length) return; const nb = (i) => { const j = floor(i / NA), a = i % NA, o = [j * NA + ((a + 1) % NA), j * NA + ((a + NA - 1) % NA)]; if (j) o.push(i - NA); if (j < NE - 1) o.push(i + NA); return o; }; for (let k = 0; k < 90; k++) for (const i of un) { let s = 0, n = 0; for (const q of nb(i)) if (R[q]) { s += R[q]; n++; } if (n) R[i] = s / n; } }

const WH = {};
function whole(name) {
  if (WH[name]) return WH[name]; const I = info(name), p = parts(name), e = I.m[mainAt(I)]; let own = rays(e.P, p.shell, I.ey); const S = info(SKULL), sp = parts(SKULL), se = S.m[mainAt(S)];
  // the skull of a bald face, point by point, brought to the size of this one: known where he has skin, guessed from its neighbours elsewhere
  const V = [], K = new Map(), tr = []; for (const i of sp.shell) { const v = [se.P[i * 3], se.P[i * 3 + 1] - S.ey, se.P[i * 3 + 2]], k = v.map((q) => q.toFixed(3)).join(); let w = K.get(k); if (w === undefined) { w = V.length; K.set(k, w); V.push({ i, v, r: hypot(...v), q: 0, kn: 0, nb: new Set() }); } tr.push(w); }
  for (let t = 0; t < tr.length; t += 3) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { V[tr[t + a]].nb.add(tr[t + b]); V[tr[t + b]].nb.add(tr[t + a]); }
  for (const q of V) q.d = q.v.map((z) => z / q.r);
  const size = (top) => { let m = 0, n = 0; for (const q of V) { const f = q.d[1] < top ? own(...q.d) : 0; q.kn = f ? 1 : 0; if (f) { q.q = f / q.r; m += q.q; n++; } } const un = V.filter((q) => !q.kn); for (const q of un) q.q = n ? m / n : 1; for (let k = 0; k < 140; k++) for (const q of un) { let s = 0; for (const w of q.nb) s += V[w].q; q.q = s / q.nb.size; } };
  // the forehead and the temples of some go on straight up under their hair, like a board: brought back to the round of the head
  const own0 = own, e1 = new Float32Array(e.P), open_ = DIR.some((d) => d[1] > -0.1 && !own0(...d)); let pressed = 0; if (open_) { size(0.3); const P0 = new Float32Array(V.length * 3); V.forEach((q, i) => { for (let k = 0; k < 3; k++) P0[i * 3 + k] = q.d[k] * q.r * q.q + (k === 1 ? I.ey : 0); }); const round_ = rays(P0, tr, I.ey);
    for (const i of new Set(p.shell)) { const x = e.P[i * 3], y = e.P[i * 3 + 1] - I.ey, z = e.P[i * 3 + 2], r = hypot(x, y, z) || 1; if (y / r < 0.1) continue; const m = round_(x / r, y / r, z / r) * 0.995; if (!m || r <= m) continue; const t = min(1, (y / r - 0.1) / 0.24), f = 1 + ((m - r) / r) * t * t * (3 - 2 * t); e1[i * 3] = x * f; e1[i * 3 + 1] = y * f + I.ey; e1[i * 3 + 2] = z * f; pressed = 1; } if (pressed) own = rays(e1, p.shell, I.ey); }
  size(2);
  const hi = hairAt(I), he = hi >= 0 ? I.m[hi] : null, hair = he && name !== SKULL ? rays(he.P, he.bits.cut, I.ey) : null, beard = he && name !== SKULL ? rays(he.P, he.bits.beard, I.ey) : null, P = new Float32Array(V.length * 3), Pc = new Float32Array(V.length * 3); // Pc: kept under his own hair
  V.forEach((q, i) => { let r = q.r * q.q * 0.986, c = r; if (!q.kn && hair) { const b = beard(...q.d); if (b) r = c = min(r, b - 0.014); const h = hair(...q.d); if (h && h > r * 0.9) c = min(r, h - 0.014); } for (let k = 0; k < 3; k++) { P[i * 3 + k] = q.d[k] * r + (k === 1 ? I.ey : 0); Pc[i * 3 + k] = q.d[k] * c + (k === 1 ? I.ey : 0); } });
  // only where he has nothing
  const ix = []; for (let t = 0; t < tr.length; t += 3) { const a = V[tr[t]].d, b = V[tr[t + 1]].d, c = V[tr[t + 2]].d; if (![[1, 0, 0], [0, 1, 0], [0, 0, 1], [1, 1, 0], [0, 1, 1], [1, 0, 1], [1, 1, 1]].every((w) => own(...[0, 1, 2].map((k) => a[k] * w[0] + b[k] * w[1] + c[k] * w[2])))) ix.push(tr[t], tr[t + 1], tr[t + 2]); }
  const cr = rays(P, ix, I.ey), cc = rays(Pc, ix, I.ey), R = new Float32Array(NA * NE), L = new Float32Array(NA * NE), R0 = new Float32Array(NA * NE); DIR.forEach((d, i) => { const c = cr(...d); R[i] = own(...d) || c; L[i] = own0(...d); R0[i] = L[i] || cc(...d); }); fill(R); fill(R0); // R: the head as it is shown; R0: as it is under its own hair, L: its own skin only
  return (WH[name] = { R, R0, L, ey: I.ey, P, Pc, e1, ix, from: V.map((q) => q.i), ears: p.ears.length > 0, front: 0 });
}
// how wide the head is at a height: to the sides, to the front, to the back
function ring(name, y) { const W = whole(name), g = (x, z) => { let c = 1, s = 0, r = 0; for (let k = 0; k < 6; k++) { r = at(W.R, x * c, s, z * c); s = max(-0.95, min(0.95, y / r)); c = Math.sqrt(1 - s * s); } return r * c; }; return { x: (g(1, 0) + g(-1, 0)) / 2, f: g(0, 1), b: g(0, -1), d: (g(0.7, 0.7) + g(-0.7, 0.7) + g(0.7, -0.7) + g(-0.7, -0.7)) / 4 }; }

// ---------------------------------------------------------------- a geometry from points: src = [{ W: [[point, weight]…] }…], Q their places in the space of the model
const simple = (ix) => { const M = new Map(), src = [], tri = ix.map((i) => { let k = M.get(i); if (k === undefined) { k = src.length; M.set(i, k); src.push({ W: [[i, 1]] }); } return k; }); return { src, tri }; };
function spots(P, S) { const Q = new Float32Array(S.src.length * 3); S.src.forEach((q, i) => { for (const [a, w] of q.W) for (let k = 0; k < 3; k++) Q[i * 3 + k] += P[a * 3 + k] * w; }); return Q; }
const between = (a, b, t) => { const m = new Map(); for (const [i, w] of a.W) m.set(i, (m.get(i) || 0) + w * (1 - t)); for (const [i, w] of b.W) m.set(i, (m.get(i) || 0) + w * t); return { W: [...m] }; };
// what is above a plane goes: f(x, y, z) > 0 above. keep: both sides stay, the triangles are only cut in two along it
function sliced(P, S, f, keep) { const Q = spots(P, S), s = S.src.map((_, i) => f(Q[i * 3], Q[i * 3 + 1], Q[i * 3 + 2])), src = [], tri = [], M = new Map(), add = (k, mk) => { let i = M.get(k); if (i === undefined) { i = src.length; M.set(k, i); src.push(mk()); } return i; };
  const pt = (i) => add('p' + i, () => S.src[i]), cut = (i, j) => { if (i > j) [i, j] = [j, i]; return add(i + '_' + j, () => between(S.src[i], S.src[j], s[i] / (s[i] - s[j]))); }, fan = (L) => { for (let k = 1; k + 1 < L.length; k++) tri.push(L[0], L[k], L[k + 1]); };
  for (let t = 0; t < S.tri.length; t += 3) { const v = [S.tri[t], S.tri[t + 1], S.tri[t + 2]], A = [], B = []; for (let k = 0; k < 3; k++) { const i = v[k], j = v[(k + 1) % 3], lo = s[i] <= 0; if (lo) A.push(pt(i)); else if (keep) B.push(pt(i)); if (lo !== (s[j] <= 0)) { const c = cut(i, j); A.push(c); if (keep) B.push(c); } } if (A.length > 2) fan(A); if (B.length > 2) fan(B); }
  return { src, tri }; }
function build(name, j, S, Q, soft) { // geometry of the mesh j of a model, S its points, Q their places
  const I = info(name), e = I.m[j], A = skinnedOf(X.skinned[name])[j].geometry.attributes, n = S.src.length, Mi = e.M.clone().invert(), G = new THREE.BufferGeometry(), v = new V3(), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), of = new Int32Array(n);
  S.src.forEach((q, i) => { const W = q.W; let h = W[0]; for (const w of W) if (w[1] > h[1]) h = w; of[i] = h[0]; v.set(Q[i * 3], Q[i * 3 + 1], Q[i * 3 + 2]).applyMatrix4(Mi); pos.set([v.x, v.y, v.z], i * 3); for (const [a, w] of W) for (let k = 0; k < 3; k++) nor[i * 3 + k] += A.normal.getComponent(a, k) * w; for (let k = 0; k < 2; k++) uv[i * 2 + k] = A.uv.getComponent(h[0], k); for (let k = 0; k < 4; k++) { si[i * 4 + k] = A.skinIndex.getComponent(h[0], k); sw[i * 4 + k] = A.skinWeight.getComponent(h[0], k); } });
  G.setAttribute('position', new THREE.BufferAttribute(pos, 3)); G.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); G.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); G.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4)); G.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4)); G.setIndex(S.tri); if (soft) G.computeVertexNormals(); G.userData.of = of; return G;
}
// somebody whose clothes or hair were given other colours has his own small picture: the same pieces, read in it
function inked(G, uv0) { const of = G.userData.of, uv = new Float32Array(of.length * 2), R = new THREE.BufferGeometry(); for (let i = 0; i < of.length; i++) { uv[i * 2] = uv0.getX(of[i]); uv[i * 2 + 1] = uv0.getY(of[i]); } for (const a in G.attributes) R.setAttribute(a, G.attributes[a]); R.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); R.setIndex(G.index); return R; }
const GEO = new Map(), kept = (k, mk) => { if (GEO.has(k)) return GEO.get(k); const g = mk(); GEO.set(k, g); return g; };

// ---------------------------------------------------------------- the hair of H on the head of F
function laid(H, F) { return kept('laid' + H + '>' + F, () => {
  const h = info(H), e = h.m[hairAt(h)], P = e.P, N = P.length / 3, Q = new Float32Array(P.length), A = whole(H), B = whole(F); if (H === F) return P;
  for (let i = 0; i < N; i++) { const x = P[i * 3], y = P[i * 3 + 1] - A.ey, z = P[i * 3 + 2], r = hypot(x, y, z) || 1, k = (r + at(B.R, x, y, z) - at(A.R0, x, y, z)) / r; Q[i * 3] = x * k; Q[i * 3 + 1] = y * k + B.ey; Q[i * 3 + 2] = z * k; }
  // between its points the hair is flat and the skull is round: pushed out wherever skin would still come through, except where the haircut itself goes into the head
  const ix = e.bits.cut, o0 = rays(P, ix, A.ey), K = new Map(), key = new Int32Array(N); for (let i = 0; i < N; i++) { const k = P[i * 3].toFixed(3) + ',' + P[i * 3 + 1].toFixed(3) + ',' + P[i * 3 + 2].toFixed(3); if (!K.has(k)) K.set(k, K.size); key[i] = K.get(k); }
  for (let t = 0; t < 4; t++) { const f = rays(Q, ix, B.ey), up = new Float32Array(K.size); let n = 0; DIR.forEach((d, i) => { if (d[1] < -0.75) return; const r = f(...d), w = HIT; if (!r) return; const miss = B.R[i] + 0.008 - r; if (miss <= 0) return; const a = o0(...d); if (a && a < A.L[i] - 0.001) return; n++; for (let k = 0; k < 3; k++) { const q = key[ix[w * 3 + k]]; up[q] = max(up[q], miss); } }); if (!n) break; for (let i = 0; i < N; i++) { const u = up[key[i]]; if (!u) continue; const x = Q[i * 3], y = Q[i * 3 + 1] - B.ey, z = Q[i * 3 + 2], k = 1 + u / (hypot(x, y, z) || 1); Q[i * 3] = x * k; Q[i * 3 + 1] = y * k + B.ey; Q[i * 3 + 2] = z * k; } }
  return Q; }); }
const LONG = /^Character_(3|4|11)_/; // haircuts that cover the ears
const covers = (H) => LONG.test(H || '');

// how far back the arms of the glasses are seen: to where the hair covers the temple
function armsEnd(H, F) { if (!H) return -9; return kept('arms' + H + '>' + F, () => { const h = info(H), j = hairAt(h); if (j < 0 || !h.m[j].bits.cut.length) return -9; const W = whole(F), f = rays(laid(H, F), h.m[j].bits.cut, W.ey); let n = 0; for (let z = 0.16; z > -0.2; z -= 0.01) { const x = ring(F, 0.02).x; let c = 0; for (const g of [-1, 1]) { const d = hypot(x, 0.02, z), r = f((g * x) / d, 0.02 / d, z / d); if (r > at(W.R, g * x, 0.02, z) + 0.004) c++; } n = c === 2 ? n + 1 : 0; if (n === 3) return z + 0.005; } return -9; }); }
// ---------------------------------------------------------------- hats: m the model, s its size on a head of 23 cm, y the height of its edge above the eyes, k how much it leans, o where the head is cut above the edge, ry turned, sy flattened
//   full: a helmet, nothing of the head is seen above its edge        ears: a headset, worn over the hair
const HATS = {
  feutre: { f: 'Character_7_1_1', near: 1 }, soleil1: { m: 'G_Cap_1', s: 2.75, y: 0.135, k: -0.07, o: 0.014 }, soleil2: { m: 'G_Cap_2', s: 2.75, y: 0.135, k: -0.07, o: 0.014 }, soleil3: { m: 'G_Cap_3', s: 2.75, y: 0.135, k: -0.07, o: 0.014 },
  sorciere: { m: 'sorciere', s: 3.1, y: 0.14, k: -0.1, o: 0.012 },
  chantier1: { m: 'chantier', s: 0.98, sy: 0.74, y: 0.115, k: -0.05, o: 0.02, ry: -PI / 2, near: 1 }, chantier2: { m: 'chantier', s: 0.98, sy: 0.74, y: 0.115, k: -0.05, o: 0.02, ry: -PI / 2, near: 1, c: ['#f4f4f2', '#dcdcda'] }, chantier3: { m: 'chantier', s: 0.98, sy: 0.74, y: 0.115, k: -0.05, o: 0.02, ry: -PI / 2, near: 1, c: ['#217ed7', '#1b64ad'] },
  audio1: { m: 'audio', ears: 1 }, audio2: { m: 'audio', ears: 1, c: [0, 0, '#217ed7'] }, audio3: { m: 'audio', ears: 1, c: [0, 0, '#d3202f'] }, audio4: { m: 'audio', ears: 1, c: [0, 0, '#f4f4f2'] },
  moto1: { m: 'G_Helmet_1', s: 2.5, y: -0.27, full: 1, o: 0.05 }, moto2: { m: 'G_Helmet_2', s: 2.5, y: -0.27, full: 1, o: 0.05 }, moto3: { m: 'G_Helmet_3', s: 2.5, y: -0.27, full: 1, o: 0.05 },
};
const M_ = { p: new V3(), q: new Q4(), s: new V3() };
function pose(name, id) { return kept('pose' + id + '>' + name, () => { const D = HATS[id], W = whole(name); if (D.ears) return null;
  if (D.f) { // the felt hat: kept as it sits on the one who wears it, at the size of this head
    const y0 = 0.083, a = ring(D.f, y0), b = ring(name, y0), k = (b.x / a.x + (b.f + b.b) / (a.f + a.b) + b.d / a.d) / 3; return { k, y0, dz: (b.f - b.b) / 2 - ((a.f - a.b) / 2) * k }; }
  const y = D.y, b = ring(name, D.full ? 0.02 : y), k = (b.x + (b.f + b.b) / 2 + b.d) / 3 / 0.222, q = new Q4().setFromEuler(new THREE.Euler(D.k || 0, D.ry || 0, 0, 'XYZ')), N = new V3(0, 1, 0).applyQuaternion(q), p = new V3(0, W.ey + y * (D.full ? k : 1), (b.f - b.b) / 2); return { k: D.s * k, q, N, pos: p.clone(), p: p.addScaledVector(N, D.o * k), r: b }; }); }
// above the edge of the hat (> 0) or below
function lid(name, id) { const Z = pose(name, id); if (!Z) return null; if (!HATS[id].f) return (x, y, z) => (x - Z.p.x) * Z.N.x + (y - Z.p.y) * Z.N.y + (z - Z.p.z) * Z.N.z; const ey = whole(name).ey; return (x, y, z) => y - ey - Z.y0 - (under(x / Z.k, (z - Z.dz) / Z.k) - Z.y0) * Z.k + 0.003; }
// the underside of the felt hat, seen from below: its height at each place (its brim is not flat)
const UN = 61, UR = 0.4; let UND = null;
function under(x, z) { if (!UND) { const h = info(HATS.feutre.f), j = h.m.findIndex((q) => q.hat), P = h.m[j].P, G = skinnedOf(X.skinned[HATS.feutre.f])[j].geometry, I = G.index, n = I ? I.count : G.attributes.position.count; UND = new Float32Array(UN * UN).fill(9);
    for (let t = 0; t < n; t += 3) { const q = [0, 1, 2].map((k) => { const i = (I ? I.getX(t + k) : t + k) * 3; return [((P[i] / UR + 1) / 2) * (UN - 1), P[i + 1] - h.ey, ((P[i + 2] / UR + 1) / 2) * (UN - 1)]; }), [a, b, c] = q, d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]); if (abs(d) < 1e-9) continue;
      for (let v = max(0, Math.ceil(min(a[2], b[2], c[2]))); v <= min(UN - 1, max(a[2], b[2], c[2])); v++) for (let u = max(0, Math.ceil(min(a[0], b[0], c[0]))); u <= min(UN - 1, max(a[0], b[0], c[0])); u++) { const s = ((b[2] - c[2]) * (u - c[0]) + (c[0] - b[0]) * (v - c[2])) / d, w = ((c[2] - a[2]) * (u - c[0]) + (a[0] - c[0]) * (v - c[2])) / d; if (s < -0.001 || w < -0.001 || s + w > 1.001) continue; UND[v * UN + u] = min(UND[v * UN + u], s * a[1] + w * b[1] + (1 - s - w) * c[1]); } }
    for (let k = 0; k < UN; k++) { const N = UND.slice(); let more = 0; for (let v = 0; v < UN; v++) for (let u = 0; u < UN; u++) { if (UND[v * UN + u] < 9) continue; let s = 0, c = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const p = u + a, q = v + b; if (p >= 0 && q >= 0 && p < UN && q < UN && UND[q * UN + p] < 9) { s += UND[q * UN + p]; c++; } } if (c) { N[v * UN + u] = s / c; more = 1; } } UND = N; if (!more) break; } }
  const u = max(0, min(UN - 1.001, ((x / UR + 1) / 2) * (UN - 1))), v = max(0, min(UN - 1.001, ((z / UR + 1) / 2) * (UN - 1))), i = floor(u), j = floor(v), fu = u - i, fv = v - j; return (UND[j * UN + i] * (1 - fu) + UND[j * UN + i + 1] * fu) * (1 - fv) + (UND[(j + 1) * UN + i] * (1 - fu) + UND[(j + 1) * UN + i + 1] * fu) * fv; }
// what is under a hat: cut along it
function beneath(P, S, name, id) { const Z = pose(name, id); if (!Z) return S; if (HATS[id].f) { const ey = whole(name).ey; for (const d of [-0.1, -0.07, -0.04, -0.015, 0.02, 0.06]) S = sliced(P, S, (x, y, z) => y - ey - (0.1 + (0.2 * (z - Z.dz)) / Z.k) * Z.k - d, 1); for (const d of [-0.16, 0, 0.16]) S = sliced(P, S, (x) => x - d, 1); } return sliced(P, S, lid(name, id)); } // finer pieces first: the brim is bent, a big triangle is not

// ---------------------------------------------------------------- what goes on a face
const headOf = (name, ix, id) => kept('head' + name + '|' + ix.key + '|' + id, () => { const j = mainAt(info(name)), P = whole(name).e1, S = id ? beneath(P, simple(ix.l), name, id) : simple(ix.l); return S.tri.length ? build(name, j, S, spots(P, S)) : null; });
// his own glasses, under hair that is not his
const ownSpecs = (name, H, id) => kept('own' + name + '|' + H + '|' + id, () => { const j = mainAt(info(name)), P = info(name).m[j].P, z0 = armsEnd(H, name); let S = sliced(P, simple(parts(name).specs), (x, y, z) => z0 - z); if (id && S.tri.length) S = beneath(P, S, name, id); return S.tri.length ? build(name, j, S, spots(P, S)) : null; });
const crown = (name, id, his) => kept('crown' + name + '|' + id + (his ? '|h' : ''), () => { const W = whole(name), P = his ? W.Pc : W.P; if (!W.ix.length) return null; const S0 = { src: W.from.map((_, i) => ({ W: [[i, 1]] })), tri: W.ix }, S = id ? beneath(P, S0, name, id) : S0; if (!S.tri.length) return null; const Q = spots(P, S), R = { tri: S.tri, src: S.src.map((q) => ({ W: q.W.map(([i, w]) => [W.from[i], w]) })) }; return build(SKULL, mainAt(info(SKULL)), R, Q, 1); });
// the ears of somebody else for those whose hair hid that they had none
const ears = (name) => kept('ears' + name, () => { const s = info(SKULL), P = s.m[mainAt(s)].P, W = whole(name), S = simple(parts(SKULL).ears), Q = spots(P, S), d = ring(name, -0.01).x - ring(SKULL, -0.01).x; for (let i = 0; i < Q.length; i += 3) { Q[i] += Math.sign(Q[i]) * d; Q[i + 1] += W.ey - s.ey; } return build(SKULL, mainAt(s), S, Q); });
const eyes = (name) => kept('eyes' + name, () => { const s = info(SKULL), P = s.m[mainAt(s)].P, W = whole(name), S = simple(parts(SKULL).eyes), Q = spots(P, S), d = front(name) - front(SKULL); for (let i = 0; i < Q.length; i += 3) { Q[i + 1] += W.ey - s.ey; Q[i + 2] += d; } return build(SKULL, mainAt(s), S, Q); });
// where the skin of the face is, in front, at the place of the eyes
function front(name) { const W = whole(name); if (W.front) return W.front; let z = 0.2; for (let k = 0; k < 6; k++) { const r = at(W.R, 0.1, 0, z); z = Math.sqrt(max(0.01, r * r - 0.01)); } return (W.front = z); }
function hair(H, F, id) { return kept('hair' + H + '>' + F + '|' + id, () => { const h = info(H), j = hairAt(h); if (j < 0 || !h.m[j].bits.cut.length) return null; const P = laid(H, F); let S = simple(h.m[j].bits.cut); if (!id || !pose(F, id)) return build(H, j, S, spots(P, S));
  const f = lid(F, id), D = HATS[id]; S = beneath(P, S, F, id); if (!S.tri.length) return null; S = sliced(P, S, (x, y, z) => f(x, y, z) + 0.05, 1); const Q = spots(P, S), W = whole(F); // tucked in under the edge
  for (let i = 0; i < Q.length; i += 3) { const u = -f(Q[i], Q[i + 1], Q[i + 2]); if (u > 0.052) continue; const y = Q[i + 1] - W.ey, r = hypot(Q[i], Q[i + 2]), g = at(W.R, Q[i], y, Q[i + 2]) + (D.near ? 0.016 : 0.032) + max(0, u) * 1.5, m = Math.sqrt(max(0.01, g * g - y * y)); if (r > m) { Q[i] *= m / r; Q[i + 2] *= m / r; } } return build(H, j, S, Q); }); }
const felt = (name) => kept('felt' + name, () => { const D = HATS.feutre, h = info(D.f), j = h.m.findIndex((e) => e.hat), P = h.m[j].P, Z = pose(name, 'feutre'), G = skinnedOf(X.skinned[D.f])[j].geometry, S = simple([...Array(G.index ? G.index.count : G.attributes.position.count).keys()].map((i) => (G.index ? G.index.getX(i) : i))), Q = spots(P, S), W = whole(name); for (let i = 0; i < Q.length; i += 3) { Q[i] *= Z.k; Q[i + 1] = W.ey + Z.y0 + (Q[i + 1] - h.ey - Z.y0) * Z.k; Q[i + 2] = Q[i + 2] * Z.k + Z.dz; } return build(D.f, j, S, Q); });

// ---------------------------------------------------------------- the models of the packs (their true colours, in one small file)
const ACC = {}; let accP = null; const GLASS = new THREE.MeshStandardMaterial({ name: 'Verre', color: '#dfeefc', transparent: true, opacity: 0.32, roughness: 0.1, metalness: 0, depthWrite: false });
const loadAcc = () => accP || (accP = new GLTFLoader().loadAsync(X.BASE + 'ui/acc/accessoires.glb').then((g) => { g.scene.updateMatrixWorld(true); g.scene.traverse((m) => { if (!m.isMesh) return; const [n, i] = m.name.split('_'); (ACC[n] = ACC[n] || [])[+i] = m; }); }).catch((e) => { accP = null; throw e; }));
const wants = (id) => { const D = HATS[id] || SPECS[id]; return D && D.m ? D.m : ''; }, ready = (m) => !m || (/^G_/.test(m) ? !!X.proto[m] : !!ACC[m]);
const has = (c) => ready(wants(c.a)) && ready(wants(c.g)); // everything he wears is there
function fetchAll(ids) { const L = [...new Set((ids || [...Object.keys(HATS), ...Object.keys(SPECS)]).filter(Boolean).map(wants).filter((m) => m && !ready(m)))], G = L.filter((m) => /^G_/.test(m)); return Promise.all([G.length ? X.libEnsureAll(G) : 0, L.length > G.length ? loadAcc() : 0]); }
function model(m, c, lens) { if (/^G_/.test(m)) return X.makeObject(m); const g = new THREE.Group(); ACC[m].forEach((s, i) => { const q = new THREE.Mesh(s.geometry, s.material); if (/Glass/.test(s.material.name)) q.material = lens || GLASS; else if (c && c[i]) q.material = tint(s.material, c[i]); q.castShadow = !/Glass/.test(s.material.name); g.add(q); }); return g; }
const TINT = {}, tint = (m, c) => TINT[m.uuid + c] || (TINT[m.uuid + c] = (() => { const q = m.clone(); q.color.set(c); return q; })());
// on the bone of the head: it follows it everywhere
function pin(o, skeleton, name, obj, pos, q, s) { const bn = skeleton.bones.find((b) => b.name === 'Head'); if (!bn) return; new M4().copy(info(name).hb).multiply(new M4().compose(pos, q, s)).decompose(obj.position, obj.quaternion, obj.scale); obj.traverse((m) => { m.frustumCulled = false; }); obj.userData.worn = 1; bn.add(obj); }
function later(id, fn) { const m = wants(id); if (ready(m)) return fn(); fetchAll([id]).then(() => { if (ready(m)) try { fn(); } catch (e) { console.warn('accessoire', e); } }).catch(() => {}); }

function putHat(o, name, id, skeleton, H) { const D = HATS[id]; if (!D.m) return; later(id, () => { const W = whole(name);
  if (D.ears) { // a headset: over the hair, the cups on the ears
    const P = H ? laid(H, name) : null, ix = H ? info(H).m[hairAt(info(H))].bits.cut : [], e = info(name).m[mainAt(info(name))], r = ring(name, -0.01); let top = at(W.R, 0, 1, 0), sd = r.x + 0.045; if (P) for (const i of ix) { const x = abs(P[i * 3]), y = P[i * 3 + 1] - W.ey, z = P[i * 3 + 2]; if (x < 0.12 && abs(z + 0.02) < 0.07) top = max(top, y); if (abs(y) < 0.09 && abs(z + 0.02) < 0.09) sd = max(sd, x); } void e;
    const g = model(D.m, D.c), b = g.children[0], k = 0.74, h = (top + 0.03 + 0.01) / k; b.scale.y = (h - 0.069) / (0.338 - 0.069); b.position.y = 0.069 * (1 - b.scale.y); /* the band goes up to the top of the hair, the cups keep their size */ pin(o, skeleton, name, g, new V3(0, W.ey - 0.01, -0.02), new Q4().setFromAxisAngle(new V3(0, 1, 0), PI / 2), new V3(k, k, (sd + 0.035) / 0.345)); return; }
  const Z = pose(name, id), g = model(D.m, D.c); pin(o, skeleton, name, g, Z.pos, Z.q, new V3(Z.k, Z.k * (D.sy || 1), Z.k)); }); }

// ---------------------------------------------------------------- glasses: f the face that wears them (l: which of its triangles are the lenses), or m the model of the packs
const SPECS = {
  rondes: { f: 'Character_4_1_1', l: (u, v) => u > 0.6 && v > 0.8, c: '#8a5a34' }, soleil: { f: 'Character_6_1_1', dark: 1, l: (u, v) => v > 0.59, c: '#15171c' }, fines: { f: 'Character_7_1_1', l: (u) => u < 0.692, c: '#2a2d33' },
  noires: { m: 'lunettes', c: ['#2b2d31'] }, bleues: { m: 'lunettes', c: ['#215d98'] }, turquoise: { m: 'lunettes', c: ['#4ab0b0'] }, rouges: { m: 'lunettes', c: ['#c92323'] }, teintees: { m: 'lunettes', c: ['#2b2d31'], dark: 1 },
};
const DARK = new THREE.MeshStandardMaterial({ name: 'Verre fumé', color: '#23262d', roughness: 0.25, metalness: 0.1 }), FRAME = {}, frameMat = (c) => FRAME[c] || (FRAME[c] = new THREE.MeshStandardMaterial({ name: 'Monture', color: c, roughness: 0.5, metalness: 0 }));
function worn(name, id, H) { return kept('specs' + id + '>' + name + '|' + H, () => { const D = SPECS[id], h = info(D.f), j = mainAt(h), P = h.m[j].P, uv = skinnedOf(X.skinned[D.f])[j].geometry.attributes.uv, W = whole(name), L = [], F = [], ix = parts(D.f).specs; let zl = 9; for (let t = 0; t < ix.length; t += 3) { const l = D.l(uv.getX(ix[t]), uv.getY(ix[t])); (l ? L : F).push(ix[t], ix[t + 1], ix[t + 2]); if (l) for (let k = 0; k < 3; k++) zl = min(zl, P[ix[t + k] * 3 + 2]); }
  const a = ring(D.f, 0), b = ring(name, 0), sx = (b.d + b.x) / (a.d + a.x), dz = eyeZ(name) + 0.004 - zl; return [F, L].map((q) => { if (!q.length) return null; const z0 = armsEnd(H, name), S = sliced(P, simple(q), (x, y, z) => z0 - z - dz), Q = spots(P, S); if (!S.tri.length) return null; for (let i = 0; i < Q.length; i += 3) { Q[i] *= sx; Q[i + 1] += W.ey - h.ey; Q[i + 2] += dz; } return build(D.f, j, S, Q); }); }); }
function eyeZ(name) { const I = info(name), p = parts(name), P = I.m[mainAt(I)].P; if (!p.eyes.length) return front(name) + (front(SKULL) ? eyeZ0() : 0.03); let z = 0; for (const i of p.eyes) z = max(z, P[i * 3 + 2]); return z; }
const eyeZ0 = () => { const I = info(SKULL), P = I.m[mainAt(I)].P; let z = 0; for (const i of parts(SKULL).eyes) z = max(z, P[i * 3 + 2]); return z - front(SKULL); };
function putSpecs(o, name, id, skeleton, add, H) { const D = SPECS[id]; if (D.f) { const [F, L] = worn(name, id, H || ''); if (F) add(F, frameMat(D.c)); if (L) add(L, D.dark ? DARK : GLASS).castShadow = false; return; }
  later(id, () => { const W = whole(name), b = ring(name, 0), z = eyeZ(name); pin(o, skeleton, name, model(D.m, D.c, D.dark ? DARK : null), new V3(0, W.ey - 0.019 * 3.1, z + 0.016), new Q4(), new V3(((b.d * 0.72 + b.x * 0.28) * 1.02) / 0.063, 3.1, (z + 0.03) / 0.128)); }); }
return { has, inked, ownSpecs, armsEnd, parts, whole, ring, laid, hair, crown, ears, eyes, headOf, felt, lid, covers, HATS, SPECS, putHat, putSpecs, fetchAll, ready, wants, mainAt, hairAt, GEO };
}
