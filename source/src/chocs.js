// WHERE VEHICLES TOUCH (31 Dec 2026, « vérifie les hitbox des objets comme lampadaire et voiture, souvent plus grandes, ce qui crée des accidents »)
// Two vehicles used to collide as soon as their centres were 2.6 m apart, whatever their size and the way they stood: passing beside a parked car was an accident, and two cars nose to nose went
// into each other. Each vehicle now has the box of its own body (measured on its model, without the mirrors), turned with it; walkers go round the same box.
export function makeBumps(X) {
  const { min, max, abs, sin, cos, hypot } = Math, B = {}, DEF = { l: 2.1, w: 0.9, c: 0 };
  // half length, half width, middle along the length: the width is the one that at least a third of the length has (mirrors, a door handle do not count)
  function body(n) { if (B[n] !== undefined) return B[n] || DEF; const P = n && X.proto[n]; if (!P || !P.parts || !P.bb) return DEF; const v = new X.THREE.Vector3(); let z0 = 9e9, z1 = -9e9; const bin = new Map();
    for (const p of P.parts) { const A = p.geo.attributes.position; for (let i = 0; i < A.count; i++) { v.fromBufferAttribute(A, i).applyMatrix4(p.mtx); if (v.y > 1.9) continue; z0 = min(z0, v.z); z1 = max(z1, v.z); const k = Math.round(abs(v.x) / 0.03), e = bin.get(k) || bin.set(k, [9e9, -9e9]).get(k); e[0] = min(e[0], v.z); e[1] = max(e[1], v.z); } }
    if (!(z1 > z0)) return DEF; let a = 9e9, b = -9e9, w = 0; for (const k of [...bin.keys()].sort((p, q) => q - p)) { const e = bin.get(k); a = min(a, e[0]); b = max(b, e[1]); if (b - a > (z1 - z0) * 0.34) { w = k * 0.03; break; } } return (B[n] = { l: (z1 - z0) / 2 * 0.98, w: max(0.25, w) * 0.97, c: (z0 + z1) / 2 }); }
  const nameOf = (o) => (o && o.userData && o.userData.name) || '';
  function box(x, z, h, n, k = 1) { const b = body(n), s = sin(h), c = cos(h); return { x: x + s * b.c * k, z: z + c * b.c * k, s, c, l: b.l * k, w: b.w * k }; }
  const of = (o) => box(o.position.x, o.position.z, o.rotation.y, nameOf(o), o.scale.x || 1);
  // how much a has to move to leave b: [x, z], or null when they do not touch
  function push(a, b) { const dx = a.x - b.x, dz = a.z - b.z; if (hypot(dx, dz) > hypot(a.l, a.w) + hypot(b.l, b.w)) return null; let best = 9e9, mx = 0, mz = 0;
    for (const [x, z] of [[a.s, a.c], [a.c, -a.s], [b.s, b.c], [b.c, -b.s]]) { const ra = a.l * abs(a.s * x + a.c * z) + a.w * abs(a.c * x - a.s * z), rb = b.l * abs(b.s * x + b.c * z) + b.w * abs(b.c * x - b.s * z), d = dx * x + dz * z, o = ra + rb - abs(d); if (o <= 0) return null; if (o < best) { best = o; const g = d < 0 ? -1 : 1; mx = x * g * o; mz = z * g * o; } } return [mx, mz]; }
  // a walker (radius r) beside a vehicle
  function walk(p, r, b) { const dx = p.x - b.x, dz = p.z - b.z, a = dx * b.s + dz * b.c, q = dx * b.c - dz * b.s, L = b.l + r, W = b.w + r; if (abs(a) >= L || abs(q) >= W) return false; if (W - abs(q) < L - abs(a)) { const m = (q < 0 ? -1 : 1) * (W - abs(q)); p.x += b.c * m; p.z -= b.s * m; } else { const m = (a < 0 ? -1 : 1) * (L - abs(a)); p.x += b.s * m; p.z += b.c * m; } return true; }
  return { body, box, of, push, walk, nameOf };
}
