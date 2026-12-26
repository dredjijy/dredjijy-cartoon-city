// RIDERS (26 Dec 2026): how somebody sits on a scooter, a motorbike, a quad, a snowmobile or a bicycle: on the saddle, hands on the handlebar, feet on the foot rests.
// The pose is worked out once per person and per model (two-bone reach for the arms and the legs), then only put back every frame.
import * as THREE from 'three';
export function makeRider(X) {
const { PI, sin, cos, sqrt, max, min, acos } = Math, V3 = THREE.Vector3, Q4 = THREE.Quaternion;
// measured on each model, in its own space (forward is -Z, 0 = 24 cm above the ground): s saddle [height, z], b leaning forward (rad), g grips [half width, height, z], f feet [half width, height, z]
const SC = { s: [0.82, 0.18], b: 0.32, g: [0.56, 1.3, -0.4], f: [0.15, 0.17, -0.2] };
const RIDE = { C_Femintine: SC, C_Mascuilo: SC,
  V_Bike_002: { s: [0.43, 0.42], b: 0.24, g: [0.31, 0.77, -0.02], f: [0.4, 0.31, 0.02] },
  V_Bike_003: { s: [0.48, 0.34], b: 0.12, g: [0.29, 0.69, -0.1], f: [0.2, 0.06, -0.12] },
  V_Bike_004: { s: [0.6, 0.2], b: 0.3, g: [0.42, 0.78, -0.32], f: [0.33, 0.12, -0.12] },
  V_Bike_005: { s: [0.46, -0.12], b: 0.62, g: [0.2, 0.68, -0.6], f: [0.27, 0.15, -0.42] },
  V_Bike_006: { s: [0.52, 0.31], b: 0.6, g: [0.25, 0.69, -0.41], f: [0.2, 0.14, 0.2] },
  V_Bike_007: { s: [0.51, 0.31], b: 0.6, g: [0.26, 0.7, -0.41], f: [0.2, 0.14, 0.2] },
  V_Bike_008: { s: [0.51, 0.32], b: 0.1, g: [0.29, 0.73, -0.06], f: [0.2, 0.03, -0.12] },
  V_Bike_009: { s: [0.53, 0.23], b: 0.34, g: [0.24, 0.78, -0.36], f: [0.2, 0.12, 0.05] },
  V_Bike_010: { s: [0.5, 0.37], b: 0.34, g: [0.24, 0.76, -0.22], f: [0.2, 0.1, 0.12] },
  V_Bike_011: { s: [0.53, 0.31], b: 0.24, g: [0.24, 0.73, -0.28], f: [0.12, 0.07, -0.08] },
  V_Bike_012: { s: [0.6, 0.3], b: 0.46, g: [0.22, 0.69, -0.48], f: [0.14, 0.02, 0.02], ped: 0.16 } };
const BUTT = 0.4; // height of the bottom of somebody seated, above his feet when he stands
const specOf = (obj) => obj ? RIDE[obj.userData.name || ''] : null;
const p = new V3(), q = new V3(), d = new V3(), e = new V3(), t = new V3(), a = new V3(), n = new V3(), qa = new Q4(), qb = new Q4(), qc = new Q4(), AX = new V3(1, 0, 0);
const wp = (b, v) => v.setFromMatrixPosition(b.matrixWorld);
function turn(b, qw) { b.getWorldQuaternion(qb); b.parent.getWorldQuaternion(qc).invert(); b.quaternion.copy(qc.multiply(qa.copy(qw).multiply(qb))); b.updateMatrixWorld(true); }
const TW = new Q4(); function aim(b, kid, tx) { wp(b, p); wp(kid, q); q.sub(p).normalize(); d.copy(tx).sub(p).normalize(); turn(b, TW.setFromUnitVectors(q, d)); }
// joint A (then B, end C) reaches T, the middle joint on the side of the direction D
function reach(A, B, C, T, D) { wp(A, a); wp(B, e); wp(C, t); const l1 = a.distanceTo(e), l2 = e.distanceTo(t), v = T.clone().sub(a), D0 = v.length(), L = min(max(D0, Math.abs(l1 - l2) + 0.01), (l1 + l2) * 0.995); v.normalize(); const x = (l1 * l1 - l2 * l2 + L * L) / (2 * L), h = sqrt(max(0, l1 * l1 - x * x)); n.copy(D).addScaledVector(v, -D.dot(v)).normalize(); const E = a.clone().addScaledVector(v, x).addScaledVector(n, h), F = a.clone().addScaledVector(v, L); aim(A, B, E); aim(B, C, F); return D0 - L; }
function bonesOf(o) { const B = {}; o.traverse((b) => { if (b.isBone) B[b.name.replace(/[^A-Za-z]/g, '')] = b; }); return B; }
function rest(ch) { const R = X.skinned[ch.name] ? bonesOf(X.skinned[ch.name]) : null; if (R) for (const k in ch._B) if (R[k]) { ch._B[k].quaternion.copy(R[k].quaternion); ch._B[k].position.copy(R[k].position); } }
function work(ch, name, S) { const o = ch.o, B = ch._B || (ch._B = bonesOf(o)), P0 = o.position.clone(), Q0 = o.quaternion.clone(), pa = o.parent, vis = o.visible; rest(ch); const k = o.scale.x;
  // as if the vehicle were at the origin, looking along -Z
  if (pa) pa.remove(o); const Y = new Q4().setFromEuler(new THREE.Euler(S.b, PI, 0, 'YXZ')); o.quaternion.copy(Y); o.position.set(0, S.s[0], S.s[1]).sub(new V3(0, BUTT * k, 0).applyQuaternion(new Q4().setFromEuler(new THREE.Euler(S.b * 0.35, PI, 0, 'YXZ')))); o.updateMatrixWorld(true);
  if (B.Head) turn(B.Head, new Q4().setFromAxisAngle(AX, S.b * 0.85)); const R = { name, miss: 0, q: [], P: o.position.clone(), Q: Y };
  for (const s of ['L', 'R']) { const A = B['Arm' + s], F = B['ForeArm' + s], H = B['IteamSlot' + s] || B['Hand' + s]; if (A && F && H) { const sg = wp(A, a).x > 0 ? 1 : -1; const T = new V3(sg * S.g[0], S.g[1] + 0.02, S.g[2] + 0.02); R.miss = max(R.miss, reach(A, F, H, T, new V3(sg * 0.75, -0.65, 0.25))); }
    const U = B['UpperLeg' + s], K = B['Leg' + s], G = B['Foot' + s], O = B['Toes' + s]; if (U && K && G) { const sg = wp(U, a).x > 0 ? 1 : -1, ped = S.ped ? sg * S.ped : 0, T = new V3(sg * S.f[0], S.f[1] + 0.07 + ped, S.f[2]); reach(U, K, G, T, new V3(sg * 0.35, 0.55, -0.8)); if (O) { wp(G, t); aim(G, O, t.clone().add(new V3(sg * 0.12, -0.12, -1))); } } }
  for (const k2 in B) R.q.push([B[k2], B[k2].quaternion.clone(), B[k2].position.clone()]); o.rotation.order = 'YXZ'; if (pa) pa.add(o); o.position.copy(P0); o.quaternion.copy(Q0); o.visible = vis; ch._ride = R; return R; }
// every frame: bones = false when the animation of this person does not run (the last pose stays)
function place(ch, obj, bones = true) { const name = obj.userData.name, S = RIDE[name]; if (!S) return false; let R = ch._ride; if (!R || R.name !== name) { R = work(ch, name, S); bones = true; } const o = ch.o; o.position.copy(R.P).applyQuaternion(obj.quaternion).add(obj.position); o.quaternion.copy(obj.quaternion).multiply(R.Q); if (bones) for (const [b, r, ps] of R.q) { b.quaternion.copy(r); b.position.copy(ps); } return true; }
function release(ch) { if (!ch._ride) return; ch._ride = null; rest(ch); ch.o.rotation.x = 0; ch.o.rotation.z = 0; }
return { RIDE, specOf, place, release }; }
