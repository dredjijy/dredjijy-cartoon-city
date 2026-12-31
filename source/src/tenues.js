// CLOTHES, HAIR (31 Dec 2026): what somebody wears is no longer tied to his face. All the characters of the packs share exactly the same skeleton: the body of one (his clothes) and the hair of another
// can be put on the head of a third. Everything is kept in the colours of the character, so that the save, the portrait, the identity card and the friends follow without any other change:
//   colors.o  outfit: a model of the packs ('Character_6_1_1') or a painted one ('p:short:fleurs:12a5b8:ffffff')     colors.h  haircut ('' = shaved)     colors.b  beard ('' = none)     colors.a  hat
// Painted outfits: the body of a pack model, its clothes painted front and back on a small picture (swimsuits, T-shirts with a drawing).
import * as THREE from 'three';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
export function makeTenues(X) {
const { PI, sin, cos, min, max, abs, floor, sign, round } = Math, V3 = THREE.Vector3, M4 = THREE.Matrix4;
const matN = (m) => [].concat(m.material)[0].name || '', isHair = (m) => /Hair|Hat/.test(matN(m)), SKINS = new Set(['3,4', '2,4', '0,4', '1,4', '4,4']), OWN = { Character_5_4_1: '25,2' }, isSkin = (name, s) => SKINS.has(s) || OWN[name] === s; // one face of the pack takes its skin from another place of the picture: his body was painted pale under a dark face (31 Dec 2026)
const skinnedOf = (o) => { const L = []; o.traverse((m) => { if (m.isSkinnedMesh) L.push(m); }); return L; };
const AT = ['getX', 'getY', 'getZ', 'getW'];

// ---------------------------------------------------------------- what a model is made of (once per model)
const INF = {};
function info(name) {
  if (INF[name]) return INF[name]; const o = SkeletonUtils.clone(X.skinned[name]); o.position.set(0, 0, 0); o.rotation.set(0, 0, 0); o.updateMatrixWorld(true); const v = new V3(), R = { m: [] };
  for (const m of skinnedOf(o)) { const G = m.geometry, A = G.attributes, N = A.position.count, I = G.index, P = new Float32Array(N * 3), bone = new Array(N), strip = new Array(N); m.skeleton.update();
    for (let i = 0; i < N; i++) { let k = 0, w = -1; for (const q of AT) if (A.skinWeight[q](i) > w) { w = A.skinWeight[q](i); k = A.skinIndex[q](i); } bone[i] = m.skeleton.bones[k].name.replace(/[^A-Za-z]/g, ''); m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z; strip[i] = min(47, floor(A.uv.getX(i) * 48)) + ',' + min(5, floor(A.uv.getY(i) * 6)); }
    const n = I ? I.count : N, at = (i) => (I ? I.getX(i) : i), head = [], body = [], e = { hair: isHair(m), hat: /Hat/.test(matN(m)), metal: /Metal/.test(matN(m)), P, bone, strip };
    if (!e.hair) for (let i = 0; i + 2 < n; i += 3) { const t = [at(i), at(i + 1), at(i + 2)]; (t.filter((q) => bone[q] === 'Head').length >= 2 ? head : body).push(...t); } else e.bits = e.hat ? { cut: [], beard: [], brow: [] } : bits(P, N, n, at, /^Character_(5|9)_/.test(name));
    e.head = head; e.body = body; const H = m.skeleton.bones.findIndex((b) => b.name === 'Head'); // from the space of the mesh to the one of the model, for what follows the head
    if (!R.hb) R.hb = m.skeleton.bones[H].matrixWorld.clone().invert(); e.M = new M4().copy(m.matrixWorld).multiply(m.bindMatrixInverse).multiply(m.skeleton.bones[H].matrixWorld).multiply(m.skeleton.boneInverses[H]).multiply(m.bindMatrix); R.m.push(e); }
  // the eyes (or the glasses), the width and the height of the face: used to fit the hair of another head
  const box = (f) => { const b = [9, 9, 9, -9, -9, -9]; let k = 0; for (const e of R.m) if (!e.hair) for (let i = 0; i < e.bone.length; i++) if (e.bone[i] === 'Head' && f(e.strip[i], e.P[i * 3], e.P[i * 3 + 1], e.P[i * 3 + 2])) { k++; for (let j = 0; j < 3; j++) { b[j] = min(b[j], e.P[i * 3 + j]); b[j + 3] = max(b[j + 3], e.P[i * 3 + j]); } } return k > 5 ? b : null; };
  const eye = box((s) => s === '0,5' || s === '1,5') || box((s) => s === '27,3') || box((s) => s === '33,5') || box((s) => s === '32,5') || [-0.13, 1.35, 0.2, 0.13, 1.41, 0.24]; R.ey = (eye[1] + eye[4]) / 2; R.ez = eye[5];
  const sk = box((s, x, y, z) => isSkin(name, s) && z > 0.08 && abs(y - R.ey) < 0.09) || [-0.24, 0, 0, 0.24, 0, 0.24]; R.fw = sk[3]; const all = box((s) => isSkin(name, s)) || [-0.27, 1.15, -0.27, 0.27, 1.6, 0.27]; R.chin = max(0.15, R.ey - all[1]); R.top = all[4]; return (INF[name] = R);
}
// the pieces of a haircut: eyebrows, beard or moustache, hair. A piece that goes from the hair to the beard is cut at the height of the ears
function bits(P, N, n, at, joined) {
  const par = Int32Array.from({ length: N }, (_, i) => i), f = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; }, key = new Map();
  for (let i = 0; i < N; i++) { const k = P[i * 3].toFixed(3) + P[i * 3 + 1].toFixed(3) + P[i * 3 + 2].toFixed(3); if (key.has(k)) par[f(i)] = f(key.get(k)); else key.set(k, i); }
  for (let i = 0; i + 2 < n; i += 3) { par[f(at(i))] = f(at(i + 1)); par[f(at(i + 1))] = f(at(i + 2)); }
  const C = new Map(); for (let i = 0; i < N; i++) { const r = f(i), y = P[i * 3 + 1], z = P[i * 3 + 2], c = C.get(r) || C.set(r, [9, -9, 9, -9]).get(r); c[0] = min(c[0], y); c[1] = max(c[1], y); c[2] = min(c[2], z); c[3] = max(c[3], z); }
  const R = { cut: [], beard: [], brow: [] };
  for (let i = 0; i + 2 < n; i += 3) { const t = [at(i), at(i + 1), at(i + 2)], c = C.get(f(t[0])), y = (P[t[0] * 3 + 1] + P[t[1] * 3 + 1] + P[t[2] * 3 + 1]) / 3, z = (P[t[0] * 3 + 2] + P[t[1] * 3 + 2] + P[t[2] * 3 + 2]) / 3;
    if (c[1] - c[0] < 0.11 && c[0] > 1.35 && c[2] > 0) R.brow.push(...t); else if (c[1] < 1.38) (c[3] > 0.1 ? R.beard : R.cut).push(...t); else if (joined && c[0] < 1.17 && y < 1.4 && z > -0.03) R.beard.push(...t); else R.cut.push(...t); }
  return R;
}

