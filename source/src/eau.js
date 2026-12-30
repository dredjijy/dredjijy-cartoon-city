// RIVER AND LAKES WITH A REAL BED (30 Dec 2026, « pour l'eau, la rivière et le lac, fais de la profondeur : au niveau des ponts l'eau passe au-dessus du pont »)
// The water used to be a sheet laid on the ground: under a bridge it climbed the bank of the road and covered the carriageway. Now the ground is open along the water, a sandy bed goes down
// under it, the surface stays level 75 cm under the road, and the bridges pass over it.
export const WLV = -0.34; // height of the surface of the river and of the lakes (the ground around is at 0, the roads at 0.41)
export function makeBed(X) {
  const { THREE } = X, hypot = Math.hypot, floor = Math.floor, max = Math.max, min = Math.min, CELL = 4, RG = 16;
  let G = null;
  const W = () => X.WORLD, z1 = () => W().beachZ - 74, z2 = () => W().beachZ - 26; // between z1 and z2 the river comes up to the level of the beach
  const riverD = (x, z) => { const P = W().river; let b = 1e9; for (let i = 0; i + 1 < P.length; i++) { const [ax, az] = P[i], [bx, bz] = P[i + 1]; if (min(ax, bx) - 26 > x || max(ax, bx) + 26 < x || min(az, bz) - 26 > z || max(az, bz) + 26 < z) continue; const vx = bx - ax, vz = bz - az, t = max(0, min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1))); b = min(b, hypot(x - ax - vx * t, z - az - vz * t)); } return b > 26 ? -RG : 8 - b; };
  const lakeD = (x, z) => { let b = -RG; for (const [nm, lx, lz, r] of W().lakes) { const dx = x - lx, dz = (z - lz) / 0.75, q = hypot(dx, dz); if (q > r + 24) continue; b = max(b, X.lakeR(nm, r, Math.atan2(dz, dx)) - q); } return b; };
  // metres inside the water's edge (negative on land), exact
  const dist = (x, z) => max(-RG, min(RG, max(z > z2() ? -RG : riverD(x, z), lakeD(x, z))));
  function grid() { if (G) return G; const P = W().river; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z3 = -1e9; for (const [x, z] of P) { x0 = min(x0, x); x1 = max(x1, x); z0 = min(z0, z); z3 = max(z3, z); } for (const [, x, z, r] of W().lakes) { x0 = min(x0, x - r); x1 = max(x1, x + r); z0 = min(z0, z - r); z3 = max(z3, z + r); }
    x0 = floor((x0 - 30) / CELL) * CELL; z0 = floor((z0 - 30) / CELL) * CELL; const nx = Math.ceil((x1 + 30 - x0) / CELL) + 1, nz = Math.ceil((z3 + 30 - z0) / CELL) + 1, A = new Float32Array(nx * nz).fill(-RG);
    const fill = (a, b, c, d) => { for (let j = max(0, floor((c - z0) / CELL)); j <= min(nz - 1, (d - z0) / CELL + 1); j++) for (let i = max(0, floor((a - x0) / CELL)); i <= min(nx - 1, (b - x0) / CELL + 1); i++) if (A[j * nx + i] === -RG) A[j * nx + i] = dist(x0 + i * CELL, z0 + j * CELL); };
    for (let i = 0; i + 1 < P.length; i++) fill(min(P[i][0], P[i + 1][0]) - 24, max(P[i][0], P[i + 1][0]) + 24, min(P[i][1], P[i + 1][1]) - 24, max(P[i][1], P[i + 1][1]) + 24); for (const [, x, z, r] of W().lakes) fill(x - r - 18, x + r + 18, z - r * 0.75 - 18, z + r * 0.75 + 18);
    return (G = { x0, z0, nx, nz, A }); }
  function at(x, z) { const g = grid(), u = (x - g.x0) / CELL, v = (z - g.z0) / CELL, i = floor(u), j = floor(v); if (i < 0 || j < 0 || i + 1 >= g.nx || j + 1 >= g.nz) return -RG; const a = u - i, b = v - j, k = j * g.nx + i, A = g.A; return (A[k] * (1 - a) + A[k + 1] * a) * (1 - b) + (A[k + g.nx] * (1 - a) + A[k + g.nx + 1] * a) * b; }
  // height of the surface (it comes up to the beach near the sea) and of the bed
  const level = (z) => { const a = z1(), b = z2(); return z <= a ? WLV : z >= b ? 0.055 : WLV + (0.055 - WLV) * (z - a) / (b - a); };
  const deep = (d) => d <= 0 ? 0 : d < 1.5 ? d / 3 : d < 4 ? 0.5 + (d - 1.5) * 0.36 : d < 8 ? 1.4 + (d - 4) * 0.15 : 2 + (min(d, RG) - 8) * 0.13;
  const bed = (d, z, g) => { const l = level(z), k = z <= z1() ? 1 : max(0.05, (z2() - z) / (z2() - z1())); return d <= -0.85 ? g : d < 0 ? g + (l - g) * (d + 0.85) / 0.85 : l - deep(d) * k; };
  // for the game: height of the bed where the ground is open, null elsewhere; height of the surface, null on land
  const bedAt = (x, z) => { const d = at(x, z); return d <= -1.05 ? null : bed(d, z, X.meshH(x, z)); }, surfaceAt = (x, z) => (at(x, z) > 0 ? level(z) : null);
  // ---- the ground is not drawn where the bed is: only the tiles that touch the water pay for it
  let TX = null;
  function texture() { if (TX) return TX; const g = grid(), D = new Uint8Array(g.nx * g.nz); for (let i = 0; i < D.length; i++) D[i] = Math.round((g.A[i] + RG) / (2 * RG) * 255); TX = new THREE.DataTexture(D, g.nx, g.nz, THREE.RedFormat, THREE.UnsignedByteType); TX.magFilter = TX.minFilter = THREE.LinearFilter; TX.unpackAlignment = 1; TX.needsUpdate = true; return TX; }
  const touches = (x0, z0, s) => { const g = grid(); for (let j = max(0, floor((z0 - g.z0) / CELL)); j <= min(g.nz - 1, (z0 + s - g.z0) / CELL + 1); j++) for (let i = max(0, floor((x0 - g.x0) / CELL)); i <= min(g.nx - 1, (x0 + s - g.x0) / CELL + 1); i++) if (g.A[j * g.nx + i] > -4) return true; return false; };
  function openMat(base) { const m = base.clone(), g = grid(), cut = (-1.05 + RG) / (2 * RG); m.customProgramCacheKey = () => 'terrain_eau'; m.onBeforeCompile = (sh, r) => { base.onBeforeCompile(sh, r); sh.uniforms.wetMap = { value: texture() }; sh.uniforms.wetBox = { value: new THREE.Vector4(g.x0 - CELL / 2, g.z0 - CELL / 2, g.nx * CELL, g.nz * CELL) };
      sh.fragmentShader = 'uniform sampler2D wetMap; uniform vec4 wetBox;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n{ vec2 q = (vSandUv * 12.0 - wetBox.xy) / wetBox.zw; if (q.x > 0.0 && q.y > 0.0 && q.x < 1.0 && q.y < 1.0 && texture2D(wetMap, q).r > ' + cut.toFixed(5) + ') discard; }'); }; return m; }
  return { dist, at, level, bed, bedAt, surfaceAt, touches, openMat, RG };
}
