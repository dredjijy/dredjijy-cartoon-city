// PICK-UP PLACES (1 Jan 2027, « récupération des véhicules fourrière : une place … les concessions aussi … si le bâtiment n'en possède pas, crée la place, cette zone sert aussi de zone de livraison »)
//   fourrière   in front of each police station, two places of the same kind as the street places: one for the vehicles given back, one for the patrol car
//   retrait     at each dealership: the first two places of its car park (and a long one for the lorries), or a place made on the forecourt of those of the railway stations
// A vehicle paid for appears there, parked, never in the middle of the pavement nor on another vehicle.
import * as THREE from 'three';
export function makeRetrait(X) {
  const { abs, hypot, atan2, PI, sin, cos, max } = Math, LEN = 5.9, WID = 2.4, Z = new Map();
  const COL = { police: '#1f63d6', concession: '#c62828', patrouille: '#46484f' };
  // ---- the paint on the ground: dark asphalt, white lines, the word read by the one who comes out of the building
  const TX = {}; function paint(kind, a, b, w, h) { const k = [kind, a, b, w, h].join('|'); if (TX[k]) return TX[k]; const U = 96, c = document.createElement('canvas'); c.width = Math.round(w * U); c.height = Math.round(h * U); const g = c.getContext('2d'); g.fillStyle = '#3f4046'; g.fillRect(0, 0, c.width, c.height); g.strokeStyle = '#f4f4f4'; g.lineWidth = U * 0.14; g.strokeRect(U * 0.07, U * 0.07, c.width - U * 0.14, c.height - U * 0.14);
    g.textAlign = 'center'; g.textBaseline = 'middle'; const tall = h > w * 0.75, fit = (t, s, y, col) => { g.font = '900 ' + s + 'px system-ui,sans-serif'; const m = g.measureText(t).width; if (m > c.width * 0.84) g.font = '900 ' + s * c.width * 0.84 / m + 'px system-ui,sans-serif'; g.fillStyle = col; g.fillText(t, c.width / 2, y); };
    g.fillStyle = COL[kind]; g.fillRect(U * 0.14, c.height - U * (b ? 0.78 : 0.5), c.width - U * 0.28, U * (b ? 0.64 : 0.36)); fit(a, U * (tall ? 0.95 : 1.05), b ? (c.height - U * 0.78) / 2 + U * 0.07 : (c.height - U * 0.5) / 2 + U * 0.07, '#f6f6f6'); if (b) fit(b, U * 0.42, c.height - U * 0.45, '#ffffff');
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return (TX[k] = new THREE.MeshStandardMaterial({ map: t, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })); }
  // a place drawn at (x, z): w along the word, h along « up » = direction (ux, uz), the way the reader looks
  function draw(s, kind, a, b, w, h, ux, uz) { const g = new THREE.PlaneGeometry(w, h); g.rotateX(-PI / 2); const m = new THREE.Mesh(g, paint(kind, a, b, w, h)); m.rotation.y = atan2(-ux, -uz); m.position.set(s.x, s.y + 0.045, s.z); m.receiveShadow = true; m.userData.retrait = 1; X.scene.add(m); m.updateMatrixWorld(true); return m; }

  // ---- police stations: along the pavement, as near the door as possible, where the least street furniture has to go
  const WEIGHT = [[/^Tree_|^BE_Palm|^KF_Tree/, 3, 0.5], [/^Bench_/, 4, 1.1], [/^(Trashbin|Trashbag|BinB|BinG|Hydrant|Bush_|NewspaperH|FlowerPot|PlantPot|BushPot)/, 1.5, 0.4], [/^(Lights_|StreetLamp|Lamp_)/, 60, 0.25], [/StreetTile|^Kerbstone|^Road_|^PT_|^Building|^Roof|Window|^Awning|^Decal|^Curb/, 0, -9]];
  const weigh = (n) => WEIGHT.find((q) => q[0].test(n)) || [0, 200, 0.5];
  function police(d) { const O = d.out, G = X.PK.grid(d.x + O[0], d.z + O[1]) || block(d); if (!G) return null; const t = [abs(O[1]), abs(O[0])], c = [G.cx, G.cz], at = (s, w) => [c[0] + O[0] * w + t[0] * s, c[1] + O[1] * w + t[1] * s], S = (x, z) => (x - c[0]) * t[0] + (z - c[1]) * t[1], W = (x, z) => (x - c[0]) * O[0] + (z - c[1]) * O[1], sd = S(d.x, d.z), y = X.SW, r = atan2(O[1], -O[0]);
    const mk = (s) => { const [x, z] = at(s, 22.8); return { x, z, y, r, s }; }, rect = (s0, s1, m = 0) => { const a = at(s0 - m, 21.6 - m), b = at(s1 + m, 24 + m); return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), max(a[0], b[0]), max(a[1], b[1])]; };
    const old = X.PK.STREET.filter((b) => abs(W(b.x, b.z) - 22.8) < 0.3 && abs(S(b.x, b.z)) < 20); let two;
    if (old.length >= 2) { two = old.slice(0, 2).map((b) => mk(S(b.x, b.z))); for (const b of old) X.PK.STREET.splice(X.PK.STREET.indexOf(b), 1); for (const s of two) X.unpark(s.x, s.z, 3); }
    else { const I = X.streetItems([c[0] - 27, c[1] - 27, c[0] + 27, c[1] + 27]).map((q) => ({ q, s: S(q.x, q.z), w: W(q.x, q.z), k: weigh(q.n) })).filter((q) => q.k[2] > 0 && q.w > 20.9 && q.w < 24.6); let best = null;
      for (let m = -12.8; m <= 12.81; m += 0.2) { let e = abs(m - sd) * 0.3 + max(0, abs(m) - 12) * 4; for (const q of I) { const over = LEN + q.k[2] - abs(q.s - m); if (over > 0 && q.w > 21.6 - q.k[2]) e += q.k[1]; } for (const o of X.doors) if (o !== d && o.out && !o.unit && o.out[0] === O[0] && o.out[1] === O[1] && abs(W(o.x, o.z) - W(d.x, d.z)) < 3 && abs(S(o.x, o.z) - m) < LEN) e += 1.2; if (!best || e < best.e - 1e-6) best = { e, m }; }
      if (!best || best.e > 55) return null; two = [mk(best.m - LEN / 2), mk(best.m + LEN / 2)]; X.streetClear(rect(best.m - LEN, best.m + LEN), (n) => weigh(n)[2]); }
    two.sort((a, b) => abs(a.s - sd) - abs(b.s - sd)); const [a, b] = two, q = { d, kind: 'police', slots: [a], patrol: b, pair: { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y, r }, n: 'Place de la fourrière' };
    for (const [s, n] of [[a, q.n], [b, 'Place de la police']]) { const R = rect(s.s - LEN / 2, s.s + LEN / 2); X.PK.lot(...R, n, { zone: 1 }); } const w = old.length >= 2 ? 6.25 : LEN; draw(a, 'police', 'FOURRIÈRE', 'véhicules rendus', w, WID, O[0], O[1]); draw(b, 'patrouille', 'POLICE', '', w, WID, O[0], O[1]); return q; }
  // a town whose streets are not on the regular grid of the car parks (Coral Beach): the block of the door, from the pavement in front of it
  function block(d) { const b = X.PK.BLKS.find((q) => abs(d.x - q[0]) < 24 && abs(d.z - q[1]) < 24); return b ? { cx: b[0], cz: b[1] } : null; }

  // ---- dealerships
  function dealer(d) { if (d.take) { const q = { d, kind: 'concession', slots: d.take.map((s) => ({ ...s, y: X.SW })), long: d.takeL ? { ...d.takeL, y: X.SW } : null, n: 'Place de retrait de la concession' }; for (const s of q.slots) draw(s, 'concession', 'RETRAIT', 'et livraison', 3.14, 4.8, -sin(s.r), -cos(s.r)); if (q.long) draw(q.long, 'concession', 'RETRAIT CAMIONS', 'et livraison', 14.6, 3.5, 0, 1); return q; }
    const p = d.pub && X.LEI.SITES.find((s) => s.id === d.pub), T = p && p.lay && p.lay.take; if (!T) return null; const [x, z] = X.landW(p, ...T), [x1, z1] = X.landW(p, T[0] - 1, T[1]), [x2, z2] = X.landW(p, T[0], T[1] + 1), f = [x1 - x, z1 - z], s = { x, z, y: d.gy ?? X.groundY(x, z), r: atan2(-f[0], -f[1]) }; draw(s, 'concession', 'RETRAIT', 'et livraison', 6, 2.8, x2 - x, z2 - z); return { d, kind: 'concession', slots: [s], n: 'Place de retrait de la concession' }; }
  function stations() { for (const d of X.doors) if (d.service === 'police' && !d.unit && !Z.has(d)) { let q = null; try { q = police(d); } catch (e) { console.warn('fourrière', e); } if (q) Z.set(d, q); } }
  function dealers() { for (const d of X.doors) if (d.service === 'concession' && !d.unit && !Z.has(d)) { const q = dealer(d); if (q) Z.set(d, q); } }

  // ---- the zone of a door (the ring of the dealerships of the railway stations has its own little door: the nearest one)
  function zone(d) { if (!d) return null; if (Z.has(d)) return Z.get(d); let b = null, m = 30; for (const [e, q] of Z) { const v = hypot(e.x - d.x, e.z - d.z); if (v < m && e.service === d.service) { m = v; b = q; } } return b; }
  const patrol = (d) => { const q = zone(d); return q && q.patrol ? q.patrol : null; };
  function taken(s, car, half = 2.9) { const ux = -sin(s.r), uz = -cos(s.r), hit = (o) => { const x = o.x - s.x, z = o.z - s.z; return abs(x * ux + z * uz) < half + 1.9 && abs(x * uz - z * ux) < 1.9; }; const L = X.parkedPlayerCars.concat(X.player.inCar || [], X.COOP.solids()); return L.some((c) => c && c !== car && c.obj && c.obj.parent && hit(c.obj.position)) || X.parkedSpots.some(hit); }
  // where this vehicle goes: the place, the long one for a lorry, otherwise the nearest free place along the building
  function pick(d, car) { const q = zone(d), [w, ln] = X.VEH.size(car); if (q) { if (ln <= 6.3 && w <= 2.9) { const s = q.slots.find((s) => !taken(s, car)); if (s) return { ...s, in: q }; } else { const s = q.long || q.pair; if (s && ln <= (q.long ? 15 : 12) && !taken(s, car, ln / 2)) return { ...s, in: q }; } } const s = X.VEH.spot({ d: q ? q.d : d }, car); return { ...s, in: null }; }
  const side = (d, s) => { const k = (s.x - d.x) * -d.out[1] + (s.z - d.z) * d.out[0]; return abs(k) < 2 ? 'juste devant la porte' : k > 0 ? 'à droite en sortant' : 'à gauche en sortant'; };
  function give(d, car) { const q = zone(d), e = q ? q.d : d, s = pick(d, car), o = car.obj; o.position.set(s.x, (s.in ? s.y : X.groundY(s.x, s.z)) + 0.24, s.z); o.rotation.y = s.r; o.updateMatrixWorld(true); car.okAt = [s.x, s.z]; car.pk = null; return { ...s, t: (s.in ? (s.in.kind === 'police' ? 'sur la place « fourrière »' : 'sur la place « retrait »') : 'à ' + Math.round(hypot(s.x - e.x, s.z - e.z)) + ' m de la porte, car la place est occupée') + ', ' + side(e, s) }; }
  return { Z, stations, dealers, zone, patrol, pick, give, taken };
}