// ---------------------------------------------------------------- colours read in the picture of the packs
let ATL = null; const TONE = {}, HTONE = {};
const atlas = () => { if (ATL) return ATL; const im = X.getTex('city_atlas').image; if (!im || !im.width) return null; const c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0); return (ATL = g.getImageData(0, 0, c.width, c.height)); };
const hex = (r, g, b) => '#' + [r, g, b].map((v) => max(0, min(255, round(v))).toString(16).padStart(2, '0')).join('');
function sample(name, ok) { const A = atlas(), L = []; if (!A) return null; skinnedOf(X.skinned[name]).forEach((m, j) => { const e = info(name).m[j], uv = m.geometry.attributes.uv; for (let i = 0; i < e.bone.length; i++) if (ok(e, i)) { const k = (min(A.height - 1, floor(uv.getY(i) * A.height)) * A.width + min(A.width - 1, floor(uv.getX(i) * A.width))) * 4; L.push([A.data[k], A.data[k + 1], A.data[k + 2]]); } }); if (!L.length) return null; const md = (i) => L.map((q) => q[i]).sort((x, y) => x - y)[floor(L.length * 0.6)]; return hex(md(0), md(1), md(2)); }
const tone = (name) => TONE[name] || (TONE[name] = sample(name, (e, i) => !e.hair && e.bone[i] === 'Head' && isSkin(name, e.strip[i]))) || '#e0ac7e';
const hairTone = (name) => HTONE[name] || (HTONE[name] = sample(name, (e, i) => e.hair && !e.hat)) || '#5a3a24';

// ---------------------------------------------------------------- painted outfits
const HW = 0.55, HT = 1.2, geoP = {}; // half width and height painted, in metres, on each side
const SHAPE = {
  // sleeves, hems and shoes taken in: bare arms, bare feet
  nu(q, b, s) { if (/^Arm/.test(b) && abs(q.x) < 0.52 && /^(46,2|33,5|34,5|44,2)$/.test(s)) { q.y = 1.01 + (q.y - 1.01) * 0.8; q.z *= 0.8; } else if (/^(Torso|Hips)$/.test(b) && /^(33,5|34,5)$/.test(s)) { q.x *= 0.95; q.z *= 0.93; } else if (/^(Foot|Toes)/.test(b)) { const c = sign(q.x) * 0.2; q.x = c + (q.x - c) * 0.84; q.z *= 0.88; } else if (/^UpperLeg/.test(b) && /^27,3$/.test(s)) { const c = sign(q.x) * 0.19; q.x = c + (q.x - c) * 0.86; q.z *= 0.86; } },
  dame(q, b) { if (/^(Torso|Hips)$/.test(b)) { const k = 1 - 0.13 * Math.exp(-(((q.y - 0.78) / 0.13) ** 2)); q.x *= k * 0.95; q.z *= k; } else if (/^Arm/.test(b)) q.x -= sign(q.x) * 0.012; },
};
function bodyGeo(B, shape) {
  const key = B + shape; if (geoP[key]) return geoP[key]; const L = skinnedOf(X.skinned[B]), F = info(B), out = [], q = new V3(), k = new V3(), Mi = new M4(), O = SkeletonUtils.clone(X.skinned[B]); O.position.set(0, 0, 0); O.rotation.set(0, 0, 0); O.updateMatrixWorld(true); const LO = skinnedOf(O);
  L.forEach((m, j) => { const e = F.m[j]; if (e.hair || e.metal || !e.body.length) return; const A = m.geometry.attributes, N = e.body.length, G = new THREE.BufferGeometry(); Mi.copy(LO[j].matrixWorld).invert(); const sc = new V3().setFromMatrixScale(Mi).x, rot = new M4().extractRotation(Mi);
    const pick = (a, Ty) => { const z = a.itemSize, r = new Ty(N * z); for (let i = 0; i < N; i++) for (let c = 0; c < z; c++) r[i * z + c] = a.getComponent(e.body[i], c); return new THREE.BufferAttribute(r, z); }; const pos = pick(A.position, Float32Array), uv = new THREE.BufferAttribute(new Float32Array(N * 2), 2), at = (i, v) => { const o = e.body[i] * 3; return v.set(e.P[o], e.P[o + 1], e.P[o + 2]); };
    for (let i = 0; i < N; i++) { at(i, q); k.copy(q); const o = e.body[i]; for (const s of shape.split('+')) if (s) SHAPE[s](q, e.bone[o], e.strip[o]); q.sub(k); if (q.lengthSq() > 0) { q.applyMatrix4(rot).multiplyScalar(sc); pos.setXYZ(i, pos.getX(i) + q.x, pos.getY(i) + q.y, pos.getZ(i) + q.z); } }
    const a = new V3(), b = new V3(), c = new V3(); for (let i = 0; i < N; i += 3) { at(i, a); at(i + 1, b); at(i + 2, c); const back = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 0; [a, b, c].forEach((p, t) => uv.setXY(i + t, ((back ? 1 : 0) + 0.5 + max(-0.498, min(0.498, p.x / HW / 2))) / 2, 1 - max(0.003, min(0.997, p.y / HT)))); }
    G.setAttribute('position', pos); G.setAttribute('normal', pick(A.normal, Float32Array)); G.setAttribute('uv', uv); G.setAttribute('skinIndex', pick(A.skinIndex, Uint16Array)); G.setAttribute('skinWeight', pick(A.skinWeight, Float32Array)); out.push(G); });
  return (geoP[key] = out);
}
// what is painted: x to the left of the person, y up, in metres
const dark = (h, f) => { const n = parseInt(h.slice(1), 16); return hex((n >> 16) * f, ((n >> 8) & 255) * f, (n & 255) * f); };
const seeded = () => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; };
const full = (c, a) => { c.fillStyle = a; c.fillRect(-1, 0, 2, 1.4); };
const FAB = {
  uni: ['Uni', (c, a) => full(c, a)],
  raies: ['Rayures', (c, a, b) => { full(c, a); c.fillStyle = b; for (let y = 0.012; y < 1.4; y += 0.076) c.fillRect(-1, y, 2, 0.036); }],
  pois: ['Pois', (c, a, b) => { full(c, a); c.fillStyle = b; for (let j = 0; j < 26; j++) for (let i = -14; i < 14; i++) { c.beginPath(); c.arc(i * 0.075 + (j % 2) * 0.0375, j * 0.055, 0.0135, 0, 7); c.fill(); } }],
  fleurs: ['Fleurs', (c, a, b) => { full(c, a); const R = seeded(), leaf = dark(a, 0.62); for (let j = 0; j < 11; j++) for (let i = -6; i < 7; i++) { const x = i * 0.11 + (j % 2) * 0.055 + (R() - 0.5) * 0.03, y = 0.36 + j * 0.075 + (R() - 0.5) * 0.02, q = R() * 6; if ((i + j) % 3) { c.fillStyle = b; for (let k = 0; k < 5; k++) { c.beginPath(); c.ellipse(x + cos(q + k * 1.257) * 0.02, y + sin(q + k * 1.257) * 0.02, 0.017, 0.011, q + k * 1.257, 0, 7); c.fill(); } c.fillStyle = '#ffd23f'; c.beginPath(); c.arc(x, y, 0.008, 0, 7); c.fill(); } else { c.fillStyle = leaf; for (const k of [-0.5, 0, 0.5]) { c.beginPath(); c.ellipse(x + sin(k + q) * 0.022, y + cos(k + q) * 0.022, 0.008, 0.03, -(k + q), 0, 7); c.fill(); } } } }],
  vagues: ['Vagues', (c, a, b) => { full(c, a); c.strokeStyle = b; c.lineWidth = 0.014; for (let y = 0.3; y < 1.2; y += 0.062) { c.beginPath(); for (let x = -0.6; x <= 0.6; x += 0.02) c.lineTo(x, y + sin(x * 42) * 0.012); c.stroke(); } }],
  bicolore: ['Deux couleurs', (c, a, b) => { full(c, a); c.fillStyle = b; c.beginPath(); c.moveTo(-1, 0.3); c.lineTo(1, 0.3); c.lineTo(1, 0.62); c.lineTo(-1, 0.52); c.fill(); }],
};
const text = (c, t, y, s, col, bk) => { c.save(); c.translate(0, y); c.scale(bk ? -1 : 1, -1); c.fillStyle = col; c.font = '900 ' + s + 'px Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(t, 0, 0); c.restore(); };
const poly = (c, L) => { c.beginPath(); for (const [x, y] of L) c.lineTo(x, y); c.closePath(); c.fill(); };
// drawings of the T-shirts (front only, except the ones that go all round)
const FIG = {
  uni: ['Uni', () => {}],
  etoile: ['Étoile', (c, b) => { c.fillStyle = b; const L = []; for (let k = 0; k < 10; k++) { const r = k % 2 ? 0.047 : 0.115, a = PI / 2 + (k * PI) / 5; L.push([cos(a) * r, 0.9 + sin(a) * r]); } poly(c, L); }],
  numero: ['Numéro 10', (c, b, bk) => text(c, '10', 0.9, bk ? 0.26 : 0.2, b, bk), 1],
  marin: ['Marinière', (c, b) => { c.fillStyle = b; for (let y = 0.735; y < 1.0; y += 0.052) c.fillRect(-0.26, y, 0.52, 0.024); for (const g of [-1, 1]) for (let x = 0.3; x < 0.5; x += 0.052) c.fillRect(g > 0 ? x : -x - 0.024, 0.8, 0.024, 0.4); }, 1],
  eclair: ['Éclair', (c, b) => { c.fillStyle = b; poly(c, [[0.05, 1.03], [-0.085, 0.89], [-0.012, 0.89], [-0.05, 0.77], [0.085, 0.92], [0.012, 0.92]]); }],
  coeur: ['Cœur', (c, b) => { c.fillStyle = b; c.beginPath(); c.moveTo(0, 0.795); c.bezierCurveTo(-0.2, 0.92, -0.09, 1.04, 0, 0.95); c.bezierCurveTo(0.09, 1.04, 0.2, 0.92, 0, 0.795); c.fill(); }],
  sourire: ['Sourire', (c, b, bk, a) => { c.fillStyle = b; c.beginPath(); c.arc(0, 0.9, 0.105, 0, 7); c.fill(); c.fillStyle = a; for (const g of [-1, 1]) { c.beginPath(); c.ellipse(g * 0.035, 0.93, 0.011, 0.02, 0, 0, 7); c.fill(); } c.strokeStyle = a; c.lineWidth = 0.013; c.lineCap = 'round'; c.beginPath(); c.arc(0, 0.895, 0.06, PI * 1.12, PI * 1.88); c.stroke(); }],
  palmier: ['Coucher de soleil', (c, b, bk, a) => { c.save(); c.beginPath(); c.arc(0, 0.9, 0.112, 0, 7); c.clip(); c.fillStyle = b; c.fillRect(-0.2, 0.7, 0.4, 0.4); c.fillStyle = a; for (let i = 0; i < 4; i++) c.fillRect(-0.2, 0.795 + i * 0.03, 0.4, 0.011 - i * 0.002); c.strokeStyle = a; c.lineWidth = 0.014; c.beginPath(); c.moveTo(0.045, 0.78); c.quadraticCurveTo(0.02, 0.88, 0.035, 0.935); c.stroke(); for (const g of [-2.4, -1.2, 0.1, 1.3, 2.5]) { c.beginPath(); c.ellipse(0.035 + sin(g) * 0.034, 0.938 + cos(g) * 0.016, 0.038, 0.0095, -g * 0.5 + (g < 0 ? 0.6 : -0.6), 0, 7); c.fill(); } c.restore(); }],
  bande: ['Bande large', (c, b) => { c.fillStyle = b; c.fillRect(-0.52, 0.84, 1.04, 0.085); }, 1],
  damier: ['Damier', (c, b) => { c.fillStyle = b; for (let j = 0; j < 7; j++) for (let i = -5; i < 5; i++) if ((i + j) & 1) c.fillRect(i * 0.056, 0.69 + j * 0.056, 0.056, 0.056); }, 1],
  ville: ['Cartoon City', (c, b) => { text(c, 'CARTOON', 0.935, 0.066, b); text(c, 'CITY', 0.86, 0.098, b); }],
};
const flipflop = (c, back, sole) => { c.fillStyle = sole; c.fillRect(-0.45, 0, 0.9, 0.03); if (!back) for (const g of [-1, 1]) { c.lineWidth = 0.022; c.strokeStyle = sole; c.beginPath(); c.moveTo(g * 0.13, 0.135); c.quadraticCurveTo(g * 0.2, 0.1, g * 0.205, 0.075); c.quadraticCurveTo(g * 0.22, 0.1, g * 0.285, 0.135); c.stroke(); } };
const clipIn = (c, path, draw, line) => { c.save(); c.beginPath(); path(c); c.clip(); draw(); c.restore(); if (line) { c.beginPath(); path(c); c.lineWidth = 0.014; c.strokeStyle = line; c.stroke(); } };
const KIND = {
  // swimming shorts: bare chest, bare feet
  short: { b: () => 'Character_2_3_1', shape: 'nu', draw(c, back, k, p, a, b, col) { full(c, k); if (!back) { c.strokeStyle = dark(k, 0.86); c.lineWidth = 0.012; c.lineCap = 'round'; for (const g of [-1, 1]) { c.beginPath(); c.arc(g * 0.1, 0.99, 0.1, PI * (g > 0 ? 1.25 : 1.2), PI * (g > 0 ? 1.8 : 1.75)); c.stroke(); } c.beginPath(); c.arc(0, 0.77, 0.011, 0, 7); c.fillStyle = dark(k, 0.72); c.fill(); }
    clipIn(c, (q) => q.rect(-0.42, 0.385, 0.84, 0.315), () => FAB[p][1](c, a, b)); const w = p === 'uni' ? b : dark(a, 0.72); c.fillStyle = w; c.fillRect(-0.42, 0.665, 0.84, 0.035); c.fillRect(-0.42, 0.385, 0.84, 0.016); if (!back) { c.strokeStyle = '#ffffff'; c.lineWidth = 0.009; c.beginPath(); c.moveTo(0, 0.675); c.lineTo(-0.025, 0.61); c.moveTo(0, 0.675); c.lineTo(0.025, 0.61); c.stroke(); } if (!(col && col.nus)) flipflop(c, back, dark(a, 0.9)); } },
  // one-piece swimsuit
  piece: { b: () => 'Character_11_2_1', shape: 'nu', draw(c, back, k, p, a, b, col) { full(c, k); const n = back ? 0.9 : 0.95, l = back ? 0.55 : 0.6; clipIn(c, (q) => { q.moveTo(-0.11, 1.2); q.lineTo(-0.165, 1.2); q.quadraticCurveTo(-0.17, 1.0, -0.4, 0.97); q.lineTo(-0.4, l); q.quadraticCurveTo(-0.16, 0.56, -0.07, 0.4); q.lineTo(0.07, 0.4); q.quadraticCurveTo(0.16, 0.56, 0.4, l); q.lineTo(0.4, 0.97); q.quadraticCurveTo(0.17, 1.0, 0.165, 1.2); q.lineTo(0.11, 1.2); q.quadraticCurveTo(0.1, n, 0, n); q.quadraticCurveTo(-0.1, n, -0.11, 1.2); }, () => FAB[p][1](c, a, b), p === 'uni' ? b : dark(a, 0.8)); if (!(col && col.nus)) flipflop(c, back, a); } },
  // T-shirt with a drawing, on trousers (col: colours of the trousers and of the shoes)
  tee: { b: () => 'Character_10_4_1', shape: '', draw(c, back, k, p, a, b, col) { full(c, k); clipIn(c, (q) => q.rect(-0.53, 0.7, 1.06, 0.6), () => { full(c, a); const F = FIG[p]; if (!back || F[2]) F[1](c, b, back, a); }); c.fillStyle = col.pants || '#2c3a55'; c.fillRect(-0.45, 0.17, 0.9, 0.535); c.fillStyle = dark(col.pants || '#2c3a55', 0.72); c.fillRect(-0.45, 0.665, 0.9, 0.04); c.fillStyle = col.shoes || '#2a2d33'; c.fillRect(-0.45, 0, 0.9, 0.175); c.fillStyle = '#e9edf2'; c.fillRect(-0.45, 0, 0.9, 0.03); } },
};
const TXC = new Map();
function texture(kind, p, a, b, skin, col, big) {
  const key = [kind, p, a, b, skin, kind === 'tee' ? col.pants + ',' + col.shoes : col.nus ? 'x' : '', big ? 1 : 0].join(); let t = TXC.get(key); if (t) { TXC.delete(key); TXC.set(key, t); return t; }
  const px = big ? 620 : 300, w = round(HW * 2 * px), h = round(HT * px), cv = document.createElement('canvas'); cv.width = w * 2; cv.height = h; const c = cv.getContext('2d');
  for (const back of [0, 1]) { c.save(); c.beginPath(); c.rect(back * w, 0, w, h); c.clip(); c.translate(back * w + w / 2, h); c.scale(px, -px); KIND[kind].draw(c, !!back, skin, p, a, b, col || {}); c.restore(); }
  t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 4; TXC.set(key, t); if (TXC.size > 48) { const k = TXC.keys().next().value; TXC.get(k).dispose(); TXC.delete(k); } return t;
}
const parse = (o) => { const [, k, p, a, b, x] = o.split(':'), H = (h, d) => (/^[0-9a-f]{6}$/i.test(h || '') ? '#' + h : d); return KIND[k] && (k === 'tee' ? FIG : FAB)[p] ? { k, p, a: H(a, '#1b87c9'), b: H(b, '#ffffff'), x: x === 'x' } : null; };

// ---------------------------------------------------------------- hair
const own = (n) => n.replace(/^(\w+_\d+(?:_3(?=_1$))?).*$/, '$1'), CUTS = { crete: 'Character_2_1_1', coiffe: 'Character_5_1_1', afro: 'Character_5_3_1', pics: 'Character_6_1_1', pointe: 'Character_8_1_1', court: 'Character_9_1_1', meche: 'Character_10_1_1', longs: 'Character_3_1_1', boucles: 'Character_4_1_1', carre: 'Character_11_1_1' };
const BEARDS = { fine: 'Character_1_2_1', grosse: 'Character_10_1_1', guidon: 'Character_8_1_1', taillee: 'Character_9_1_1', pleine: 'Character_2_1_1', longue: 'Character_5_1_1', epaisse: 'Character_5_3_1', bouc: 'Character_6_1_1' }, SKULL = 'Character_1_2_1', JAW = /^Character_(2|5|9|B)_/; // these faces have no chin under their beard
// hats: the felt hat of a character, the sun hats of the packs [model, scale, height, depth]; 'u' the hair cut short that goes under a hat
const HATS = { feutre: null, soleil1: ['G_Cap_1', 2.75, 0.15, -0.015], soleil2: ['G_Cap_2', 2.75, 0.15, -0.015], soleil3: ['G_Cap_3', 2.75, 0.15, -0.015] };
const HGEO = new Map();
// pieces of the head of H fitted on the head of F
function fitted(H, F, bit) {
  const key = H + F + bit; let G = HGEO.get(key); if (G) return G; const h = info(H), f = info(F), j = bit === 'skull' || bit === 'jaw' || bit === 'fill' ? h.m.findIndex((e) => !e.hair && !e.metal) : bit === 'hat' ? h.m.findIndex((e) => e.hat) : h.m.findIndex((e) => e.hair && !e.hat); if (j < 0) return null; const e = h.m[j], m = skinnedOf(X.skinned[H])[j], A = m.geometry.attributes, sx = min(1.18, max(0.86, f.fw / h.fw)), sy = bit === 'beard' || bit === 'jaw' ? f.chin / h.chin : 1 + (sx - 1) * 0.6;
  let ix = bit === 'fill' ? e.head : bit === 'skull' || bit === 'jaw' ? e.head.filter((_, i) => { const t = i - (i % 3), up = bit === 'skull'; return [0, 1, 2].every((q) => { const y = e.P[e.head[t + q] * 3 + 1] - h.ey; return isSkin(H, e.strip[e.head[t + q]]) && (up ? y > 0.045 : y < 0.02); }); }) : bit === 'low' ? e.bits.cut.filter((_, i, A) => { const t = i - (i % 3); return [0, 1, 2].some((q) => e.P[A[t + q] * 3 + 1] < h.ey + 0.11); }) : bit === 'hat' ? [...Array(m.geometry.index ? m.geometry.index.count : A.position.count).keys()].map((i) => (m.geometry.index ? m.geometry.index.getX(i) : i)) : e.bits[bit]; if (!ix.length) return null;
  const flat = (x, y, z) => (bit === 'jaw' && abs(x) < 0.1 && y > -0.14 ? min(z, h.ez - 0.012) : z), pos = new THREE.BufferAttribute(new Float32Array(A.position.count * 3), 3), Mi = e.M.clone().invert(), v = new V3(), in_ = bit === 'skull' || bit === 'jaw', k = bit === 'skull' ? 0.985 : 1, inn = bit === 'fill' ? 0.88 : bit === 'jaw' ? 0.975 : 1; for (let i = 0; i < A.position.count; i++) { v.set(e.P[i * 3] * sx * k * inn, f.ey + (e.P[i * 3 + 1] - h.ey) * sy * k, bit === 'skull' ? (e.P[i * 3 + 2] * sx - 0.002) * k : bit === 'fill' ? e.P[i * 3 + 2] * 0.8 - 0.02 : bit === 'jaw' ? f.ez + (flat(e.P[i * 3], e.P[i * 3 + 1] - h.ey, e.P[i * 3 + 2]) - h.ez) * sx - 0.026 : f.ez + (bit === 'beard' ? 0.004 : 0) + (e.P[i * 3 + 2] - h.ez) * sx).applyMatrix4(Mi); pos.setXYZ(i, v.x, v.y, v.z); }
  G = new THREE.BufferGeometry(); for (const a in A) G.setAttribute(a, A[a]); G.setAttribute('position', pos); G.setIndex(ix); HGEO.set(key, G); return G;
}

// ---------------------------------------------------------------- dressing: o is a copy of the model 'name', already coloured
const flatMat = (src, col) => { const m = src.clone(); m.map = null; m.color.set(col); m.name = src.name; return m; };
const cutGeo = (g, ix) => { const G = new THREE.BufferGeometry(); for (const a in g.attributes) G.setAttribute(a, g.attributes[a]); G.setIndex(ix); return G; };
function dress(o, name, colors, big = true) {
  const L = skinnedOf(o), F = info(name), main = L.find((m, i) => F.m[i] && !F.m[i].hair && !F.m[i].metal) || L[0]; if (!main) return; const add = (G, mat) => { const q = new THREE.SkinnedMesh(G, mat); q.castShadow = true; q.receiveShadow = main.receiveShadow; q.frustumCulled = false; q.position.copy(main.position); q.quaternion.copy(main.quaternion); q.scale.copy(main.scale); q.bind(main.skeleton, main.bindMatrix); main.parent.add(q); q.userData.worn = 1; return q; };
  const skin = colors.skin || tone(name), O = colors.o || '';
  if (O && O !== name) { const P = O.startsWith('p:') ? parse(O) : null, B = P ? KIND[P.k].b(colors) : X.skinned[O] ? O : null;
    if (B && X.skinned[B]) { L.forEach((m, i) => { const e = F.m[i]; if (e && !e.hair) { if (e.head.length) m.geometry = cutGeo(m.geometry, e.head); else { m.visible = false; m.userData.hid = 1; } } });
      if (P) { const w = P.k === 'tee' && /^Character_(3|4|11)_/.test(name) ? 'dame' : KIND[P.k].shape, mat = [].concat(main.material)[0].clone(); mat.map = texture(P.k, P.p, P.a, P.b, skin, P.x ? { ...colors, nus: 1 } : colors, big); mat.color.set('#ffffff'); mat.name = 'Tenue'; for (const G of bodyGeo(B, w)) add(G, mat); }
      else { const t = SkeletonUtils.clone(X.skinned[B]); X.recolor(t, B, { skin, top: colors.top, pants: colors.pants, shoes: colors.shoes }); const b = info(B); skinnedOf(t).forEach((m, i) => { if (!b.m[i].hair && b.m[i].body.length) add(cutGeo(m.geometry, b.m[i].body), m.material); }); } } }
  const h = colors.h, br = colors.b, hat = HATS[colors.a] !== undefined ? colors.a : '', col = colors.hair || hairTone(name), src = () => { const m = L.find((_, i) => F.m[i] && F.m[i].hair && !F.m[i].hat); return m ? [].concat(m.material)[0] : [].concat(main.material)[0]; };
  if (h !== undefined || br !== undefined || hat) { let mt = null; const mat = () => mt || (mt = flatMat(src(), col)), same = h !== undefined && CUTS[h] && own(CUTS[h]) === own(name);
    L.forEach((m, i) => { const e = F.m[i]; if (!e || !e.hair) return; if (e.hat) { m.visible = h === undefined && !hat; if (!m.visible) m.userData.hid = 1; return; } const ix = [...e.bits.brow, ...(br === undefined ? e.bits.beard : []), ...((h === undefined || same) && !hat ? e.bits.cut : [])]; if (ix.length) m.geometry = cutGeo(m.geometry, ix); else { m.visible = false; m.userData.hid = 1; } });
    if (h !== undefined && !same || hat) { L.forEach((m, i) => { const e = F.m[i]; if (e && !e.hair && !e.metal && e.head.length) m.geometry = cutGeo(m.geometry, (O && O !== name ? e.head : [...e.head, ...e.body]).filter((_, t, A) => { const q = t - (t % 3); return !(isSkin(name, e.strip[A[q]]) && [0, 1, 2].every((u) => e.bone[A[q + u]] === 'Head' && e.P[A[q + u] * 3 + 1] > F.ey + 0.085)); })); }); const G = fitted(SKULL, name, 'skull'); if (G) add(G, flatMat([].concat(main.material)[0], skin)); }
    if (h && CUTS[h] && !same && !hat) { const G = fitted(CUTS[h], name, 'cut'); if (G) add(G, mat()); }
    if (hat) { const cut = h === '' ? '' : CUTS[h] || name; if (cut) { const G = fitted(cut, name, 'low'); if (G) add(G, mat()); } // what comes out under the brim
      const D = HATS[hat]; if (!D) { const j = 'Character_7_1_1', G = X.skinned[j] && fitted(j, name, 'hat'); if (G) add(G, [].concat(skinnedOf(X.skinned[j])[info(j).m.findIndex((e) => e.hat)].material)[0]); }
      else if (X.proto[D[0]]) { const bn = main.skeleton.bones.find((b) => b.name === 'Head'), g = X.makeObject(D[0]), k = D[1] * F.fw / 0.27; new M4().copy(F.hb).multiply(new M4().compose(new V3(0, F.ey + D[2] * (F.fw / 0.27), D[3]), new THREE.Quaternion(), new V3(k, k, k))).decompose(g.position, g.quaternion, g.scale); g.traverse((q) => { q.frustumCulled = false; }); bn.add(g); g.userData.worn = 1; } else X.libEnsureAll([D[0]]).catch(() => {}); }
    if (br !== undefined && JAW.test(name)) { const mj = flatMat([].concat(main.material)[0], skin); for (const p of ['jaw', 'fill']) { const G = fitted(SKULL, name, p); if (G) add(G, mj); } }
    if (br && BEARDS[br]) { const G = fitted(BEARDS[br], name, 'beard'); if (G) add(G, mat()); } }
}
return { dress, HATS, tone, hairTone, info, CUTS, BEARDS, FAB, FIG, KIND, parse, texture, SKINS };
}
