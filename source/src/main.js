import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { MapControls } from 'three/examples/jsm/controls/MapControls.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { createClient } from '@supabase/supabase-js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import * as ECO from './economy.js';

// ---------------------------------------------------------------- params
const Q = new URLSearchParams(location.search);
// phones / tablets: lighter rendering so the city stays playable
try { performance.setResourceTimingBufferSize(10000); } catch (e) {}
const MOBILE = !!Q.get('touch') || matchMedia('(pointer:coarse)').matches;
// graphics quality: bas / moyen / haut (saved). Auto: mobile -> bas, small CPU -> moyen, otherwise haut, then adapted to the measured FPS
const QSET = { bas: { dpr: 1, shadow: 1024, area: 50, shEvery: 2, lights: 1, ao: false, far: 200, fog: [70, 180], anim: 30, view: 170, detail: 55, nat: 150 },
  moyen: { dpr: 1, shadow: 1024, area: 70, shEvery: 1, lights: 2, ao: false, far: 380, fog: [160, 360], anim: 60, view: 340, detail: 95, nat: 300 },
  haut: { dpr: 2, shadow: 4096, area: 260, shEvery: 1, lights: 6, ao: true, far: 3000, fog: [600, 1800], anim: 180, view: 1e9, detail: 260 } };
let QUAL = Q.get('q') || (() => { try { return localStorage.getItem('cc_quality'); } catch (e) { return null; } })() || 'auto';
const QAUTO = QUAL === 'auto';
if (QAUTO) QUAL = MOBILE ? 'bas' : (navigator.hardwareConcurrency || 4) >= 8 ? 'haut' : 'moyen';
let QS = QSET[QUAL] || QSET.moyen;
const SHOT = Q.get('shot');            // headless screenshot preset
const statusEl = document.getElementById('status');
const say = (t) => { if (statusEl) statusEl.textContent = t; };

// deterministic RNG
let seed = 1337;
const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
const rr = (a, b) => a + (b - a) * rnd();
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const chance = (p) => rnd() < p;
// world generation that must not depend on the main sequence: its own seeded generator (same world on every load, whatever is built before)
const srand = (s) => { s = (Math.abs(s | 0) % 2147483646) + 1; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; };
const shuffleS = (a, s) => { const r = srand(s); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const WR = srand(4242); // decorative scatter outside the towns (trees, bushes, clearings)
const keyHash = (k) => { let h = 7; for (const c of String(k)) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: !MOBILE, preserveDrawingBuffer: !!SHOT, powerPreference: 'high-performance' });
renderer.setPixelRatio(SHOT ? 1 : Math.min(devicePixelRatio, QS.dpr));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = SHOT ? true : (QS.shadow > 0 && !MOBILE); // phones: no shadow pass (it doubled the draw work)
renderer.shadowMap.type = MOBILE ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(MOBILE ? 50 : 40, innerWidth / innerHeight, 0.5, SHOT ? 3000 : QS.far);
const controls = new MapControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = Math.PI * 0.47;
controls.minDistance = 6;
controls.maxDistance = SHOT ? 9000 : 1100;

const hemi = new THREE.HemisphereLight(0xdfefff, 0x9a8f7a, 1.25);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff4e0, 2.6);
sun.castShadow = !!SHOT || QS.shadow > 0;
sun.shadow.mapSize.set(SHOT ? 4096 : Math.max(512, QS.shadow), SHOT ? 4096 : Math.max(512, QS.shadow));
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.04;
const SUN_DIR = new THREE.Vector3(-0.55, 1, 0.35).normalize();
scene.add(sun, sun.target);

// ---------------------------------------------------------------- loading
const BASE = Q.get('base') || './';
const texLoader = new THREE.TextureLoader();
function loadTexBlob(url, onLoad, flip = false) { const t = new THREE.Texture(); fetch(url).then(r => r.blob()).then(b => createImageBitmap(b, flip ? { imageOrientation: 'flipY' } : {})).then(img => { t.image = img; t.needsUpdate = true; onLoad && onLoad(t); }); return t; }
const texCache = {};
function getTex(name) {
  if (!name) return null;
  if (!texCache[name]) {
    const t = loadTexBlob(BASE + 'tex/' + name + (name === 'x_car3' ? '.jpg' : '.png'), null, name.startsWith('fbx_') || name.startsWith('cc_') || name.startsWith('x_'));
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    t.anisotropy = 8;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    texCache[name] = t;
  }
  return texCache[name];
}
const matCache = {};
function sharedMat(m) {
  const tex = m.userData && m.userData.tex;
  const key = m.name + '|' + (tex || '') + '|' + m.color.getHexString() + '|' + (m.transparent ? 1 : 0) + (m.side === THREE.DoubleSide ? '|2' : '');
  if (!matCache[key]) {
    const nm = new THREE.MeshStandardMaterial({
      name: m.name, color: m.color, map: getTex(tex),
      roughness: Math.max(0.55, m.roughness), metalness: Math.min(0.35, m.metalness),
      transparent: m.transparent, opacity: m.opacity, side: m.side === THREE.DoubleSide ? THREE.DoubleSide : THREE.FrontSide,
      alphaTest: m.alphaTest, envMapIntensity: 0.55,
    });
    if (/window|glass/i.test(m.name)) { nm.roughness = 0.25; nm.metalness = 0.3; nm.envMapIntensity = 1.0; }
    if (m.name === 'Windows' && tex === 'windows') patchWindows(nm);
    matCache[key] = nm;
  }
  return matCache[key];
}

const REC = Q.get('rec') ? new Set() : null; // ?rec=1: record every model the world touches while it is built (to split the packs)
const proto = REC ? new Proxy({}, { get(o, k) { if (typeof k === 'string' && k in o) REC.add(k); return o[k]; } }) : {};
const FIXED = [];       // name -> {parts:[{geo,mat,mtx}], bb:Box3}
const skinned = {};     // name -> gltf scene
let clips = {};
let INDEX;
// merge all parts of a model that share a material into one geometry (fewer draw calls)
const WHEEL_RE = /^(RL|FL|RR|FR)([._]\d+)?$|^(back|front)(Left|Right)|^B?whe?e?l|^W_[bf][LR]|tire|tyre|roue/i;
const isWheel = (o) => WHEEL_RE.test(o.name || '') || (o.parent && WHEEL_RE.test(o.parent.name || ''));
function mergeParts(parts) {
  const wheels = parts.filter(p => p.wheel); parts = parts.filter(p => !p.wheel);
  const byMat = new Map();
  for (const p of parts) { if (!byMat.has(p.mat)) byMat.set(p.mat, []); byMat.get(p.mat).push(p); }
  const out = [];
  for (const [mat, list] of byMat) {
    if (list.length === 1) { out.push(list[0]); continue; }
    const geos = list.map(p => {
      let g = p.geo.clone();
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (!g.index) { const n = g.attributes.position.count, idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i; g.setIndex(new THREE.BufferAttribute(idx, 1)); }
      g.morphAttributes = {};
      g.applyMatrix4(p.mtx);
      return g;
    });
    const merged = mergeGeometries(geos, false);
    if (merged) out.push({ geo: merged, mat, mtx: new THREE.Matrix4() });
    else out.push(...list);
  }
  for (const w of wheels) out.push(w);
  return out;
}
// ---- extra vehicles supplied as FBX (same City Atlas / Windows textures as the pack)
let FBX_VEH = {};
async function loadFBXVehicles() {
  try { FBX_VEH = await (await fetch(BASE + 'veh/list.json')).json(); } catch (e) { return; }
  const mgr = new THREE.LoadingManager();
  mgr.setURLModifier(u => /\.(png|jpg|tga)$/i.test(u) ? 'data:,' : u); // textures assigned below by name
  const L = new FBXLoader(mgr);
  await Promise.all(Object.entries(FBX_VEH).map(async ([name, len]) => {
    let o;
    try { o = await L.loadAsync(BASE + 'veh/' + name + '.fbx'); } catch (e) { console.warn('fbx', name, e); return; }
    o.traverse(m => {
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      const out = mats.map(mt => {
        const isWin = /window/i.test(mt.name) || (mt.map && /window/i.test(mt.map.name || ''));
        const fake = new THREE.MeshStandardMaterial({ name: isWin ? 'Windows' : 'City_Atlas', color: 0xffffff, roughness: isWin ? 0.3 : 1, metalness: isWin ? 0.6 : 0 });
        fake.userData = { tex: isWin ? 'fbx_windows' : 'fbx_atlas' };
        return sharedMat(fake);
      });
      m.material = Array.isArray(m.material) ? out : out[0];
    });
    // normalise: upright, length along Z, real size, origin 0.24 m above the wheels
    o.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(o), sz = bb.getSize(new THREE.Vector3());
    const root = new THREE.Group(); root.add(o);
    if (sz.y > sz.z * 1.2 && sz.y > sz.x * 1.2) { o.rotation.x = -Math.PI / 2; }      // Z-up export
    root.updateMatrixWorld(true); bb = new THREE.Box3().setFromObject(root); sz = bb.getSize(new THREE.Vector3());
    if (sz.x > sz.z) { root.rotation.y = Math.PI / 2; }                               // length onto Z
    const wrap = new THREE.Group(); wrap.add(root); wrap.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(wrap); sz = bb.getSize(new THREE.Vector3());
    const k = len / Math.max(sz.x, sz.z); wrap.scale.setScalar(k); wrap.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(wrap); const c = bb.getCenter(new THREE.Vector3());
    wrap.position.set(-c.x, -bb.min.y - 0.24, -c.z); if (true) { wrap.rotation.y = Math.PI; wrap.position.x *= -1; wrap.position.z *= -1; }
    wrap.updateMatrixWorld(true);
    const parts = [];
    wrap.traverse(m => {
      if (!m.isMesh) return;
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      if (mats.length === 1 || !m.geometry.groups.length) parts.push({ geo: m.geometry, mat: mats[0], mtx: m.matrixWorld.clone(), wheel: isWheel(m) });
      else for (const g of m.geometry.groups) {
        const geo = m.geometry.clone(); geo.clearGroups();
        if (geo.index) geo.setIndex(new THREE.BufferAttribute(geo.index.array.slice(g.start, g.start + g.count), 1));
        else { for (const key in geo.attributes) { const at = geo.attributes[key]; geo.setAttribute(key, new THREE.BufferAttribute(at.array.slice(g.start * at.itemSize, (g.start + g.count) * at.itemSize), at.itemSize)); } }
        parts.push({ geo, mat: mats[g.materialIndex], mtx: m.matrixWorld.clone(), wheel: isWheel(m) });
      }
    });
    proto[name] = { parts: mergeParts(parts), bb: new THREE.Box3().setFromObject(wrap), fbx: true };
  }));
}
const FBX_FLIP = {};
// ---- extra packs: Cartoon Buildings (garage, gas station, shop), Car V3.1, Carss (20 vehicles in one file)
function fbxToParts(root, tex) {
  root.traverse(m => { if (!m.isMesh) return; const ms = Array.isArray(m.material) ? m.material : [m.material];
    const out = ms.map(() => { const f = new THREE.MeshStandardMaterial({ name: 'X_' + tex, color: 0xffffff, roughness: 0.8 }); f.userData = { tex }; return sharedMat(f); });
    m.material = Array.isArray(m.material) ? out : out[0]; });
  root.updateMatrixWorld(true);
  const parts = [];
  root.traverse(m => { if (!m.isMesh) return; const ms = Array.isArray(m.material) ? m.material : [m.material];
    if (ms.length === 1 || !m.geometry.groups.length) parts.push({ geo: m.geometry, mat: ms[0], mtx: m.matrixWorld.clone(), wheel: isWheel(m) });
    else for (const g of m.geometry.groups) { const geo = m.geometry.clone(); geo.clearGroups(); if (geo.index) geo.setIndex(new THREE.BufferAttribute(geo.index.array.slice(g.start, g.start + g.count), 1)); else for (const key in geo.attributes) { const at = geo.attributes[key]; geo.setAttribute(key, new THREE.BufferAttribute(at.array.slice(g.start * at.itemSize, (g.start + g.count) * at.itemSize), at.itemSize)); } parts.push({ geo, mat: ms[g.materialIndex], mtx: m.matrixWorld.clone(), wheel: isWheel(m) }); } });
  return mergeParts(parts);
}
function normalize(obj, scale, lift, flip) {
  const wrap = new THREE.Group(); wrap.add(obj); wrap.scale.setScalar(scale); if (flip) wrap.rotation.y = Math.PI; wrap.updateMatrixWorld(true);
  const bb = new THREE.Box3().setFromObject(wrap), c = bb.getCenter(new THREE.Vector3());
  const outer = new THREE.Group(); outer.add(wrap); wrap.position.set(-c.x, -bb.min.y - lift, -c.z); outer.updateMatrixWorld(true);
  return outer;
}
async function loadExtras() {
  const mgr = new THREE.LoadingManager(); mgr.setURLModifier(u => /\.(png|jpg|tga)$/i.test(u) ? 'data:,' : u);
  const Lf = new FBXLoader(mgr);
  const get = async (f) => { try { return await Lf.loadAsync(BASE + 'x/' + f + '.fbx'); } catch (e) { console.warn('extra', f, e); return null; } };
  for (const [f, sc] of [['Garage', 0.032], ['Gas_station', 0.03], ['Station', 0.02]]) {
    const o = await get(f); if (!o) continue;
    const w = normalize(o, sc, 0, false); proto['X_' + f] = { parts: fbxToParts(w, 'x_buildings'), bb: new THREE.Box3().setFromObject(w) };
  }
  const c3 = await get('car3_new');
  if (c3) { const w = normalize(c3, 0.012, 0.24, false); proto.C_car3 = { parts: fbxToParts(w, 'x_car3'), bb: new THREE.Box3().setFromObject(w) }; }
  const cs = await get('Carss');
  if (cs) {
    cs.updateMatrixWorld(true);
    const main = cs.children.filter(c => !/^(Cylinder|Cube|Text|back|front)/.test(c.name));
    const groups = new Map(main.map(m => [m, [m]]));
    const cx = (o) => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3()).x;
    for (const c of cs.children.slice()) {
      if (main.includes(c) || /^Text/.test(c.name)) continue;
      let best = null, bd = 1e9; const x = cx(c); for (const m of main) { const d = Math.abs(cx(m) - x); if (d < bd) { bd = d; best = m; } }
      if (best && bd < 200) groups.get(best).push(c);
    }
    for (const [m, list] of groups) {
      const g = new THREE.Group(); const x0 = cx(m);
      for (const o of list) { const clone = o.clone(); clone.applyMatrix4(cs.matrixWorld); clone.position.x -= x0 * cs.scale.x; g.add(clone); }
      const w = normalize(g, 0.0088, 0.24, true);
      if (!/^(Femintine|Mascuilo)$/.test(m.name)) continue; // the other Carss cars need Models.png, missing from the packs
      proto['C_' + m.name] = { parts: fbxToParts(w, 'x_car3'), bb: new THREE.Box3().setFromObject(w) };
    }
  }
}

// packs are served gzip-compressed (pack 256 MB -> ~55 MB to download) and inflated in the browser
const GZ = typeof DecompressionStream !== 'undefined';
// persistent cache on the device (Cache Storage): packs are kept between sessions, the next launches load from the phone, not the network.
// Versioned by name: change ASSET_V when the packs change.
const ASSET_V = 'cc-assets-v3';
async function cachedFetch(url) {
  try { if (typeof caches === 'undefined') return fetch(url); const c = await caches.open(ASSET_V); const hit = await c.match(url); if (hit) return hit;
    const r = await fetch(url); if (r.ok) { try { await c.put(url, r.clone()); } catch (e) {} } return r; } catch (e) { return fetch(url); } }
(async () => { try { if (typeof caches !== 'undefined') for (const k of await caches.keys()) if (/^cc-assets-/.test(k) && k !== ASSET_V) await caches.delete(k); } catch (e) {} })();
async function fetchPack(name) {
  if (GZ) { const r = await cachedFetch(BASE + name + '.gz?' + ASSET_V); /* the version in the URL: an old service worker or cache can never hand back a previous pack under the same name */ if (r.ok) {
    // if a host already inflated it (Content-Encoding), the bytes no longer start with the gzip magic: use them as they are
    const rd = r.body.getReader(), first = await rd.read(); const gz = first.value && first.value[0] === 0x1f && first.value[1] === 0x8b;
    const s = new ReadableStream({ start(c) { if (first.value) c.enqueue(first.value); if (first.done) c.close(); }, async pull(c) { const { done, value } = await rd.read(); if (done) c.close(); else c.enqueue(value); } });
    return gz ? s.pipeThrough(new DecompressionStream('gzip')) : s; } }
  return (await fetch(BASE + name + '?' + ASSET_V)).body;
}
async function fetchPackBuf(name) { try { return await new Response(await fetchPack(name)).arrayBuffer(); } catch (e) { console.warn('gz failed, raw', name, e); return await (await fetch(BASE + name)).arrayBuffer(); } }
function floatGeo(g) { for (const k of Object.keys(g.attributes)) { const a = g.attributes[k]; if (a.isInterleavedBufferAttribute || a.array instanceof Float32Array) { if (a.isInterleavedBufferAttribute) { const f = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) f[i * a.itemSize + c] = a.getComponent ? a.getComponent(i, c) : [a.getX, a.getY, a.getZ, a.getW][c].call(a, i); g.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize)); } continue; }
  const f = new Float32Array(a.count * a.itemSize); for (let i = 0; i < a.count; i++) { f[i * a.itemSize] = a.getX(i); if (a.itemSize > 1) f[i * a.itemSize + 1] = a.getY(i); if (a.itemSize > 2) f[i * a.itemSize + 2] = a.getZ(i); if (a.itemSize > 3) f[i * a.itemSize + 3] = a.getW(i); } g.setAttribute(k, new THREE.BufferAttribute(f, a.itemSize)); } }
async function loadAll() {
  say('Chargement des modèles…');
  INDEX = await (await fetch(BASE + 'mindex.json?' + ASSET_V)).json(); // meshopt-compressed packs (≈2.5× lighter to download)
  const PP = await (await fetch(BASE + 'mpackparts.json?' + ASSET_V)).json();
  const parts = PP.parts;
  const heads = parts.map(() => 0);
  const sizes = [];
  const datas = [];
  let got = 0;
  for (let pi = 0; pi < parts.length; pi++) {
    const reader = (await fetchPack(parts[pi])).getReader(); const chunks = []; let skip = heads[pi];
    for (;;) { let { done, value } = await reader.read(); if (done) break; if (skip) { const k = Math.min(skip, value.length); value = value.subarray(k); skip -= k; if (!value.length) continue; } chunks.push(value); got += value.length; say(`Chargement des modèles… ${(got / 1e6).toFixed(0)} / ${(PP.total / 1e6).toFixed(0)} Mo`); loadProgress(got / PP.total * 60, 'Téléchargement de la ville'); }
    datas.push(...chunks);
  }
  const all = new Uint8Array(got); let o = 0; for (const c of datas) { all.set(c, o); o += c.length; } datas.length = 0;
  const buf = all.buffer;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // colour variants of a building: same shape as the family's first model, only their texture coordinates are downloaded
  let VI = null, VUV = null; try { VI = await (await fetch(BASE + 'mvindex.json?' + ASSET_V)).json(); VUV = new Float32Array(await fetchPackBuf(VI.parts[0])); } catch (e) { console.warn('variants', e); VI = null; }
  const parseVariant = async (name) => { const [base, list] = VI.index[name], [off, len] = INDEX[base]; const g = await loader.parseAsync(buf.slice(off, off + len), ''), A = g.parser.associations, L = {}; for (const [mi, pi, uo, n2] of list) L[mi + ',' + pi] = [uo, n2];
    g.scene.traverse(o => { if (!o.isMesh) return; const a = A.get(o); if (!a || a.meshes === undefined) return; const r = L[a.meshes + ',' + (a.primitives || 0)]; if (!r) return; o.geometry = o.geometry.clone(); o.geometry.setAttribute('uv', new THREE.BufferAttribute(VUV.slice(r[0] / 4, r[0] / 4 + r[1]), 2)); }); return g; };
  const names = VI && VI.order ? VI.order.filter(n => INDEX[n] || VI.index[n]) : Object.keys(INDEX).concat(VI ? Object.keys(VI.index) : []); // same order as before the split: the city is generated identically
  let n = 0;
  await Promise.all(names.map(async (name) => {
    const [off, len] = INDEX[name] || [];
    const g = await Promise.race([INDEX[name] ? loader.parseAsync(buf.slice(off, off + len), '') : parseVariant(name), new Promise((_, rj) => setTimeout(() => rj(new Error('timeout ' + name)), 4000))]); // one stuck model never blocks the door
    n++; if (n % 20 === 0) { say(`Préparation ${n}/${names.length}`); loadProgress(60 + n / names.length * 25, 'Préparation des modèles'); }
    if (name === 'Characters_1_Animations') { for (const c of g.animations) clips[c.name] = c; return; }
    if (name.startsWith('Character_') || name.startsWith('PoliceMan')) {
      g.scene.traverse(o => { if (o.isMesh) { o.material = sharedMat(o.material); o.castShadow = true; o.frustumCulled = false; } });
      skinned[name] = g.scene; return;
    }
    g.scene.traverse(o => { if (o.isMesh) floatGeo(o.geometry); }); // quantized attributes back to plain floats: merging and the rest of the game stay unchanged
    g.scene.updateMatrixWorld(true);
    { const b0 = new THREE.Box3().setFromObject(g.scene);
      if (b0.min.y < -0.5 && b0.max.z < 0.05 && !/^Cloud/.test(name)) { // exported lying down (Z-up): stand it up
        const root = new THREE.Group(); root.add(g.scene); g.scene.rotation.x = Math.PI / 2; g.scene = root; g.scene.updateMatrixWorld(true);
        const b1 = new THREE.Box3().setFromObject(g.scene); g.scene.children[0].position.y -= b1.min.y; g.scene.updateMatrixWorld(true);
        FIXED.push(name);
      } }
    const parts = [];
    g.scene.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (mats.length === 1) parts.push({ geo: o.geometry, mat: sharedMat(mats[0]), mtx: o.matrixWorld.clone(), wheel: isWheel(o) });
      else {
        for (const grp of o.geometry.groups) {
          const geo = o.geometry.clone(); geo.clearGroups();
          const idx = geo.index.array.slice(grp.start, grp.start + grp.count);
          geo.setIndex(new THREE.BufferAttribute(idx, 1));
          parts.push({ geo, mat: sharedMat(mats[grp.materialIndex]), mtx: o.matrixWorld.clone(), wheel: isWheel(o) });
        }
      }
    });
    let bb = new THREE.Box3().setFromObject(g.scene);
    if (/^Building_2_3(_[A-Z])?$/.test(name) && !window.NO23) { // this model is exported lying on its side (roof toward -Z): stand it up, base on the ground
      const R = new THREE.Matrix4().makeRotationX(Math.PI / 2); for (const p of parts) p.mtx.premultiply(R); bb = new THREE.Box3();
      const v = new THREE.Vector3(); for (const p of parts) { const pos = p.geo.attributes.position; for (let i = 0; i < pos.count; i++) bb.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(p.mtx)); }
      const T = new THREE.Matrix4().makeTranslation(0, -bb.min.y, 0); for (const p of parts) p.mtx.premultiply(T); bb.translate(new THREE.Vector3(0, -bb.min.y, 0)); }
    proto[name] = { parts: mergeParts(parts), bb };
  }));
  { const done = Object.keys(proto), order = names.filter(n => proto[n]), rest = done.filter(n => !order.includes(n)), tmp = {}; for (const k of done) { tmp[k] = proto[k]; delete proto[k]; } for (const k of order.concat(rest)) proto[k] = tmp[k]; } { const d2 = Object.keys(skinned), o2 = names.filter(n => skinned[n]), t2 = {}; for (const k of d2) { t2[k] = skinned[k]; delete skinned[k]; } for (const k of o2.concat(d2.filter(n => !o2.includes(n)))) skinned[k] = t2[k]; } // models in pack order, whatever order they finished loading in: the city is generated the same every time
}

// ---------------------------------------------------------------- instancing
const CHUNK = 400;
const buckets = new Map(); // key -> {name, mats:[]}
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
const PUTLOG = [];
const VARF = [[/^Tree_A_\d$/, /^Tree_[A-F]_\d_?$/], [/^Bush_1_A_\d$/, /^Bush_1_[ABC]_\d$/], [/^Bush_2_A_\d$/, /^Bush_2_[AB]_\d$/], [/^Flowers_\d_A$/, /^Flowers?_\d_[A-G]$/], [/^Grass_A_1$/, /^Grass_[A-E]_\d_?$/], [/^Pebles_1_A_1$/, /^Pebles_1_[A-E]_\d_?$/], [/^Rock_\d_A$/, /^Rock(Formation)?_\d(_A)?$/], [/^Plant_\d_A_1$/, /^Plant_\d_[ABC]_\d$/], [/^PlantPot_1_A$/, /^PlantPot_\d_[A-F]$/], [/^BushPot_1_A$/, /^BushPot_1_[A-E]$/],
  [/^Bench_4_A$/, /^Bench_4_[A-D]$/], [/^Bench_2_A$/, /^Bench_[23]_[AB]$/], [/^PostBox_\d_A$/, /^PostBox_\d_[A-F]$/], [/^Trashbin_1_A$/, /^Trashbin_1_[A-D]$/], [/^Kiosk_1_A$/, /^Kiosk_1_[A-E]$/], [/^FoodCart_1_A$/, /^FoodCart_1_[A-E]$/], [/^Parasol_1_A$/, /^Parasol_1_[A-F]$/], [/^Table_1_A$/, /^Table_1_[A-D]$/], [/^Chair_1_A$/, /^Chair_1_[A-G]$/], [/^Cone_1$/, /^Cone_[12]$/], [/^Barier_4_A$/, /^Barier_4_[A-E]$/], [/^StreetLamp_3_A$/, /^StreetLamp_3_[A-D]$/],
  [/^GasTank_\d_A$/, /^GasTank_\d_[A-H]$/], [/^Building_Factory_(\d)_A$/, null], [/^Basketball_Court_1$/, /^Basketball_Court_\d$/], [/^Basketball_Stand_A$/, /^Basketball_Stand_[A-F]$/], [/^Base_Basket_A$/, /^Base_Basket_[A-D]$/], [/^Lamp_Court_1_A$/, /^Lamp_Court_1_[A-G]$/], [/^Bilboard_2_A$/, /^Bilboard_[12]_[A-C]$/], [/^PizzaSign_1_A$/, /^PizzaSign_\d_[AB]$/], [/^BurgerSign_1$/, /^BurgerSign_(1|\d_[A-D])$/], [/^Fountain_1_A$/, /^Fountain_1_[AB]$/],
  [/^Bollards_1_A$/, /^Bollards_1_[A-D]$/], [/^WallFence_(\d)_1_A$/, null], [/^RoofProp_5_A$/, /^RoofProp_5_[A-E]$/], [/^FlowerPot_5_1_A$/, /^FlowerPot_5_1_[A-G]$/], [/^ChimneyPowerPlant_\d_A$/, null]]; // + colour variants from the user's 'Other' pack
const VARC = {};
function variantOf(name, x, z) {
  if (name in VARC && !VARC[name]) return name;
  if (!(name in VARC)) { VARC[name] = null; for (const [a, b] of VARF) if (a.test(name)) { const re = b || new RegExp('^' + name.replace(/_A$/, '_[A-D]') + '$'); if (!proto[name].bb) { VARC[name] = null; return name; } const s0 = proto[name].bb.getSize(new THREE.Vector3()), free = /^(Bush|Flower|Grass|Pebles|Plant)/.test(name); VARC[name] = Object.keys(proto).filter(n => { if (!re.test(n) || !proto[n].bb) return false; if (free) return true; const s = proto[n].bb.getSize(new THREE.Vector3()); return Math.abs(s.x - s0.x) < 0.25 * s0.x + 0.1 && Math.abs(s.z - s0.z) < 0.25 * s0.z + 0.1 && Math.abs(s.y - s0.y) < 0.35 * s0.y + 0.1; }).sort(); break; } if (!VARC[name] || VARC[name].length < 2) { VARC[name] = null; return name; } }
  const L = VARC[name], h = Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1; return L[Math.floor(h * L.length)];
}
// seat of a bench model: the side opposite the backrest, the height of the seat plank (measured on the mesh)
const SEATC = {};
function benchSeat(name, x, z, rot) {
  let s = SEATC[name];
  if (!s) { const P = proto[name], v = new THREE.Vector3(); let bx = 0, bn = 0, sy = 0; const long = P.bb.max.z - P.bb.min.z > P.bb.max.x - P.bb.min.x;
    for (const p of P.parts) { const pos = p.geo.attributes.position; for (let i = 0; i < pos.count; i += 3) { v.fromBufferAttribute(pos, i).applyMatrix4(p.mtx); const a = long ? v.x : v.z; if (v.y > 0.62) { bx += a; bn++; } else if (v.y < 0.6) sy = Math.max(sy, v.y); } }
    const y = Math.min(0.55, Math.max(0.35, sy));
    // picnic table (table top in the middle, a plank on each side): sit on one plank, facing the table
    let side = 0; if (bn && Math.abs(bx / bn) < 0.2) { const as = []; for (const p of P.parts) { const pos = p.geo.attributes.position; for (let i = 0; i < pos.count; i += 3) { v.fromBufferAttribute(pos, i).applyMatrix4(p.mtx); if (v.y > y - 0.07 && v.y < y + 0.02) as.push(Math.abs(long ? v.x : v.z)); } } as.sort((a, b) => a - b); const med = as[as.length >> 1] || 0; if (med > 0.25) side = med; }
    const back = side ? 1 : bn ? Math.sign(bx / bn) || 1 : -1; // backrest side along the short axis
    s = SEATC[name] = { long, back, y, side }; }
  const c = Math.cos(rot), sn = Math.sin(rot);
  // local facing: away from the backrest along the short axis
  const lx = s.long ? -s.back : 0, lz = s.long ? 0 : -s.back, wx = lx * c + lz * sn, wz = -lx * sn + lz * c;
  if (s.side) return { x: x - wx * s.side, z: z - wz * s.side, y: s.y, rot: Math.atan2(wx, wz) }; // on the far plank, facing the table
  return { x: x + wx * 0.02, z: z + wz * 0.02, y: s.y, rot: Math.atan2(wx, wz) };
}
// ---- one reserved model per building type (the player recognises the building by its look)
const DESIG = { pub: 'Building_17_2', mairie: 'Building_14', police: 'Building_26', hospital: 'Building_23', banque: 'Building_27', finance: 'Building_17_3', assurance: 'Building_7_1', emploi: 'Building_9_1', immobilier: 'Building_6', bureaux: 'Building_11_5', supermarche: 'Building_16_1', epicerie: 'Building_25_4', pharmacie: 'Building_12', meubles: 'Building_22_1', cafe: 'Building_19_3', resto: 'Building_13', hotel: 'Building_15', jouets: 'Building_10', concession: 'Building_16_2', taxi: 'Building_24', fire: 'Building_Factory_2', warehouse: 'Building_Factory_1', delivery: 'Building_Factory_3', usine: 'Building_Factory_4', fleuriste: 'Building_19_1' };
const modelBase = (n) => n.replace(/(_[A-Z])_\d+$/, '$1').replace(/_[A-Z]{1,2}$/, '');
const DESIG_SET = new Set(Object.values(DESIG));
// the reserved model, always in the same colour (first variant), never recoloured by variantOf
const DESIG_ALT = { }; // storefront models of the user's pack used when the main one is too big for the lot
function desigModel(kind) { const b = DESIG[kind]; if (!b) return null; if (proto[b + '_A']) return b + '_A'; if (proto[b]) return b; return Object.keys(proto).sort().find(n => modelBase(n) === b) || null; }
const PUTREC = [], NOGREEN = [];
// street furniture registry (main city, ground level): nothing is ever placed inside another object
const SPROP = /^(Tree_|Lights_|StreetLamp|Lamp_Court|Trashbin|BinB|BinG|Hydrant|Bench_|PlantPot|BushPot|FlowerPot|BusStop|Kiosk|FoodCart|PostBox|NewspaperH|Parkomat|BikePlace|Bilboard|SignHolder|RoadSign|Sign_|Cone_|Bollard|Fountain|Mailbox|Bush_)/, SPOLE = /^(Tree_|Lights_|StreetLamp|Lamp_Court|RoadSign|Sign_)/;
const SREG = new Map(); const sregK = (x, z) => Math.floor(x / 6) + ',' + Math.floor(z / 6);
function sFoot(name, x, z, rot, sc) { if (SPOLE.test(name)) return [x - 0.3, z - 0.3, x + 0.3, z + 0.3]; const b = proto[name].bb, c = Math.cos(rot), s = Math.sin(rot); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
  for (const [bx, bz] of [[b.min.x, b.min.z], [b.max.x, b.min.z], [b.min.x, b.max.z], [b.max.x, b.max.z]]) { const px = x + (bx * c + bz * s) * sc, pz = z + (-bx * s + bz * c) * sc; x0 = Math.min(x0, px); x1 = Math.max(x1, px); z0 = Math.min(z0, pz); z1 = Math.max(z1, pz); } return [x0, z0, x1, z1]; }
function sHits(f) { const out = []; const a = Math.floor(f[0] / 6) - 1, b = Math.floor(f[2] / 6) + 1, c = Math.floor(f[1] / 6) - 1, d = Math.floor(f[3] / 6) + 1; for (let i = a; i <= b; i++) for (let j = c; j <= d; j++) for (const e of SREG.get(i + ',' + j) || []) if (!e.gone && Math.min(f[2], e.f[2]) - Math.max(f[0], e.f[0]) > 0.05 && Math.min(f[3], e.f[3]) - Math.max(f[1], e.f[1]) > 0.05) out.push(e); return out; }
function put(name, x, y, z, rot = 0, sc = 1, sy) {
  if (!proto[name]) { console.warn('missing', name); return; }
  let sfoot = null; if (!put._raw) name = variantOf(name, x, z); /* footprint of the variant actually placed */
  if (SPROP.test(name) && (y === 0 || y < 3) && Math.abs(x) < HALF + 14 && Math.abs(z) < HALF + 14 && !put._raw) { sfoot = sFoot(name, x, z, rot, sc); const hit = sHits(sfoot);
    if (hit.length) { if (SPOLE.test(name) && hit.every(e => !SPOLE.test(e.n))) { for (const e of hit) { e.gone = true; if (e.h) hideInstance(e.h); } } else { put.skipped = (put.skipped || 0) + 1; return; } } }
  if (y === 0 && TERRAIN.ready) y = worldH(x, z); // countryside props sit on the relief (0 wherever the ground is kept flat)
  if (/^(Tree|Bush|Bench)/.test(name) && y < 2.5 && NOGREEN.some(r => x > r[0] && x < r[2] && z > r[1] && z < r[3])) return; // fenced truck yards stay clear
  if (name === 'Parkomat') parkomats.push({ x, z });
  PUTLOG.push([name, x, y, z, rot, sc, put._sz || 0]); const rec = { log: PUTLOG.length - 1, key: null, idx: -1 }; PUTREC.push(rec);
  if (/^Basketball_Stand_/.test(name)) hoops.push({ x, z });
  if (/^Bench/.test(name) && y < 2.5) { const s = benchSeat(name, x, z, rot || 0); benchSpots.push({ x: s.x, z: s.z, y: s.y, rot: s.rot, used: false }); }
  const inst = put._inst || ((Math.abs(x) > HALF + 20 || Math.abs(z) > HALF + 20) && /^(N_|FN_|RoadBarier|RW_|KF_|D_|Tree_|Bush_|Rock|Grass|Flower)/.test(name)); // outside the main city, repeated nature / fences / rails are instanced (one geometry on the GPU)
  const CK = inst ? 160 : CHUNK, key = name + '@' + Math.floor(x / CK) + ',' + Math.floor(z / CK) + (inst ? 'i' : '');
  let b = buckets.get(key); if (!b) { b = { name, mats: [] }; buckets.set(key, b); } if (inst) b.inst = true;
  _q.setFromAxisAngle(_up, rot); _s.set(sc, sy ?? sc, sc * (put._sz || 1)); /* put._sz: stretch along the tile's length (road tiles in bends) */ _p.set(x, y, z);
  b.mats.push(new THREE.Matrix4().compose(_p, _q, _s)); rec.key = key; rec.idx = b.mats.length - 1;
  if (sfoot) { const e = { n: name, f: sfoot, h: { key, idx: b.mats.length - 1 } }; const k = sregK(sfoot[0], sfoot[1]); (SREG.get(k) || SREG.set(k, []).get(k)).push(e); }
  if (y < 2.5 && PROP_COL.test(name)) propCollider(name, x, z, rot, sc);
  if (/^(Lights_5|Lamp_Court|StreetLamp)/.test(name)) registerLamp(name, x, y, z, rot, sc);
  if (y < 2.5 && /^Bench_\d_[A-E](_1)?$/.test(name)) { const s = benchSeat(name, x, z, rot || 0); benches.push({ x: s.x, z: s.z, rot: s.rot, y: s.y }); }
  return { key, idx: b.mats.length - 1 };
}
const HIDDEN = new Set(); // hidden merged instances, re-applied when a streamed chunk is (re)built
function zeroRange(me, vo, vc) { const p = me.geometry.attributes.position; for (let i = vo; i < vo + vc; i++) p.setXYZ(i, 0, -50, 0); p.needsUpdate = true; }
function hideInstance(h) {
  HIDDEN.add(h.key + '#' + h.idx); { const b0 = buckets.get(h.key); if (b0 && b0.mats[h.idx] && !b0.merged) b0.mats[h.idx] = new THREE.Matrix4().makeScale(0, 0, 0); } /* not merged yet: the merge skips it */ if (h.key + '#' + h.idx in LAZYHK) return;
  const r = MRANGE[h.key + '#' + h.idx]; if (r) { for (const [me, vo, vc] of r) { const p = me.geometry.attributes.position; for (let i = vo; i < vo + vc; i++) p.setXYZ(i, 0, -50, 0); p.needsUpdate = true; } return; }
  const b = buckets.get(h.key); if (!b || !b.meshes) return;
  _m.makeScale(0, 0, 0);
  for (const im of b.meshes) { im.setMatrixAt(h.idx, _m); im.instanceMatrix.needsUpdate = true; }
}
// parked cars: instanced for speed, turned into a drivable object when the player takes one
const parkedSpots = [];
function parkCar(name, x, z, rot, y = SW + 0.24) {
  const h = put(name, x, y, z, rot);
  if (h) parkedSpots.push({ name, x, z, rot, h });
}
const PROP_COL = /^(Tree_[A-F]|Lights_|StreetLamp|Lamp_Court|Trashbin|BinB|BinG|Hydrant|Bench_[1-4]_[A-D]$|Bilboard_2|SignHolder_1_|PlantPot|BushPot|BusStop|Kiosk|FoodCart|PostBox|NewspaperH|Parkomat|Fountain|Mayor_Statue|RockFormation|Fence_1_A|Barier_1_1|Container|GasTank|Crane|ConcrateTruck|SandHill|Generator|RubbleContainer|ForkLift|Basketball_Stand|SignHolder_4|Bollards|PlantPot|FlowerPot|Scaffolding|ChimneyPowerPlant|Pallet|Barrel|WoodStock|PipesBulk|BikePlace|Cone_1)/;
const propCols = [], camCols = [];
function propCollider(name, x, z, rot, sc) {
  if (/^(Tree_[A-F]|Lights_|StreetLamp|Lamp_Court|Parkomat|Hydrant|Cone_1)/.test(name)) {
    const r = /^Tree_[A-F]/.test(name) ? 0.32 * sc : 0.22;
    propCols.push([x - r, z - r, x + r, z + r]);
    if (/^Tree_[A-F]/.test(name) && name !== 'Tree_A_8') camCols.push({ x, z, r: 1.7 * sc, y0: 1.6 * sc, y1: 6.5 * sc });
    return;
  }
  if (name === 'SignHolder_4_A') { // two legs of the gantry
    const c = Math.cos(rot), s = Math.sin(rot);
    for (const lz of [-4.4, 4.4]) { const lx = 0.4; const wx = x + lx * c + lz * s, wz = z - lx * s + lz * c; propCols.push([wx - 0.3, wz - 0.3, wx + 0.3, wz + 0.3]); }
    return;
  }
  // other props: collision cut from the real shape at body height (0.25 m grid) instead of the whole box (arms, roofs, overhangs stay walkable)
  const cells = proto[name] && solidCells(name, 0.25, [0.15, 1.7], Math.round(sc * 10) / 10 || 1);
  if (cells && cells.length < 400) { const c = Math.cos(rot), s = Math.sin(rot);
    for (const [a, b, A, B] of cells) { const xs = [], zs = []; for (const [lx, lz] of [[a, b], [A, b], [a, B], [A, B]]) { xs.push(x + (lx * c + lz * s) * sc); zs.push(z + (-lx * s + lz * c) * sc); } propCols.push([Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)]); }
    return; }
  const f = footprint(name, rot);
  propCols.push([x + f.minx * sc, z + f.minz * sc, x + f.maxx * sc, z + f.maxz * sc]);
}
// rotated footprint helpers

// ---- SAFETY: no building may stand on its side. Checked once per model before it is placed:
// windows (glass) must face sideways; if most glass faces up/down the model is lying -> stood up automatically.
const UPRIGHT = new Map(), UPFIX = [], UPSTAT = [];
const isBuildingModel = (n) => /^(Building|House|Shop|Store|Tower|Office|Hotel|Skyscraper|Market|Mall|Hospital|Police|Fire|School|Bank|Garage|Gas|Station)/i.test(n) && !/Sign|Roof|Door|Window/.test(n);
function glassAxes(parts) {
  const acc = { y: 0, x: 0, z: 0 }; const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  for (const p of parts) {
    if (!/window|glass/i.test(p.mat.name || '')) continue;
    const pos = p.geo.attributes.position, idx = p.geo.index, cnt = idx ? idx.count : pos.count;
    for (let i = 0; i < cnt; i += 3) {
      const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(p.mtx); b.fromBufferAttribute(pos, i1).applyMatrix4(p.mtx); c.fromBufferAttribute(pos, i2).applyMatrix4(p.mtx);
      n.crossVectors(b.sub(a), c.sub(a)); const ar = n.length() / 2; if (ar < 1e-6) continue; n.normalize();
      const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
      if (ay >= ax && ay >= az) acc.y += ar; else if (ax >= az) acc.x += ar; else acc.z += ar;
    }
  }
  return acc;
}
function ensureUpright(name) {
  if (UPRIGHT.has(name)) return; UPRIGHT.set(name, true);
  const P = proto[name]; if (!P || !isBuildingModel(name)) return;
  const g = glassAxes(P.parts); const side = g.x + g.z;
  const sz = P.bb.getSize(new THREE.Vector3()); UPSTAT.push([name, +(g.y / Math.max(0.01, side)).toFixed(2), +sz.x.toFixed(1), +sz.y.toFixed(1), +sz.z.toFixed(1)]);
  if (g.y <= side * 1.2 || g.y < 0.5) return; // windows already on the walls (glass roofs such as Building_16_2 stay as they are)
  // lying: the window normals point up -> rotate so they become horizontal; try the 4 quarter turns, keep the best
  let best = null, bestSide = -1;
  for (const R of [new THREE.Matrix4().makeRotationX(Math.PI / 2), new THREE.Matrix4().makeRotationX(-Math.PI / 2), new THREE.Matrix4().makeRotationZ(Math.PI / 2), new THREE.Matrix4().makeRotationZ(-Math.PI / 2)]) {
    const parts = P.parts.map(p => ({ ...p, mtx: R.clone().multiply(p.mtx) })); const a = glassAxes(parts);
    // prefer the orientation whose glass is sideways and whose lowest point sits on the ground (no glass facing down)
    if (a.x + a.z > bestSide) { bestSide = a.x + a.z; best = parts; }
  }
  const box = new THREE.Box3(), v = new THREE.Vector3();
  for (const p of best) { p.geo.computeBoundingBox(); const b = p.geo.boundingBox; for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) box.expandByPoint(v.set(x, y, z).applyMatrix4(p.mtx)); }
  const T = new THREE.Matrix4().makeTranslation(-(box.min.x + box.max.x) / 2 + (P.bb.min.x + P.bb.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2 + (P.bb.min.z + P.bb.max.z) / 2);
  for (const p of best) p.mtx = T.clone().multiply(p.mtx);
  box.applyMatrix4(T); P.parts = best; P.bb = box; UPFIX.push(name);
}
function footprint(name, rot) {
  ensureUpright(name);
  const bb = proto[name].bb;
  const c = Math.round(Math.cos(rot)), s = Math.round(Math.sin(rot));
  const xs = [], zs = [];
  for (const x of [bb.min.x, bb.max.x]) for (const z of [bb.min.z, bb.max.z]) { xs.push(x * c + z * s); zs.push(-x * s + z * c); }
  return { minx: Math.min(...xs), maxx: Math.max(...xs), minz: Math.min(...zs), maxz: Math.max(...zs), h: bb.max.y };
}
// place so the rotated bbox's min corner lands at (x0,z0)
const extraCols = [];
const SOLID = /Factory|GasTank|ChimneyPowerPlant|Fundaments|Kiosk_|Building_22|Building_23/;
function putAt(name, x0, z0, y, rot) { const f = footprint(name, rot); put(name, x0 - f.minx, y, z0 - f.minz, rot); if (SOLID.test(name)) extraCols.push([x0, z0, x0 + f.maxx - f.minx, z0 + f.maxz - f.minz]); return f; }
// place so the rotated bbox is centred on (cx,cz)
function putC(name, cx, cz, y, rot, sc = 1) { const f = footprint(name, rot); put(name, cx - (f.minx + f.maxx) / 2 * sc, y, cz - (f.minz + f.maxz) / 2 * sc, rot, sc); if (SOLID.test(name)) { const hw = (f.maxx - f.minx) / 2 * sc, hd = (f.maxz - f.minz) / 2 * sc; extraCols.push([cx - hw, cz - hd, cx + hw, cz + hd]); } return f; }


// keep doorways free: small street furniture standing in front of an entrance is dropped (with its collider and lamp light)
const DOORWAY_PROP = /^(Tree_[A-F]|Trashbag|SignHolder_1_|PlantPot|BushPot|StreetLamp|Lamp_Court|Lights_5|Trashbin|BinB|BinG|Hydrant|Bench_|PostBox|NewspaperH|Parkomat|Cone_|Bollard|FoodCart|Bush)/;
let DOORWAY_CLEARED = 0;
// small spatial hash: neighbours of a point without scanning every door / pole / tree of the map
function pointGrid(cell) { const m = new Map(), K = (i, j) => i * 100003 + j; return { add(x, z, v) { const k = K(Math.floor(x / cell), Math.floor(z / cell)); let l = m.get(k); if (!l) m.set(k, l = []); l.push(v); },
  some(x, z, fn) { const i = Math.floor(x / cell), j = Math.floor(z / cell); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { const l = m.get(K(i + a, j + b)); if (l) for (const v of l) if (fn(v)) return true; } return false; } }; }
function clearDoorways() {
  const DG = pointGrid(8); for (const d of doors) DG.add(d.x, d.z, d);
  const near = (x, z) => DG.some(x, z, d => { const dx = x - d.x, dz = z - d.z; const along = dx * d.out[1] - dz * d.out[0], out = dx * d.out[0] + dz * d.out[1]; return Math.abs(along) < 1.6 && out > -1.2 && out < 3.2; });
  const v = new THREE.Vector3();
  for (const b of buckets.values()) {
    if (!DOORWAY_PROP.test(b.name)) continue;
    const inYard = (x, z) => /^Tree_[A-F]/.test(b.name) && (jobLots.some(l => Math.abs(x - l.cx) < 18.5 && Math.abs(z - l.cz) < 18.5) || NOGREEN.some(r => x > r[0] && x < r[2] && z > r[1] && z < r[3]));
    const before = b.mats.length; b.mats = b.mats.filter(mt => { v.setFromMatrixPosition(mt); return v.y > 2.5 || (!near(v.x, v.z) && !inYard(v.x, v.z)); }); DOORWAY_CLEARED += before - b.mats.length;
  }
  for (let i = propCols.length - 1; i >= 0; i--) { const c = propCols[i]; const cx = (c[0] + c[2]) / 2, cz = (c[1] + c[3]) / 2; if (c[2] - c[0] < 1.2 && jobLots.some(l => Math.abs(cx - l.cx) < 18.5 && Math.abs(cz - l.cz) < 18.5) && Math.abs(c[2] - c[0] - 0.64) < 0.2) { propCols.splice(i, 1); continue; } if (c[2] - c[0] < 1.2 && near((c[0] + c[2]) / 2, (c[1] + c[3]) / 2)) propCols.splice(i, 1); }
  { const poles = []; for (const b of buckets.values()) if (/^(StreetLamp|Lamp_Court|Lights_|Parkomat|Sign|BusStop|RoadSign|Pole)/.test(b.name)) for (const mt of b.mats) { v.setFromMatrixPosition(mt); poles.push([v.x, v.z]); }
    const PG = pointGrid(4); for (const p of poles) PG.add(p[0], p[1], p);
    { // trees must never stand on a road / lane: remove any tree whose trunk is on the carriageway or its kerb
      const onRoad = (x, z) => { if (Math.abs(x) > HALF + 4 || Math.abs(z) > HALF + 4) return false; for (let k = 0; k <= N; k++) { if (Math.abs(x - lineX(k)) < ROAD / 2 + 0.6 || Math.abs(z - lineX(k)) < ROAD / 2 + 0.6) return true; } return false; };
      let rm = 0; const gone = []; for (const b of buckets.values()) if (/^(Tree|Bush)/.test(b.name)) { const n0 = b.mats.length; b.mats = b.mats.filter(mt => { v.setFromMatrixPosition(mt); const bad = onRoad(v.x, v.z); if (bad) gone.push([v.x, v.z]); return !bad; }); rm += n0 - b.mats.length; }
      const GG = pointGrid(2); for (const g of gone) GG.add(g[0], g[1], g); const hit = (c) => GG.some((c[0] + c[2]) / 2, (c[1] + c[3]) / 2, ([x, z]) => Math.abs((c[0] + c[2]) / 2 - x) < 0.2 && Math.abs((c[1] + c[3]) / 2 - z) < 0.2); for (let i = propCols.length - 1; i >= 0; i--) if (hit(propCols[i])) propCols.splice(i, 1); for (let i = camCols.length - 1; i >= 0; i--) if (GG.some(camCols[i].x, camCols[i].z, ([x, z]) => Math.abs(camCols[i].x - x) < 0.2 && Math.abs(camCols[i].z - z) < 0.2)) camCols.splice(i, 1);
      console.log('TREES on road removed ' + rm); }
    for (const b of buckets.values()) if (/^Tree/.test(b.name)) { const n0 = b.mats.length; b.mats = b.mats.filter(mt => { v.setFromMatrixPosition(mt); return !PG.some(v.x, v.z, ([x, z]) => Math.hypot(x - v.x, z - v.z) < 2.2); }); DOORWAY_CLEARED += n0 - b.mats.length; } }
  for (let i = lampHeads.length - 1; i >= 0; i--) if (near(lampHeads[i].x, lampHeads[i].z)) lampHeads.splice(i, 1);
}
// ---- static city merged per 112 m chunk and per material: a handful of draw calls per chunk instead of one per model,
// chunks beyond the view radius are not drawn at all (the city is streamed around the player)
const CHUNKS = [], MRANGE = {}, LAZYHK = {}; const MCH = 112;
const LAZY = [], LAZY_ON = !Q.get('nolazy') && (QUAL === 'bas' || QUAL === 'moyen'); let lazyMem = 0;
let lazyAt = null;
function updateLazy(cx, cz, R, RS) { // build at most 3 chunks per pass, nearest first; after a jump (spawn, door, taxi, flight) everything in view at once
  let built = 0; const want = []; const jump = !lazyAt || Math.hypot(cx - lazyAt[0], cz - lazyAt[1]) > 60, near0 = 70; lazyAt = [cx, cz];
  for (const L of LAZY) { const d = Math.hypot(L.sph.center.x - cx, L.sph.center.z - cz) - L.sph.radius, lim = L.small ? RS : R;
    if (d < lim + 40) { if (!L.me) want.push([d, L]); else L.me.visible = d < lim; }
    else if (L.me && d > lim + (MOBILE ? 120 : 700)) { scene.remove(L.me); L.me.geometry.dispose(); lazyMem -= L.n; L.me = null; } else if (L.me) L.me.visible = false; }
  want.sort((a, b) => a[0] - b[0]);
  for (const [d, L] of want) { if (built >= ((WORLD_READY || window.LIVELOD) ? (jump ? 1e9 : 3) : 1e9) && d > 0 && !(jump && d < near0)) break; if (jump && (WORLD_READY || window.LIVELOD) && d >= near0 && built >= 3) break; /* after a jump: what is next to the player at once, the rest progressively */ const g = mergeStatic(L.items); const me = new THREE.Mesh(g, L.mat); for (const it of L.items) if (it.hk && HIDDEN.has(it.hk)) zeroRange(me, it.vo, it.vc); if (L.small) me.userData.small = 1; me.castShadow = L.cast; me.receiveShadow = true; me.matrixAutoUpdate = false; me.updateMatrix(); me.visible = d < (L.small ? RS : R); scene.add(me); L.me = me; L.n = g.attributes.position.count; lazyMem += L.n; built++; } }
function mergeStatic(items) { // items: [{ geo, m }] -> one indexed geometry (position, normal, uv)
  let nv = 0, ni = 0; for (const it of items) { nv += it.geo.attributes.position.count; ni += it.geo.index ? it.geo.index.count : it.geo.attributes.position.count; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2), I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let vo = 0, io = 0; const nm = new THREE.Matrix3(), v = new THREE.Vector3();
  for (const it of items) { const { geo, m } = it;
    const p = geo.attributes.position, n = geo.attributes.normal, u = geo.attributes.uv, c = p.count; nm.getNormalMatrix(m); it.vo = vo; it.vc = c;
    for (let i = 0; i < c; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(m); P[(vo + i) * 3] = v.x; P[(vo + i) * 3 + 1] = v.y; P[(vo + i) * 3 + 2] = v.z;
      if (n) { v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); N[(vo + i) * 3] = v.x; N[(vo + i) * 3 + 1] = v.y; N[(vo + i) * 3 + 2] = v.z; } else N[(vo + i) * 3 + 1] = 1;
      if (u) { U[(vo + i) * 2] = u.getX(i); U[(vo + i) * 2 + 1] = u.getY(i); }
    }
    if (geo.index) { const ix = geo.index; for (let i = 0; i < ix.count; i++) I[io + i] = ix.getX(i) + vo; io += ix.count; } else { for (let i = 0; i < c; i++) I[io + i] = vo + i; io += c; }
    vo += c;
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(U, 2)); g.setIndex(new THREE.BufferAttribute(I, 1));
  g.computeBoundingSphere(); g.computeBoundingBox(); return g;
}
function buildInstances() {
  let draws = 0; const keep = new Set(parkedSpots.map(s => s.h.key)), groups = new Map(), mw = new THREE.Matrix4(), tp = new THREE.Vector3();
  if (!Q.get('nomerge')) for (const [key, b] of buckets) {
    if (b.mats.length === 0 || b.inst) continue; const parked = keep.has(key);
    const cast = !/Tile|Road|Grass|Base_Basket|Court|Kerb|Pebles|ParkRoad/.test(b.name);
    const bs = proto[b.name].bb.getSize(tp), small = parked || /^StreetTile/.test(b.name) || (bs.y < 1.6 && Math.max(bs.x, bs.z) < 2.2 && !/Tile|Road|Kerb|ParkRoad|Grass/.test(b.name)); // paving tiles: the block slab under them looks the same from afar // detail props: drawn only near the player
    for (const part of proto[b.name].parts) for (let bi = 0; bi < b.mats.length; bi++) { const bm = b.mats[bi];
      tp.setFromMatrixPosition(bm); if (bm.elements[0] === 0 && bm.elements[5] === 0) continue; // hidden instance
      mw.multiplyMatrices(bm, part.mtx);
      const S = small ? 56 : MCH, gk = Math.floor((tp.x + HALF + 400) / S) + ',' + Math.floor((tp.z + HALF + 400) / S) + '|' + part.mat.uuid + '|' + (cast ? 1 : 0) + (small ? 's' : '');
      let g = groups.get(gk); if (!g) groups.set(gk, g = { mat: part.mat, cast, small, items: [] }); g.items.push({ geo: part.geo, m: mw.clone(), hk: parked ? key + '#' + bi : null });
    }
    b.merged = true; (window.MSTAT = window.MSTAT || {})[b.name] = (window.MSTAT[b.name] || 0) + b.mats.length * proto[b.name].parts.reduce((s, p) => s + p.geo.attributes.position.count, 0);
  }
  console.log('PROF inst-group ' + Math.round(performance.now()));
  if (window.MSTAT) { const top = Object.entries(window.MSTAT).sort((a, b) => b[1] - a[1]).slice(0, 40); let S = 0; for (const v of Object.values(window.MSTAT)) S += v; console.log('MSUM ' + (S / 1e6).toFixed(1)); for (let i = 0; i < top.length; i += 10) console.log('MTOP ' + top.slice(i, i + 10).map(([k, v]) => k + '=' + (v / 1e6).toFixed(2)).join(' ')); }
  for (const g of groups.values()) {
    for (let s = 0; s < g.items.length;) { // keep each merged mesh under ~1M vertices
      let nv = 0, e = s; while (e < g.items.length && nv < 1e6) { nv += g.items[e].geo.attributes.position.count; e++; }
      const sl = g.items.slice(s, e); if (QUAL === 'bas') g.cast = false;
      if (LAZY_ON) { for (const it of sl) if (it.hk) LAZYHK[it.hk] = 1; // streamed chunk: only its bounds now, the geometry when the camera comes near
        const bb = new THREE.Box3(), v3 = new THREE.Vector3(); for (const it of sl) { const S0 = it.geo.boundingSphere || (it.geo.computeBoundingSphere(), it.geo.boundingSphere); v3.copy(S0.center).applyMatrix4(it.m); const r = S0.radius * it.m.getMaxScaleOnAxis(); bb.expandByPoint(v3.set(v3.x - r, v3.y - r, v3.z - r)); bb.expandByPoint(v3.set(v3.x + 2 * r, v3.y + 2 * r, v3.z + 2 * r)); } // bounds from each part's sphere (no box clone per instance)
        const sp = bb.getBoundingSphere(new THREE.Sphere()); LAZY.push({ items: sl, mat: g.mat, cast: g.cast, small: g.small, sph: sp, me: null }); s = e; continue; }
      const me = new THREE.Mesh(mergeStatic(sl), g.mat); if (g.small) { me.userData.small = 1; }
      for (const it of sl) if (it.hk) (MRANGE[it.hk] || (MRANGE[it.hk] = [])).push([me, it.vo, it.vc]); me.castShadow = g.cast; me.receiveShadow = true; me.matrixAutoUpdate = false; me.updateMatrix();
      scene.add(me); CHUNKS.push(me); draws++; s = e;
    }
  }
  console.log('PROF inst-merged ' + Math.round(performance.now()));
  for (const b of buckets.values()) {
    if (b.merged) continue;
    for (const part of proto[b.name].parts) {
      const im = new THREE.InstancedMesh(part.geo, part.mat, b.mats.length);
      (b.meshes || (b.meshes = [])).push(im);
      for (let i = 0; i < b.mats.length; i++) { _m.multiplyMatrices(b.mats[i], part.mtx); im.setMatrixAt(i, _m); }
      im.castShadow = QUAL !== 'bas' && !/Tile|Road|Grass|Base_Basket|Court|Kerb|Pebles|ParkRoad|KF_Hill/.test(b.name);
      im.receiveShadow = true;
      im.computeBoundingSphere(); if (b.inst) { im.userData.small = /^(Grass|Flower|Flowers|D_Grass|D_Pebble|D_Bone|Bush|KF_Grass|KF_Bush)/.test(b.name); im.userData.near = /^(KF_|N_Conifer|N_Big|N_Poplar)/.test(b.name); INSTC.push(im); }
      scene.add(im); draws++;
    }
  }
  console.log('PROF inst-inst ' + Math.round(performance.now()));
  if (!Q.get('nomerge')) {
    const loose = new Map(), rm = [], CHS = new Set(CHUNKS);
    for (const o of scene.children) { if (!o.isMesh || o.isSkinnedMesh || o.isInstancedMesh || CHS.has(o) || o.userData.dyn || !o.visible) continue; const ty = o.geometry.type; if (!/^(PlaneGeometry|BoxGeometry|ShapeGeometry|BufferGeometry|CylinderGeometry)$/.test(ty) || Array.isArray(o.material) || o.material.type !== 'MeshStandardMaterial' || o.material.map && o.material.map.isCanvasTexture) continue;
      o.updateMatrixWorld(true); const k = Math.floor((o.position.x + HALF + 400) / MCH) + ',' + Math.floor((o.position.z + HALF + 400) / MCH) + '|' + o.material.uuid + '|' + (o.castShadow ? 1 : 0);
      let g = loose.get(k); if (!g) loose.set(k, g = { mat: o.material, cast: o.castShadow, items: [] }); g.items.push({ geo: o.geometry, m: o.matrixWorld.clone() }); rm.push(o); }
    { const RS = new Set(rm); for (const o of rm) { o.parent = null; o.dispatchEvent({ type: 'removed' }); } scene.children = scene.children.filter(o => !RS.has(o)); } // one pass (scene.remove one by one is quadratic)
    for (const g of loose.values()) { const me = new THREE.Mesh(mergeStatic(g.items), g.mat); me.castShadow = g.cast; me.receiveShadow = true; me.matrixAutoUpdate = false; scene.add(me); CHUNKS.push(me); draws++; }
    console.log('LOOSE merged ' + rm.length + ' -> ' + loose.size);
  }
  console.log('MERGED chunks=' + CHUNKS.length + ' instanced=' + (draws - CHUNKS.length));
  if (Q.get('memstat')) { let v = 0, inst = 0, ib = 0; const seen = new Set(); scene.traverse(o => { if (!o.isMesh) return; const g = o.geometry; if (!seen.has(g)) { seen.add(g); v += g.attributes.position.count; } if (o.isInstancedMesh) { inst += o.count; ib += o.count * 64; } }); { const by = new Map(); const s2 = new Set(); scene.traverse(o => { if (!o.isMesh || s2.has(o.geometry)) return; s2.add(o.geometry); const k = o.isInstancedMesh ? 'inst' : CHUNKS.includes(o) ? 'chunk' : o.isSkinnedMesh ? 'skin' : 'other'; by.set(k, (by.get(k) || 0) + o.geometry.attributes.position.count); }); console.log('MEMBY ' + [...by].map(([k, v]) => k + '=' + (v / 1e6).toFixed(2) + 'M').join(' ')); const tl = TERRAIN.tiles || []; let tv = 0; for (const x of tl) { if (x.lo) tv += x.lo.geometry.attributes.position.count; if (x.hi) tv += x.hi.geometry.attributes.position.count; } console.log('MEMTERR ' + (tv / 1e6).toFixed(2) + 'M tiles=' + tl.length); const big = CHUNKS.map(c => [c.geometry.attributes.position.count, c.material.name || c.material.type]).sort((a, b) => b[0] - a[0]).slice(0, 8); console.log('MEMBIG ' + JSON.stringify(big)); }
  if (Q.get('memstat')) { const by = {}, seen2 = new Set(); scene.traverse(o => { if (!o.isMesh || seen2.has(o.geometry)) return; seen2.add(o.geometry); let p = o; while (p.parent && p.parent !== scene && !p.userData.name) p = p.parent; const k = (p.userData.name || o.name || '?').replace(/_[A-Z]?\d*$/, '').slice(0, 22); by[k] = (by[k] || 0) + o.geometry.attributes.position.count; }); console.log('MEMTOP ' + Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => k + ':' + (v / 1e3).toFixed(0) + 'k').join(' ')); }
  if (Q.get('memstat')) { const pv = {}; const vc = n => { if (pv[n] !== undefined) return pv[n]; let c = 0; const P = proto[n]; if (P && P.parts) for (const q of P.parts) c += (q.geo || q.geometry) ? (q.geo || q.geometry).attributes.position.count : 0; return pv[n] = c; }; const by = {}, cnt = {}; for (const r of PUTLOG) { const k = String(r[0]).replace(/_[A-Z]?\d*$/, '').replace(/_[A-Z]$/, ''); by[k] = (by[k] || 0) + vc(r[0]); cnt[k] = (cnt[k] || 0) + 1; } console.log('PUTTOP ' + Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 30).map(([k, v]) => k + ':' + (v / 1e3).toFixed(0) + 'k/' + cnt[k]).join(' ')); }
  if (Q.get('memstat')) { const cat = {}, seen3 = new Set(), chunkSet = new Set(CHUNKS.map(m => m.geometry)); scene.traverse(o => { if (!o.isMesh || seen3.has(o.geometry)) return; seen3.add(o.geometry); const k = chunkSet.has(o.geometry) ? 'chunk' : o.isInstancedMesh ? 'inst' : o.isSkinnedMesh ? 'skin' : 'other'; cat[k] = (cat[k] || 0) + o.geometry.attributes.position.count; }); console.log('MEMCAT ' + JSON.stringify(Object.fromEntries(Object.entries(cat).map(([k, v]) => [k, (v / 1e6).toFixed(2) + 'M'])))); }
  console.log('MEMSTAT uniqueVerts=' + (v / 1e6).toFixed(2) + 'M (~' + (v * 32 / 1e6).toFixed(0) + ' MB) instances=' + inst + ' (' + (ib / 1e6).toFixed(0) + ' MB) geos=' + seen.size); }
  { const CS = 400, map = new Map(), moved = new Set(); for (const o of INSTC.concat(CHUNKS)) { if (o.parent !== scene) continue; const s = o.isInstancedMesh ? o.boundingSphere : (o.geometry.boundingSphere || (o.geometry.computeBoundingSphere(), o.geometry.boundingSphere)); if (!s) continue;
      const k = Math.floor(s.center.x / CS) + ',' + Math.floor(s.center.z / CS); let c = map.get(k); if (!c) { c = { g: new THREE.Group(), x: (Math.floor(s.center.x / CS) + 0.5) * CS, z: (Math.floor(s.center.z / CS) + 0.5) * CS, reach: 0, m: [] }; c.g.matrixAutoUpdate = false; map.set(k, c); scene.add(c.g); }
      c.reach = Math.max(c.reach, Math.hypot(s.center.x - c.x, s.center.z - c.z) + s.radius); moved.add(o); o.parent = null; c.g.add(o); c.m.push(o); }
    scene.children = scene.children.filter(o => !moved.has(o)); SCELLS.push(...map.values()); console.log("CELLS " + SCELLS.length); }
  return draws;
}
// draw only what is inside the view radius (fog hides the edge)
let cullT = 0; const INSTC = [];
// dense lawn (Forest Nature grass tufts) rebuilt around the player every few metres: a carpet near the camera, nothing far away
const GRASS = { ims: null, cx: 1e9, cz: 1e9, t: 0, R: ({ bas: 20, moyen: 28, haut: 38 })[QUAL] || 28, step: ({ bas: 1.9, moyen: 1.55, haut: 1.35 })[QUAL] || 1.55 };
function nearRiver(x, z) { const P = WORLD.river; if (!P) return false; for (let k = 0; k + 1 < P.length; k++) { const [ax, az] = P[k], [bx, bz] = P[k + 1]; if (Math.min(ax, bx) - 14 > x || Math.max(ax, bx) + 14 < x || Math.min(az, bz) - 14 > z || Math.max(az, bz) + 14 < z) continue; const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1, s = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2)); if (Math.hypot(x - ax - vx * s, z - az - vz * s) < 11) return true; } return false; }
const GRC = new Map(); function grassRoad(x, z) { const k = Math.floor(x / 4) + ',' + Math.floor(z / 4); let v = GRC.get(k); if (v === undefined) { v = !!(WORLD.nearRoad && WORLD.nearRoad(Math.floor(x / 4) * 4 + 2, Math.floor(z / 4) * 4 + 2, 6)) || nearRiver(Math.floor(x / 4) * 4 + 2, Math.floor(z / 4) * 4 + 2) || NOGREEN.some(r => x > r[0] - 2 && x < r[2] + 2 && z > r[1] - 2 && z < r[3] + 2) && !WORLD.forests.some(f => x > f.rect[0] && x < f.rect[2] && z > f.rect[1] && z < f.rect[3]); if (GRC.size > 60000) GRC.clear(); GRC.set(k, v); } return v; }
function grassOK(x, z) { if (Math.abs(x) < HALF + 8 && Math.abs(z) < HALF + 8) return false; for (const T of TOWNS) if (Math.abs(x - T.x) < T.h + 8 && Math.abs(z - T.z) < T.h + 8) return false;
  if (z > WORLD.beachZ - 30 || (flatF(x, z) < 0.06 && grassRoad(x, z)) || desertW(x, z) > 0.35 || WORLD.lakes.some(([, lx, lz, r]) => Math.hypot(x - lx, (z - lz) / 0.75) < r + 4)) return false;
  const L = levelAt(x, z); if (L > 0) { const C = HILL.C, fx = ((x - TERRAIN.o) % C + C) % C, fz = ((z - TERRAIN.o) % C + C) % C; if (fx < 2.5 || fx > C - 2.5 || fz < 2.5 || fz > C - 2.5) { for (const [a, b] of [[-C, 0], [C, 0], [0, -C], [0, C]]) if (levelAt(x + a, z + b) !== L) return false; } }
  return true; }
function updateGrass(dt) {
  GRASS.t -= dt; if (GRASS.t > 0) return; GRASS.t = 0.4;
  if (!GRASS.ims) { const names = Object.keys(proto).filter(n => /^KF_Grass_[12]_[B-D]$/.test(n)); if (!names.length || !TERRAIN.ready) return; GRASS.ims = [];
    for (const n of names) for (const part of proto[n].parts) { const im = new THREE.InstancedMesh(part.geo, part.mat, 900); im.count = 0; im.castShadow = false; im.receiveShadow = true; im.frustumCulled = false; im.userData.mtx = part.mtx; im.userData.v = n; scene.add(im); GRASS.ims.push(im); } GRASS.names = names; }
  const p = player.pos; if (inside || (game.freeCam && camera.position.y > 60)) { for (const im of GRASS.ims) im.visible = false; return; }
  if (Math.hypot(p.x - GRASS.cx, p.z - GRASS.cz) < GRASS.R * 0.3) return; GRASS.cx = p.x; GRASS.cz = p.z;
  const st = GRASS.step, R = GRASS.R, cnt = new Map(), M = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  for (const im of GRASS.ims) { im.count = 0; im.visible = true; }
  const byName = {}; for (const im of GRASS.ims) (byName[im.userData.v] = byName[im.userData.v] || []).push(im);
  for (let gz = Math.floor((p.z - R) / st); gz <= Math.floor((p.z + R) / st); gz++) for (let gx = Math.floor((p.x - R) / st); gx <= Math.floor((p.x + R) / st); gx++) {
    const h = hash2(gx * 7 + 11, gz * 13 + 5); if (h > 0.62) continue; const x = (gx + hash2(gx, gz * 3)) * st, z = (gz + hash2(gx * 5, gz)) * st; if ((x - p.x) ** 2 + (z - p.z) ** 2 > R * R || !grassOK(x, z)) continue;
    const n = GRASS.names[Math.floor(hash2(gx * 3, gz * 7) * GRASS.names.length)], list = byName[n]; if (!list || list[0].count >= 900) continue;
    q.setFromAxisAngle(up, h * 40); const sc = 0.75 + hash2(gz, gx) * 0.55; s.set(sc, sc, sc); v.set(x, worldH(x, z), z); M.compose(v, q, s);
    for (const im of list) { _m.multiplyMatrices(M, im.userData.mtx); im.setMatrixAt(im.count++, _m); } }
  for (const im of GRASS.ims) im.instanceMatrix.needsUpdate = true;
}
// inside a building the whole city is taken out of the scene graph (interiors are built at x > 5200): three.js then neither
// walks, updates nor culls the tens of thousands of street objects every frame — that was most of the frame time on phones indoors
const CITY_OFF = []; 
function cityDetach(off) {
  if (off && !CITY_OFF.length) { for (const o of scene.children.slice()) { if (o.isLight || o === player.ch?.o || o.isCamera || (o.target && o.isObject3D && o.isLight)) continue; let x;
      if (o.isInstancedMesh) { if (!o.boundingSphere) o.computeBoundingSphere(); x = o.boundingSphere ? o.boundingSphere.center.x : 0; } else if (o.isMesh && o.geometry) { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); x = o.geometry.boundingSphere.center.x + o.position.x; } else x = o.position.x;
      if (x < 5100 && !o.userData.keepIn) { CITY_OFF.push(o); scene.remove(o); } } }
  else if (!off && CITY_OFF.length) { for (const o of CITY_OFF) scene.add(o); CITY_OFF.length = 0; } }
function cullCity(dt) {
  cityDetach(!!inside && (!SHOT || !!Q.get('detach')));
  cullT -= dt; if (cullT > 0) return; cullT = 0.25;
  const R = QS.view || 1e9, cx = camera.position.x, cz = camera.position.z;
  for (const r of interiors) { const want = !!(inside && inside.room === r), g = r.group; if (!g) continue; if (want && !g.parent) scene.add(g); else if (!want && g.parent === scene) scene.remove(g); }
  const RS = QS.detail || 1e9;
  if (!inside) { const fc = game.freeCam; updateLazy(fc ? cx : player.pos.x, fc ? cz : player.pos.z, Math.min(R, camera.far), Math.min(RS, camera.far)); } /* inside: the street stays built, nothing to rebuild on the way out */
  camera.updateMatrixWorld(); _cfr.setFromProjectionMatrix(_cpm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const VF = Math.min(camera.far, scene.fog ? scene.fog.far : 1e9), far = Math.min(VF, Math.max(R * 1.6, RS, Math.min(R * 1.3, 700)));
  for (const c of SCELLS) { const on = Math.hypot(c.x - cx, c.z - cz) - c.reach < far && _cfr.intersectsSphere(c.sph || (c.sph = new THREE.Sphere(new THREE.Vector3(c.x, 20, c.z), c.reach + 30))); c.g.visible = on; if (!on) continue;
    for (const o of c.m) { if (o.isInstancedMesh) { const s = o.boundingSphere, d = Math.hypot(s.center.x - cx, s.center.z - cz) - s.radius; o.visible = _cfr.intersectsSphere(s) && d < Math.min(VF, QS.nat || 1e9, o.userData.small ? Math.min(R * 0.6, 250) : o.userData.near ? Math.min(R * 1.3, 700) : R * 1.6); }
      else { const s = o.geometry.boundingSphere, d = Math.hypot(s.center.x - cx, s.center.z - cz) - s.radius; o.visible = d < (o.userData.small ? RS : R); } } }
  if (!SCELLS.length) { for (const im of INSTC) { const s = im.boundingSphere; if (!s) continue; const d = Math.hypot(s.center.x - cx, s.center.z - cz) - s.radius; im.visible = d < (im.userData.small ? Math.min(R * 0.6, 250) : im.userData.near ? Math.min(R * 1.3, 700) : R * 1.6); }
    for (const me of CHUNKS) { const s = me.geometry.boundingSphere, d = Math.hypot(s.center.x - cx, s.center.z - cz) - s.radius; me.visible = d < (me.userData.small ? RS : R); } }
  const R2 = (R * 0.8) ** 2; for (const c of cars) { const o = c.obj, want = (o.position.x - cx) ** 2 + (o.position.z - cz) ** 2 < R2; if (want && !o.parent) scene.add(o); else if (!want && o.parent === scene) scene.remove(o); }
}

// ---------------------------------------------------------------- city layout
const N = 15, BLK = 48, ROAD = 8, P = BLK + ROAD, HALF = N * P / 2;
const RT = 0.41;           // road surface height
const SW = 0.62;           // sidewalk surface height
const lineX = (i) => i * P - HALF;  // road centre lines
const blockC = (i) => i * P - HALF + P / 2;
const MAIN = 6;            // main avenues index (both axes)
const DIRS = { N: [0, -1], S: [0, 1], E: [1, 0], W: [-1, 0] };
const rotDir = (d, k) => { let [x, z] = d; for (let i = 0; i < k; i++) [x, z] = [z, -x]; return [x, z]; }; // +90° steps: E->N->W->S

const baseMat = new THREE.MeshStandardMaterial({ color: 0xd3d6dd, roughness: 0.9 });
const kerbMat = new THREE.MeshStandardMaterial({ color: 0xbfc3cc, roughness: 0.85 });
const lots = []; // for pedestrians & ai

const intersections = new Map(), signals = [];
function roads() {
  // intersections
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) {
    const x = lineX(i), z = lineX(j);
    const has = { E: i < N, W: i > 0, S: j < N, N: j > 0 }; { const gj = GRIDJ.get(gridKey(x, z)); if (gj) for (const [k, v] of Object.entries(DIRS)) if (v[0] === gj[0] && v[1] === gj[1]) has[k] = true; } // an outer road / motorway joins this edge node
    const cnt = Object.values(has).filter(Boolean).length;
    const want = Object.keys(has).filter(k => has[k]).map(k => DIRS[k].join());
    if (cnt === 4) put('Road_A_7', x, 0, z, 0);
    else {
      const piece = cnt === 3 ? 'Road_A_5' : 'Road_A_9';
      const base = cnt === 3 ? ['N', 'S', 'E'] : ['W', 'S'];
      for (let k = 0; k < 4; k++) {
        const got = base.map(d => rotDir(DIRS[d], k).join());
        if (got.every(g => want.includes(g)) && got.length === want.length) { put(piece, x, 0, z, k * Math.PI / 2); break; }
      }
    }
    // traffic lights on interior crossings
    if (cnt >= 3) {
      const inter = { i, j, x, z, off: ((i + j) % 2) * 12 + ((i * 7 + j * 3) % 5) };
      intersections.set(i + ',' + j, inter);
      // Lights_1_A (analysed from the GLB + city atlas): arm along local +Z, one head at z≈2.59,
      // lenses facing local +X: red y=4.24, amber y≈3.955, green y=3.67, x=0.40
      const LENS = { r: 4.24, y: 3.955, g: 3.67 };
      const corners = [[1, 1, 'x'], [-1, -1, 'x'], [1, -1, 'z'], [-1, 1, 'z']];
      corners.forEach(([sx, sz, axis]) => {
        const px = x + sx * 4.9, pz = z + sz * 4.9;
        const rot = axis === 'x' ? (sz > 0 ? Math.PI : 0) : -sx * Math.PI / 2; // arm reaches over the road toward the crossing
        put('Lights_1_A', px, SW, pz, rot);
        const c = Math.cos(rot), s = Math.sin(rot);
        for (const [k, y] of Object.entries(LENS)) { const lx = 0.41, lz = 2.59; signals.push({ inter, axis, c: k, p: new THREE.Vector3(px + lx * c + lz * s, SW + y, pz - lx * s + lz * c) }); }
      });
    }
  }
  // straight segments
  for (let i = 0; i <= N; i++) for (let j = 0; j < N; j++) {
    for (let k = 1; k <= 6; k++) {
      const t = lineX(j) + k * 8;
      const cross = (k === 1 || k === 6);
      // road along Z at x=lineX(i)
      put(cross ? 'Road_A_2_1' : 'Road_A_1', lineX(i), 0, t, 0);
      // road along X at z=lineX(i)
      put(cross ? 'Road_A_2_1' : 'Road_A_1', t, 0, lineX(i), Math.PI / 2);
    }
    // gantries (portiques) on main avenues and some others
    if (i === MAIN || chance(0.25)) {
      put('SignHolder_4_A', lineX(j) + 20, RT - 0.02, lineX(i), 0);
      if (chance(0.5)) put('SignHolder_4_A', lineX(i), RT - 0.02, lineX(j) + 36, Math.PI / 2);
    }
  }
}

// sidewalk ring + base slab for a block. returns inner lot bounds
function blockBase(cx, cz, { grassEdges = {}, interior = 'StreetTile_1_A_1' } = {}) {
  const slab = new THREE.Mesh(new THREE.BoxGeometry(BLK - 0.06, SW - 0.04, BLK - 0.06), baseMat); // a little under / inside the paving and kerbs: no z-fighting stripes on the edges
  slab.position.set(cx, (SW - 0.04) / 2, cz); slab.receiveShadow = true; scene.add(slab);
  const tile = 'StreetTile_1_A_1';
  for (let a = -23; a <= 23; a += 2) for (let b = -23; b <= 23; b += 2) {
    const ring = Math.abs(a) > 20 || Math.abs(b) > 20;
    if (ring) {
      const edge = a > 20 ? 'E' : a < -20 ? 'W' : b > 20 ? 'S' : 'N';
      const outer = Math.max(Math.abs(a), Math.abs(b)) === 23;
      if (outer && grassEdges[edge] && Math.min(Math.abs(a), Math.abs(b)) < 22) { put('GrassBed_1_A_6', cx + a, SW, cz + b, 0); continue; }
      put(tile, cx + a, SW - 0.1, cz + b, 0);
    } else if (interior.startsWith('StreetTile')) {
      put(interior, cx + a, SW - 0.1, cz + b, 0);
    }
  }
  if (interior === 'grass') for (let a = -18; a <= 18; a += 4) for (let b = -18; b <= 18; b += 4) put(chance(0.5) ? 'GrassTile_A_3' : 'GrassTile_B_3', cx + a, SW - 0.08, cz + b, 0);
  // kerbs
  for (let s = -20; s <= 20; s += 8) {
    put('Kerbstone_A_3', cx + 23.95, SW - 0.268, cz + s, 0); put('Kerbstone_A_3', cx - 23.95, SW - 0.268, cz + s, 0);
    put('Kerbstone_A_3', cx + s, SW - 0.268, cz + 23.95, Math.PI / 2); put('Kerbstone_A_3', cx + s, SW - 0.268, cz - 23.95, Math.PI / 2);
  }
}

// sidewalk furniture along the 4 edges
// opts.excl: { N:[[t0,t1],...], ... } ranges kept free (driveways, bus stops); opts.noBays
const OUT = { N: [0, -1], S: [0, 1], W: [-1, 0], E: [1, 0] };
const outRot = (e) => Math.atan2(-OUT[e][1], OUT[e][0]); // rotation that turns local +X toward the road
const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x4b4c52, roughness: 0.95 });
const paintMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.8 });
function flat(w, d, x, y, z, mat = asphaltMat) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat); m.position.set(x, y, z); m.receiveShadow = true; scene.add(m); return m; }
// asphalt driveway crossing the sidewalk of edge e, centred on t, width w
function driveway(cx, cz, e, t, w) {
  const [ox, oz] = OUT[e];
  if (ox) flat(4.2, w, cx + ox * 22, SW + 0.02, cz + t); else flat(w, 4.2, cx + t, SW + 0.02, cz + oz * 22);
}
function sidewalkProps(cx, cz, bi, bj, opts = {}) {
  const excl = opts.excl || {};
  const edges = [
    ['N', (t, d = 22.6) => [cx + t, cz - d], 0],
    ['S', (t, d = 22.6) => [cx + t, cz + d], Math.PI],
    ['W', (t, d = 22.6) => [cx - d, cz + t], -Math.PI / 2],
    ['E', (t, d = 22.6) => [cx + d, cz + t], Math.PI / 2],
  ];
  const isMain = { N: bj === MAIN, S: bj + 1 === MAIN, W: bi === MAIN, E: bi + 1 === MAIN };
  for (const [e, pos, rot] of edges) {
    const main = isMain[e] || opts.green;
    const ex = (excl[e] || []).slice();
    // roadside parking bay (parallel spots) on quieter streets
    if (!main && !opts.noBays && chance(0.45)) {
      const t0 = -12, t1 = 0.5;
      if (!ex.some(([a, b]) => b > t0 - 1 && a < t1 + 1)) {
        ex.push([t0 - 0.5, t1 + 0.5]);
        const [ox, oz] = OUT[e], mid = (t0 + t1) / 2, len = t1 - t0;
        if (ox) flat(2.4, len, cx + ox * 22.8, SW + 0.02, cz + mid); else flat(len, 2.4, cx + mid, SW + 0.02, cz + oz * 22.8);
        for (const tt of [t0, t0 + len / 2, t1]) { const [x, z] = pos(tt, 22.8); if (ox) flat(2.4, 0.12, x, SW + 0.03, z, paintMat); else flat(0.12, 2.4, x, SW + 0.03, z, paintMat); }
        for (const tt of [t0 + len / 4, t0 + len * 3 / 4]) if (chance(0.75)) {
          const [x, z] = pos(tt, 22.8);
          // car length along the edge, facing the traffic direction of the near lane
          const along = ox ? 0 : Math.PI / 2;
          parkCar(pick(CARS), x, z, along + (chance(0.5) ? Math.PI : 0));
        }
      }
    }
    const free = (t, m = 0.6) => !ex.some(([a, b]) => t > a - m && t < b + m);
    for (const t of [-14, 2, 18]) if (free(t)) { const [x, z] = pos(t); put(main ? 'Lights_5_B' : 'Lights_5_A', x, SW, z, rot + Math.PI / 2); }
    if (main) for (let t = -18; t <= 18; t += 6.5) { if (!free(t + 1.2, 1.5)) continue; const [x, z] = pos(t + 1.2); put(pick(['Tree_A_5', 'Tree_A_6', 'Tree_A_7', 'Tree_A_5', 'Tree_A_2']), x, SW, z, rr(0, 6.28), rr(1.5, 1.9)); }
    else for (let t = -16; t <= 16; t += 12) if (chance(0.55) && free(t + 4.5, 1.5)) { const [x, z] = pos(t + 4.5); put(pick(['Tree_A_3', 'Tree_A_6', 'Tree_A_7', 'Tree_A_4']), x, SW, z, rr(0, 6.28), rr(1.5, 1.9)); }
    const extras = [['Trashbin_1_A', 0.7], ['Bench_4_A', 0.45], ['Hydrant', 0.45], ['BinB', 0.15], ['PostBox_1_A', 0.2], ['NewspaperH', 0.15], ['Parkomat', 0.25], ['BikePlace', 0.15], ['FlowerPot_5_1_A', 0.3], ['PlantPot_1_A', 0.2], ['BushPot_1_A', 0.15], ['Trashbag_A_1', 0.12], ['SignHolder_1_A', 0.12], ['Bilboard_2_A', 0.07], ['VENTS_1_A', 0]];
    for (const [nm, p] of extras) if (chance(p)) { const t = rr(-17, 17); if (!free(t, nm === 'Bilboard_2_A' ? 2.6 : 1)) continue; const [x, z] = pos(t, nm === 'Bench_4_A' ? 21.2 : 22.6); put(nm, x, SW, z, rot + (nm === 'Bench_4_A' ? Math.PI / 2 : 0)); }
    if (chance(0.15) && free(10, 2)) { const [x, z] = pos(10, 21.5); put('FoodCart_1_A', x, SW, z, rot); }
  }
  for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) if (chance(0.5)) put('Bollards_1_A', cx + sx * 22.5, SW, cz + sz * 21, 0);
  // bus stops on this block (from the bus lines), open side toward the road
  for (const st of busStops) if (st.block === bi + ',' + bj) {
    const [x, z] = edges.find(E => E[0] === st.edge)[1](st.t, 21.9);
    put(st.model, x, SW, z, outRot(st.edge));
    put('SignHolder_3_A', x + OUT[st.edge][0] * 1.2 + (OUT[st.edge][1] ? 2.8 : 0), SW, z + OUT[st.edge][1] * 1.2 + (OUT[st.edge][0] ? 2.8 : 0), outRot(st.edge));
  }
}

const BUILD = {};
function catBuildings() {
  BUILD.all = Object.keys(proto).filter(n => /^Building_\d+/.test(n) && !DESIG_SET.has(modelBase(n)));
  const dims = (n) => proto[n].bb.getSize(new THREE.Vector3());
  BUILD.solo = BUILD.all.filter(n => Math.min(dims(n).x, dims(n).z) > 19);
  BUILD.row = BUILD.all.filter(n => Math.min(dims(n).x, dims(n).z) <= 19);
  // tallest first (they go to the centre), light shuffle inside height bands
  BUILD.row.sort((a, b) => (proto[b].bb.max.y + rr(-4, 4)) - (proto[a].bb.max.y + rr(-4, 4)));
  BUILD.solo.sort(() => rnd() - 0.5);
}
const ROOF = ['Vent_2_A', 'ElectricBox_1_A_1', 'Chimney_4_A_1', 'Antene_2_A_1', 'WaterTank_1_A', 'WaterTank_2_A', 'RoofProp_5_A', 'Chimney_1_A_1'];
const smokers = [];
const _rc = new THREE.Raycaster(), _down = new THREE.Vector3(0, -1, 0), _nm3 = new THREE.Matrix3();
const ROOFSTAT = { ok: 0, skipped: 0 };
// roof props only where the real roof surface under them is flat (raycast on the building model)
function roofProps(x0, z0, f, nm, rot) {
  const w = f.maxx - f.minx, d = f.maxz - f.minz;
  let obj = null;
  if (nm) { obj = makeObject(nm); obj.position.set(x0 - f.minx, SW, z0 - f.minz); obj.rotation.y = rot || 0; obj.updateMatrixWorld(true); }
  const n = Math.floor(rr(1, 4));
  for (let i = 0; i < n; i++) {
    const pn = pick(ROOF);
    if (!proto[pn]) continue;
    const px = x0 + w * rr(0.3, 0.7), pz = z0 + d * rr(0.3, 0.7);
    let y = SW + f.h - 0.35;
    if (obj) {
      _rc.set(new THREE.Vector3(px, SW + f.h + 5, pz), _down); const hit = _rc.intersectObject(obj, true)[0];
      if (!hit || !hit.face) { ROOFSTAT.skipped++; continue; }
      const nrm = hit.face.normal.clone().applyMatrix3(_nm3.getNormalMatrix(hit.object.matrixWorld)).normalize();
      const pb = proto[pn].bb, r = Math.max(pb.max.x - pb.min.x, pb.max.z - pb.min.z) / 2;
      // the whole prop footprint must sit on the same flat level
      let flat = nrm.y > 0.97;
      for (const [ox, oz] of [[r, 0], [-r, 0], [0, r], [0, -r]]) { if (!flat) break; _rc.set(new THREE.Vector3(px + ox, SW + f.h + 5, pz + oz), _down); const h2 = _rc.intersectObject(obj, true)[0]; flat = !!h2 && Math.abs(h2.point.y - hit.point.y) < 0.05; }
      if (!flat || hit.point.y < SW + 2.5) { ROOFSTAT.skipped++; continue; }
      y = hit.point.y;
    }
    put(pn, px, y, pz, (rr(0, 4) | 0) * 1.57); ROOFSTAT.ok++;
    if (/^Chimney/.test(pn) && chance(0.12)) { const v = new THREE.Vector3(px, y + proto[pn].bb.max.y + 0.2, pz); v.small = true; smokers.push(v); } // smoke only out of a real chimney
  }
}

// row of buildings along an edge of the lot. side: 'N' (front faces -Z) or 'S'. Consumes the queue.
const placed = []; // footprints for overlap check

// which local side of a building model is its facade? -> the side with the most glass/window surface
const _front = new Map();
function frontAngle(name) {
  if (_front.has(name)) return _front.get(name);
  const acc = [0, 0, 0, 0]; // +Z, +X, -Z, -X
  const p = proto[name]; let any = false;
  if (p) for (const part of p.parts) {
    const glass = /window|glass/i.test(part.mat.name || '');
    const pos = part.geo.attributes.position, idx = part.geo.index; if (!pos) continue;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    const cnt = idx ? idx.count : pos.count;
    for (let i = 0; i < cnt; i += 3) {
      const i0 = idx ? idx.getX(i) : i, i1 = idx ? idx.getX(i + 1) : i + 1, i2 = idx ? idx.getX(i + 2) : i + 2;
      a.fromBufferAttribute(pos, i0).applyMatrix4(part.mtx); b.fromBufferAttribute(pos, i1).applyMatrix4(part.mtx); c.fromBufferAttribute(pos, i2).applyMatrix4(part.mtx);
      n.crossVectors(b.sub(a), c.sub(a)); const area = n.length() / 2; if (area < 1e-6) continue; n.normalize();
      if (Math.abs(n.y) > 0.5) continue;
      const w = area * (glass ? 1 : 0.02); // non-glass walls only break ties
      if (Math.abs(n.z) > Math.abs(n.x)) acc[n.z > 0 ? 0 : 2] += w; else acc[n.x > 0 ? 1 : 3] += w;
      if (glass) any = true;
    }
  }
  let best = 0; for (let i = 1; i < 4; i++) if (acc[i] > acc[best]) best = i;
  const ang = any ? [0, Math.PI / 2, Math.PI, -Math.PI / 2][best] : 0;
  _front.set(name, ang); return ang;
}
// rotation that turns the model's facade toward the world direction `want` (0 = +Z, PI = -Z)
function faceRot(name, want) { return want - frontAngle(name); }
const ROWSTAT = { n: 0, side: 0 };
function buildingRow(cx, cz, side, queue, maxDepth = 19.5) {
  const rot = side === 'N' ? Math.PI : 0;
  let x = cx - 20; const end = cx + 20; let maxd = 0; let guard = 0; let rowDoor = false;
  while (x < end - 3 && guard++ < 30 && queue.length) {
    let idx = -1, r = rot;
    // facade toward the street first; a sideways fallback only if no model in the queue fits that way
    for (let i = 0; i < Math.min(queue.length, 120) && idx < 0; i++) {
      const rt = faceRot(queue[i], rot === 0 ? 0 : Math.PI); const f = footprint(queue[i], rt);
      if ((f.maxx - f.minx) <= end - x + 0.01 && (f.maxz - f.minz) <= maxDepth) { idx = i; r = rt; }
    }
    for (let i = 0; i < Math.min(queue.length, 60) && idx < 0; i++) {
      for (const rt of [rot, rot + Math.PI / 2]) {
        const f = footprint(queue[i], rt);
        if ((f.maxx - f.minx) <= end - x + 0.01 && (f.maxz - f.minz) <= maxDepth) { idx = i; r = rt; ROWSTAT.side++; break; }
      }
    }
    if (idx >= 0) ROWSTAT.n++;
    if (idx < 0) break;
    const nm = queue.splice(idx, 1)[0];
    const f = footprint(nm, r);
    const w = f.maxx - f.minx, d = f.maxz - f.minz;
    const z0 = side === 'N' ? cz - 20 : cz + 20 - d;
    const r0 = PUTREC.length, c0 = extraCols.length, s0 = smokers.length; putAt(nm, x, z0, SW, r);
    const P = { nm, x0: x, z0, x1: x + w, z1: z0 + d, r0, c0, s0, side, cz }; placed.push(P);
    if (!rowDoor && w >= 5) { rowDoor = true; registerDoor(x + w / 2, side === 'N' ? cz - 20.7 : cz + 20.7, 0, side === 'N' ? -1 : 1); }
    roofProps(x, z0, f, nm, r); P.r1 = PUTREC.length; P.c1 = extraCols.length; P.s1 = smokers.length;
    maxd = Math.max(maxd, d);
    x += w + 0.6;
  }
  return maxd;
}

function courtyard(cx, cz, z1, z2) {
  // fill leftover space between building rows with greenery
  if (z2 - z1 < 3) return;
  for (let x = -18; x <= 18; x += 6) {
    const z = rr(z1 + 1, z2 - 1);
    if (chance(0.7)) put(pick(['Tree_A_3', 'Tree_A_6', 'Tree_A_5', 'Bush_2_A_1']), cx + x, SW, z, rr(0, 6.28), rr(1.4, 1.9));
  }
}

function blockCity(cx, cz, pool, bi, bj) {
  blockBase(cx, cz, {});
  const d1 = buildingRow(cx, cz, 'N', pool);
  const d2 = buildingRow(cx, cz, 'S', pool, 40 - d1 - 0.8);
  const z1 = cz - 20 + d1 + 0.4, z2 = cz + 20 - d2 - 0.4, gap = z2 - z1;
  const excl = busExcl(bi, bj);
  if (gap >= 9) {
    // small car park in the courtyard, reached by a driveway from the E or W street
    const e = chance(0.5) ? 'E' : 'W', zm = (z1 + z2) / 2;
    excl[e] = (excl[e] || []).concat([[zm - cz - 3.4, zm - cz + 3.4]]);
    flat(40, gap, cx, SW + 0.015, zm);
    driveway(cx, cz, e, zm - cz, 6);
    const rowsZ = gap >= 12.5 ? [z1 + 2.4, z2 - 2.4] : [z1 + 2.4]; // two rows of bays facing each other when the yard is deep enough, the aisle between them
    for (const rz of rowsZ) for (let x = -18.5; x <= 18.5; x += 3) {
      flat(0.12, 4.6, cx + x, SW + 0.03, rz, paintMat);
      if (x < 18 && chance(0.6) && Math.abs(cx + x + 1.5 - (e === 'E' ? cx + 20 : cx - 20)) > 4) parkCar(pick(CARS), cx + x + 1.5, rz + 0.1, chance(0.5) ? 0 : Math.PI);
    }
    lotsParking.push({ x: cx, z: zm }); for (const q of placed) if (q.cz === cz && q.side && Math.abs((q.x0 + q.x1) / 2 - cx) < 21) q.park = q.z1 - q.z0 + 0.01; // courtyard car park: rows can't grow
  } else courtyard(cx, cz, z1, z2);
  sidewalkProps(cx, cz, bi, bj, { excl });
}
const lotsParking = [];

function blockTower(cx, cz, bi, bj, nm) {
  blockBase(cx, cz, { interior: 'StreetTile_1_A_1' });
  sidewalkProps(cx, cz, bi, bj, { excl: busExcl(bi, bj) });
  let rot = faceRot(nm, Math.PI), f = footprint(nm, rot);
  if ((f.maxz - f.minz) > 36 && (f.maxx - f.minx) < (f.maxz - f.minz)) { rot = Math.PI / 2; f = footprint(nm, rot); }
  const w = f.maxx - f.minx, d = f.maxz - f.minz;
  const x0 = cx - w / 2, z0 = cz - 20;
  const r0 = PUTREC.length, c0 = extraCols.length, s0 = smokers.length; putAt(nm, x0, z0, SW, rot);
  const P = { nm, x0, z0, x1: x0 + w, z1: z0 + d, r0, c0, s0, side: 'N', cz, tower: true }; placed.push(P);
  registerDoor(cx, cz - 20.7, 0, -1);
  roofProps(x0, z0, f, nm, rot); P.r1 = PUTREC.length; P.c1 = extraCols.length; P.s1 = smokers.length;
  const free = 20 - (z0 + d - cz);
  if (free > 3) for (const s of [-1, 1]) { put('Tree_A_5', cx + s * 16, SW, cz + 20 - free / 2, rr(0, 6), 1.4); put('Bench_4_A', cx + s * 8, SW, cz + 20 - free / 2, Math.PI / 2); }
  if (free > 6) put('Fountain_1_A', cx, SW, cz + 20 - free / 2, 0);
}

function blockPark(cx, cz, bi, bj, statue) {
  blockBase(cx, cz, { interior: 'grass' });
  sidewalkProps(cx, cz, bi, bj, { green: true, excl: busExcl(bi, bj) });
  // paths
  for (let t = -19; t <= 19; t += 4) { put('ParkRoad_1_A', cx, SW, cz + t, 0, 1); put('ParkRoad_1_A', cx + t, SW, cz, Math.PI / 2, 1); }
  if (statue) { const ped = new THREE.Mesh(new THREE.BoxGeometry(6, 1.6, 6), kerbMat); ped.position.set(cx, SW + 0.8, cz); ped.castShadow = ped.receiveShadow = true; scene.add(ped); put('Mayor_Statue_A', cx, SW + 1.6, cz, Math.PI * 0.25, 0.6); }
  else put('Fountain_1_A', cx, SW, cz, 0, 1.6);
  const trees = ['Tree_A_5', 'Tree_A_6', 'Tree_A_7', 'Tree_A_2', 'Tree_A_5', 'Tree_A_3', 'Tree_A_4', 'Tree_A_8'];
  for (let i = 0; i < 34; i++) {
    const x = rr(-19, 19), z = rr(-19, 19);
    if (Math.abs(x) < 2.5 || Math.abs(z) < 2.5 || Math.hypot(x, z) < 6) continue;
    put(chance(0.05) ? 'Tree_A_8' : pick(trees.slice(0, 7)), cx + x, SW, cz + z, rr(0, 6.28), rr(1.6, 2.4));
  }
  for (let i = 0; i < 30; i++) {
    const x = rr(-19, 19), z = rr(-19, 19);
    if (Math.abs(x) < 2 || Math.abs(z) < 2) continue;
    put(pick(['Bush_1_A_1', 'Bush_2_A_1', 'Flowers_1_A', 'Flowers_2_A', 'Flowers_3_A', 'Grass_A_1', 'Rock_1_A', 'Rock_2_A', 'Plant_1_A_1', 'Reed_1', 'Pebles_1_A_1']), cx + x, SW, cz + z, rr(0, 6.28), rr(1, 1.6));
  }
  put('RockFormation_1', cx + 13, SW, cz - 13, 0.7, 1.2);
  for (const t of [-14, -8, 8, 14]) { put('Bench_1_A', cx + 1.8, SW, cz + t, Math.PI); put('Bench_1_A', cx + t, SW, cz - 1.8, -Math.PI / 2); put('StreetLamp_3_A', cx - 1.6, SW, cz + t + 3, 0); }
  for (let i = 0; i < 6; i++) ducks.push({ c: new THREE.Vector3(cx + 10, SW, cz + 12), r: rr(1.5, 4), a: rr(0, 6.28), s: rr(0.2, 0.5) });
}

function blockBasket(cx, cz, bi, bj) {
  blockBase(cx, cz, { interior: 'grass' });
  sidewalkProps(cx, cz, bi, bj, { green: true, excl: busExcl(bi, bj) });
  const ox = cx - 9, oz = cz;
  put('Base_Basket_A', ox, SW, oz, 0);
  put('Basketball_Court_1', ox, SW + 0.21, oz, 0);
  put('Basketball_Stand_A', ox, SW + 0.2, oz - 9.2, 0);
  put('Basketball_Stand_A', ox, SW + 0.2, oz + 9.2, Math.PI);
  for (let t = -8; t <= 8; t += 4) { put('Fence_1_A_3', ox - 7, SW, oz + t, 0); put('Fence_1_A_3', ox + 7, SW, oz + t, 0); }
  for (const t of [-4.5, 0, 4.5]) { put('Fence_1_A_3', ox + t, SW, oz - 10, Math.PI / 2); put('Fence_1_A_3', ox + t, SW, oz + 10, Math.PI / 2); }
  for (const t of [-6, -2, 2, 6]) put('Bench_1_A_1', ox + 5.8, SW + 0.2, oz + t, 0);
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) put('Lamp_Court_1_A', ox + sx * 6.6, SW + 0.2, oz + sz * 9.6, sx > 0 ? -Math.PI / 2 : Math.PI / 2);
  // side garden
  for (let i = 0; i < 14; i++) put(pick(['Tree_A_5', 'Tree_A_2', 'Tree_A_6', 'Bush_2_A_1', 'Flowers_1_A']), cx + rr(1, 19), SW, cz + rr(-19, 19), rr(0, 6), rr(1.5, 2.2));
  put('RockFormation_2', cx + 14, SW, cz - 12, 0.3, 1.3);
  for (let i = 0; i < 6; i++) players.push({ x: ox + rr(-3, 3), z: oz + rr(-6, 6), ox, oz });
}

// a whole block for a service whose reserved model is too big for a street lot: the reserved model at the back, its own car park in front (exhibited cars / customers), door on the street
function blockService(cx, cz, bi, bj, kind) {
  const nm = desigModel(kind); if (!nm) { console.log('SVC missing model ' + kind); return; }
  blockBase(cx, cz, { interior: 'StreetTile_1_A_1' }); jobLots.push({ cx, cz });
  const excl = busExcl(bi, bj); excl.S = (excl.S || []).concat([[-4.2, 4.2]]); driveway(cx, cz, 'S', 0, 8); sidewalkProps(cx, cz, bi, bj, { excl, noBays: true });
  let rot = faceRot(nm, 0), f = footprint(nm, rot); const w = f.maxx - f.minx, d = f.maxz - f.minz, x0 = cx - w / 2, z0 = cz - 20;
  put._raw = true; putAt(nm, x0, z0, SW, rot); put._raw = false; placed.push({ nm, x0, z0, x1: x0 + w, z1: z0 + d, svc: kind });
  const id = doors.length; doors.push({ id, x: cx, z: z0 + d + 0.6, out: [0, 1], type: (SERVICES[kind] && SERVICES[kind].interior) || 'service', service: kind, built: null, block: true });
  const front = z0 + d + 2.5, rows = []; for (let z = front + 2.5; z < cz + 17; z += 6) rows.push(z);
  const show = kind === 'concession', PRIV = CARS.filter(n => !/Police|Ambul|Taxi|SWAT|SMAT|S_M_A_T|Fire|Truck|Post|Van|Bus|Tow|Garbage|Army|Tractor|Ice|Food|Mail/i.test(n)), POOL = PRIV.length ? PRIV : CARS; // private cars only (no service vehicles) on show and in the customer car park
  for (const z of rows) for (let x = -17; x <= 17.01; x += 3.2) { if (Math.abs(x) < 4.5) continue; if (show || chance(0.55)) parkCar(pick(POOL), cx + x, z, Math.PI); }
  console.log('SVC ' + kind + ' ' + nm + ' ' + w.toFixed(1) + 'x' + d.toFixed(1) + ' rows=' + rows.length);
}
function blockParking(cx, cz, bi, bj) {
  blockBase(cx, cz, { interior: 'none' });
  const excl = busExcl(bi, bj);
  for (const [e, t] of [['W', -10], ['W', 10], ['E', -10], ['E', 10]]) { excl[e] = (excl[e] || []).concat([[t - 3.4, t + 3.4]]); driveway(cx, cz, e, t, 6); }
  sidewalkProps(cx, cz, bi, bj, { excl, noBays: true });
  const asphalt = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0x4b4c52, roughness: 0.95 }));
  asphalt.rotation.x = -Math.PI / 2; asphalt.position.set(cx, SW + 0.015, cz); asphalt.receiveShadow = true; scene.add(asphalt);
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.8 });
  const yel = new THREE.MeshStandardMaterial({ color: 0xf2b630, roughness: 0.8 });
  const lineGeo = new THREE.PlaneGeometry(5, 0.15); lineGeo.rotateX(-Math.PI / 2);
  // 4 rows of bays (cars nose-in), aisles between
  const rows = [-15.5, -4.5, 4.5, 15.5];
  const lines = [];
  for (const rz of rows) for (let x = -19; x <= 19.01; x += 3) lines.push([cx + x, cz + rz]);
  const im = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.15, 5).rotateX(-Math.PI / 2), lineMat, lines.length);
  lines.forEach(([x, z], i) => { _m.makeTranslation(x, SW + 0.03, z); im.setMatrixAt(i, _m); });
  im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im);
  for (const z of [-10, 10]) { const y = new THREE.Mesh(new THREE.PlaneGeometry(38, 0.2).rotateX(-Math.PI / 2), yel); y.position.set(cx, SW + 0.03, cz + z); scene.add(y); }
  for (const rz of rows) for (let x = -17.5; x <= 17.5; x += 3) if (chance(0.7)) {
    const back = Math.abs(rz) > 10 ? Math.sign(rz) : -Math.sign(rz);
    parkCar(pick(CARS), cx + x, cz + rz, back > 0 ? 0 : Math.PI);
  }
  put('Kiosk_1_A', cx + 14.5, SW, cz, Math.PI / 2);
  put('Parkomat', cx - 19, SW, cz - 4, 0); put('Parkomat', cx - 19, SW, cz + 4, 0);
  const lot = { x: cx, z: cz }; lotsParking.push(lot);
  // lifting barriers on every entrance (two half-arms per 6 m driveway), fences along the lot edges between entrances
  for (const sx of [-1, 1]) for (const t of [-10, 10]) { makeGate(cx + sx * 19.2, cz + t - 3, 0, lot); makeGate(cx + sx * 19.2, cz + t + 3, Math.PI, lot); }
  // full fence around the private lot (pack Fence_1_D_1, 2 m panels along z): driveway gaps W/E, 2 m pedestrian gate in the middle of N and S
  const FN = pickExisting(['Fence_1_D_1', 'Fence_1_E_1', 'Fence_1_B_1']) || 'WallFence_1_1_A';
  const fpan = (x, z, r) => { put._raw = 1; put(FN, x, SW, z, r); put._raw = 0; const h = r ? [1, 0.12] : [0.12, 1]; propCols.push([x - h[0], z - h[1], x + h[0], z + h[1]]); };
  for (const sx of [-1, 1]) for (const [a, b] of [[-20, -13.4], [-6.6, 6.6], [13.4, 20]]) { const n = Math.max(1, Math.round((b - a) / 2)), s = (b - a) / n; for (let k = 0; k < n; k++) fpan(cx + sx * 19.9, cz + a + s * (k + 0.5), 0); }
  for (const sz of [-1, 1]) for (const [a, b] of [[-20, -1], [1, 20]]) { const n = Math.round((b - a) / 2), s = (b - a) / n; for (let k = 0; k < n; k++) fpan(cx + a + s * (k + 0.5), cz + sz * 19.9, Math.PI / 2); }
}

// ---- private yards (factories, warehouses, general storage counter): fence all around + lifting barrier at the entrance
const yards = [];
function privateYard(cx, cz, gx, access, label) {
  const lot = { x: cx, z: cz, priv: true, access, label }; yards.push(lot);
  makeGate(cx + gx - 3.3, cz + 19.2, Math.PI / 2, lot); makeGate(cx + gx + 3.3, cz + 19.2, -Math.PI / 2, lot);
  // chain-link fence with barbed wire (user pack), scaled to 2.6 m high; panels run along X in the model
  const CHAIN = proto.FN_Barbed ? 'FN_Barbed' : null, sc = CHAIN ? 2.6 / proto.FN_Barbed.bb.max.y : 1, plen = CHAIN ? (proto.FN_Barbed.bb.max.x - proto.FN_Barbed.bb.min.x) * sc : 2;
  const FN = CHAIN || pickExisting(['Fence_1_D_1', 'Fence_1_E_1', 'Fence_1_B_1']) || 'WallFence_1_1_A';
  const fpan = (x, z, alongZ) => { put._raw = 1; if (CHAIN) put(FN, x, SW, z, alongZ ? Math.PI / 2 : 0, sc); else put(FN, x, SW, z, alongZ ? 0 : Math.PI / 2); put._raw = 0; const h = alongZ ? [0.12, plen / 2] : [plen / 2, 0.12]; propCols.push([x - h[0], z - h[1], x + h[0], z + h[1]]); };
  const run = (a, b, f) => { const n = Math.max(1, Math.round((b - a) / plen)), s = (b - a) / n; for (let k = 0; k < n; k++) f(a + s * (k + 0.5)); };
  for (const sx of [-1, 1]) run(-20, 20, z => fpan(cx + sx * 19.9, cz + z, true));         // west / east sides
  run(-20, 20, x => fpan(cx + x, cz - 19.9, false));                                        // back
  run(-20, gx - 3.6, x => fpan(cx + x, cz + 19.9, false)); run(gx + 3.6, 20, x => fpan(cx + x, cz + 19.9, false)); // front, gap for the barrier
  // roadside barriers (user pack) with chevrons on each side of the entrance

  return lot;
}
// private warehouse yard (GDD §20.1/20.2): building at the back, private parking spots, delivery zones, fenced with a barrier
const whYards = [];
function blockWarehouse(cx, cz, bi, bj, size) {
  NOGREEN.push([cx - 19.8, cz - 19.8, cx + 19.8, cz + 19.8]);
  blockBase(cx, cz, { interior: 'StreetTile_1_A_1' });
  sidewalkProps(cx, cz, bi, bj, { excl: Object.assign(busExcl(bi, bj), { S: [[-5.5, 5.5]] }), noBays: true }); // trees on the sidewalk outside the fence, never inside the yard
  put('ParkingRoad_A_5', cx, SW - 0.3, cz + 20, 0);
  const nm = 'Building_Factory_1_A', f = footprint(nm, 0), w = f.maxx - f.minx, d = f.maxz - f.minz, x0 = cx - 19.5, z0 = cz - 19; // building in the back-left corner, the rest is truck yard
  put._raw = true; putAt(nm, x0, z0, SW, 0); put._raw = false; placed.push({ nm, x0, z0, x1: x0 + w, z1: z0 + d });
  flat(39, 38, cx, SW + 0.015, cz); // asphalt yard
  const Y = { cx, cz, size, door: new THREE.Vector3(cx, SW, z0 + d + 1.2) }; whYards.push(Y); 
  // painted bays sized for the pack trucks (~9.5 m): private parking 4.2 x 12 m at the back-right, delivery zones 4.5 x 10 m in front of the building
  const S = ECO.WAREHOUSE[size], box = (x, z, bw, bl, mat) => { flat(0.15, bl, x - bw / 2, SW + 0.03, z, mat); flat(0.15, bl, x + bw / 2, SW + 0.03, z, mat); flat(bw, 0.15, x, SW + 0.03, z - bl / 2, mat); };
  Y.bays = Array.from({ length: S.parking }, (_, k) => new THREE.Vector3(cx - 6 + k * 4.2 + 2.1, SW, cz - 13)); for (const p of Y.bays) box(p.x, p.z, 4.2, 12, paintMat);
  Y.zonesPos = Array.from({ length: S.zones }, (_, k) => new THREE.Vector3(cx - 17 + k * 4.6, SW, cz + 6.5)); for (const p of Y.zonesPos) box(p.x, p.z, 4.4, 10, paintMat);
  Y.lot = privateYard(cx, cz, 0, () => { const s = L.wh && L.wh['y' + whYards.indexOf(Y)]; return !!(s && s.mode); }, ECO.WAREHOUSE[size].n);
  groundSign('📦 ' + ECO.WAREHOUSE[size].n + ' (privé)', '#5d4037', cx - 12, cz + 19.2, 0);
}
function blockFactory(cx, cz, bi, bj, big) {
  { const pos = new THREE.Vector3(cx + 6, SW, cz + 21); const mk = makeMarker(0xffb74d, 6); mk.position.copy(pos); jobSpots.push({ kind: 'factory', big: !!big, owner: big ? 'Groupe Cartoon Industries' : null, def: { label: big ? '🏭 Groupe Cartoon Industries' : '🏭 Usine', sell: true }, pos, mk }); groundSign(big ? '🏭 Groupe Cartoon Industries · achat ressources' : '🏭 Usine · achat ressources', '#6d4c41', cx - 4, cz + 19.2, 0); }
  blockBase(cx, cz, { interior: 'StreetTile_1_A_1' });
  sidewalkProps(cx, cz, bi, bj, { excl: Object.assign(busExcl(bi, bj), { S: [[-4.2, 4.2]] }), noBays: true });
  privateYard(cx, cz, 0, big ? () => true : () => !!myCompany(), big ? 'Groupe Cartoon Industries' : 'Usine');
  if (big) {
    putAt('Building_Factory_4_A', cx - 20, cz - 20, SW, 0);
    put('ChimneyPowerPlant_3_A', cx + 14, SW, cz + 13, 0); smokers.push(new THREE.Vector3(cx + 14, SW + 30, cz + 13));
    put('ChimneyPowerPlant_2_A', cx + 14, SW, cz + 2, 0); smokers.push(new THREE.Vector3(cx + 14, SW + 19.5, cz + 2));
    putC('GasTank_2_A', cx + 10, cz - 12, SW, 0);
    smokers.push(...stackTops('Building_Factory_4_A', cx - 20, cz - 20));
  } else {
    putAt('Building_Factory_4_A', cx - 20, cz - 20, SW, 0); // the factory model is reserved for factories
    for (let i = 0; i < 6; i++) put(pick(['Container_1_1', 'Container_1_2', 'Container_1_3', 'Container_1_4']), cx - 16 + i * 3, SW + (i % 3 === 0 ? 1.9 : 0) * 0, cz + 14, 0);
    put('GasTank_1_A', cx + 9, SW, cz + 13, 0);
    put('ChimneyPowerPlant_3_A', cx + 15, SW, cz + 4, 0); smokers.push(new THREE.Vector3(cx + 15, SW + 30, cz + 4));
    put('ChimneyPowerPlant_2_A', cx + 15, SW, cz - 6, 0); smokers.push(new THREE.Vector3(cx + 15, SW + 19.5, cz - 6));
    smokers.push(...stackTops('Building_Factory_4_A', cx - 20, cz - 20));
  }
  for (let i = 0; i < 8; i++) put(pick(['Pallet_1_1', 'Barrel_1_1', 'WoodStock_1', 'PipesBulk']), cx + rr(-18, 18), SW, cz + rr(5, 18), rr(0, 6));
  put('ForkLift', cx - 4, SW, cz + 8, 1.2);
}

const consLots = [];
function blockConstruction(cx, cz, bi, bj) {
  consLots.push([cx, cz]);
  blockBase(cx, cz, { interior: 'none' });
  sidewalkProps(cx, cz, bi, bj, { excl: busExcl(bi, bj), noBays: true });
  const g = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.MeshStandardMaterial({ color: 0xc9a46a, roughness: 1 }));
  g.rotation.x = -Math.PI / 2; g.position.set(cx, SW + 0.01, cz); g.receiveShadow = true; scene.add(g);
  putC('Fundaments_3_1', cx - 6, cz - 4, SW, 0);
  for (let i = 0; i < 6; i++) put('Pilar_A_1', cx - 9 + (i % 3) * 3.5, SW + 2.39, cz - 8 + Math.floor(i / 3) * 8, 0);
  put('Crane', cx + 8, SW, cz - 12, 0.4);
  put('Scaffolding_A_1', cx - 15, SW, cz + 8, 0);
  put('ConcrateTruck', cx + 10, SW, cz + 8, 0.3);
  put('SandHill_1_1', cx + 14, SW, cz - 2, 0);
  put('Generator_1_A', cx - 14, SW, cz + 15, 0);
  put('RubbleContainer_A_1', cx + 2, SW, cz + 14, Math.PI / 2);
  put('ConcrateSlabs_A_1_1', cx - 2, SW, cz + 6, 0);
  for (let i = 0; i < 8; i++) put('Cone_1', cx + rr(-18, 18), SW, cz + rr(-18, 18), 0);
  for (let t = -18; t <= 18; t += 4.1) { put('Barier_1_1', cx - 19.8, SW, cz + t, 0); put('Barier_1_1', cx + 19.8, SW, cz + t, 0); put('Barier_1_1', cx + t, SW, cz - 19.8, Math.PI / 2); if (Math.abs(t) > 5) put('Barier_1_1', cx + t, SW, cz + 19.8, Math.PI / 2); }
}

function blockMall(cx, cz, bi, bj) {
  blockBase(cx, cz, { interior: 'StreetTile_1_A_1' });
  sidewalkProps(cx, cz, bi, bj);
  putC('Building_22_1_A', cx, cz - 3, SW, faceRot('Building_22_1_A', 0));
  for (let t = -16; t <= 16; t += 8) put('Tree_A_5', cx + t, SW, cz + 18, rr(0, 6), 1.5);
}

// ---------------------------------------------------------------- ground & sky
// ================================================================ WORLD MAP (phase 8 · step 1: terrain, water, mountains, main roads, tolls)
// Square map ±1500 m. Main city in the centre; Ville Nord / Ouest (desert) / Est / Portuaire (sea, south) around it.
// Mountains close north, east and west; the sea is the natural limit to the south. Terrain = simple geometry (user approved), props from the packs.
// 8 km x 8 km world (about 2 minutes of motorway between two cities): main city in the centre, the 4 towns 3 km away
const WORLD = { R: 4300, play: 4000, seaZ: 3600, beachZ: 3450, desertX: -2000, ringR: 560,
  cities: { nord: [28, -3000], ouest: [-3000, 28], est: [3000, 28], port: [28, 3200] }, townN: 6, // town grids are aligned on the motorway (x or z = lineX(8) = 28)
  lakes: [['Lac Nord', -988, -1820, 208], ['Lac Ouest', -1700, 1092, 192], ['Lac Est', 1976, 1092, 208]],
  tolls: [],
  // GDD §12-14 / §21.3.1: zones between the cities. rect = [x0, z0, x1, z1]; road = access from a motorway exit (villages, farm) or a short drive from the outer road (quarries)
  villages: [
    { n: 'Village des Pins', road: [[18, -2288], [-330, -2288]], station: true },
    { n: 'Village du Lac', road: [[-1500, 18], [-1500, -340]], station: false },
    { n: 'Village de la Plage', road: [[38, 2210], [400, 2210]], station: true },
    { n: 'Village du Moulin', road: [[18, 1820], [-380, 1820]], station: false } ],
  farm: { n: 'Valley Farm', rect: [1928, -1167, 2128, -1017], road: [[2028, 18], [2028, -1017]] },
  forests: [{ n: 'Forêt du Nord-Ouest', rect: [-1713, -2905, -1407, -2685], depot: [-1560, -2665] }, { n: 'Forêt du Nord', rect: [1017, -2112, 1323, -1892], depot: [1170, -1872] },
    { n: 'Forêt de l’Est', rect: [2397, 1340, 2703, 1560], depot: [2550, 1320] }, { n: 'Forêt du Sud', rect: [-1505, 2417, -1199, 2637], depot: [-1352, 2397] }],
  // the same airport (user airport pack) for every city: runway centre rx, rz; a = layout angle (0: runway along X, terminal to the south);
  // gate = point of the city road grid where its access road starts, via = access road to the entrance of the car park
  airports: [
    { c: 'Ville Principale', rx: 480, rz: -620, a: 0, gate: [420, -364], via: [[480, -364], [480, -452]] },
    { c: 'Ville Nord', rx: 500, rz: -2960, a: 0, gate: [196, -2832], via: [[196, -2724], [500, -2724], [500, -2736]] },
    { c: 'Ville Ouest', rx: -2950, rz: -520, a: Math.PI / 2, gate: [-2832, -140], via: [[-2832, -176], [-2770, -176], [-2770, -520], [-2782, -520]] },
    { c: 'Ville Est', rx: 2810, rz: 530, a: Math.PI / 2, gate: [3000, 196], via: [[3000, 530], [2978, 530]], road: [[2996, 530], [2978, 530]] },
    { c: 'Ville Portuaire', rx: 430, rz: 2750, a: 0, gate: [196, 3032], via: [[196, 2930], [430, 2930], [430, 2918]] }],
  quarries: [{ n: 'Carrière d’argile', res: ['argile', 'or'], rect: [-2680, 856, -2520, 1016], road: [[-2996, 936], [-2680, 936]], ground: 0xb07a52 },
    { n: 'Carrière de sable', res: ['sable', 'cuivre', 'argent'], rect: [-2680, 1532, -2520, 1692], road: [[-2996, 1612], [-2680, 1612]], ground: 0xe3cc8f },
    { n: 'Carrière de pierre', res: ['pierre', 'fer'], rect: [2680, -1692, 2820, -1532], road: [[2466, -1612], [2680, -1612]], ground: 0xbcaaa4 }],
  outer: [[1976, -2990], [2990, 1976], [-2990, 2912], [-2990, -1976]] }; // corners of the outer road between neighbouring cities
// every zone rectangle (villages: around the end of their road) for scenery, map and checks
// ---- railway (user RailwayDepot pack, scale 2.5): freight loop along the outer edge of the map, past the industrial zones of the 4 towns
const RWS = 2.5, RAIL = { pts: [], len: [], total: 0, train: [] };
function railLoop() { const x0 = -3230, x1 = 3230, z0 = -3230, z1 = 3420, r = 140, P2 = [], arc = (cx, cz, a0) => { for (let k = 0; k <= 12; k++) { const a = a0 + k / 12 * Math.PI / 2; P2.push([cx + Math.cos(a) * r, cz + Math.sin(a) * r]); } };
  arc(x0 + r, z0 + r, Math.PI); arc(x1 - r, z0 + r, -Math.PI / 2); arc(x1 - r, z1 - r, 0); arc(x0 + r, z1 - r, Math.PI / 2); return P2; }
function buildRailway() {
  const P2 = railLoop(), ballast = new THREE.MeshStandardMaterial({ color: 0x8b8178, roughness: 1 }); ribbon(P2, 7, ballast, 0.04, true); WORLD_ROADS.push({ pts: P2, closed: true, w: 9, rail: true });
  const L2 = P2.concat([P2[0]]), RL = proto.RW_rails_01 ? 'RW_rails_01' : null, seg = proto.RW_rails_01 ? (proto.RW_rails_01.bb.max.z - proto.RW_rails_01.bb.min.z) * RWS : 20; let acc = 0;
  for (let i = 0; i + 1 < L2.length; i++) { const [ax, az] = L2[i], [bx, bz] = L2[i + 1], L = Math.hypot(bx - ax, bz - az), rot = Math.atan2(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / seg)); // pieces overlap a little: no gap
    RAIL.pts.push(new THREE.Vector3(ax, 0, az)); RAIL.len.push(acc); acc += L;
    if (RL) for (let k = 0; k < n; k++) { const s = (k + 0.5) / n; put._raw = 1; put(RL, ax + (bx - ax) * s, 0.06, az + (bz - az) * s, rot, RWS, RWS * (L / n) / seg > 0 ? RWS : RWS); put._raw = 0; }
    if (proto.RW_electric_pole_01) for (let s = 30; s < L - 10; s += 70) { const ux = (bx - ax) / L, uz = (bz - az) / L; put('RW_electric_pole_01', ax + ux * s - uz * 4.5, 0.05, az + uz * s + ux * 4.5, rot + Math.PI / 2, RWS); } }
  RAIL.total = acc; 
}
const PARK_ENDS = []; // road ends that open onto a car park (allowed dead ends)
function railStation(c, x, z, rot) { // freight station of an industrial zone: station building, platform, signal, cargo depot (same depot as the other depots) on the town side
  const s = Math.sin(rot), co = Math.cos(rot), at = (a, w) => [x + co * a + s * w, z - s * a + co * w]; // a along the track, w toward the town
  { const [px, pz] = at(0, 16); if (proto.RW_railway_station_01) { put._raw = 1; put('RW_railway_station_01', px, 0.05, pz + 0, rot, 1.4); put._raw = 0; propCollider('RW_railway_station_01', px, pz, rot, 1.4); } }
  if (proto.RW_platform) for (let a = -24; a <= 24; a += 5) { const [px, pz] = at(a, 5); put._raw = 1; put('RW_platform', px, 0.05, pz, rot, RWS); put._raw = 0; }
  if (proto.RW_railway_traffic_light_01) for (const a of [-34, 34]) { const [px, pz] = at(a, -6); put('RW_railway_traffic_light_01', px, 0.05, pz, rot, RWS); }
  { const [px, pz] = at(32, 24); airCargo(c, px, pz, rot, 'rail'); }
  // station forecourt: car park in front of the station, a service road along the track joined to the town grid, the town's reserved dealership model with its own car park
  const T0 = Object.values(WORLD.cities).reduce((b, q) => Math.hypot(q[0] - x, q[1] - z) < Math.hypot(b[0] - x, b[1] - z) ? q : b), TH0 = WORLD.townN * P / 2;
  let wEdge = 40; while (wEdge < 200) { const [qx, qz] = at(0, wEdge); if (Math.abs(qx - T0[0]) < TH0 && Math.abs(qz - T0[1]) < TH0) break; wEdge += 1; }
  const pave = (a0, a1, w0, w1) => { put._raw = 1; for (let a = a0 + 1; a < a1; a += 2) for (let w = w0 + 1; w < w1; w += 2) { const [px, pz] = at(a, w); put('StreetTile_1_A_1', px, worldH(px, pz) + 0.02, pz, rot); } put._raw = 0;
    const P4 = [at(a0, w0), at(a1, w1)]; NOGREEN.push([Math.min(P4[0][0], P4[1][0]) - 2, Math.min(P4[0][1], P4[1][1]) - 2, Math.max(P4[0][0], P4[1][0]) + 2, Math.max(P4[0][1], P4[1][1]) + 2]); };
  const PRIV = CARS.filter(n => !/Police|Ambul|Taxi|SWAT|SMAT|S_M_A_T|Fire|Truck|Post|Van|Bus|Tow|Garbage|Army|Tractor|Ice|Food|Mail/i.test(n)), POOL = PRIV.length ? PRIV : CARS;
  pave(-14, 14, 26, 37); for (const w of [28.5, 34.5]) for (let a = -12; a <= 12.01; a += 3.2) if (chance(0.6)) { const [px, pz] = at(a, w); parkCar(pick(POOL), px, pz, rot + (w < 30 ? Math.PI : 0), worldH(px, pz) + 0.37); } // station car park
  road([at(-58, 41), at(0, 41)]); PARK_ENDS.push(at(-58, 41)); road([at(0, 41), at(0, wEdge + 3)]); // service road + access from the town
  { const DM = desigModel('concession'); if (DM) { const r = faceRot(DM, rot), [bx, bz] = at(-40, 29.4); putC(DM, bx, bz, 0, r); const f = footprint(DM, r), hw = (f.maxx - f.minx) / 2, hd = (f.maxz - f.minz) / 2; placed.push({ nm: DM, x0: bx - hw, z0: bz - hd, x1: bx + hw, z1: bz + hd }); extraCols.push([bx - hw, bz - hd, bx + hw, bz + hd]); }
    pave(-90, -57, 20, 39); for (const w of [23, 29, 35]) for (let a = -88; a <= -59; a += 3.2) { const [px, pz] = at(a, w); parkCar(pick(POOL), px, pz, rot, worldH(px, pz) + 0.37); } // cars on show
    const [mx, mz] = at(-40, 40.2), pos = new THREE.Vector3(mx, SW, mz), mk = makeMarker(0xc62828, 4); mk.position.copy(pos);
    const [dx2, dz2] = at(-73, 37); jobSpots.push({ kind: 'dealer', def: { label: '🚗 Concession de la gare · ' + c }, pos, mk, door: { x: dx2, z: dz2, out: [-s, -co], service: 'concession' } });
  }

}
function buildRailStations() { const H = WORLD.townN * P / 2, C = WORLD.cities;
  railStation('Ville Nord', C.nord[0] + 28, -3230, 0); railStation('Ville Ouest', -3230, C.ouest[1] + 28, Math.PI / 2); railStation('Ville Est', 3230, C.est[1] - 28, -Math.PI / 2); railStation('Ville Portuaire', C.port[0] + 28, 3420, Math.PI);
  // the freight train: locomotive + 5 wagons (pack models), running round the loop
  const parts = ['RW_freight_train_01', 'RW_railway_carriage_01', 'RW_railway_carriage_02', 'RW_railway_carriage_01', 'RW_railway_carriage_02', 'RW_railway_carriage_01'].filter(n => proto[n]);
  let off = 0; for (const n of parts) { const o = makeObject(n); o.scale.setScalar(RWS); scene.add(o); const len = (proto[n].bb.max.z - proto[n].bb.min.z) * RWS + 0.8; RAIL.train.push({ o, off: off + len / 2 }); off += len; }
  RAIL.s = 0;
}
function railAt(s) { const T = RAIL.total, P2 = RAIL.pts; s = ((s % T) + T) % T; let i = 0; while (i + 1 < P2.length && RAIL.len[i + 1] <= s) i++; const a = P2[i], b = P2[(i + 1) % P2.length], L = a.distanceTo(b), k = (s - RAIL.len[i]) / L; return { p: a.clone().lerp(b, k), rot: Math.atan2(b.x - a.x, b.z - a.z) }; }
function updateTrain(dt) { if (!RAIL.train.length || !RAIL.total) return; RAIL.s += dt * 25; for (const c of RAIL.train) { const q = railAt(RAIL.s - c.off); c.o.position.set(q.p.x, 0.32, q.p.z); c.o.rotation.y = q.rot; } }
const RWY = 135; // one pack runway piece once scaled
const AP_TILES = 4; // runway = 4 pack pieces = 540 m
const apW = (A, u, w) => [A.rx + u * Math.cos(A.a) + w * Math.sin(A.a), A.rz - u * Math.sin(A.a) + w * Math.cos(A.a)]; // airport layout (u along the runway, w toward the terminal) -> world
const apRect = (A, u0, w0, u1, w1) => { const p = [apW(A, u0, w0), apW(A, u1, w1), apW(A, u0, w1), apW(A, u1, w0)]; return [Math.min(...p.map(q => q[0])), Math.min(...p.map(q => q[1])), Math.max(...p.map(q => q[0])), Math.max(...p.map(q => q[1]))]; };
function worldZones() { const W = WORLD, z = [];
  for (const v of W.villages) { const [a, b] = v.road.slice(-2), L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, s = [b[0] - ux * 190, b[1] - uz * 190];
    z.push({ k: 'village', n: v.n, v, rect: [Math.min(s[0], b[0]) - 40, Math.min(s[1], b[1]) - 40, Math.max(s[0], b[0]) + 40, Math.max(s[1], b[1]) + 40] }); }
  for (const A of W.airports) { z.push({ k: 'air', n: 'Aéroport ' + A.c, rect: apRect(A, -295, -42, 295, 96) }); z.push({ k: 'air', n: 'Aéroport ' + A.c, rect: apRect(A, -112, 96, 112, 176) }); }
  z.push({ k: 'farm', n: W.farm.n, rect: W.farm.rect }); for (const f of W.forests) z.push({ k: 'forest', n: f.n, rect: f.rect, f }); for (const q of W.quarries) z.push({ k: 'quarry', n: q.n, rect: q.rect, q });
  return z; }
// ---- terrain: value noise, relief (hills / dunes) flattened around roads, towns and zones, desert blend
const TERRAIN = { ready: false, cell: 12.5, n: 0, o: -4600, size: 9200, F: null, tiles: [], TS: 400 };
function hash2(i, j) { let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
function vnoise(x, z) { const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, ux = fx * fx * (3 - 2 * fx), uz = fz * fz * (3 - 2 * fz);
  const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1); return (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz) * 2 - 1; }
const fbm = (x, z) => vnoise(x, z) * 0.6 + vnoise(x * 2.1 + 17, z * 2.1 - 9) * 0.28 + vnoise(x * 4.3 - 5, z * 4.3 + 31) * 0.12;
const smooth = (e0, e1, v) => { const k = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return k * k * (3 - 2 * k); };
const desertW = (x, z) => smooth(WORLD.desertX + 80 + fbm(z / 320, 3.7) * 150, WORLD.desertX - 90 + fbm(z / 320, 3.7) * 150, x - fbm(x / 70, z / 70) * 35); // 1 = desert, soft irregular border
const flatF = (x, z) => { const T = TERRAIN; if (!T.F) return 0; const gx = (x - T.o) / T.cell, gz = (z - T.o) / T.cell, i = Math.max(0, Math.min(T.n - 2, Math.floor(gx))), j = Math.max(0, Math.min(T.n - 2, Math.floor(gz))), fx = Math.max(0, Math.min(1, gx - i)), fz = Math.max(0, Math.min(1, gz - j)), F = T.F, n = T.n;
  return (F[j * n + i] * (1 - fx) + F[j * n + i + 1] * fx) * (1 - fz) + (F[(j + 1) * n + i] * (1 - fx) + F[(j + 1) * n + i + 1] * fx) * fz; };
// biomes: desert (west), coast (south band), plains around the cities, forested hills everywhere else
const coastW = (x, z) => smooth(WORLD.beachZ - 900 + fbm(x / 400, 9) * 200, WORLD.beachZ - 450, z);
const plainW = (x, z) => { let m = smooth(HALF + 950, HALF + 500, Math.max(Math.abs(x), Math.abs(z))); for (const [cx, cz] of Object.values(WORLD.cities)) m = Math.max(m, smooth(1000, 520, Math.hypot(x - cx, z - cz) + fbm(x / 300, z / 300) * 150)); return m; };
const terrace = (b, step, sharp) => { const q = b / step, i = Math.floor(q); return (i + smooth(1 - sharp, 1, q - i)) * step; };
function biomeW(x, z) { const d = desertW(x, z), c = coastW(x, z) * (1 - d), p = plainW(x, z) * (1 - d) * (1 - c * 0.5); return { d, c, p, f: Math.max(0, 1 - d - c - p) }; }
function quarryRim(x, z) { let h = 0; for (const q of WORLD.quarries) { const [a, b, c, d] = q.rect, e = Math.hypot(Math.max(a - x, 0, x - c), Math.max(b - z, 0, z - d)); if (e > 260) continue;
  h = Math.max(h, terrace(smooth(8, 70, e) * (1 - smooth(170, 260, e)) * (22 + vnoise(x / 40, z / 40) * 6), 6, 0.06)); } return h; }
function reliefH(x, z) { const B = biomeW(x, z), qr = quarryRim(x, z); if (qr > 0.01) return Math.max(qr, reliefH0(x, z, B)); return reliefH0(x, z, B); }
function reliefH0(x, z, B) {
  const ramp = smooth(0.25, 0.55, vnoise(x / 180 - 13, z / 180 + 21)), sh = 0.05 + ramp * 0.6; // mostly sharp cliffs, a gentle ramp here and there
  const plain = terrace(Math.max(0, fbm(x / 330, z / 330) + 0.3) * 13, 4, Math.max(sh, 0.12));
  const forest = terrace(Math.max(0, fbm(x / 420 + 3, z / 420 - 5) * 0.8 + vnoise(x / 150, z / 150) * 0.35 + 0.35) * 52, 7, sh);
  const dunes = Math.pow(1 - Math.abs(vnoise(x / 110 + 40, z / 160 - 7)), 2.2) * 11 + vnoise(x / 30, z / 30) * 0.9 + 1, mesa = fbm(x / 260 - 20, z / 260 + 6) > 0.35 ? terrace((fbm(x / 260 - 20, z / 260 + 6) - 0.35) * 90, 8, 0.12) : 0;
  const cliffs = terrace(Math.max(0, fbm(x / 300 + 11, z / 300) + 0.45) * 30, 6, 0.15) * smooth(WORLD.beachZ - 20, WORLD.beachZ - 160, z); // coastal cliffs dropping to the beach
  return plain * B.p + forest * B.f + (dunes + mesa) * B.d + cliffs * B.c; }
const treeD = (x, z) => fbm(x / 230 + 5, z / 230 - 3) + fbm(x / 70 - 2, z / 70 + 9) * 0.25 - (fbm(x / 55 + 70, z / 55) > 0.5 ? 0.6 : 0); // woods density (with clearings)
function worldH(x, z) { if (x > 5200) return 0; /* interiors are built out there, on a flat floor */ const m = mountainH(x, z); if (m > 0) return m; const L = levelAt(x, z); const h0 = L >= 0 ? L * HILL.H : (() => { const f = flatF(x, z); return f > 0.001 ? f * reliefH(x, z) : 0; })(); return h0 < RT ? Math.max(h0, embH(x, z)) : h0; }
// road embankment: the ground rises to just under the road surface along every road outside the towns and around the town edges (no road standing on the grass), then eases back over ~10 m
const EMB = { g: null, n: 0 }; let EMB_ON = false;
function embH(x, z) { const d = embD(x, z); const top = RT - 0.06; if (d <= 1.5) return top; if (d >= 11) return 0; const t = (d - 1.5) / 9.5; return top * (1 - t * t * (3 - 2 * t)); }
function embD(x, z) { if (!EMB_ON) return 1e9; 
  if (!EMB.g || EMB.n !== WORLD_ROADS.length) { EMB.n = WORLD_ROADS.length; EMB.g = new Map(); const C = 64; for (const r of WORLD_ROADS) { if (r.rail || r.icx) continue; const P2 = r.closed ? r.pts.concat([r.pts[0]]) : r.pts; for (let i = 0; i + 1 < P2.length; i++) { const sg = [P2[i][0], P2[i][1], P2[i + 1][0], P2[i + 1][1], r.w / 2]; const R2 = r.w / 2 + 12;
      for (let gx = Math.floor((Math.min(sg[0], sg[2]) - R2) / C); gx <= Math.floor((Math.max(sg[0], sg[2]) + R2) / C); gx++) for (let gz = Math.floor((Math.min(sg[1], sg[3]) - R2) / C); gz <= Math.floor((Math.max(sg[1], sg[3]) + R2) / C); gz++) { const k = gx * 100003 + gz; let l = EMB.g.get(k); if (!l) EMB.g.set(k, l = []); l.push(sg); } } } }
  let d = 1e9; const top = RT - 0.06;
  const boxes = EMB.b || (EMB.b = Object.values(WORLD.cities).map(([cx, cz]) => [cx, cz, WORLD.townN * P / 2 + 6]).concat([[0, 0, HALF + 6]])); for (const [bx, bz, bh] of boxes) { const dd = Math.max(Math.abs(x - bx), Math.abs(z - bz)) - bh; if (dd < d) d = dd + 4; }
  const l = EMB.g.get(Math.floor(x / 64) * 100003 + Math.floor(z / 64)); if (l) for (const sg of l) { const dd = distSeg(x, z, sg) - sg[4]; if (dd < d) d = dd; }
  return d; }
// plateaus: the ground is split in 10 m cells, each at a whole level (6.67 m steps); the edges are dressed with the Hill_Top / Hill_Cliff modules (KayKit Forest Nature, scaled x3.33)
const HILL = { S: 10 / 3, C: 10, H: 20 / 3, LV: null, n: 0 };
function levelAt(x, z) { const L = HILL.LV; if (!L) return -1; const T = TERRAIN, i = Math.floor((x - T.o) / HILL.C), j = Math.floor((z - T.o) / HILL.C); if (i < 0 || j < 0 || i >= HILL.n || j >= HILL.n) return -1; return L[j * HILL.n + i]; }
function buildLevels() {
  const T = TERRAIN, C = HILL.C, n = HILL.n = Math.ceil(T.size / C), A = new Int8Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x = T.o + (i + 0.5) * C, z = T.o + (j + 0.5) * C;
    if (x > 5200 || mountainH(x, z) > 0 || z > WORLD.beachZ - 40) { A[j * n + i] = z > WORLD.beachZ - 40 && mountainH(x, z) <= 0 ? 0 : -1; continue; }
    const f = flatF(x, z); if (f < 0.02) { A[j * n + i] = 0; continue; } if (desertW(x, z) > 0.45) { A[j * n + i] = -1; continue; }
    A[j * n + i] = Math.max(0, Math.min(12, Math.floor(f * reliefH(x, z) / HILL.H + 0.2))); }
  // opening (erode then dilate): no 1-cell spikes, slits or pillars, so every edge gets a proper module
  const op = (src, fn) => { const o = new Int8Array(src); for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const k = j * n + i; if (src[k] < 0) continue; let v = src[k]; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const w = src[k + dj * n + di]; if (w >= 0) v = fn(v, w); } o[k] = v; } return o; };
  let L = op(op(A, Math.min), Math.max); for (let k = 0; k < n * n; k++) if (A[k] === 0) L[k] = 0; // roads, towns, zones stay at 0
  HILL.LV = L;
}
function buildFlatGrid(feats) { // feats: segments [ax,az,bx,bz,halfwidth] and boxes [x0,z0,x1,z1]: ground kept flat on them, smooth rise from 10 m to 80 m away
  const T = TERRAIN, c = T.cell, n = T.n = Math.ceil(T.size / c) + 1, D = new Float32Array(n * n).fill(1e9), M = 160;
  const span = (a, b) => [Math.max(0, Math.floor((a - M - T.o) / c)), Math.min(n - 1, Math.ceil((b + M - T.o) / c))];
  for (const s of feats.seg) { const [ax, az, bx, bz, hw] = s, [i0, i1] = span(Math.min(ax, bx), Math.max(ax, bx)), [j0, j1] = span(Math.min(az, bz), Math.max(az, bz)), vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = T.o + i * c, z = T.o + j * c, k = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / L2)), d = Math.hypot(x - ax - vx * k, z - az - vz * k) - hw; if (d < D[j * n + i]) D[j * n + i] = d; } }
  for (const [x0, z0, x1, z1] of feats.box) { const [i0, i1] = span(x0, x1), [j0, j1] = span(z0, z1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const x = T.o + i * c, z = T.o + j * c, d = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)); if (d < D[j * n + i]) D[j * n + i] = d; } }
  T.F = new Float32Array(n * n); for (let k = 0; k < n * n; k++) { const z = T.o + Math.floor(k / n) * c; T.F[k] = z > WORLD.beachZ - 15 ? 0 : smooth(10, 60, D[k]); }
  T.ready = true; buildLevels();
}
// ---- terrain tiles (400 m): low-poly flat shading, coarse mesh everywhere, a fine mesh only near the camera
let terrainMat = null;
function terrainColor(x, z, h, slope, c, out) {
  const B = biomeW(x, z), v = fbm(x / 160, z / 160);
  if (z > WORLD.beachZ - 15 && mountainH(x, z) <= 0) { out.setHex(0xf3dfa6); return 0; }
  if (slope > 0.45 && h > 1.0) { const band = Math.floor(h / 2.2) % 3; out.setHex(B.d > 0.5 ? [0xc98b55, 0xb7774a, 0xd9a06a][band] : [0x9a9088, 0x857b72, 0xaaa199][band]); return 0; } // cliff faces: rock strata
  if (h > 60) { out.setHex(0x8a8278).lerp(c.snow, Math.max(0, (h - 150) / 60)); return 0; }
  out.copy(c.g).lerp(v > 0 ? c.gl : c.gd, Math.min(1, Math.abs(v) * 1.5)).lerp(c.fd, B.f * 0.55).lerp(c.pl, B.p * 0.35).lerp(c.dry, smooth(0.05, 0.6, B.d) * (1 - smooth(0.6, 0.95, B.d)) * 0.9);
  if (B.c > 0.3) out.lerp(c.coast, (B.c - 0.3) * 0.5);
  return smooth(0.35, 0.85, B.d + fbm(x / 45, z / 45) * 0.12); // sand texture weight
}
function terrainTile(x0, z0, size, cells) {
  const geo = new THREE.PlaneGeometry(size, size, cells, cells); geo.rotateX(-Math.PI / 2); geo.translate(x0 + size / 2, 0, z0 + size / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3), sand = new Float32Array(pos.count), o = new THREE.Color(), d = size / cells;
  const C = terrainTile.C || (terrainTile.C = { g: new THREE.Color(0x79c64b), gd: new THREE.Color(0x5ea83c), gl: new THREE.Color(0x96d25c), dry: new THREE.Color(0xb9bf63), fd: new THREE.Color(0x4f9a36), pl: new THREE.Color(0x9fd665), coast: new THREE.Color(0xa8d27a), snow: new THREE.Color(0xf4f4f4) });
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i), z = pos.getZ(i), m = mountainH(x, z); let h = worldH(x, z); { let lo = 99; for (const e of [[-0.05, -0.05], [0.05, -0.05], [-0.05, 0.05], [0.05, 0.05]]) { const L = levelAt(x + e[0], z + e[1]); if (L >= 0 && L < lo) lo = L; } if (lo < 99 && m <= 0) h = lo * HILL.H; } pos.setY(i, m > 0 ? m : h > 0.01 ? h - 0.02 : -0.08);
    const slope = (Math.abs(worldH(x + d, z) - h) + Math.abs(worldH(x, z + d) - h)) / d; sand[i] = terrainColor(x, z, m > 0 ? m : h, slope, C, o); col[i * 3] = o.r; col[i * 3 + 1] = o.g; col[i * 3 + 2] = o.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setAttribute('sandW', new THREE.BufferAttribute(sand, 1)); geo.computeVertexNormals();
  const me = new THREE.Mesh(geo, terrainMat); me.receiveShadow = true; me.userData.terrain = 1; me.userData.dyn = 1; me.matrixAutoUpdate = false; me.updateMatrix(); return me;
}
function buildTerrainTiles() {
  const tx = texLoader.load(BASE + 'tex/sand_desert.png'); tx.wrapS = tx.wrapT = THREE.RepeatWrapping; tx.colorSpace = THREE.SRGBColorSpace;
  terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });
  terrainMat.onBeforeCompile = (sh) => { sh.uniforms.sandMap = { value: tx };
    sh.vertexShader = 'attribute float sandW;\nvarying float vSandW;\nvarying vec2 vSandUv;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvSandW = sandW; vSandUv = (modelMatrix * vec4(position, 1.0)).xz / 12.0;');
    sh.fragmentShader = 'uniform sampler2D sandMap;\nvarying float vSandW;\nvarying vec2 vSandUv;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, texture2D(sandMap, vSandUv).rgb, vSandW);'); };
  const T = TERRAIN, n = Math.ceil(T.size / T.TS);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const x0 = T.o + i * T.TS, z0 = T.o + j * T.TS; if (z0 > WORLD.seaZ + 300) continue; const lo = terrainTile(x0, z0, T.TS, 40); scene.add(lo); T.tiles.push({ x0, z0, lo, hi: null, cx: x0 + T.TS / 2, cz: z0 + T.TS / 2 }); }
}
let terrT = 0;
function updateTerrainLOD(dt) { // the 10 m terrain already follows the plateau cells: no fine mesh to build any more; tiles far beyond the fog are hidden
  terrT -= dt; if (terrT > 0) return; terrT = 0.3; const T = TERRAIN, cx = camera.position.x, cz = camera.position.z, far = Math.max(450, (QS.far || 600) * 2.2);
  for (const tl of T.tiles) { const d = Math.max(Math.abs(cx - tl.cx), Math.abs(cz - tl.cz)) - T.TS / 2; tl.lo.visible = d < far || (game.freeCam && camera.position.y > 120); if (tl.hi) tl.hi.visible = false; }
}
function cliffBlock(ax, az, bx, bz) { const d = Math.hypot(bx - ax, bz - az); if (d < 1e-4 || (Math.abs(bx) < HALF + 10 && Math.abs(bz) < HALF + 10)) return false; return (worldH(bx, bz) - worldH(ax, az)) / d > 1.1; } // cliff faces cannot be climbed (on foot or by car)
const mountainH = (x, z) => { // height of the border mountains (0 inside the playable square, none on the sea side)
  const W = WORLD, d = Math.max(-z - W.play, Math.abs(x) - W.play); if (z > W.beachZ - 40 && Math.abs(x) < W.play) return 0;
  if (d <= 0) return 0; const n = Math.sin(x * 0.013) * Math.cos(z * 0.011) * 0.5 + Math.sin(x * 0.031 + z * 0.027) * 0.3 + 0.8;
  return Math.min(1, d / 90) * (70 + 120 * n) * (z > W.beachZ - 40 ? Math.max(0, 1 - (z - W.beachZ + 40) / 120) : 1);
};
function worldClamp(p) { if (inside || p.x > 5200) return; /* interiors live outside the map */ const W = WORLD; p.x = Math.max(-W.play, Math.min(W.play, p.x)); p.z = Math.max(-W.play, Math.min(W.seaZ - 25, p.z)); }
function ribbon(pts, w, mat, y = 0.03, closed = false) { // flat strip following a polyline
  const pos = [], idx = [], P = closed ? pts.concat([pts[0]]) : pts;
  for (let i = 0; i < P.length; i++) { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]; let dx = b[0] - a[0], dz = b[1] - a[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; pos.push(P[i][0] - dz * w / 2, y, P[i][1] + dx * w / 2, P[i][0] + dz * w / 2, y, P[i][1] - dx * w / 2); if (i) { const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); if (g.attributes.normal.array[1] < 0) { for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]]; g.setIndex(idx); g.computeVertexNormals(); }
  const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m); return m;
}
const roadMat = new THREE.MeshStandardMaterial({ color: 0x3d4047, roughness: 0.95 }), lineMat = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.8 }), yelMat = new THREE.MeshStandardMaterial({ color: 0xf5c518, roughness: 0.8 });
const WORLD_ROADS = [];
// road tiles of the Roads pack (8 x 8 m, running along local Z), sunk so their surface is at ground level
const TILE_Y = 0; // outer roads and motorways at exactly the town road height (tile top = RT): no step where they meet
function tileRun(pts, closed, name, off = 0) { // lays tiles along a polyline (offset sideways by `off`), returns nothing
  const P = closed ? pts.concat([pts[0]]) : pts; put._raw = 1;
  const turn = (j) => { if (!closed && (j <= 0 || j >= P.length - 1)) return 0; const a = P[(j - 1 + P.length) % P.length], b = P[j], c = P[(j + 1) % P.length]; const a1 = Math.atan2(b[0] - a[0], b[1] - a[1]), a2 = Math.atan2(c[0] - b[0], c[1] - b[1]); let d = Math.abs(a2 - a1); if (d > Math.PI) d = 2 * Math.PI - d; return d; };
  // right-angle corners of an axis-aligned road: the pack's corner tile (Road_A_9), the straight runs stop 4 m before it
  const card = (dx, dz) => { const l = Math.hypot(dx, dz); if (Math.abs(dx) / l > 0.98) return [Math.sign(dx), 0]; if (Math.abs(dz) / l > 0.98) return [0, Math.sign(dz)]; return null; };
  const corner = new Set(); if (name === 'Road_A_2' && !off && proto.Road_A_9) for (let j = 0; j < P.length; j++) { if (Math.abs(turn(j) - Math.PI / 2) > 0.05) continue; const a = P[(j - 1 + P.length) % P.length], b = P[j], c = P[(j + 1) % P.length], d1 = card(a[0] - b[0], a[1] - b[1]), d2 = card(c[0] - b[0], c[1] - b[1]); if (!d1 || !d2) continue;
    const want = [d1.join(), d2.join()]; for (let k = 0; k < 4; k++) { const got = ['W', 'S'].map(d => rotDir(DIRS[d], k).join()); if (got.every(g => want.includes(g))) { put('Road_A_9', b[0], TILE_Y, b[1], k * Math.PI / 2); corner.add(j % (closed ? P.length - 1 : P.length)); break; } } }
  for (let i = 0; i + 1 < P.length; i++) { let [ax, az] = P[i], [bx, bz] = P[i + 1]; const L0 = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L0, uz = (bz - az) / L0, rot = Math.atan2(ux, uz);
    const c0 = corner.has(i % (closed ? P.length - 1 : P.length)) ? 4 : 0, c1 = corner.has((i + 1) % (closed ? P.length - 1 : P.length)) ? 4 : 0; ax += ux * c0; az += uz * c0; bx -= ux * c1; bz -= uz * c1; const L = L0 - c0 - c1; if (L < 0.5) continue;
    // in a bend the outer edge of two consecutive tiles opens a wedge: the tiles of a bent segment are stretched just enough to cover it (asset tiles only, no underlay)
    const th = Math.max(c0 ? 0 : turn(i), c1 ? 0 : turn(i + 1)), n = Math.max(1, Math.round(L / 7.9)), st = L / n, sz = Math.min(1.6, (st + (Math.abs(off) + 4) * th * 1.1) / 8 + 0.01);
    put._sz = sz * 8 > st * 1.02 + 0.08 ? sz * 8 / 8 : st / 8 + 0.005; for (let k = 0; k < n; k++) { const s = st * (k + 0.5); put(name, ax + ux * s + uz * off, TILE_Y + (th > 0.01 ? ((i + k) % 2) * 0.004 : 0), az + uz * s - ux * off, rot, 1, 1); } put._sz = 0; }
  put._raw = 0;
}
function road(pts, closed = false) { // two-way country road (Road_A_2: one lane each way); tiled in flushRoads() once the whole network is known, so every junction gets its pack piece
  const r = { pts: pts.map(p => [p[0], p[1]]), closed, w: 8 }; WORLD_ROADS.push(r); if (ROADS_FLUSHED) tileRun(r.pts, closed, 'Road_A_2'); else RDEFER.push(r);
}
const RDEFER = [], HDEFER = [], GRIDJ = new Map(); let ROADS_FLUSHED = false; // GRIDJ: town / city grid nodes where an outer road or motorway joins (extra arm on the node piece)
const gridKey = (x, z) => Math.round(x) + ',' + Math.round(z);
// grid nodes of the town / city edges near a point (the grid lines of the main city and of the 4 towns)
function gridNodeNear(x, z, tol) { const boxes = [[0, 0, HALF, N]].concat(Object.values(WORLD.cities).map(([cx, cz]) => [cx, cz, WORLD.townN * P / 2, WORLD.townN]));
  for (const [cx, cz, h, n] of boxes) { if (Math.abs(x - cx) > h + tol + 1 || Math.abs(z - cz) > h + tol + 1) continue; const gx = cx - h + Math.round((x - cx + h) / P) * P, gz = cz - h + Math.round((z - cz + h) / P) * P;
    if (Math.abs(gx - cx) > h + 0.1 || Math.abs(gz - cz) > h + 0.1) continue; const onEdge = Math.abs(Math.abs(gx - cx) - h) < 0.1 || Math.abs(Math.abs(gz - cz) - h) < 0.1; if (onEdge && Math.hypot(gx - x, gz - z) < tol) return [gx, gz]; } return null; }
// orientation of a 4-way / T / corner pack piece from the world directions of its arms (snapped to the piece's square)
function junctionPiece(x, z, angs, y = TILE_Y) { // angs: world angles (atan2(dx, dz)) of the arms
  const th = angs[0], loc = new Set(angs.map(a => { let d = Math.round((a - th) / (Math.PI / 2)); return ((d % 4) + 4) % 4; })), cnt = loc.size; if (cnt < 2) return;
  // local arm k (0..3) points along th + k·90°; DIRS-style vectors of the pieces in the frame rotated by th
  const dirOf = (k) => [Math.round(Math.sin(th + k * Math.PI / 2)), Math.round(Math.cos(th + k * Math.PI / 2))];
  const piece = cnt === 4 ? 'Road_A_7' : cnt === 3 ? 'Road_A_5' : [...loc].some(k => (k + 2) % 4 !== [...loc][0] && k !== [...loc][0]) ? 'Road_A_9' : null; if (!piece || !proto[piece]) return;
  if (cnt === 4) { put._raw = 1; put(piece, x, y, z, th); put._raw = 0; return; }
  const want = [...loc].map(k => { const a = th + k * Math.PI / 2; return [Math.sin(a), Math.cos(a)]; }), base = cnt === 3 ? ['N', 'S', 'E'] : ['W', 'S'];
  for (let k = 0; k < 4; k++) { const r = k * Math.PI / 2 + th; // rotate the base arms of the piece by r (three.js y rotation of a local (x,z) vector: (x cos r + z sin r, -x sin r + z cos r))
    const got = base.map(d => { const [lx, lz] = DIRS[d]; return [lx * Math.cos(r) + lz * Math.sin(r), -lx * Math.sin(r) + lz * Math.cos(r)]; });
    if (got.every(g => want.some(w => Math.abs(w[0] - g[0]) < 0.3 && Math.abs(w[1] - g[1]) < 0.3))) { put._raw = 1; put(piece, x, y, z, r); put._raw = 0; return; } } }
// sub-polyline of pts between arc lengths a and b
function polySlice(pts, a, b) { const out = []; let acc = 0; for (let i = 0; i + 1 < pts.length; i++) { const [x0, z0] = pts[i], [x1, z1] = pts[i + 1], L = Math.hypot(x1 - x0, z1 - z0); if (L < 1e-6) continue;
    const s0 = Math.max(a, acc), s1 = Math.min(b, acc + L); if (s1 > s0) { const p0 = [x0 + (x1 - x0) * (s0 - acc) / L, z0 + (z1 - z0) * (s0 - acc) / L], p1 = [x0 + (x1 - x0) * (s1 - acc) / L, z0 + (z1 - z0) * (s1 - acc) / L]; if (!out.length || Math.hypot(out[out.length - 1][0] - p0[0], out[out.length - 1][1] - p0[1]) > 0.01) out.push(p0); out.push(p1); }
    acc += L; } return out; }
const polyLen = (pts) => pts.reduce((a, p, i) => i ? a + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0, 0);
function projOn(pts, x, z) { let best = { d: 1e9 }, acc = 0; for (let i = 0; i + 1 < pts.length; i++) { const [ax2, az2] = pts[i], [bx2, bz2] = pts[i + 1], vx = bx2 - ax2, vz = bz2 - az2, L2 = vx * vx + vz * vz || 1, t = Math.max(0, Math.min(1, ((x - ax2) * vx + (z - az2) * vz) / L2)), px = ax2 + vx * t, pz = az2 + vz * t, d = Math.hypot(x - px, z - pz), L = Math.sqrt(L2);
    if (d < best.d) best = { d, s: acc + t * L, x: px, z: pz, ang: Math.atan2(vx, vz) }; acc += L; } return best; }
// ================================================================ DIAMOND INTERCHANGES (Kenney pieces): ramps, bridge over the motorway, junctions, signs
// local frame: û = motorway direction, v̂ = right(û); on side q (=±1) traffic runs along q·û. In the side frame: t = q·u (travel direction), w = q·v (outwards)
const ICS = []; let ICY = -1, COLY = -1; // ICY: height hint of the vehicle being placed (above the deck → bridge, else the ground under it)
const IC = { H: 0, Y0: 0, R1: 13, ROW: 76, J: 72, SL: 16 }; // H / Y0 set when the first interchange is built (RT, KY known)
function icPath(ic, q, pts) { return pts.map(([t, w]) => { const u = q * t, v = q * w; return [ic.x + ic.ux * u + ic.vx * v, ic.z + ic.uz * u + ic.vz * v]; }); }
function icArc(t0, w0, ct, cw, a0, a1, n = 6) { const r = Math.hypot(t0 - ct, w0 - cw), out = []; for (let k = 1; k <= n; k++) { const a = a0 + (a1 - a0) * k / n; out.push([ct + Math.cos(a) * r, cw + Math.sin(a) * r]); } return out; }
// the ramp polylines of one side (in its t,w frame)
function icRamps() { const R1 = IC.R1, ROW = IC.ROW;
  const exit = [[-200, 6.55], [-192, 6.55], [-152, R1], [-120, R1], ...icArc(-120, R1, -120, 25, -Math.PI / 2, 0), [-108, 64], ...icArc(-108, 64, -96, 64, Math.PI, Math.PI / 2), [-4, ROW]];
  const entry = [[4, ROW], [96, ROW], ...icArc(96, ROW, 96, 64, Math.PI / 2, 0), [108, 25], ...icArc(108, 25, 120, 25, Math.PI, Math.PI * 1.5), [152, R1], [192, 6.55], [200, 6.55]];
  return { exit, entry }; }
function icKeepOnDeck(car, o) { // on the elevated part the car cannot leave the deck sideways
  if (o.position.y < RT + 1.5) return; for (const ic of ICS) { const dx = o.position.x - ic.x, dz = o.position.z - ic.z, u = dx * ic.ux + dz * ic.uz, v = dx * ic.vx + dz * ic.vz; if (Math.abs(v) > IC.J || Math.abs(u) > 7) continue;
    if (Math.abs(u) > 3.4) { const nu = Math.sign(u) * 3.4; o.position.x += (nu - u) * ic.ux; o.position.z += (nu - u) * ic.uz; car.speed *= 0.6; } } }
function icHeight(x, z) { // surface height on an interchange crossing road (bridge / slopes), null elsewhere
  for (const ic of ICS) { const dx = x - ic.x, dz = z - ic.z, u = dx * ic.ux + dz * ic.uz, v = dx * ic.vx + dz * ic.vz; if (Math.abs(u) > 4.2 || Math.abs(v) > IC.J) continue;
    const av = Math.abs(v); if (av <= 10.5 && ICY < RT + 2.5) continue; // under the bridge: the motorway
    const h = av <= IC.SL ? IC.H : IC.H * (IC.J - av) / (IC.J - IC.SL); return IC.Y0 + 0.02 * KY + h; } return null; }
function buildInterchange(ic) {
  IC.H = 0.52 * KY; IC.Y0 = RT - 0.02 * KY;
  const KP = (n) => proto['K_' + n] ? 'K_' + n : null; if (!KP('road-straight-z') || !KP('road-curve') || !KP('road-bridge')) { console.log('IC missing kenney pieces'); return; }
  const W = (u, v) => [ic.x + ic.ux * u + ic.vx * v, ic.z + ic.uz * u + ic.vz * v], rotX = (dx, dz) => Math.atan2(-dz, dx), rotZ = (dx, dz) => Math.atan2(dx, dz); // native +x / +z towards (dx,dz)
  const Y0 = IC.Y0; put._raw = 1;
  const straight = (u0, v0, u1, v1) => { const L = Math.hypot(u1 - u0, v1 - v0), n = Math.max(1, Math.round(L / 8)), st = L / n, [ax, az] = W(u0, v0), [bx, bz] = W(u1, v1), dx = (bx - ax) / L, dz = (bz - az) / L; put._sz = st / 8 + 0.004;
    for (let k = 0; k < n; k++) { const f = (k + 0.5) * st; put('K_road-straight-z', ax + dx * f, Y0, az + dz * f, rotZ(dx, dz)); } put._sz = 0; };
  for (const q of [1, -1]) { const S = (t, w) => [q * t, q * w], Wq = (t, w) => W(...S(t, w)), dirq = (dt, dw) => { const [u, v] = S(dt, dw); return [ic.ux * u + ic.vx * v, ic.uz * u + ic.vz * v]; };
    // parallel lanes along the motorway (diverge / merge), then the curves, the outward legs and the junction rows
    straight(...S(-152, IC.R1), ...S(-120, IC.R1)); straight(...S(120, IC.R1), ...S(152, IC.R1));
    { const taper = (t0, w0, t1, w1) => { const L = Math.hypot(t1 - t0, w1 - w0), n = Math.round(L / 8), [ax, az] = Wq(t0, w0), [bx, bz] = Wq(t1, w1), dx = (bx - ax) / L, dz = (bz - az) / L; put._sz = L / n / 8 + 0.01; for (let k = 0; k < n; k++) { const f = (k + 0.5) * L / n; put('K_road-straight-z', ax + dx * f, Y0 + 0.03, az + dz * f, rotZ(dx, dz)); } put._sz = 0; };
      taper(-192, 6.55, -152, IC.R1); taper(152, IC.R1, 192, 6.55); } // diverge / merge taper: the ramp lane leaves / joins the right-hand motorway lane (no kerb, rail open)
    const curve = (et, ew, h, rightTurn) => { // h: heading (t,w) at the entry point (et, ew); right turn: native west→south, left turn: native south→west
      const H2 = dirq(...h), Rr = [-H2[1], H2[0]]; // right of the heading (world)
      let nx, nz, ex, ez; const [px, pz] = Wq(et, ew);
      if (rightTurn) { nx = H2; nz = Rr; ex = -8; ez = -4; } else { nx = Rr; nz = [-H2[0], -H2[1]]; ex = 4; ez = 8; } // left turn: exits along g = left of the heading
      const cx = px - (ex * nx[0] + ez * nz[0]), cz = pz - (ex * nx[1] + ez * nz[1]); put('K_road-curve', cx, Y0, cz, rotX(nx[0], nx[1])); };
    curve(-120, IC.R1, [1, 0], true); straight(...S(-108, 25), ...S(-108, 64)); curve(-108, 64, [0, 1], false); straight(...S(-96, IC.ROW), ...S(-4, IC.ROW));
    straight(...S(4, IC.ROW), ...S(96, IC.ROW)); curve(96, IC.ROW, [1, 0], false); straight(...S(108, 64), ...S(108, 25)); curve(108, 25, [0, -1], true);
    // junction: the village side gets a crossroads (village road continues outwards), the far side a T (stem = bridge)
    const [jx, jz] = Wq(0, IC.ROW); if (q === ic.sv && KP('road-crossroad')) put('K_road-crossroad', jx, Y0, jz, rotX(...dirq(1, 0)));
    else { const g = dirq(-1, 0); put('K_road-intersection', jx, Y0, jz, rotX(g[0], g[1])); }
    // slopes up to the bridge (barrier versions: nobody falls off)
    const up = dirq(0, -1); for (const n of ['road-slant-high-z', 'road-slant-high-barrier-z']) { const nm = KP(n); if (!nm) continue; const [x0, z0] = Wq(0, (IC.J + IC.SL) / 2); put._sz = (IC.J - IC.SL) / 8; put(nm, x0, Y0, z0, rotZ(up[0], up[1])); put._sz = 0; } // one piece: 0 -> deck height (5.5 m) over 56 m; barrier mesh has no road surface
    // the sides of the slopes are solid (no driving onto them from the grass); the bridge span itself stays open over the motorway
    for (let w = 11; w < IC.J; w += 2) for (const sd of [-1, 1]) { const [cx, cz] = W(q * 0 + sd * 4.4, q * w); propCols.push([cx - 0.4, cz - 0.4, cx + 0.4, cz + 0.4]); }
    // gantry sign before the exit
    if (KP('sign-highway')) { const [gx, gz] = Wq(-260, 5.5), acr = dirq(0, 1); put('K_sign-highway', gx, worldH(gx, gz), gz, rotZ(acr[0], acr[1])); const pl = textPlaque('Sortie · ' + ic.n, '#1b5e20', 4.4); const d2 = dirq(-1, 0); pl.position.set(gx + d2[0] * 0.4, worldH(gx, gz) + 4.6, gz + d2[1] * 0.4); pl.rotation.y = Math.atan2(d2[0], d2[1]); }
    // embankment + road graph (terrain under the ramps, connectivity test); traffic routes are added separately
    const rp = icRamps(); WORLD_ROADS.push({ pts: icPath(ic, q, rp.exit.slice(2)), closed: false, w: 8, ic: true }, { pts: icPath(ic, q, rp.entry.slice(0, -2)), closed: false, w: 8, ic: true });
  }
  { const v = [0, 1].map(() => 0); const al = [ic.vx, ic.vz]; for (const v0 of [-12, -4, 4, 12]) { const [bx, bz] = W(0, v0); put('K_road-bridge', bx, Y0, bz, rotZ(al[0], al[1])); } }
  WORLD_ROADS.push({ pts: [W(0, -IC.ROW), W(0, IC.ROW)], closed: false, w: 8, ic: true, icx: true });
  { const P4 = [W(-180, -95), W(180, 95)]; NOGREEN.push([Math.min(P4[0][0], P4[1][0]), Math.min(P4[0][1], P4[1][1]), Math.max(P4[0][0], P4[1][0]), Math.max(P4[0][1], P4[1][1])]); }
  put._raw = 0; ICS.push(ic); console.log('IC built ' + ic.n + ' at ' + Math.round(ic.x) + ',' + Math.round(ic.z) + ' K puts=' + PUTLOG.filter(p => /^K_/.test(p[0])).length + ' protoK=' + Object.keys(proto).filter(k => /^K_/.test(k)).length);
}
function flushRoads() { // every junction of the outer network gets its pack piece: motorway T (Road_A_2L_1_4), motorway → road tapers (Road_A_2L_1_3), road crossings / T / corners (Road_A_7 / 5 / 9), grid-edge nodes
  ROADS_FLUSHED = true;
  const HWS = HDEFER.map(h => ({ ...h, L: polyLen(h.pts), tj: [] }));
  // 1. roads that start / end at a motorway: T piece on the motorway, the road starts at the end of the piece's side arm
  for (const r of RDEFER) { if (r.closed) continue; for (const e of [0, 1]) { const ep = e ? r.pts[r.pts.length - 1] : r.pts[0];
    for (const h of HWS) { const pr = projOn(h.pts, ep[0], ep[1]); if (pr.d > 14 || pr.s < 50 || pr.s > h.L - 50) continue; const nx = ep[0] - pr.x, nz = ep[1] - pr.z, nl = Math.hypot(nx, nz) || 1, side = [nx / nl, nz / nl];
      const np = [pr.x + side[0] * (IC.ROW + 4), pr.z + side[1] * (IC.ROW + 4)]; if (e) r.pts[r.pts.length - 1] = np; else r.pts[0] = np; // the road now starts at the interchange crossroads
      const ux = Math.sin(pr.ang), uz = Math.cos(pr.ang), vx = -uz, vz = ux, sv = Math.sign(side[0] * vx + side[1] * vz) || 1; h.ics = (h.ics || []).concat([{ s: pr.s, x: pr.x, z: pr.z, ux, uz, vx, vz, sv, n: r.icName || 'Sortie' }]); r.hwEnd = (r.hwEnd || 0) | (1 << e); break; } } }
  // 2. roads that end on a town / city grid node: the node becomes a T / cross, the road starts at the node piece edge
  for (const r of RDEFER) { if (r.closed) continue; for (const e of [0, 1]) { if (r.hwEnd & (1 << e)) continue; const ep = e ? r.pts[r.pts.length - 1] : r.pts[0], g = gridNodeNear(ep[0], ep[1], 8); if (!g) continue;
    const nb = e ? r.pts[r.pts.length - 2] : r.pts[1], dx = nb[0] - g[0], dz = nb[1] - g[1], dl = Math.hypot(dx, dz) || 1, dir = [Math.round(dx / dl), Math.round(dz / dl)];
    GRIDJ.set(gridKey(g[0], g[1]), dir); const np = [g[0] + dir[0] * 4, g[1] + dir[1] * 4]; if (e) r.pts[r.pts.length - 1] = np; else r.pts[0] = np; r.gridEnd = (r.gridEnd || 0) | (1 << e); } }
  // 3. junctions between roads: an end on another road (T), two ends meeting (corner), the motorway tapers meeting the ring (cross)
  const J = []; const addJ = (x, z, ang, cut) => { let j = J.find(q => Math.hypot(q.x - x, q.z - z) < 7); if (!j) J.push(j = { x, z, angs: [], cuts: [] }); if (!j.angs.some(a => Math.abs(Math.atan2(Math.sin(a - ang), Math.cos(a - ang))) < 0.3)) j.angs.push(ang); if (cut) j.cuts.push(cut); return j; };
  for (const h of HWS) for (const e of [0, 1]) { const ep = e ? h.pts[h.pts.length - 1] : h.pts[0], nb = e ? h.pts[h.pts.length - 2] : h.pts[1], ang = Math.atan2(nb[0] - ep[0], nb[1] - ep[1]);
    if (gridNodeNear(ep[0] - Math.sin(ang) * 4, ep[1] - Math.cos(ang) * 4, 6)) { const g = gridNodeNear(ep[0] - Math.sin(ang) * 4, ep[1] - Math.cos(ang) * 4, 6); GRIDJ.set(gridKey(g[0], g[1]), [Math.round(Math.sin(ang)), Math.round(Math.cos(ang))]); h['end' + e] = 'grid'; continue; }
    for (const r of RDEFER) { const pr = projOn(r.closed ? r.pts.concat([r.pts[0]]) : r.pts, ep[0] - Math.sin(ang) * 4, ep[1] - Math.cos(ang) * 4); if (pr.d < 8) { const j = addJ(pr.x, pr.z, ang); h['end' + e] = j; break; } } }
  for (const [ri, r] of RDEFER.entries()) { if (r.closed) continue; for (const e of [0, 1]) { if ((r.hwEnd | 0) & (1 << e) || (r.gridEnd | 0) & (1 << e)) continue; const ep = e ? r.pts[r.pts.length - 1] : r.pts[0], nb = e ? r.pts[r.pts.length - 2] : r.pts[1], ang = Math.atan2(nb[0] - ep[0], nb[1] - ep[1]);
    for (const [qi, q] of RDEFER.entries()) { if (qi === ri) continue; const QP = q.closed ? q.pts.concat([q.pts[0]]) : q.pts, pr = projOn(QP, ep[0], ep[1]); if (pr.d > 5) continue; addJ(pr.x, pr.z, ang, { r, e }); break; } } }
  // the through roads of each junction: arms both ways
  for (const j of J) for (const q of RDEFER) { const QP = q.closed ? q.pts.concat([q.pts[0]]) : q.pts, pr = projOn(QP, j.x, j.z), Lq = polyLen(QP); if (pr.d > 1.5) continue;
    const atEnd = !q.closed && (pr.s < 6 || pr.s > Lq - 6); if (atEnd) { const e = pr.s < 6 ? 0 : 1, ep = e ? QP[QP.length - 1] : QP[0], nb = e ? QP[QP.length - 2] : QP[1]; addJ(j.x, j.z, Math.atan2(nb[0] - ep[0], nb[1] - ep[1]), { r: q, e }); }
    else { j.x = pr.x; j.z = pr.z; addJ(j.x, j.z, pr.ang); addJ(j.x, j.z, pr.ang + Math.PI); (q.thru || (q.thru = [])).push(pr.s); } }
  // 4. tiles: every road minus its junction squares (8 m), arm ends brought to the edge of the piece
  for (const j of J) { const coll = j.angs.length === 2 && Math.abs(Math.cos(j.angs[0] - j.angs[1]) + 1) < 0.02; if (coll) { j.skip = true; j.cuts.length = 0; } } // two roads simply continuing each other
  for (const j of J) for (const c of j.cuts) { const P2 = c.r.pts, nb = c.e ? P2[P2.length - 2] : P2[1], a = Math.atan2(nb[0] - j.x, nb[1] - j.z), np = [j.x + Math.sin(a) * 4, j.z + Math.cos(a) * 4]; if (c.e) P2[P2.length - 1] = np; else P2[0] = np; }
  for (const r of RDEFER) { let P2 = r.closed ? r.pts.concat([r.pts[0]]) : r.pts; const L = polyLen(P2), cuts = (r.thru || []).slice().sort((a, b) => a - b);
    if (!cuts.length) { tileRun(r.pts, r.closed, 'Road_A_2'); continue; }
    const keep = []; if (r.closed) { for (let i = 0; i < cuts.length; i++) { const a = cuts[i] + 4, b = (i + 1 < cuts.length ? cuts[i + 1] : cuts[0] + L) - 4; if (b > a + 1) keep.push([a, b]); } const P3 = P2.concat(P2.slice(1)); for (const [a, b] of keep) tileRun(polySlice(P3, a, b), false, 'Road_A_2'); }
    else { let a = 0; for (const c of cuts) { if (c - 4 > a + 1) keep.push([a, c - 4]); a = c + 4; } if (L > a + 1) keep.push([a, L]); for (const [a2, b] of keep) tileRun(polySlice(P2, a2, b), false, 'Road_A_2'); } }
  for (const j of J) if (!j.skip) junctionPiece(j.x, j.z, j.angs);
  // 5. motorways: tapers at both ends (4 lanes → the 2-lane road), T pieces at the exits, straight tiles in between
  for (const h of HWS) { for (const ic of h.ics || []) buildInterchange(ic); layHighway(h); }
  // 6. town / city edge nodes where a road or a motorway taper arrives: the node piece (corner / T) is replaced by the piece with one more arm
  if (GRIDJ.size) { const recs = new Map(); for (const r of PUTREC) { const L2 = PUTLOG[r.log]; if (!L2 || !/^Road_A_[579]$/.test(L2[0]) || r.key === null) continue; const k = gridKey(L2[1], L2[3]); if (GRIDJ.has(k)) recs.set(k, r); }
    const boxes = [[0, 0, HALF]].concat(Object.values(WORLD.cities).map(([cx, cz]) => [cx, cz, WORLD.townN * P / 2]));
    for (const [k, dir] of GRIDJ) { const [gx, gz] = k.split(',').map(Number), b = boxes.find(([cx, cz, h]) => Math.abs(gx - cx) <= h + 0.5 && Math.abs(gz - cz) <= h + 0.5); if (!b) continue; const [cx, cz, h] = b;
      const arms = []; if (gx < cx + h - 0.5) arms.push(Math.atan2(1, 0)); if (gx > cx - h + 0.5) arms.push(Math.atan2(-1, 0)); if (gz < cz + h - 0.5) arms.push(Math.atan2(0, 1)); if (gz > cz - h + 0.5) arms.push(Math.atan2(0, -1)); arms.push(Math.atan2(dir[0], dir[1]));
      const r = recs.get(k); if (r) { buckets.get(r.key).mats[r.idx] = ZM; PUTLOG[r.log] = ['__gone', 0, 0, 0, 0, 1]; } junctionPiece(gx, gz, arms, 0); } }
  window.RJ = { junctions: J.length, grid: GRIDJ.size, interchanges: ICS.length }; console.log('ROADJ ' + JSON.stringify(window.RJ)); for (const j of J) console.log('RJ ' + Math.round(j.x) + ',' + Math.round(j.z) + ' arms=' + j.angs.length + ' cuts=' + j.cuts.length);
}
// motorway lane geometry of the pack tile Road_A_2L_1_1 (18 m wide, 2 lanes each way): median strip |x|<2.2, lane line at 5.1, edge at 8.0
const HW = { med: 2.2, sep: 5.1, edge: 8.0, rail: 9.3, lanes: [3.65, 6.55] };
let TOLL_AT = []; // [x, z] of the toll plazas, known before the motorways are laid (their approach uses the solid-line tile)
function highway(pts, gaps = []) { WORLD_ROADS.push({ pts, closed: false, w: 18, hw: true }); HDEFER.push({ pts, gaps }); }
function layHighway(h) { // dual carriageway from the pack only: Road_A_2L_1_1 (2 lanes each way, central strip), RoadMid median, RoadBarier_2 rails; Road_A_2L_1_3 tapers at the ends, Road_A_2L_1_4 at each exit
  const P = h.pts, gaps = h.gaps, [ax, az] = P[0], [bx, bz] = P[P.length - 1], L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L, rot = Math.atan2(ux, uz); put._raw = 1;
  const T0 = proto.Road_A_2L_1_3 ? 32 : 0, s0 = T0 ? T0 - 2 : 0, s1 = T0 ? L - T0 : L; // taper: narrow end on the junction (ring cross or town node), wide end on the motorway
  if (T0) { put('Road_A_2L_1_3', ax + ux * (s0 - 16), TILE_Y, az + uz * (s0 - 16), rot); put('Road_A_2L_1_3', ax + ux * (L - 16), TILE_Y, az + uz * (L - 16), rot + Math.PI); } // narrow end (local -z) towards the junction
  const TJ = h.tj.sort((a, b) => a.s - b.s), busy = (s) => TJ.some(t => Math.abs(t.s - s) < 12);
  for (const t of TJ) { // side arm of Road_A_2L_1_4 is its local -x: turn the piece so it points to the road
    const r1 = rot, mx = -Math.cos(r1), mz = Math.sin(r1); put('Road_A_2L_1_4', t.x, TILE_Y, t.z, (mx * t.side[0] + mz * t.side[1]) > 0 ? r1 : r1 + Math.PI); }
  // straight tiles between the special pieces
  const spans = []; let a = s0; for (const t of TJ) { spans.push([a, t.s - 12]); a = t.s + 12; } spans.push([a, s1]);
  for (const [sa, sb] of spans) { const LL = sb - sa; if (LL < 1) continue; const n = Math.max(1, Math.round(LL / 8)), st = LL / n; put._sz = st / 8 + 0.005;
    for (let k = 0; k < n; k++) { const s2 = sa + st * (k + 0.5), x = ax + ux * s2, z = az + uz * s2, nearT = TOLL_AT.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 30); put(nearT && proto.Road_A_2L_1_2 ? 'Road_A_2L_1_2' : 'Road_A_2L_1_1', x, TILE_Y, z, rot, 1, 1); } put._sz = 0; }
  for (let s2 = s0 + 2; s2 < s1 - 2; s2 += 4) { const x = ax + ux * s2, z = az + uz * s2; if (busy(s2) || TOLL_AT.some(([tx, tz]) => { const al = Math.abs((tx - x) * ux + (tz - z) * uz); return Math.hypot(tx - x, tz - z) < 9 && al > 1.6 && al < 6.4; })) continue; // only the toll booths and the exit junctions open the median
    put('RoadMid_1_A', x, TILE_Y - 0.1, z, rot); const hx = Math.abs(ux) * 2 + Math.abs(uz) * 1.5, hz = Math.abs(uz) * 2 + Math.abs(ux) * 1.5; propCols.push([x - hx, z - hz, x + hx, z + hz]); }
  for (let s2 = s0 + 3; s2 < s1 - 3; s2 += 6) for (const sd of [-1, 1]) { const x = ax + ux * s2 + uz * HW.rail * sd, z = az + uz * s2 - ux * HW.rail * sd;
    if ((h.ics || []).some(ic => { const tt = (s2 - ic.s) * (ux * ic.ux + uz * ic.uz), qq = sd === 1 ? -1 : 1, rs = Math.sign(-uz * ic.vx * 0 + (uz * ic.vx - ux * ic.vz)) || 1; const q = (sd * rs); return Math.abs(Math.abs(tt) - 150) < 46; })) continue; /* ramp taper + parallel lane: the rail opens there */ if (TOLL_AT.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 13)) continue; put('RoadBarier_2_A_1', x, 0, z, rot); propCols.push([x - 0.3, z - 0.3, x + 0.3, z + 0.3]); }
  put._raw = 0;
}
const curve = (ctrl, n = 12) => { const out = []; for (let i = 0; i + 1 < ctrl.length; i++) { const p0 = ctrl[Math.max(0, i - 1)], p1 = ctrl[i], p2 = ctrl[i + 1], p3 = ctrl[Math.min(ctrl.length - 1, i + 2)]; for (let k = 0; k < n; k++) { const s = k / n, s2 = s * s, s3 = s2 * s; out.push([0, 1].map(j => 0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * s + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * s2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * s3))); } } out.push(ctrl[ctrl.length - 1]); return out; };
// secondary towns (GDD map: Nord, Ouest desert, Est, Portuaire): a 4 x 4 block grid built with the same pack pieces and block types as the main city,
// each with its industrial zone (factory + rentable warehouse) on the side away from the motorway
const TOWNS = [];
function buildTown(key, name, ox, oz, indSide) {
  const n = WORLD.townN, h = n * P / 2, lx = k => ox - h + k * P, lz = k => oz - h + k * P;
  NOGREEN.push([ox - h - 6, oz - h - 6, ox + h + 6, oz + h + 6]);
  for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { // crossings: same tile choice as roads()
    const x = lx(i), z = lz(j), has = { E: i < n, W: i > 0, S: j < n, N: j > 0 }; { const gj = GRIDJ.get(gridKey(x, z)); if (gj) for (const [k, v] of Object.entries(DIRS)) if (v[0] === gj[0] && v[1] === gj[1]) has[k] = true; }
    const cnt = Object.values(has).filter(Boolean).length, want = Object.keys(has).filter(k => has[k]).map(k => DIRS[k].join());
    if (cnt === 4) put('Road_A_7', x, 0, z, 0);
    else { const piece = cnt === 3 ? 'Road_A_5' : 'Road_A_9', base = cnt === 3 ? ['N', 'S', 'E'] : ['W', 'S'];
      for (let k = 0; k < 4; k++) { const got = base.map(d => rotDir(DIRS[d], k).join()); if (got.every(g => want.includes(g)) && got.length === want.length) { put(piece, x, 0, z, k * Math.PI / 2); break; } } }
  }
  for (let i = 0; i <= n; i++) for (let j = 0; j < n; j++) for (let k = 1; k <= 6; k++) { const c = k === 1 || k === 6, s = lz(j) + k * 8, s2 = lx(j) + k * 8;
    put(c ? 'Road_A_2_1' : 'Road_A_1', lx(i), 0, s, 0); put(c ? 'Road_A_2_1' : 'Road_A_1', s2, 0, lz(i), Math.PI / 2); }
  // plan in local coordinates (row 0 = industrial edge, away from the motorway): same equipment as the main city, the factory and the look change from town to town
  const ST = TOWN_STYLE[key] || {}, PLAN = [
    ['F', 'WP', 'WG', 'WP', 'DL', 'GA'],
    ['HO', 'SC', 'FI', 'C', 'GS', 'R'],
    ['R', 'PK', 'C', 'C', ST.t ? 'T' : 'C', 'R'],
    ['SS', 'C', ST.bk || 'BK', 'C', 'R', 'PG'],
    ['R', 'SM', 'C', 'ST', 'C', 'TX'],
    ['C', 'R', ST.t ? 'T' : 'C', 'SA', 'R', 'C']];
  const at = (li, lj) => indSide === 'N' ? [li, lj] : indSide === 'S' ? [li, n - 1 - lj] : indSide === 'W' ? [lj, li] : [n - 1 - lj, li];
  const all = BUILD.row.filter(nm => proto[nm] && (!ST.maxH || proto[nm].bb.max.y <= ST.maxH) && (!ST.minH || proto[nm].bb.max.y >= ST.minH));
  const pool = shuffleS((all.length > 40 ? all : BUILD.row).slice(), keyHash('town' + key)), T = { name, key, x: ox, z: oz, h };
  const solo = shuffleS(BUILD.solo.slice(), keyHash('solo' + key));
  for (let lj = 0; lj < n; lj++) for (let li = 0; li < n; li++) { const [i, j] = at(li, lj), cx = lx(i) + P / 2, cz = lz(j) + P / 2, bi = 100 + i + 10 * TOWNS.length, bj = 100 + j, k2 = PLAN[lj][li];
    if ({ SC: 1, SS: 1, SM: 1, SA: 1 }[k2]) blockService(cx, cz, bi, bj, { SC: 'concession', SS: 'supermarche', SM: 'meubles', SA: 'assurance' }[k2]);
    else if (k2 === 'F') blockFactory(cx, cz, bi, bj, true); // the unique general factory of each town: owned by the NPC group, never for sale
    else if (k2 === 'WP' || k2 === 'WG') blockWarehouse(cx, cz, bi, bj, k2 === 'WG' ? 'grand' : 'petit');
    else if (k2 === 'HO') blockJob(cx, cz, bi, bj, 'hospital'); else if (k2 === 'FI') blockJob(cx, cz, bi, bj, 'fire'); else if (k2 === 'GS') blockJob(cx, cz, bi, bj, 'gas');
    else if (k2 === 'GA') blockJob(cx, cz, bi, bj, 'garage'); else if (k2 === 'DL') blockJob(cx, cz, bi, bj, 'delivery'); else if (k2 === 'TX') blockJob(cx, cz, bi, bj, 'taxi');
    else if (k2 === 'PK' || k2 === 'ST') { blockPark(cx, cz, bi, bj, k2 === 'ST'); townGreen(cx, cz, ST); }
    else if (k2 === 'BK') blockBasket(cx, cz, bi, bj); else if (k2 === 'PG') blockParking(cx, cz, bi, bj);
    else if (k2 === 'T' && solo.length) { blockTower(cx, cz, bi, bj, solo.shift()); lots.push({ cx, cz }); }
    else if (k2 === 'R') { blockResidence(cx, cz, pool, bi, bj, ST); lots.push({ cx, cz }); }
    else { blockCity(cx, cz, pool, bi, bj); if ((li + lj) % 2) lots.push({ cx, cz }); } }
  groundSign('🏙️ ' + name, '#1d4ed8', ox, oz - h - 10, 0, 0.05);
  TOWNS.push(T); return T;
}
// each town has its own look: building heights, park vegetation, street furniture
const TOWN_STYLE = {
  nord: { t: true, minH: 9, green: ['N_Conifer_Tree_2_DH'], bk: 'PK' },               // mountain town: taller blocks, towers, conifers
  ouest: { maxH: 16, green: ['D_Cactus_1A', 'D_Cactus_2A', 'D_Cactus_3B', 'D_Rock_3'], bk: 'BK' }, // desert town: low buildings, cacti and rocks
  est: { green: ['N_Big_Tree_1_AD', 'N_Poplar_Tree_2_GC'], bk: 'PK' },                 // green town: more parks
  port: { maxH: 22, green: ['Tree_A_2', 'Tree_C_3_', 'Bush_2_A_1'], bk: 'BK' } };     // seaside town: low and mid-rise
function townGreen(cx, cz, ST) { const L = (ST.green || []).filter(n => proto[n]); if (!L.length) return; for (let k = 0; k < 8; k++) put(pick(L), cx + rr(-17, 17), SW, cz + rr(-17, 17), rr(0, 6), rr(1.2, 1.8)); }
// residences with a private courtyard: buildings on two sides, a fenced garden inside (lawn, trees, benches) entered through a gate
function blockResidence(cx, cz, pool, bi, bj, ST = {}) {
  blockBase(cx, cz, {});
  const d1 = buildingRow(cx, cz, 'N', pool, 15), d2 = buildingRow(cx, cz, 'S', pool, 15);
  const z1 = cz - 20 + d1 + 0.6, z2 = cz + 20 - d2 - 0.6, gap = z2 - z1;
  if (gap > 6) { flat(38, gap - 0.4, cx, SW + 0.02, (z1 + z2) / 2, new THREE.MeshStandardMaterial({ color: 0x6fb446, roughness: 1 }));
    const FW = Object.keys(proto).filter(n => /^WallFence_2_1_[A-E]$/.test(n)), FN = FW.length ? FW[(bi + bj) % FW.length] : null, gate = Object.keys(proto).find(n => /^WallFence_3_Gate_/.test(n));
    if (FN) for (const sx of [-1, 1]) for (let z = z1 + 1.05; z < z2 - 1; z += 2.1) { const g = Math.abs(z - (z1 + z2) / 2) < 1.2; if (g && sx < 0 && gate) { put(gate, cx + sx * 19.6, SW, z, Math.PI / 2); continue; } put(FN, cx + sx * 19.6, SW, z, Math.PI / 2); propCols.push([cx + sx * 19.6 - 0.15, z - 1.05, cx + sx * 19.6 + 0.15, z + 1.05]); }
    const TRS = ((ST.green || []).filter(n => proto[n]).length ? ST.green.filter(n => proto[n]) : ['Tree_A_3', 'Tree_A_5', 'Tree_B_2'].filter(n => proto[n]));
    for (let x = -15; x <= 15; x += 7.5) { const z = (z1 + z2) / 2 + rr(-gap / 4, gap / 4); if (chance(0.75)) put(pick(TRS), cx + x, SW, z, rr(0, 6), rr(1.1, 1.6)); }
    if (proto.Bench_4_A) for (const x of [-6, 6]) put('Bench_4_A', cx + x, SW, (z1 + z2) / 2, 0);
    for (const x of [-10, 0, 10]) if (proto.Flowers_1_A) put(pick(['Flowers_1_A', 'Flowers_2_A', 'Flowers_3_A'].filter(n => proto[n])), cx + x, SW, (z1 + z2) / 2 + rr(-1, 1), rr(0, 6)); }
  else courtyard(cx, cz, z1, z2);
  sidewalkProps(cx, cz, bi, bj, { excl: busExcl(bi, bj) });
}
// ---- zones between the cities (phase 8, step 3)
const depots = [];
function zoneGround(rect, color) { const [a, b, c, d] = rect; return flat(c - a, d - b, (a + c) / 2, 0.05, (b + d) / 2, new THREE.MeshStandardMaterial({ color, roughness: 1 })); }
const DEPOT_RECTS = [], DEPOT_S = 1.5, DEPOT_H = 8.2 * DEPOT_S / 2; // Building_3_2 hall (8.2 m) scaled to a storage hall of ~12 m
function depotLook(x, z, rot, kind) { // zone depot: hall + yard; containers on the left, plastic pallets loaded with the zone's goods on the right; the front (door) stays clear
  const c = Math.cos(rot), s = Math.sin(rot), at = (u, v) => [x + u * c + v * s, z - u * s + v * c]; // u = sideways, v = towards the front
  { const [px, pz] = at(0, 3); const g = flat(34, 26, px, 0.06, pz, new THREE.MeshStandardMaterial({ color: 0x9c9890, roughness: 1 })); g.rotation.y = rot; }
  const B = ['Building_3_2_A', 'Building_3_2_C', 'Building_3_2_E'].filter(n => proto[n]); if (B.length) { const n = B[Math.abs(Math.round(x + z)) % B.length], b = proto[n].bb, ox = (b.min.x + b.max.x) / 2 * DEPOT_S, oz = (b.min.z + b.max.z) / 2 * DEPOT_S; put(n, x - (ox * c + oz * s), 0, z - (-ox * s + oz * c), rot, DEPOT_S); } // centred on its yard
  const CT = ['Container_1_1', 'Container_1_2', 'Container_1_3', 'Container_1_4'].filter(n => proto[n]);
  if (CT.length) for (let k = 0; k < 3; k++) { const [cx, cz] = at(-DEPOT_H - 4, -4 + k * 5.2); put(CT[k % CT.length], cx, 0, cz, rot); if (k === 1) put(CT[(k + 1) % CT.length], cx, 1.9, cz, rot); }
  const load = kind === 'foret' ? ['K_Wood_Log_Stack', 'WoodStock_1', 'K_Wood_Log_Stack'] : ['K_Stone_Chunks_Large', 'N_Crystals_3_K', 'K_Stone_Bricks_Stack_Large'];
  if (proto.Pallet_1_1) for (let a = 0; a < 2; a++) for (let b = 0; b < 3; b++) { const [px, pz] = at(DEPOT_H + 3 + a * 2.2, -4 + b * 2.6); put('Pallet_1_1', px, 0, pz, rot, 1.6); const L = load[(a + b) % load.length]; if (proto[L]) put(L, px, 0.25, pz, rot + (b % 2) * 0.3, kind === 'foret' ? 1.1 : 1.2); }
}
function depotAt(x, z, kind, name, rot = 0) { // GDD §21.3.1: small storage depot at the entrance of a harvest zone, specialised in the resources of its zone
  NOGREEN.push([x - 19, z - 12, x + 19, z + 18]); DEPOT_RECTS.push([x - 19, z - 12, x + 19, z + 18]); // the yard stays clear of trees
  depotLook(x, z, rot, kind);
  const pos = new THREE.Vector3(x + Math.sin(rot) * (DEPOT_H + 3), 0, z + Math.cos(rot) * (DEPOT_H + 3)), mk = makeMarker(0x8d6e63, 6); mk.position.copy(pos);
  groundSign('📦 Dépôt · ' + name, '#5d4037', x + Math.sin(rot) * (DEPOT_H + 8), z + Math.cos(rot) * (DEPOT_H + 8), rot, 0.06);
  const d = { kind, name, pos, mk }; depots.push(d); jobSpots.push({ kind: 'depot', def: { label: '📦 Dépôt ' + name }, pos, mk, dep: d }); return d;
}
function smallHouses() { return BUILD.row.filter(n => proto[n] && !DESIG_SET.has(modelBase(n)) && proto[n].bb.max.y < 11 && (() => { const f = footprint(n, 0); return f.maxx - f.minx < 16 && f.maxz - f.minz < 14; })()); }
function buildVillage(v, idx) { // common plan of the 4 villages: main street + 2 cross streets + back street (one loop, no dead end), shops at the entrance, houses and low flats, a warehouse
  const [a, b] = v.road.slice(-2), L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L, px = -uz, pz = ux;
  const W2 = (s, o) => [b[0] - ux * s + px * o, b[1] - uz * s + pz * o], SV = [-ux, -uz], OV = [px, pz], ang = (f) => Math.atan2(f[0], f[1]);
  const houses = shuffleS(smallHouses().filter(n => proto[n].bb.max.y < 7.2), keyHash('vil' + v.n)), flats = shuffleS(BUILD.row.filter(n => proto[n] && !DESIG_SET.has(modelBase(n)) && proto[n].bb.max.y >= 5 && proto[n].bb.max.y < 7.2 && (() => { const f = footprint(n, 0); return f.maxx - f.minx < 18 && f.maxz - f.minz < 15; })()), keyHash('vflat' + v.n)); // 1-2 storeys only
  const TRS = Object.keys(proto).filter(n => /^Tree_[A-F]_\d_?$/.test(n)), BU = Object.keys(proto).filter(n => /^Bush_[12]_[A-C]_\d$/.test(n)), FPOT = Object.keys(proto).filter(n => /^FlowerPot_5_2_/.test(n));
  const CB = 4, FR = 9; // street half width, building front line from the street axis
  const tiles = (s0, s1, o0, o1) => { put._raw = 1; for (let s2 = s0 + 1; s2 < s1; s2 += 2) for (let o2 = o0 + 1; o2 < o1; o2 += 2) { const [x, z] = W2(s2, o2); put('StreetTile_1_A_1', x, worldH(x, z) + 0.03, z, ang(SV)); } put._raw = 0; };
  // ---- streets (pack road tiles) + pavements (pack paving tiles)
  const S1 = 4, S2 = 114, OB = 60;
  road([W2(S1, 0), W2(S1, OB)]); road([W2(S2, 0), W2(S2, OB)]); road([W2(S1, OB), W2(S2, OB)]);
  tiles(S1 + CB, 196, -CB - 2.5, -CB); tiles(S1 + CB, S2 - CB, CB, CB + 2.5); tiles(S2 + CB, 196, CB, CB + 2.5); // main street pavements
  tiles(S1 + CB, S2 - CB, OB - CB - 2.5, OB - CB); tiles(S1 + CB, S2 - CB, OB + CB, OB + CB + 2.5); // back street pavements
  // ---- one building facing a street: street point (s, o), facing vector f (from the building towards the street)
  const lot = (nm, s2, o2, f, type) => { if (!nm || !proto[nm]) return null; const rot = faceRot(nm, ang(f)), ft = footprint(nm, rot), dep = Math.abs(f[0]) > 0.5 ? ft.maxx - ft.minx : ft.maxz - ft.minz;
    const [sx, sz] = W2(s2, o2), cx = sx - f[0] * (FR + dep / 2), cz = sz - f[1] * (FR + dep / 2); putC(nm, cx, cz, 0, rot);
    const hw = (ft.maxx - ft.minx) / 2, hd = (ft.maxz - ft.minz) / 2; placed.push({ nm, x0: cx - hw, z0: cz - hd, x1: cx + hw, z1: cz + hd });
    put._raw = 1; for (let t = CB + 3.5; t < FR + 1.5; t += 2) for (const q of [-1, 1]) put('StreetTile_1_A_1', sx - f[0] * t - f[1] * q, worldH(sx - f[0] * t - f[1] * q, sz - f[1] * t + f[0] * q) + 0.03, sz - f[1] * t + f[0] * q, 0); put._raw = 0; // path from the pavement to the door
    registerDoor(sx - f[0] * (FR - 0.8), sz - f[1] * (FR - 0.8), f[0], f[1]); const d = doors[doors.length - 1]; d.village = v.n; d.nUnits = 1; d.type = type || 'appart';
    if (FPOT.length) for (const q of [-1.8, 1.8]) put(FPOT[(d.id + (q > 0)) % FPOT.length], d.x - f[1] * q + f[0] * 0.3, 0.09, d.z + f[0] * q + f[1] * 0.3, 0);
    if (BU.length && type !== 'epicerie' && type !== 'service') for (const q of [-5.5, 5.5]) put(BU[(d.id + (q > 0 ? 1 : 0)) % BU.length], d.x - f[1] * q - f[0] * 1.2, 0, d.z + f[0] * q - f[1] * 1.2, d.id, 1.1); // front-garden shrubs
    return d; };
  const neg = (f) => [-f[0], -f[1]];
  // ---- commercial zone at the entrance (main street, - side): grocery + its car park, pharmacy
  const g = lot(desigModel('epicerie'), 178, 0, OV, 'epicerie');
  // (its Market sign is fixed on the facade by the common shop-sign pass)
  tiles(148, 166, -26, -CB); { const POOL = CARS.filter(n => !/Police|Ambul|Taxi|SWAT|SMAT|Fire|Truck|Post|Van|Bus|Tow|Garbage|Army|Tractor|Ice|Food|Mail/i.test(n)); for (let s2 = 150; s2 < 165; s2 += 3.2) for (const o2 of [-11, -21]) if (chance(0.55)) { const [x, z] = W2(s2, o2); parkCar(pick(POOL), x, z, ang(OV), worldH(x, z) + 0.37); } }
  const ph = lot(desigModel('pharmacie'), 132, 0, OV, 'service'); if (ph) ph.service = 'pharmacie';
  // ---- residential: houses along the main street and the inner side of the loop, low flats along the back street
  const whSide = Math.abs(OV[1] + 1) < 0.1 ? 'back' : Math.abs(SV[1] - 1) < 0.1 ? 'end' : Math.abs(OV[1] - 1) < 0.1 ? 'main' : 'c2'; // the warehouse yard opens to +z: put it where +z faces a street
  let k = 0; for (const s2 of [24, 46, 68, 90]) { if (!(whSide === 'main' && s2 > 35 && s2 < 85)) lot(houses[k++ % houses.length], s2, 0, OV); lot(houses[k++ % houses.length], s2 + 6, 0, neg(OV)); lot(flats[k % flats.length] || houses[k % houses.length], s2 + 3, OB, OV); k++; }
  for (const s2 of whSide === 'back' ? [30] : [30, 60, 90]) lot(flats[k++ % flats.length] || houses[k % houses.length], s2, OB, neg(OV));
  if (!v.station) for (const s2 of [140, 165]) lot(houses[k++ % houses.length], s2, 0, neg(OV));
  // ---- logistics: one warehouse (reserved model, rentable yard) reached from a street
  { const at = { back: W2(85, OB + CB + 2 + 23), end: W2(S1 - CB - 2 - 23, 30), main: W2(60, -CB - 2 - 23), c2: W2(S2 + CB + 2 + 23, 30) }[whSide];
    blockWarehouse(at[0], at[1], 300 + idx * 2, 300, 'petit'); }
  // ---- green: trees and bushes in the gardens and around the village (never on a street)
  if (TRS.length) for (let s2 = 16; s2 < S2 - 6; s2 += 16) { const [x2, z2] = W2(s2, OB / 2); put(TRS[(s2 + idx) % TRS.length], x2, 0, z2, s2, 1.4); } // back gardens in the middle of the loop
  { const vr = srand(keyHash('vd' + v.n)); for (let s2 = -40; s2 < 200; s2 += 9) for (const o2 of [-40, -32, 26, 34, 88, 96]) if (vr() < 0.5) { const [x2, z2] = W2(s2 + vr() * 4, o2 + vr() * 4); if (WORLD.nearRoad && WORLD.nearRoad(x2, z2, 5)) continue; put(vr() < 0.6 && TRS.length ? pick(TRS) : pick(BU.length ? BU : TRS), x2, 0, z2, vr() * 6, 1 + vr() * 0.5); } }
  // ---- street lamps and benches along the pavements
  for (let s2 = 12; s2 < 196; s2 += 24) for (const sd of [-1, 1]) { if (sd > 0 && s2 > S2 && v.station) continue; const [lx, lz] = W2(s2, sd * (CB + 2)); if (proto.StreetLamp_3_A) put('StreetLamp_3_A', lx, 0.09, lz, ang(SV) + (sd > 0 ? Math.PI / 2 : -Math.PI / 2)); }
  { const [bx2, bz2] = W2(158, -CB - 1.5); if (proto.Bench_4_A) put('Bench_4_A', bx2, 0.09, bz2, ang(OV)); }
  NOGREEN.push((() => { const P4 = [W2(-60, -70), W2(200, 130)]; return [Math.min(P4[0][0], P4[1][0]), Math.min(P4[0][1], P4[1][1]), Math.max(P4[0][0], P4[1][0]), Math.max(P4[0][1], P4[1][1])]; })()); // after our own planting: the random scatter keeps out of the village
  if (v.station) { const [gx2, gz2] = W2(150, 40); const np = pumpSpots.length; blockJob(gx2, gz2, 200 + idx, 200, 'gas'); for (let k = np; k < pumpSpots.length; k++) pumpSpots[k].hw = v.n; // §14: station at a motorway exit: dearer fuel, closed during a fuel shortage
    for (const q of [-12, 12]) tiles(150 + q - 3, 150 + q + 3, CB + 2.5, 17); // paved driveways (pack tiles) from the street to the forecourt // entrance and exit from the village street to the forecourt
    for (const [s2, o2] of [[124, 20], [176, 20], [124, 62], [176, 62], [150, 66]]) { const [x2, z2] = W2(s2, o2); if (TRS.length) put(pick(TRS), x2, 0, z2, rr(0, 6), rr(1.3, 1.8)); } }
  groundSign('🏡 ' + v.n, '#2e7d32', b[0] - ux * 200 + px * 9, b[1] - uz * 200 + pz * 9, Math.atan2(ux, uz), 0.06);
}
function buildValleyFarm() { // GDD §12: 12 plots, personal farm, house, office, depot/warehouse, car park, 2 delivery zones — organised in 4 areas
  const F = WORLD.farm, [x0, z0, x1, z1] = F.rect, xc = (x0 + x1) / 2, ex = (L) => L.filter(n => proto[n]);
  zoneGround(F.rect, 0x8fc25a);
  const dirt = new THREE.MeshStandardMaterial({ color: 0xb79a68, roughness: 1 }), field = new THREE.MeshStandardMaterial({ color: 0x8a6a3e, roughness: 1 });
  // outer fence, gate at the entrance (south side, road from the motorway exit)
  for (let x = x0; x <= x1; x += 4) { put('Fence_1_A_3', x, 0, z0, Math.PI / 2); if (Math.abs(x - xc) > 6) put('Fence_1_A_3', x, 0, z1, Math.PI / 2); }
  for (let z = z0; z <= z1; z += 4) { put('Fence_1_A_3', x0, 0, z, 0); put('Fence_1_A_3', x1, 0, z, 0); }
  groundSign('🌾 ' + F.n, '#558b2f', xc + 12, z1 + 4, Math.PI, 0.06);
  // hedges and trees along the fence (inside), leaving the gate free
  const TRS = Object.keys(proto).filter(n => /^Tree_[A-F]_\d_?$/.test(n)); const _u = 0, BU = Object.keys(proto).filter(n => /^Bush_1_[A-C]_\d$/.test(n));
  for (let s = 0; s < 1; s += 0.025) for (const [px, pz] of [[x0 + 3 + s * (x1 - x0 - 6), z0 + 3], [x0 + 3, z0 + 3 + s * (z1 - z0 - 6)], [x1 - 3, z0 + 3 + s * (z1 - z0 - 6)]]) { if (TRS.length && WR() < 0.35) put(pick(TRS), px + rr(-1, 1), 0, pz + rr(-1, 1), rr(0, 6), rr(1.1, 1.6)); else if (BU.length) put(pick(BU), px, 0, pz, rr(0, 6), rr(1.2, 1.7)); }
  // 1. FARMYARD at the entrance: packed-earth yard, house + office side by side (west), depot/warehouse (east) with its two delivery zones, car park at the gate
  flat(170, 70, xc, 0.075, z1 - 38, dirt);
  const house = pickP(/^Building_1_[23]_/) || 'Building_1_1_A'; putC(house, x0 + 24, z1 - 52, 0, faceRot(house, 0));
  const off = smallHouses()[0]; if (off) { putC(off, x0 + 50, z1 - 52, 0, faceRot(off, 0)); groundSign('🏢 Bureau', '#455a64', x0 + 50, z1 - 40, 0, 0.09); }
  { const DH = ['Building_3_2_A', 'Building_3_2_C', 'Building_3_2_E'].find(n => proto[n]); if (DH) { const r = faceRot(DH, 0), f = footprint(DH, r), hw = (f.maxx - f.minx) / 2 * DEPOT_S, hd = (f.maxz - f.minz) / 2 * DEPOT_S; putC(DH, x1 - 30, z1 - 48, 0, r, DEPOT_S); extraCols.push([x1 - 30 - hw, z1 - 48 - hd, x1 - 30 + hw, z1 - 48 + hd]); } } groundSign('📦 Dépôt / entrepôt de la ferme', '#5d4037', x1 - 30, z1 - 28, 0, 0.09);
  [[0x1e88e5, 'Zone A (arrivées)'], [0xfb8c00, 'Zone B (départs)']].forEach(([c, lab], i) => { const zx = x1 - 50 + i * 12, zz = z1 - 22; flat(9, 12, zx, 0.09, zz, new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, transparent: true, opacity: 0.6 })); groundSign(lab, i ? '#e65100' : '#1565c0', zx, zz + 8, 0, 0.1); });
  flat(36, 16, xc, 0.085, z1 - 12, asphaltMat); for (let i = 0; i <= 7; i++) if (i !== 3 && i !== 4) for (const zz of [z1 - 16.5, z1 - 7.5]) flat(0.12, 5, xc - 17.5 + i * 5, 0.09, zz, paintMat);
  // farm stand (job + selling vegetables) in front of the office
  const mpos = new THREE.Vector3(x0 + 70, 0, z1 - 30); if (proto.MarketSign_1_A) put('MarketSign_1_A', mpos.x, 0, mpos.z - 2.5, 0);
  for (const [n, dx] of [['K_Food_Crate_Large_Apples', 2], ['K_Food_Basket_A_Berries', -2]]) if (proto[n]) put(n, mpos.x + dx, 0, mpos.z - 2, 0, 1.6);
  const mk = makeMarker(JOBS.fermier.color, 6); mk.position.copy(mpos); jobSpots.push({ kind: 'farm', def: { label: '🌾 Valley Farm', job: 'fermier' }, pos: mpos, mk });
  // 2. STORAGE next to the depot: pallets, crates, barrels, wood, hay stacks
  const ST = ex(['Pallet_1_1', 'Barrel_1_1', 'WoodStock_1', 'K_Containers_Crate_Large', 'K_Containers_Box_Large', 'K_Containers_Pile_Medium', 'K_Pallet_Wood_Covered_A', 'K_Food_Barrel_Fish']);
  for (let k = 0; k < 16 && ST.length; k++) put(ST[k % ST.length], x1 - 12 + rr(-3, 3), 0, z1 - 70 + k * 2.6, rr(-0.2, 0.2), 1.2);
  // central farm track from the yard to the fields and the pasture
  flat(6, z1 - z0 - 80, xc, 0.08, z0 + (z1 - z0 - 80) / 2 + 6, dirt);
  // 3. CROPS (north-west): the 12 player plots in a 4 x 3 grid with walkways, then a wheat field and ripe fields
  flat(60, 62, x0 + 37, 0.078, z0 + 37, field);
  for (let k = 0; k < 12; k++) { const pl = { x: x0 + 15 + (k % 4) * 14, z: z0 + 16 + Math.floor(k / 4) * 21, state: 'vide', t: 0, objs: [] }; plots.push(pl); setPlot(pl); }
  const WH = ex(['N_Wheat_1']), FL2 = ex(['N_Field_1_2_A', 'N_Field_1_2_B', 'N_Field_2_2_A', 'N_Field_2_2_C']);
  for (let k = 0; k < 8; k++) { const fx = x0 + 78 + (k % 2) * 9, fz = z0 + 14 + Math.floor(k / 2) * 15; if (FL2.length) put(FL2[k % FL2.length], fx, 0.02, fz, 0); if (WH.length) for (let q = 0; q < 14; q++) put(WH[0], fx + rr(-2.2, 2.2), 0.05, fz + rr(-6, 6), rr(0, 6), rr(1.1, 1.5)); }
  // 4. PASTURE (north-east), fenced: sheep, hay bales, water trough barrel
  const px0 = xc + 12, px1 = x1 - 4, pz0 = z0 + 4, pz1 = z0 + 70;
  for (let x = px0; x <= px1; x += 4) { put('Fence_1_A_3', x, 0, pz1, Math.PI / 2); } for (let z = pz0; z <= pz1; z += 4) put('Fence_1_A_3', px0, 0, z, 0);
  for (let k = 0; k < 9; k++) put(pick(ex(['N_Hay_1_A', 'N_Hay_2_A', 'N_Hay_1_C'])), px0 + 8 + rr(0, 14), 0, pz0 + 8 + rr(0, 20), rr(0, 6));
  const GR = Object.keys(proto).filter(n => /^Grass_[A-E]_\d_?$/.test(n)); for (let k = 0; k < 60 && GR.length; k++) put(pick(GR), rr(px0 + 3, px1 - 3), 0, rr(pz0 + 3, pz1 - 3), rr(0, 6), rr(1, 1.6));
  for (let k = 0; k < 10; k++) if (proto.N_Sheep) { const o = makeObject('N_Sheep'); o.position.set(rr(px0 + 10, px1 - 8), 0, rr(pz0 + 10, pz1 - 8)); scene.add(o); sheep.push({ o, a: rr(0, 6), t: rr(0, 4), box: [px0 + 3, pz0 + 3, px1 - 3, pz1 - 3] }); }
}
const NODE_MODEL = { pierre: [/^N_Rock_/, 1.6], fer: [/^K_Iron_Nugget/, 3], cuivre: [/^K_Copper_Nugget/, 3], argent: [/^K_Silver_Nugget/, 3], or: [/^K_Gold_Nugget/, 3], sable: [/^SandHill_/, 0.45], bois: [/^N_(Conifer|Big|Poplar)_Tree/, 1.4] }; // argile: no clay model in the packs
function harvestZone(rect, list) { const [a, b, c, d] = rect;
  for (const [res, n] of list) { const M = NODE_MODEL[res]; if (!M) continue; for (let k = 0; k < n; k++) { const name = pickP(M[0]); if (!name) break; const pos = new THREE.Vector3(rr(a + 6, c - 6), 0, rr(b + 6, d - 6)), sc = M[1] * rr(0.85, 1.15);
    const o = makeObject(name); o.position.copy(pos); o.rotation.y = rr(0, 6); o.scale.setScalar(sc); scene.add(o); nodes.push({ res, pos, o, alive: true, t: 0, sc }); if (res === 'bois' || res === 'pierre') addCol(pos.x - 0.6, pos.z - 0.6, pos.x + 0.6, pos.z + 0.6, 0); } } }
const airfields = []; const FLIGHT = 80;
const APS = 0.5; // the airport pack is modelled big (tower 100 m): half size fits the city scale
function apPut(name, x, z, rot, solid = false, sc = APS) { if (!proto[name]) return null; put._raw = 1; put(name, x, 0, z, rot, sc); put._raw = 0; if (solid) propCollider(name, x, z, rot, sc); return name; }
function chainFence(pts) { // chain-link fence of the user pack along a polyline (colliders on each panel)
  const CH = proto.FN_Barbed ? 'FN_Barbed' : null, sc = CH ? 2.6 / proto.FN_Barbed.bb.max.y : 1, plen = CH ? (proto.FN_Barbed.bb.max.x - proto.FN_Barbed.bb.min.x) * sc : 2, FN = CH || pickExisting(['Fence_1_D_1', 'Fence_1_B_1']) || 'Fence_1_A_3';
  for (let i = 0; i + 1 < pts.length; i++) { const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.round(L / plen)), rot = Math.atan2(-(bz - az), bx - ax);
    for (let k = 0; k < n; k++) { const s = (k + 0.5) / n, x = ax + (bx - ax) * s, z = az + (bz - az) * s; put._raw = 1; put(FN, x, 0, z, rot, CH ? sc : 1); put._raw = 0; const h = Math.abs(bx - ax) > Math.abs(bz - az) ? [L / n / 2, 0.15] : [0.15, L / n / 2]; propCols.push([x - h[0], z - h[1], x + h[0], z + h[1]]); } }
}
function runway(a, tiles) { for (let k = 0; k < tiles; k++) apPut('AP_LandingTrack1Straight', a.x - (tiles - 1) * RWY / 2 + k * RWY, a.z, Math.PI / 2); }
function buildAirport(A) { // one layout for every city (from the user airport pack): car park, terminal, tower, apron, hangar, 540 m runway, fenced airside, air freight depot
  const P_ = (u, w) => apW(A, u, w), put2 = (n, u, w, r, solid = true, sc) => { const [x, z] = P_(u, w); return apPut(n, x, z, r + A.a, solid, sc); };
  const R0 = apRect(A, -295, -42, 295, 96), R1 = apRect(A, -112, 96, 112, 176); for (const r of [R0, R1]) { NOGREEN.push(r); zoneGround(r, 0x8fa39a); } // airside + landside only (no big empty rectangle)
  const flatR = (u, w, lu, lw, y, mat) => { const [x, z] = P_(u, w), sw = Math.abs(Math.sin(A.a)) > 0.5; flat(sw ? lw : lu, sw ? lu : lw, x, y, z, mat); };
  // big car park in front of the terminal (124 x 44 m, 2 rows of bays)
  flatR(0, 143, 124, 44, 0.07, asphaltMat); flatR(0, 143, 110, 0.15, 0.08, paintMat);
  for (let u = -58; u <= 58; u += 2.8) if (Math.abs(u) > 5) { flatR(u, 158, 0.12, 5.2, 0.08, paintMat); flatR(u, 128, 0.12, 5.2, 0.08, paintMat); }
  const civil = CARS.filter(n => !/Police|SMAT|Taxi|Ambulance|Fire|Post|IceCream/i.test(n));
  for (let k = 0; k < 26; k++) { const u = -56.6 + Math.floor(rr(0, 40)) * 2.8; if (Math.abs(u) < 6) continue; const [x, z] = P_(u, k % 2 ? 158 : 128); parkCar(pick(civil), x, z, (k % 2 ? Math.PI : 0) + A.a); }
  { const [x, z] = P_(0, 166); groundSign('🅿️ Parking de l’aéroport', '#1565c0', x, z, A.a, 0.09); }
  // terminal (two modules, front turned to the car park), control tower, hangar on the airside
  const models = () => { // the airport pack's models: placed now if the pack is there, otherwise as soon as it arrives (it is loaded after the city opens)
  put2('AP_07Modulo1', -17.5, 104.5, -Math.PI / 2); put2('AP_07Modulo2', 17.6, 105.5, -Math.PI / 2);
  put2('AP_02ControlTower', 65, 100, 0); put2('AP_04Hangar', -85, 52, Math.PI / 2);
  // apron
  put2('AP_182Airplane', -25, 52, -Math.PI / 2); put2('AP_183Airplane', 25, 54, -Math.PI / 2);
  put2('AP_06Tunnel', -18, 83, Math.PI / 2, false); put2('AP_06Tunnel', 25, 83, Math.PI / 2, false);
  put2('AP_03AirplaneStairs', 40, 60, 0, false); put2('AP_20PassengerBus', 50, 72, 0); put2('AP_211BaggageTruck', -40, 72, 0); put2('AP_212BaggageTruck', -2, 68, Math.PI); put2('AP_19Firetruck', 68, 60, 0);
  for (let k = 0; k < 5; k++) put2('AP_05Container' + (k ? k + 1 : ''), -60 + k * 3, 64, 0);
  // runway: 4 pack pieces along u
  for (let k = 0; k < AP_TILES; k++) put2('AP_LandingTrack1Straight', -(AP_TILES - 1) * RWY / 2 + k * RWY, 0, Math.PI / 2, false);
  };
  // airside fence: from the back corners of the terminal around apron + runway (nobody walks onto the runway)
  chainFence([[-35, 90], [-280, 90], [-280, -28], [280, -28], [280, 90], [36, 90]].map(([u, w]) => P_(u, w)));
  { const SC = Object.keys(proto).filter(n => /^Suitcase_/.test(n)); for (let k = 0; k < 14 && SC.length; k++) { const [x, z] = k < 8 ? P_(rr(-14, 14), rr(118.5, 121)) : P_(rr(-44, -36), rr(69, 75)); put(pick(SC), x, 0, z, rr(0, 6.28)); } }
  { const [x, z] = P_(0, 117); groundSign('✈️ Aéroport · ' + A.c, '#0277bd', x, z, A.a, 0.09); }
  // air freight depot beside the car park (same depot building as the forest / quarry depots)
  { const [x, z] = P_(-76, 142); airCargo(A.c, x, z, A.a + Math.PI / 2); }
  // flights: counter at the terminal entrance, a pack airliner waiting at the start of the runway (nose along the runway)
  const [cx, cz] = P_(0, 120), pos = new THREE.Vector3(cx, 0, cz), mk = makeMarker(0x29b6f6, 6); mk.position.copy(pos);
  const af = { ...A, pos, mk, plane: null, home: null, dir: new THREE.Vector3(Math.cos(A.a), 0, -Math.sin(A.a)) }; airfields.push(af);
  const plane = () => { const nm = ['AP_181Airplane', 'AP_184Airplane'].find(n => proto[n]); if (!nm) return; const [px, pz] = P_(-AP_TILES * RWY / 2 + 30, 0); const o = makeObject(nm); o.scale.setScalar(APS); o.position.set(px, 0.1, pz); o.rotation.y = A.a; scene.add(o); af.plane = o; af.home = o.position.clone(); };
  if (proto.AP_LandingTrack1Straight) { models(); plane(); } else AP_LATE.push(models, plane); jobSpots.push({ kind: 'air', def: { label: '✈️ Aéroport' }, pos, mk, air: af });
}
const AP_LATE = [];
function buildAirfields() { for (const A of WORLD.airports) buildAirport(A); }
// ---- air freight (GDD: stocks are per city): drop goods at the airport depot, pay, collect them at the depot of the destination city
const airDepots = [], railDepots = [];
function airCargo(c, x, z, rot, net = 'air') {
  depotLook(x, z, rot, ['K_Containers_Box_Large', 'K_Containers_Pile_Medium', 'K_Containers_Crate_Large']); flat(9, 12, x + Math.sin(rot) * 9, 0.08, z + Math.cos(rot) * 9, new THREE.MeshStandardMaterial({ color: 0x1e88e5, roughness: 0.9, transparent: true, opacity: 0.5 }));
  const pos = new THREE.Vector3(x + Math.sin(rot) * 3, 0, z + Math.cos(rot) * 3), mk = makeMarker(0x1e88e5, 6); mk.position.copy(pos); groundSign(net === 'rail' ? '📦 Dépôt · Fret ferroviaire' : '📦 Dépôt · Fret aérien', '#5d4037', x - Math.sin(rot) * 8, z - Math.cos(rot) * 8, rot, 0.09);
  const d = { c, pos, mk, net }; (net === 'rail' ? railDepots : airDepots).push(d); jobSpots.push({ kind: 'aircargo', def: { label: net === 'rail' ? '📦 Fret ferroviaire' : '📦 Fret aérien' }, pos, mk, ac: d });
}
const AIR_FEE = (n) => 30 + n * 3;
function airCargoMenu(d) { // GDD: the truck unloads into the depot, the depot loads the plane (to another city) or a truck
  const RAIL = d.net === 'rail', A = RAIL ? (L.railc || (L.railc = {})) : (L.airc || (L.airc = {})), FEE = RAIL ? (n) => 15 + n : AIR_FEE, LIST = RAIL ? railDepots : airDepots, S = A[d.c] || (A[d.c] = ECO.newStore(10)), stock = Object.entries(S.items), car = player.inCar;
  const cap = car ? trunkSlots(car) * ECO.SLOT_UNITS : INV_MAX, who = car ? '🚚 ' + (car.name || 'véhicule') : '🎒 sac';
  const rows = [{ sep: '📦 Dépôt fret de ' + d.c + ' : ' + (stock.map(([r, q]) => q + ' ' + ECO.itemName(r)).join(', ') || 'vide') + ' · ' + who + ' : ' + invCount() + ' / ' + cap }];
  for (const [r, q] of Object.entries(J.inv)) if (q > 0) rows.push({ t: '⬇️ Décharger ' + q + ' ' + ECO.itemName(r) + ' dans le dépôt', fn: () => { const n = ECO.storeIn(S, r, J.inv[r]); J.inv[r] -= n; if (!J.inv[r]) delete J.inv[r]; banner(n ? n + ' déchargés' : 'Dépôt plein (10 emplacements)', 1200); } });
  for (const [r, q] of stock) rows.push({ t: '⬆️ Charger ' + q + ' ' + ECO.itemName(r) + (car ? ' dans le véhicule' : ' dans le sac'), fn: () => { const n = Math.min(q, cap - invCount()); ECO.takeFrom(S, r, n); J.inv[r] = (J.inv[r] || 0) + n; banner(n ? n + ' chargés' : 'Plus de place', 1200); } });
  const tot = stock.reduce((a, [, q]) => a + q, 0);
  for (const b of LIST) if (b !== d) rows.push({ t: (RAIL ? '🚆 Charger le train vers la gare de ' : '✈️ Charger l’avion vers ') + b.c + ' — ' + FEE(tot) + ' $', dis: !tot, fn: () => { if (!payMoney(FEE(tot))) return; const T = A[b.c] || (A[b.c] = ECO.newStore(10)); let left = 0; for (const [r, q] of Object.entries(S.items)) { const n = ECO.storeIn(T, r, q); ECO.takeFrom(S, r, n); left += q - n; } phoneNotify(RAIL ? '🚆 Fret ferroviaire' : '✈️ Fret aérien', 'Marchandises arrivées au dépôt fret de ' + b.c + (left ? ' (' + left + ' restées ici : dépôt d’arrivée plein)' : '')); } });
  openMenu((RAIL ? '📦 Gare de marchandises · ' : '📦 Dépôt · Fret aérien · ') + d.c, rows, RAIL ? 'Camion → gare → train → gare de la ville d’arrivée → camion. Le train relie les zones industrielles des villes.' : 'Camion → dépôt → avion → dépôt de la ville d’arrivée → camion. Les stocks ne sont pas partagés entre les villes.');
}
let FL = null;
function flightMenu(af) {
  openMenu('✈️ Aéroport · ' + af.c, airfields.filter(b => b !== af).map(b => ({ t: '🛫 Vol vers ' + b.c + ' — ' + FLIGHT + ' $', fn: () => { if (!af.plane) { banner('Aucun avion disponible', 1400); return; } if (!payMoney(FLIGHT)) return; closeMenu(); FL = { from: af, to: b, t: 0 }; player.onBus = { obj: af.plane, taxi: true }; player.ch.o.visible = false; banner('🛫 Décollage vers ' + b.c, 1600); }, keep: false })),
    'Les avions relient les villes entre elles (les taxis et les bus restent dans leur ville).');
}
function updateFlight(dt) {
  if (!FL) return; FL.t += dt; const p = FL.from.plane, k = Math.min(1, FL.t / 4);
  const run = AP_TILES * RWY - 80; p.position.copy(FL.from.home).addScaledVector(FL.from.dir, run * k * k); p.position.y = FL.from.home.y + Math.max(0, (k - 0.7) * 90); p.rotation.z = 0; 
  if (FL.t > 4) { p.position.copy(FL.from.home); const to = FL.to; FL = null; player.onBus = null; player.ch.o.visible = true; const v = new THREE.Vector3(to.pos.x + 3, 0, to.pos.z + 2); collide(v, 0.6); player.pos.set(v.x, groundY(v.x, v.z), v.z);
    GT.min += 45; banner('🛬 Arrivé : ' + to.c, 1800); phoneNotify('✈️ Vol', 'Atterrissage à ' + to.c); }
}
function forestDress(f) { // natural wood: density highest in the core, ragged edges spilling 30 m out, one clearing, undergrowth, mossy rocks, fallen logs
  const [a, b, c, d] = f.rect, cx = (a + c) / 2, cz = (b + d) / 2, hw = (c - a) / 2 + 30, hd = (d - b) / 2 + 30, cl = [cx + rr(-20, 20), cz + rr(-20, 20)], ex = (L) => L.filter(n => proto[n]);
  const TR = ex(['N_Conifer_Tree_2_DH', 'N_Conifer_Tree_2_DH', 'N_Big_Tree_1_AD', 'N_Big_Tree_1_AD', 'N_Poplar_Tree_2_GC']), UN = Object.keys(proto).filter(n => /^Bush_[12]_[A-C]_\d$/.test(n)), GR = Object.keys(proto).filter(n => /^Grass_[A-E]_\d_?$/.test(n));
  const RK = ex(['N_Rock_10_1_A', 'N_Rock_11_1_A', 'N_Rock_12_2_A', 'N_Rock_14_1_A', 'RockFormation_1']), LG = ex(['N_Wooden_Log_1_1_A', 'N_Wooden_Log_1_2_A']), road = (x, z) => WORLD.nearRoad && WORLD.nearRoad(x, z, 6);
  for (let z = cz - hd; z < cz + hd; z += 6) for (let x = cx - hw; x < cx + hw; x += 6) {
    const px = x + rr(-2.4, 2.4), pz = z + rr(-2.4, 2.4), e = Math.max(Math.abs(px - cx) / hw, Math.abs(pz - cz) / hd) + vnoise(px / 25, pz / 25) * 0.18; if (e > 1 || road(px, pz) || DEPOT_RECTS.some(r => px > r[0] && px < r[2] && pz > r[1] && pz < r[3])) continue;
    if (Math.hypot(px - cl[0], pz - cl[1]) < 16) { if (WR() < 0.25 && GR.length) put(pick(GR), px, 0, pz, rr(0, 6), rr(1, 1.6)); continue; } // clearing
    const core = 1 - smooth(0.55, 1, e), r = WR();
    if (r < 0.5 + core * 0.45) { put(pick(TR), px, 0, pz, rr(0, 6.28), 1.6 + core * 0.8 + rr(-0.2, 0.4)); treeCol(px, pz, 0.5); }
    else if (r < 0.32 + core * 0.45 && UN.length) put(pick(WR() < 0.6 ? UN : GR), px, 0, pz, rr(0, 6.28), rr(1, 1.7));
    else if (r > 0.985 && RK.length) put(pick(RK), px, 0, pz, rr(0, 6.28), rr(0.8, 1.6));
    else if (r > 0.97 && LG.length) put(pick(LG), px, 0, pz, rr(0, 6.28), rr(1.2, 1.6));
  }
}
function buildZones() {
  const W = WORLD; buildAirfields(); buildRailStations(); W.villages.forEach(buildVillage); buildValleyFarm();
  for (const f of W.forests) { NOGREEN.push(f.rect); harvestZone(f.rect, [['bois', 45]]); depotAt(f.depot[0], f.depot[1], 'foret', f.n); forestDress(f); }
  for (const q of W.quarries) { zoneGround(q.rect, q.ground); NOGREEN.push(q.rect); const n = { pierre: 26, sable: 14, argile: 20, fer: 8, cuivre: 8, argent: 6, or: 5 }; harvestZone(q.rect, q.res.map(r => [r, n[r]]));
    const [a, b, c, d] = q.rect, e = q.road[q.road.length - 1]; depotAt(e[0] + (e[0] < (a + c) / 2 ? 8 : -8), e[1] + 10, 'carriere', q.n); groundSign('⛏️ ' + q.n, '#546e7a', (a + c) / 2, b - 6, 0, 0.06);
    if (proto.C_Quarry) { const o = makeObject('C_Quarry'); o.position.set(a + 15, 0.24, d - 15); o.rotation.y = 1; scene.add(o); parkedPlayerCars.push({ obj: o, speed: 0 }); } }
}
function depotMenu(dp) { // §20 / §21.3.1: deposit and take back the zone's resources; paid sending to the company warehouse
  const S = (L.depots || (L.depots = {}))[dp.name] || (L.depots[dp.name] = ECO.newStore(10)), acc = ECO.DEPOT_ACCEPT[dp.kind] || [];
  const rows = [{ sep: '🏷️ Accepte : ' + acc.map(r => ECO.itemName(r)).join(', ') + ' · stock : ' + (Object.entries(S.items).map(([r, q]) => q + ' ' + ECO.itemName(r)).join(', ') || 'vide') }];
  for (const r of acc) if (J.inv[r]) rows.push({ t: '⬇️ Déposer ' + J.inv[r] + ' ' + ECO.itemName(r), fn: () => { const n = ECO.storeIn(S, r, J.inv[r]); J.inv[r] -= n; if (!J.inv[r]) delete J.inv[r]; banner(n ? n + ' déposés' : 'Dépôt plein', 1200); } });
  for (const [r, q] of Object.entries(S.items)) rows.push({ t: '⬆️ Reprendre ' + q + ' ' + ECO.itemName(r), fn: () => { const n = Math.min(q, INV_MAX - invCount()); ECO.takeFrom(S, r, n); J.inv[r] = (J.inv[r] || 0) + n; banner(n ? n + ' repris' : 'Inventaire plein', 1200); } });
  const wh = (WH.list || []).map(w => ({ w, s: myWh(w) })).find(x => x.s); const tot = Object.values(S.items).reduce((a, b) => a + b, 0), fee = Math.ceil(tot * 0.5) + 20;
  rows.push({ t: '🚚 Envoyer tout vers mon entrepôt — ' + fee + ' $', dis: !wh || !tot, fn: () => { if (!payMoney(fee)) return; for (const [r, q] of Object.entries(S.items)) { const n = ECO.storeIn(wh.s.store, r, q); ECO.takeFrom(S, r, n); } banner('🚚 Ressources envoyées vers ton entrepôt', 1800); } });
  openMenu('📦 Dépôt · ' + dp.name, rows, wh ? 'Envoi payant vers ' + ECO.WAREHOUSE[wh.w.size].n : 'Envoi vers un entrepôt : il faut en louer ou en acheter un.');
}
function buildTowns() {
  const C = WORLD.cities;
  buildTown('nord', 'Ville Nord', C.nord[0], C.nord[1], 'N'); buildTown('ouest', 'Ville Ouest', C.ouest[0], C.ouest[1], 'W');
  buildTown('est', 'Ville Est', C.est[0], C.est[1], 'E'); buildTown('port', 'Ville Portuaire', C.port[0], C.port[1], 'S');
}
function buildWorld() {
  const W = WORLD, S = 9200;
  // sea (south) and lakes, river from Lac Nord to the sea
  const water = new THREE.MeshStandardMaterial({ color: 0x2f8fd8, roughness: 0.25, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const sea = new THREE.Mesh(new THREE.PlaneGeometry(S, 900), water); sea.rotation.x = -Math.PI / 2; sea.position.set(0, 0.02, W.seaZ + 450); scene.add(sea);
  for (const [, x, z, r] of W.lakes) { const l = new THREE.Mesh(new THREE.CircleGeometry(r, 48), water); l.rotation.x = -Math.PI / 2; l.position.set(x, 0.16, z); l.scale.set(1, 0.75, 1); scene.add(l);
    const sh = new THREE.Mesh(new THREE.CircleGeometry(r + 6, 48), new THREE.MeshStandardMaterial({ color: 0xe9d9a8, roughness: 1 })); sh.rotation.x = -Math.PI / 2; sh.position.set(x, 0.1, z); sh.material.polygonOffset = true; sh.material.polygonOffsetFactor = -2; sh.material.polygonOffsetUnits = -2; sh.scale.set(1, 0.75, 1); scene.add(sh); }
  W.river = curve([[-988, -1660], [-1250, -1000], [-1220, -200], [-1400, 520], [-1600, 900], [-1500, 1290], [-1456, 1820], [-858, 2548], [-442, W.seaZ + 40]], 10); ribbon(W.river, 16, water, 0.05);
  // main roads: ring around the central city with 4 exits (roundabouts) and 4 axes to the cities, outer road through the villages
  const R0 = W.ringR; // (no ring road any more: each city avenue runs straight into its motorway)
  const ax = lineX(8); // city avenue continuing outside
  road([[ax, -HALF], [ax, -R0 - 4]]); road([[ax, HALF], [ax, R0 + 4]]); road([[-HALF, ax], [-R0 - 4, ax]]); road([[HALF, ax], [R0 + 4, ax]]); // avenue → narrow end of the motorway taper
  // motorways (dual carriageway) from the ring to the 4 cities: straight, no junction on the way except the motorway exits added with the villages
  const C = W.cities, TH = W.townN * P / 2 + 4, EX = []; // rails open at the interchanges (see layHighway) // motorway exits = start of the village / farm roads
  // §14: one service area per motorway (rest area beside the carriageway, fuel dearer than in town); the guard rail opens in front of it
  W.aires = []; // the 4 identical rest-area car parks were removed (asked by the user)
  for (const A of W.aires) for (const k of [-16, -6, 6, 16]) EX.push(A.ns ? [ax + HW.rail, A.z + k] : [A.x + k, ax - HW.rail]);
  const TOLLS = [[ax, -R0 - 60, 0, -1], [ax, R0 + 60, 0, 1], [-R0 - 60, ax, -1, 0], [R0 + 60, ax, 1, 0]]; TOLL_AT = TOLLS.map(t => [t[0], t[1]]);
  highway([[ax, -R0 - 6], [ax, C.nord[1] + TH]], EX); highway([[ax, R0 + 6], [ax, C.port[1] - TH]], EX);
  highway([[-R0 - 6, ax], [C.ouest[0] + TH, ax]], EX); highway([[R0 + 6, ax], [C.est[0] - TH, ax]], EX);
  // exit roads (one lane each way) to the villages and Valley Farm, short tracks from the outer road to the quarries: no other junction
  for (const A of W.airports) road(A.road || [A.gate, ...A.via]);
  for (const v of W.villages) { road(v.road); WORLD_ROADS[WORLD_ROADS.length - 1].icName = v.n; } road(W.farm.road); WORLD_ROADS[WORLD_ROADS.length - 1].icName = 'Valley Farm'; for (const q of W.quarries) road(q.road);
  for (const A of W.aires) { const w = A.ns ? 31 : 50, d = A.ns ? 50 : 31; flat(w, d, A.x, 0.02, A.z, roadMat); groundSign('⛽ ' + A.n, '#f9a825', A.x, A.z + (A.ns ? -26 : -14), 0, 0.06);
    if (proto.X_Gas_station) { const o = makeObject('X_Gas_station'); o.position.set(A.x + (A.ns ? 9 : 0), 0, A.z + (A.ns ? 0 : -9)); o.rotation.y = A.ns ? -Math.PI / 2 : Math.PI; scene.add(o); }
    for (const k of [-5, 5]) { const p = new THREE.Vector3(A.x + (A.ns ? -10 : k * 2.4), SW, A.z + (A.ns ? k * 2.4 : 10)); p.hw = A.n; const r = stopRing(0xf9a825); r.position.copy(p); pumpSpots.push(p); } }
  // outer road linking neighbouring cities (through the villages): few long straight sections, it only meets the cities
  road([[C.nord[0] + TH, C.nord[1]], W.outer[0], [C.est[0], C.est[1] - TH]]);
  road([[C.est[0], C.est[1] + TH], W.outer[1], [C.port[0] + TH, C.port[1]]]);
  road([[C.port[0] - TH, C.port[1]], W.outer[2], [C.ouest[0], C.ouest[1] + TH]]);
  road([[C.ouest[0], C.ouest[1] - TH], W.outer[3], [C.nord[0] - TH, C.nord[1]]]);
  // tolls just outside the ring on the 4 axes (barrier + kiosk from the city pack)
  // toll plazas: one booth + one lifting arm per lane (2 lanes each way), the two lanes of a direction split by a guard rail up to the arm
  for (const [x, z, dx, dz] of TOLLS) {
    const lot = { x, z, toll: true, label: 'Péage' }; W.tolls.push(lot); const px = dz ? 1 : 0, pz = dz ? 0 : 1, ux = dz ? 0 : 1, uz = dz ? 1 : 0;
    const at = (lat, al) => [x + px * lat + ux * al, z + pz * lat + uz * al], armRot = sd => dz ? (sd > 0 ? Math.PI / 2 : -Math.PI / 2) : (sd > 0 ? 0 : Math.PI), kRot = dz ? 0 : Math.PI / 2;
    put._raw = 1;
    for (const sd of [-1, 1]) {
      let g = at(sd * (HW.med - 0.25), 0); let G = makeGate(g[0], g[1], armRot(sd), lot); if (G) G.len = 2.9; // inner lane: post on the median side, arm across the lane
      g = at(sd * (HW.edge + 0.25), 0); G = makeGate(g[0], g[1], armRot(-sd), lot); if (G) G.len = 2.9; // solid part = the lane only, so the next lane's arm never touches a car   // outer lane: post on the shoulder
      for (const al of [-21, -15, -9, -3, 3, 9, 15, 21]) { const p = at(sd * HW.sep, al); put('RoadBarier_2_A_1', p[0], 0, p[1], dz ? 0 : Math.PI / 2); propCols.push([p[0] - 0.3, p[1] - 0.3, p[0] + 0.3, p[1] + 0.3]); } // lane separator through the plaza
      for (const al of [-9, -3, 3, 9]) { const p = at(sd * HW.rail, al); put('RoadBarier_2_A_1', p[0], 0, p[1], dz ? 0 : Math.PI / 2); propCols.push([p[0] - 0.3, p[1] - 0.3, p[0] + 0.3, p[1] + 0.3]); }
      if (proto.Kiosk_1_A) { let k = at(0, sd * 4); put('Kiosk_1_A', k[0], 0, k[1], kRot + (sd > 0 ? 0 : Math.PI)); propCols.push([k[0] - (dz ? 1.5 : 2.3), k[1] - (dz ? 2.3 : 1.5), k[0] + (dz ? 1.5 : 2.3), k[1] + (dz ? 2.3 : 1.5)]);
        k = at(sd * (HW.rail + 1.9), 0); put('Kiosk_1_A', k[0], 0, k[1], kRot + (sd > 0 ? Math.PI : 0)); }
    }
    put._raw = 0;
  }
  buildRailway();
  const ZR = worldZones().map(z => z.rect);
  // ground kept flat under/around everything built: roads, towns, zones, lakes, river, beach
  { const seg = [], box = ZR.slice();
    for (const r of WORLD_ROADS) { const P2 = r.closed ? r.pts.concat([r.pts[0]]) : r.pts; for (let k = 0; k + 1 < P2.length; k++) seg.push([P2[k][0], P2[k][1], P2[k + 1][0], P2[k + 1][1], r.w / 2 + 2]); }
    for (let k = 0; k + 1 < W.river.length; k++) seg.push([W.river[k][0], W.river[k][1], W.river[k + 1][0], W.river[k + 1][1], 10]);
    for (const [, lx, lz, r] of W.lakes) box.push([lx - r - 8, lz - r * 0.75 - 8, lx + r + 8, lz + r * 0.75 + 8]);
    box.push([-HALF - 12, -HALF - 12, HALF + 12, HALF + 12]); for (const c2 of Object.values(C)) box.push([c2[0] - 125, c2[1] - 125, c2[0] + 125, c2[1] + 125]); { const th = WORLD.townN * P / 2 + 12; for (const c2 of Object.values(C)) box.push([c2[0] - th, c2[1] - th, c2[0] + th, c2[1] + th]); } /* the whole town grid, edge streets included (the towns are built later) */ /* the whole town, its edge streets included */
    for (const r0 of [...W.villages.map(v => v.road[0]), W.farm.road[0]]) { const b = [r0[0] - 200, r0[1] - 200, r0[0] + 200, r0[1] + 200]; box.push(b); NOGREEN.push(b); } // interchanges: flat ground, no plateau or trees over the ramps
    for (const T of W.tolls) box.push([T.x - 20, T.z - 20, T.x + 20, T.z + 20]); for (const A of W.aires || []) box.push([A.x - 26, A.z - 26, A.x + 26, A.z + 26]);
    buildFlatGrid({ seg, box }); } prof('flatgrid+levels');
  EMB_ON = true; prof('terrainTiles');
  const nearRoad = (x, z, m) => WORLD_ROADS.some(r => { const P = r.closed ? r.pts.concat([r.pts[0]]) : r.pts; for (let i = 0; i + 1 < P.length; i++) { const [ax2, az2] = P[i], [bx, bz] = P[i + 1], vx = bx - ax2, vz = bz - az2, t2 = Math.max(0, Math.min(1, ((x - ax2) * vx + (z - az2) * vz) / (vx * vx + vz * vz))); if (Math.hypot(x - ax2 - vx * t2, z - az2 - vz * t2) < r.w / 2 + m) return true; } return false; });
  W.nearRoad = nearRoad;
  // fast tests: the flat grid already knows the distance to every road, town and zone; cliffs are skipped
  const steep = (x, z) => { const h = worldH(x, z); return Math.abs(worldH(x + 3, z) - h) + Math.abs(worldH(x, z + 3) - h) > 2.4; };
  const free = (x, z) => (Math.abs(x) > HALF + 30 || Math.abs(z) > HALF + 30) && z < W.beachZ - 30 && flatF(x, z) > 0.12 && !W.lakes.some(([, lx, lz, r]) => Math.hypot(x - lx, (z - lz) / 0.75) < r + 15) && !steep(x, z) && !DEPOT_RECTS.some(r => x > r[0] - 6 && x < r[2] + 6 && z > r[1] - 6 && z < r[3] + 6);
  W.freeScatter = free;
  const has = n => proto[n] ? n : proto[n + '_'] ? n + '_' : null, fam = (p) => Array.from({ length: 8 }, (_, i) => has(p + (i + 1))).filter(Boolean), ex = (a) => a.filter(n => proto[n]);
  const TREES = ['Tree_A_', 'Tree_B_', 'Tree_C_', 'Tree_D_', 'Tree_E_', 'Tree_F_'].flatMap(p => fam(p)), BIG = ex(['N_Big_Tree_1_AD', 'N_Poplar_Tree_2_GC']), CONIF = ex(['N_Conifer_Tree_2_DH']);
  const UNDER = ex(['Bush_1_A_1', 'Bush_1_A_2', 'Bush_1_A_3', 'Bush_1_B_1', 'Bush_1_B_2', 'Bush_1_B_3', 'Bush_1_C_1', 'Bush_1_C_2', 'Bush_1_C_3', 'Bush_2_A_1', 'Bush_2_A_2', 'Bush_2_B_1', 'Bush_2_B_2']);
  const FLOW = ex(['Flowers_1_A', 'Flowers_1_B', 'Flowers_1_C', 'Flowers_2_A', 'Flowers_2_B', 'Flowers_3_A', 'Flowers_3_B', 'Flowers_4_B', 'Flowers_4_C', 'Flower_1_A', 'Flower_1_B', 'Flower_1_C']);
  const GRASS = ['Grass_A_', 'Grass_B_', 'Grass_C_', 'Grass_D_', 'Grass_E_'].flatMap(p => fam(p).slice(0, 5)), LOGS = ex(['N_Wooden_Log_1_1_A', 'N_Wooden_Log_1_2_A']);
  const ROCKS = ex(['RockFormation_1', 'RockFormation_2', 'RockFormation_3', 'N_Rock_10_1_A', 'N_Rock_11_1_A', 'N_Rock_12_2_A', 'N_Rock_14_1_A', 'Rock_1_A', 'Rock_2_A', 'Rock_3_A']);
  const DC = Object.keys(proto).filter(n => /^D_Cactus/.test(n)), DCb = DC.filter(n => /_[12]/.test(n)), DCs = DC.filter(n => !/_[12]/.test(n)), DR = Object.keys(proto).filter(n => /^D_Rock/.test(n)), DSm = Object.keys(proto).filter(n => /^D_(Bone|Pebble)/.test(n)), DG = Object.keys(proto).filter(n => /^D_Grass_[LMS]/.test(n));
  const jit = (gx, gz, s, k) => [gx + (hash2(gx * 7 + k, gz * 13) - 0.5) * s * 0.9, gz + (hash2(gx * 11, gz * 5 + k) - 0.5) * s * 0.9];
  const cnt = { tree: 0, under: 0, flow: 0, rock: 0, cactus: 0, dsm: 0, dg: 0 }; put._inst = 1; // countryside props: instanced per 400 m cell, drawn only near the camera
  // vegetation by biome: forested hills (dense woods, clearings), plains (scattered trees, meadows), coast (wind-blown trees, bushes), desert (cacti)
  for (let gz = -W.play + 20; gz < W.beachZ - 30; gz += 11) for (let gx = -W.play + 20; gx < W.play - 20; gx += 11) {
    const [x, z] = jit(gx, gz, 11, 1), r = hash2(gx * 3 + 1, gz * 3 + 7); if (r > 0.75 && r < 0.985) continue; // most cells stay empty: quick exit
    const B = biomeW(x, z); if (B.d > 0.55) continue; const td = treeD(x, z);
    const pT = B.f * (smooth(-0.25, 0.25, td) * 0.45) + B.p * (smooth(0.15, 0.5, td) * 0.35 + 0.02) + B.c * 0.05;
    if (r < pT) { if (!free(x, z)) continue; const north = smooth(-2000, -3000, z), L = (hash2(Math.floor(x / 220), Math.floor(z / 220)) < 0.3 + north * 0.5 + B.f * 0.15) && CONIF.length ? CONIF : (hash2(gx, gz) < 0.06 && BIG.length ? BIG : TREES);
      put(pick(L), x, 0, z, rr(0, 6.28), (L === CONIF ? 1.35 : 1.15) + Math.max(0, td) * 1.2 + rr(-0.15, 0.4)); treeCol(x, z, 0.45); cnt.tree++; continue; }
    if (r < pT + 0.07 * (B.f * 0.8 + B.c + B.p * 0.5)) { if (!free(x, z)) continue; put(pick(hash2(gx, gz + 3) < 0.55 ? UNDER : GRASS), x, 0, z, rr(0, 6.28), rr(1, 1.8)); cnt.under++; continue; }
    if (r < 0.75 && B.p > 0.4 && fbm(x / 90 + 11, z / 90 - 4) > 0.3) { if (!free(x, z)) continue; put(pick(hash2(gx + 5, gz) < 0.65 ? FLOW : GRASS), x, 0, z, rr(0, 6.28), rr(1, 1.6)); cnt.flow++; continue; }
    if (r >= 0.985 && B.d > 0.15 && DG.length) { if (!free(x, z)) continue; put(pick(DG), x, 0, z, rr(0, 6.28), rr(1.2, 2)); cnt.dg++; continue; }
    if (r >= 0.993 && td > 0.3 && LOGS.length && free(x, z)) put(pick(LOGS), x, 0, z, rr(0, 6.28), rr(1.2, 1.7));
  }
  put._ck = 400; const DEN = { bas: 10.5, moyen: 8.5, haut: 7 }[QUAL] || 8.5; // dense nature: 400 m buckets; spacing of the deep woods by quality
  prof('scatter-main');
  // deep woods: in the forest biome core the trees stand on a 7 m grid with tall canopies (no line of sight through, room to walk between trunks)
  const KFT = Object.keys(proto).filter(n => (QUAL === 'bas' ? /^KF_Tree_[1-4]_B$/ : /^KF_Tree_[1-7]_[BC]$/).test(n)), DEEP = KFT.length ? KFT : CONIF.concat(BIG, BIG); cnt.deep = 0;
  if (DEEP.length) for (let gz = -W.play + 20; gz < W.beachZ - 30; gz += DEN) for (let gx = -W.play + 20; gx < W.play - 20; gx += DEN) {
    const [x, z] = jit(gx, gz, DEN - 1, 9), B = biomeW(x, z); if (B.f < 0.6) continue; const td = treeD(x, z); if (td < -0.3) continue;
    if (hash2(gx * 13 + 4, gz * 7 + 1) > 0.55 + smooth(-0.3, 0.1, td) * 0.4) continue; if (!free(x, z)) continue;
    const north = smooth(-2000, -3000, z), L = hash2(Math.floor(x / 160), Math.floor(z / 160)) < 0.35 + north * 0.5 && CONIF.length ? CONIF : DEEP;
    const nm = KFT.length && hash2(gx + 3, gz - 5) < 0.75 ? pick(KFT) : pick(L); put(nm, x, 0, z, rr(0, 6.28), /^KF_/.test(nm) ? 1.6 + rr(0, 0.6) : (L === CONIF ? 2.0 : 1.8) + rr(0, 0.8)); treeCol(x, z, /^KF_/.test(nm) ? 0.45 : 0.5); cnt.deep++; }
  prof('deepwoods');
  // plateau edges: one Hill_Top piece on the edge cell, Hill_Cliff pieces stacked down to the lower neighbour (Tall ones cover two levels)
  cnt.hillTop = 0; cnt.cliff = 0; if (HILL.LV && proto.KF_Hill_Top_B_Side) { const Lv = HILL.LV, n = HILL.n, C = HILL.C, S = HILL.S, H = HILL.H, T = TERRAIN; put._raw = 1;
    const at = (i, j) => { const v = Lv[j * n + i]; return v < 0 ? 99 : v; };
    const stack = (base, k0, k1, x, z) => { let k = k1 - 1; while (k >= k0) { if (k - 1 >= k0 && proto['KF_Hill_Cliff_Tall_' + base]) { put('KF_Hill_Cliff_Tall_' + base, x, (k - 1) * H, z, 0, S); k -= 2; } else { put('KF_Hill_Cliff_' + base, x, k * H, z, 0, S); k--; } cnt.cliff++; } };
    for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) { const L = Lv[j * n + i]; if (L <= 0) continue;
      const N = at(i, j - 1), Sx = at(i, j + 1), W = at(i - 1, j), E = at(i + 1, j), lo = (v) => v < L, x = T.o + (i + 0.5) * C, z = T.o + (j + 0.5) * C, y = L * H;
      const n_ = lo(N), s_ = lo(Sx), w_ = lo(W), e_ = lo(E); let piece = null, low = L;
      if ((n_ && s_) || (w_ && e_)) { piece = 'E'; low = Math.min(N, Sx, W, E); put('KF_Hill_Top_E_Cap', x, y, z, 0, S); }
      else if (n_ && w_) { piece = 'A_OuterCorner'; low = Math.max(N, W); } else if (n_ && e_) { piece = 'C_OuterCorner'; low = Math.max(N, E); }
      else if (s_ && w_) { piece = 'G_OuterCorner'; low = Math.max(Sx, W); } else if (s_ && e_) { piece = 'I_OuterCorner'; low = Math.max(Sx, E); }
      else if (n_) { piece = 'B_Side'; low = N; } else if (s_) { piece = 'H_Side'; low = Sx; } else if (w_) { piece = 'D_Side'; low = W; } else if (e_) { piece = 'F_Side'; low = E; }
      else { const NW = at(i - 1, j - 1), NE = at(i + 1, j - 1), SW = at(i - 1, j + 1), SE = at(i + 1, j + 1);
        if (lo(NW)) { piece = 'A_InnerCorner'; low = NW; } else if (lo(NE)) { piece = 'C_InnerCorner'; low = NE; } else if (lo(SW)) { piece = 'G_InnerCorner'; low = SW; } else if (lo(SE)) { piece = 'I_InnerCorner'; low = SE; } }
      if (!piece) continue; if (piece !== 'E') put('KF_Hill_Top_' + piece, x, y, z, 0, S); cnt.hillTop++;
      stack(piece, Math.max(0, Math.min(low, L - 1)), L, x, z); }
    put._raw = 0; }
  prof('hillmodules');
  // boulders along the foot of the plateau cliffs (like the reference: grey rocks lining the steps)
  cnt.foot = 0; for (let gz = -W.play + 20; gz < W.beachZ - 30; gz += 9) for (let gx = -W.play + 20; gx < W.play - 20; gx += 9) {
    if (hash2(gx * 5 + 3, gz * 11 + 2) > 0.22) continue; const [x, z] = jit(gx, gz, 8, 4), B = biomeW(x, z); if (B.d > 0.5) continue;
    const h = worldH(x, z), up = Math.max(worldH(x + 6, z), worldH(x - 6, z), worldH(x, z + 6), worldH(x, z - 6)); if (up - h < 3 || !free(x, z)) continue;
    const KR = Object.keys(proto).filter(n => /^KF_Rock_[1-6]_[C-E]$/.test(n)); put(pick(KR.length ? KR : ROCKS), x, 0, z, rr(0, 6.28), KR.length ? rr(1.2, 2.4) : rr(0.9, 2.2)); cnt.foot++; }
  put._ck = 0;
  // rock clusters at the foot of the cliffs and in the plains (desert-pack rocks in the desert)
  for (let gz = -W.play + 40; gz < W.beachZ - 50; gz += 70) for (let gx = -W.play + 40; gx < W.play - 40; gx += 70) {
    const [cx2, cz2] = jit(gx, gz, 70, 3); if (fbm(cx2 / 170 - 8, cz2 / 170 + 2) < 0.28) continue; const B = biomeW(cx2, cz2), L = B.d > 0.5 && DR.length ? DR : ROCKS, n = 2 + Math.floor(hash2(gx, gz) * 5);
    for (let k = 0; k < n; k++) { const x = cx2 + rr(-10, 10), z = cz2 + rr(-10, 10); if (!free(x, z)) continue; const nm = pick(L); put(nm, x, 0, z, rr(0, 6.28), /Rock_(1|10)$|Formation_2/.test(nm) ? rr(0.5, 0.9) : k === 0 ? rr(1.8, 3) : rr(0.8, 1.6)); cnt.rock++; } }
  // desert: cactus colonies, rocks on the crests, bones / pebbles in the hollows
  for (let gz = -W.play + 20; gz < W.beachZ - 30; gz += 9) for (let gx = -W.play + 20; gx < W.desertX + 250; gx += 9) {
    const [x, z] = jit(gx, gz, 9, 5), r = hash2(gx * 5 + 2, gz * 3 + 9); if (r > 0.3 && r < 0.97) continue; const dw = desertW(x, z); if (dw < 0.45) continue; const col = fbm(x / 110 + 30, z / 110 - 12);
    if (r <= 0.3 && col > 0.12 && r < smooth(0.12, 0.5, col) * 0.5 * dw) { if (!free(x, z)) continue; const big = col > 0.4 && r < 0.1; put(pick(big && DCb.length ? DCb : DCs.length ? DCs : DC), x, 0, z, rr(0, 6.28), big ? rr(1.8, 2.8) : rr(1.1, 1.9)); cnt.cactus++; continue; }
    if (r >= 0.985 && DR.length && free(x, z)) { put(pick(DR), x, 0, z, rr(0, 6.28), rr(0.8, 1.6)); cnt.rock++; }
    else if (r >= 0.977 && DSm.length && free(x, z)) { put(pick(DSm), x, 0, z, rr(0, 6.28), rr(1.2, 2)); cnt.dsm++; }
    else if (r >= 0.97 && DG.length && free(x, z)) { put(pick(DG), x, 0, z, rr(0, 6.28), rr(1, 1.6)); cnt.dg++; }
  }
  put._inst = 0;
  // boats moored on the lakes
  if (proto.I_Boat) for (const [, lx, lz, lr] of W.lakes) for (let i = 0; i < 2; i++) { const a = rr(0, 6.28); put('I_Boat', lx + Math.cos(a) * lr * 0.8, 0.16, lz + Math.sin(a) * lr * 0.75 * 0.8, a, 2); }
  prof('scatter-end'); console.log('SCEN ' + JSON.stringify(cnt));
}
function environment() {
  buildWorld();
  // outer ring of greenery
  for (let i = 0; i < 600; i++) {
    const a = rr(0, 6.283), r = rr(HALF + 10, HALF + 90);
    const tx = Math.cos(a) * r, tz = Math.sin(a) * r;
    if ((tz > HALF && tx > -110 && tx < 120) || (tz < -HALF && tx > -70 && tx < 130)) continue;
    if (Math.abs(Math.hypot(tx, tz) - WORLD.ringR) < 14 || Math.abs(tx - lineX(8)) < 10 || Math.abs(tz - lineX(8)) < 10) continue; // keep the ring road / axes clear
    put(pick(['Tree_A_1', 'Tree_A_2', 'Tree_A_3', 'Tree_A_4', 'Tree_A_6', 'Tree_A_7', 'Tree_A_5']), Math.cos(a) * r, 0, Math.sin(a) * r, rr(0, 6), rr(1.3, 2.2));
  }
  const sky = loadTexBlob(BASE + 'tex/sky_panorama.jpg', t => {
    t.mapping = THREE.EquirectangularReflectionMapping; t.colorSpace = THREE.SRGBColorSpace;
    scene.background = t;
    const pm = new THREE.PMREMGenerator(renderer); scene.environment = pm.fromEquirectangular(t).texture;
    skyReady = true;
  });
  scene.backgroundIntensity = 1.0;
  scene.fog = SHOT ? new THREE.Fog(0xcfe3f4, 600, 1800) : new THREE.Fog(0xcfe3f4, QS.fog[0], QS.fog[1]);
}
let skyReady = false;

// ---------------------------------------------------------------- dynamic: traffic
const CARS = [], NPC_VANS = [];
const cars = [];
function initCarsList() {
  for (const n of Object.keys(proto)) if (/^(C_(Femintine|Mascuilo|car3)|SportCar_\d+|PickUp_\d+|PostCar_\d+|Van_\d+|Ambulance|IceCreamTruck_\d|PoliceCar|SMAT|Taxi|Car_\d+_[A-Z]+|Taxi_\d|Car_Police_\d_A_1|Ambulance_2_A|PostCar_1_A|IceTruck_1_A|Truck_A|RVCar_A|Car_3_1_A|Car_4_1_A)$/.test(n)) CARS.push(n);
}
// ---- exact wheel cut (every vehicle model): the meshes are split into their connected pieces (vertices welded at 0.1 mm); only round,
// thin pieces touching the ground with their axle across the car are wheels — rims / hubs inside a tyre join that tyre; everything else stays body.
// Each wheel gets its pivot at its own centre, so it turns on its axle and nothing of the body turns with it.
const VEH_RE = /^(V_|Bus_|RVCar_|Truck|SportCar_|PickUp_|PostCar_|Van_|Ambulance|IceCreamTruck_|IceTruck_|PoliceCar|Car_|Taxi|SMAT|C_(Femintine|Mascuilo|car3))/;
function splitWheels(parts) {
  const tris = []; // [part index, a, b, c] with positions in model space
  const P = parts.map(p => { const g = p.geo, pos = g.attributes.position, nor = g.attributes.normal, uv = g.attributes.uv, idx = g.index ? g.index.array : null, n = idx ? idx.length : pos.count;
    const nm = new THREE.Matrix3().getNormalMatrix(p.mtx), v = new THREE.Vector3(), w = new THREE.Vector3();
    const X = new Float32Array(pos.count * 3), N = nor ? new Float32Array(pos.count * 3) : null; for (let i = 0; i < pos.count; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(p.mtx); X.set([v.x, v.y, v.z], i * 3); if (N) { w.fromBufferAttribute(nor, i).applyMatrix3(nm).normalize(); N.set([w.x, w.y, w.z], i * 3); } }
    return { p, X, N, U: uv ? uv.array : null, ix: (k) => idx ? idx[k] : k, n }; });
  const box = new THREE.Box3(); for (const q of P) for (let i = 0; i < q.X.length; i += 3) box.expandByPoint(new THREE.Vector3(q.X[i], q.X[i + 1], q.X[i + 2]));
  const ground = box.min.y, H = box.max.y - box.min.y;
  // union-find over triangles sharing a welded vertex (0.1 mm)
  const key = (q, i) => Math.round(q.X[i * 3] * 1e4) + ',' + Math.round(q.X[i * 3 + 1] * 1e4) + ',' + Math.round(q.X[i * 3 + 2] * 1e4);
  const T = []; P.forEach((q, pi) => { for (let k = 0; k + 2 < q.n; k += 3) T.push([pi, q.ix(k), q.ix(k + 1), q.ix(k + 2)]); });
  const par = new Int32Array(T.length).map((_, i) => i), f = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; }, first = new Map();
  T.forEach((tr, ti) => { const q = P[tr[0]]; for (let j = 1; j < 4; j++) { const k = key(q, tr[j]), o = first.get(k); if (o === undefined) first.set(k, ti); else par[f(ti)] = f(o); } });
  const comp = new Map(); T.forEach((tr, ti) => { const r = f(ti); let c = comp.get(r); if (!c) comp.set(r, c = { tris: [], b: new THREE.Box3() }); c.tris.push(ti); const q = P[tr[0]]; for (let j = 1; j < 4; j++) c.b.expandByPoint(new THREE.Vector3(q.X[tr[j] * 3], q.X[tr[j] * 3 + 1], q.X[tr[j] * 3 + 2])); });
  const C = [...comp.values()], wheels = [];
  for (const c of C) { const s = c.b.getSize(new THREE.Vector3()), h = s.y, d = s.z, w = s.x;
    if (h < 0.18 || h > Math.max(1.8, H * 0.7) || Math.abs(h - d) > 0.22 * Math.max(h, d) || w > h * 0.95 || c.b.min.y > ground + 0.08 * h + 0.03) continue;
    c.wheel = wheels.length; wheels.push({ b: c.b.clone(), comps: [c] }); }
  { // same wheel cut in several round pieces (tyre + rim side by side): merge; round pieces not on the same ground line as the wheels are not wheels
    for (let i = 0; i < wheels.length; i++) for (let j = i + 1; j < wheels.length; j++) { const A = wheels[i], B = wheels[j]; if (!A || !B) continue; const ca = A.b.getCenter(new THREE.Vector3()), cb = B.b.getCenter(new THREE.Vector3()), r = Math.max(A.b.max.y - A.b.min.y, B.b.max.y - B.b.min.y) / 2;
      if (Math.hypot(ca.x - cb.x, ca.z - cb.z) < 0.6 * r && Math.abs(ca.y - cb.y) < 0.3 * r) { A.b.union(B.b); A.comps.push(...B.comps); wheels[j] = null; } }
    const live = wheels.filter(Boolean), low = Math.min(...live.map(W => W.b.min.y));
    const keep = live.filter(W => W.b.min.y <= low + 0.04 + 0.05 * (W.b.max.y - W.b.min.y) / 2);
    wheels.length = 0; for (const W of keep) { for (const c of W.comps) c.wheel = wheels.length; wheels.push(W); }
    for (const c of C) if (c.wheel !== undefined && !keep.some(W => W.comps.includes(c))) delete c.wheel; }
  for (const c of C) if (c.wheel === undefined) for (let i = 0; i < wheels.length; i++) { const W = wheels[i].b.clone().expandByScalar(0.02); if (W.containsBox(c.b)) { c.wheel = i; wheels[i].comps.push(c); break; } } // rims, hubs, bolts inside a tyre
  // a wheel welded into the body: cut it out triangle by triangle at the mirror place of the detected wheel (all 3 vertices inside its volume, 1 mm tolerance)
  const triW = new Map(), cx0 = (box.min.x + box.max.x) / 2;
  const cz0 = (box.min.z + box.max.z) / 2, mirrors = []; for (const W of wheels) { const a1 = W.b.clone(); a1.min.x = 2 * cx0 - W.b.max.x; a1.max.x = 2 * cx0 - W.b.min.x; const a2 = W.b.clone(); a2.min.z = 2 * cz0 - W.b.max.z; a2.max.z = 2 * cz0 - W.b.min.z; const a3 = a2.clone(); a3.min.x = a1.min.x; a3.max.x = a1.max.x; mirrors.push(a1, a2, a3); }
  for (const mb of mirrors) {
    if (wheels.some(V => V.b.intersectsBox(mb))) continue; const zone = mb.clone().expandByScalar(0.001), v = new THREE.Vector3(), got = [];
    for (const c of C) if (c.wheel === undefined) for (const ti of c.tris) { const tr = T[ti], q = P[tr[0]]; let all = true; for (let j = 1; j < 4 && all; j++) all = zone.containsPoint(v.set(q.X[tr[j] * 3], q.X[tr[j] * 3 + 1], q.X[tr[j] * 3 + 2])); if (all) got.push(ti); }
    const gb = new THREE.Box3(); for (const ti of got) { const tr = T[ti], q = P[tr[0]]; for (let j = 1; j < 4; j++) gb.expandByPoint(v.set(q.X[tr[j] * 3], q.X[tr[j] * 3 + 1], q.X[tr[j] * 3 + 2])); } const gs = gb.getSize(new THREE.Vector3()), ms = mb.getSize(new THREE.Vector3());
    if (got.length >= 12 && gs.y >= 0.85 * ms.y && gs.z >= 0.85 * ms.z && Math.abs(gs.y - gs.z) < 0.15 * gs.y) { const id = wheels.length; wheels.push({ b: mb, comps: [] }); for (const ti of got) triW.set(ti, id); } }
  // rebuild: body per material + one group per wheel and material, all in model space (identity matrix)
  const out = [], build = (triIdx, mat) => { const pos = [], nor = [], uv = []; for (const ti of triIdx) { const tr = T[ti], q = P[tr[0]]; for (let j = 1; j < 4; j++) { const i = tr[j]; pos.push(q.X[i * 3], q.X[i * 3 + 1], q.X[i * 3 + 2]); if (q.N) nor.push(q.N[i * 3], q.N[i * 3 + 1], q.N[i * 3 + 2]); uv.push(q.U ? q.U[i * 2] : 0, q.U ? q.U[i * 2 + 1] : 0); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); if (nor.length === pos.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); else g.computeVertexNormals(); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); return g; };
  const groups = new Map(); for (const c of C) for (const ti of c.tris) { const wi = c.wheel !== undefined ? c.wheel : triW.get(ti); const k = (wi === undefined ? 'b' : 'w' + wi) + '|' + T[ti][0]; let a = groups.get(k); if (!a) groups.set(k, a = []); a.push(ti); }
  for (const [k, tl] of groups) { const [kind, pi] = k.split('|'), p = parts[+pi]; out.push({ geo: build(tl, p.mat), mat: p.mat, mtx: new THREE.Matrix4(), wheel: kind !== 'b', wid: kind === 'b' ? -1 : +kind.slice(1) }); }
  return { parts: out, wheels: wheels.map(W => ({ c: W.b.getCenter(new THREE.Vector3()), r: (W.b.max.y - W.b.min.y) / 2, n: W.comps.length || -1 })), ground, box };
}
function makeObject(name) {
  const g = new THREE.Group(); g.userData.name = name;
  const PR = proto[name];
  if (!PR.wcut && VEH_RE.test(name)) { PR.wcut = true; try { const s = splitWheels(PR.parts); PR.parts = s.parts; PR.wheelInfo = s.wheels; } catch (e) { console.log('WHEELCUT ' + name + ' ' + e.message); } }
  const piv = {};
  for (const p of PR.parts) if (p.wid >= 0 && PR.wheelInfo) { // one pivot per wheel at its own centre
    let pv = piv[p.wid]; if (!pv) { const W = PR.wheelInfo[p.wid]; pv = piv[p.wid] = new THREE.Group(); pv.position.copy(W.c); g.add(pv); (g.userData.wheels = g.userData.wheels || []).push({ pv, r: Math.max(0.12, W.r) }); }
    const m = new THREE.Mesh(p.geo, p.mat); m.position.copy(pv.position).negate(); m.castShadow = true; pv.add(m); }
  for (const p of PR.wcut ? PR.parts.filter(p => !(p.wid >= 0)) : PR.parts) {
    const m = new THREE.Mesh(p.geo, p.mat); m.applyMatrix4(p.mtx); m.castShadow = true; m.receiveShadow = true;
    if (p.wheel) { // pivot at the wheel's centre so it rolls around its axle (car length is on Z, axle on X)
      p.geo.computeBoundingBox(); const b = p.geo.boundingBox.clone().applyMatrix4(p.mtx), c = b.getCenter(new THREE.Vector3());
      const pv = new THREE.Group(); pv.position.copy(c); m.position.sub(c); pv.add(m); g.add(pv);
      (g.userData.wheels = g.userData.wheels || []).push({ pv, r: Math.max(0.15, (b.max.y - b.min.y) / 2) });
    } else g.add(m);
  }
  return g;
}
const SCELLS = [], _cfr = new THREE.Frustum(), _cpm = new THREE.Matrix4();
const nodeKey = (i, j) => i + ',' + j;
function neighbors(i, j) { const r = []; if (i > 0) r.push([i - 1, j]); if (i < N) r.push([i + 1, j]); if (j > 0) r.push([i, j - 1]); if (j < N) r.push([i, j + 1]); return r; }
const LANE = 2.0, STOP = 5.0;
function laneEnds(a, b) { // start/end points of lane going a->b
  const ax = lineX(a[0]), az = lineX(a[1]), bx = lineX(b[0]), bz = lineX(b[1]);
  const dx = Math.sign(bx - ax), dz = Math.sign(bz - az);
  const rx = -dz, rz = dx; // right-hand side
  return { s: new THREE.Vector3(ax + dx * STOP + rx * LANE, RT + 0.24, az + dz * STOP + rz * LANE), e: new THREE.Vector3(bx - dx * STOP + rx * LANE, RT + 0.24, bz - dz * STOP + rz * LANE), d: [dx, dz] };
}
function spawnCars(n) {
  for (let k = 0; k < n; k++) {
    const a = [Math.floor(rr(0, N + 1)), Math.floor(rr(0, N + 1))];
    const nb = neighbors(...a); const b = pick(nb);
    const CITYV = CARS.filter(n => !/^Truck|Semi|Lorry/i.test(n)); // heavy trucks stay out of the town centres (they run on the motorways / outer roads)
    const name = k % 9 === 0 ? pick(['Taxi_1', 'Taxi_2', 'Taxi_3']) : pick(CITYV);
    const obj = makeObject(name); scene.add(obj);
    const car = { obj, a, b, seg: laneEnds(a, b), t: rnd(), mode: 'lane', speed: rr(7, 11), v: 0, curve: null }; cars.push(car); if (/^Van_\d+|^PostCar/.test(name)) NPC_VANS.push(obj); // delivery vans of NPC companies (logo added once the logos are ready)
    if (isTwo(obj)) addRider(car);
  }
}
const _v = new THREE.Vector3();
const obstacles = [];

// ================================================================ ROUTE TRAFFIC: trucks + cars on the motorways and outer roads, cars in the 4 towns
// each vehicle follows one lane of one road (right-hand traffic), keeps its distance, stops at the toll arm of its lane (the arm opens for it, closes behind it)
const RVEH = [], RROUTES = []; let RVIC = [];
function routeLane(pts, off) { // polyline shifted to the right of the travel direction by `off`, with cumulative lengths
  const out = []; for (let i = 0; i < pts.length; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; out.push([pts[i][0] - uz * off, pts[i][1] + ux * off]); }
  const cum = [0]; for (let i = 1; i < out.length; i++) cum.push(cum[i - 1] + Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1])); return { p: out, cum, len: cum[cum.length - 1] }; }
function routeAt(r, s) { let i = 1; while (i < r.cum.length - 1 && r.cum[i] < s) i++; const a = r.p[i - 1], b = r.p[i], seg = r.cum[i] - r.cum[i - 1] || 1, t = Math.max(0, Math.min(1, (s - r.cum[i - 1]) / seg)); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, Math.atan2(b[0] - a[0], b[1] - a[1])]; }
async function initRouteTraffic() {
  const MOBQ = MOBILE ? 0.5 : 1, Y_OUT = RT + 0.24, Y_TOWN = RT + 0.24;
  const add = (pts, off, kind, y, n) => { for (const dir of [1, -1]) { const P2 = dir > 0 ? pts : pts.slice().reverse(); const r = routeLane(P2, off); r.kind = kind; r.y = y; r.n = Math.max(1, Math.round(n * MOBQ)); r.gates = []; RROUTES.push(r); } };
  for (const W2 of WORLD_ROADS) { if (W2.rail || W2.ic) continue; const L = W2.pts.reduce((a, p, i) => i ? a + Math.hypot(p[0] - W2.pts[i - 1][0], p[1] - W2.pts[i - 1][1]) : 0, 0);
    if (W2.hw) for (const lane of HW.lanes) add(polySlice(W2.pts, 34, L - 34), lane, 'hw', Y_OUT, L / 380); /* the two lanes stop where the tapers start */ else if (L > 60) add(W2.pts, LANE, 'road', Y_OUT, L / 550); }
  // interchange routes (one way, right-hand traffic): U-turn by the bridge, motorway → village, village → motorway (both sides)
  for (const ic of ICS) { const vr = WORLD_ROADS.find(r => r.icName === ic.n && !r.ic); if (!vr) continue; const far = vr.pts.filter(p => Math.hypot(p[0] - ic.x, p[1] - ic.z) > IC.ROW + 6).sort((a, b) => Math.hypot(a[0] - ic.x, a[1] - ic.z) - Math.hypot(b[0] - ic.x, b[1] - ic.z));
    const lin = (a, b, st = 4) => { const out = []; const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / st)); for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); return out; };
    const rp = icRamps(), L2 = LANE, HR0 = RROUTES.filter(r => r.kind === 'hw');
    for (const q of [1, -1]) { const P = (pts, qq = q) => icPath(ic, qq, pts), sv = q === ic.sv;
      const exitP = P([[-420, 6.55], [-240, 6.55], ...rp.exit.slice(0, -1), [-6, IC.ROW]]); // ends just before the junction, in the row
      const cross = P([[L2, IC.ROW], ...lin([L2, IC.ROW], [L2, -IC.ROW])]); // over the bridge, right-hand lane (travel −w → right = +t)
      const entryOther = P([[4 + L2, IC.ROW], ...rp.entry.slice(1), [240, 6.55], [420, 6.55]], -q); // entry ramp of the other side
      const entryMine = P([[4 + L2, IC.ROW], ...rp.entry.slice(1), [240, 6.55], [420, 6.55]]);
      const outV = sv ? far.map(p => { const L = Math.hypot(p[0] - ic.x, p[1] - ic.z), ux = (p[0] - ic.x) / L, uz = (p[1] - ic.z) / L; return p; }) : null;
      // village road lane: shift right of the travel direction
      const lane = (pts) => routeLane(pts, LANE).p;
      const vOut = lane([P([[0, IC.ROW]], ic.sv)[0], ...far]), vIn = lane([...far].reverse().concat([P([[0, IC.ROW]], ic.sv)[0]]));
      const mk = (pts, n) => { const r = routeLane(pts, 0); r.kind = 'ic'; r.y = RT + 0.24; r.n = Math.max(1, Math.round(n * MOBQ)); r.gates = []; r.ys = r.p.map(([x, z]) => { ICY = 99; const h = icHeight(x, z); ICY = -1; return (h === null ? RT : h) + 0.24; }); r.vm = r.p.map((p, i) => { let a = 0; for (let j = Math.max(1, i - 3); j < Math.min(r.p.length - 1, i + 6); j++) { const h1 = Math.atan2(r.p[j][0] - r.p[j - 1][0], r.p[j][1] - r.p[j - 1][1]), h2 = Math.atan2(r.p[j + 1][0] - r.p[j][0], r.p[j + 1][1] - r.p[j][1]); a = Math.max(a, Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)))); } const onHw = HR0.some(hr => hr.p.some((q2, k) => k && distSeg(p[0], p[1], [hr.p[k - 1][0], hr.p[k - 1][1], q2[0], q2[1]]) < 1.5)); return onHw ? 26 : a > 0.05 ? 11 : 17; }); RROUTES.push(r); };
      mk([...exitP, ...cross, ...entryOther], 2); // U-turn
      if (sv) { mk([...exitP, ...vOut], 2); mk([...vIn.slice(0, -1), ...P([[4 + L2, IC.ROW]]), ...entryMine.slice(1)], 2); } // motorway → village, village → same-side entry
      else { mk([...exitP, ...cross, ...vOut.slice(1)], 1); mk([...vIn.slice(0, -1), ...P([[-L2, -IC.ROW]]), ...lin(P([[-L2, -IC.ROW]])[0], P([[-L2, IC.ROW]])[0]), ...entryMine], 1); } } } // far side: over the bridge both ways
  const nT = WORLD.townN; for (const T of TOWNS) for (let i = 0; i <= nT; i++) { const c = T.x - T.h + i * P, c2 = T.z - T.h + i * P; add([[c, T.z - T.h + 4], [c, T.z + T.h - 4]], LANE, 'town', Y_TOWN, 1.2); add([[T.x - T.h + 4, c2], [T.x + T.h - 4, c2]], LANE, 'town', Y_TOWN, 1.2); }
  // toll arms crossed by each motorway lane
  for (const r of RROUTES) if (r.kind === 'hw') for (const gt of gates) { if (!gt.lot.toll) continue; const sg = gateSeg(gt), mx = (sg[0] + sg[2]) / 2, mz = (sg[1] + sg[3]) / 2; let best = 1e9, bs = 0; for (let s2 = 0; s2 < r.len; s2 += 2) { const [x, z] = routeAt(r, s2), d = Math.hypot(x - mx, z - mz); if (d < best) { best = d; bs = s2; } } if (best < 1.6) r.gates.push({ s: bs, gt }); }
  const CITYV = CARS.filter(n => !/^Truck|Semi|Lorry|Police|Ambul|SMAT|Post|Ice/i.test(n)), TR = ['Truck_A', 'ConcrateTruck'].filter(n => proto[n]);
  try { const info = await (await fetch(BASE + 'vmp/info.json')).json(); const tk = shuffleS(info.filter(i => i.cat === 'truck').map(i => i.n), keyHash('trucks')).slice(0, MOBQ < 1 ? 4 : 8); await Promise.all(tk.map(n => loadVeh(n).then(() => TR.push('V_' + n)).catch(() => {}))); } catch (e) {}
  for (const r of RROUTES) for (let k = 0; k < r.n; k++) { const truck = r.kind !== 'town' && TR.length && rnd() < (r.kind === 'hw' ? 0.45 : 0.35), name = truck ? pick(TR) : pick(CITYV); const o = makeObject(name); scene.add(o);
    RVEH.push({ o, r, s: (k + rnd() * 0.6) * r.len / r.n, v: 0, cruise: r.kind === 'hw' ? (truck ? rr(19, 23) : rr(25, 31)) : r.kind === 'ic' ? 26 : r.kind === 'road' ? rr(13, 17) : rr(8, 11), truck, uid: RVEH.length + 1 }); }
  console.log('ROUTE traffic routes=' + RROUTES.length + ' vehicles=' + RVEH.length + ' trucks=' + RVEH.filter(v => v.truck).length + ' tollLanes=' + RROUTES.filter(r => r.gates.length).length);
}
function updateRouteTraffic(dt) {
  if (!RVEH.length) return; const pc = player.inCar && player.inCar.obj, PX = player.pos.x, PZ = player.pos.z;
  RVIC = RVEH.filter(v => v.r.kind === 'ic'); const byR = new Map(); for (const v of RVEH) { let l = byR.get(v.r); if (!l) byR.set(v.r, l = []); l.push(v); }
  for (const [r, l] of byR) { l.sort((a, b) => a.s - b.s); for (let i = 0; i < l.length; i++) l[i].lead = l[i + 1] || null; }
  for (const v of RVEH) { const r = v.r; let target = v.cruise;
    if (v.lead) { const gap = v.lead.s - v.s; if (gap < 40) target = Math.min(target, Math.max(0, (gap - (v.truck ? 12 : 8)) * 0.9)); } // safety distance, progressive
    for (const g of r.gates) { const d = g.s - v.s; if (g.gt.npcBy === v && (d < -5 || d > 40)) g.gt.npcBy = null; // through (or gone): the arm comes down behind it
      if (d > -6 && d < 30) { if (d > 0 && !g.gt.npcBy && !g.gt.paid) { if (d < 5.5) { v.wait = (v.wait || 0) + dt; target = 0; if (v.wait > 1.5) { g.gt.npcBy = v; v.wait = 0; } } else target = Math.min(target, Math.max(0, (d - 5) * 0.8)); } else if (g.gt.npcBy && g.gt.npcBy !== v && d > 0) target = Math.min(target, Math.max(0, (d - 5.5) * 0.8)); if (g.gt.npcBy === v && d < -5) g.gt.npcBy = null; } }
    const [x, z, h] = routeAt(r, v.s);
    if (pc) { const rx = pc.position.x - x, rz = pc.position.z - z, fx = Math.sin(h), fz = Math.cos(h), al = rx * fx + rz * fz, lat = Math.abs(rx * fz - rz * fx); if (al > 0 && al < 18 && lat < 2.4) target = Math.min(target, Math.max(0, (al - 7) * 1.1)); } // the player's car
    if (r.kind === 'ic' || r.kind === 'hw' || r.kind === 'road') for (const o of (r.kind === 'ic' ? RVEH : RVIC)) { if (o === v || o.r === r || o.s < 0 || o.o.position.distanceToSquared(v.o.position) > 1700 || Math.abs(o.o.position.y - v.o.position.y) > 2.5) continue; const fx = Math.sin(h), fz = Math.cos(h), ox = o.o.position.x - x, oz = o.o.position.z - z, al = ox * fx + oz * fz, lat = Math.abs(ox * fz - oz * fx), dh = Math.abs(Math.atan2(Math.sin(h - o.o.rotation.y + Math.PI), Math.cos(h - o.o.rotation.y + Math.PI)));
      if (dh < 0.5) { if (al > 0 && al < 40 && lat < 2.6) target = Math.min(target, Math.max(0, (al - 8) * 0.9)); } /* same direction, ahead in my lane: keep the distance */
      else if (Math.hypot(ox, oz) < 11 && al > -1 && v.uid > o.uid) target = 0; } /* paths crossing / merging at an angle: the newer vehicle waits, the older one goes */
    if (r.kind === 'town') for (const o of RVEH) { if (o === v || o.r === r || o.r.kind !== 'town') continue; const ox = o.o.position.x - x, oz = o.o.position.z - z; if (ox * ox + oz * oz > 260) continue; const fx = Math.sin(h), fz = Math.cos(h), al = ox * fx + oz * fz, lat = Math.abs(ox * fz - oz * fx); if (al > 0 && al < 14 && lat < 2.4 && !(v.uid < o.uid && al > 2.5)) target = Math.min(target, Math.max(0, (al - 6) * 1.1)); } // crossing streets: priority to the older car
    if (r.vm) { let i = 1; while (i < r.cum.length - 1 && r.cum[i] < v.s + 25) i++; let m = 99; for (let j = Math.max(0, i - 4); j <= i; j++) m = Math.min(m, r.vm[j]); target = Math.min(target * 0 + Math.min(target === v.cruise ? 99 : target, m), m); }
    v.v += (target - v.v) * Math.min(1, dt * (target < v.v ? 3 : 0.8)); v.s += v.v * dt;
    if (v.s > r.len - 2) { for (const g of r.gates) if (g.gt.npcBy === v) g.gt.npcBy = null; v.s = 0; v.r = r; if (v.lead && v.lead.s < 20) v.s = -10; if (r.kind === 'ic') { const [sx, sz] = r.p[0]; if (RVEH.some(o => o !== v && o.s >= 0 && Math.hypot(o.o.position.x - sx, o.o.position.z - sz) < 30)) v.s = -15; } } // end of the road (town grid / site): the vehicle comes back from the other end
    const [x2, z2, h2] = routeAt(v.r, Math.max(0, v.s)); let y2 = r.y; if (v.r.ys) { const R = v.r, ss = Math.max(0, v.s); let i = 1; while (i < R.cum.length - 1 && R.cum[i] < ss) i++; const f = Math.max(0, Math.min(1, (ss - R.cum[i - 1]) / ((R.cum[i] - R.cum[i - 1]) || 1))); y2 = R.ys[i - 1] + (R.ys[i] - R.ys[i - 1]) * f; } v.o.position.set(x2, y2, z2); v.o.rotation.y = h2 + Math.PI; v.o.visible = Math.abs(x2 - PX) < 700 && Math.abs(z2 - PZ) < 700 && v.s >= 0;
  }
}
const INTLOCK = new Map();
function updateCars(dt) {
  // emergency vehicle with siren (player on duty, or a called tow truck / ambulance): traffic ahead of it pulls over to the right and stops
  const em = []; try { if (sirenOn()) em.push(player.inCar.obj); for (const k of (typeof callouts !== 'undefined' ? callouts : [])) if (k.o && k.o.parent) em.push(k.o); } catch (e) {} if (window.EMTEST) em.push(window.EMTEST);
  // spatial hash of all moving vehicles (16 m cells): each car only looks at its neighbours instead of all 300+
  const CGc = 16, grid = updateCars.g || (updateCars.g = new Map()); grid.clear();
  for (const o of cars) { const k = Math.floor(o.obj.position.x / CGc) * 4096 + Math.floor(o.obj.position.z / CGc); let a = grid.get(k); if (!a) grid.set(k, a = []); a.push(o); }
  const near = (c) => { const gx = Math.floor(c.obj.position.x / CGc), gz = Math.floor(c.obj.position.z / CGc), out = near.o || (near.o = []); out.length = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = grid.get((gx + i) * 4096 + gz + j); if (a) for (const o of a) out.push(o); } return out; };
  const fr2 = ((QS.view || 400) * 0.8) ** 2, cx0 = camera.position.x, cz0 = camera.position.z;
  for (const c of cars) {
    if (EVB.length && evBlocked(c.obj.position, 25)) continue; // road event: traffic stops and waits
    // far cars (not drawn): simulated 4x less often with the accumulated time
    let dtc = dt; if ((c.obj.position.x - cx0) ** 2 + (c.obj.position.z - cz0) ** 2 > fr2 && !c.route) { c._a = (c._a || 0) + dt; c._i = (c._i || 0) + 1; if (c._i % 12) continue; dtc = Math.min(0.6, c._a); c._a = 0; }
    // simple following: slow down if a car ahead on same lane
    let target = c.speed; const nb = near(c);
    if (c.mode === 'lane') {
      for (const o of nb) if (o !== c && o.mode === 'lane' && o.a[0] === c.a[0] && o.a[1] === c.a[1] && o.b[0] === c.b[0] && o.b[1] === c.b[1]) {
        const gap = (o.t - c.t) * c.seg.s.distanceTo(c.seg.e);
        if (gap > 0 && gap < 16) target = Math.min(target, Math.max(0, (gap - 5.5) * 1.1)); // keeps ~5.5 m, slows down progressively from 16 m
      }
    }
    if (c.mode === 'lane') {
      const inter = intersections.get(c.b[0] + ',' + c.b[1]);
      if (inter) {
        const rem = c.seg.s.distanceTo(c.seg.e) * (1 - c.t);
        const st = lightState(inter, c.seg.d[0] !== 0 ? 'x' : 'z');
        if (st === 'r' || (st === 'y' && rem > 3.5)) if (rem < 12) target = Math.min(target, Math.max(0, (rem - 0.8) * 1.3));
      }
    }
    if (obstacles.length) {
      const ry = c.obj.rotation.y, fx = -Math.sin(ry), fz = -Math.cos(ry);
      for (const o of obstacles) {
        const rx = o.x - c.obj.position.x, rz = o.z - c.obj.position.z;
        const along = rx * fx + rz * fz, lat = Math.abs(rx * fz - rz * fx);
        if (along > 0 && along < 10 && lat < 2.3) target = Math.min(target, Math.max(0, (along - 4.2) * 1.6));
      }
    }
    // any other moving vehicle in front (turning cars, buses, cross traffic): brake instead of driving through it
    { const ry = c.obj.rotation.y, fx = -Math.sin(ry), fz = -Math.cos(ry), px = c.obj.position.x, pz = c.obj.position.z;
      c.uid = c.uid || (updateCars.uid = (updateCars.uid || 0) + 1);
      const pc = player.inCar && player.inCar.obj, others = pc ? nb.concat([{ obj: pc, uid: -1, player: true }]) : nb; // the player's car is an obstacle too
      for (const o of others) { if (o === c || (o.waitLock && c.mode === 'turn')) continue; const rx = o.obj.position.x - px, rz = o.obj.position.z - pz; if (rx * rx + rz * rz > 300) continue;
        const along = rx * fx + rz * fz, lat = Math.abs(rx * fz - rz * fx); if (!(along > 0 && along < 16 && lat < 2.2)) continue;
        if (!o.player) { const oy = o.obj.rotation.y, ofx = -Math.sin(oy), ofz = -Math.cos(oy), a2 = -rx * ofx - rz * ofz, l2 = Math.abs(-rx * ofz + rz * ofx);
          if (a2 > 0 && a2 < 16 && l2 < 2.2 && c.uid < o.uid && along > 2.5) continue; } // two cars waiting for each other (crossing / turning): the older one has priority, the other waits — nobody drives through anybody
        target = Math.min(target, Math.max(0, (along - 6) * 1.1)); }
      let pull = 0;
      for (const e of em) { const rx = px - e.position.x, rz = pz - e.position.z, d2 = rx * rx + rz * rz; if (d2 > 900 || d2 < 1) continue; const er = e.rotation.y, efx = -Math.sin(er), efz = -Math.cos(er);
        if (rx * efx + rz * efz > 0 && fx * efx + fz * efz > 0.5) pull = 1; else if (Math.sqrt(d2) < 14 && fx * efx + fz * efz < -0.5) target = Math.min(target, 1.5); }
      c.pull = (c.pull || 0) + (pull - (c.pull || 0)) * Math.min(1, dtc * 1.5); if (pull) target = Math.min(target, 0.3); }
    if (c.route) target = busTarget(c, target, dtc);
    c.v += (target - c.v) * Math.min(1, dtc * (target < c.v ? 3.5 : 1.2)); // brakes firmly, speeds up gently
    if (c.mode === 'lane') {
      const len = c.seg.s.distanceTo(c.seg.e);
      c.t += c.v * dtc / len;
      if (c.t >= 1) { const lkKey = c.b[0] + ',' + c.b[1], lk = INTLOCK.get(lkKey); // one car at a time through a crossing: the others wait at their stop line
        if (lk && lk !== c && lk.mode === 'turn' && lk.lockKey === lkKey) { c.t = 0.9999; c.v = 0; c.waitLock = true; } else { c.waitLock = false; INTLOCK.set(lkKey, c); c.lockKey = lkKey;
        const nbs = neighbors(...c.b).filter(n => !(n[0] === c.a[0] && n[1] === c.a[1]));
        const nxt = c.route ? c.route[(c.ri + 2) % c.route.length] : pick(nbs.length ? nbs : [c.a]);
        const nseg = laneEnds(c.b, nxt);
        const p0 = c.seg.e.clone(), p2 = nseg.s.clone();
        const ctrl = new THREE.Vector3(c.seg.d[0] !== 0 ? p2.x : p0.x, RT + 0.24, c.seg.d[1] !== 0 ? p2.z : p0.z);
        if (c.seg.d[0] === nseg.d[0] && c.seg.d[1] === nseg.d[1]) ctrl.lerpVectors(p0, p2, 0.5);
        c.curve = new THREE.QuadraticBezierCurve3(p0, ctrl, p2); c.ct = 0; c.mode = 'turn';
        c.a = c.b; c.b = nxt; c.seg = nseg; c.t = 0;
        if (c.route) { c.ri = (c.ri + 1) % c.route.length; c.served = false; } }
      } else {
        _v.lerpVectors(c.seg.s, c.seg.e, c.t); c.obj.position.copy(_v);
        c.obj.rotation.y = Math.atan2(c.seg.d[0], c.seg.d[1]) + Math.PI;
        { const fx = -Math.sin(c.obj.rotation.y), fz = -Math.cos(c.obj.rotation.y), off = c.route ? 3 : 0; // buses: the rear axle follows the lane, the body is ahead of it (no swinging rear)
          if (off) { c.obj.position.x += fx * off; c.obj.position.z += fz * off; }
          if (c.pull > 0.01 || c.pullW) { const lat = 1.7 * (c.pull || 0), dl = lat - (c.pullW || 0); c.pullW = lat; c.obj.position.x += -fz * lat; c.obj.position.z += fx * lat; // pulling over: the vehicle steers to the side instead of sliding sideways
            const adv = Math.max(0.3, c.v * dtc); if (Math.abs(dl) > 1e-4) { const hx = fx * adv + -fz * dl, hz = fz * adv + fx * dl; c.obj.rotation.y = Math.atan2(-hx, -hz); } } }
      }
    }
    if (c.mode === 'turn') {
      const len = c.curve.getLength();
      c.ct += c.v * dtc / len;
      if (c.ct >= 1) { c.mode = 'lane'; c.t = 0; if (INTLOCK.get(c.lockKey) === c) INTLOCK.delete(c.lockKey); }
      else { const p = c.curve.getPoint(c.ct), tg = c.curve.getTangent(c.ct); c.obj.position.copy(p); c.obj.rotation.y = Math.atan2(tg.x, tg.z) + Math.PI; if (c.route) c.obj.position.addScaledVector(tg.normalize(), 3); }
    }
  }
}

// ---------------------------------------------------------------- pedestrians
const peds = [], players = [], ducks = [];
const mixers = [];
const CHAR_POOL = () => Object.keys(skinned).filter(n => !/_Z_/.test(n) || chance(0.3));
function makeChar(name) {
  const o = SkeletonUtils.clone(skinned[name]);
  o.traverse(m => { if (m.isMesh) { m.castShadow = true; m.frustumCulled = false; } });
  const mixer = new THREE.AnimationMixer(o); mixers.push(mixer);
  scene.add(o);
  return { o, mixer };
}
function play(ch, clipName, ts = 1) {
  const clip = clips[clipName] || clips['Walk_A-loop'] || Object.values(clips)[0];
  if (!clip) return;
  const a = ch.mixer.clipAction(clip); a.timeScale = ts; a.reset().play(); a.time = rr(0, clip.duration);
}
function spawnPeds(perBlock) {
  const models = Object.keys(skinned);
  const total = Math.max(models.length, lots.length * perBlock);
  let mi = 0;
  for (let k = 0; k < total; k++) {
    const L = lots[k % lots.length];
    const ch = makeChar(models[mi++ % models.length]);
    const off = rr(21, 23.2);
    const walking = chance(0.8);
    const p = { ...ch, cx: L.cx, cz: L.cz, off, s: rr(0, 4), dir: chance(0.5) ? 1 : -1, speed: rr(1.0, 1.5), walking };
    const clip = walking ? (chance(0.12) ? 'Runing_A-loop' : pick(['Walk_A-loop', 'Walk_B-loop', 'Walk_C-loop'])) : pick(['Idle_A-loop', 'Idle_B-loop', 'LookingAround-loop']);
    play(ch, clip);
    if (/Runing/.test(clip)) p.speed *= 2.2;
    peds.push(p);
  }
  for (const pl of players) {
    const ch = makeChar(pick(models));
    Object.assign(pl, ch, { tx: pl.x, tz: pl.z, wait: 0 });
    play(pl, 'Runing_B-loop', 1);
    pl.o.position.set(pl.x, SW + 0.24, pl.z);
  }
  window.REPORT && (window.REPORT.npcModels = models.length, window.REPORT.npcs = peds.length + players.length);
  console.log('NPC ' + models.length + ' models, ' + (peds.length + players.length) + ' npcs');
}
function perimPos(off, s) { // s in [0,4): square path
  const side = Math.floor(((s % 4) + 4) % 4), t = (((s % 1) + 1) % 1) * 2 - 1;
  const v = t * off;
  return [[v, -off, 1, 0], [off, v, 0, 1], [-v, off, -1, 0], [-off, -v, 0, -1]][side];
}
function updatePeds(dt) { const dtAll = dt;
  updatePeds.f = (updatePeds.f || 0) + 1;
  for (const p of peds) {
    let dt = dtAll; if (p.o.userData.lodHidden && !SHOT) { p._a = (p._a || 0) + dtAll; if ((updatePeds.f + p.off * 7 | 0) % 6) continue; dt = Math.min(0.3, p._a); p._a = 0; }
    if (game.on && !player.inCar && Math.abs(p.o.position.x - player.pos.x) < 1.1 && Math.abs(p.o.position.z - player.pos.z) < 1.1) { p.o.rotation.y = Math.atan2(player.pos.x - p.o.position.x, player.pos.z - p.o.position.z); continue; }
    if (!p.walking) { const [x, z, dx, dz] = perimPos(p.off, p.s); p.o.position.set(p.cx + x, SW, p.cz + z); p.o.rotation.y = Math.atan2(-dz, dx) + (p.dir > 0 ? 0 : 0); continue; }
    p.s += p.dir * p.speed * dt / (p.off * 2);
    const [x, z, dx, dz] = perimPos(p.off, p.s);
    p.o.position.set(p.cx + x, SW, p.cz + z);
    p.o.rotation.y = Math.atan2(dx * p.dir, dz * p.dir);
  }
  // pick-up games: one ball per court; the carrier dribbles to a hoop and shoots, the others follow the play, the nearest player catches the rebound
  const courts = updatePeds.courts || (updatePeds.courts = {});
  for (const pl of players) { if (!pl.o) continue; const k = pl.ox + ',' + pl.oz; let c = courts[k]; if (!c) { c = courts[k] = { ox: pl.ox, oz: pl.oz, pl: [], ball: null, holder: null, fly: null, goal: 1 }; } if (!c.pl.includes(pl)) c.pl.push(pl); }
  for (const c of Object.values(courts)) {
    if (!c.ball && proto.Basketball) { c.ball = makeObject('Basketball'); scene.add(c.ball); c.holder = c.pl[0]; }
    if (!c.ball) continue;
    const hoop = { x: c.ox, z: c.oz + c.goal * 8.4 }, near = c.pl[0] && Math.hypot(c.pl[0].o.position.x - camera.position.x, c.pl[0].o.position.z - camera.position.z) < 120;
    c.ball.visible = near;
    for (const pl of c.pl) {
      let tx, tz, sp = 3.0;
      if (pl === c.holder) { tx = hoop.x; tz = hoop.z - c.goal * 1.6; sp = 3.4; }
      else { const h = c.fly ? { x: c.fly.tx, z: c.fly.tz } : c.holder.o.position; const i = c.pl.indexOf(pl); tx = h.x + Math.cos(i * 2.1) * 2.2; tz = h.z + Math.sin(i * 2.1) * 2.2 - c.goal * 1.2; }
      const dx = tx - pl.o.position.x, dz = tz - pl.o.position.z, d = Math.hypot(dx, dz);
      if (d > 0.4) { const s = Math.min(d, sp * dt); pl.o.position.x += dx / d * s; pl.o.position.z += dz / d * s; pl.o.rotation.y = Math.atan2(dx, dz); }
      else pl.o.rotation.y = Math.atan2(hoop.x - pl.o.position.x, hoop.z - pl.o.position.z);
    }
    if (c.fly) { // shot in the air: parabola to the rim, then falls under it
      c.fly.t += dt / 1.1; const k = Math.min(1, c.fly.t); c.ball.position.set(c.fly.x + (c.fly.tx - c.fly.x) * k, SW + c.fly.y + (3.3 - c.fly.y) * k + Math.sin(k * Math.PI) * 2.2, c.fly.z + (c.fly.tz - c.fly.z) * k);
      if (c.fly.t >= 1.6) { c.ball.position.y = SW + 0.25; let best = null, bd = 1e9; for (const pl of c.pl) { const d = pl.o.position.distanceTo(c.ball.position); if (d < bd) { bd = d; best = pl; } } c.holder = best; c.goal = -c.goal; c.fly = null; }
    } else if (c.holder) { // dribble at the carrier's side
      const o = c.holder.o, f = updatePeds.f || 0; c.ball.position.set(o.position.x + Math.sin(o.rotation.y + 0.9) * 0.45, SW + 0.15 + Math.abs(Math.sin(f * 0.35)) * 0.75, o.position.z + Math.cos(o.rotation.y + 0.9) * 0.45);
      if (Math.hypot(o.position.x - hoop.x, o.position.z - (hoop.z - c.goal * 1.6)) < 0.8) c.fly = { t: 0, x: c.ball.position.x, y: 1.6, z: c.ball.position.z, tx: hoop.x, tz: hoop.z };
    }
  }
}

// ---------------------------------------------------------------- smoke, sky traffic, ducks
let smokeMesh, puffs = [];
function initSmoke() {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const mat = new THREE.MeshStandardMaterial({ color: 0xa9a4a6, roughness: 1, flatShading: true, transparent: true, opacity: 0.92 });
  const per = 18;
  smokeMesh = new THREE.InstancedMesh(geo, mat, smokers.length * per);
  smokeMesh.castShadow = false; smokeMesh.frustumCulled = false;
  smokers.forEach((s, si) => { for (let k = 0; k < per; k++) puffs.push({ s, age: k / per * 6, life: 6, dx: rr(-0.4, 0.4), dz: rr(-0.4, 0.4) }); });
  scene.add(smokeMesh);
}
// tops of the chimney stacks of a model placed with putAt(name, x0, z0, SW, 0): tall narrow parts of the mesh
function stackTops(name, x0, z0) {
  const P = proto[name], f = footprint(name, 0), H = P.bb.max.y, out = [], b = new THREE.Box3();
  for (const p of P.parts) { p.geo.computeBoundingBox(); b.copy(p.geo.boundingBox).applyMatrix4(p.mtx); const sx = b.max.x - b.min.x, sz = b.max.z - b.min.z;
    if (b.max.y > H * 0.75 && b.max.y - b.min.y > H * 0.3 && Math.max(sx, sz) < 4) out.push(new THREE.Vector3(x0 - f.minx + (b.min.x + b.max.x) / 2, SW + b.max.y + 0.3, z0 - f.minz + (b.min.z + b.max.z) / 2)); }
  return out.slice(0, 3);
}
function updateSmoke(dt) {
  if (!smokeMesh) return;
  puffs.forEach((p, i) => {
    p.age += dt; if (p.age > p.life) { p.age -= p.life; p.dx = rr(-0.4, 0.4); p.dz = rr(-0.4, 0.4); }
    const k = p.age / p.life;
    const sc = (0.9 + k * 3.2) * (k > 0.85 ? (1 - k) / 0.15 : 1) * (p.s.small ? 0.16 : 1);
    const g = p.s.small ? 0.25 : 1; _p.set(p.s.x + (p.dx * k * 6 + k * 5) * g, p.s.y + k * 10 * g, p.s.z + p.dz * k * 6 * g);
    _s.setScalar(Math.max(0.01, sc));
    _q.identity();
    _m.compose(_p, _q, _s); smokeMesh.setMatrixAt(i, _m);
  });
  smokeMesh.instanceMatrix.needsUpdate = true;
}
const flyers = [];
function initFlyers() {
  ['Plane_2_A', 'Plane_1_B', 'Plane_3_B'].forEach((n, i) => { if (proto[n]) { const o = makeObject(n); scene.add(o); flyers.push({ o, r: 380 + i * 90, h: 100 + i * 25, sp: 0.07 - i * 0.015, a: i * 2 }); } });
  if (proto['Helicopter_1_A']) { const o = makeObject('Helicopter_1_A'); scene.add(o); flyers.push({ o, r: 120, h: 55, sp: -0.12, a: 2 }); }
  for (let i = 0; i < 14; i++) { const o = makeObject(pick(['Cloud_1', 'Cloud_2'])); o.scale.setScalar(rr(1.1, 1.8)); o.traverse(m => { if (m.isMesh) { m.castShadow = false; } }); scene.add(o); flyers.push({ o, cloud: true, x: rr(-500, 500), z: rr(-500, 500), h: rr(190, 260), sp: rr(1.5, 3) }); }
  for (const d of ducks) { d.o = makeObject(pick(['Duck_1', 'Duck_2'])); scene.add(d.o); }
}
function updateFlyers(dt, t) {
  for (const f of flyers) {
    if (f.cloud) { f.x += f.sp * dt; if (f.x > 600) f.x = -600; f.o.position.set(f.x, f.h, f.z); continue; }
    f.a += f.sp * dt;
    f.o.position.set(Math.cos(f.a) * f.r, f.h, Math.sin(f.a) * f.r);
    const tx = -Math.sin(f.a) * Math.sign(f.sp), tz = Math.cos(f.a) * Math.sign(f.sp);
    f.o.rotation.y = Math.atan2(tz, -tx) ;
  }
  for (const d of ducks) { d.a += d.s * dt; d.o.position.set(d.c.x + Math.cos(d.a) * d.r, d.c.y, d.c.z + Math.sin(d.a) * d.r); d.o.rotation.y = -d.a; }
}

// ---------------------------------------------------------------- build
const PRESETS = {
  overview: { p: [330, 360, 440], t: [0, 0, 0] },
  centre: { p: [blockC(6) + 70, 80, blockC(6) + 90], t: [blockC(6), 0, blockC(6)] },
  carrefour: { p: [lineX(8) + 40, 52, lineX(4) + 52], t: [lineX(8) - 6, 0, lineX(4) + 4] },
  basket: { p: [blockC(5) - 9 + 30, 36, blockC(8) + 30], t: [blockC(5) - 9, 0, blockC(8)] },
  rue: { p: [lineX(MAIN) + 0.1, 3.2, lineX(MAIN) + 50], t: [lineX(MAIN) + 0.1, 3.4, lineX(MAIN) + 20] },
  parking: { p: [blockC(7) + 30, 34, blockC(5) + 34], t: [blockC(7), 0, blockC(5)] },
  usine: { p: [blockC(0) + 70, 60, blockC(0) + 80], t: [blockC(0) + 10, 0, blockC(0) + 10] },
};
function setPreset(k) { if (game.on && !game.freeCam) setFreeCam(true); const p = PRESETS[k]; camera.position.set(...p.p); controls.target.set(...p.t); controls.update(); }

// ---- full download (first launch): every file the game uses, into the device cache, with progress; then no download at all while playing
const DL_KEY = 'cc_dl_' + ASSET_V;
async function downloadAll() {
  const box = document.getElementById('dlBox'), go = document.getElementById('dlGo'), bar = document.getElementById('dlBar'), fill = document.getElementById('dlFill'), txt = document.getElementById('dlTxt');
  go.disabled = true; bar.style.display = 'block'; try { navigator.storage && navigator.storage.persist && await navigator.storage.persist(); } catch (e) {}
  let list = []; try { list = await (await fetch(BASE + 'assets.json?' + ASSET_V)).json(); } catch (e) { txt.textContent = '⚠️ Liste des fichiers introuvable (connexion ?)'; go.disabled = false; return; }
  list = list.map(e => Array.isArray(e) ? e : [e, 0]); const total = list.reduce((s, e) => s + e[1], 0) || 1; let done = 0, bytes = 0, fails = 0; const t0 = performance.now();
  const show = () => { const p = Math.min(100, Math.floor(bytes / total * 100)); fill.style.width = p + '%'; txt.textContent = (bytes / 1e6).toFixed(0) + ' / ' + (total / 1e6).toFixed(0) + ' Mo'; const tg = document.getElementById('titleGo'); if (tg) tg.textContent = 'Téléchargement ' + p + ' %'; };
  // progress counted in bytes as they arrive (a few big packs are most of the size: counting files stayed at 2 % for minutes)
  const one = async (e0) => { const [u, size] = e0; let got = 0; try { const url = BASE + (u.endsWith('?V') ? u.replace('?V', '?' + ASSET_V) : u), packed = u.endsWith('?V'); let r = null; if (packed) { try { const c = await caches.open(ASSET_V); if (await c.match(url)) { got = size; bytes += size; done++; show(); return; } } catch (e) {} } const ac = new AbortController(); let idle = setTimeout(() => ac.abort(), 30000); r = await fetch(url, { signal: ac.signal, cache: 'no-store' }); if (!r.ok) throw new Error(r.status); const parts = [];
      const rd = r.body.getReader(); for (;;) { const { done: d, value } = await rd.read(); clearTimeout(idle); if (d) break; idle = setTimeout(() => ac.abort(), 30000); /* a stalled file is retried instead of blocking the download */ if (packed) parts.push(value); got += value.length; bytes += value.length; if (size) { const over = got - size; if (over > 0) { bytes -= Math.min(over, value.length); got = size; } } show(); } if (packed) { try { const c = await caches.open(ASSET_V); await Promise.race([c.put(url, new Response(new Blob(parts), { headers: { 'Content-Type': 'application/octet-stream' } })), new Promise(r => setTimeout(r, 20000))]); /* never wait forever on storage */ } catch (e) {} } if (size && got < size) bytes += size - got; e0.ok = true; } catch (e) { fails++; bytes -= got; } done++; show(); };
  const q = list.slice(); await Promise.all(Array.from({ length: 4 }, async () => { while (q.length) await one(q.shift()); }));
  if (fails) { const again = list.filter(e => !e.ok); fails = 0; for (const e of again) await one(e); }
  if (fails) { txt.textContent = 'Téléchargement incomplet : appuie de nouveau'; return; }
  try { localStorage.setItem(DL_KEY, '1'); } catch (e) {} txt.textContent = ''; bar.style.display = 'none';
}
function initDownloadUI() { const box = document.getElementById('dlBox'); if (!box || SHOT) return; let ok = false; try { ok = localStorage.getItem(DL_KEY) === '1'; } catch (e) {}
  box.style.display = 'block';
  // install as an app (Chrome / Android): its own icon, full screen, no browser bar
  let ev = null; const ib = document.getElementById('instGo'); addEventListener('beforeinstallprompt', e => { e.preventDefault(); ev = e; if (ib) ib.style.display = 'inline-block'; });
  if (ib) ib.onclick = async () => { if (!ev) return; ev.prompt(); try { await ev.userChoice; } catch (e) {} ev = null; ib.style.display = 'none'; }; }
const prof = (l) => console.log('PROF ' + l + ' ' + Math.round(performance.now()));
const tick = async (p, t) => { loadProgress(p, t); await new Promise(r => setTimeout(r, 0)); }; // lets the bar repaint between the long building steps
async function main() {
  prof('start'); try { initDownloadUI(); } catch (e) {} initMenuEarly(); try { accountInit(); } catch (e) {}
  await loadAll(); prof('loadAll');
  await tick(85.5, 'Chargement des véhicules'); await loadFBXVehicles(); prof('fbxveh');
  await tick(86, 'Chargement des métiers'); await loadJobsPack(); prof('jobs');
  await tick(86.5, 'Chargement des décors'); await loadExtras(); prof('extras'); await loadX3(); prof('x3');
  say('Construction de la ville…'); await tick(87, 'Construction du terrain');
  catBuildings(); initCarsList();
  environment(); prof('environment'); await tick(88, 'Construction de la ville');
  initBusLines();
  roads();
  const plan = {};
  const T = (i, j, t) => plan[i + ',' + j] = t;
  T(0, 0, 'factory'); T(1, 0, 'factory'); T(0, 1, 'factory'); T(12, 12, 'factory'); T(2, 0, 'wh:petit'); T(1, 1, 'wh:petit'); T(0, 2, 'wh:grand');
  T(4, 9, 'park'); T(9, 4, 'park'); T(10, 10, 'park'); T(2, 5, 'park'); T(8, 7, 'statue');
  T(5, 8, 'basket'); T(9, 9, 'basket'); T(7, 5, 'parking'); T(3, 10, 'parking');
  T(3, 3, 'svc:concession'); T(11, 11, 'svc:concession'); T(3, 7, 'svc:supermarche'); T(11, 7, 'svc:supermarche'); T(7, 3, 'svc:supermarche'); T(7, 11, 'svc:meubles'); T(2, 12, 'svc:meubles'); T(12, 2, 'svc:assurance'); T(5, 5, 'svc:assurance'); // reserved models too big for a street lot
  T(0, 8, 'construction'); T(11, 2, 'construction');
  T(14, 3, 'job:fire'); T(14, 7, 'job:hospital'); T(7, 14, 'job:taxi'); T(10, 14, 'job:delivery'); T(4, 14, 'job:warehouse'); T(14, 11, 'job:garage'); T(14, 5, 'job:gas'); T(12, 14, 'job:gas'); T(0, 14, 'job:gas'); T(2, 0, 'job:gas'); T(1, 14, 'job:garage'); T(14, 14, 'factory');
  // blocks for buildings, ordered from the centre outwards
  const free = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) if (!plan[i + ',' + j]) free.push([i, j]);
  free.sort((a, b) => Math.hypot(a[0] - 6, a[1] - 6) - Math.hypot(b[0] - 6, b[1] - 6));
  // big buildings: centre block + spread over the rest
  const solo = BUILD.solo.slice();
  const soloAt = new Set(['6,6']);
  const step = Math.max(2, Math.floor(free.length / solo.length));
  for (let k = 1; soloAt.size < solo.length && k < free.length; k += step) soloAt.add(free[k].join());
  for (let k = 0; soloAt.size < solo.length && k < free.length; k++) soloAt.add(free[k].join());
  const queue = BUILD.row.slice();
  const order = free.map(f => f.join());
  for (const key of order) if (!soloAt.has(key)) plan[key] = 'city';
  for (const key of soloAt) plan[key] = 'solo';
  for (const [i, j] of free) {
    const key = i + ',' + j, cx = blockC(i), cz = blockC(j);
    lots.push({ cx, cz });
    if (plan[key] === 'solo') blockTower(cx, cz, i, j, solo.shift());
    else if (queue.length) blockCity(cx, cz, queue, i, j);
    else blockPark(cx, cz, i, j, false);
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const t = plan[i + ',' + j]; if (t === 'city' || t === 'solo') continue;
    const cx = blockC(i), cz = blockC(j);
    lots.push({ cx, cz });
    if (t === 'park') blockPark(cx, cz, i, j, false);
    else if (t === 'statue') blockPark(cx, cz, i, j, true);
    else if (t === 'basket') blockBasket(cx, cz, i, j);
    else if (t === 'parking') blockParking(cx, cz, i, j);
    else if (t === 'factoryBig') blockFactory(cx, cz, i, j, true);
    else if (t === 'factory') blockFactory(cx, cz, i, j, false);
    else if (t === 'construction') blockConstruction(cx, cz, i, j);
    else if (t && t.startsWith('job:')) blockJob(cx, cz, i, j, t.slice(4));
    else if (t && t.startsWith('svc:')) blockService(cx, cz, i, j, t.slice(4));
    else if (t && t.startsWith('wh:')) blockWarehouse(cx, cz, i, j, t.slice(3));
  }
  prof('cityblocks'); await tick(89, 'Construction des villes'); buildTowns(); prof('towns'); buildZones(); prof('zones'); flushRoads(); buildTerrainTiles(); IC.live = true; prof('roads+terrain'); // the whole road network is known: junction pieces, then the ground (embankments) under it await tick(90, 'Commerces et services');
  // report: every building used? overlaps?
  const used = new Set(placed.map(p => p.nm));
  let overlaps = 0;
  for (let a = 0; a < placed.length; a++) for (let b = a + 1; b < placed.length; b++) {
    const A = placed[a], B = placed[b];
    if (A.x0 < B.x1 - 0.05 && B.x0 < A.x1 - 0.05 && A.z0 < B.z1 - 0.05 && B.z0 < A.z1 - 0.05) overlaps++;
  }
  PLAN = plan;
  window.LEFT = queue.concat(solo); window.REPORT = { left: queue.concat(solo).length, buildingsTotal: BUILD.all.length, buildingsPlaced: placed.length, unique: used.size, leftInQueue: queue.length + solo.length, overlaps };
  console.log('REPORT ' + JSON.stringify(window.REPORT)); prof('report');
  assignServices(); prof('services'); await tick(90.5, 'Rues et trottoirs'); // farm and quarry are now in the countryside zones (buildZones)
  for (const s of UPSTAT.filter(s => s[1] > 0.3)) console.log('UPS ' + JSON.stringify(s));
  if (Q.get('near')) { const [nx, nz] = Q.get('near').split(',').map(Number); const seen = {}; for (const [n, x, y, z] of PUTLOG) { if (Math.hypot(x - nx, z - nz) < 30 && proto[n]) { const s = proto[n].bb.getSize(new THREE.Vector3()); if (s.y > 2 && !seen[n]) { seen[n] = 1; console.log('NEAR ' + n + ' ' + [x, y, z].map(v => v.toFixed(1)) + ' size ' + [s.x, s.y, s.z].map(v => v.toFixed(1))); } } } }
  clearDoorways(); console.log('DOORWAYS cleared ' + DOORWAY_CLEARED); prof('doorways'); await tick(91, 'Assemblage des quartiers');
  const draws = buildInstances(); prof('instances'); await tick(91.5, 'Circulation et habitants');
  buildColliders(); initSignals(); initDoorMarks(); prof('colliders');
  initSmoke(); initFlyers();
  spawnCars(+(Q.get('cars') || 320));
  spawnBuses(); prof('cars'); initRouteTraffic().catch(e => console.log('ROUTE err ' + e.message));
  if (Q.get('hour')) GT.min = +Q.get('hour') * 60;
  spawnPeds(+(Q.get('peds') || (MOBILE ? 1 : 2)));
  say('');
  console.log('instanced draws', draws, 'buckets', buckets.size, 'FIXED', FIXED.length, 'parked', parkedSpots.length, 'stops', busStops.length, 'rows', JSON.stringify(ROWSTAT), 'roof', JSON.stringify(ROOFSTAT), 'stoodUp', JSON.stringify(UPFIX), 'lots', lotsParking.length);
  prof('peds'); await tick(92, 'Préparation du joueur'); initDayNight(); prof('daynight');
  initPlayer(); prof('iplayer'); initHud(); initMissions(); prof('imissions'); initPaidZone(); initPhone(); initTouchUI(); prof('iui'); loadVCat(); if (!SHOT) loadGame(); prof('iload');
  if (SHOT || Q.get('dev')) document.body.classList.add('dev');
  setPreset(SHOT && SHOT !== 'play' ? SHOT : 'overview'); prof('preset');
  start(); prof('start');
  if (!SHOT || Q.get('preload')) onWorldReady(); else if (REC) { const all = Object.keys(INDEX || {}); const used = all.filter(n => REC.has(n) || /^(Character_|Characters_1_Animations|PoliceMan)/.test(n)); console.log('RECN ' + used.length + ' / ' + all.length); for (let i = 0; i < used.length; i += 15) console.log('RECL ' + used.slice(i, i + 15).join(' ')); }
}

// ================================================================ GAMEPLAY
let PLAN = {};
const game = { on: false, freeCam: false };
const keys = new Set();
const player = { pos: new THREE.Vector3(), vy: 0, onGround: true, ch: null, actions: {}, cur: null, inCar: null, heading: 0 };
const cam = { yaw: 0.6, pitch: 0.42, dist: 9 };
const parkedPlayerCars = [];

// ---- colliders (spatial hash)
const CG = 16, cgrid = new Map();
function addCol(x0, z0, x1, z1, h = 0) {
  const c = { x0, z0, x1, z1, h };
  for (let gx = Math.floor(x0 / CG); gx <= Math.floor(x1 / CG); gx++)
    for (let gz = Math.floor(z0 / CG); gz <= Math.floor(z1 / CG); gz++) {
      const k = gx + ',' + gz; if (!cgrid.has(k)) cgrid.set(k, []); cgrid.get(k).push(c);
    }
}
// building colliders follow the real walls at body height (0.5–1.7 m above the base), on a 0.5 m grid,
// so awnings, balconies, stairs, open arcades and L-shapes no longer make invisible walls
const CELLS = {};
// solid cells of a model at body height, cut from its real geometry (G m grid). Cells enclosed by walls are filled (flood fill from the outside),
// so concave shapes (L-shaped buildings, recessed entrances, open shelters) keep their empty parts walkable: no invisible wall.
function solidCells(name, G = 0.5, band = [0.5, 1.7], sc = 1) {
  const ck = name + '|' + G + '|' + sc; if (CELLS[ck] !== undefined) return CELLS[ck];
  const P = proto[name], y0 = P.bb.min.y + band[0] / sc, y1 = P.bb.min.y + band[1] / sc, set = new Set(), v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()], g = G / sc;
  for (const p of P.parts) {
    const pos = p.geo.attributes.position, idx = p.geo.index, n = idx ? idx.count : pos.count;
    for (let i = 0; i < n; i += 3) {
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(pos, idx ? idx.getX(i + k) : i + k).applyMatrix4(p.mtx);
      const ya = Math.min(v[0].y, v[1].y, v[2].y), yb = Math.max(v[0].y, v[1].y, v[2].y); if (yb < y0 || ya > y1) continue;
      const xa = Math.min(v[0].x, v[1].x, v[2].x), xb = Math.max(v[0].x, v[1].x, v[2].x), za = Math.min(v[0].z, v[1].z, v[2].z), zb = Math.max(v[0].z, v[1].z, v[2].z);
      if ((xb - xa) * (zb - za) > 40 / (sc * sc) && yb - ya < 0.3 / sc) continue; // flat slab inside the band (podium, terrace floor): not a wall
      for (let gx = Math.floor(xa / g); gx <= Math.floor(xb / g); gx++) for (let gz = Math.floor(za / g); gz <= Math.floor(zb / g); gz++) set.add(gx + ',' + gz);
    }
  }
  if (!set.size) return CELLS[ck] = null;
  let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const k of set) { const [a, b] = k.split(',').map(Number); x0 = Math.min(x0, a); x1 = Math.max(x1, a); z0 = Math.min(z0, b); z1 = Math.max(z1, b); }
  x0--; z0--; x1++; z1++; const out = new Set(), q = [[x0, z0]]; out.add(x0 + ',' + z0);
  while (q.length) { const [a, b] = q.pop(); for (const [da, db] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const A = a + da, B = b + db, k = A + ',' + B; if (A < x0 || A > x1 || B < z0 || B > z1 || out.has(k) || set.has(k)) continue; out.add(k); q.push([A, B]); } }
  const boxes = [];
  for (let b = z0 + 1; b < z1; b++) { let a = x0 + 1; while (a < x1) { if (out.has(a + ',' + b)) { a++; continue; } let e = a; while (e < x1 && !out.has(e + ',' + b)) e++;
    const prev = boxes.find(q2 => q2[4] === b && Math.abs(q2[0] - a * g) < 1e-6 && Math.abs(q2[2] - e * g) < 1e-6); if (prev) { prev[3] = (b + 1) * g; prev[4] = b + 1; } else boxes.push([a * g, b * g, e * g, (b + 1) * g, b + 1]); a = e; } }
  for (const b of boxes) b.length = 4;
  return CELLS[ck] = boxes;
}
const wallCells = (name) => solidCells(name, 0.5);
function buildColliders() {
  const logAt = new Map(); for (const e of PUTLOG) if (/^(Building|GS_|X_)/.test(e[0])) logAt.set(e[0] + '@' + e[1].toFixed(1) + ',' + e[3].toFixed(1), e);
  const bigs = PUTLOG.filter(e => /^Building/.test(e[0]));
  let fine = 0;
  for (const p of placed) {
    if (!proto[p.nm]) continue;
    const e = bigs.find(q => q[1] > p.x0 - 1 && q[1] < p.x1 + 1 && q[3] > p.z0 - 1 && q[3] < p.z1 + 1 && Math.abs(proto[q[0]].bb.max.y - proto[p.nm].bb.max.y) < 3);
    const sc = e ? e[5] || 1 : 1, cells = e ? solidCells(e[0], 0.5, [0.5, 1.7], sc) : null;
    if (!cells) { (buildColliders.r || (buildColliders.r = [])).push(p.nm); addCol(p.x0 + 0.1, p.z0 + 0.1, p.x1 - 0.1, p.z1 - 0.1, SW + proto[p.nm].bb.max.y); continue; }
    fine++; const c = Math.cos(e[4] || 0), s = Math.sin(e[4] || 0), h = SW + proto[e[0]].bb.max.y * sc;
    for (const [a, b, A, B] of cells) { const xs = [], zs = []; for (const [lx, lz] of [[a, b], [A, b], [a, B], [A, B]]) { xs.push(e[1] + (lx * c + lz * s) * sc); zs.push(e[3] + (-lx * s + lz * c) * sc); } addCol(Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs), h); }
  }
  console.log('COLLIDERS fine=' + fine + ' of ' + placed.length + ' box=' + (buildColliders.r || []).length + ' ' + (buildColliders.r || []).slice(0, 10).join(' '));
  for (const e of extraCols) addCol(...e, 30);
  for (const e of propCols) addCol(...e, 0);
  for (const t of camCols) { const k = Math.floor(t.x / CG) + ',' + Math.floor(t.z / CG); if (!camGrid.has(k)) camGrid.set(k, []); camGrid.get(k).push(t); }
}
const camGrid = new Map();
// is a camera point inside something solid?
function camBlocked(x, y, z) {
  const k = Math.floor(x / CG) + ',' + Math.floor(z / CG);
  const list = cgrid.get(k);
  if (list) for (const c of list) if (c.h > 0 && y < c.h && (c.x1 - c.x0 > 0.8 || c.z1 - c.z0 > 0.8) && x > c.x0 - 0.3 && x < c.x1 + 0.3 && z > c.z0 - 0.3 && z < c.z1 + 0.3) return true;
  const tl = camGrid.get(k);
  if (tl) for (const t of tl) if (y > t.y0 && y < t.y1 && (x - t.x) ** 2 + (z - t.z) ** 2 < t.r * t.r) return true;
  return y < 0.3;
}
// push a circle (x,z,r) out of colliders; returns true if it hit something
// tree trunks: a 6 m spatial hash, only the cells around the mover are checked
const TREECOL = new Map();
function treeCol(x, z, r) { if (!TERRAIN.ready) return; const k = Math.floor(x / 6) + ',' + Math.floor(z / 6); let a = TREECOL.get(k); if (!a) TREECOL.set(k, a = []); a.push(x, z, r); }
function collideTrees(v, r) { const gx = Math.floor(v.x / 6), gz = Math.floor(v.z / 6); let hit = false;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = TREECOL.get((gx + i) + ',' + (gz + j)); if (!a) continue;
    for (let k = 0; k < a.length; k += 3) { const dx = v.x - a[k], dz = v.z - a[k + 1], rr2 = r + a[k + 2], d2 = dx * dx + dz * dz; if (d2 >= rr2 * rr2) continue; const d = Math.sqrt(d2) || 1e-3; v.x = a[k] + dx / d * rr2; v.z = a[k + 1] + dz / d * rr2; hit = true; } }
  return hit; }
function collide(v, r) {
  let hit = inside || COLY > RT + 2.5 ? false : collideTrees(v, r);
  if (EVB.length && !inside) for (const b of EVB) if (v.x > b[0] - r && v.x < b[2] + r && v.z > b[1] - r && v.z < b[3] + r) { const dx = Math.min(v.x - (b[0] - r), b[2] + r - v.x), dz = Math.min(v.z - (b[1] - r), b[3] + r - v.z); if (dx < dz) v.x = v.x - (b[0] - r) < b[2] + r - v.x ? b[0] - r : b[2] + r; else v.z = v.z - (b[1] - r) < b[3] + r - v.z ? b[1] - r : b[3] + r; hit = true; }
  if (COLY > RT + 2.5) return hit; // on an interchange bridge: ground obstacles are below (deck edges: icKeepOnDeck)
  const gx = Math.floor(v.x / CG), gz = Math.floor(v.z / CG);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const list = cgrid.get((gx + i) + ',' + (gz + j)); if (!list) continue;
    for (const c of list) {
      const qx = Math.max(c.x0, Math.min(v.x, c.x1)), qz = Math.max(c.z0, Math.min(v.z, c.z1));
      let dx = v.x - qx, dz = v.z - qz; const d2 = dx * dx + dz * dz;
      if (d2 >= r * r) continue;
      hit = true;
      if (d2 > 1e-8) { const d = Math.sqrt(d2); v.x = qx + dx / d * r; v.z = qz + dz / d * r; }
      else { // centre inside the box: leave by the nearest side
        const opts = [[v.x - c.x0, -1, 0], [c.x1 - v.x, 1, 0], [v.z - c.z0, 0, -1], [c.z1 - v.z, 0, 1]].sort((a, b) => a[0] - b[0]);
        const [pen, sx, sz] = opts[0]; v.x += sx * (pen + r); v.z += sz * (pen + r);
      }
    }
  }
  // city limits
  if (!inside && v.x < 5000) worldClamp(v); // whole map (was the main city only: the other towns and zones could not be reached on foot)
  return hit;
}
function groundY(x, z) {
  for (const T of TOWNS) if (Math.abs(x - T.x) < T.h + 4 && Math.abs(z - T.z) < T.h + 4) { // secondary towns: same block / road heights as the main city
    const lx = x - T.x + T.h, lz = z - T.z + T.h, mx = ((lx % P) + P) % P, mz = ((lz % P) + P) % P;
    return mx > 4 && mx < P - 4 && mz > 4 && mz < P - 4 && lx > 4 && lz > 4 && lx < 2 * T.h - 4 && lz < 2 * T.h - 4 ? SW : RT; }
  const lx = x + HALF, lz = z + HALF;
  if (lx < -4 || lz < -4 || lx > N * P + 4 || lz > N * P + 4) { if (ICS.length && IC.live) { const hi = icHeight(x, z); if (hi !== null) return hi; } const h = worldH(x, z); return h < RT && embD(x, z) <= 0.3 ? RT : h; } // on an outer road / motorway: its surface
  const mx = ((lx % P) + P) % P, mz = ((lz % P) + P) % P;
  const inBlock = mx > 4 && mx < P - 4 && mz > 4 && mz < P - 4 && lx > 4 && lz > 4 && lx < N * P - 4 && lz < N * P - 4;
  return inBlock ? SW : RT;
}

// ---- player
function setAnim(name, fade = 0.2) {
  const a = player.actions[name]; if (!a || player.cur === a) return;
  a.reset().play(); if (player.cur) player.cur.crossFadeTo(a, fade, false); player.cur = a;
}
function initPlayer() {
  const name = skinned['Character_1_1_1'] ? 'Character_1_1_1' : Object.keys(skinned)[0];
  player.ch = makeChar(name);
  for (const k of ['Idle_A-loop', 'Walk_A-loop', 'Runing_A-loop', 'Jump_B_InAir-loop']) if (clips[k]) player.actions[k] = player.ch.mixer.clipAction(clips[k]);
  setAnim('Idle_A-loop', 0);
  player.pos.set(lineX(MAIN) + 6, SW, lineX(MAIN) + 9);
  player.ch.o.position.copy(player.pos);
}

// ---- input
addEventListener('keydown', (e) => {
  if (!game.on || UI.open) return;
  keys.add(e.code);
  if (e.code === 'KeyE') { if (!player.inCar && !player.onBus && !inside && interiorPrompt() && interiorAction()) return; { const oc = nearOwnCarOnFoot(); if (oc && !player.onBus) { vehiclePanel(oc); return; } } if (!player.onBus && lifeAction()) return; if (!player.onBus && !inside && jobAction()) return; if (!player.inCar && !player.onBus && interiorAction()) return; if (player.inCar || !busAction()) toggleCar(); }
  if (e.code === 'KeyC') setFreeCam(!game.freeCam);
  if (e.code === 'KeyM') document.getElementById('minimap').classList.toggle('hidden');
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
let dragging = false;
renderer.domElement.addEventListener('mousedown', () => {
  if (!game.on || game.freeCam) return;
  dragging = true;
  try { renderer.domElement.requestPointerLock && renderer.domElement.requestPointerLock(); } catch (e) {}
});
addEventListener('mouseup', () => { dragging = false; if (document.pointerLockElement) document.exitPointerLock(); });
addEventListener('keydown', (e) => { if (e.code === 'AltLeft' || e.code === 'AltRight') { e.preventDefault(); if (document.pointerLockElement) document.exitPointerLock(); banner('🖱️ Curseur visible', 800); } });
addEventListener('mousemove', (e) => {
  if (!game.on || game.freeCam) return;
  if (document.pointerLockElement === renderer.domElement || dragging) {
    cam.yaw -= e.movementX * 0.0028;
    cam.pitch = Math.max(0.05, Math.min(1.35, cam.pitch + e.movementY * 0.0022));
  }
});
renderer.domElement.addEventListener('wheel', (e) => {
  if (!game.on || game.freeCam) return;
  cam.dist = Math.max(3.5, Math.min(40, cam.dist * (e.deltaY > 0 ? 1.1 : 0.9)));
}, { passive: true });

// touch: left half = joystick, right half = camera
const touch = { id: null, sx: 0, sy: 0, x: 0, y: 0, cid: null, cx: 0, cy: 0 };
renderer.domElement.addEventListener('touchstart', (e) => {
  if (!game.on || game.freeCam) return;
  for (const t of e.changedTouches) {
    if (t.clientX < innerWidth / 2 && touch.id === null) { touch.id = t.identifier; touch.sx = touch.x = t.clientX; touch.sy = touch.y = t.clientY; }
    else if (touch.cid === null) { touch.cid = t.identifier; touch.cx = t.clientX; touch.cy = t.clientY; }
  }
}, { passive: true });
renderer.domElement.addEventListener('touchmove', (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === touch.id) { touch.x = t.clientX; touch.y = t.clientY; }
    if (t.identifier === touch.cid) { cam.yaw -= (t.clientX - touch.cx) * 0.006; cam.pitch = Math.max(0.05, Math.min(1.35, cam.pitch + (t.clientY - touch.cy) * 0.004)); touch.cx = t.clientX; touch.cy = t.clientY; }
  }
}, { passive: true });
let pinch = null;
renderer.domElement.addEventListener('touchmove', (e) => {
  if (e.touches.length === 2 && touch.id === null) { const [a, b] = e.touches; const d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (pinch) cam.dist = Math.max(3.5, Math.min(40, cam.dist * pinch / d)); pinch = d; } else pinch = null;
}, { passive: true });
renderer.domElement.addEventListener('touchend', (e) => {
  for (const t of e.changedTouches) { if (t.identifier === touch.id) touch.id = null; if (t.identifier === touch.cid) touch.cid = null; }
}, { passive: true });

function axis() {
  let f = 0, s = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) s += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) s -= 1;
  if (touch.id !== null) { const dx = (touch.x - touch.sx) / 60, dy = (touch.y - touch.sy) / 60; s += Math.max(-1, Math.min(1, dx)); f += Math.max(-1, Math.min(1, -dy)); }
  return { f: Math.max(-1, Math.min(1, f)), s: Math.max(-1, Math.min(1, s)) };
}

// ---- vehicles
function nearestCar() {
  let best = null, bd = 4.2;
  if (player.onBus) return null;
  for (const c of cars) { if (c.route) continue; const d = c.obj.position.distanceTo(player.pos); if (d < bd) { bd = d; best = { c, ai: true }; } }
  for (const sp of parkedSpots) { const d = Math.hypot(sp.x - player.pos.x, sp.z - player.pos.z); if (d < bd) { bd = d; best = { c: sp, spot: true }; } }
  for (const c of parkedPlayerCars) { const d = c.obj.position.distanceTo(player.pos); if (d < bd) { bd = d; best = { c, ai: false }; } }
  return best;
}
function toggleCar() {
  if (player.inCar) {
    const car = player.inCar;
    if (Math.abs(car.speed) > 4) return;
    const h = car.obj.rotation.y, fx = -Math.sin(h), fz = -Math.cos(h);
    for (const side of [1, -1]) {
      const v = new THREE.Vector3(car.obj.position.x + fz * 2.1 * side, 0, car.obj.position.z - fx * 2.1 * side);
      const before = v.clone(); collide(v, 0.4);
      if (v.distanceTo(before) < 0.01 || side === -1) { player.pos.set(v.x, groundY(v.x, v.z), v.z); break; }
    }
    car.speed = 0;
    parkedPlayerCars.push(car);
    player.inCar = null; onCarParked(car);
    player.ch.o.visible = true;
    return;
  }
  if (inside) return;
  const n = nearestCar(); if (!n) return;
  let car;
  if (n.spot) {
    const sp = n.c; parkedSpots.splice(parkedSpots.indexOf(sp), 1); hideInstance(sp.h);
    const obj = makeObject(sp.name); obj.position.set(sp.x, SW + 0.24, sp.z); obj.rotation.y = sp.rot; scene.add(obj);
    car = { obj, speed: 0 };
  } else if (n.ai) { cars.splice(cars.indexOf(n.c), 1); car = { obj: n.c.obj, speed: n.c.v || 0 }; }
  else { parkedPlayerCars.splice(parkedPlayerCars.indexOf(n.c), 1); car = n.c; }
  player.inCar = car;
  player.ch.o.visible = isTwo(car.obj); if (isTwo(car.obj)) play(player.ch, 'Idle_A-loop');
  cam.yaw = car.obj.rotation.y;
}
const _c1 = new THREE.Vector3(), _c2 = new THREE.Vector3();
function updatePlayerCar(dt) {
  const car = player.inCar, o = car.obj;
  const { f, s } = axis();
  const brake = keys.has('Space');
  const V = vehicleSpec(car), MAXF = V.vmax / 3.6, MAXR = -Math.min(7, MAXF * 0.35);
  if (!car.len) { const q = o.rotation.y; o.rotation.y = 0; o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o); o.rotation.y = q; car.len = Math.max(2.5, Math.min(14, Math.max(b.max.x - b.min.x, b.max.z - b.min.z))); } // vehicle length → wheelbase, weight class
  const heavy = car.len > 6, WB = Math.max(2.3, Math.min(8, car.len * 0.6));
  if (f > 0 && (car.fuel ?? 100) > 0 && (car.hp ?? 100) > 0) car.speed += (car.speed < 0 ? 22 : 9 * V.acc) * f * dt; // empty tank or wrecked engine: no power
  else if (f < 0) car.speed += (car.speed > 0 ? (heavy ? -13 : -24) : -7) * -f * dt;
  else car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed), 4 * dt);
  if (brake) car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed), (heavy ? 16 : 30) * dt);
  car.speed = Math.max(MAXR, Math.min(MAXF * ((car.hp ?? 100) < 30 ? 0.5 : 1) * (car.mot ? MOTORS[car.mot].perf : 1) * ((car.tire ?? 100) <= 0 ? 0.6 : 1), car.speed));
  // steering like a real vehicle: front wheels steer, it turns around its rear axle (no sideways slide of the rear), radius set by the wheelbase; too fast for the curve → it slows down
  car.st = (car.st || 0) + (-s - (car.st || 0)) * Math.min(1, dt * (heavy ? 3 : 6)); const MA = heavy ? 0.5 : 0.6, tn = Math.tan(car.st * MA), curv = Math.abs(tn) / WB;
  if (curv > 0.002) { const vcap = Math.sqrt((heavy ? 2.2 : 5) / curv); if (Math.abs(car.speed) > vcap) car.speed -= Math.sign(car.speed) * Math.min(Math.abs(car.speed) - vcap, (heavy ? 5 : 8) * dt); }
  { const h0 = o.rotation.y, Lr = WB * 0.5, rx = o.position.x + Math.sin(h0) * Lr, rz = o.position.z + Math.cos(h0) * Lr; o.rotation.y += car.speed * tn / WB * dt; const h1 = o.rotation.y; o.position.x = rx - Math.sin(h1) * Lr; o.position.z = rz - Math.cos(h1) * Lr; }
  const h = o.rotation.y, fx = -Math.sin(h), fz = -Math.cos(h);
  { const ox = o.position.x, oz = o.position.z; o.position.x += fx * car.speed * dt; o.position.z += fz * car.speed * dt; if (cliffBlock(ox, oz, o.position.x, o.position.z) || (EVB.length && evBlocked(o.position, 1.5) && !evBlocked(new THREE.Vector3(ox, 0, oz), 1.5))) { o.position.x = ox; o.position.z = oz; car.speed = 0; if (EVB.length && evBlocked(o.position, 3)) banner(WEV_KINDS[wevState().cur.k].i + ' Route bloquée : ' + WEV_KINDS[wevState().cur.k].n, 1400); } } { const px = o.position.x, pz = o.position.z; worldClamp(o.position); if (px !== o.position.x || pz !== o.position.z) car.speed *= 0.3; } // mountains / sea: map limit
  // collisions: two circles along the car
  let hit = false;
  for (const k of [1.25, -1.25]) {
    _c1.set(o.position.x + fx * k, 0, o.position.z + fz * k); _c2.copy(_c1);
    COLY = o.position.y - 0.24; const _ch = collide(_c1, 1.0); COLY = -1; if (_ch) { hit = true; o.position.x += _c1.x - _c2.x; o.position.z += _c1.z - _c2.z; }
  }
  for (const c of cars.concat(parkedPlayerCars)) {
    const dx = o.position.x - c.obj.position.x, dz = o.position.z - c.obj.position.z, d = Math.abs(o.position.y - c.obj.position.y) > 2.5 ? 99 : Math.hypot(dx, dz);
    if (d < 2.6 && d > 0.01) { hit = true; o.position.x += dx / d * (2.6 - d); o.position.z += dz / d * (2.6 - d); }
  }
  for (const sp of parkedSpots) {
    const dx = o.position.x - sp.x, dz = o.position.z - sp.z; if (Math.abs(dx) > 4 || Math.abs(dz) > 4) continue;
    const d = Math.hypot(dx, dz); if (d < 2.4 && d > 0.01) { hit = true; o.position.x += dx / d * (2.4 - d); o.position.z += dz / d * (2.4 - d); }
  }
  for (const p of peds) {
    const dx = p.o.position.x - o.position.x, dz = p.o.position.z - o.position.z, d = Math.hypot(dx, dz);
    if (d < 1.9 && Math.abs(car.speed) > 0.5) { car.speed *= 0.5; }
  }
  if (gateBlock(car)) hit = true;
  if (hit) { const kmh = Math.abs(car.speed) * 3.6, dmg = crashDamage(car, kmh), hurt = crashHurt(kmh); if (dmg >= 15) banner('💥 Choc à ' + Math.round(kmh) + ' km/h : moteur et pneus −' + dmg + ' %' + (hurt ? ' · santé −' + hurt : ''), 1800); car.speed *= -0.25; if (hurt) { L.needs.sante = Math.max(0, L.needs.sante - hurt); if (L.needs.sante <= 0) die('💀 Accident mortel à ' + Math.round(kmh) + ' km/h'); } }
  ICY = o.position.y - 0.24; if (ICS.length) icKeepOnDeck(car, o); const gy = groundY(o.position.x, o.position.z) + 0.24; ICY = -1;
  o.position.y += (gy - o.position.y) * Math.min(1, dt * 12);
  player.pos.copy(o.position);
  // camera trails behind the car
  if (!dragging) { // locked behind the car: when it turns, the camera turns with it
    let d = h - cam.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); cam.yaw += d * Math.min(1, dt * (Math.abs(car.speed) > 0.5 ? 6 : 3));
  }
}
function updatePlayerFoot(dt) {
  const _px = player.pos.x, _pz = player.pos.z; // for the cliff test
  const { f, s } = axis();
  const run = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const fwdx = -Math.sin(cam.yaw), fwdz = -Math.cos(cam.yaw);
  const rx = -fwdz, rz = fwdx;
  let mx = fwdx * f + rx * s, mz = fwdz * f + rz * s;
  const len = Math.hypot(mx, mz);
  const sp = run ? 6.2 : 2.4;
  if (len > 0.01) {
    mx /= len; mz /= len;
    const k = Math.min(1, len);
    player.pos.x += mx * sp * k * dt; player.pos.z += mz * sp * k * dt; worldClamp(player.pos);
    const target = Math.atan2(mx, mz);
    let d = target - player.heading; d = Math.atan2(Math.sin(d), Math.cos(d)); player.heading += d * Math.min(1, dt * 12);
  }
  collide(player.pos, 0.38);
  if (!inside && cliffBlock(_px, _pz, player.pos.x, player.pos.z)) { player.pos.x = _px; player.pos.z = _pz; }
  for (const c of cars.concat(parkedPlayerCars)) {
    const dx = player.pos.x - c.obj.position.x, dz = player.pos.z - c.obj.position.z, d = Math.hypot(dx, dz);
    if (d < 1.7 && d > 0.01) { player.pos.x += dx / d * (1.7 - d); player.pos.z += dz / d * (1.7 - d); }
  }
  for (const sp of parkedSpots) {
    const dx = player.pos.x - sp.x, dz = player.pos.z - sp.z; if (Math.abs(dx) > 3 || Math.abs(dz) > 3) continue;
    const d = Math.hypot(dx, dz); if (d < 1.6 && d > 0.01) { player.pos.x += dx / d * (1.6 - d); player.pos.z += dz / d * (1.6 - d); }
  }
  const g = groundY(player.pos.x, player.pos.z);
  if (keys.has('Space') && player.onGround) { player.vy = 5.2; player.onGround = false; }
  player.vy -= 15 * dt; player.pos.y += player.vy * dt;
  if (!Number.isFinite(player.pos.y) || player.pos.y < g - 3) { player.pos.y = g; player.vy = 0; } // safety net: never fall below the ground
  if (player.pos.y <= g) { player.pos.y = g; player.vy = 0; player.onGround = true; }
  else if (player.onGround && player.pos.y - g < 0.35) { player.pos.y = g; player.vy = 0; } // step down kerbs
  else player.onGround = false;
  const o = player.ch.o; o.position.copy(player.pos); o.rotation.y = player.heading;
  if (!player.onGround) setAnim('Jump_B_InAir-loop', 0.1);
  else if (len < 0.01) setAnim('Idle_A-loop');
  else setAnim(run ? 'Runing_A-loop' : 'Walk_A-loop');
}
const _ct = new THREE.Vector3();
function updateGameCamera(dt) {
  if (L.placing && inside) { const r = inside.room, cx = r.ox + r.w / 2, cz = r.oz + r.d / 2, h = Math.max(r.w, r.d) * 0.95 + 3; camera.position.lerp(_ct.set(cx, h, cz + r.d * 0.35), Math.min(1, dt * 6)); camera.lookAt(cx, 0, cz); controls.target.set(cx, 0, cz); return; }
  const t = player.pos;
  const dist = player.onBus ? Math.max(cam.dist, 13) : player.inCar ? Math.max(cam.dist, 10) : cam.dist;
  _ct.set(t.x, t.y + (player.inCar || player.onBus ? 1.8 : 1.5), t.z);
  const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
  const dx = Math.sin(cam.yaw) * cp, dy = sp, dz = Math.cos(cam.yaw) * cp;
  let d = 0.6;
  for (; d < dist; d += 0.25) if (camBlocked(_ct.x + dx * d, _ct.y + dy * d, _ct.z + dz * d)) { d = Math.max(0.6, d - 0.35); break; }
  d = Math.min(d, dist);
  cam.cur = cam.cur === undefined ? d : (d < cam.cur ? d : cam.cur + (d - cam.cur) * Math.min(1, dt * 3));
  camera.position.set(_ct.x + dx * cam.cur, _ct.y + dy * cam.cur, _ct.z + dz * cam.cur);
  if (camera.position.y < _ct.y - 1) camera.position.y = _ct.y - 1;
  camera.lookAt(_ct);
  controls.target.copy(_ct);
  // never look through the player's own head: hide the body when the camera is pushed right against it
  if (!player.inCar) player.ch.o.visible = cam.cur > 1.3;
}

// ---- HUD
const hud = {};
function initHud() {
  hud.speed = document.getElementById('speed');
  hud.prompt = document.getElementById('prompt');
  hud.mm = document.getElementById('minimap');
  hud.ctx = hud.mm.getContext('2d');
  // static background
  const S = 220, bg = document.createElement('canvas'); bg.width = bg.height = S;
  const g = bg.getContext('2d'), k = S / (N * P);
  g.fillStyle = '#7cc653'; g.fillRect(0, 0, S, S);
  g.fillStyle = '#3c3f47'; g.fillRect(0, 0, S, S);
  const col = { park: '#5fbf4a', statue: '#5fbf4a', basket: '#4f9be8', parking: '#6a6d75', factoryBig: '#c46a5a', factory: '#c46a5a', construction: '#d6b06e', solo: '#8f9cc9', city: '#c9ccd6' };
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    g.fillStyle = col[PLAN[i + ',' + j]] || '#c9ccd6';
    g.fillRect((i * P + 4) * k, (j * P + 4) * k, BLK * k, BLK * k);
  }
  g.fillStyle = 'rgba(40,44,60,.55)';
  for (const p of placed) g.fillRect((p.x0 + HALF) * k, (p.z0 + HALF) * k, Math.max(1, (p.x1 - p.x0) * k), Math.max(1, (p.z1 - p.z0) * k));
  hud.bg = bg; hud.k = k; hud.S = S;
}
let hudT = 0;
function updateHud(dt) {
  hudT += dt;
  const car = player.inCar;
  hud.speed.textContent = car ? Math.round(Math.abs(car.speed) * 3.6) + ' km/h' : '';
  hud.speed.style.display = car ? 'block' : 'none';
  let msg = (!inside && !player.inCar && interiorPrompt()) || (nearOwnCarOnFoot() ? 'E : mon véhicule (infos, coffre, monter)' : '') || lifePrompt() || jobPrompt() || interiorPrompt() || busPrompt();
  if (msg) {}
  else if (car) msg = Math.abs(car.speed) > 4 ? '' : 'E : descendre';
  else if (nearestCar()) msg = 'E : monter dans le véhicule';
  if (hud.prompt.textContent !== msg) { hud.prompt.textContent = msg; hud.prompt.style.display = msg ? 'block' : 'none'; }
  if (hudT < 0.1 || hud.mm.classList.contains('hidden')) return;
  hudT = 0;
  const c = hud.ctx, k = hud.k, S = hud.S;
  c.clearRect(0, 0, S, S); c.drawImage(hud.bg, 0, 0);
  c.fillStyle = '#ffd23f';
  for (const v of cars) c.fillRect((v.obj.position.x + HALF) * k - 1, (v.obj.position.z + HALF) * k - 1, 2, 2);
  c.fillStyle = '#ffffff';
  for (const v of parkedPlayerCars) c.fillRect((v.obj.position.x + HALF) * k - 1.5, (v.obj.position.z + HALF) * k - 1.5, 3, 3);
  drawPaidOnMap(c, k); drawBusOnMap(c, k); drawDoorsOnMap(c, k); drawJobsOnMap(c, k); drawLifeOnMap(c, k);
  drawMissionsOnMap(c, k);
  const px = (player.pos.x + HALF) * k, pz = (player.pos.z + HALF) * k;
  const h = car ? car.obj.rotation.y + Math.PI : player.heading;
  c.save(); c.translate(px, pz); c.rotate(-h + Math.PI);
  c.fillStyle = '#ff3b3b'; c.strokeStyle = '#fff'; c.lineWidth = 1.5;
  c.beginPath(); c.moveTo(0, -7); c.lineTo(5, 5); c.lineTo(0, 2); c.lineTo(-5, 5); c.closePath(); c.fill(); c.stroke();
  c.restore();
}

function setFreeCam(v) {
  game.freeCam = v;
  controls.enabled = v;
  if (document.pointerLockElement) document.exitPointerLock();
  document.getElementById('modeBtn').textContent = v ? 'Reprendre le jeu (C)' : 'Caméra libre (C)';
  if (!v) controls.target.copy(player.pos);
}
window.setFreeCam = setFreeCam;
window.__perf = () => ({ calls: renderer.info.render.calls, tris: renderer.info.render.triangles, q: QUAL });
window.__dbg = () => ({ x: +player.pos.x.toFixed(2), z: +player.pos.z.toFixed(2), inCar: !!player.inCar, dist: +cam.dist.toFixed(1), yaw: +cam.yaw.toFixed(2), on: game.on, mobile: MOBILE, touchUI: document.body.classList.contains('touch') });
window.startGame = (free) => {
  if (MOBILE && !SHOT) { const el = document.documentElement; try { (el.requestFullscreen || el.webkitRequestFullscreen || (() => {})).call(el)?.then?.(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch?.(() => {}); } catch (e) {} }
  document.getElementById('start').style.display = 'none'; document.body.classList.remove('menu');
  document.getElementById('hud').style.display = 'block';
  if (!SHOT) { let f = document.getElementById('fadein'); if (!f) { f = document.createElement('div'); f.id = 'fadein'; document.body.append(f); } f.style.transition = 'none'; f.style.opacity = 1; const toHotel = !game.started && !HAD_SAVE && !free; window.__fadeIn = () => requestAnimationFrame(() => { f.style.transition = 'opacity 1s'; f.style.opacity = 0; }); if (!toHotel) window.__fadeIn(); /* first game: the screen stays black until the player is in the hotel room (no glimpse of the old spawn) */ if (CHAR && player.ch) banner('👋 Bienvenue ' + CHAR.name + ' !', 2500); }
  game.on = true; const firstStart = !game.started; game.started = true; window.__started = 1;
  // brand-new game: 500 $ on the bank account and the first night booked at a hotel, the player wakes up in the room
  if (firstStart && !HAD_SAVE && !SHOT && !free) { L.bank = 500; const hd = doors.find(d => d.service === 'hotel'); if (hd) { L.hotel = { until: (Math.floor(gameNow() / 1440) + 1) * 1440 + 11 * 60 }; enterDoor(hotelRoomDoor(hd)).catch(() => {}).then(() => { window.__fadeIn && window.__fadeIn(); }).then(() => banner('🏨 Bienvenue ! Ta chambre d’hôtel est payée pour cette nuit · 🏦 500 $ sur ton compte', 4200)); } updateMissionHud && updateMissionHud(); } document.getElementById('pause').classList.remove('on'); window.PAUSED = false;
  if (firstStart && !HAD_SAVE && !SHOT && !free && !doors.some(d => d.service === 'hotel')) window.__fadeIn && window.__fadeIn();
  setFreeCam(!!free);
  if (free) setPreset('overview');
};

function updateGame(dt) {
  obstacles.length = 0;
  if (!game.on) return;
  updateTaxi(dt); updateFlight(dt); updateTrain(dt); updateWorldEvents(); updateWeather(dt);
  if (player.onBus) player.pos.copy(player.onBus.obj.position);
  else if (player.inCar) updatePlayerCar(dt); else updatePlayerFoot(dt);
  updateMissions(dt);
  updateInterior(dt);
  updateJobs(dt);
  updateLife(dt);
  obstacles.push({ x: player.pos.x, z: player.pos.z });
  for (const c of parkedPlayerCars) obstacles.push({ x: c.obj.position.x, z: c.obj.position.z });
  if (!game.freeCam) updateGameCamera(dt);
  updateHud(dt);
}

// ================================================================ JOBS (métiers) & job buildings
async function loadJobsPack() {
  say('Chargement des métiers…');
  const idx = await (await fetch(BASE + 'jindex.json')).json();
  const buf = await fetchPackBuf('jpack.bin');
  const loader = new GLTFLoader();
  await Promise.all(Object.entries(idx).map(async ([name, [off, len]]) => {
    try {
      const g = await loader.parseAsync(buf.slice(off, off + len), '');
      g.scene.updateMatrixWorld(true);
      const parts = [];
      g.scene.traverse(o => { if (o.isMesh) { const mats = Array.isArray(o.material) ? o.material : [o.material]; if (mats.length === 1) parts.push({ geo: o.geometry, mat: sharedMat(mats[0]), mtx: o.matrixWorld.clone() }); else for (const grp of o.geometry.groups) { const geo = o.geometry.clone(); geo.clearGroups(); geo.setIndex(new THREE.BufferAttribute(geo.index.array.slice(grp.start, grp.start + grp.count), 1)); parts.push({ geo, mat: sharedMat(mats[grp.materialIndex]), mtx: o.matrixWorld.clone(), wheel: isWheel(o) }); } } });
      proto[name] = { parts: mergeParts(parts), bb: new THREE.Box3().setFromObject(g.scene) };
    } catch (e) { console.warn('job', name, e); }
  }));
}
const pickP = (re) => { const a = Object.keys(proto).filter(n => re.test(n)); return a.length ? a[Math.floor(rnd() * a.length)] : null; };

// ---- floating text signs
// flat sign plate fixed on a facade (faces +Z locally, rotate toward the street)
// building name sign standing at the entrance: the pack's framed sign board (Bilboard_1_A) with the name on both faces
const SIGNLOG = []; // audit: every sign placed (kind, position, door)
function groundSign(text, bg, x, z, rot, y = SW) { SIGNLOG.push({ k: 'pied', x, z, y, text });
  const nx = Math.sin(rot), nz = Math.cos(rot);
  if (proto.Bilboard_1_A) { put._raw = 1; put('Bilboard_1_A', x - nx * 0.27, y, z - nz * 0.27, rot - Math.PI / 2); put._raw = 0; propCols.push([x - 1.5, z - 1.5, x + 1.5, z + 1.5].map((v, i) => i % 2 ? z + (v - z) * (Math.abs(nz) > 0.5 ? 0.3 : 1) : x + (v - x) * (Math.abs(nx) > 0.5 ? 0.3 : 1))); }
  const f = textPlaque(text, bg, 2.7); f.position.set(x + nx * 0.06, y + 1.5, z + nz * 0.06); f.rotation.y = rot;
  const b = textPlaque(text, bg, 2.7); b.position.set(x - nx * 0.6, y + 1.5, z - nz * 0.6); b.rotation.y = rot + Math.PI;
  return f;
}
function textPlaque(text, bg, w = 2.8) {
  const s = textSprite(text, bg, '#ffffff', w); scene.remove(s);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), new THREE.MeshBasicMaterial({ map: s.material.map, toneMapped: false, transparent: true }));
  scene.add(m); return m;
}
function textSprite(text, bg = '#1d2740', fg = '#ffffff', scale = 7) {
  if (typeof bg === 'number') bg = '#' + bg.toString(16).padStart(6, '0');
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.beginPath(); g.roundRect(4, 4, 504, 120, 28); g.fill();
  g.strokeStyle = '#ffffff'; g.lineWidth = 6; g.stroke();
  let fs = 60; const fam = 'px system-ui, Segoe UI Emoji, Apple Color Emoji, Noto Color Emoji, sans-serif';
  g.font = 'bold ' + fs + fam; while (fs > 24 && g.measureText(text).width > 470) { fs -= 4; g.font = 'bold ' + fs + fam; }
  g.fillStyle = fg;
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 68);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, depthWrite: false, toneMapped: false, fog: false }));
  s.scale.set(scale, scale / 4, 1); scene.add(s); return s;
}

// ---- definitions
const JOBS = {
  pompier: { icon: '🚒', label: 'Pompier', color: 0xe53935, building: 'fire' },
  ambulancier: { icon: '🚑', label: 'Ambulancier', color: 0xf5f5f5, building: 'hospital' },
  taxi: { icon: '🚕', label: 'Chauffeur de taxi', color: 0xffc21a, building: 'taxi' },
  livreur: { icon: '📦', label: 'Livreur', color: 0x8d6e63, building: 'delivery' },
  fermier: { icon: '🌾', label: 'Fermier', color: 0x8bc34a, building: 'farm' },
  recolteur: { icon: '⛏️', label: 'Récolteur', color: 0x90a4ae, building: 'quarry' },
};
const JB = {
  fire: { label: '🚒 Caserne de pompiers', model: 'Building_Factory_2_A', twin: true, color: '#c62828', job: 'pompier', veh: ['FIRE', 'FIRE', 'FIRE'] },
  hospital: { label: '🏥 Hôpital', model: 'Building_23_A', color: '#1e88e5', job: 'ambulancier', veh: ['C_Ambulance', 'Ambulance', 'C_Ambulance'] },
  taxi: { label: '🚕 Agence de taxis', model: 'Building_24_A', color: '#f9a825', job: 'taxi', veh: ['C_Taxi', 'Taxi', 'C_Taxi', 'Taxi_2'] },
  delivery: { label: '🚚 Dépôt de livraison', model: 'Building_Factory_3_A', color: '#6d4c41', job: 'livreur', veh: ['C_Pizza_Time', 'C_X_van', 'Van_3', 'PostCar_4'] },
  warehouse: { label: '📦 Entrepôt logistique', model: 'Building_Factory_1_A', color: '#5d4037', sell: true },
  gas: { label: '⛽ Station-service', model: 'X_Gas_station', color: '#f9a825', gas: true },
  garage: { label: '🔧 Garage & atelier', model: 'X_Garage', color: '#455a64', garage: true },
};
const jobSpots = [];
const pumpSpots = [], repairSpots = [], stationVisitors = [];
function stopRing(color) { const m = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.9, 40).rotateX(-Math.PI / 2).translate(0, 0.22, 0), new THREE.MeshBasicMaterial({ color, toneMapped: false, transparent: true, opacity: 0.95, depthWrite: false })); m.position.y = SW; scene.add(m); return m; } // drawn 14 cm above its anchor: above the block paving (top SW + 0.1) even when callers set y = SW // { kind, pos, label, sprite, mk, building }
const J = { job: null, task: null, inv: {}, cooldown: 0, spray: 0, fires: [] };
const INV_MAX = 40;
const PRICES = { sable: 3, argile: 3, pierre: 4, bois: 5, cuivre: 10, fer: 12, argent: 18, or: 30, gemme: 50, legumes: 8 };

// ================================================================ PACKS: Gas Station 24h Kit (GS_), KayKit RPG Tools (T_), Kay Lousberg crates (CR_), billboard (BB_)
const GS_NAMES = ['Canopy_Column_Round', 'Canopy_Fascia_Straight', 'Canopy_Light_Panel', 'Canopy_Roof_Corner', 'Canopy_Roof_Straight_4m', 'Wash_Tunnel_Entry', 'Wash_Tunnel_Mid_4m', 'Apron_Concrete_Slab_4m', 'Crash_Bollard_Yellow', 'Fire_Extinguisher_Post', 'Neon_Clock_Moon_Open', 'Neon_Drop_Large', 'Island_Curb_End', 'Island_Curb_Straight_4m', 'Payment_Terminal_Post', 'Pump_Modern_Double', 'Bay_Wall_Module', 'Pylon_Tall_Modern', 'Store24_Floor_Tile_4m', 'Store24_Roof_Flat_4m', 'Store24_Wall_Corner', 'Store24_Wall_Door_Auto', 'Store24_Wall_Plain', 'Store24_Wall_Window_Big', 'Coffee_Island_Self_Serve', 'Counter_Checkout_Station', 'Drink_Cooler_Wall_Doors', 'Ice_Bag_Freezer', 'Shelf_Snack_Wall_Station'];
const T_NAMES = ['anvil', 'axe', 'bucket_metal', 'chisel', 'file', 'grindstone', 'hammer', 'handdrill', 'handplane', 'knife', 'lantern', 'mallet', 'pickaxe', 'rope_bundle_A', 'rope_bundle_B', 'saw', 'scissors', 'shovel', 'tongs', 'trowel', 'wrench_A', 'wrench_B', 'screwdriver_A_long_color', 'screwdriver_B_long_color', 'nail', 'blueprint_stacked', 'journal_closed', 'map_rolled', 'torch'];
const CR_NAMES = ['crate_onions', 'crate_lettuce', 'crate_carrots', 'crate_tomatoes'];
const keepCache = {};
function keepMat(m) { // pack materials with their own embedded texture (kit palette, tools atlas)
  const k = m.map.uuid + '|' + (m.emissiveMap ? m.emissiveMap.uuid : '') + '|' + m.name;
  if (!keepCache[k]) { m.map.colorSpace = THREE.SRGBColorSpace; keepCache[k] = new THREE.MeshStandardMaterial({ name: m.name, map: m.map, color: 0xffffff, emissive: m.emissiveMap ? 0xffffff : 0, emissiveMap: m.emissiveMap || null, emissiveIntensity: m.emissiveMap ? 0.6 : 0, roughness: Math.max(0.55, m.roughness ?? 0.8), metalness: Math.min(0.3, m.metalness ?? 0), transparent: m.transparent, alphaTest: m.alphaTest, envMapIntensity: 0.55 }); }
  return keepCache[k];
}
function protoFrom(name, root, scale = 1, lift = 0) {
  const w = new THREE.Group(); w.add(root); w.scale.setScalar(scale); w.updateMatrixWorld(true);
  const bb0 = new THREE.Box3().setFromObject(w); if (lift !== null) { root.position.y -= bb0.min.y / scale; w.updateMatrixWorld(true); }
  const parts = []; w.traverse(o => { if (!o.isMesh) return; const ms = Array.isArray(o.material) ? o.material : [o.material]; parts.push({ geo: o.geometry, mat: ms[0].map ? keepMat(ms[0]) : sharedMat(ms[0]), mtx: o.matrixWorld.clone() }); });
  proto[name] = { parts: mergeParts(parts), bb: new THREE.Box3().setFromObject(w) };
}
// Kenney City Kit Roads (user pack, CC0): ramps, curves, crossings, bridge and slopes of the motorway interchanges; 1 pack cell = 8 m, heights ×KY (bridge deck 5.5 m: trucks pass under)
const KN = ['road-straight', 'road-straight-barrier', 'road-curve', 'road-curve-barrier', 'road-crossroad', 'road-crossroad-line', 'road-intersection', 'road-intersection-line', 'road-slant', 'road-slant-high', 'road-slant-barrier', 'road-slant-high-barrier', 'road-bridge', 'bridge-pillar', 'bridge-pillar-wide', 'sign-highway', 'sign-highway-wide', 'road-side-exit', 'road-side-entry'], KS = 8, KY = 10.6;
function protoFromS(name, root, sx, sy, sz) { const w = new THREE.Group(); w.add(root); w.scale.set(sx, sy, sz); w.updateMatrixWorld(true);
  const parts = []; w.traverse(o => { if (!o.isMesh) return; const ms = Array.isArray(o.material) ? o.material : [o.material]; parts.push({ geo: o.geometry, mat: ms[0].map ? keepMat(ms[0]) : sharedMat(ms[0]), mtx: o.matrixWorld.clone() }); });
  proto[name] = { parts: mergeParts(parts), bb: new THREE.Box3().setFromObject(w) }; }
async function loadX3() {
  const gl = new GLTFLoader();
  const job = [];
  for (const n of KN) job.push(gl.loadAsync(BASE + 'kenney/' + n + '.glb').then(g => { let r2 = null; if (/^road-(straight|slant)/.test(n)) { r2 = g.scene.clone(true); r2.traverse(o => { if (o.isMesh) o.geometry = o.geometry.clone(); }); } // own geometry: merging bakes transforms
    protoFromS('K_' + n, g.scene, KS, /^sign|pillar/.test(n) ? KS : KY, KS);
    if (r2) { r2.rotation.y = -Math.PI / 2; const w0 = new THREE.Group(); w0.add(r2); protoFromS('K_' + n + '-z', w0, KS, KY, KS); } }).catch(() => console.warn('missing kenney', n))); // '-z' copies: the road runs along z (stretchable with put._sz)
  for (const n of GS_NAMES) job.push(gl.loadAsync(BASE + 'x3/gas/' + n + '.glb').then(g => protoFrom('GS_' + n, g.scene, 1, null)).catch(() => console.warn('missing GS', n)));
  for (const n of T_NAMES) job.push(gl.loadAsync(BASE + 'x3/tools/' + n + '.gltf').then(g => protoFrom('T_' + n, g.scene, 1)).catch(() => console.warn('missing T', n)));
  const fl = new FBXLoader();
  for (const n of CR_NAMES) job.push(fl.loadAsync(BASE + 'x3/crates/' + n + '.fbx').then(o => { const b = new THREE.Box3().setFromObject(o), s = b.getSize(new THREE.Vector3()); protoFrom('CR_' + n, o, 0.6 / Math.max(s.x, s.z)); }).catch(() => console.warn('missing CR', n)));
  job.push(new MTLLoader().loadAsync(BASE + 'x3/bb/materials.mtl').then(m => { m.preload(); const ol = new OBJLoader(); ol.setMaterials(m); return ol.loadAsync(BASE + 'x3/bb/model.obj'); }).then(o => { const b = new THREE.Box3().setFromObject(o), s = b.getSize(new THREE.Vector3()); o.traverse(q => { if (q.isMesh) for (const mm of [].concat(q.material)) mm.side = THREE.DoubleSide; }); protoFrom('BB_billboard', o, 6 / Math.max(s.x, s.z)); }).catch(e => console.warn('missing billboard', e)));
  // chain-link fences (user pack "Fence set": plain + barbed wire) and roadside barriers pack — one proto per object, one part per material
  const objParts = (root, scale = 1) => { root.updateMatrixWorld(true); const out = {};
    root.traverse(o => { if (!o.isMesh) return; const ms = [].concat(o.material), g = o.geometry, key = o.name || 'm';
      for (const mm of ms) { if (mm.map) { mm.transparent = false; mm.opacity = 1; mm.alphaTest = 0.45; mm.side = THREE.DoubleSide; mm.alphaMap = null; } }
      const groups = g.groups.length ? g.groups : [{ start: 0, count: (g.index ? g.index.count : g.attributes.position.count), materialIndex: 0 }];
      for (const gr of groups) { let geo = g.clone(); if (!geo.index) { const n = geo.attributes.position.count, idx = new Uint32Array(n); for (let i = 0; i < n; i++) idx[i] = i; geo.setIndex(new THREE.BufferAttribute(idx, 1)); } geo.clearGroups(); geo.setIndex(new THREE.BufferAttribute(geo.index.array.slice(gr.start, gr.start + gr.count), 1));
        const mm = ms[gr.materialIndex || 0]; (out[key] = out[key] || []).push({ geo, mat: mm.map ? keepMat(mm) : sharedMat(mm), mtx: o.matrixWorld.clone().premultiply(new THREE.Matrix4().makeScale(scale, scale, scale)) }); } });
    return out; };
  const regParts = (name, parts) => { const bb = new THREE.Box3(), v = new THREE.Vector3(); for (const p of parts) { const pos = p.geo.attributes.position; for (let i = 0; i < pos.count; i += 3) bb.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(p.mtx)); }
    const T = new THREE.Matrix4().makeTranslation(0, -bb.min.y, 0); for (const p of parts) p.mtx.premultiply(T); bb.translate(new THREE.Vector3(0, -bb.min.y, 0)); proto[name] = { parts: mergeParts(parts), bb }; };
  const loadObj = (dir, file) => new MTLLoader().setPath(BASE + dir).loadAsync(file + '.mtl').then(m => { m.preload(); return new OBJLoader().setMaterials(m).setPath(BASE + dir).loadAsync(file + '.obj'); });
  job.push(loadObj('x3/fence/', 'fence').then(o => { const P = objParts(o); for (const [k, parts] of Object.entries(P)) regParts(/barb/i.test(k) ? 'FN_Barbed' : 'FN_Fence', parts); console.log('FENCE ' + Object.keys(P).join(',') + ' ' + (proto.FN_Barbed ? proto.FN_Barbed.bb.getSize(new THREE.Vector3()).toArray().map(v => v.toFixed(2)) : '')); }).catch(e => console.warn('fence', e)));
  for (const n of ['Barrier_Long_Left', 'Barrier_Long_Right', 'Barrier_Long_Metal', 'Barrier_Short_Left', 'Barrier_Short_Right', 'Barrier_Short_Metal', 'Barrier_Double_Left', 'Barrier_Double_Right', 'Barrier_Double_Metal', 'Barrier_Double_Short_Left', 'Barrier_Double_Short_Right'])
    job.push(loadObj('x3/barrier/', n).then(o => { const P = objParts(o); regParts('RB_' + n, Object.values(P).flat()); }).catch(e => console.warn('barrier', n, e)));
  job.push(loadNamedPack('x3/desert.glb', 'D_'), loadNamedPack('x3/other.glb', ''), loadNamedPack('x3/rail.glb', 'RW_', true), loadNamedPack('x3/kforest.glb', 'KF_'));
  await Promise.all(job);
}
// packs converted from the user's FBX uploads (desert pack, city 'Other' props): each model is a root 'M_<name>'; it keeps its own origin
async function loadNamedPack(file, prefix, center = false) {
  try { const g = await new GLTFLoader().loadAsync(BASE + file); g.scene.updateMatrixWorld(true); const out = [];
    for (const root of g.scene.children) { if (!/^M_/.test(root.name)) continue; const nm = prefix + root.name.slice(2); if (proto[nm]) continue;
      const inv = root.matrixWorld.clone().invert(), parts = []; root.traverse(o => { if (!o.isMesh) return; const ms = [].concat(o.material); for (const mm of ms) if (mm.map && mm.alphaTest === 0 && mm.transparent) { mm.transparent = false; mm.alphaTest = 0.5; }
        parts.push({ geo: o.geometry, mat: ms[0].map ? keepMat(ms[0]) : sharedMat(ms[0]), mtx: o.matrixWorld.clone().premultiply(inv) }); });
      if (!parts.length) continue; const bb = new THREE.Box3(), v = new THREE.Vector3(); for (const p of parts) { const pos = p.geo.attributes.position; for (let i = 0; i < pos.count; i++) bb.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(p.mtx)); }
      if (center) { const c = bb.getCenter(new THREE.Vector3()), T = new THREE.Matrix4().makeTranslation(-c.x, -bb.min.y, -c.z); for (const p of parts) p.mtx.premultiply(T); bb.applyMatrix4(T); } // models exported off their origin: centred, standing on y = 0
      proto[nm] = { parts: mergeParts(parts), bb }; const s = bb.getSize(v); out.push(nm + ':' + s.x.toFixed(1) + 'x' + s.y.toFixed(1) + 'x' + s.z.toFixed(1)); }
    for (let i = 0; i < out.length; i += 10) console.log('NPK ' + out.slice(i, i + 10).join(' '));
  } catch (e) { console.warn('pack', file, e); }
}
// airport pack (user upload, colliders stripped): one proto per object AP_<name>, centred in x/z, standing on y = 0
async function loadAirportPack() {
  try { const g = await new GLTFLoader().loadAsync(BASE + 'x3/airport.glb'); g.scene.updateMatrixWorld(true); const seen = new Set(), sizes = [];
    g.scene.traverse(o => { if (!o.isMesh) return; const host = o.parent; const nm = 'AP_' + (host.name || o.name).replace(/^\d+(\.\d+)*\./, '').replace(/[^A-Za-z0-9]/g, '') + (/^(\d+\.\d+)\./.test(host.name) ? '_' + host.name.split('.')[1] : ''); if (seen.has(nm)) return; seen.add(nm);
      const ms = [].concat(o.material), parts = [{ geo: o.geometry, mat: ms[0].map ? keepMat(ms[0]) : sharedMat(ms[0]), mtx: o.matrixWorld.clone() }];
      const bb = new THREE.Box3(), v = new THREE.Vector3(), pos = o.geometry.attributes.position; for (let i = 0; i < pos.count; i++) bb.expandByPoint(v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld));
      const c = bb.getCenter(new THREE.Vector3()), T = new THREE.Matrix4().makeTranslation(-c.x, -bb.min.y, -c.z); parts[0].mtx.premultiply(T); bb.applyMatrix4(T);
      proto[nm] = { parts: mergeParts(parts), bb }; const s = bb.getSize(v); sizes.push(nm + ':' + s.x.toFixed(1) + 'x' + s.y.toFixed(1) + 'x' + s.z.toFixed(1)); });
    for (let i = 0; i < sizes.length; i += 8) console.log('APK ' + sizes.slice(i, i + 8).join(' '));
  } catch (e) { console.warn('airport pack', e); }
}
// ---- modular gas station (kit on its 4 m grid); the shop door keeps the existing interior
function buildGasStation(cx, cz) {
  const G = (n, x, z, r = 0, y = SW) => { if (proto['GS_' + n]) put('GS_' + n, x, y, z, r); };
  // forecourt slabs under the canopy
  for (let x = -18; x <= 18; x += 4) for (const z of [1, 5, 9, 13, 17]) G('Apron_Concrete_Slab_4m', cx + x, cz + z, 0, SW + 0.17);
  // canopy 4 x 2 cells centred on the pumps
  const xs = [-6, -2, 2, 6], zs = [5, 9];
  for (const x of xs) for (const z of zs) { G('Canopy_Roof_Straight_4m', cx + x, cz + z); G('Canopy_Light_Panel', cx + x, cz + z); }
  for (const x of xs) { G('Canopy_Fascia_Straight', cx + x, cz + 9, 0); G('Canopy_Fascia_Straight', cx + x, cz + 5, Math.PI); }
  for (const z of zs) { G('Canopy_Fascia_Straight', cx + 6, cz + z, Math.PI / 2); G('Canopy_Fascia_Straight', cx - 6, cz + z, -Math.PI / 2); }
  for (const [x, z] of [[-7.5, 3.5], [7.5, 3.5], [-7.5, 10.5], [7.5, 10.5]]) { G('Canopy_Column_Round', cx + x, cz + z); addCol(cx + x - 0.4, cz + z - 0.4, cx + x + 0.4, cz + z + 0.4, 5); }
  // pump islands along the lanes (cars stop on the rings at x = ±4.5)
  for (const px of [-4.5, 4.5]) {
    const ix = cx + px + (px < 0 ? -1.6 : 1.6), iz = cz + 7;
    G('Island_Curb_Straight_4m', ix, iz, Math.PI / 2); G('Island_Curb_End', ix, iz - 2.6, Math.PI / 2); G('Island_Curb_End', ix, iz + 2.6, -Math.PI / 2);
    G('Pump_Modern_Double', ix, iz, Math.PI / 2, SW + 0.15); G('Payment_Terminal_Post', ix, iz + 1.6, Math.PI / 2, SW + 0.15);
    G('Crash_Bollard_Yellow', ix, iz - 3.6); G('Crash_Bollard_Yellow', ix, iz + 3.6);
    addCol(ix - 0.6, iz - 3.2, ix + 0.6, iz + 3.2, 1.2);
  }
  // 24h store (8 x 8 m) where the old shop stood: walls on the 2 m grid, front door to the forecourt
  const sx = cx + 9, sz = cz - 20, W = 8, D = 8;
  for (let x = 2; x < W; x += 4) for (let z = 2; z < D; z += 4) { G('Store24_Floor_Tile_4m', sx + x, sz + z, 0, SW + 0.17); G('Store24_Roof_Flat_4m', sx + x, sz + z); }
  for (let i = 0; i < 4; i++) {
    const x = sx + 1 + i * 2; G(i === 1 ? 'Store24_Wall_Door_Auto' : 'Store24_Wall_Window_Big', x, sz + D, 0); G('Store24_Wall_Plain', x, sz, Math.PI);
    const z = sz + 1 + i * 2; G('Store24_Wall_Plain', sx, z, -Math.PI / 2); G(i === 2 ? 'Store24_Wall_Window_Big' : 'Store24_Wall_Plain', sx + W, z, Math.PI / 2);
  }
  for (const [x, z] of [[0, 0], [W, 0], [0, D], [W, D]]) G('Store24_Wall_Corner', sx + x, sz + z);
  placed.push({ nm: 'GS_store', x0: sx, z0: sz, x1: sx + W, z1: sz + D }); addCol(sx, sz, sx + W, sz + D, 4.1);
  G('Neon_Clock_Moon_Open', sx + 5.6, sz + D + 0.25, 0, SW + 3.1); G('Neon_Drop_Large', sx + 1.2, sz + D + 0.25, 0, SW + 3.1);
  G('Fire_Extinguisher_Post', sx + W + 0.8, sz + D + 0.8); G('Crash_Bollard_Yellow', sx + 1, sz + D + 1.4); G('Crash_Bollard_Yellow', sx + 7, sz + D + 1.4);
  // pylon at the street corner, car wash tunnel and lube bay at the back of the lot
  G('Pylon_Tall_Modern', cx - 17, cz + 17, 0); addCol(cx - 18, cz + 16.6, cx - 16, cz + 17.4, 7);
  G('Wash_Tunnel_Entry', cx - 14, cz - 16, 0); G('Wash_Tunnel_Mid_4m', cx - 14, cz - 12, 0); placed.push({ nm: 'GS_wash', x0: cx - 16.2, z0: cz - 18, x1: cx - 11.8, z1: cz - 10 }); addCol(cx - 16.2, cz - 18, cx - 15.8, cz - 10, 4); addCol(cx - 12.2, cz - 18, cx - 11.8, cz - 10, 4);
  for (const x of [-6, -2]) G('Bay_Wall_Module', cx + x, cz - 19, 0); addCol(cx - 8, cz - 19.3, cx, cz - 18.7, 5);
  return { door: [sx + 3, sz + D + 0.9] };
}
// ================================================================ MAIN MENU: title → account → sex & name → body → style & colours → play
// the menu is shown at once; the city keeps loading behind it (progress bar at the bottom)
const KEYACT = [['forward', 'Avancer', 'KeyW'], ['back', 'Reculer', 'KeyS'], ['left', 'Gauche', 'KeyA'], ['right', 'Droite', 'KeyD'], ['run', 'Courir', 'ShiftLeft'], ['jump', 'Sauter / freiner', 'Space'],
  ['action', 'Action', 'KeyE'], ['inv', 'Inventaire', 'KeyI'], ['phone', 'Téléphone', 'KeyT'], ['cam', 'Caméra libre', 'KeyC'], ['map', 'Minicarte', 'KeyM'], ['water', 'Arroser (pompier)', 'KeyF']];
let KEYMAP = {}; try { KEYMAP = JSON.parse(localStorage.getItem('cc_keys') || '{}'); } catch (e) {}
const keyLabel = (c) => c.replace(/^Key/, '').replace(/^Digit/, '').replace('ShiftLeft', 'Maj').replace('Space', 'Espace').replace('ControlLeft', 'Ctrl').replace(/^Arrow/, 'Flèche ');
for (const type of ['keydown', 'keyup']) addEventListener(type, (e) => {
  if (e._cc || document.activeElement && document.activeElement.tagName === 'INPUT') return;
  const act = KEYACT.find(a => KEYMAP[a[0]] && KEYMAP[a[0]] === e.code && a[2] !== e.code); if (!act) return;
  e.stopImmediatePropagation(); e.preventDefault(); const ev = new KeyboardEvent(type, { code: act[2], key: e.key, bubbles: true }); ev._cc = 1; (document.activeElement || document.body).dispatchEvent(ev);
}, true);
// ---- loading progress shown in the menu
let LOADP = 0, WORLD_READY = false, READY_ALL = null;
function loadProgress(p, txt) { LOADP = Math.max(LOADP, p); const b = document.getElementById('ldBar'), t = document.getElementById('ldTxt'); if (b) b.style.width = Math.round(LOADP) + '%'; if (t) t.textContent = (txt || 'Chargement de la ville') + ' · ' + Math.round(LOADP) + ' %'; }
// ---- characters of the pack, by sex (looked at one by one: 3, 4 and 11 are the women)
const FEMALE_BODY = new Set(['3', '4', '11']);
const charGroups = () => { const g = {}; for (const n of Object.keys(skinned)) { if (!/^Character_/.test(n) || /_Z_/.test(n)) continue; const [, a, b] = n.split('_'); ((g[a] = g[a] || {})[b] = g[a][b] || []).push(n); } return g; };
const sexOf = (a) => FEMALE_BODY.has(a) ? 'f' : 'h';
let CHAR = null; try { CHAR = JSON.parse(localStorage.getItem('cc_char') || 'null'); } catch (e) {}
let DRAFT = null;
const PAL = {
  hair: ['#1b1b1b', '#3b2416', '#6b3e1f', '#a0522d', '#d9a441', '#f3d27a', '#c0392b', '#e8e8e8', '#8e44ad', '#2e86de', '#ff6fae'],
  skin: ['#f8d5c0', '#eebd9a', '#d89c72', '#b87a52', '#8d5a3b', '#5c3a26'],
  top: ['#ffffff', '#1d2740', '#c0392b', '#e67e22', '#f1c40f', '#27ae60', '#16a085', '#2980b9', '#8e44ad', '#e84393', '#7f8c8d', '#111111'],
  pants: ['#1d2740', '#2c3e50', '#111111', '#7f8c8d', '#8b5a2b', '#c2a477', '#2980b9', '#27ae60', '#c0392b', '#ffffff'],
  shoes: ['#111111', '#ffffff', '#8b4513', '#c0392b', '#2980b9', '#f1c40f', '#7f8c8d'],
};
const PAL_N = { hair: 'Cheveux', skin: 'Peau', top: 'Haut', pants: 'Bas', shoes: 'Chaussures' };
// ---- recolouring: each part of a character takes its colour from one strip of the shared city atlas;
// we find which strip is the skin / top / bottom / shoes / hair (by where the vertices sit on the body) and repaint those strips on a private copy of the atlas
const PARTMAP = {};
function partStrips(name) {
  if (PARTMAP[name]) return PARTMAP[name];
  const o = SkeletonUtils.clone(skinned[name]); o.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(o), H = box.max.y - box.min.y || 1, y0 = box.min.y, v = new THREE.Vector3();
  const cnt = { skin: {}, top: {}, pants: {}, shoes: {}, hair: {} };
  o.traverse(m => {
    if (!m.isMesh) return; const g = m.geometry, uv = g.attributes.uv, pos = g.attributes.position; if (!uv) return;
    const groups = g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : pos.count, materialIndex: 0 }], mats = [].concat(m.material);
    for (const gr of groups) {
      const hairMat = /hair/i.test((mats[gr.materialIndex] || mats[0]).name);
      for (let i = gr.start; i < gr.start + gr.count; i++) {
        const vi = g.index ? g.index.getX(i) : i; if (m.isSkinnedMesh) m.getVertexPosition(vi, v); else v.fromBufferAttribute(pos, vi); v.applyMatrix4(m.matrixWorld);
        const h = (v.y - y0) / H, col = Math.floor(uv.getX(vi) * 48), row = Math.floor(uv.getY(vi) * 6), k = col + ',' + row;
        const cls = hairMat ? 'hair' : h > 0.8 ? 'skin' : h > 0.5 ? 'top' : h > 0.1 ? 'pants' : 'shoes';
        cnt[cls][k] = (cnt[cls][k] || 0) + 1;
      }
    }
  });
  const best = (c, ex) => Object.entries(c).filter(([k]) => !ex.includes(k)).sort((a, b) => b[1] - a[1])[0]?.[0];
  const r = {}; r.skin = best(cnt.skin, []); r.hair = best(cnt.hair, []); r.top = best(cnt.top, [r.skin]); r.pants = best(cnt.pants, [r.skin, r.top]); r.shoes = best(cnt.shoes, [r.skin, r.top, r.pants]);
  return PARTMAP[name] = r;
}
// each vertex gets a part (skin / hair / top / pants / shoes): a colour strip of the atlas belongs to the part that uses it most;
// a part that has no strip of its own (shoes coloured like the trousers, hair like the top…) gets its vertices split off that shared strip,
// so every part is always recoloured on its own. The geometry of the recoloured copy points to a small private texture (one cell per strip/part pair).
const PARTVX = {}; let STRIPC = null;
function stripColor(s) { const src = getTex('city_atlas').image; if (!src || !src.width) return null; if (!STRIPC) { const cv = document.createElement('canvas'); cv.width = 48; cv.height = 6; const g = cv.getContext('2d'); g.drawImage(src, 0, 0, 48, 6); STRIPC = g.getImageData(0, 0, 48, 6).data; } const [c, r] = s.split(',').map(Number), i = (r * 48 + c) * 4; return [STRIPC[i], STRIPC[i + 1], STRIPC[i + 2]]; }
function partCells(name) {
  if (PARTVX[name]) return PARTVX[name];
  const o = SkeletonUtils.clone(skinned[name]); o.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(o), H = box.max.y - box.min.y || 1, y0 = box.min.y, v = new THREE.Vector3();
  const meshes = []; o.traverse(m => { if (m.isMesh && m.geometry.attributes.uv) meshes.push(m); });
  const per = meshes.map(m => { const g = m.geometry, n = g.attributes.position.count, cls = new Array(n), strip = new Array(n), hand = new Uint8Array(n), mats = [].concat(m.material); const hairV = new Uint8Array(n);
    const groups = g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : n, materialIndex: 0 }];
    for (const gr of groups) if (/hair/i.test((mats[gr.materialIndex] || mats[0]).name || '')) for (let i = gr.start; i < gr.start + gr.count; i++) hairV[g.index ? g.index.getX(i) : i] = 1;
    for (let vi = 0; vi < n; vi++) { if (m.isSkinnedMesh) m.getVertexPosition(vi, v); else v.fromBufferAttribute(g.attributes.position, vi); v.applyMatrix4(m.matrixWorld);
      const h = (v.y - y0) / H; let bn = null; if (m.isSkinnedMesh && g.attributes.skinIndex) { const si = g.attributes.skinIndex, sw = g.attributes.skinWeight; let bw = -1; for (let k = 0; k < 4; k++) { const w = sw.getComponent(vi, k); if (w > bw) { bw = w; bn = (m.skeleton.bones[si.getComponent(vi, k)] || {}).name || ''; } } }
      if (bn && /Hand/.test(bn)) hand[vi] = 1; cls[vi] = hairV[vi] ? 'hair' : bn ? (/Head|Hand/.test(bn) ? 'skin' : (/Foot|Toes/.test(bn) || h < 0.07) ? 'shoes' : /Leg|Hips/.test(bn) ? 'pants' : 'top') : h > 0.8 ? 'skin' : h > 0.5 ? 'top' : h > 0.1 ? 'pants' : 'shoes'; /* part = the bone that moves the vertex */
      const uv = g.attributes.uv; strip[vi] = Math.min(47, Math.floor(uv.getX(vi) * 48)) + ',' + Math.min(5, Math.floor(uv.getY(vi) * 6)); }
    return { cls, strip, hand }; });
  const cnt = {}; for (const p of per) p.cls.forEach((c, i) => { const s = p.strip[i]; (cnt[s] = cnt[s] || {})[c] = (cnt[s][c] || 0) + 1; });
  // main strip of each part = the colour most of its vertices use; details (eyes, belt, logos…) keep their own colour
  let skinSet = null; const main = {}; for (const part of ['skin', 'hair', 'top', 'pants', 'shoes']) { let best = null, bn = 0; for (const [s, c] of Object.entries(cnt)) if ((c[part] || 0) > bn) { bn = c[part]; best = s; } main[part] = best; }
  { const hc = {}; for (const p of per) p.hand.forEach((h, i) => { if (h) hc[p.strip[i]] = (hc[p.strip[i]] || 0) + 1; }); const hs = Object.entries(hc).sort((a, b) => b[1] - a[1])[0]; if (hs && (cnt[hs[0]].skin || 0) > 0) main.skin = hs[0];
    // face = the head colour covering the largest SURFACE (glasses, hat bands, beards have many small faces): area, not vertex count
    skinSet = new Set(main.skin ? [main.skin] : []); { const ar = {}; meshes.forEach((m, mi) => { const g = m.geometry, P = g.attributes.position, I = g.index, p = per[mi], A = new THREE.Vector3(), B = new THREE.Vector3(), Cc = new THREE.Vector3(); const nt = (I ? I.count : P.count) / 3;
      for (let f = 0; f < nt; f++) { const a = I ? I.getX(f * 3) : f * 3, b = I ? I.getX(f * 3 + 1) : f * 3 + 1, c = I ? I.getX(f * 3 + 2) : f * 3 + 2; if (p.cls[a] !== 'skin' || p.hand[a]) continue; A.fromBufferAttribute(P, a); B.fromBufferAttribute(P, b); Cc.fromBufferAttribute(P, c); const s = p.strip[a]; ar[s] = (ar[s] || 0) + B.sub(A).cross(Cc.sub(A)).length(); } });
      const fs = Object.entries(ar).sort((a, b) => b[1] - a[1])[0]; if (fs) skinSet.add(fs[0]); } }
  const cells = [], idx = {}; const cellOf = (s, part) => { const k = s + '|' + part; if (idx[k] === undefined) { idx[k] = cells.length; cells.push({ s, part }); } return idx[k]; };
  const tot = s => Object.values(cnt[s]).reduce((a, b) => a + b, 0), shoeOnly = new Set(Object.keys(cnt).filter(s => (cnt[s].shoes || 0) >= 0.6 * tot(s))); // shoes: every colour used (almost) only by the feet
  if (shoeOnly.size) main.shoes = [...shoeOnly].sort((a, b) => cnt[b].shoes - cnt[a].shoes)[0];
  const vcell = per.map(p => p.cls.map((c, i) => { const s = p.strip[i]; return cellOf(s, (c === 'skin' && skinSet && skinSet.has(s)) ? 'skin' : (main[c] === s || (c === 'shoes' && shoeOnly.has(s))) ? c : '_'); }));
  if (window.PCDBG && PCDBG === name) console.log('PCDBG skinSet=' + JSON.stringify([...(skinSet || [])]) + ' ' + JSON.stringify(main) + ' ' + JSON.stringify(Object.fromEntries(Object.entries(cnt).filter(([s, c]) => c.shoes || c.pants))));
  return PARTVX[name] = { cells, vcell };
}
function tintedCells(name, colors) {
  const src = getTex('city_atlas').image; if (!src || !src.width) return null;
  const P = partCells(name), cw = Math.ceil(src.width / 48), rh = Math.ceil(src.height / 6), cv = document.createElement('canvas'); cv.width = cw * P.cells.length; cv.height = rh; const g = cv.getContext('2d');
  P.cells.forEach(({ s, part }, i) => { const [c, r] = s.split(',').map(Number); g.drawImage(src, c * src.width / 48, r * src.height / 6, src.width / 48, src.height / 6, i * cw, 0, cw, rh); const hex = colors && colors[part]; if (!hex) return;
    const im = g.getImageData(i * cw, 0, cw, rh), d = im.data, hx = parseInt(String(hex).replace('#', ''), 16), t = { r: (hx >> 16 & 255) / 255, g: (hx >> 8 & 255) / 255, b: (hx & 255) / 255 }; /* sRGB values straight into the sRGB canvas */ let mean = 0; for (let k = 0; k < d.length; k += 4) mean += d[k] + d[k + 1] + d[k + 2]; mean /= d.length / 4 * 3 || 1;
    for (let k = 0; k < d.length; k += 4) { const f = 0.6 + 0.4 * Math.min(1.5, ((d[k] + d[k + 1] + d[k + 2]) / 3) / (mean || 1)); /* very dark strips: plain colour (scaling black gives black) */ d[k] = Math.min(255, t.r * 255 * f); d[k + 1] = Math.min(255, t.g * 255 * f); d[k + 2] = Math.min(255, t.b * 255 * f); }
    g.putImageData(im, i * cw, 0); });
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.flipY = false; tx.magFilter = THREE.NearestFilter; tx.minFilter = THREE.LinearFilter; tx.generateMipmaps = false; return tx;
}
function applyColors(o, name, colors) {
  if (!colors || !Object.values(colors).some(Boolean)) return;
  const tx = tintedCells(name, colors); if (!tx) return; const P = partCells(name), n = P.cells.length; let mi = 0;
  o.traverse(m => { if (!m.isMesh || !m.geometry.attributes.uv) return; const vc = P.vcell[mi++]; if (!vc) return; const g = m.geometry.clone(), uv = g.attributes.uv.clone();
    for (let i = 0; i < uv.count; i++) { const fu = uv.getX(i) * 48 - Math.min(47, Math.floor(uv.getX(i) * 48)), fv = uv.getY(i) * 6 - Math.min(5, Math.floor(uv.getY(i) * 6)); uv.setXY(i, (vc[i] + Math.min(0.98, Math.max(0.02, fu))) / n, Math.min(0.98, Math.max(0.02, fv))); }
    g.setAttribute('uv', uv); m.geometry = g; m.material = [].concat(m.material).map(mm => { const c = mm.clone(); c.map = tx; return c; }); if (m.material.length === 1) m.material = m.material[0]; });
}
function setPlayerModel(name, colors) {
  if (!skinned[name] || !player.ch) return;
  const pos = player.ch.o.position.clone(), rot = player.ch.o.rotation.y, old = player.ch;
  const wasVis = old.o.visible; old.o.parent && old.o.parent.remove(old.o); const i = mixers.indexOf(old.mixer); if (i >= 0) mixers.splice(i, 1);
  player.ch = makeChar(name); player.modelName = name; applyColors(player.ch.o, name, colors); player.ch.o.position.copy(pos); player.ch.o.rotation.y = rot; player.ch.o.visible = wasVis; player.actions = {}; player.cur = null;
  for (const k of ['Idle_A-loop', 'Walk_A-loop', 'Runing_A-loop', 'Jump_B_InAir-loop']) if (clips[k]) player.actions[k] = player.ch.mixer.clipAction(clips[k]);
  setAnim('Idle_A-loop', 0); player.ch.bones = null; updateCarry();
}
const CHAR_THUMB = {};
function charThumb(name, colors, size = 128) {
  const key = name + JSON.stringify(colors || {}) + size; if (CHAR_THUMB[key]) return CHAR_THUMB[key];
  ensureThumb(); if (thumbRT.width !== size) thumbRT.setSize(size, size);
  const o = SkeletonUtils.clone(skinned[name]); applyColors(o, name, colors); thumbScene.add(o);
  if (clips['Idle_A-loop']) { const mx = new THREE.AnimationMixer(o); mx.clipAction(clips['Idle_A-loop']).play(); mx.update(0.3); }
  o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), h = b.max.y - b.min.y || 1.6;
  thumbCam.position.set(c.x + h * 0.5, c.y + h * 0.3, c.z + h * 2.3); thumbCam.lookAt(c.x, c.y, c.z); thumbCam.near = 0.05; thumbCam.far = 50; thumbCam.updateProjectionMatrix();
  const prev = renderer.getRenderTarget(); renderer.setRenderTarget(thumbRT); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(thumbScene, thumbCam);
  const px = new Uint8Array(size * size * 4); renderer.readRenderTargetPixels(thumbRT, 0, 0, size, size, px); renderer.setRenderTarget(prev); thumbScene.remove(o);
  const cv = document.createElement('canvas'); cv.width = cv.height = size; const g = cv.getContext('2d'), im = g.createImageData(size, size);
  for (let y = 0; y < size; y++) im.data.set(px.subarray((size - 1 - y) * size * 4, (size - y) * size * 4), y * size * 4); g.putImageData(im, 0, 0);
  return CHAR_THUMB[key] = cv.toDataURL();
}
let setReturn = 'scrMenu';
function showScr(id) {
  document.querySelectorAll('#start .scr').forEach(s => s.classList.toggle('on', s.id === id));
  if (id === 'scrBody') fillBody(); if (id === 'scrStyle') fillStyle(); if (id === 'scrSet') fillKeys(); if (id === 'scrMenu') menuWho();
}
function menuWho() { const w = document.getElementById('menuWho'); if (w) w.textContent = (CHAR ? '🧍 ' + (CHAR.name || 'Joueur') : '') + (sbUser ? ' · ☁️ ' + sbUser.email : ' · 💾 sauvegarde locale'); }
const whenWorld = (scr, fn) => { const p = document.querySelector('#' + scr + ' .wait'); if (WORLD_READY) { if (p) p.textContent = LATE_CHARS === 'done' ? '' : '⏳ D’autres styles arrivent en arrière-plan…'; return fn(); } if (p) p.textContent = '⏳ Les personnages arrivent… (' + Math.round(LOADP) + ' %)'; setTimeout(() => { if (document.getElementById(scr).classList.contains('on')) whenWorld(scr, fn); }, 1000); };
function fillBody() {
  const grid = document.getElementById('bodyGrid'); grid.innerHTML = '';
  whenWorld('scrBody', () => {
    const G = charGroups(); grid.innerHTML = '';
    for (const a of Object.keys(G).sort((x, y) => (+x || 99) - (+y || 99))) { if (sexOf(a) !== DRAFT.sex) continue;
      const first = G[a][Object.keys(G[a]).sort((x, y) => x - y)[0]].sort()[0], d = document.createElement('div'); d.innerHTML = '<img src="' + charThumb(first) + '">'; d.className = DRAFT.body === a ? 'sel' : '';
      d.onclick = () => { grid.querySelectorAll('div').forEach(q => q.classList.remove('sel')); d.classList.add('sel'); if (DRAFT.body !== a) { DRAFT.body = a; DRAFT.model = null; } }; grid.append(d); }
    if (!DRAFT.body || sexOf(DRAFT.body) !== DRAFT.sex) grid.firstChild && grid.firstChild.click();
  });
}
function fillStyle() {
  whenWorld('scrStyle', () => {
    const G = charGroups()[DRAFT.body] || {}, grid = document.getElementById('styleGrid'); grid.innerHTML = '';
    const models = Object.keys(G).sort((x, y) => x - y).flatMap(b => G[b].sort((x, y) => +x.split('_')[3] - +y.split('_')[3]));
    if (!DRAFT.model || !models.includes(DRAFT.model)) DRAFT.model = models[0];
    for (const n of models) { const d = document.createElement('div'); d.innerHTML = '<img src="' + charThumb(n, null, 96) + '">'; d.className = n === DRAFT.model ? 'sel' : ''; d.onclick = () => { grid.querySelectorAll('div').forEach(q => q.classList.remove('sel')); d.classList.add('sel'); DRAFT.model = n; prev(); }; grid.append(d); }
    const pals = document.getElementById('pals'); pals.innerHTML = ''; DRAFT.colors = DRAFT.colors || {};
    for (const [part, list] of Object.entries(PAL)) {
      const row = document.createElement('div'); row.className = 'pal'; row.innerHTML = '<b>' + PAL_N[part] + '</b>';
      for (const hex of [null, ...list]) { const s = document.createElement('span'); if (hex) s.style.background = hex; else { s.className = 'no'; s.title = 'couleur d’origine'; } if ((DRAFT.colors[part] || null) === hex) s.classList.add('sel');
        s.onclick = () => { row.querySelectorAll('span').forEach(q => q.classList.remove('sel')); s.classList.add('sel'); DRAFT.colors[part] = hex; prev(); }; row.append(s); }
      pals.append(row);
    }
    prev();
  });
  function prev() { document.getElementById('charPrev').src = charThumb(DRAFT.model, DRAFT.colors, 256); }
}
function fillKeys() {
  const L2 = document.getElementById('keyList'); L2.innerHTML = '';
  for (const [id, lab, def] of KEYACT) {
    const b = document.createElement('button'); b.textContent = keyLabel(KEYMAP[id] || def);
    b.onclick = () => { b.classList.add('wait'); b.textContent = '…'; const h = (e) => { e.preventDefault(); e.stopImmediatePropagation(); removeEventListener('keydown', h, true); if (e.code !== 'Escape') { KEYMAP[id] = e.code; localStorage.setItem('cc_keys', JSON.stringify(KEYMAP)); } fillKeys(); }; addEventListener('keydown', h, true); };
    L2.append(Object.assign(document.createElement('span'), { textContent: lab }), b);
  }
}
function goFull() { if (!MOBILE) return; const el = document.documentElement; try { const p = (el.requestFullscreen || el.webkitRequestFullscreen || (() => null)).call(el); const lock = () => { try { screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape').catch(() => {}); } catch (e) {} }; if (p && p.then) p.then(lock).catch(lock); else lock(); } catch (e) {} }
let PLAY_FREE;
function playFlow(free) { goFull(); if (!CHAR && !free) { PLAY_FREE = free; DRAFT = DRAFT || { sex: 'h', colors: {} }; showScr('scrSex'); return; } goLoad(free); }
const TIPS = ['Astuce : le téléphone (bouton jaune) contient la carte, le GPS et le taxi', 'Astuce : gare-toi dans une place ou un parking, sinon c’est la fourrière', 'Astuce : E pour entrer dans les bâtiments et parler aux guichets', 'Astuce : mange, bois et dors pour garder ta santé'];
function goLoad(free) { showScr('scrLoad'); document.body.classList.add('loading'); document.getElementById('loadTip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)]; setTimeout(() => launch(free), WORLD_READY ? 900 : 0); }
function launch(free) {
  if (!WORLD_READY) { const t = document.getElementById('ldTxt'); if (t) t.textContent = '⏳ Encore un instant, la ville finit de charger… ' + Math.round(LOADP) + ' %'; LAUNCH_WAIT = free; return; }
  if (READY_ALL && !READY_ALL.done) { READY_ALL.then(() => { document.body.classList.remove('loading'); window.startGame(free); }); return; } /* still preparing: starts as soon as everything is ready */
  document.body.classList.remove('loading'); window.startGame(free);
}
let LAUNCH_WAIT = undefined;
function initMenuEarly() {
  if (SHOT) { document.getElementById('start').style.display = 'none'; document.body.classList.remove('menu'); return; }
  document.querySelectorAll('#start [data-go]').forEach(b => b.onclick = () => showScr(b.dataset.go));
  document.querySelectorAll('#start [data-tab]').forEach(b => b.onclick = () => { document.querySelectorAll('#start [data-tab]').forEach(q => q.classList.toggle('on', q === b)); document.querySelectorAll('#start .tab').forEach(t => t.style.display = t.id === b.dataset.tab ? 'block' : 'none'); });
  // title: ⬇️ Télécharger (first time, the whole game into the device) → ▶ Jouer → first time: account, then identity, body, style → 🚀 Lancer
  const tg = document.getElementById('titleGo'), dlDone = () => { try { return localStorage.getItem(DL_KEY) === '1'; } catch (e) { return false; } };
  const setTitle = () => { const ok = dlDone(); tg.textContent = ok ? 'Jouer' : 'Télécharger'; document.getElementById('titleSub').textContent = ''; };
  setTitle(); tg.onclick = async () => { if (!dlDone()) { tg.disabled = true; tg.textContent = 'Téléchargement 0 %'; await downloadAll(); tg.disabled = false; setTitle(); return; } goFull(); showScr(CHAR ? 'scrMenu' : 'scrAcc'); };
  if (/iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) { const h = document.getElementById('iosHint'); }
  document.getElementById('accNext').onclick = () => { if (CHAR) showScr('scrMenu'); else { DRAFT = { sex: 'h', colors: {} }; syncSex(); showScr('scrSex'); } }; // first time: straight to the character
  document.querySelectorAll('.sexb').forEach(b => b.onclick = () => { document.querySelectorAll('.sexb').forEach(q => q.classList.toggle('sel', q === b)); DRAFT.sex = b.dataset.sex; });
  document.querySelector('#scrMenu [data-go="scrSex"]').onclick = () => { DRAFT = JSON.parse(JSON.stringify(CHAR || {})); showScr('scrSex'); syncSex(); };
  const syncSex = () => { DRAFT = DRAFT || { sex: 'h', colors: {} }; document.querySelectorAll('.sexb').forEach(q => q.classList.toggle('sel', q.dataset.sex === DRAFT.sex)); document.getElementById('charName').value = DRAFT.name || ''; };
  DRAFT = CHAR ? JSON.parse(JSON.stringify(CHAR)) : { sex: 'h', colors: {} }; syncSex();
  document.getElementById('sexOk').onclick = () => { DRAFT.name = document.getElementById('charName').value.trim() || (DRAFT.sex === 'f' ? 'Joueuse' : 'Joueur'); showScr('scrBody'); };
  document.getElementById('bodyOk').onclick = () => { if (DRAFT.body) showScr('scrStyle'); };
  document.getElementById('styleOk').onclick = () => {
    if (!DRAFT.model) return; const first = !CHAR; CHAR = JSON.parse(JSON.stringify(DRAFT)); localStorage.setItem('cc_char', JSON.stringify(CHAR));
    if (WORLD_READY) setPlayerModel(CHAR.model, CHAR.colors);
    if (PLAY_FREE !== undefined || first) { const f = !!PLAY_FREE; PLAY_FREE = undefined; goLoad(f); } else showScr('scrMenu');
  };
  document.getElementById('btnSet').onclick = () => { setReturn = 'scrMenu'; showScr('scrSet'); };
  document.getElementById('setBack').onclick = () => { if (setReturn === 'pause') { document.getElementById('start').style.display = 'none'; document.getElementById('pause').classList.add('on'); window.PAUSED = true; } else showScr(setReturn); };
  document.getElementById('keyReset').onclick = () => { KEYMAP = {}; localStorage.removeItem('cc_keys'); fillKeys(); };
  const vol = document.getElementById('volAll'); vol.value = localStorage.getItem('cc_vol') || 80; vol.oninput = () => localStorage.setItem('cc_vol', vol.value);
  document.querySelector('#scrMenu .btn.go').onclick = () => playFlow(false);
  document.querySelector('#scrMenu [onclick="startGame(true)"]').onclick = () => playFlow(true);
  document.getElementById('btnOnline').onclick = () => {
    if (!sbUser) { showScr('scrAcc'); document.getElementById('accStatus').textContent = 'Connecte-toi (ou crée un compte) pour jouer en ligne'; return; }
    playFlow(false); setTimeout(() => game.on && banner('🌐 En ligne : ta partie est synchronisée sur ton compte', 3000), 500);
  };
  document.getElementById('btnQuit').onclick = () => { if (game.started) saveGame(true); try { window.close(); } catch (e) {} document.getElementById('menuWho').textContent = '💾 Partie sauvegardée — tu peux fermer cet onglet.'; };
  document.getElementById('pResume').onclick = () => { document.getElementById('pause').classList.remove('on'); window.PAUSED = false; };
  document.getElementById('pSave').onclick = () => { saveGame(); banner('💾 Partie sauvegardée', 1400); };
  document.getElementById('pSet').onclick = () => { document.getElementById('pause').classList.remove('on'); setReturn = 'pause'; document.getElementById('start').style.display = 'flex'; showScr('scrSet'); };
  document.getElementById('pMenu').onclick = () => { saveGame(true); document.getElementById('pause').classList.remove('on'); window.PAUSED = false; game.on = false; document.getElementById('hud').style.display = 'none'; document.getElementById('start').style.display = 'flex'; document.body.classList.add('menu'); showScr('scrMenu'); };
  const fpsOn = (v) => { document.getElementById('fps').style.display = v ? 'block' : 'none'; document.getElementById('fpsChk').checked = v; localStorage.setItem('cc_fps', v ? '1' : ''); };
  fpsOn(!!localStorage.getItem('cc_fps'));
  document.getElementById('fpsChk').onchange = (e) => fpsOn(e.target.checked);
  document.getElementById('hbFps').onclick = () => fpsOn(document.getElementById('fps').style.display === 'none');
  document.getElementById('hbSet').onclick = () => togglePause();
  const rs = document.getElementById('resSel'); rs.value = localStorage.getItem('cc_res') || 'auto'; rs.onchange = () => localStorage.setItem('cc_res', rs.value);
  const qs = document.getElementById('qualSel'); if (qs) qs.value = QAUTO ? 'auto' : QUAL;
  loadProgress(1);
}
// the 230 extra character variants come in a second pack, after the city is open (all of them are used: pedestrians, customers, the character editor)
let LATE_CHARS = 'wait';
async function loadLateChars() {
  if (LATE_CHARS !== 'wait') return; LATE_CHARS = 'loading';
  try { const M = await (await fetch(BASE + 'mcpack.json?' + ASSET_V)).json(); const bufs = []; for (const p of M.parts) bufs.push(new Uint8Array(await fetchPackBuf(p))); const all = new Uint8Array(bufs.reduce((s, b) => s + b.length, 0)); let o = 0; for (const b of bufs) { all.set(b, o); o += b.length; }
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); let n = 0;
    for (const [name, [off, len]] of Object.entries(M.index)) { if (skinned[name]) continue; try { const g = await loader.parseAsync(all.buffer.slice(off, off + len), ''); g.scene.traverse(o2 => { if (o2.isMesh) { o2.material = sharedMat(o2.material); o2.castShadow = true; o2.frustumCulled = false; } }); skinned[name] = g.scene; n++; } catch (e) { console.warn('late char', name, e); } if (n % 10 === 0) await new Promise(r => setTimeout(r, 0)); /* never freezes the game */ }
    LATE_CHARS = 'done'; console.log('LATECHARS ' + n + ' total skinned=' + Object.keys(skinned).length);
    if (CHAR && CHAR.model && skinned[CHAR.model] && player.ch && player.modelName !== CHAR.model) setPlayerModel(CHAR.model, CHAR.colors);
    if (document.getElementById('scrStyle') && document.getElementById('scrStyle').classList.contains('on')) fillStyle(); if (document.getElementById('scrBody') && document.getElementById('scrBody').classList.contains('on')) fillBody();
  } catch (e) { LATE_CHARS = 'wait'; console.warn('late chars', e); setTimeout(loadLateChars, 15000); }
}
// objects placed after the city was built (airport pack, loaded once the game is open): one InstancedMesh per part, like the instanced props
function buildLateInstances() { let n = 0;
  for (const b of buckets.values()) { if (b.merged || b.meshes || !b.mats.length || !proto[b.name]) continue;
    for (const part of proto[b.name].parts) { const im = new THREE.InstancedMesh(part.geo, part.mat, b.mats.length); (b.meshes || (b.meshes = [])).push(im);
      for (let i = 0; i < b.mats.length; i++) { _m.multiplyMatrices(b.mats[i], part.mtx); im.setMatrixAt(i, _m); } im.castShadow = QUAL !== 'bas'; im.receiveShadow = true; im.computeBoundingSphere(); scene.add(im); n++; } }
  return n; }
let AP_STATE = 'wait';
async function loadLateAirport() { if (AP_STATE !== 'wait') return; AP_STATE = 'loading';
  try { await loadAirportPack(); const fns = AP_LATE.splice(0); for (const f of fns) f(); const n = buildLateInstances(); AP_STATE = 'done'; console.log('LATEAIRPORT fns=' + fns.length + ' meshes=' + n); }
  catch (e) { AP_STATE = 'wait'; console.warn('late airport', e); setTimeout(loadLateAirport, 15000); } }
// everything is loaded and prepared BEFORE the game starts (no download, build or shader compile while playing):
// the second character pack, the airport pack, every city chunk around the spawn, and all shaders compiled once
async function preloadAll() { const st = (p, t) => { try { loadProgress(p, t); } catch (e) {} };
  st(93, 'Chargement des personnages'); await loadLateChars().catch(() => {});
  st(95, 'Chargement des aéroports'); await loadLateAirport().catch(() => {});
  st(97, 'Préparation de la ville'); { const p = player.pos; let n = 0; for (const L of LAZY) { if (L.me) continue; const d = Math.hypot(L.sph.center.x - p.x, L.sph.center.z - p.z) - L.sph.radius; if (d > (MOBILE ? 60 : (QS.view || 400) + 40)) continue; /* phones: only what is around the spawn (memory) */ const g = mergeStatic(L.items); const me = new THREE.Mesh(g, L.mat); for (const it of L.items) if (it.hk && HIDDEN.has(it.hk)) zeroRange(me, it.vo, it.vc); if (L.small) me.userData.small = 1; me.castShadow = L.cast; me.receiveShadow = true; me.matrixAutoUpdate = false; me.updateMatrix(); scene.add(me); L.me = me; L.n = g.attributes.position.count; lazyMem += L.n; if (++n % 12 === 0) await new Promise(r => setTimeout(r, 0)); } lazyAt = [p.x, p.z]; }
  st(99, 'Préparation des effets'); try { await (renderer.compileAsync ? renderer.compileAsync(scene, camera) : Promise.resolve(renderer.compile(scene, camera))); } catch (e) {} }
function onWorldReady() { setTimeout(() => { try { placeAdBoards(); placeWallAds(); logoNpcVans(); } catch (e) { console.warn('ads', e); } }, 2500); setTimeout(() => { const co = myCompany(); if (co && co.logo) applyLogo(co); }, 2000); // saved logo back on the billboards after a reload
  prof('ready'); if (REC) { const all = Object.keys(INDEX || {}); const used = all.filter(n => REC.has(n) || /^(Character_|Characters_1_Animations|PoliceMan)/.test(n)); console.log('RECN ' + used.length + ' / ' + all.length); for (let i = 0; i < used.length; i += 80) console.log('RECL ' + used.slice(i, i + 80).join(' ')); window.RECLIST = used; } WORLD_READY = true; loadProgress(100, 'Ville prête'); const ld = document.getElementById('ld'); if (ld) setTimeout(() => ld.classList.add('done'), 800);
  if (CHAR && CHAR.model) setPlayerModel(skinned[CHAR.model] ? CHAR.model : (Object.keys(skinned).find(n => n.startsWith(CHAR.model.split('_').slice(0, 3).join('_') + '_')) || CHAR.model), CHAR.colors); // saved style not here yet: same body/outfit family until the second pack arrives
  READY_ALL = SHOT && !Q.get('preload') ? Promise.resolve() : preloadAll(); prof('preload-start'); READY_ALL.then(() => { prof('preload-done'); console.log('PRELOADMEM ' + (lazyMem / 1e6).toFixed(2) + 'M verts ~' + (lazyMem * 32 / 1e6).toFixed(0) + 'MB'); console.log('PRELOAD built=' + LAZY.filter(L => L.me).length + '/' + LAZY.length + ' skinned=' + Object.keys(skinned).length + ' ap=' + AP_STATE); }); READY_ALL.then(() => { READY_ALL.done = true; });
  if (LAUNCH_WAIT !== undefined) { const f = LAUNCH_WAIT; LAUNCH_WAIT = undefined; READY_ALL.then(() => setTimeout(() => { document.body.classList.remove('loading'); window.startGame(f); }, 300)); }
}
window.player_dbg = () => ({ ipd: ipackDone, ipf: IPFAST, ent: entering, ipr: !!ipackReady, ipn: window.__ipn || 0, pos: player.pos.toArray().map(v => +v.toFixed(1)), cam: camera.position.toArray().map(v => +v.toFixed(1)), yaw: cam.yaw, pitch: cam.pitch, dist: cam.dist, free: game.freeCam, inside: !!inside, dpr: renderer.getPixelRatio() });
function togglePause() { const p = document.getElementById('pause'); const on = !p.classList.contains('on'); p.classList.toggle('on', on); window.PAUSED = on; if (on) { keys.clear(); if (document.pointerLockElement) document.exitPointerLock(); } }
// ---- job building block (placed on a city block)
const jobLots = [];
function blockJob(cx, cz, bi, bj, kind) {
  const def = JB[kind]; jobLots.push({ cx, cz });
  blockBase(cx, cz, { interior: 'StreetTile_1_A_1' });
  const excl = busExcl(bi, bj);
  const lanes = kind === 'gas' ? [-12, 12] : [0];
  excl.S = (excl.S || []).concat(lanes.map(t => [t - 4.2, t + 4.2]));
  if (kind !== 'gas' && kind !== 'garage') driveway(cx, cz, 'S', 0, 10);
  else for (const t of lanes) put('ParkingRoad_A_5', cx + t, SW - 0.3, cz + 20, 0);
  sidewalkProps(cx, cz, bi, bj, { excl, noBays: true });
  const nm = proto[def.model] ? def.model : pickP(/^Building_1_1_/);
  let f = footprint(nm, 0);
  if ((f.maxx - f.minx) > 40 || (f.maxz - f.minz) > 26) f = footprint(nm, Math.PI / 2);
  const rot = (footprint(nm, 0).maxx - footprint(nm, 0).minx) > 40 || (footprint(nm, 0).maxz - footprint(nm, 0).minz) > 26 ? Math.PI / 2 : 0;
  const w = f.maxx - f.minx, d = f.maxz - f.minz, x0 = cx - w / 2, z0 = cz - 20;
  const KIT = !!(def.gas && proto.GS_Pump_Modern_Double);
  if (def.twin) { // fire station: two identical buildings side by side in a fenced yard with a barrier
    put._raw = true; for (const s of [-1, 1]) { const xs = s < 0 ? cx - 0.6 - w : cx + 0.6; putAt(nm, xs, z0, SW, rot); placed.push({ nm, x0: xs, z0, x1: xs + w, z1: z0 + d }); } put._raw = false;
    const fence = proto.Fence_1_A_1 ? 'Fence_1_A_1' : null; if (fence) { const fl = Math.max(1, footprint(fence, 0).maxx - footprint(fence, 0).minx);
      for (let x = -19.5; x < 19.5; x += fl) { if (Math.abs(x + fl / 2) > 5) put(fence, cx + x + fl / 2, SW, cz + 19.4, 0); }
      for (let z = z0 + d; z < cz + 19; z += fl) for (const s of [-1, 1]) put(fence, cx + s * 19.6, SW, z + fl / 2, Math.PI / 2); }
    const bar = Object.keys(proto).find(n => /^(Barrier|ParkingBarrier|Boom)/i.test(n)); if (bar) put(bar, cx, SW, cz + 19.4, 0);
  } else if (!KIT) { putAt(nm, x0, z0, SW, rot); placed.push({ nm, x0, z0, x1: x0 + w, z1: z0 + d }); }
  // forecourt asphalt
  const fz0 = z0 + d + 0.5, fz1 = cz + 20;
  if ((kind === 'gas' || kind === 'garage')) { /* forecourt made of pack tiles below */ }
  else if (fz1 - fz0 > 2) flat(40, fz1 - fz0, cx, SW + 0.015, (fz0 + fz1) / 2);
  const sp = KIT ? textPlaque(def.label, def.color, 4) : groundSign(def.label, def.color, cx - 9, cz + 19.2, 0); if (KIT) sp.visible = false;
  // service vehicles parked in the forecourt
  if (def.veh) def.veh.forEach((v, i) => {
    const x = cx - 14 + i * 4.5, z = Math.min(fz1 - 3, fz0 + 3.5);
    const vv = proto[v] ? v : v.replace(/^C_/, ''); const obj = v === 'FIRE' ? makeFireTruck() : (proto[vv] ? makeObject(vv) : null);
    if (!obj) return;
    obj.position.set(x, SW + 0.24, z); obj.rotation.y = Math.PI; scene.add(obj);
    parkedPlayerCars.push({ obj, speed: 0, kind: v === 'FIRE' ? 'fire' : v });
  });
  if (kind === 'warehouse') privateYard(cx, cz, 0, () => !!((L.comptoir && L.comptoir.rented) || L.resM), 'Comptoir général');
  if (kind === 'warehouse') for (let k = 0; k < 10; k++) { const n = pickP(/^K_(Containers|Pallet|Parts|Fuel)/); if (n) put(n, cx + rr(6, 18), SW, cz + rr(fz0 - cz + 1, 18), rr(0, 6), 1.6); }
  if (kind === 'gas') {
    if (!KIT) for (let x = -16; x <= 16; x += 8) for (const z of [4, 12]) put('ParkingRoad_A_5', cx + x, SW - 0.3, cz + z, 0);
    const pumps = [new THREE.Vector3(cx - 4.5, SW, cz + 7), new THREE.Vector3(cx + 4.5, SW, cz + 7)];
    for (const p of pumps) { const r = stopRing(0xf9a825); r.position.copy(p); pumpSpots.push(p); }
    for (let k = 0; k < 2; k++) stationVisitors.push({ cx, cz, pump: pumps[k], t: k * 14, car: null });
    if (KIT) { const g = buildGasStation(cx, cz); registerDoor(g.door[0], g.door[1], 0, 1); const dd = doors[doors.length - 1]; dd.service = 'station'; dd.type = 'service'; }
    else if (proto.X_Station) { putAt('X_Station', cx + 9, cz - 20, SW, 0); const f = footprint('X_Station', 0); placed.push({ nm: 'X_Station', x0: cx + 9, z0: cz - 20, x1: cx + 9 + f.maxx - f.minx, z1: cz - 20 + f.maxz - f.minz }); registerDoor(cx + 9 + (f.maxx - f.minx) / 2, cz - 20 + (f.maxz - f.minz) + 0.7, 0, 1); const d = doors[doors.length - 1]; d.service = 'station'; d.type = 'service'; } return; }
  if (kind === 'garage') {
    const bays = [];
    for (let x = -16; x <= 16; x += 8) for (const [z, r] of [[4, Math.PI], [12, 0]]) {
      put('ParkingRoad_A_3', cx + x, SW - 0.39, cz + z, r);
      const dir = r === 0 ? -1 : 1; for (const dz of [-1.5, 1.5]) bays.push([cx + x + 0.8 * -dir, cz + z + dz, dir > 0 ? Math.PI / 2 : -Math.PI / 2]);
    }
    const free = bays.splice(4, 1)[0];
    for (const [x, z, r] of bays) if (chance(0.7)) parkCar(pick(CARS), x, z, r);
    const ring = stopRing(0x90caf9); ring.position.set(free[0], SW, free[1]); repairSpots.push(ring.position.clone());
    // workshop props of the user's 'Other' pack: tyre stacks, wrench sign, jerrycans, spare tyres
    { const TW = Object.keys(proto).filter(n => /^TireWall_/.test(n)), FW = Object.keys(proto).filter(n => /^FlatWrenchSign_2_/.test(n));
      if (TW.length) { put(TW[0], cx - 19, SW, cz + 17, 0); put(TW[TW.length - 1], cx - 19, SW, cz + 9, 0); }
      if (FW.length) put(FW[(cx | 0) % FW.length], cx - 21.5, SW, cz + 2, 0); for (let k = 0; k < 4; k++) { if (proto.Tire) put('Tire', cx - 17 + rr(-0.6, 0.6), SW + k * 0.27, cz + 19.5, rr(0, 6)); if (proto.Carnister && k < 3) put('Carnister', cx + 12 + k * 0.5, SW, cz + 18.6, 0); } }
    put('ForkLift', cx + 14, SW, cz + 14, 1); for (const [n, dx] of [['T_anvil', 9], ['T_bucket_metal', 10], ['T_grindstone', 11.5]]) if (proto[n]) put(n, cx + dx, SW, cz + 17.5, 0, 1.6); for (let k = 0; k < 6; k++) { const n = pickP(/^K_(Parts|Fuel)/); if (n) put(n, cx + rr(8, 18), SW, cz + rr(10, 18), rr(0, 6), 1.4); } }
  // interaction spot in front of the main door
  const pos = new THREE.Vector3(cx + 8, SW, Math.min(fz1 - 1.5, z0 + d + 2));
  if (def.gas) return;
  const mk = makeMarker(def.job ? JOBS[def.job].color : (def.garage ? 0x90caf9 : 0xffb74d), 6); mk.position.copy(pos);
  jobSpots.push({ kind, def, pos, sprite: sp, mk, cx, cz });
}
// fire engines from the vehicle pack (Emergency_001 ladder truck, Emergency_006 pumper), loaded on demand into the returned group
let fireN = 0;
function makeFireTruck() {
  const g = new THREE.Group(); g.userData.fire = true; g.userData.name = 'FireTruck';
  const n = (fireN++ % 2) ? 'Emergency_006' : 'Emergency_001';
  loadVeh(n).then(() => { if (proto['V_' + n]) { const o = makeObject('V_' + n); g.add(o); } });
  return g;
}

// ---- farm & quarry outside the grid
const plots = [], nodes = [], sheep = [];
function buildFarm() {
  const zc = HALF + 62, xc = -40;
  const ground = flat(150, 90, xc + 20, 0.02, zc, new THREE.MeshStandardMaterial({ color: 0x9ccc65, roughness: 1 }));
  const sp = groundSign('🌾 Ferme', '#558b2f', xc - 30, zc - 44, Math.PI, 0.02);
  // farmhouse + barn-like shed + hay
  const house = pickP(/^Building_1_[23]_/) || 'Building_1_1_A'; putAt(house, xc - 48, zc - 40, 0, 0); { const f = footprint(house, 0); placed.push({ nm: house, x0: xc - 48, z0: zc - 40, x1: xc - 48 + f.maxx - f.minx, z1: zc - 40 + f.maxz - f.minz }); }
  for (let k = 0; k < 10; k++) put(pick(['N_Hay_1_A', 'N_Hay_2_A', 'N_Hay_1_C'].filter(n => proto[n])), xc - 40 + rr(-6, 10), 0, zc + rr(-5, 30), rr(0, 6));
  // 8 plots (5.2 x 13.4 each)
  for (let k = 0; k < 8; k++) {
    const x = xc - 10 + (k % 4) * 8, z = zc - 22 + Math.floor(k / 4) * 20;
    const pl = { x, z, state: 'vide', t: 0, objs: [] };
    plots.push(pl); setPlot(pl);
  }
  // fences around + sheep
  for (let x = xc - 55; x <= xc + 95; x += 4) { put('Fence_1_A_3', x, 0, zc - 45, Math.PI / 2); put('Fence_1_A_3', x, 0, zc + 45, Math.PI / 2); }
  for (let k = 0; k < 8; k++) if (proto.N_Sheep) { const o = makeObject('N_Sheep'); o.position.set(xc + 55 + rr(-15, 15), 0, zc + rr(-25, 25)); scene.add(o); sheep.push({ o, a: rr(0, 6), t: rr(0, 4) }); }
  // market stand to sell vegetables
  const mpos = new THREE.Vector3(xc - 25, 0, zc - 20);
  if (proto.MarketSign_1_A) put('MarketSign_1_A', mpos.x, 0, mpos.z - 2.5, 0);
  if (proto.K_Food_Crate_Large_Apples) put('K_Food_Crate_Large_Apples', mpos.x + 2, 0, mpos.z - 2, 0, 1.6);
  const mk = makeMarker(JOBS.fermier.color, 6); mk.position.copy(mpos);
  jobSpots.push({ kind: 'farm', def: { label: '🌾 Ferme', job: 'fermier' }, pos: mpos, mk, sprite: sp });
}
function setPlot(pl) {
  for (const o of pl.objs) scene.remove(o); pl.objs = [];
  const add = (n, x, z, r = 0, y = 0) => { if (!proto[n]) return; const o = makeObject(n); o.position.set(x, y, z); o.rotation.y = r; scene.add(o); pl.objs.push(o); };
  if (pl.state === 'mur') add('N_Field_1_2_A', pl.x, pl.z);
  else add('N_Field_1_1_A', pl.x, pl.z);
  if (pl.state === 'seme' || pl.state === 'pousse') for (let k = 0; k < 10; k++) add(pl.state === 'pousse' ? 'N_Lettuce_A' : 'N_Carrot_A', pl.x + rr(-1.8, 1.8), pl.z + rr(-5.5, 5.5), rr(0, 6), 0.25);
}
function buildQuarry() {
  const zc = -HALF - 62, xc = 30;
  flat(170, 90, xc, 0.02, zc, new THREE.MeshStandardMaterial({ color: 0xbcaaa4, roughness: 1 }));
  if (proto.C_Quarry) { const o = makeObject('C_Quarry'); o.position.set(xc - 70, 0.24, zc + 30); o.rotation.y = 1; scene.add(o); parkedPlayerCars.push({ obj: o, speed: 0 }); }
  if (proto.C_Truck) { const o = makeObject('C_Truck'); o.position.set(xc - 62, 0.24, zc + 30); o.rotation.y = 1; scene.add(o); parkedPlayerCars.push({ obj: o, speed: 0 }); }
  const sp = groundSign('⛏️ Carrière & forêt', '#546e7a', xc - 60, zc + 44, 0, 0.02);
  const kinds = [
    ['pierre', /^N_Rock_/, 30, 1.6], ['pierre', /^K_Stone_Chunks/, 8, 2.2], ['cuivre', /^K_Copper_Nugget/, 8, 3], ['fer', /^K_Iron_Nugget/, 8, 3],
    ['argent', /^K_Silver_Nugget/, 5, 3], ['or', /^K_Gold_Nugget/, 4, 3], ['gemme', /^K_Gem_Large/, 3, 3], ['bois', /^N_(Conifer|Big|Poplar)/, 24, 1.3],
  ];
  for (const [res, re, n, sc] of kinds) for (let k = 0; k < n; k++) {
    const name = pickP(re); if (!name) continue;
    const pos = new THREE.Vector3(xc + rr(-78, 78), 0, zc + rr(-40, 40));
    if (res === 'bois' && pos.x < xc + 20) pos.x += 60;
    const o = makeObject(name); o.position.copy(pos); o.rotation.y = rr(0, 6); o.scale.setScalar(sc); scene.add(o);
    nodes.push({ res, pos, o, alive: true, t: 0, sc });
    if (res === 'bois' || res === 'pierre') addCol(pos.x - 0.6, pos.z - 0.6, pos.x + 0.6, pos.z + 0.6, 0);
  }
}

// ---- tasks
function sidewalkTarget(minD, maxD, from = player.pos) { return sidewalkPoint(minD, maxD, from); }
function nearestSpot(kind) { let b = null, bd = 1e18; for (const s of jobSpots) if (s.kind === kind) { const d = (s.pos.x - player.pos.x) ** 2 + (s.pos.z - player.pos.z) ** 2; if (d < bd) { bd = d; b = s; } } return b; }
// a call is offered, the player accepts or refuses (no forced chaining); unanswered = refused after 25 s
const OFFER_TXT = { pompier: '🔥 Incendie signalé', ambulancier: '🚑 Blessé à prendre en charge', taxi: '🚕 Client qui attend', livreur: '📦 Tournée de colis' };
function jobOffer() {
  if (!OFFER_TXT[J.job]) { J.cooldown = 1e9; return; }
  J.offer = { t: 25 }; let el = document.getElementById('joboffer');
  if (!el) { el = document.createElement('div'); el.id = 'joboffer'; document.body.append(el); }
  el.innerHTML = '<b></b><span>Accepter la mission ?</span><div><button class="y">✔ Accepter</button><button class="n">✖ Refuser</button></div>'; el.firstChild.textContent = OFFER_TXT[J.job];
  el.querySelector('.y').onclick = () => jobOfferAnswer(true); el.querySelector('.n').onclick = () => jobOfferAnswer(false); el.style.display = 'flex';
  phoneNotify('📟 Central', OFFER_TXT[J.job]);
}
function jobOfferAnswer(yes) {
  if (!J.offer) return; J.offer = null; const el = document.getElementById('joboffer'); if (el) el.style.display = 'none';
  if (!yes) { J.cooldown = rr(25, 45); banner('Mission refusée', 1000); return; }
  if (J.job === 'pompier') startFire(); else if (J.job === 'ambulancier') startPatient(); else if (J.job === 'taxi') startFare(); else if (J.job === 'livreur') startDeliveries();
}
function startFire() {
  const cands = doors.filter(d => Math.hypot(d.x - player.pos.x, d.z - player.pos.z) > 80 && Math.hypot(d.x - player.pos.x, d.z - player.pos.z) < 350);
  const d = cands.length ? pick(cands) : pick(doors);
  const g = new THREE.Group(); scene.add(g);
  const flames = [];
  const fm = [new THREE.MeshBasicMaterial({ color: 0xff6a00, transparent: true, opacity: 0.9, toneMapped: false }), new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.85, toneMapped: false })];
  for (let k = 0; k < 16; k++) {
    const c = new THREE.Mesh(new THREE.ConeGeometry(rr(0.5, 1.1), rr(1.8, 3.4), 7), fm[k % 2]);
    c.position.set(d.x - d.out[0] * 1.5 + (d.out[1] ? rr(-4, 4) : 0), SW + rr(0.8, 7), d.z - d.out[1] * 1.5 + (d.out[0] ? rr(-4, 4) : 0));
    g.add(c); flames.push({ c, base: c.position.y, ph: rr(0, 6) });
  }
  const smoke = [];
  const sm = new THREE.MeshStandardMaterial({ color: 0x555555, transparent: true, opacity: 0.6, roughness: 1, flatShading: true });
  for (let k = 0; k < 12; k++) { const s = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 0), sm); g.add(s); smoke.push({ s, t: k / 12 }); }
  const light = new THREE.PointLight(0xff7a1a, 30, 25); light.position.set(d.x, SW + 4, d.z); g.add(light);
  J.task = { type: 'fire', door: d, g, flames, smoke, pos: new THREE.Vector3(d.x + d.out[0] * 3, SW, d.z + d.out[1] * 3), hp: 100, t: 0, limit: 200, goal: 'Incendie signalé ! Prends le camion de pompiers' };
  banner('🚒 Incendie signalé !', 2000);
}
function startPatient() {
  const p = sidewalkTarget(80, 320);
  const ch = makeChar(pick(Object.keys(skinned)));
  ch.o.position.copy(p); const a = ch.mixer.clipAction(clips['Death_A'] || Object.values(clips)[0]); a.setLoop(THREE.LoopOnce); a.clampWhenFinished = true; a.play(); a.time = a.getClip().duration - 0.01;
  const hosp = nearestSpot('hospital');
  J.task = { type: 'patient', ch, pos: p, stage: 'pick', dest: hosp ? hosp.pos.clone() : p, t: 0, limit: 180, mk: makeMarker(0xffffff, 30), goal: 'Va chercher le blessé en ambulance' };
  J.task.mk.position.copy(p);
  banner('🚑 Urgence : blessé signalé', 2000);
}
function startFare() {
  const p = sidewalkTarget(30, 160), dest = sidewalkTarget(150, 450, p);
  const ch = makeChar(pick(Object.keys(skinned))); ch.o.position.copy(p); play(ch, 'Idle_B-loop');
  J.task = { type: 'fare', ch, pos: p, dest, stage: 'pick', t: 0, limit: 240, mk: makeMarker(0xffc21a, 30), goal: 'Va chercher le client' };
  J.task.mk.position.copy(p);
}
function startDeliveries() {
  const ds = []; const pool = doors.filter(d => Math.hypot(d.x - player.pos.x, d.z - player.pos.z) < 420);
  for (let k = 0; k < 4 && pool.length; k++) ds.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  J.task = { type: 'deliver', stage: 'load', list: ds, t: 0, limit: 400, mks: [], goal: 'Charge les colis au dépôt (E au marqueur, en véhicule)' };
}
function clearTask() {
  const t = J.task; if (!t) return;
  if (t.g) scene.remove(t.g);
  if (t.mk) scene.remove(t.mk);
  if (t.mks) t.mks.forEach(m => scene.remove(m));
  if (t.ch) { scene.remove(t.ch.o); const i = mixers.indexOf(t.ch.mixer); if (i >= 0) mixers.splice(i, 1); }
  J.task = null; J.cooldown = 4; if (J.offer) { J.offer = null; const el = document.getElementById('joboffer'); if (el) el.style.display = 'none'; }
}
function pay(n, why) { n = garnish(n); moneyTag(String(why).replace(/[:\s]+$/, '')); M.money += n; L.earned = (L.earned || 0) + Math.max(0, n); banner(why + ' +' + n + ' $', 2200); updateMissionHud(); }
function invCount() { return Object.values(J.inv).reduce((a, b) => a + b, 0); }

// ---- E key
function jobAction() {
  const car = player.inCar;
  if (deliveryAction()) return true;
  // job spots (take / quit job, sell, garage)
  for (const s of jobSpots) {
    if (Math.hypot(s.pos.x - player.pos.x, s.pos.z - player.pos.z) > (car ? 6 : 2.6)) continue;
    if (s.kind === 'dealer') { if (car) return false; VCAT.length ? dealerUI2(s.door) : dealerUI(s.door); return true; }
    if (s.def.sell) { if (car && s.kind !== 'warehouse') { sellAll(); return true; } if (car) return false; openMenu(s.kind === 'warehouse' ? '📦 Comptoir général de stockage' : s.def.label || '🏭', [...(s.kind === 'factory' ? (myFactory() && facSpots()[L.fac.i] === s ? [{ t: '🏭 Gestion de mon usine', fn: () => { closeMenu(); openFactory(); }, keep: false }] : (s.big ? [{ sep: '🏭 Usine générale de ' + s.owner + ' · propriété privée, pas à vendre' }] : factoryRows(facSpots().indexOf(s)))) : []), ...(s.kind === 'warehouse' ? comptoirRows() : []), { t: '💰 Vendre mes ressources (' + invCount() + ')', fn: () => sellAll() }, { t: '🏭 Travailler 25 s (+40 $)', fn: () => { closeMenu(); work(25, 40, s.kind === 'factory' ? 'Travail à l’usine' : 'Manutention'); }, keep: false }]); return true; }
    if (s.kind === 'farm' && J.job === 'fermier' && J.inv.legumes) { sellAll(['legumes']); return true; }
    if (s.kind === 'depot') { if (!car) depotMenu(s.dep); return !car; }
    if (s.kind === 'air') { if (!car) flightMenu(s.air); return !car; }
    if (s.kind === 'aircargo') { menu(() => airCargoMenu(s.ac)); return true; }
    if (s.def.garage) { if (car) { car.speed = 0; garageMenu(car); } else if ((L.owned || []).length) garageMenu(null); else buyCar(s); return true; }
    if (s.kind === 'delivery' && J.task && J.task.type === 'deliver' && J.task.stage === 'load') {
      J.task.stage = 'go'; J.task.mks = J.task.list.map(d => { const m = makeMarker(0x8d6e63, 20); m.position.set(d.x, SW, d.z); return m; });
      J.task.goal = 'Livre les colis : ' + J.task.list.length + ' restants'; banner('📦 4 colis chargés', 1500); return true;
    }
    if (car) continue;
    if (s.kind === 'hospital') { const hd = hospitalDoor(); if (hd) enterDoor(hd); return true; }
    const jb = s.def.job; if (!jb) continue;
    if (J.job === jb) { clearTask(); J.job = null; banner('Tu as quitté le métier', 1500); }
    else { clearTask(); J.job = jb; J.cooldown = 1; banner(JOBS[jb].icon + ' Tu es maintenant ' + JOBS[jb].label, 2200); }
    updateJobHud(); return true;
  }
  const t = J.task;
  // deliveries: stop next to the door (on foot or in a vehicle)
  if (t && t.type === 'deliver' && t.stage === 'go') {
    for (let i = 0; i < t.list.length; i++) {
      const d = t.list[i];
      if (Math.hypot(d.x - player.pos.x, d.z - player.pos.z) < (car ? 9 : 3) && (!car || Math.abs(car.speed) < 2)) {
        t.list.splice(i, 1); scene.remove(t.mks[i]); t.mks.splice(i, 1); pay(60, '📦 Colis livré');
        t.goal = t.list.length ? 'Livre les colis : ' + t.list.length + ' restants' : 'Tournée finie !';
        if (!t.list.length) { pay(80, '🚚 Tournée complète'); clearTask(); }
        return true;
      }
    }
  }
  if (car) return false;
  // farm plots
  if (J.job === 'fermier') for (const pl of plots) {
    if (Math.abs(player.pos.x - pl.x) > 3.2 || Math.abs(player.pos.z - pl.z) > 7.5) continue;
    if (pl.state === 'vide') { if (M.money < 5) { banner('Il faut 5 $ de graines', 1400); return true; } M.money -= 5; pl.state = 'seme'; banner('🌱 Semé (−5 $) · arrose-le (E)', 1600); }
    else if (pl.state === 'seme') { pl.state = 'pousse'; pl.t = L.inv.arrosoir ? 17 : 35; banner('💧 Arrosé · ça pousse…', 1500); }
    else if (pl.state === 'pousse') banner('⏳ Encore ' + Math.ceil(pl.t) + ' s', 1000);
    else if (pl.state === 'mur') { if (invCount() + 10 > INV_MAX) { banner('Sac plein ! Va vendre', 1400); return true; } J.inv.legumes = (J.inv.legumes || 0) + 10; pl.state = 'vide'; banner('🥕 Récolte +10 légumes', 1500); }
    setPlot(pl); updateMissionHud(); updateJobHud(); return true;
  }
  return false;
}
function buyCar(s) {
  const price = 250;
  if (M.money < price) { banner('Une voiture coûte ' + price + ' $', 1500); return; }
  M.money -= price;
  const n = pickP(/^SportCar_\d+$/) || pick(CARS);
  const obj = makeObject(n); obj.position.set(s.cx - 6, SW + 0.24, s.pos.z); obj.rotation.y = Math.PI; scene.add(obj);
  parkedPlayerCars.push({ obj, speed: 0 }); banner('🔧 Nouvelle voiture : ' + n.replace('_', ' ') + ' (−' + price + ' $)', 2000); updateMissionHud();
}
function sellAll(only) {
  let tot = 0;
  for (const [k, v] of Object.entries(J.inv)) { if (only && !only.includes(k)) continue; if (k === 'legumes' && !only) continue; tot += v * (PRICES[k] || 1); delete J.inv[k]; }
  if (!tot) { banner(only ? 'Rien à vendre' : 'Rien à vendre ici (ressources)', 1400); return; }
  pay(tot, '💰 Vente'); updateJobHud();
}

// ---- update
let harvesting = null;
function updateVisitors(dt) {
  for (const v of stationVisitors) {
    if (!v.path) { const { cx, cz, pump } = v; const Y = (x, z) => groundY(x, z) + 0.24;
      const sg = Math.sign(pump.x - cx) || 1, pts = [[cx + sg * 44, cz + 30], [pump.x, cz + 30], [pump.x, cz + 16], [pump.x, pump.z, 'stop'], [pump.x, cz + 0.5], [cx, cz + 0.5], [cx, cz + 30], [cx - sg * 44, cz + 30]]; // in along its pump lane, out by the free corridor between the islands
      v.path = pts.map(([x, z, f]) => ({ p: new THREE.Vector3(x, Y(x, z), z), stop: !!f })); v.i = 0; v.wait = v.t; }
    if (v.wait > 0) { v.wait -= dt; if (v.car && v.i === 0) v.car.visible = false; continue; }
    if (!v.car) { v.car = makeObject(pick(CARS)); scene.add(v.car); }
    const o = v.car; if (v.i === 0) { o.position.copy(v.path[0].p); o.visible = true; v.i = 1; }
    const tgt = v.path[v.i], d = o.position.distanceTo(tgt.p), sp = 5.5 * dt;
    if (d < sp + 0.05) { o.position.copy(tgt.p); if (tgt.stop && !v.stopped) { v.stopped = true; v.wait = 6; continue; } v.stopped = false; v.i++; if (v.i >= v.path.length) { v.i = 0; v.wait = 6 + rnd() * 10; } continue; }
    _v.subVectors(tgt.p, o.position).normalize(); o.position.addScaledVector(_v, sp);
    const h = Math.atan2(_v.x, _v.z) + Math.PI; let dh = h - o.rotation.y; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); o.rotation.y += dh * Math.min(1, dt * 6);
  }
}
function updateJobs(dt) {
  updateVisitors(dt); if ((updateJobs.rt = (updateJobs.rt || 0) - dt) < 0) { updateJobs.rt = 2; fixRings(); }
  for (const s of jobSpots) s.mk.rotation.y += dt;
  for (const sh of sheep) { sh.t -= dt; if (sh.t < 0) { sh.a += rr(-1.5, 1.5); sh.t = rr(2, 5); } sh.o.position.x += Math.sin(sh.a) * dt * 0.5; sh.o.position.z += Math.cos(sh.a) * dt * 0.5; if (sh.box) { const [a0, b0, a1, b1] = sh.box, p = sh.o.position; if (p.x < a0 || p.x > a1 || p.z < b0 || p.z > b1) { p.x = Math.max(a0, Math.min(a1, p.x)); p.z = Math.max(b0, Math.min(b1, p.z)); sh.a += Math.PI; } } sh.o.rotation.y = sh.a; } // sheep stay in their pasture
  for (const pl of plots) if (pl.state === 'pousse') { pl.t -= dt; if (pl.t <= 0) { pl.state = 'mur'; setPlot(pl); } }
  for (const n of nodes) if (!n.alive) { if (wevNodeBlocked(n)) continue; n.t -= dt; if (n.t <= 0) { n.alive = true; n.o.visible = true; } }
  // fire visuals
  const t = J.task;
  if (t && t.type === 'fire') for (const f of t.flames) { const k = t.hp / 100; f.c.scale.setScalar(Math.max(0.01, k * (0.8 + 0.3 * Math.sin(performance.now() / 120 + f.ph)))); f.c.position.y = f.base + Math.sin(performance.now() / 200 + f.ph) * 0.2; }
  if (t && t.type === 'fire') for (const s of t.smoke) { s.t = (s.t + dt * 0.15) % 1; s.s.position.set(t.door.x - t.door.out[0] * 2 + s.t * 4, SW + 6 + s.t * 16, t.door.z - t.door.out[1] * 2); s.s.scale.setScalar((0.8 + s.t * 3) * (t.hp / 100 + 0.2)); }
  if (!game.on || !J.job) { updateJobHud(); return; }
  if (!t) { J.cooldown -= dt; if (J.cooldown <= 0 && !J.offer) jobOffer(); if (J.offer && (J.offer.t -= dt) <= 0) jobOfferAnswer(false); }
  const car = player.inCar, k = J.task;
  if (k) {
    k.t += dt; if (k.mk) k.mk.rotation.y += dt;
    if (k.t > k.limit) { banner('⏱️ Trop tard… mission ratée', 2000); clearTask(); }
    else if (k.type === 'fire') {
      const d = Math.hypot(k.pos.x - player.pos.x, k.pos.z - player.pos.z);
      const truck = car && car.obj.userData.fire;
      k.goal = !truck ? 'Prends le camion de pompiers (caserne)' : d > 14 ? 'Fonce vers l’incendie (' + Math.round(d) + ' m)' : 'Arrête-toi et maintiens F pour arroser';
      if (truck && d < 14 && Math.abs(car.speed) < 2 && keys.has('KeyF')) { k.hp -= dt * 14; sprayWater(car.obj.position, k.door, dt); if (k.hp <= 0) { pay(250, '🚒 Incendie éteint'); clearTask(); } }
      else hideWater();
    } else if (k.type === 'patient') {
      const amb = car && /Ambulance/.test(car.kind || '') || (car && car.obj.userData.amb);
      if (k.stage === 'pick') {
        k.goal = !car ? 'Prends une ambulance (hôpital)' : 'Va chercher le blessé';
        if (car && Math.hypot(k.pos.x - player.pos.x, k.pos.z - player.pos.z) < 7 && Math.abs(car.speed) < 3) { k.stage = 'drop'; k.ch.o.visible = false; k.mk.position.copy(k.dest); k.t = 0; k.limit = 150; banner('🚑 Blessé à bord, direction l’hôpital', 1800); }
      } else {
        k.goal = 'Emmène le blessé à l’hôpital';
        if (car && Math.hypot(k.dest.x - player.pos.x, k.dest.z - player.pos.z) < 12 && Math.abs(car.speed) < 3) { pay(200, '🏥 Patient sauvé'); clearTask(); }
      }
    } else if (k.type === 'fare') {
      if (k.stage === 'pick') {
        k.goal = !car ? 'Prends un taxi (agence)' : 'Va chercher le client';
        k.ch.o.rotation.y = Math.atan2(player.pos.x - k.pos.x, player.pos.z - k.pos.z);
        if (car && Math.hypot(k.pos.x - player.pos.x, k.pos.z - player.pos.z) < 7 && Math.abs(car.speed) < 3) { k.stage = 'drop'; k.ch.o.visible = false; k.mk.position.copy(k.dest); k.t = 0; k.limit = Math.round(k.pos.distanceTo(k.dest) / 8 + 40); banner('🚕 Client à bord', 1500); }
      } else {
        k.goal = car ? 'Dépose le client' : 'Remonte en voiture !';
        if (car && Math.hypot(k.dest.x - player.pos.x, k.dest.z - player.pos.z) < 7 && Math.abs(car.speed) < 3) { pay(Math.max(40, Math.round(k.pos.distanceTo(k.dest) / 5)), '🚕 Course terminée'); clearTask(); }
      }
    }
  }
  // resource harvesting: hold E next to a node
  if (J.job === 'recolteur' && !car) {
    let near = null; for (const n of nodes) if (n.alive && Math.hypot(n.pos.x - player.pos.x, n.pos.z - player.pos.z) < 2.2 + n.sc * 0.5) { near = n; break; }
    if (near && keys.has('KeyE') && wevNodeBlocked(near)) { if (!harvesting || harvesting.n !== 'x') banner('Il n’y a plus de ' + ECO.itemName(near.res) + ' dans cette zone : reviens plus tard', 1800); harvesting = { n: 'x', p: 0 }; }
    else if (near && keys.has('KeyE')) {
      harvesting = harvesting && harvesting.n === near ? harvesting : { n: near, p: 0 };
      harvesting.p += dt / (L.inv.pioche ? 1.25 : 2.5);
      if (harvesting.p >= 1) {
        if (invCount() >= INV_MAX) banner('Sac plein ! Va vendre à l’entrepôt ou une usine', 1600);
        else { const q = near.res === 'pierre' || near.res === 'bois' ? 3 : 1; J.inv[near.res] = (J.inv[near.res] || 0) + q; near.alive = false; near.o.visible = false; near.t = 60; banner('⛏️ +' + q + ' ' + near.res, 1000); }
        harvesting = null;
      }
    } else harvesting = null;
    J.nearNode = near;
  }
  updateJobHud();
}
let waterMesh;
function sprayWater(from, door, dt) {
  if (!waterMesh) { waterMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.25, 6, 4), new THREE.MeshBasicMaterial({ color: 0x6ec6ff, transparent: true, opacity: 0.8 }), 30); waterMesh.frustumCulled = false; scene.add(waterMesh); }
  waterMesh.visible = true;
  const tx = door.x - door.out[0], tz = door.z - door.out[1], ph = performance.now() / 300;
  for (let i = 0; i < 30; i++) {
    const u = ((i / 30) + ph) % 1;
    _p.set(from.x + (tx - from.x) * u, from.y + 2.5 + Math.sin(u * Math.PI) * 4 + (SW + 3 - from.y) * u, from.z + (tz - from.z) * u);
    _m.makeTranslation(_p.x, _p.y, _p.z); waterMesh.setMatrixAt(i, _m);
  }
  waterMesh.instanceMatrix.needsUpdate = true;
}
function hideWater() { if (waterMesh) waterMesh.visible = false; }
function jobTarget() {
  const t = J.task;
  if (t) { if (t.type === 'fire') return t.pos; if (t.type === 'patient' || t.type === 'fare') return t.stage === 'pick' ? t.pos : t.dest; if (t.type === 'deliver') return t.stage === 'load' ? (nearestSpot('delivery') || {}).pos : t.list[0] && new THREE.Vector3(t.list[0].x, 0, t.list[0].z); }
  if (J.job === 'fermier') return nearestSpot('farm').pos;
  if (J.job === 'recolteur') return invCount() >= INV_MAX ? (nearestSpot('warehouse') || {}).pos : (() => { const zs = WORLD.forests.concat(WORLD.quarries).map(z => new THREE.Vector3((z.rect[0] + z.rect[2]) / 2, 0, (z.rect[1] + z.rect[3]) / 2)); return zs.sort((p, q) => p.distanceTo(player.pos) - q.distanceTo(player.pos))[0]; })();
  return null;
}
function jobPrompt() {
  { const d = deliveryPrompt(); if (d) return d; }
  for (const s of jobSpots) {
    if (Math.hypot(s.pos.x - player.pos.x, s.pos.z - player.pos.z) > (player.inCar ? 6 : 2.6)) continue;
    if (s.kind === 'dealer') return player.inCar ? 'Concession : descends du véhicule' : 'E : ' + s.def.label;
    if (s.def.sell) return s.kind === 'factory' ? 'E : usine (gestion / vente)' : 'E : vendre tes ressources (' + invCount() + ')';
    if (s.def.garage) return player.inCar ? 'E : réparer / laver le véhicule' : 'E : acheter une voiture de sport (250 $)';
    if (s.kind === 'delivery' && J.task && J.task.type === 'deliver' && J.task.stage === 'load') return 'E : charger les colis';
    if (s.kind === 'farm' && J.job === 'fermier' && J.inv.legumes) return 'E : vendre ' + J.inv.legumes + ' légumes';
    if (s.kind === 'aircargo') return s.ac.net === 'rail' ? 'E : gare de marchandises (charger / décharger)' : 'E : dépôt fret aérien (charger / décharger)';
    if (s.kind === 'air') return player.inCar ? 'Aérodrome : descends du véhicule' : 'E : prendre un vol';
    if (s.kind === 'depot') return player.inCar ? 'Dépôt : descends du véhicule' : 'E : dépôt (' + s.dep.name + ')';
    const jb = s.def.job; if (jb && !player.inCar) return J.job === jb ? 'E : quitter le métier ' + JOBS[jb].label : 'E : devenir ' + JOBS[jb].label;
  }
  if (J.job === 'fermier' && !player.inCar) for (const pl of plots) if (Math.abs(player.pos.x - pl.x) < 3.2 && Math.abs(player.pos.z - pl.z) < 7.5) return { vide: 'E : semer (5 $)', seme: 'E : arroser', pousse: 'Ça pousse… ' + Math.ceil(pl.t) + ' s', mur: 'E : récolter' }[pl.state];
  if (J.job === 'recolteur' && J.nearNode) return harvesting ? 'Récolte… ' + Math.round(harvesting.p * 100) + ' %' : 'Maintiens E : récolter (' + J.nearNode.res + ')';
  if (J.task && J.task.type === 'deliver' && J.task.stage === 'go') for (const d of J.task.list) if (Math.hypot(d.x - player.pos.x, d.z - player.pos.z) < (player.inCar ? 9 : 3)) return 'E : livrer le colis';
  if (J.task && J.task.type === 'fire' && player.inCar && player.inCar.obj.userData.fire && Math.hypot(J.task.pos.x - player.pos.x, J.task.pos.z - player.pos.z) < 14) return 'Maintiens F : arroser (' + Math.max(0, Math.round(J.task.hp)) + ' %)';
  return '';
}
function updateJobHud() {
  const el = document.getElementById('job'); if (!el) return;
  if (!J.job) { el.style.display = 'none'; return; }
  el.style.display = 'flex';
  const jb = JOBS[J.job], t = J.task, tgt = jobTarget();
  const inv = Object.entries(J.inv).map(([k, v]) => v + ' ' + k).join(' · ');
  let goal = t ? t.goal : { fermier: 'Sème, arrose et récolte les parcelles de la ferme (au sud)', recolteur: 'Récolte pierre, bois et minerais à la carrière (au nord), vends à l’entrepôt ou une usine', pompier: 'En attente d’une alerte…', ambulancier: 'En attente d’une urgence…', taxi: 'En attente d’un client…', livreur: 'Préparation de la tournée…' }[J.job];
  const dist = tgt ? Math.round(Math.hypot(tgt.x - player.pos.x, tgt.z - player.pos.z)) + ' m' : '';
  const html = [jb.icon + ' ' + jb.label + (t && t.limit ? ' · ' + Math.max(0, Math.ceil(t.limit - t.t)) + ' s' : ''), goal, (dist ? 'Objectif à ' + dist : '') + (inv ? (dist ? ' · ' : '') + 'Sac : ' + inv : '')];
  if (el._last !== html.join('|')) { el._last = html.join('|'); el.innerHTML = ''; html.forEach((h, i) => { const s = document.createElement(i ? 'span' : 'b'); s.textContent = h; el.append(s); }); }
}
function drawJobsOnMap(c, k) {
  for (const s of jobSpots) { c.fillStyle = s.def.job ? '#' + JOBS[s.def.job].color.toString(16).padStart(6, '0') : '#ffb74d'; c.beginPath(); c.arc((s.pos.x + HALF) * k, (s.pos.z + HALF) * k, 4.5, 0, 7); c.fill(); c.strokeStyle = '#000'; c.lineWidth = 1; c.stroke(); }
  const t = jobTarget(); if (t) { c.strokeStyle = '#ffffff'; c.lineWidth = 2.5; c.beginPath(); c.arc((t.x + HALF) * k, (t.z + HALF) * k, 6, 0, 7); c.stroke(); }
}

// ================================================================ DAY / NIGHT (1 real hour = 1 game day)
const GT = { min: 8 * 60, day: 1 };          // game minutes since midnight
const DAY_SEC = 3600;
const HAD_SAVE = (() => { try { return !!localStorage.getItem('cartooncity_save'); } catch (e) { return false; } })();
const nightU = { value: 0 };                 // 0 day .. 1 night (shared by window shaders)
const lampHeads = [];
function registerLamp(name, x, y, z, rot, sc) {
  let lx = 0, ly = 3.7, lz = 0, big = 1;
  if (/^Lights_5/.test(name)) { ly = 4.12; lz = -1.15; }
  else if (/^Lamp_Court/.test(name)) { ly = 6.3; lz = 1.2; big = 1.4; }
  else if (/^StreetLamp/.test(name)) { ly = 3.72; }
  else return;
  lampHeads.push(new THREE.Vector3(x + lz * Math.sin(rot) * sc + lx, y + ly * sc, z + lz * Math.cos(rot) * sc));
}
// windows: a random subset of window cells lights up at night
function patchWindows(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = nightU;
    sh.vertexShader = 'varying vec3 vWP;\n' + sh.vertexShader.replace('#include <project_vertex>', `#include <project_vertex>
      #ifdef USE_INSTANCING
        vWP = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
      #else
        vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;
      #endif`);
    sh.fragmentShader = 'uniform float uNight;\nvarying vec3 vWP;\nfloat h31(vec3 p){ p = fract(p * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }\n' +
      sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec3 cell = floor(vWP / vec3(1.7, 1.6, 1.7)); float r = h31(cell);
          float on = step(0.52, r) * uNight;
          totalEmissiveRadiance += on * mix(vec3(1.0, 0.72, 0.38), vec3(0.75, 0.85, 1.0), step(0.9, r)) * 1.35; }`);
  };
  mat.customProgramCacheKey = () => 'win-night';
}
let stars, glow, pools, carGlow, carTail, carPool, lampLights = [], headSpot;
function initDayNight() {
  // stars
  const g = new THREE.BufferGeometry(), p = [];
  for (let i = 0; i < 1800; i++) { const u = rnd() * 2 - 1, a = rnd() * 6.283, r = 1400; const y = Math.abs(u); p.push(Math.cos(a) * Math.sqrt(1 - y * y) * r, y * r, Math.sin(a) * Math.sqrt(1 - y * y) * r); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  stars = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xffffff, size: 2.2, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false }));
  stars.renderOrder = -1; scene.add(stars);
  // lamp glows + light pools on the ground
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false, transparent: true, opacity: 0 });
  glow = new THREE.InstancedMesh(new THREE.SphereGeometry(0.32, 10, 6), glowMat, lampHeads.length);
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d');
  const gr = x.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,214,150,0.9)'); gr.addColorStop(0.5, 'rgba(255,190,110,0.35)'); gr.addColorStop(1, 'rgba(255,170,90,0)');
  x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const poolTex = new THREE.CanvasTexture(c);
  const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(9, 9).rotateX(-Math.PI / 2), poolMat, lampHeads.length);
  lampHeads.forEach((h, i) => { _m.makeTranslation(h.x, h.y - 0.15, h.z); glow.setMatrixAt(i, _m); _m.makeTranslation(h.x, groundY(h.x, h.z) + 0.06, h.z); pools.setMatrixAt(i, _m); });
  for (const m of [glow, pools]) { m.computeBoundingSphere(); m.frustumCulled = false; scene.add(m); }
  // a few real lights that follow the player (nearest lamps)
  for (let i = 0; i < (SHOT ? 6 : QS.lights); i++) { const l = new THREE.PointLight(0xffc98a, 0, 16, 1.6); scene.add(l); lampLights.push(l); }
  // car head/tail lights
  const n = cars.length + 20;
  carGlow = new THREE.InstancedMesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xfff6d8, toneMapped: false, transparent: true, opacity: 0 }), n * 2);
  carTail = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff2020, toneMapped: false, transparent: true, opacity: 0 }), n * 2);
  const beam = poolTex.clone(); beam.needsUpdate = true;
  carPool = new THREE.InstancedMesh(new THREE.PlaneGeometry(3.4, 7).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: beam, color: 0xfff1d0, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }), n);
  for (const m of [carGlow, carTail, carPool]) { m.frustumCulled = false; scene.add(m); }
  headSpot = new THREE.SpotLight(0xfff1d0, 0, 45, 0.55, 0.5, 1.2); scene.add(headSpot, headSpot.target);
}
const KEYS = [ // hour, sun intensity, hemi intensity, exposure, fog colour, sun colour, hemi sky
  [0, 0.0, 0.22, 0.85, 0x0b1224, 0x8aa6ff, 0x34446e], [5, 0.0, 0.25, 0.85, 0x1a2140, 0x8aa6ff, 0x3a4876],
  [6.3, 0.9, 0.7, 0.95, 0xf3b38a, 0xffb27a, 0xffc9a8], [8, 2.3, 1.15, 1.0, 0xd5e6f5, 0xfff0d8, 0xdfefff],
  [17, 2.4, 1.2, 1.05, 0xcfe3f4, 0xfff4e0, 0xdfefff], [19.2, 1.0, 0.75, 0.98, 0xf2a070, 0xff9a5a, 0xffb88a],
  [20.5, 0.05, 0.32, 0.88, 0x2a2850, 0x8aa6ff, 0x3d3a70], [24, 0.0, 0.22, 0.85, 0x0b1224, 0x8aa6ff, 0x34446e],
];
const _c1c = new THREE.Color(), _c2c = new THREE.Color();
function lerpKey(h) {
  let a = KEYS[0], b = KEYS[1];
  for (let i = 0; i < KEYS.length - 1; i++) if (h >= KEYS[i][0] && h <= KEYS[i + 1][0]) { a = KEYS[i]; b = KEYS[i + 1]; break; }
  const t = (h - a[0]) / Math.max(1e-6, b[0] - a[0]);
  const L = (i) => a[i] + (b[i] - a[i]) * t;
  const C = (i, out) => out.setHex(a[i]).lerp(_c2c.setHex(b[i]), t);
  return { sun: L(1), hemi: L(2), exp: L(3), fog: C(4, new THREE.Color()), sunC: C(5, new THREE.Color()), sky: C(6, new THREE.Color()) };
}
function hourStr() { const m = Math.floor(GT.min) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); }
function phase(h) { return h < 5 ? 'Nuit' : h < 7.5 ? 'Aube' : h < 18.5 ? 'Jour' : h < 21 ? 'Coucher de soleil' : 'Nuit'; }
let lampT = 0;
function updateDayNight(dt) {
  GT.min += dt * 1440 / DAY_SEC; if (GT.min >= 1440) { GT.min -= 1440; GT.day++; } if (game.on) bizDaily();
  const h = GT.min / 60, k = lerpKey(h);
  const indoor = !!inside;
  // sun path: rises at 6:00 in the east, sets at 20:00 in the west
  const a = (h - 6) / 14 * Math.PI, elev = Math.sin(a);
  if (elev > -0.05) SUN_DIR.set(-Math.cos(a) * 0.9, Math.max(0.08, elev), 0.35).normalize();
  else SUN_DIR.set(0.4, 0.8, -0.3).normalize(); // moon
  sun.intensity = indoor ? 2.2 : Math.max(k.sun, 0.35);
  sun.color.copy(indoor ? _c1c.setHex(0xfff4e0) : k.sunC);
  hemi.intensity = indoor ? 1.25 : k.hemi; hemi.color.copy(indoor ? _c1c.setHex(0xdfefff) : k.sky);
  renderer.toneMappingExposure = indoor ? 1.05 : k.exp;
  if (!indoor && WX.dim) { sun.intensity *= 1 - WX.dim; renderer.toneMappingExposure = k.exp * (1 - WX.dim * 0.35); }
  const night = indoor ? 0 : THREE.MathUtils.clamp((0.75 - k.hemi) / 0.5, 0, 1);
  nightU.value = THREE.MathUtils.clamp((0.95 - k.hemi) / 0.55, 0, 1);
  scene.backgroundIntensity = Math.max(0.05, Math.min(1, (k.hemi - 0.2) / 0.95));
  scene.environmentIntensity = 0.25 + 0.75 * (1 - night);
  if (scene.fog) scene.fog.color.copy(k.fog);
  if (stars) { stars.material.opacity = night * 0.9; stars.position.copy(camera.position); }
  const lampOn = nightU.value > 0.35 ? THREE.MathUtils.clamp((nightU.value - 0.35) / 0.3, 0, 1) : 0;
  if (glow) { glow.material.opacity = lampOn; pools.material.opacity = lampOn * 0.55; glow.visible = pools.visible = lampOn > 0.01; }
  lampT += dt;
  if (lampT > 0.5 && lampLights.length) {
    lampT = 0;
    const near = lampOn > 0.01 ? lampHeads.map(p => [p, (p.x - player.pos.x) ** 2 + (p.z - player.pos.z) ** 2]).sort((x, y) => x[1] - y[1]).slice(0, lampLights.length) : [];
    lampLights.forEach((l, i) => { if (near[i]) { l.position.copy(near[i][0]); l.position.y -= 0.4; l.intensity = 14 * lampOn; } else l.intensity = 0; });
  }
  // car lights
  if (carGlow) {
    const on = lampOn, list = cars.concat(parkedPlayerCars.filter(c => c === player.inCar));
    let i = 0, j = 0;
    if (on > 0.01) for (const c of list) {
      const o = c.obj, r = o.rotation.y, s = Math.sin(r), co = Math.cos(r), y = o.position.y + 0.55;
      const len = 1.95;
      for (const sx of [-0.55, 0.55]) {
        _p.set(o.position.x + sx * co - len * s, y, o.position.z - sx * s - len * co); _m.makeTranslation(_p.x, _p.y, _p.z); carGlow.setMatrixAt(i, _m);
        _p.set(o.position.x + sx * co + len * s, y, o.position.z - sx * s + len * co); _m.makeTranslation(_p.x, _p.y, _p.z); carTail.setMatrixAt(i, _m); i++;
      }
      _q.setFromAxisAngle(_up, r); _p.set(o.position.x - 5.6 * s, RT + 0.08, o.position.z - 5.6 * co); _s.set(1, 1, 1); _m.compose(_p, _q, _s); carPool.setMatrixAt(j++, _m);
      if (i >= carGlow.count - 1) break;
    }
    carGlow.count = carTail.count = i; carPool.count = j;
    carGlow.instanceMatrix.needsUpdate = carTail.instanceMatrix.needsUpdate = carPool.instanceMatrix.needsUpdate = true;
    carGlow.material.opacity = carTail.material.opacity = on; carPool.material.opacity = on * 0.45;
    const pc = player.inCar;
    if (pc && on > 0.01) { const r = pc.obj.rotation.y; headSpot.position.set(pc.obj.position.x - Math.sin(r) * 2, pc.obj.position.y + 0.9, pc.obj.position.z - Math.cos(r) * 2); headSpot.target.position.set(pc.obj.position.x - Math.sin(r) * 16, 0, pc.obj.position.z - Math.cos(r) * 16); headSpot.intensity = 60 * on; }
    else headSpot.intensity = 0;
  }
}

// ================================================================ ROOMS: partitions + service interiors
const IW = ['I_Wall_01', 'I_Wall_02', 'I_Wall_03', 'I_Wall_04', 'I_Wall_05'];
// wall line inside a room. axis 'x': runs along x at z=fixed from tile a to tile b (exclusive); gaps = tile indices left open (doorways)
function partition(axis, fixed, a, b, gaps = [], wall) {
  const r = curRoom, Tt = 2.5, w = wall || r.wallName || 'I_Wall_01';
  const piece = (from, len) => { // wall segment along the partition from 'from' (tile units * Tt) for 'len' metres
    const mid = from + len / 2, cx = axis === 'x' ? mid : fixed, cz = axis === 'x' ? fixed : mid;
    const bw = proto[w] ? proto[w].bb.max.x - proto[w].bb.min.x : Tt, bc = proto[w] ? (proto[w].bb.max.x + proto[w].bb.min.x) / 2 : 0, sx = len / bw; // the model's real width: no overhang, no gap
    const o = makeObject(w); o.position.set(r.ox + cx, 0, r.oz + cz); o.rotation.y = axis === 'x' ? 0 : Math.PI / 2; o.scale.set(sx, 1, 1); r.group.add(o);
    r.cols.push(axis === 'x' ? [r.ox + from, r.oz + fixed - 0.12, r.ox + from + len, r.oz + fixed + 0.12] : [r.ox + fixed - 0.12, r.oz + from, r.ox + fixed + 0.12, r.oz + from + len]);
  };
  for (let t = a; t < b; t++) {
    if (gaps.includes(t)) {
      // door opening sized to the door that is fitted in it, wall pieces close the rest of the tile
      const rot = axis === 'x' ? Math.PI / 2 : 0, dn = proto.I_Door_02 ? 'I_Door_02' : null;
      let dw = 1.0; if (dn) { const f = footprint(dn, rot); dw = axis === 'x' ? f.maxx - f.minx : f.maxz - f.minz; }
      const open = Math.min(1.3, Math.max(0.9, dw + 0.08)), side = (Tt - open) / 2;
      piece(t * Tt, side); piece(t * Tt + side + open, side);
      if (dn) { // open leaf resting flat against the partition, right beside the opening (hinge on the opening edge)
        const c0 = t * Tt + side + open / 2; let best = 0, rr = 0; for (const r0 of [0, Math.PI / 2]) { const f = footprint(dn, r0), ext = axis === 'x' ? f.maxx - f.minx : f.maxz - f.minz; if (ext > best) { best = ext; rr = r0; } }
        const f = footprint(dn, rr), Ld = axis === 'x' ? f.maxx - f.minx : f.maxz - f.minz, th = axis === 'x' ? f.maxz - f.minz : f.maxx - f.minx, along = c0 - open / 2 - Ld / 2, perp = fixed + 0.1 + th / 2;
        const tx = axis === 'x' ? along : perp, tz = axis === 'x' ? perp : along; iput(dn, tx - (f.minx + f.maxx) / 2, tz - (f.minz + f.maxz) / 2, rr, 0, false); }
      continue;
    }
    piece(t * Tt, Tt);
  }
}
const OFFICE = (x, z, rot = 0) => { iput(pickExisting(['I_OfficeTable_01', 'I_OfficeTable_02']), x, z, rot); iput('I_PC_Screen', x, z - 0.1 * Math.cos(rot), rot, topOf('I_OfficeTable_01'), false); iput('I_PC_Keyboard', x, z + 0.12 * Math.cos(rot), rot, topOf('I_OfficeTable_01'), false); iput(pickExisting(['I_OfficeChair_01', 'I_OfficeChair_02']), x, z + 0.75 * Math.cos(rot), rot + Math.PI); };
const DECO = (x, z) => iput(pickExisting(['I_Flower_01', 'I_Flower_03', 'I_Flower_05', 'I_Flower_07']), x, z);
function counter(x, z, n = 3) { for (let k = 0; k < n; k++) iput(pickExisting(['I_Bar_01', 'I_Bar_02']), x - (n - 1) * 0.6 + k * 1.2, z, Math.PI / 2); curRoom.counter = new THREE.Vector3(curRoom.ox + x, 0, curRoom.oz + z + 1.2); }
// template: 6 x 4 tiles (15 x 10 m). Hall in front (z 5..10), two back rooms (x 0..7.5 and 7.5..15, z 0..5)
// small sign on the back wall of a back room (like the reference plans)
function roomLabel(text, x) { const s = textPlaque(text, '#1d4ed8', 1.3); s.position.set(curRoom.ox + x, 2.3, curRoom.oz + 0.3); curRoom.group.add(s); }
function serviceShell(floor) {
  curRoom.wallName = pickExisting(IW);
  shell(6, 4, floor || pickExisting(['I_Floor_03', 'I_Floor_05', 'I_Floor_08', 'I_Floor_12']), curRoom.wallName, 3);
  partition('x', 5, 0, 6, [1, 4]);
  partition('z', 7.5, 0, 2, []);
}
function buildService(kind) {
  const R = curRoom;
  if (kind === 'hotel') { buildAgency('hotel'); return; }
  const PLAN = { concession: buildConcession, police: buildPolice, mairie: buildMairie, finance: buildFinance, bureaux: buildEntreprise, emploi: () => buildAgency('emploi'), immobilier: () => buildAgency('immobilier'), assurance: () => buildAgency('assurance'), banque: () => buildAgency('banque') }[kind]; if (PLAN) return PLAN();
  if (kind === 'concession') {
    shell(6, 4, pickExisting(['I_Floor_12', 'I_Floor_08']), pickExisting(IW), 3); curRoom.wallName = 'I_Wall_02';
    partition('x', 3.2, 3, 6, [4]);
    const cars = ['SportCar_1', 'SportCar_5', 'SportCar_9', 'PickUp_3'].filter(n => proto[n]);
    cars.forEach((c, i) => { const o = makeObject(c); o.position.set(R.ox + 2.2 + i * 3.2, 0.24, R.oz + 6.0); o.rotation.y = 0.5; R.group.add(o); R.cols.push([R.ox + 1.2 + i * 3.2, R.oz + 4.4, R.ox + 3.2 + i * 3.2, R.oz + 7.6]); });
    OFFICE(4, 1.4); OFFICE(1.6, 1.4); counter(11.2, 2.1, 2); roomNPC(11.2, 1.3, 'Idle_A-loop', 0); roomNPC(5, 7, 'LookingAround-loop', 0.4);
    for (const [n, x, z] of [['K_Parts_Pile_Large', 9, 0.8], ['K_Fuel_A_Barrels', 14, 0.8], ['K_Containers_Box_Large', 14.2, 2.4]]) iput(n, x, z, 0);
    DECO(0.5, 9.5); DECO(14.5, 9.5); return;
  }
  serviceShell();
  // ---- hall (front room)
  const hall = { sofa: () => { iput(pickExisting(['I_Sofa_01', 'I_Sofa_03', 'I_Sofa_07']), 2.3, 9.0, Math.PI); iput('I_RoomTable_01', 2.3, 7.8); iput(pickExisting(['I_Sofa_02', 'I_Sofa_04']), 13.0, 9.0, Math.PI); DECO(0.6, 5.8); DECO(14.4, 5.8); iput('I_Picture_04', 0.15, 7.6, Math.PI / 2, 1.5, false); iput('I_Clock_04', 14.85, 7.6, -Math.PI / 2, 1.8, false); } };
  if (kind === 'banque') {
    counter(7.5, 6.0, 3); for (const x of [6.3, 7.5, 8.7]) roomNPC(x, 5.45, 'Idle_A-loop', 0); hall.sofa();
    roomLabel('Bureau', 3.75); roomLabel('Coffre', 11.25);
    OFFICE(3.7, 2.0); iput('I_Library', 0.3, 2.5, Math.PI / 2); iput('I_Library', 3.7, 0.2, 0); roomNPC(3.7, 2.8, 'Idle_B-loop', Math.PI);
    for (const [n, x, z] of [['K_Gold_Bars_Stack_Large', 9.3, 1.2], ['K_Money_Pile_Large', 11.5, 1.0], ['K_Money_Bills_Stack_Large', 13.6, 1.3], ['K_Gold_Bars_Stack_Medium', 13.8, 3.6], ['K_Money_Coins_Stack_Large', 9.4, 3.6], ['K_Gems_Chest', 11.6, 3.7]]) iput(n, x, z, rr(-0.3, 0.3), 0, true, 1.6);
  } else if (kind === 'fleuriste') { // plant shop: counter with plants on it, plants along the walls, nursery rows in the back room
    counter(7.5, 6.0, 2); roomNPC(7.5, 5.45, 'Idle_A-loop', 0);
    const PL = PLANTS.map(p => p[0]).filter(n => proto[n]), sm = PL.filter(n => /^I_/.test(n)), big = PL.filter(n => !/^I_/.test(n));
    if (proto.I_Bar_01) for (let k = 0; k < 4; k++) iput(sm[k % sm.length], 6.45 + k * 0.7, 6.0, k, topOf('I_Bar_01'), false);
    let k = 0; for (const z of [5.8, 6.8, 7.8, 8.8, 9.5]) { iput(big[k++ % big.length], 0.7, z, Math.PI / 2); iput(big[k++ % big.length], 14.3, z, -Math.PI / 2); }
    for (const x of [2.2, 3.4, 4.6, 10.4, 11.6, 12.8]) iput(sm[k++ % sm.length], x, 9.4, Math.PI);
    for (const z of [1.0, 2.2, 3.4]) for (let x = 1.0; x < 14.5; x += 1.25) iput(PL[k++ % PL.length], x, z, (k % 4) * Math.PI / 2);
  } else if (kind === 'pharmacie') {
    counter(7.5, 6.0, 2); roomNPC(7.5, 5.45, 'Idle_A-loop', 0);
    wallShelves(0.25, 5.4, 9.6, -1, PHARMA); wallShelves(14.75, 5.4, 9.6, 1, PHARMA);
    if (proto.G_Screen_1) iput('G_Screen_1', 8.9, 6.0, Math.PI, topOf('I_Bar_01'), false);
    stockPile(['K_Containers_Box_Medium', 'K_Containers_Box_Small', 'K_Containers_Box_Large'], 0.8, 0.8, 6.6, 4.2, 8);
    OFFICE(11.25, 2.0); iput('I_Library', 14.7, 2.5, -Math.PI / 2); roomNPC(11.25, 2.8, 'Idle_B-loop', Math.PI); roomLabel('Réserve', 3.75); roomLabel('Préparation', 11.25);
    DECO(4, 9.5); DECO(11, 9.5);
  } else if (kind === 'police') {
    counter(7.5, 6.0, 3); roomNPC(7.5, 5.45, 'Idle_A-loop', 0); hall.sofa();
    OFFICE(2.0, 2.0); OFFICE(5.4, 2.0); iput('I_Library', 0.3, 3.8, Math.PI / 2); roomNPC(2.0, 2.8, 'Idle_B-loop', Math.PI);
    roomLabel('Bureaux enquête', 3.75); roomLabel('Cellule', 11.25);
    // cell with bars
    for (const x of [9.3, 13.3]) iput('Fence_1_A_3', x - 0.0, 3.5, Math.PI / 2, 0, true); iput('Bench_1_A', 11.3, 0.7, Math.PI / 2); iput('I_Toilet_01', 14.3, 0.5, -Math.PI / 2); if (chance(0.7)) roomNPC(11.3, 1.6, 'Idle_A-loop', Math.PI);
  } else if (kind === 'mairie') {
    roomLabel('Bureau du maire', 3.75); roomLabel('Salle du conseil', 11.25);
    counter(7.5, 6.0, 3); roomNPC(7.5, 5.45, 'Idle_A-loop', 0); hall.sofa();
    iput(pickExisting(['I_OfficeTable_02']), 3.7, 2.4, 0); iput('I_OfficeChair_02', 3.7, 1.6, 0); iput('I_Library', 1.3, 0.25, 0); iput('I_Library', 6.1, 0.25, 0); iput(pickExisting(['I_Fireplace_02', 'I_Fireplace_01']), 0.3, 3.4, Math.PI / 2); iput('I_Catpet_04', 3.7, 3.2, 0, 0.01, false); roomNPC(3.7, 1.6, 'Idle_B-loop', 0);
    iput(pickExisting(['I_KitchenTable_01', 'I_KitchenTable_03']), 11.25, 2.4); for (const [dx, dz, r] of [[-0.5, -0.85, 0], [0.5, -0.85, 0], [-0.5, 0.85, Math.PI], [0.5, 0.85, Math.PI]]) iput('I_KitchenChair_01', 11.25 + dx, 2.4 + dz, r);
    iput('I_Picture_06', 11.25, 0.15, 0, 1.4, false);
  } else if (kind === 'bureaux' || kind === 'emploi' || kind === 'immobilier' || kind === 'assurance' || kind === 'pub') {
    roomLabel('Bureaux', 3.75); roomLabel(kind === 'bureaux' ? 'Réunion' : 'Archives', 11.25);
    counter(7.5, 6.0, 2); roomNPC(7.5, 5.45, 'Idle_A-loop', 0); hall.sofa();
    for (const [x, z] of [[1.9, 1.5], [5.4, 1.5], [1.9, 3.7], [5.4, 3.7]]) { OFFICE(x, z); if (chance(0.6)) roomNPC(x, z + 0.8, 'Idle_B-loop', Math.PI); }
    if (kind === 'bureaux') { iput(pickExisting(['I_KitchenTable_02']), 11.25, 2.4); for (const [dx, dz, r] of [[-0.5, -0.85, 0], [0.5, -0.85, 0], [-0.5, 0.85, Math.PI], [0.5, 0.85, Math.PI]]) iput('I_OfficeChair_01', 11.25 + dx, 2.4 + dz, r); iput('I_TV', 11.25, 0.2, 0, 0.8, false); }
    else { for (const x of [8.4, 10.4, 12.4, 14.4]) iput('I_Library', x, 0.25, 0); stockPile(['K_Containers_Box_Small', 'K_Containers_Box_Medium'], 8.5, 2, 14, 4.3, 6); }
  } else if (kind === 'meubles') {
    counter(7.5, 6.0, 2); roomNPC(7.5, 5.45, 'Idle_A-loop', 0);
    // showroom: bedroom (left back), kitchen (right back), living room in the hall
    iput(pickExisting(['I_Bed2_01', 'I_Bed2_03']), 3.7, 1.6); iput('I_Bed_Table_02', 1.8, 0.4); iput('I_Lamp_04', 1.8, 0.4, 0, topOf('I_Bed_Table_02'), false); iput('I_RoomFurniture_05', 6.4, 0.5); iput('I_Catpet_03', 3.7, 3.8, 0, 0.01, false);
    let kx = 8.5; for (let i = 0; i < 4; i++) { iput(i === 2 ? 'I_Oven' : pickExisting(['I_KitchenTabletop1_05', 'I_KitchenTabletop1_06', 'I_KitchenTabletop2_03']), kx, 0.4); kx += 1.14; } iput('I_KitchenTable_03', 11.5, 3.2); iput('I_KitchenChair_03', 11.0, 2.35); iput('I_KitchenChair_03', 12.0, 2.35);
    for (const [n, x, z, r] of [['I_Sofa_05', 2.5, 8.8, Math.PI], ['I_Sofa_08', 12.8, 8.8, Math.PI], ['I_Library', 14.7, 6.8, -Math.PI / 2], ['I_Lamp_02', 0.6, 9.4, 0], ['I_TV', 2.5, 5.7, 0], ['I_Catpet_01', 12.8, 7.4, 0]]) iput(n, x, z, r, 0, !/Catpet/.test(n));
    roomNPC(4, 7.6, 'LookingAround-loop', 0.6);
  } else if (kind === 'station') {
    counter(7.5, 6.0, 2); roomNPC(7.5, 5.45, 'Idle_A-loop', 0);
    for (const z of [7.0, 8.8]) { for (let k = 0; k < 4; k++) iput('R_StandShelf_1_A', 1.5 + k * 1.0, z, Math.PI / 2); stock(z < 8 ? GROCERY : BAKERY, 1.0, 5.0, z, topOf('R_StandShelf_1_A'), 0, 3, 1.6, 0.16); }
    for (let k = 0; k < 4; k++) if (proto.G_Fridge_2) iput('G_Fridge_2', 14.4, 5.8 + k * 1.05, -Math.PI / 2);
    if (proto.G_Cofe_Maker_1) iput('G_Cofe_Maker_1', 8.2, 6.0, Math.PI, topOf('I_Bar_01'), false);
    stockPile(['K_Fuel_A_Barrels'], 0.8, 0.8, 6.5, 4.2, 6);
    iput('I_Toilet_01', 9.0, 0.5); iput('I_Toilet_02', 11.0, 0.5); iput('I_ShowerTable_01', 13.5, 0.4);
  } else { hall.sofa(); counter(7.5, 6.0, 2); }
}

// ================================================================ LIFE: needs, items, money, housing, services
const L = {
  needs: { faim: 80, soif: 80, hygiene: 80, sommeil: 80, sante: 100 },
  sick: false, bank: 100, inv: {}, home: null, rentDue: 0, owned: [], fines: 0, permis: false, aide: 0,
  furn: [], props: [], visiting: null, carry: null, sitting: null, gps: null, gpsLabel: '', drops: [], placing: null, lastFine: '',
};
const NEED_ICONS = { faim: '🍔', soif: '💧', hygiene: '🧼', sommeil: '😴', sante: '❤️' };
// ---- items
const ITEMS = {
  eau: { n: 'Bouteille d’eau', p: 2, drink: 35 }, soda: { n: 'Soda', p: 3, drink: 25, eat: 5 }, lait: { n: 'Lait', p: 3, drink: 20, eat: 5 },
  cafe: { n: 'Café', p: 3, drink: 15, sleep: 15 }, jus: { n: 'Jus de fruits', p: 4, drink: 30, eat: 5 },
  pain: { n: 'Pain', p: 2, eat: 12 }, fromage: { n: 'Fromage', p: 4, eat: 10 }, tomate: { n: 'Tomate', p: 1, eat: 5 }, salade: { n: 'Salade', p: 1, eat: 5 },
  oeuf: { n: 'Œuf', p: 1, eat: 4 }, pates: { n: 'Pâtes', p: 3, eat: 6 }, viande: { n: 'Viande', p: 6, eat: 10 }, fruits: { n: 'Fruits', p: 3, eat: 10, drink: 5 },
  sucre: { n: 'Sucre', p: 1 }, grains: { n: 'Café en grains', p: 4 }, legumes: { n: 'Légumes', p: 2, eat: 6 },
  sandwich: { n: 'Sandwich', p: 9, eat: 45 }, salade_comp: { n: 'Salade composée', p: 9, eat: 40, drink: 5 }, omelette: { n: 'Omelette', p: 8, eat: 40 },
  pates_bolo: { n: 'Pâtes bolognaise', p: 12, eat: 60 }, smoothie: { n: 'Smoothie', p: 8, drink: 40, eat: 15 }, cafe_maison: { n: 'Café maison', p: 5, drink: 20, sleep: 20 },
  soupe: { n: 'Soupe de légumes', p: 8, eat: 35, drink: 25 },
  plat: { n: 'Plat du jour', p: 15, eat: 80 }, dessert: { n: 'Dessert', p: 6, eat: 20 }, biere: { n: 'Boisson du bar', p: 5, drink: 30 }, croissant: { n: 'Croissant', p: 3, eat: 15 },
  medicament: { n: 'Médicament', p: 20, cure: true }, bandage: { n: 'Bandage', p: 8, heal: 30 }, savon: { n: 'Lingettes / savon', p: 4, wash: 40 },
  vitamines: { n: 'Vitamines', p: 10, heal: 10, sleep: 10 },
  pioche: { n: 'Pioche (récolte ×2)', p: 60, tool: true }, arrosoir: { n: 'Arrosoir (pousse ×2)', p: 25, tool: true },
  cle: { n: 'Clé à molette (répare +50 %)', p: 40, tool: true }, jerrycan: { n: 'Jerrycan (+30 % essence)', p: 15 },
};
const RECIPES = [
  ['sandwich', { pain: 1, fromage: 1, tomate: 1 }], ['salade_comp', { salade: 1, tomate: 1, legumes: 1 }], ['omelette', { oeuf: 2, fromage: 1 }],
  ['pates_bolo', { pates: 1, viande: 1, tomate: 1 }], ['smoothie', { fruits: 2, lait: 1 }], ['cafe_maison', { grains: 1, eau: 1, sucre: 1 }], ['soupe', { legumes: 2, eau: 1 }],
];
const FURN = [
  ['I_Sofa_01', 'Canapé', 220], ['I_Sofa_05', 'Canapé (couleur)', 220], ['I_Bed1_01', 'Lit simple', 180], ['I_Bed2_02', 'Lit double', 300],
  ['I_KitchenTable_01', 'Table de cuisine', 90], ['I_KitchenChair_01', 'Chaise', 30], ['I_RoomTable_01', 'Table basse', 70], ['I_TV', 'Télévision', 250],
  ['I_Library', 'Bibliothèque', 120], ['I_Lamp_01', 'Lampadaire', 40], ['I_Lamp_05', 'Lampe', 30], 
  ['I_Catpet_02', 'Tapis', 45], ['I_Catpet_05', 'Grand tapis', 60], ['I_Picture_02', 'Tableau', 50], ['I_PC_Table', 'Bureau', 110], ['I_PC', 'Ordinateur', 400],
  ['I_OfficeChair_01', 'Fauteuil de bureau', 80], ['I_Fireplace_01', 'Cheminée', 350], ['I_RoomFurniture_02', 'Commode', 130], ['I_ChristmasTree_01', 'Sapin de Noël', 60],
  ['I_Clock_03', 'Horloge', 35], ['I_Mirror_01', 'Miroir', 45], ['I_Washer_01', 'Lave-linge', 260], ['I_Bath', 'Baignoire', 300],
];
// plant shop catalogue (pack models only: interior pack pots and flowers, city pack planters and potted bushes)
const PLANTS = [['I_Flower_01', 'Plante d’intérieur n°1', 20], ['I_Flower_02', 'Plante verte', 25], ['I_Flower_03', 'Plante d’intérieur n°3', 25], ['I_Flower_04', 'Plante d’intérieur n°4', 30], ['I_Flower_05', 'Grande plante', 35], ['I_Flower_06', 'Plante d’intérieur n°6', 30], ['I_Flower_07', 'Plante d’intérieur n°7', 40], ['I_Pot_01', 'Pot de fleurs', 15], ['I_Pot_02', 'Petit pot de fleurs', 12],
  ['PlantPot_1_A', 'Jardinière 1A', 45], ['PlantPot_1_C', 'Jardinière 1C', 45], ['PlantPot_2_A', 'Jardinière 2A', 50], ['PlantPot_2_D', 'Jardinière 2D', 50], ['PlantPot_3_B', 'Jardinière 3B', 55], ['PlantPot_3_E', 'Jardinière 3E', 55], ['PlantPot_4_A', 'Jardinière 4A', 60], ['PlantPot_4_C', 'Jardinière 4C', 60], ['PlantPot_5_B', 'Jardinière 5B', 65], ['PlantPot_5_F', 'Jardinière 5F', 65],
  ['BushPot_1_A', 'Arbuste en pot A', 70], ['BushPot_1_B', 'Arbuste en pot B', 70], ['BushPot_1_C', 'Arbuste en pot C', 75], ['BushPot_1_D', 'Arbuste en pot D', 75], ['BushPot_1_E', 'Arbuste en pot E', 80], ['FlowerPot_5_1_A', 'Bac à fleurs', 40]];
const DECO_ALL = () => FURN.concat(PLANTS);
// the 5 cities: some vehicles, furniture and plants are sold only in one of them (fixed per model)
const CITY_KEYS = ['centre', 'nord', 'ouest', 'est', 'port'], CITY_NAME = { centre: 'Ville Principale', nord: 'Ville Nord', ouest: 'Ville Ouest', est: 'Ville Est', port: 'Ville Portuaire' };
function cityKeyAt(x, z) { let best = 'centre', bd = Math.hypot(x, z); for (const [k, [cx, cz]] of Object.entries(WORLD.cities)) { const d = Math.hypot(x - cx, z - cz); if (d < bd) { bd = d; best = k; } } return best; }
const exclusiveCity = (name) => { const h = keyHash('x' + name) >>> 0; return h % 3 === 0 ? CITY_KEYS[(h >>> 4) % 5] : null; };
const soldHere = (name, x, z) => { const e = exclusiveCity(name); return !e || e === cityKeyAt(x, z); };
const have = (id) => (L.inv[id] || 0) + (id === 'legumes' ? (J.inv.legumes || 0) : 0);
function take(id, n = 1) { let a = Math.min(L.inv[id] || 0, n); L.inv[id] = (L.inv[id] || 0) - a; if (!L.inv[id]) delete L.inv[id]; n -= a; if (n > 0 && id === 'legumes') { J.inv.legumes -= n; if (!J.inv.legumes) delete J.inv.legumes; } }
function give(id, n = 1) { L.inv[id] = (L.inv[id] || 0) + n; }
const itemName = (id) => id.startsWith('F:') ? (DECO_ALL().find(f => f[0] === id.slice(2)) || [0, id.slice(2)])[1] : (ITEMS[id] ? ITEMS[id].n : id);
// ---- money (cash first, then bank card)
function payMoney(n) {
  if (M.money + L.bank < n) { banner('Pas assez d’argent (' + n + ' $)', 1500); return false; }
  const c = Math.min(M.money, n); M.money -= c; L.bank -= n - c; updateMissionHud(); return true;
}

// ---- generic menu
const UI = { open: false };
window._openMenu = (...a) => openMenu(...a);
// UI pack icons (user's low-poly icon pack, dist/ui) used to illustrate menus, sections and rows
const UICON = { cash: 'Cash', card: 'Credit_Card', house: 'Blue_House', box: 'Box', cart: 'Cart', burger: 'Burger', pizza: 'Pizza', heart: 'Heart', hammer: 'Hammer', star: 'Star', pin: 'Location_Pin', ok: 'Checkmark', no: 'X', warn: 'Exclamation_Mark', leaf: 'Leaf', bolt: 'Lighting', scroll: 'Scroll', planet: 'Planet', cloud: 'Cloud', clock: 'zx_clock' };
const uicon = (k) => 'ui/' + (UICON[k] || k) + '.png';
const ICON_RULES = [[/banque|💳|🏦|prêt|compte|finance|📈|assurance/i, 'card'], [/💵|\$|achet|vend|loyer|salaire|paie/i, 'cash'], [/🏠|🏢|immob|appart|maison|hôtel|🛎️|🔑|résid/i, 'house'], [/📦|entrepôt|dépôt|stock|fret|colis/i, 'box'],
  [/🛒|supermarch|épicerie|course|magasin|🛍️/i, 'cart'], [/🍕|pizza|livr/i, 'pizza'], [/🍽️|🍔|resto|repas|plat|café|☕|manger/i, 'burger'], [/🏥|💊|pharmac|soin|santé|urgence|médec|hôpital/i, 'heart'],
  [/🔧|garage|répar|usine|🏭|travail|emploi|💼|métier/i, 'hammer'], [/📍|gps|aller|taxi|✈️|vol|aéroport|🚆|train|gare/i, 'pin'], [/🚔|police|mairie|📜|permis|amende|contrat|📋/i, 'scroll'], [/⭐|niveau|formation|sport|🏀/i, 'star'], [/⛽|station|essence|électri/i, 'bolt']];
const iconFor = (s) => { for (const [re, k] of ICON_RULES) if (re.test(s)) return k; return null; };
// splits "🍕 Pizza — 6 $ (détail)" into an emoji, a title, a price and a detail line
function parseRow(t) {
  let s = String(t), emo = '', m = s.match(/^(\p{Extended_Pictographic}[️‍\p{Extended_Pictographic}]*)\s*/u); if (m) { emo = m[1]; s = s.slice(m[0].length); }
  let price = '', det = ''; const parts = s.split(' — '); let title = parts[0];
  for (const p of parts.slice(1)) { const pm = p.match(/^([+−-]?\s?[\d\s ., ]+\s?\$(?:\s?\/\s?\w+)?)(.*)$/u); if (pm && !price) { price = pm[1].trim(); if (pm[2].trim()) det += (det ? ' · ' : '') + pm[2].trim().replace(/^[(·,]\s*|\)$/g, ''); } else det += (det ? ' · ' : '') + p; }
  if (!price) { const pm = title.match(/^(.*?)\s*(?:·|:)\s*([+−-]?[\d\s ., ]+\s?\$)\s*$/u); if (pm) { title = pm[1]; price = pm[2]; } }
  const pr = title.match(/^(.*?)\s*\(([^)]*)\)\s*$/); if (pr && pr[1]) { title = pr[1]; det = pr[2] + (det ? ' · ' + det : ''); }
  return { emo, title, price, det };
}
const priceNum = (p) => { const n = +String(p).replace(/[^\d,.]/g, '').replace(/[ ,.](?=\d{3}\b)/g, '').replace(',', '.'); return Number.isFinite(n) ? n : 0; };
// toasts: clear confirmation of what just happened (purchase validated, money received, GPS set…)
function toast(text, kind = 'ok', ms = 2200) {
  let box = document.getElementById('toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.append(box); }
  const el = document.createElement('div'); el.className = 'toast ' + kind; const ic = kind === 'ok' ? 'ok' : kind === 'bad' ? 'no' : kind === 'gain' ? 'cash' : kind === 'gps' ? 'pin' : 'warn';
  el.innerHTML = '<img src="' + uicon(ic) + '"><span></span>'; el.lastChild.textContent = text; box.append(el);
  while (box.children.length > 4) box.firstChild.remove();
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 350); }, ms);
}
window._toast = toast;
const walletOf = () => M.money + L.bank;
function snapUI() { return { w: walletOf(), cash: M.money, inv: JSON.stringify(L.inv) + JSON.stringify(J.inv), gps: L.gps ? L.gps.x + ',' + L.gps.z : '', ban: (document.getElementById('banner') || {}).textContent, home: L.home, hotel: JSON.stringify(L.hotel || 0), props: (L.props || []).length, cars: (L.owned || []).length, job: J.job, task: J.task && J.task.goal }; }
// tells the player what a click did, row by row
function feedback(b, r, s0) {
  const s1 = snapUI(), dw = s1.w - s0.w, ban = s1.ban !== s0.ban && s1.ban ? s1.ban : '';
  if (/Pas assez|impossible|refus|déjà|Il faut|Ce n’est pas/i.test(ban)) { b.classList.add('nope'); setTimeout(() => b.classList.remove('nope'), 600); toast(ban, 'bad'); return; }
  const what = parseRow(r.t).title;
  if (dw < 0 && (s1.inv !== s0.inv || s1.props !== s0.props || s1.cars !== s0.cars || s1.hotel !== s0.hotel || /achet|commander|réserv|louer|acquér|payer|souscri|abonn|consult|soin|formation|plein|répar/i.test(r.t))) toast('Acheté : ' + what + ' · −' + (-dw).toLocaleString('fr-FR') + ' $', 'ok');
  else if (dw < 0) toast(what + ' · −' + (-dw).toLocaleString('fr-FR') + ' $', 'ok');
  else if (dw > 0) toast(what + ' · +' + dw.toLocaleString('fr-FR') + ' $', 'gain');
  else if (s1.cash !== s0.cash) toast(what + ' · liquide ' + s1.cash.toLocaleString('fr-FR') + ' $ · banque ' + L.bank.toLocaleString('fr-FR') + ' $', 'ok');
  else if (s1.gps !== s0.gps && s1.gps) toast('GPS activé : ' + (L.gpsLabel || what), 'gps');
  else if (s1.inv !== s0.inv) toast(ban || ('Fait : ' + what), 'ok');
  else if (s1.job !== s0.job || s1.task !== s0.task) toast(ban || ('Mission : ' + what), 'ok');
  else if (ban) toast(ban, 'info');
  else return;
  b.classList.add('done'); setTimeout(() => b.classList.remove('done'), 900);
}
function openMenu(title, rows, sub = '') {
  UI.open = true; keys.clear(); if (document.pointerLockElement) document.exitPointerLock();
  const m = document.getElementById('menu'); const sc = m.querySelector('.ml') ? m.querySelector('.ml').scrollTop : 0, same = m._title === title; m._title = title;
  m.style.display = 'flex'; m.innerHTML = '';
  const h = document.createElement('div'); h.className = 'mh'; const ik = iconFor(title);
  h.innerHTML = (ik ? '<img class="mhi" src="' + uicon(ik) + '">' : '') + '<div class="mht"><b></b><small></small></div><div class="wal"><span><img src="' + uicon('cash') + '">' + M.money.toLocaleString('fr-FR') + ' $</span><span><img src="' + uicon('card') + '">' + L.bank.toLocaleString('fr-FR') + ' $</span></div>';
  h.querySelector('b').textContent = title.replace(/^\p{Extended_Pictographic}️?\s*/u, ''); h.querySelector('small').textContent = sub; m.append(h);
  const list = document.createElement('div'); list.className = 'ml';
  let sec = null;
  for (const r of rows) {
    if (r.sep) { const s = document.createElement('div'); s.className = 'msec'; const k = iconFor(r.sep); s.innerHTML = (k ? '<img src="' + uicon(k) + '">' : '') + '<span></span>'; s.lastChild.textContent = r.sep; list.append(s); sec = null; continue; }
    const P = parseRow(r.t), btn = document.createElement('button'); btn.className = 'mrow' + (r.img || r.pic ? ' mimg' : ''); if (r.dis) btn.disabled = true;
    const th = r.pic || (r.img ? itemThumb(r.img) : null), k = !th && !P.emo ? iconFor(r.t) : null;
    btn.innerHTML = '<span class="ri">' + (th ? '<img src="' + th + '">' : P.emo && !r.pic ? '<i>' + P.emo + '</i>' : r.img ? '<i>' + (ITEM_EMOJI[r.img] || '📦') + '</i>' : k ? '<img src="' + uicon(k) + '">' : '<i>›</i>') + '</span><span class="rt"><b></b><small></small></span>' + (P.price ? '<em></em>' : '');
    btn.querySelector('b').textContent = P.title; btn.querySelector('small').textContent = P.det; if (!P.det) btn.querySelector('small').remove();
    if (P.price) { const e = btn.querySelector('em'); e.textContent = P.price; if (/^\+/.test(P.price)) e.className = 'gain'; else if (r.dis && priceNum(P.price) > walletOf()) { e.className = 'short'; btn.title = 'Pas assez d’argent'; } }
    btn.onclick = () => { const s0 = snapUI(); r.fn(); feedback(btn, r, s0); if (UI.open && r.keep !== false && m._refresh) m._refresh(); updateNeedsHud(); };
    list.append(btn);
  }
  m.append(list); if (same) list.scrollTop = sc;
  const c = document.createElement('button'); c.className = 'mc'; c.textContent = 'Fermer (Échap)'; c.onclick = closeMenu; m.append(c);
}
function closeMenu() { UI.open = false; const m = document.getElementById('menu'); m.style.display = 'none'; m._refresh = null; }
function menu(fn) { const m = document.getElementById('menu'); m._refresh = fn; fn(); }
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && document.getElementById('inv')) { closeInv(); return; }
  if (e.code === 'Escape' && !UI.open && !L.placing && !PH.open && game.on) { togglePause(); return; }
  if (e.code === 'Escape') { if (UI.open) closeMenu(); else if (L.placing) cancelPlace(); }
  if (!game.on || UI.open) return;
  if (e.code === 'KeyI') openInventory();
  if (e.code === 'KeyP') openPossessions();
  if (e.code === 'KeyR' && L.placing) { L.placing.rot += e.shiftKey ? -Math.PI / 12 : Math.PI / 12; decoCheck(); }
  if (L.placing && (e.code === 'PageUp' || e.code === 'PageDown')) { L.placing.y = Math.max(0, Math.min(2.4, L.placing.y + (e.code === 'PageUp' ? 0.1 : -0.1))); decoCheck(); }
  if (e.code === 'KeyX') pickFurniture();
});

// ---- inventory
function inCuisine() { return inside && ['appart', 'resto'].includes(inside.door.type); }
// ---- product pictures: each item is drawn from its own 3D model of the packs (rendered once, cached as an image)
const ITEM_MODEL = {
  eau: ['G_Bottle_1', 'G_Bottle_2'], soda: ['G_Can_1', 'G_Can_2'], cafe: ['R_Coffy_A', 'G_Cofe_Cup_1'], lait: ['R_Milk_1_A', 'G_Milk_1'], jus: ['G_Juice_Carton_1'],
  pain: ['Bread_1_A', 'R_Bread_1'], fromage: ['G_Cheese_1'], tomate: ['G_Tomato'], salade: ['CR_crate_lettuce'], oeuf: ['R_Egg'], pates: ['G_Food_Box'], viande: ['R_Steak_Ready', 'G_Meat_4'],
  fruits: ['G_Apple_1', 'G_Orange'], sucre: ['Jar_1_A'], grains: ['Jar_2_A'], legumes: ['G_Carrot', 'CR_crate_carrots'], sandwich: [], salade_comp: [], omelette: ['R_Egg_Ready', 'R_Eggs_Ready'],
  pates_bolo: [], smoothie: [], cafe_maison: ['R_Coffy_B', 'Mug_1_A'], soupe: [], plat: ['R_Dish_3_Ready'], dessert: ['R_Cake_3_Ready', 'Cake_1_A'], biere: ['G_Bottle_4'],
  croissant: ['G_Croissant'], medicament: ['G_Pills_1'], bandage: ['G_Pills_3'], savon: ['G_Solid_Soap_1', 'G_Fluid_Soap_1'], vitamines: ['G_Pills_2'],
  pioche: ['T_pickaxe'], arrosoir: ['T_bucket_metal'], cle: ['T_wrench_A'], jerrycan: ['K_Fuel_A_Jerrycan'],
};
const ITEM_EMOJI = { sandwich: '🥪', salade_comp: '🥗', pates_bolo: '🍝', soupe: '🍲', smoothie: '🥤' };
const itemModel = (id) => id.startsWith('F:') ? (proto[id.slice(2)] ? id.slice(2) : null) : ((ITEM_MODEL[id] || []).find(n => proto[n]) || null);
const THUMB = {}; let thumbRT = null, thumbScene = null, thumbCam = null;
function ensureThumb() { if (thumbRT) return; thumbRT = new THREE.WebGLRenderTarget(128, 128); thumbScene = new THREE.Scene(); thumbScene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 2.2)); const dl = new THREE.DirectionalLight(0xffffff, 1.6); dl.position.set(2, 3, 2); thumbScene.add(dl); thumbCam = new THREE.PerspectiveCamera(30, 1, 0.01, 100); }
function itemThumb(id) {
  if (THUMB[id] !== undefined) return THUMB[id];
  const nm = itemModel(id); if (!nm) return THUMB[id] = null;
  try {
    ensureThumb();
    if (false) { thumbRT = new THREE.WebGLRenderTarget(128, 128); thumbScene = new THREE.Scene(); thumbScene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 2.2)); const dl = new THREE.DirectionalLight(0xffffff, 1.6); dl.position.set(2, 3, 2); thumbScene.add(dl); thumbCam = new THREE.PerspectiveCamera(30, 1, 0.01, 100); }
    const o = makeObject(nm); thumbScene.add(o); const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), r = b.getSize(new THREE.Vector3()).length() / 2 || 0.2;
    thumbCam.position.set(c.x + r * 2.2, c.y + r * 1.6, c.z + r * 2.6); thumbCam.lookAt(c); thumbCam.near = r * 0.05; thumbCam.far = r * 20; thumbCam.updateProjectionMatrix();
    const prev = renderer.getRenderTarget(), pc = renderer.getClearColor(new THREE.Color()), pa = renderer.getClearAlpha(); renderer.setRenderTarget(thumbRT); renderer.setClearColor(0x000000, 0); renderer.clear(); renderer.render(thumbScene, thumbCam);
    const px = new Uint8Array(128 * 128 * 4); renderer.readRenderTargetPixels(thumbRT, 0, 0, 128, 128, px); renderer.setRenderTarget(prev); renderer.setClearColor(pc, pa); thumbScene.remove(o);
    const cv = document.createElement('canvas'); cv.width = cv.height = 128; const g = cv.getContext('2d'), im = g.createImageData(128, 128);
    for (let y = 0; y < 128; y++) im.data.set(px.subarray((127 - y) * 512, (128 - y) * 512), y * 512); g.putImageData(im, 0, 0);
    return THUMB[id] = cv.toDataURL();
  } catch (e) { return THUMB[id] = null; }
}
const itemPrice = (id) => id.startsWith('F:') ? ((DECO_ALL().find(f => f[0] === id.slice(2)) || [])[2] || 0) : ((ITEMS[id] || {}).p || 0);
function sellItem(id) {
  if (!inside) { banner('Vends tes objets dans un magasin (entre dans une boutique)', 1800); return; }
  const v = Math.max(1, Math.floor(itemPrice(id) * 0.5)); take(id); if (L.carry === id && !L.inv[id]) { L.carry = null; updateCarry(); }
  M.money += v; updateMissionHud(); banner('💰 Vendu : ' + itemName(id) + ' +' + v + ' $', 1500);
}
async function openInventory() {
  if (document.getElementById('inv')) { closeInv(); return; }
  if (!ipackDone) { banner('Chargement des objets…', 900); await loadInteriorPack(); ipackDone = true; for (const k in THUMB) if (!THUMB[k]) delete THUMB[k]; }
  const ov = document.createElement('div'); ov.id = 'inv'; document.body.append(ov); UI.open = true; keys.clear(); if (document.pointerLockElement) document.exitPointerLock();
  const draw = () => {
    const ids = Object.keys(L.inv).filter(k => L.inv[k] > 0);
    ov.innerHTML = '<div class="invw"><div class="invh"><b>🎒 Inventaire</b><span>' + M.money + ' $ · ' + ids.length + ' objet' + (ids.length > 1 ? 's' : '') + '</span><button class="invx">✕</button></div><div class="invg"></div><div class="inva"></div><div class="invf"><button class="invr">👩‍🍳 Recettes & sac de travail</button></div></div>';
    const grid = ov.querySelector('.invg'), act = ov.querySelector('.inva');
    if (!ids.length) grid.innerHTML = '<p class="inve">Inventaire vide — achète des produits dans les magasins.</p>';
    for (const id of ids) {
      const c = document.createElement('div'); c.className = 'invc' + (L.carry === id ? ' on' : ''); const th = itemThumb(id), it = ITEMS[id] || {};
      c.innerHTML = (th ? '<img src="' + th + '">' : '<i>' + (id.startsWith('F:') ? '🪑' : it.tool ? '🛠️' : '📦') + '</i>') + '<s>×' + L.inv[id] + '</s><u>' + itemName(id) + '</u>';
      c.onclick = () => { grid.querySelectorAll('.invc').forEach(q => q.classList.remove('sel')); c.classList.add('sel'); actions(id); };
      grid.append(c);
    }
    const actions = (id) => {
      const it = ITEMS[id] || {}, A = [];
      if (id.startsWith('F:')) A.push(['🪑 Placer chez moi', () => { closeInv(); startPlace(id); }]);
      if (it.eat || it.drink || it.heal || it.cure || it.wash || it.sleep) A.push([(it.drink && !it.eat ? '🥤 Boire' : it.eat ? '🍽️ Manger' : '✨ Utiliser'), () => { useItem(id); draw(); }]);
      if (id === 'jerrycan') A.push(['⛽ Utiliser sur le véhicule', () => { useItem(id); draw(); }]);
      if (id === 'cle') A.push(['🔧 Réparer le véhicule', () => { useItem(id); draw(); }]);
      if (!id.startsWith('F:') && !it.tool) A.push([L.carry === id ? '✋ Ranger (ne plus porter)' : '✋ Porter dans les mains', () => { L.carry = L.carry === id ? null : id; updateCarry(); draw(); }]);
      if (!id.startsWith('F:')) A.push(['⬇️ Déposer par terre', () => { dropItem(id); draw(); }]);
      A.push(['💰 Vendre (' + Math.max(1, Math.floor(itemPrice(id) * 0.5)) + ' $)' + (inside ? '' : ' — en magasin'), () => { sellItem(id); draw(); }, !inside]);
      act.innerHTML = '<b>' + itemName(id) + '</b><small>' + [it.eat && ('🍔 +' + it.eat), it.drink && ('💧 +' + it.drink), it.heal && ('❤️ +' + it.heal), it.sleep && ('😴 +' + it.sleep), it.wash && ('🧼 +' + it.wash), it.cure && '💊 guérit', it.tool && 'outil équipé'].filter(Boolean).join(' · ') + '</small>';
      for (const [txt, fn, dis] of A) { const b = document.createElement('button'); b.textContent = txt; b.onclick = fn; if (dis) b.className = 'dis'; act.append(b); }
    };
    ov.querySelector('.invx').onclick = closeInv; ov.querySelector('.invr').onclick = () => { closeInv(); openInventoryList(); };
  };
  draw();
}
function closeInv() { const o = document.getElementById('inv'); if (o) o.remove(); UI.open = false; }
function openInventoryList() {
  menu(() => {
    const rows = [];
    const ids = Object.keys(L.inv).filter(k => L.inv[k] > 0);
    if (!ids.length && !Object.keys(J.inv).length) rows.push({ sep: 'Inventaire vide' });
    for (const id of ids) {
      const it = ITEMS[id] || {};
      const label = itemName(id) + ' ×' + L.inv[id];
      if (id.startsWith('F:')) rows.push({ t: '🪑 ' + label + ' — placer chez moi', fn: () => { closeMenu(); startPlace(id); } });
      else if (it.eat || it.drink || it.heal || it.cure || it.wash || it.sleep) rows.push({ t: (it.drink && !it.eat ? '🥤 ' : '🍽️ ') + label + ' — utiliser', fn: () => useItem(id) });
      else if (id === 'jerrycan') rows.push({ t: '⛽ ' + label + ' — utiliser sur le véhicule', fn: () => useItem(id) });
      else if (id === 'cle') rows.push({ t: '🔧 ' + label + ' — réparer le véhicule', fn: () => useItem(id) });
      else rows.push({ t: (it.tool ? '🛠️ ' : '📦 ') + label + (it.tool ? ' (équipé)' : ''), fn: () => {}, dis: true });
      if (!id.startsWith('F:') && !it.tool) rows.push({ t: '   ↳ déposer par terre', fn: () => dropItem(id) });
      if (!it.tool && !id.startsWith('F:')) rows.push({ t: '   ↳ porter dans les mains', fn: () => { L.carry = id; closeMenu(); banner('Tu portes : ' + itemName(id), 1200); updateCarry(); } });
    }
    const work = Object.entries(J.inv).map(([k, v]) => v + ' ' + k).join(', ');
    if (work) rows.push({ sep: 'Sac de travail : ' + work });
    rows.push({ sep: inCuisine() ? 'Cuisine (recettes)' : 'Recettes — va dans une cuisine (appartement, restaurant)' });
    for (const [out, ing] of RECIPES) {
      const ok = inCuisine() && Object.entries(ing).every(([k, n]) => have(k) >= n);
      rows.push({ t: '👩‍🍳 ' + ITEMS[out].n + ' = ' + Object.entries(ing).map(([k, n]) => n + ' ' + itemName(k)).join(' + '), dis: !ok, fn: () => { for (const [k, n] of Object.entries(ing)) take(k, n); give(out); banner('Préparé : ' + ITEMS[out].n, 1200); } });
    }
    openMenu('🎒 Inventaire', rows, 'I : inventaire · P : possessions');
  });
}
function useItem(id) {
  const it = ITEMS[id], n = L.needs;
  if (id === 'jerrycan' || id === 'cle') {
    const car = player.inCar || nearestOwnCar(); if (!car) { banner('Approche-toi d’un véhicule', 1200); return; }
    if (id === 'jerrycan') car.fuel = Math.min(100, (car.fuel ?? 100) + 30); else car.hp = Math.min(100, (car.hp ?? 100) + 50);
    if (id === 'jerrycan') take(id); banner(id === 'jerrycan' ? '⛽ +30 % d’essence' : '🔧 Véhicule réparé', 1200); return;
  }
  take(id);
  if (it.eat) n.faim = Math.min(100, n.faim + it.eat); if (it.drink) n.soif = Math.min(100, n.soif + it.drink);
  if (it.heal) n.sante = Math.min(hpMax(), n.sante + it.heal); if (it.sleep) n.sommeil = Math.min(100, n.sommeil + it.sleep);
  if (it.wash) n.hygiene = Math.min(100, n.hygiene + it.wash); if (it.cure) { L.sick = false; banner('💊 Tu es guéri', 1400); }
}
function nearestOwnCar() { let b = null, bd = 5; for (const c of parkedPlayerCars) { const d = c.obj.position.distanceTo(player.pos); if (d < bd) { bd = d; b = c; } } return b; }

// ---- drop / pick up / carry
let carryMesh = null;
function updateCarry() {
  if (carryMesh) { carryMesh.parent && carryMesh.parent.remove(carryMesh); carryMesh = null; }
  if (!L.carry || !player.ch) return;
  const nm = itemModel(L.carry);
  if (nm) { carryMesh = makeObject(nm); const s = new THREE.Box3().setFromObject(carryMesh).getSize(new THREE.Vector3()), k = Math.min(1, 0.4 / Math.max(s.x, s.y, s.z, 0.01)); carryMesh.scale.setScalar(k); carryMesh.position.set(0, 0.95, 0.35); }
  else { carryMesh = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.3, 0.3), new THREE.MeshStandardMaterial({ color: 0xc8a165 })); carryMesh.position.set(0, 1.0, 0.35); }
  player.ch.o.add(carryMesh);
}
function dropItem(id) {
  take(id); if (L.carry === id && !L.inv[id]) { L.carry = null; updateCarry(); }
  const model = itemModel(id) || (proto['K_Containers_Box_Small'] ? 'K_Containers_Box_Small' : null);
  const o = model ? makeObject(model) : new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 0.4), new THREE.MeshStandardMaterial({ color: 0xc8a165 }));
  o.position.set(player.pos.x + Math.sin(player.heading) * 0.8, player.pos.y, player.pos.z + Math.cos(player.heading) * 0.8); scene.add(o);
  L.drops.push({ id, o }); banner('Déposé : ' + itemName(id), 1000);
}
function nearDrop() { return L.drops.find(d => d.o.position.distanceTo(player.pos) < 1.6); }

// ---- benches (sit) & home spots
const benches = [];
function registerBench(x, z, rot) { benches.push({ x, z, rot }); }
function nearBench() { return benches.find(b => Math.hypot(b.x - player.pos.x, b.z - player.pos.z) < 1.6); }
function sit(b) { L.sitting = b; player.pos.set(b.x, player.pos.y, b.z); player.heading = b.rot; banner('Assis · E pour te lever', 1200); }

// ---- services on doors
const SERVICES = {
  banque: { label: '🏦 Banque', color: '#1565c0', n: 3 }, pharmacie: { label: '💊 Pharmacie', color: '#2e7d32', n: 3 },
  supermarche: { label: '🛒 Supermarché', color: '#ef6c00', n: 3, interior: 'epicerie' }, cafe: { label: '☕ Café / Bar', color: '#6d4c41', n: 4, interior: 'resto' },
  meubles: { label: '🪑 Magasin de meubles', color: '#8e24aa', n: 2 }, emploi: { label: '👔 Agence d’emploi', color: '#3949ab', n: 2 },
  immobilier: { label: '🏠 Agence immobilière', color: '#00897b', n: 2 }, mairie: { label: '🏛️ Mairie', color: '#5d4037', n: 1 },
  police: { label: '🚓 Commissariat', color: '#0d47a1', n: 2 }, bureaux: { label: '💼 Bureaux', color: '#455a64', n: 4 },
  concession: { label: '🚗 Concession auto', color: '#c62828', n: 2 }, hotel: { label: '🏨 Hôtel', color: '#00897b', n: 3 }, pub: { label: '📣 Agence de publicité', color: '#d81b60', n: 1 }, assurance: { label: '🛡️ Assurance auto', color: '#00838f', n: 2 }, station: { label: '⛽ Station-service', color: '#f9a825', n: 0 }, finance: { label: '📈 Finance · Bourse', color: '#2e7d32', n: 1 },
};
// each business goes to a building whose model fits it: shops and cafés in low street-front buildings,
// offices, bank, insurance and agencies in the tall towers, town hall / police / hotel in mid-rise blocks
SERVICES.fleuriste = { label: '🌿 Fleuriste · plantes', color: '#43a047', n: 1 };
const SERVICE_FIT = { fleuriste: 'low', pub: 'tall', cafe: 'low', supermarche: 'low', pharmacie: 'low', meubles: 'low', banque: 'tall', assurance: 'tall', bureaux: 'tall', immobilier: 'tall', emploi: 'tall', hotel: 'mid', mairie: 'mid', police: 'mid', finance: 'tall', concession: 'low', station: 'any' };
function doorBuilding(d) {
  const px = d.x - d.out[0] * 1.5, pz = d.z - d.out[1] * 1.5;
  const p = placed.find(p => px >= p.x0 - 0.5 && px <= p.x1 + 0.5 && pz >= p.z0 - 0.5 && pz <= p.z1 + 0.5 && proto[p.nm]);
  return p ? { nm: p.nm, h: proto[p.nm].bb.max.y, p } : { nm: null, h: 10 };
}
const ZM = new THREE.Matrix4().makeScale(0, 0, 0);
// room for model M on the lot behind door d: lot width, and depth up to the buildings of the opposite row (courtyard kept >= 1 m)
function lotRoom(d, M) {
  const P = d.bld && d.bld.p; if (!P || !M) return { ok: false };
  const want = d.out[1] < 0 ? Math.PI : 0, rt = faceRot(M, want), f = footprint(M, rt), w = f.maxx - f.minx, dd = f.maxz - f.minz;
  let ld = 40; if (!P.tower) { let opp = 0; for (const q of placed) if (q !== P && q.cz === P.cz && q.side && q.side !== P.side && q.x0 < P.x1 && q.x1 > P.x0) opp = Math.max(opp, q.z1 - q.z0); ld = 40 - opp - 1; if (P.park) ld = Math.min(ld, P.park); }
  return { ok: w <= P.x1 - P.x0 + 0.4 && dd <= ld, rt, f, w, dd };
}
// replace the building behind a door by the reserved model of its type (same lot, facade on the same street)
function swapBuilding(d, kind) {
  const P = d.bld && d.bld.p; let M = desigModel(kind); if (!P || !M || P.r1 === undefined) return false;
  if (modelBase(P.nm) === DESIG[kind] || (DESIG_ALT[kind] || []).includes(modelBase(P.nm))) return true;
  let L = lotRoom(d, M); for (const b of (L.ok ? [] : DESIG_ALT[kind] || [])) { const M2 = proto[b + '_A'] ? b + '_A' : proto[b] ? b : null; if (!M2) continue; const L2 = lotRoom(d, M2); if (L2.ok) { M = M2; L = L2; break; } }
  if (!L.ok) return false; const { rt, f, w, dd } = L;
  for (let i = P.r0; i < P.r1; i++) { const r = PUTREC[i]; if (r.key) buckets.get(r.key).mats[r.idx] = ZM; PUTLOG[r.log] = ['__gone', 0, 0, 0, 0, 1]; }
  for (let i = P.c0; i < P.c1; i++) extraCols[i] = [0, 0, 0, 0];
  for (let i = P.s0; i < P.s1; i++) smokers[i].set(0, -999, 0); // smoke of removed roof chimneys
  const x0 = (P.x0 + P.x1) / 2 - w / 2, z0 = P.side === 'N' ? P.z0 : P.z1 - dd;
  put._raw = true; putAt(M, x0, z0, SW, rt); roofProps(x0, z0, f, M, rt); put._raw = false;
  Object.assign(P, { nm: M, x0, z0, x1: x0 + w, z1: z0 + dd }); d.bld = { nm: M, h: proto[M].bb.max.y, p: P };
  return true;
}
function desigFallback(kind) { /* when the designated model is too big for any lot: biggest storefront-style model of the user's pack that fits */ return null; }
let DSIGN = +(new URLSearchParams(location.search).get('dsign') || -1);
// nothing tall or bulky in front of a door, in every town: poles, gantry legs, lamps, trees, signs, bins, benches… within 1.6 m either side and 3.5 m out
const DOOR_BLOCK = /^(SignHolder|Lights_|StreetLamp|Lamp_Court|Tree_|Trashbin|BinB|BinG|Hydrant|Bench_|PostBox|NewspaperH|Parkomat|BikePlace|Bilboard|Kiosk|FoodCart|PlantPot|BushPot|FlowerPot|Bush_|RoadSign|Sign_|Cone_|Bollard|Mailbox|Fountain|BusStop|RW_electric_pole)/;
function propPoints(n, x, z, rot) { if (/^SignHolder_4/.test(n)) { const c = Math.cos(rot), s = Math.sin(rot); return [-4.4, 4.4].map(lz => [x + 0.4 * c + lz * s, z - 0.4 * s + lz * c]); } return [[x, z]]; }
function doorFrontHit(d, px, pz) { const ox = d.out[0], oz = d.out[1], rx = px - d.x, rz = pz - d.z, out = rx * ox + rz * oz, lat = Math.abs(rx * -oz + rz * ox); return out > -0.4 && out < 4.2 && lat < 2.8; }
function doorClear() { let n = 0; const DS = doors.filter(d => !d.unit && d.out);
  for (const r of PUTREC) { const L = PUTLOG[r.log]; if (!L || !r.key || !DOOR_BLOCK.test(L[0]) || L[2] > 3) continue;
    const pts = propPoints(L[0], L[1], L[3], L[4]); if (DS.some(d => Math.abs(d.x - L[1]) < 12 && Math.abs(d.z - L[3]) < 12 && pts.some(([px, pz]) => doorFrontHit(d, px, pz)))) { hideInstance({ key: r.key, idx: r.idx }); PUTLOG[r.log] = ['__gone', 0, 0, 0, 0, 1];
      for (const [px, pz] of pts) { for (const A of [propCols, extraCols]) for (let i = A.length - 1; i >= 0; i--) { const c = A[i]; if (c && px > c[0] - 0.05 && px < c[2] + 0.05 && pz > c[1] - 0.05 && pz < c[3] + 0.05) A.splice(i, 1, [0, 0, 0, 0]); } } n++; } }
  console.log('DOORCLEAR hidden=' + n); return n; }
function assignServices() {
  if (/bsize/.test(location.search)) { const out = []; for (const n of Object.keys(proto).filter(n => /^Building_\d+(_\d+)?_A$/.test(n)).sort()) { const f = footprint(n, 0); out.push(n + ':' + (f.maxx - f.minx).toFixed(0) + 'x' + (f.maxz - f.minz).toFixed(0) + 'h' + proto[n].bb.max.y.toFixed(0)); } for (let i = 0; i < out.length; i += 8) console.log('BSZ ' + out.slice(i, i + 8).join(' ')); }
  for (const d of doors) d.bld = doorBuilding(d);
  const fit = (d, want) => { const h = d.bld.h; return want === 'low' ? (h < 14 ? 0 : h < 22 ? 1 : 3) : want === 'tall' ? (h >= 24 ? 0 : h >= 16 ? 1 : 3) : want === 'mid' ? (h >= 12 && h < 32 ? 0 : 2) : 0; };
  const regions = [{ main: true, in: (d) => Math.abs(d.x) < HALF + 6 && Math.abs(d.z) < HALF + 6 }].concat(TOWNS.map(T => ({ in: (d) => Math.abs(d.x - T.x) < T.h + 6 && Math.abs(d.z - T.z) < T.h + 6 })));
  for (const RG of regions) for (const [kind, s] of Object.entries(SERVICES)) for (let c = doors.filter(d => d.service === kind && RG.in(d)).length; c < (RG.main ? s.n : Math.min(1, s.n)); c++) {
    const want = SERVICE_FIT[kind] || 'any';
    const M = desigModel(kind), fm = M && footprint(M, 0), mw = fm ? Math.min(fm.maxx - fm.minx, fm.maxz - fm.minz) : 0;
    let best = null, bs = 1e9; for (const d of doors) { if (d.service || d.type === 'lobby' || d.unit || d.village || !RG.in(d)) continue; const P = d.bld.p; const room = !M || lotRoom(d, M).ok || (DESIG_ALT[kind] || []).some(b => { const M2 = proto[b + '_A'] ? b + '_A' : proto[b] ? b : null; return M2 && lotRoom(d, M2).ok; }) ? 0 : 1; const sc = room * 1000 + ((d.id * 7919 + c * 31 + kind.length * 13) % 97); if (sc < bs) { bs = sc; best = d; } }
    if (!best) break; best.service = kind; best.type = s.interior || 'service'; if (M && !swapBuilding(best, kind)) { const f0 = footprint(M, 0), P = best.bld.p; console.log('DESIG nofit ' + kind + ' model ' + (f0.maxx - f0.minx).toFixed(1) + 'x' + (f0.maxz - f0.minz).toFixed(1) + ' lot ' + (P ? (P.x1 - P.x0).toFixed(1) + 'x' + (P.z1 - P.z0).toFixed(1) + (P.tower ? 'T' : '') : 'none')); }
  }
  // non-business doors: restaurants and grocers at street level, flats in the taller buildings
  const TYPEK = { resto: 'resto', epicerie: 'epicerie', jouets: 'jouets', entrepot: 'warehouse' };
  for (const d of doors) if (!d.service && TYPEK[d.type] && !d.unit && !d.village) { if (!swapBuilding(d, TYPEK[d.type])) d.type = 'appart'; }
  { const c = {}; for (const d of doors) { const k = d.service || d.type; c[k] = (c[k] || 0) + 1; } console.log('DESIG count ' + JSON.stringify(c)); }
  { const DOFF = { Building_19: 2.3 }; /* metres from the facade centre to the model's real door, along the facade */ for (const d of doors) { const b = d.bld && d.bld.nm && modelBase(d.bld.nm), fam = b && b.replace(/_\d+$/, ''); const o = DOFF[fam]; if (!o || d._doff) continue; d._doff = 1; d.x += -d.out[1] * o * DSIGN; d.z += d.out[0] * o * DSIGN; } }
  doorClear();
  for (const d of doors) if (d.service === 'cafe' || (d.type === 'resto' && !d.service)) buildTerrace(d);
  // street props of the user's 'Other' pack at the shop doors: awning over the door, menu board beside it; flower boxes at some flat entrances
  { const AW = Object.keys(proto).filter(n => /^Awning_\d_[A-O]$/.test(n)), CB = Object.keys(proto).filter(n => /^CafeBoard_/.test(n)), FP = Object.keys(proto).filter(n => /^FlowerPlacet_5_2_/.test(n));
    for (const d of doors) { if (d.unit || d.village) continue; const ox = d.out[0], oz = d.out[1], rot = Math.atan2(-oz, ox), px = -oz, pz = ox;
      if ((d.type === 'resto' || d.type === 'epicerie' || d.service === 'cafe' || d.service === 'pharmacie' || d.service === 'supermarche') && AW.length && !/^Building_19_/.test(d.bld && d.bld.nm || '')) put(AW[d.id % AW.length], d.x - ox * 0.7, SW + Math.max(1.9, Math.min(2.4, (d.bld ? d.bld.h : 10) - 1.3)), d.z - oz * 0.7, rot + Math.PI);
      if ((d.service === 'cafe' || d.type === 'resto') && CB.length) put(CB[d.id % CB.length], d.x + ox * 0.6 + px * 1.6, SW, d.z + oz * 0.6 + pz * 1.6, rot);
      if (d.type === 'appart' && FP.length && d.id % 3 === 0) for (const s of [-1.6, 1.6]) put(FP[(d.id + (s > 0 ? 1 : 0)) % FP.length], d.x - ox * 0.2 + px * s, SW, d.z - oz * 0.2 + pz * s, rot); } }
  for (const d of doors) {
    const s = d.service ? SERVICES[d.service] : null;
    if (s) { // sign fixed flat on the facade, above the door (never on a stand, never floating)
      const P0 = d.bld && d.bld.p, H0 = d.bld ? d.bld.h : 6, ax = Math.abs(d.out[0]) > 0.5, face = P0 ? (ax ? (d.out[0] > 0 ? P0.x1 : P0.x0) : (d.out[1] > 0 ? P0.z1 : P0.z0)) : null, fw = P0 ? (ax ? P0.z1 - P0.z0 : P0.x1 - P0.x0) : 4;
      const px = face === null ? d.x : ax ? face : d.x, pz = face === null ? d.z : ax ? d.z : face, pw = Math.min(2.4, Math.max(1.2, fw * 0.6));
      const sp = textPlaque(s.label.replace(/^\S+\s/, '') + (shopName(d) ? ' · ' + shopName(d) : ''), s.color, pw); sp.position.set(px + d.out[0] * 0.06, SW + Math.max(2.5, Math.min(3.2, H0 - 0.8)), pz + d.out[1] * 0.06); sp.rotation.y = Math.atan2(d.out[0], d.out[1]); SIGNLOG.push({ k: 'plaque', x: sp.position.x, z: sp.position.z, y: sp.position.y, d, w: 1.6 });
      if (d.service === 'hotel' && proto.HotelSign_3_A) { const bb = proto.HotelSign_3_A.bb, sc = Math.min(0.8, 2.4 / Math.max(bb.max.z - bb.min.z, bb.max.y - bb.min.y)); put._raw = 1; { const bx = d.x - d.out[0] * 0.55 - d.out[1] * 2.6, bz = d.z - d.out[1] * 0.55 + d.out[0] * 2.6, ry = Math.atan2(d.out[1], -d.out[0]) - Math.PI / 2; put('HotelSign_3_A', bx, SW + 3.4, bz, ry, sc); put('HotelSign_3_A', bx - d.out[1] * 0.03, SW + 3.4, bz + d.out[0] * 0.03, ry + Math.PI, sc); } put._raw = 0; } // blade sign on the facade beside the door, two faces back to back: HOTEL reads the right way from both directions // blade sign on the facade, beside the door, 3.4 m up, letters read from the street
      if (d.service === 'station' && proto.K_Fuel_A_Barrels) put('K_Fuel_A_Barrels', d.x + d.out[0] * 1.2 + d.out[1] * 2.5, SW, d.z + d.out[1] * 1.2 + d.out[0] * 2.5, 0, 1.4);
      if (d.service === 'police') { const o = proto.C_Police ? makeObject('C_Police') : proto.PoliceCar ? makeObject('PoliceCar') : null; if (o) { o.position.set(d.x + d.out[0] * 2.9 + d.out[1] * 4, SW + 0.24, d.z + d.out[1] * 2.9 + d.out[0] * 4); o.rotation.y = Math.atan2(d.out[1], -d.out[0]); scene.add(o); parkedPlayerCars.push({ obj: o, speed: 0 }); } }
    } else {
      const sign = { resto: 'PizzaSign_1_A', epicerie: 'MarketSign_1_A', jouets: 'GymSign_1_A', }[d.type]; // (the HOTEL blade sign used to go on some flat buildings: it made them look like hotels, it is now only on the real hotels)
      if (sign && proto[sign]) { // wall signs: thin along X, readable face on -X, origin on the wall plane
        const bb = proto[sign].bb, len = Math.max(bb.max.z - bb.min.z, bb.max.y - bb.min.y), sc = Math.min(0.8, 2.4 / len);
        const blade = sign === 'HotelSign_3_A';
        const H1 = d.bld ? d.bld.h : 6, sy = blade ? 1.2 : Math.max(1.6, Math.min(3.0, H1 - 0.3 - len * sc / 2)); // under the roof line
        put(sign, d.x - d.out[0] * 0.7, SW + sy, d.z - d.out[1] * 0.7, Math.atan2(d.out[1], -d.out[0]) + (blade ? Math.PI / 2 : 0), sc); SIGNLOG.push({ k: sign, x: d.x - d.out[0] * 0.7, z: d.z - d.out[1] * 0.7, y: SW + sy, d, len: len * sc });
      }
    }
  }
}
// ---- fictional names: every shop / office of the game has its own name (fixed per door), and the city has NPC companies with their logo
const SHOP_NAMES = { resto: ['Chez Marcel', 'Pizza Bella', 'Le Bistrot du Coin', 'La Bonne Fourchette', 'Burger Station', 'Le Petit Gourmet', 'Trattoria Luigi', 'Le Comptoir', 'Sushi Kaze', 'La Brasserie du Parc', 'Taco Loco', 'Le Grill Doré'],
  cafe: ['Café des Arts', 'Le Bon Grain', 'Café Central', 'L’Écume', 'Le Moka', 'Café de la Gare'], pharmacie: ['Pharmacie des Tilleuls', 'Pharmacie du Centre', 'Pharmacie Pasteur', 'Pharmacie de la Place'],
  supermarche: ['MarchéPlus', 'Super Frais', 'Le Panier Malin', 'CityMarket'], epicerie: ['Épicerie du Coin', 'Chez Fatou', 'Le Petit Marché', 'Alimentation Martin', 'Épicerie Fine Rosa'],
  banque: ['Banque Cartoon', 'Crédit Urbain', 'Banque du Port', 'Caisse Populaire'], assurance: ['Assur’Auto', 'Protecta', 'Bouclier Assurances'], immobilier: ['Immo Cité', 'Toit & Clés', 'Agence du Parc'],
  emploi: ['Job Direct', 'Intérim Plus', 'Travail Express'], meubles: ['Maison & Déco', 'Bois Joli', 'MeubleCity'], fleuriste: ['Au Jardin Vert', 'Fleurs de Ville', 'La Serre Joyeuse', 'Le Petit Botaniste', 'Feuilles & Pétales'], concession: ['Auto Prestige', 'Garage Moderne', 'CityCars'], hotel: ['Hôtel du Centre', 'Grand Hôtel Lumière', 'Hôtel Bellevue'],
  bureaux: ['Tour Horizon', 'Centre d’Affaires Delta', 'Espace Pro'], police: ['Commissariat central', 'Commissariat de quartier'], mairie: ['Hôtel de ville'], pub: ['Affichage Plus', 'PubCity'], jouets: ['FitZone', 'Gym Club', 'Sport Énergie'], station: ['Station Rapido', 'Carbu’Express'] };
function shopName(d) { const k = d.service || d.type, L2 = SHOP_NAMES[k]; if (!L2) return null; if (!d.sname) { const same = doors.filter(x => (x.service || x.type) === k && !x.unit); d.sname = L2[same.indexOf(d) % L2.length] + (same.indexOf(d) >= L2.length ? ' ' + (Math.floor(same.indexOf(d) / L2.length) + 1) : ''); } return d.sname; }
const NPC_SECTORS = { agro: ['NutriVal', 'Saveurs d’Ici', 'AgroLéa'], scierie: ['Bois Royal', 'ScieNord', 'ForêtPro'], mobilier: ['Bois Joli', 'Atelier Moderne', 'DécoMaison'], metal: ['MétalPro', 'Acier Franc', 'FerUni'],
  construction: ['BétonMax', 'BâtiSud', 'Pierre & Ciment'], chimie: ['ChimiA', 'Labo Vert', 'PolyCité'], electronique: ['Électra', 'NovaTech', 'CircuitPlus'], automobile: ['Autoria', 'Moteurs Cartoon', 'VéloceMotors'],
  ferme: ['Ferme du Vallon', 'Les Champs Dorés', 'Verdure & Co'], general: ['Groupe Cartoon Industries'] };
const SECTOR_ICON = { agro: 'Burger', scierie: 'Leaf', mobilier: 'Blue_House', metal: 'Hammer', construction: 'Box', chimie: 'Lighting', electronique: 'Lighting', automobile: 'Star', ferme: 'Leaf', general: 'Planet' };
const SECTOR_SLOGAN = { agro: 'Le goût de chez nous', scierie: 'Du bois de qualité', mobilier: 'Des meubles qui durent', metal: 'L’acier qui tient parole', construction: 'On bâtit votre ville', chimie: 'La chimie utile', electronique: 'L’énergie de demain', automobile: 'Votre route, notre passion', ferme: 'Le frais, tout simplement', general: 'Partout dans la ville' };
const BIG_COMPANIES = []; function bigCompanies() { if (BIG_COMPANIES.length) return BIG_COMPANIES; { const shapes = ['cercle', 'carre', 'blason', 'hexagone', 'losange']; let k = 0; for (const [sec, names] of Object.entries(NPC_SECTORS)) names.forEach((n, i) => { const c1 = LOGO_COL_ALL[(k * 5 + 2) % LOGO_COL_ALL.length], c2 = ['#ffffff', '#f1c40f', '#1d2740'][i];
  BIG_COMPANIES.push({ name: n, sector: sec, slogan: SECTOR_SLOGAN[sec], logo: { shape: shapes[k % 5], bg: c1, fg: c2 === c1 ? '#ffffff' : c2, txt: n.split(/[\s&’-]+/).filter(w => w.length > 1).map(w => w[0]).join('').slice(0, 2).toUpperCase(), icon: i === 1 ? SECTOR_ICON[sec] : '', parts: i === 2 ? [{ t: 'anneau', x: 0.5, y: 0.5, s: 0.82, c: c2 }] : [] } }); k++; }); } return BIG_COMPANIES; }
const NPC_COMPANIES = [
  { name: 'Rapido Transports', slogan: 'Livré avant même d’avoir commandé', logo: { shape: 'cercle', bg: '#c0392b', fg: '#ffffff', txt: 'RT', icon: '', parts: [{ t: 'barre', x: 0.5, y: 0.72, s: 0.5, c: '#ffffff' }] } },
  { name: 'Verdure & Co', slogan: 'Le frais, tout simplement', logo: { shape: 'hexagone', bg: '#27ae60', fg: '#ffffff', txt: 'V&C', icon: 'Leaf', parts: [] } },
  { name: 'MétalPro', slogan: 'L’acier qui tient parole', logo: { shape: 'carre', bg: '#1d2740', fg: '#f1c40f', txt: 'MP', icon: 'Hammer', parts: [] } },
  { name: 'Électra', slogan: 'L’énergie de demain', logo: { shape: 'losange', bg: '#f1c40f', fg: '#1d2740', txt: 'E', icon: 'Lighting', parts: [] } },
  { name: 'Bois Joli', slogan: 'Des meubles qui durent', logo: { shape: 'blason', bg: '#8e5a2b', fg: '#ffffff', txt: 'BJ', icon: '', parts: [{ t: 'triangle', x: 0.5, y: 0.32, s: 0.3, c: '#27ae60' }] } },
  { name: 'Pizza Bella', slogan: 'La vraie pizza du quartier', logo: { shape: 'cercle', bg: '#ffffff', fg: '#c0392b', txt: '', icon: 'Pizza', parts: [] } },
  { name: 'CityCars', slogan: 'Votre voiture, notre passion', logo: { shape: 'carre', bg: '#2980b9', fg: '#ffffff', txt: 'CC', icon: '', parts: [{ t: 'anneau', x: 0.5, y: 0.5, s: 0.8, c: '#ffffff' }] } },
  { name: 'Banque Cartoon', slogan: 'Votre argent en sécurité', logo: { shape: 'blason', bg: '#1565c0', fg: '#f1c40f', txt: 'BC', icon: 'Star', parts: [] } }];
// factories of the map: bought or rented at the real-estate agency or in front of the factory; the company (registered at the town hall) produces there
const facSpots = () => jobSpots.filter(s => s.kind === 'factory' && !s.big); // the 4 big general factories (one per town) belong to the NPC group
const FAC_RENT = (p) => Math.round(p / 25); // per game month (provisional)
// ---- Pack Entrepreneur of the town hall (validated Dec 2026; amounts provisional): factory + warehouse + office + truck, rented under a monthly contract
const PACK_WH = { agro: 'petit', scierie: 'petit', construction: 'grand', chimie: 'petit', metal: 'grand', mobilier: 'grand', electronique: 'petit', automobile: 'grand' };
const PACK_OFFICE = (k) => k !== 'scierie', OFFICE_RENT = 3000, TRUCK_PRICE = 92700, TRUCK_RENT = 3700, PACK_X = 2;
const packMonths = (k) => k === 'automobile' ? 6 : 3;
const packRent = (k) => PACK_X * (FAC_RENT(ECO.FACTORY_PRICE[k]) + ECO.WAREHOUSE[PACK_WH[k]].rentMonth) + (PACK_OFFICE(k) ? OFFICE_RENT : 0) + TRUCK_RENT;
const packBuyPrice = (P) => Math.round(0.8 * (ECO.FACTORY_PRICE[P.k] + ECO.WAREHOUSE[PACK_WH[P.k]].buy + (P.office != null ? BIZ_TYPES.bureaux[0] : 0) + TRUCK_PRICE));
function packAlloc(k) { // free buildings of the map closest to the town hall where the player signs (validated models only, nothing is built)
  initWarehouses(); const p = player.pos, d2 = (x, z) => (x - p.x) ** 2 + (z - p.z) ** 2, best = (a, f) => a.reduce((m, x) => (m === null || f(x) < f(m) ? x : m), null);
  const fs = facSpots(), fi = best(fs.map((s, i) => i), i => d2(fs[i].pos.x, fs[i].pos.z));
  const w = best(WH.list.filter(w => w.size === PACK_WH[k] && !((L.wh || {})[w.d.id] || {}).mode), w => d2(w.d.x, w.d.z));
  const od = PACK_OFFICE(k) ? best(doors.filter(d => d.service === 'bureaux' && !d.unit && !(L.biz || {})[d.id]), d => d2(d.x, d.z)) : null;
  return { fac: fi, wh: w ? w.d.id : null, whSize: PACK_WH[k], office: od ? od.id : null, ok: fi !== null && !!w && (!PACK_OFFICE(k) || !!od) };
}
const packPlace = (x, z) => { const c = typeof cityKeyAt === 'function' ? cityKeyAt(x, z) : ''; return c ? ' (' + c + ')' : ''; };
function packGrant(P) { L.fac = { i: P.fac, mode: 'pack', day: GT.day }; whState()[P.wh] = { mode: 'pack', size: P.whSize, extra: 0, day: GT.day, store: ECO.newStore(ECO.WH_START_SLOTS) }; if (P.office != null) (L.biz = L.biz || {})[P.office] = { mode: 'pack', day: GT.day }; L.truck = 'pack'; }
function packRelease(P) { if (L.fac && L.fac.mode === 'pack') L.fac = null; if (L.wh && L.wh[P.wh] && L.wh[P.wh].mode === 'pack') delete L.wh[P.wh]; if (P.office != null && L.biz && L.biz[P.office] && L.biz[P.office].mode === 'pack') delete L.biz[P.office]; if (L.truck === 'pack') dropTruck(); }
function packEnd(state, msg) { const P = L.pack; if (!P) return; packRelease(P); P.state = state; phoneNotify('📜 Pack Entrepreneur', msg); }
function packTick() { const P = L.pack; if (!P || (P.state !== 'actif' && P.state !== 'echu') || GT.day < P.due) return; P.due += ECO.MONTH_DAYS;
  if (P.state === 'echu') return packEnd('rendu', 'Pas de décision à l’échéance : les biens ont été rendus à la mairie');
  if (P.paid >= P.months) { P.state = 'echu'; return phoneNotify('📜 Pack Entrepreneur', 'Contrat arrivé à échéance : passe à la mairie pour renouveler, acheter ou rendre (1 mois pour décider)'); }
  const due = P.rent + (P.arrears || 0) + (P.pen || 0);
  if (payBill(due)) { P.paid++; P.arrears = 0; P.pen = 0; P.missed = 0; phoneNotify('📜 Pack Entrepreneur', 'Loyer mensuel : −' + due.toLocaleString('fr-FR') + ' $ (' + P.paid + ' / ' + P.months + ')'); }
  else { P.missed = (P.missed || 0) + 1; if (P.missed >= 2) return packEnd('resilie', 'Contrat résilié : 2 loyers impayés. Usine, entrepôt, bureau et camion repris, stock de l’entrepôt perdu.'); P.arrears = (P.arrears || 0) + P.rent; P.pen = Math.round(P.rent * 0.1); phoneNotify('📜 Pack Entrepreneur', 'Loyer impayé : rappel. Pénalité de ' + P.pen + ' $ ajoutée au prochain prélèvement. Au 2e impayé, le contrat est résilié.'); } }
function packMairieRows() { const P = L.pack; if (!P || (P.state !== 'actif' && P.state !== 'echu')) return [];
  const r = [{ sep: '📜 Pack Entrepreneur · ' + ECO.FACTORIES[P.k].n + ' · ' + P.rent.toLocaleString('fr-FR') + ' $ / mois · ' + (P.state === 'echu' ? 'échu' : P.paid + ' / ' + P.months + ' mois payés') }];
  if (P.state === 'actif') r.push({ t: '❌ Résilier avant terme (indemnité ' + P.rent.toLocaleString('fr-FR') + ' $)', fn: () => { if (!payMoney(P.rent)) return; packEnd('resilie', 'Contrat résilié à ta demande. Les biens sont rendus, le stock de l’entrepôt est perdu.'); }, keep: false });
  else { r.push({ t: '🔁 Renouveler ' + P.months + ' mois (1er mois ' + P.rent.toLocaleString('fr-FR') + ' $)', fn: () => { if (!payMoney(P.rent)) return; Object.assign(P, { state: 'actif', paid: 1, start: GT.day, due: GT.day + ECO.MONTH_DAYS, missed: 0, arrears: 0, pen: 0 }); phoneNotify('📜 Pack Entrepreneur', 'Contrat renouvelé'); }, keep: false });
    const bp = packBuyPrice(P); r.push({ t: '🏷️ Acheter les biens — ' + bp.toLocaleString('fr-FR') + ' $ (−20 %)', dis: L.bank + M.money < bp, fn: () => { if (!payMoney(bp)) return; if (L.fac) L.fac.mode = 'buy'; if (L.wh[P.wh]) L.wh[P.wh].mode = 'buy'; if (P.office != null && L.biz[P.office]) L.biz[P.office].mode = 'siege'; L.truck = 'own'; P.state = 'achete'; phoneNotify('📜 Pack Entrepreneur', 'Biens achetés : ils sont à toi'); }, keep: false });
    r.push({ t: '↩️ Tout rendre', fn: () => packEnd('rendu', 'Biens rendus à la mairie, stock de l’entrepôt perdu'), keep: false }); }
  return r; }
function dropTruck() { L.truck = null; if (coTruck) { if (player.inCar === coTruck) { player.inCar = null; } scene.remove(coTruck.obj); const i = parkedPlayerCars.indexOf(coTruck); if (i >= 0) parkedPlayerCars.splice(i, 1); coTruck = null; } }
function myFactory() { if (!L.fac && myCompany() && !L.facMig) { L.facMig = true; L.fac = { i: 0, mode: 'buy', day: GT.day }; } /* companies created before: they keep their factory */ return L.fac && facSpots()[L.fac.i] ? L.fac : null; }
function factoryDeal(i, mode) { const co = myCompany(); const price = co ? ECO.FACTORY_PRICE[co.factory] : 3000;
  if (myFactory()) return banner('Tu as déjà une usine', 1400); if (mode === 'buy' ? !payMoney(price) : !payMoney(FAC_RENT(price))) return;
  L.fac = { i, mode, day: GT.day }; phoneNotify('🏭 Usine', mode === 'buy' ? 'Usine achetée' : 'Usine louée (' + FAC_RENT(price) + ' $ / mois)'); banner(mode === 'buy' ? '🏭 Usine achetée' : '🏭 Usine louée', 1600); }
function factoryRows(i) { const s = facSpots()[i], mine = myFactory() && L.fac.i === i, co = myCompany(), price = co ? ECO.FACTORY_PRICE[co.factory] : 3000;
  if (mine) return [{ sep: 'Ton usine (' + (L.fac.mode === 'buy' ? 'propriétaire' : L.fac.mode === 'pack' ? 'Pack Entrepreneur de la mairie' : 'locataire · ' + FAC_RENT(price) + ' $ / mois') + ')' }];
  if (myFactory()) return [{ sep: 'Usine à vendre · tu en as déjà une' }];
  return [{ sep: 'Usine à vendre ou à louer' + (co ? '' : ' · crée d’abord ton entreprise à la mairie') }, { t: 'Acheter — ' + price.toLocaleString('fr-FR') + ' $', dis: !co, fn: () => factoryDeal(i, 'buy') }, { t: 'Louer — ' + FAC_RENT(price) + ' $ / mois', dis: !co, fn: () => factoryDeal(i, 'rent') }]; }
const BIZ_TYPES = { resto: [90000, 900], epicerie: [70000, 700], jouets: [80000, 800], cafe: [85000, 850], pharmacie: [95000, 950], supermarche: [140000, 1400], meubles: [120000, 1200], fleuriste: [75000, 750], bureaux: [180000, 1800], assurance: [150000, 1500], immobilier: [150000, 1500], emploi: [130000, 1300], concession: [200000, 2000], hotel: [300000, 3000], pub: [160000, 1600] }; // [buy $, rent $ / day] provisional
const bizKey = (d) => d.service || d.type;
function bizPrice(d) { const b = BIZ_TYPES[bizKey(d)]; return b ? { buy: b[0], rent: b[1] } : null; }
function bizRows(d) { const p = bizPrice(d), own = (L.biz || {})[d.id], nm = shopName(d) || bizKey(d);
  if (!p || d.service === 'mairie' || d.service === 'police' || bizKey(d) === 'banque') return [];
  if (own && (own.mode === 'pack' || own.mode === 'siege' || own.mode === 'office')) return [{ sep: '🏢 Bureau de ton entreprise · ' + (own.mode === 'pack' ? 'Pack Entrepreneur de la mairie' : own.mode === 'siege' ? 'propriétaire' : 'loué ' + OFFICE_RENT + ' $ / mois') }].concat(own.mode === 'office' ? [{ t: 'Résilier la location du bureau', fn: () => { delete L.biz[d.id]; banner('Bureau libéré', 1400); }, keep: false }] : []);
  if (!own && d.service === 'bureaux' && myCompany() && !Object.values(L.biz || {}).some(b => ['pack', 'siege', 'office'].includes(b.mode))) return [{ t: '💼 Louer comme bureau de mon entreprise — ' + OFFICE_RENT.toLocaleString('fr-FR') + ' $ / mois', fn: () => { if (!payMoney(OFFICE_RENT)) return; (L.biz = L.biz || {})[d.id] = { mode: 'office', day: GT.day }; phoneNotify('🏢 Bureau', 'Bureau de l’entreprise loué'); }, keep: false }];
  if (own) return [{ sep: '🏢 ' + nm + ' : ' + (own.mode === 'buy' ? 'à toi · loyer commercial reçu ' + p.rent + ' $ / jour' : 'loué ' + p.rent + ' $ / jour') }, { t: own.mode === 'buy' ? 'Revendre (' + Math.round(p.buy * 0.8).toLocaleString('fr-FR') + ' $)' : 'Résilier la location', fn: () => { if (own.mode === 'buy') L.bank += Math.round(p.buy * 0.8); delete L.biz[d.id]; banner('Bien libéré', 1400); }, keep: false }];
  return [{ t: '🏷️ Acheter ' + nm + ' — ' + p.buy.toLocaleString('fr-FR') + ' $ (loyer reçu ' + p.rent + ' $ / jour)', dis: L.bank + M.money < p.buy, fn: () => { if (!payMoney(p.buy)) return; (L.biz = L.biz || {})[d.id] = { mode: 'buy', day: GT.day }; phoneNotify('🏢 Immobilier', nm + ' acheté'); }, keep: false },
    { t: '🔑 Louer ' + nm + ' — ' + p.rent + ' $ / jour', fn: () => { if (!payMoney(p.rent)) return; (L.biz = L.biz || {})[d.id] = { mode: 'rent', day: GT.day }; phoneNotify('🏢 Immobilier', nm + ' loué'); }, keep: false }]; }
// once a game day: commercial rents received / paid, factory rent paid
function bizDaily() { for (const [id, b] of Object.entries(L.biz || {})) { const d = doors[id]; if (d && bizKey(d) === 'banque') { if (b.mode === 'buy') L.bank += 250000; delete L.biz[id]; phoneNotify('🏦 Banque', 'La banque n’est pas à vendre : achat remboursé'); } }
  if (L.bizDay === GT.day) return; const first = L.bizDay == null; L.bizDay = GT.day; if (first) return; let inc = 0, out = 0;
  for (const [id, b] of Object.entries(L.biz || {})) { const d = doors[id], p = d && bizPrice(d); if (!p || b.mode === 'pack' || b.mode === 'siege' || b.mode === 'office') continue; if (b.mode === 'buy') inc += p.rent; else out += p.rent; }
  if (inc) { moneyTag('Loyers commerciaux'); L.bank += inc; } if (out) { moneyTag('Loyers à payer'); L.bank -= out; } if (inc || out) phoneNotify('🏢 Immobilier', (inc ? '+' + inc + ' $ de loyers reçus ' : '') + (out ? '−' + out + ' $ de loyers payés' : '')); }
function serviceMenu(d) {
  const kind = d.service;
  const enterRow = !inside ? [{ t: '🚪 Entrer dans le bâtiment', fn: () => { closeMenu(); enterDoor(d); }, keep: false }] : [];
  const openMenu = (T, rows, sub) => window._openMenu(T, [...rows], sub);
  const buy = (ids) => ids.map(id => ({ img: id, t: ITEMS[id].n + ' — ' + ITEMS[id].p + ' $', fn: () => { if (payMoney(ITEMS[id].p)) { give(id); banner('Acheté : ' + ITEMS[id].n, 900); } } }));
  menu(() => {
    const T = SERVICES[kind].label + (shopName(d) ? ' · ' + shopName(d) : '') + ((L.biz || {})[d.id] ? ' · ' + ((L.biz[d.id].mode === 'buy') ? 'ton bien' : ['pack', 'siege', 'office'].includes(L.biz[d.id].mode) ? 'bureau de ton entreprise' : 'loué par toi') : '');
    if (kind === 'banque') {
      const r = [{ sep: 'Compte : ' + L.bank + ' $ · Liquide : ' + M.money + ' $' }];
      for (const v of [20, 100, 500]) r.push({ t: 'Déposer ' + v + ' $', dis: M.money < v, fn: () => { M.money -= v; L.bank += v; updateMissionHud(); } });
      r.push({ t: 'Déposer tout', dis: !M.money, fn: () => { L.bank += M.money; M.money = 0; updateMissionHud(); } });
      for (const v of [20, 100, 500]) r.push({ t: 'Retirer ' + v + ' $', dis: L.bank < v, fn: () => { L.bank -= v; M.money += v; updateMissionHud(); } });
      r.push({ t: '📋 Mes possessions', fn: openPossessions, keep: false });
      return openMenu(T, r, 'Les achats se paient en liquide, puis par carte bancaire.');
    }
    if (kind === 'fleuriste') { const here = PLANTS.filter(f => proto[f[0]] && soldHere(f[0], d.x, d.z));
      return openMenu(T, [{ sep: 'Plantes pour ta maison ou ton appartement' }, ...here.map(([m, n, p]) => ({ t: (exclusiveCity(m) ? '★ ' : '') + n + ' — ' + p + ' $', fn: async () => { if (!payMoney(p)) return; await loadInteriorPack(); give('F:' + m); banner('Acheté : ' + n + ' (inventaire → placer chez moi)', 1600); } }))], (L.home === null ? 'Il te faut un logement pour placer tes plantes. ' : '') + '★ = vendu uniquement à ' + CITY_NAME[cityKeyAt(d.x, d.z)]); }
    if (kind === 'pharmacie') return openMenu(T, [...buy(['medicament', 'bandage', 'savon', 'vitamines']), { t: '🩺 Consultation : soins complets — 40 $', fn: () => { if (payMoney(40)) { L.needs.sante = 100; L.sick = false; banner('Soigné', 1200); } } }], L.sick ? '🤒 Tu es malade : prends un médicament.' : '');
    if (kind === 'supermarche') return openMenu(T, [{ sep: 'Alimentation' }, ...buy(['pain', 'fromage', 'tomate', 'salade', 'oeuf', 'pates', 'viande', 'fruits', 'sucre', 'grains', 'legumes']), { sep: 'Boissons' }, ...buy(['eau', 'soda', 'lait', 'jus']), { sep: 'Produits' }, ...buy(['savon', 'jerrycan', 'arrosoir', 'pioche', 'cle'])]);
    if (kind === 'cafe') return openMenu(T, [...buy(['cafe', 'croissant', 'biere', 'jus', 'sandwich', 'dessert']), { t: '🍽️ Consommer sur place : café + croissant — 6 $', fn: () => { if (payMoney(6)) { L.needs.soif = Math.min(100, L.needs.soif + 20); L.needs.faim = Math.min(100, L.needs.faim + 15); L.needs.sommeil = Math.min(100, L.needs.sommeil + 10); } } }]);
    if (kind === 'meubles') return openMenu(T, FURN.filter(f => soldHere(f[0], d.x, d.z)).map(([m, n, p]) => ({ t: n + ' — ' + p + ' $', fn: async () => { if (!payMoney(p)) return; await loadInteriorPack(); give('F:' + m); banner('Acheté : ' + n + ' (inventaire → placer chez moi)', 1600); } })).map((r, i, a) => r), L.home === null ? 'Il te faut un logement pour placer les meubles (agence immobilière).' : 'Les meubles vont dans l’inventaire (I), puis « placer chez moi ».');
    if (kind === 'emploi') {
      const r = Object.entries(JOBS).map(([k, j]) => { const s = jobSpots.find(s => s.def.job === k); return { t: j.icon + ' ' + j.label + (J.job === k ? ' (ton métier)' : '') + ' — GPS', fn: () => { if (s) { L.gps = s.pos.clone(); L.gpsLabel = j.label; banner('GPS : ' + j.label, 1200); } }, keep: false }; });
      r.push({ t: '💼 Employé de bureau — GPS vers des bureaux', fn: () => gpsTo('bureaux', 'Bureaux') }, { t: '🏭 Ouvrier d’usine — GPS', fn: () => { const s = nearestSpot('factory'); if (s) { L.gps = s.pos.clone(); L.gpsLabel = 'Usine'; } } }, { t: '📦 Manutention en entrepôt — GPS', fn: () => { const s = nearestSpot('warehouse'); if (s) { L.gps = s.pos.clone(); L.gpsLabel = 'Entrepôt'; } } });
      return openMenu(T, r, 'Choisis un métier : le GPS t’y emmène (cercle blanc sur la minicarte).');
    }
    if (kind === 'pub') { const co = myCompany(), now = gameNow(), act = (L.ads || []).filter(a => a.until > now);
      const r = [{ sep: act.length ? 'Tes publicités en cours : ' + act.map(a => 'modèle ' + (a.model + 1) + ' (' + Math.ceil((a.until - now) / 1440) + ' j)').join(', ') : 'Aucune publicité en cours' }];
      if (!co) return openMenu(T, [...r, { sep: 'Il te faut une entreprise (créée à la mairie) avec son logo.' }]);
      r.push({ sep: 'Choisis le modèle d’affiche puis la durée — affichée sur les panneaux publicitaires de la ville' });
      for (let m = 0; m < 4; m++) r.push({ t: 'Modèle ' + (m + 1) + ' · ' + AD_MODELS[m], fn: () => { L.adPick = m; menu(() => serviceMenu(d)); } });
      if (L.adPick != null) for (const [days, price] of AD_PRICES) r.push({ t: '📣 Modèle ' + (L.adPick + 1) + ' pendant ' + days + ' jour' + (days > 1 ? 's' : '') + ' — ' + price + ' $', fn: () => { if (!payMoney(price)) return; L.ads = (L.ads || []).filter(a => a.until > now); L.ads.push({ model: L.adPick, until: now + days * 1440 }); L.adPick = null; adsRefresh(true); banner('📣 Publicité en ligne sur les panneaux', 1800); phoneNotify('📣 Publicité', days + ' j de campagne : +' + price + ' $ payés'); }, keep: false });
      return openMenu(T, r, 'Les panneaux font défiler les publicités des entreprises de la ville et la tienne.'); }
    const here = inside && inside.door ? { x: inside.door.x, z: inside.door.z } : player.pos; // distances from the agency itself, not from the interior
    if (kind === 'immobilier') {
      const blds = doors.filter(x => x.type === 'appart' && !x.unit && !x.service).map(x => ({ x, d: Math.hypot(x.x - here.x, x.z - here.z) })).sort((a, b) => a.d - b.d).slice(0, 6);
      const r = [{ sep: '📂 Mes biens : ' + (L.props.length ? L.props.map(p => doors[p.uid].label + ' (' + MODE_LABEL[p.mode] + ')').join(', ') : 'aucun') }];
      for (const { x, d } of blds) { const free = unitsOf(x).filter(u => !u.npc && !propOf(u.id)); const min = free.length ? Math.min(...free.map(u => unitPrice(u, false))) : 0;
        r.push({ t: '🏢 Immeuble à ' + Math.round(d) + ' m — ' + free.length + ' appartement(s) libre(s)' + (free.length ? ' · dès ' + min + ' $' : '') + ' — GPS', fn: () => { L.gps = new THREE.Vector3(x.x, 0, x.z); L.gpsLabel = 'Immeuble'; } }); }
      r.push({ sep: '🏪 Commerces et bureaux (achat = tu reçois le loyer · location = tu le paies)' }); { const shops = doors.filter(x => !x.unit && bizPrice(x) && x.service !== 'mairie' && x.service !== 'police').map(x => ({ x, dd: Math.hypot(x.x - here.x, x.z - here.z) })).sort((a, b) => a.dd - b.dd).slice(0, 8);
        for (const { x, dd } of shops) { r.push({ sep: (shopName(x) || bizKey(x)) + ' · ' + Math.round(dd) + ' m' }); for (const row of bizRows(x)) if (!row.sep) r.push(row); } }
      r.push({ sep: '🏭 Usines à vendre ou à louer' }); facSpots().forEach((s, i) => { const dd = Math.round(Math.hypot(s.pos.x - here.x, s.pos.z - here.z)); const fr = factoryRows(i); r.push({ sep: 'Usine à ' + dd + ' m' }); for (const x of fr) if (!x.sep) r.push(x); r.push({ t: 'GPS vers cette usine', fn: () => { L.gps = s.pos.clone(); L.gpsLabel = 'Usine'; } }); });
      r.push({ sep: '📦 Entrepôts' }); for (const w of (WH.list || []).slice(0, 6)) r.push({ t: ECO.WAREHOUSE[w.size].n + ' à ' + Math.round(Math.hypot(w.d.x - here.x, w.d.z - here.z)) + ' m — acheter / louer sur place · GPS', fn: () => { L.gps = new THREE.Vector3(w.d.x, 0, w.d.z); L.gpsLabel = 'Entrepôt'; } });
      return openMenu(T, r, 'Appartements, usines et entrepôts. Max 2 résidences ; les autres biens peuvent être mis en location (investissement).');
    }
    if (kind === 'mairie') return openMenu(T, [
      { t: '🧾 Payer mes impôts (' + (L.taxes || 0) + ' $)', dis: !L.taxes, fn: () => { if (payMoney(L.taxes)) { L.taxes = 0; phoneNotify('🏛️ Impôts', 'Impôts payés'); } } },
    { t: L.permis ? '🪪 Permis de conduire ✔' : '🪪 Permis de conduire — 100 $ (requis à la concession)', dis: L.permis, fn: () => { if (payMoney(100)) { L.permis = true; banner('Permis obtenu', 1200); } } },
      { t: '🤝 Aide sociale (+50 $, si moins de 20 $, toutes les 5 min)', dis: M.money + L.bank >= 20 || performance.now() - L.aide < 300000, fn: () => { M.money += 50; L.aide = performance.now(); updateMissionHud(); } },
      { t: myCompany() ? '🏭 Mon entreprise : ' + myCompany().name : '🏭 Créer mon entreprise', fn: () => { closeMenu(); FAC.mairie = true; FAC.cs = { step: 1 }; openFactory(); }, keep: false }, ...packMairieRows(),
      { t: '📋 Mes possessions', fn: openPossessions, keep: false }]);
    if (kind === 'police') return openMenu(T, [{ sep: 'Amendes impayées : ' + L.fines + ' $ (feux rouges grillés)' }, { t: 'Payer mes amendes', dis: !L.fines, fn: () => { if (payMoney(L.fines)) { L.fines = 0; banner('Amendes payées', 1200); } } }, { t: '🚓 Emprunter une voiture de patrouille (devant)', fn: () => banner('Monte dans la voiture de police garée devant (E)', 1600), keep: false }]);
    if (kind === 'bureaux') return openMenu(T, [{ t: '💼 Travailler 20 s au bureau (+45 $)', fn: () => { closeMenu(); work(20, 45, 'Travail de bureau'); }, keep: false }]);
    if (kind === 'concession') {
      const cat = [['C_Thunderball', 'Thunderball', 700], ['C_car3', 'Classique V3 (familiale)', 380], ['C_Galacci', 'Galacci', 520], ['C_Rammer', 'Rammer', 480], ['C_Mascuilo', 'Mascuilo (mini)', 250], ['C_car3', 'Classique V3', 380], ['SportCar_1', 'Voiture de sport', 600], ['SportCar_7', 'Sportive rouge', 650], ['PickUp_2', 'Pick-up', 450], ['Van_2', 'Utilitaire', 400], ['Car_5_A', 'Citadine', 300], ['Taxi', 'Berline taxi', 350]].filter(c => proto[c[0]]);
      const r = cat.map(([m, n, p]) => ({ t: n + ' — ' + p + ' $', dis: !L.permis, fn: () => { if (!payMoney(p)) return; const o = makeObject(m); o.position.set(d.x + d.out[0] * 3 + d.out[1] * 5, SW + 0.24, d.z + d.out[1] * 3 + d.out[0] * 5); o.rotation.y = Math.atan2(d.out[1], -d.out[0]); scene.add(o); const car = { obj: o, speed: 0, owned: true, fuel: 100, hp: 100, name: n }; parkedPlayerCars.push(car); L.owned.push(car); banner('🚗 ' + n + ' achetée, garée devant', 1600); } }));
      if (myCompany()) { r.push({ sep: '🚚 Camion de l’entreprise (avec ton logo)' + (L.truck ? ' · tu en as déjà un' : '') }); r.push({ t: 'Acheter — ' + TRUCK_PRICE.toLocaleString('fr-FR') + ' $', dis: !L.permis || !!L.truck, fn: () => { if (!payMoney(TRUCK_PRICE)) return; L.truck = 'own'; companyTruck(); phoneNotify('🚚 Camion', 'Camion acheté : il t’attend devant ton usine'); }, keep: false }, { t: 'Louer — ' + TRUCK_RENT.toLocaleString('fr-FR') + ' $ / mois', dis: !L.permis || !!L.truck, fn: () => { if (!payMoney(TRUCK_RENT)) return; L.truck = 'rent'; L.truckDay = GT.day; companyTruck(); phoneNotify('🚚 Camion', 'Camion loué : il t’attend devant ton usine'); }, keep: false }); }
      const mine = nearestOwnCar(); if (mine && mine.owned) r.push({ t: 'Vendre « ' + mine.name + ' » (moitié prix)', fn: () => { const p = 200; M.money += p; scene.remove(mine.obj); parkedPlayerCars.splice(parkedPlayerCars.indexOf(mine), 1); L.owned.splice(L.owned.indexOf(mine), 1); banner('Véhicule vendu +' + p + ' $', 1400); } });
      return openMenu(T, r, L.permis ? 'Le véhicule t’appartient : il apparaît dans tes possessions.' : 'Il faut le permis de conduire (mairie).');
    }
    if (kind === 'station') {
      const car = nearestOwnCar() || player.inCar;
      return openMenu(T, [{ sep: car ? 'Véhicule : essence ' + Math.round(car.fuel ?? 100) + ' %' : 'Gare ton véhicule devant la station' }, { t: (player.inCar && player.inCar.electric ? '🔋 Recharger' : '⛽ Faire le plein') + ' (1 $ par 5 %)', dis: !car || (car.fuel ?? 100) >= 100, fn: () => { const n = Math.ceil((100 - (car.fuel ?? 100)) / 5); if (payMoney(n)) car.fuel = 100; } }, ...buy(['jerrycan', 'eau', 'soda', 'sandwich'])]);
    }
  });
}
function gpsTo(service, label) { const d = doors.filter(x => x.service === service).sort((a, b) => Math.hypot(a.x - player.pos.x, a.z - player.pos.z) - Math.hypot(b.x - player.pos.x, b.z - player.pos.z))[0]; if (d) { L.gps = new THREE.Vector3(d.x, 0, d.z); L.gpsLabel = label; } }
function setHome(x, rent) {
  const u = (x.unit ? [x] : unitsOf(x)).find(u => !u.npc && !propOf(u.id)); if (!u) { banner('Plus d’appartement libre ici', 1400); return; }
  for (const p of L.props) if (p.mode === 'principal') p.mode = 'secondaire';
  while (residences().length > 2) residences().find(p => p.mode === 'secondaire').mode = 'invest';
  L.props.push({ uid: u.id, own: !rent, mode: 'principal', furnished: true, due: RENT_PERIOD, furn: [], tenant: 0 }); syncHome();
  L.gps = new THREE.Vector3(u.x, 0, u.z); L.gpsLabel = 'Maison'; banner(rent ? '🔑 Appartement ' + u.label + ' loué !' : '🏠 Appartement ' + u.label + ' acheté !', 1800);
}
// timed work (offices, factories, warehouses)
function work(sec, payN, label, bank) {
  const f = document.getElementById('fade'); f.style.display = 'flex'; f.textContent = '⏳ ' + label + '…';
  L.working = { t: sec, payN, label, bank };
}
// ---- possessions
function openPossessions() {
  menu(() => {
    const h = L.home !== null ? doors[L.home] : null;
    const r = [{ sep: '💵 Liquide : ' + M.money + ' $ · 🏦 Banque : ' + L.bank + ' $ · Amendes : ' + L.fines + ' $' },
      ...(L.props.length ? L.props.map(p => ({ sep: '🏠 Appartement ' + doors[p.uid].label + ' : ' + (p.own ? 'propriétaire' : 'locataire') + ' · ' + MODE_LABEL[p.mode] + (p.furnished ? ' · meublé' : ' · vide') + (p.own && p.mode !== 'invest' ? '' : ' · ' + unitRent(doors[p.uid], p.furnished) + ' $ / 5 min') })) : [{ sep: '🏠 Logement : aucun' }]),
      { sep: '🚗 Véhicules : ' + (L.owned.length ? L.owned.map(c => c.name + ' (' + Math.round(c.fuel) + ' % essence, état ' + Math.round(c.hp) + ' %)').join(', ') : 'aucun') },
      { sep: '🪪 Permis : ' + (L.permis ? 'oui' : 'non') + ' · Métier : ' + (J.job ? JOBS[J.job].label : 'aucun') },
      { sep: '🪑 Meubles placés : ' + L.props.reduce((a, p) => a + (p.furn || []).length, 0) + ' · Objets : ' + Object.values(L.inv).reduce((a, b) => a + b, 0) }];
    if (h) r.push({ t: '📍 GPS vers mon logement', fn: () => { L.gps = new THREE.Vector3(h.x, 0, h.z); L.gpsLabel = 'Maison'; } });
    r.push({ t: '💾 Sauvegarder maintenant', fn: saveGame });
    openMenu('📋 Mes possessions', r);
  });
}

// ---- home interior: furniture, bed, bath, chest
function homeRoom() { return inside && (isRes(inside.door.id) || (inside.door.type === 'hotelroom' && L.hotel && L.hotel.until > gameNow())) ? inside.room : null; }
function roomSpot(name) { const r = inside && inside.room; return r && r.spots && r.spots[name]; }
function startPlace(id) {
  const r = homeRoom(); if (!r) { banner('Entre chez toi pour placer un meuble', 1500); return; }
  const m = id.slice(2); if (!proto[m]) { banner('Meuble pas encore chargé', 1200); return; }
  const g = makeObject(m); g.traverse(o => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.6; } }); scene.add(g);
  const c = new THREE.Vector3(r.ox + r.w / 2, 0, r.oz + r.d / 2); g.position.copy(c);
  L.placing = { id, m, g, rot: 0, y: 0, pos: c.clone(), ok: true }; decoUI(true); decoCheck();
}
// ---- deco mode: room seen from above, the furniture follows the pointer / finger (25 cm grid), green = fits, red = blocked
const DECOM = { el: null, ray: new THREE.Raycaster(), plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), v: new THREE.Vector2(), h: new THREE.Vector3() };
function decoUI(on) {
  if (!DECOM.el) { const d = document.createElement('div'); d.id = 'decoBar'; d.innerHTML = '<div class="dt">🛋️ Mode déco <span id="decoName"></span></div><div class="db"><button data-a="rl">⟲ 15°</button><button data-a="rr">⟳ 15°</button><button data-a="r90">↻ 90°</button><button data-a="dn">⬇ Bas</button><button data-a="up">⬆ Haut</button><button data-a="ok" class="ok">✔ Poser</button><button data-a="no" class="no">✖ Annuler</button></div><div class="dh" id="decoHint">Glisse le doigt / la souris pour déplacer · molette ou R pour tourner · PageHaut/PageBas pour la hauteur</div>';
    document.body.appendChild(d); DECOM.el = d;
    d.addEventListener('pointerdown', e => e.stopPropagation()); d.addEventListener('touchstart', e => e.stopPropagation(), { passive: true });
    d.querySelectorAll('button').forEach(b => b.onclick = (e) => { e.stopPropagation(); const p = L.placing; if (!p) return; const a = b.dataset.a;
      if (a === 'rl') p.rot -= Math.PI / 12; if (a === 'rr') p.rot += Math.PI / 12; if (a === 'r90') p.rot = Math.round((p.rot + Math.PI / 2) / (Math.PI / 2)) * (Math.PI / 2);
      if (a === 'up') p.y = Math.min(2.4, p.y + 0.1); if (a === 'dn') p.y = Math.max(0, p.y - 0.1); if (a === 'ok') { confirmPlace(); return; } if (a === 'no') { cancelPlace(); return; } decoCheck(); });
    const st = document.createElement('style'); st.textContent = '#decoBar{position:fixed;left:50%;bottom:14px;transform:translateX(-50%);z-index:70;background:rgba(17,24,39,.92);backdrop-filter:blur(8px);color:#fff;border-radius:16px;padding:10px 12px;font:600 13px system-ui;box-shadow:0 10px 30px rgba(0,0,0,.35);display:none;max-width:96vw}#decoBar .dt{margin-bottom:8px}#decoBar .db{display:flex;gap:6px;flex-wrap:wrap;justify-content:center}#decoBar button{border:0;border-radius:10px;padding:9px 12px;background:#374151;color:#fff;font:700 13px system-ui;cursor:pointer}#decoBar button.ok{background:#16a34a}#decoBar button.no{background:#b91c1c}#decoBar .dh{margin-top:7px;font-weight:400;font-size:11px;opacity:.75;text-align:center}body.deco #touchUI #tE,body.deco #touchUI #tRun,body.deco #touchUI #tJump,body.deco #touchUI #tInv,body.deco #touchUI #tR,body.deco #touchUI #tX{display:none!important}'; document.head.appendChild(st);
    const move = (x, y) => { const p = L.placing; if (!p) return; DECOM.v.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); DECOM.ray.setFromCamera(DECOM.v, camera); DECOM.plane.constant = 0; if (DECOM.ray.ray.intersectPlane(DECOM.plane, DECOM.h)) { p.pos.set(Math.round(DECOM.h.x * 4) / 4, 0, Math.round(DECOM.h.z * 4) / 4); decoCheck(); } };
    addEventListener('pointermove', e => { if (L.placing && (e.pointerType === 'mouse' || e.buttons)) move(e.clientX, e.clientY); });
    addEventListener('pointerdown', e => { if (L.placing && !e.target.closest('#decoBar')) move(e.clientX, e.clientY); });
    addEventListener('wheel', e => { if (!L.placing) return; e.preventDefault(); L.placing.rot += (e.deltaY > 0 ? 1 : -1) * Math.PI / 12; decoCheck(); }, { passive: false });
  }
  DECOM.el.style.display = on ? 'block' : 'none'; document.body.classList.toggle('deco', on);
  if (on) document.getElementById('decoName').textContent = '· ' + itemName(L.placing.id);
}
function decoCheck() { const p = L.placing, r = homeRoom(); if (!p || !r) return; const x = p.pos.x - r.ox, z = p.pos.z - r.oz;
  const f = footprint(p.m, p.rot), ax0 = p.pos.x + f.minx + 0.05, ax1 = p.pos.x + f.maxx - 0.05, az0 = p.pos.z + f.minz + 0.05, az1 = p.pos.z + f.maxz - 0.05;
  let why = ''; if (ax0 < r.ox + 0.05 || az0 < r.oz + 0.05 || ax1 > r.ox + r.w - 0.05 || az1 > r.oz + r.d - 0.05) why = 'Hors de la pièce';
  else if (p.y < 0.05 && r.cols.some(c => ax0 < c[2] && ax1 > c[0] && az0 < c[3] && az1 > c[1])) why = 'Mur ou meuble (monte-le avec ⬆ pour le poser dessus)';
  else if (r.exit && Math.hypot(r.exit.x - p.pos.x, r.exit.z - p.pos.z) < 1.6) why = 'Ne bloque pas la porte';
  p.ok = !why; p.g.position.set(p.pos.x, p.y, p.pos.z); p.g.rotation.y = p.rot;
  p.g.traverse(o => { if (o.isMesh) { o.material.emissive && o.material.emissive.setHex(p.ok ? 0x0a4d1c : 0x7a1010); } });
  const h = document.getElementById('decoHint'); if (h) h.textContent = p.ok ? 'Rotation ' + Math.round(((p.rot * 180 / Math.PI) % 360 + 360) % 360) + '° · hauteur ' + p.y.toFixed(1) + ' m · ✔ Poser' : '🚫 ' + why; }
function cancelPlace() { if (!L.placing) return; scene.remove(L.placing.g); L.placing = null; decoUI(false); }
function confirmPlace() {
  const p = L.placing, r = homeRoom(); if (!p || !r) return;
  if (p.pos && p.g.position.distanceTo(p.pos) > 0.01 && Math.abs(p.g.position.y - p.y) < 1e-6) p.pos.copy(p.g.position).setY(0); /* moved from outside (tests) */ decoCheck(); if (!p.ok) { banner('🚫 ' + (document.getElementById('decoHint') || {}).textContent, 1200); return false; }
  const x = p.pos.x - r.ox, z = p.pos.z - r.oz;
  // no overlap with walls, partitions or other furniture
  const f = footprint(p.m, p.rot), ax0 = r.ox + x + f.minx + 0.05, ax1 = r.ox + x + f.maxx - 0.05, az0 = r.oz + z + f.minz + 0.05, az1 = r.oz + z + f.maxz - 0.05;
  scene.remove(p.g); take(p.id);
  const e = { m: p.m, x, z, r: p.rot, y: p.y || 0 }; furnOf(inside.door.id).push(e); spawnFurn(r, e); L.placing = null; decoUI(false); banner('Meuble posé · ✋ près d’un meuble pour le reprendre', 1800); return true;
}
function spawnFurn(r, e) { const o = makeObject(e.m); o.position.set(r.ox + e.x, e.y || 0, r.oz + e.z); o.rotation.y = e.r; r.group.add(o); e.o = o; const f = footprint(e.m, e.r); e.col = [r.ox + e.x + f.minx, r.oz + e.z + f.minz, r.ox + e.x + f.maxx, r.oz + e.z + f.maxz]; if (!(e.y > 0.05)) r.cols.push(e.col); }
function pickFurniture() {
  const r = homeRoom(); if (!r) return;
  let best = null, bd = 1.8; for (const e of furnOf(inside.door.id)) { const d = Math.hypot(r.ox + e.x - player.pos.x, r.oz + e.z - player.pos.z); if (d < bd) { bd = d; best = e; } }
  if (!best) return; r.group.remove(best.o); if (best.col) { const i = r.cols.indexOf(best.col); if (i >= 0) r.cols.splice(i, 1); } furnOf(inside.door.id).splice(furnOf(inside.door.id).indexOf(best), 1); give('F:' + best.m); banner('Meuble repris (inventaire) : déplace-le en le replaçant', 1600);
}
function onRoomBuilt(room, door) {
  addCounterRing(room); try { renderer.compile(room.group || scene, camera); } catch (e) {}
  if (door.type === 'service' || door.type === 'epicerie' || door.type === 'jouets' || door.type === 'lobby') { roomActor(hallPoints(4, room), room); if (chance(0.6)) roomActor(hallPoints(4, room), room); }
  if (door.type === 'appart' && room.flat2) room.spots = flatSpots(room);
  else if (door.type === 'appart') room.spots = { bed: new THREE.Vector3(room.ox + 2.0, 0, room.oz + 1.6), bath: new THREE.Vector3(room.ox + 11.0, 0, room.oz + 6.8), kitchen: new THREE.Vector3(room.ox + 9.0, 0, room.oz + 1.4), chest: new THREE.Vector3(room.ox + 5.6, 0, room.oz + 0.6) };
  if (door.type === 'appart' && proto.K_Containers_Crate_Large) { /* chest */ }
  if (door.type === 'appart') { const c = proto['K_Containers_Box_Large'] ? makeObject('K_Containers_Box_Large') : null; if (c) { c.position.copy(room.spots.chest); room.group.add(c); } }
  if (propOf(door.id)) for (const e of furnOf(door.id)) spawnFurn(room, e);
}
const chest = {};
function openChest() {
  menu(() => {
    const r = [{ sep: 'Dans le coffre' }];
    for (const [id, n] of Object.entries(chest)) if (n > 0) r.push({ t: '⬆️ Prendre ' + itemName(id) + ' ×' + n, fn: () => { chest[id]--; give(id); } });
    r.push({ sep: 'Dans ton inventaire' });
    for (const [id, n] of Object.entries(L.inv)) if (n > 0 && !ITEMS[id]?.tool) r.push({ t: '⬇️ Ranger ' + itemName(id) + ' ×' + n, fn: () => { take(id); chest[id] = (chest[id] || 0) + 1; } });
    openMenu('🧰 Coffre', r);
  });
}

// ---- E key (highest priority)
function lifeAction() {
  if (UI.open) return true;
  if (taxiPrompt()) { taxiBoard(); return true; }
  if (L.placing) { confirmPlace(); return true; }
  if (L.sitting) { L.sitting = null; standPose(player.ch); closeMenu(); banner('Debout', 600); return true; }
  if (!inside && !player.inCar) { const h = nearestSpot('hospital'); if (h && Math.hypot(h.pos.x - player.pos.x, h.pos.z - player.pos.z) < 7) { const hd = hospitalDoor(); if (hd) { enterDoor(hd); return true; } } }
  if (L.working) return true;
  if (player.inCar && gateAction()) return true;
  if (inside && inside.door.type === 'lobby' && lobbyAction()) return true;
  if (parkomatNear()) { if (L.street) payStreet(1); else banner('Aucune voiture à payer ici', 1200); return true; }
  if (player.inCar) {
    const c = player.inCar, at = (list) => list.find(p => Math.hypot(p.x - c.obj.position.x, p.z - c.obj.position.z) < 2.2);
    if (Math.abs(c.speed) < 1 && at(pumpSpots) && at(pumpSpots).hw && wevOn('penurie')) { banner('⛽ Pénurie d’essence : cette station d’autoroute ne vend plus de carburant', 2000); return true; }
    if (Math.abs(c.speed) < 1 && at(pumpSpots)) { const n = Math.ceil((100 - (c.fuel ?? 100)) / 5 * (at(pumpSpots).hw ? 1.5 : 1)); if (n <= 0) banner('Réservoir déjà plein', 1000); else if (payMoney(n)) { c.fuel = 100; banner('⛽ Plein fait (−' + n + ' $)', 1400); } return true; }
    if (Math.abs(c.speed) < 1 && at(repairSpots)) { if ((c.hp ?? 100) >= 100) banner('Véhicule en parfait état', 1000); else if (payMoney(repairPrice(20))) { c.hp = 100; banner('🔧 Réparé par le garagiste (−20 $)', 1500); } return true; }
    return false;
  }
  const dr = nearDrop(); if (dr) { scene.remove(dr.o); L.drops.splice(L.drops.indexOf(dr), 1); give(dr.id); banner('Ramassé : ' + itemName(dr.id), 900); return true; }
  if (inside) {
    const near = (s, r = 1.8) => s && Math.hypot(s.x - player.pos.x, s.z - player.pos.z) < r;
    const home = homeRoom();
    if (inside.room.counter && near(inside.room.counter, 1.6)) { counterMenu(inside.door); return true; }
    if (inside.room.desks) { const i = inside.room.desks.findIndex(s => near(s, 1.0)); if (i >= 0) { deskAction(i); return true; } }
    if (inside.room.seats) { const s = inside.room.seats.find(s => near(s, 1.3)); if (s) { tableUI(s); return true; } }
    if (L.itask && inside.door.id === L.itask.door && inside.room.counter && near(inside.room.counter, 3)) { const o = L.itask; L.itask = null; o.done = true; L.gps = null; closeMenu(); work(o.sec, o.pay, o.label, true); return true; }
    if (near(roomSpot('bed'), 2.2)) { if (!home) { banner('Ce n’est pas chez toi', 1200); return true; } sleepNow(100); return true; }
    if (near(roomSpot('bath'), 2.0)) { if (!home) { banner('Ce n’est pas chez toi', 1200); return true; } if (utilMigrate(), !L.eau) { banner('🚱 Pas d’eau : souscris un contrat d’eau (téléphone → Internet)', 1800); return true; } L.needs.hygiene = 100; if (L.sick && Math.random() < 0.3) L.sick = false; banner('🛁 Tu t’es lavé', 1200); return true; }
    if (near(roomSpot('chest'), 1.8) && home) { openChest(); return true; }
    if (near(roomSpot('kitchen'), 2.4)) { if (home && (utilMigrate(), !L.elec)) { banner('⚡ Pas d’électricité ni de gaz : souscris un contrat (téléphone → Internet)', 1800); return true; } openInventory(); return true; }
    if (inside.room.shelves) for (const s of inside.room.shelves) if (near(s, 1.6)) {
      const id = pick(['pain', 'fromage', 'tomate', 'salade', 'oeuf', 'pates', 'viande', 'fruits', 'eau', 'lait', 'jus', 'soda']);
      if (payMoney(ITEMS[id].p)) { give(id); banner('Pris sur l’étagère : ' + ITEMS[id].n + ' (−' + ITEMS[id].p + ' $)', 1200); } return true;
    }
    return false;
  }
  const d = nearDoor(); if (d && d.service) { enterDoor(d); return true; }
  if (hoopNear()) { gymMenu(); return true; }
  const b = nearBench(); if (b) { sit(b); return true; }
  return false;
}
function sleepNow(q) {
  const f = document.getElementById('fade'); f.style.display = 'flex'; f.textContent = '😴 Zzz…';
  setTimeout(() => { GT.min += 8 * 60; if (GT.min >= 1440) { GT.min -= 1440; GT.day++; } L.needs.sommeil = q; L.needs.faim = Math.max(0, L.needs.faim - 20); L.needs.soif = Math.max(0, L.needs.soif - 25); f.style.display = 'none'; banner('Bien dormi !', 1200); }, 1800);
}
// accidents hurt the driver by impact speed (provisional values): < 20 km/h nothing, 20-50 −10, 50-90 −30, 90-150 −70, 150+ fatal
function crashHurt(kmh) { if (kmh < 20) return 0; if (kmh < 50) return 10; if (kmh < 90) return 30; if (kmh < 150) return 70; return 999; }
// death: the player wakes up at the hospital after an emergency stay: 150 $ (or what is left), the cash carried is lost, half health
function die(reason) { if (L.fainting) return; L.fainting = true; const hosp = jobSpots.find(s => s.kind === 'hospital'); const f = document.getElementById('fade'); f.style.display = 'flex'; f.textContent = reason + '… réanimation à l’hôpital';
  if (player.inCar) { player.inCar.speed = 0; parkedPlayerCars.push(player.inCar); player.inCar = null; player.ch.o.visible = true; } if (inside) inside = null; L.sitting = null;
  setTimeout(() => { if (hosp) player.pos.set(hosp.pos.x, SW, hosp.pos.z + 1); const lost = M.money; M.money = 0; const fee = Math.min(150, L.bank); L.bank -= fee;
    Object.assign(L.needs, { sante: 50, sommeil: Math.max(L.needs.sommeil, 50), faim: Math.max(L.needs.faim, 40), soif: Math.max(L.needs.soif, 40) }); L.sick = false; L.boostUntil = 0;
    f.style.display = 'none'; banner('🏥 Réanimé · soins −' + fee + ' $ · argent liquide perdu −' + Math.round(lost) + ' $', 3200); L.fainting = false; }, 2600); }
function faint(reason) {
  const hosp = jobSpots.find(s => s.kind === 'hospital');
  const f = document.getElementById('fade'); f.style.display = 'flex'; f.textContent = '💫 ' + reason + '… réveil à l’hôpital';
  if (player.inCar) { player.inCar.speed = 0; parkedPlayerCars.push(player.inCar); player.inCar = null; player.ch.o.visible = true; }
  if (inside) inside = null; L.sitting = null;
  setTimeout(() => {
    if (hosp) player.pos.set(hosp.pos.x, SW, hosp.pos.z + 1);
    const fee = Math.min(50, M.money + L.bank); if (fee) payMoney(fee);
    Object.assign(L.needs, { sommeil: Math.max(L.needs.sommeil, 60), sante: 70, faim: Math.max(L.needs.faim, 40), soif: Math.max(L.needs.soif, 40) });
    L.sick = false; f.style.display = 'none'; banner('🏥 Soigné à l’hôpital (−' + fee + ' $)', 2200);
  }, 2200);
}

// ---- per-frame
let lifeT = 0, saveT = 0;
function updateLife(dt) {
  if (!game.on) return;
  const n = L.needs, car = player.inCar;
  // placement ghost

  if (L.sitting) { player.pos.x = L.sitting.x; player.pos.z = L.sitting.z; player.ch.o.position.y = player.pos.y - 0.35; n.sommeil = Math.min(100, n.sommeil + dt * 0.6); }
  if (L.working) { const w = L.working; w.t -= dt; n.sommeil -= dt * 0.4; n.faim -= dt * 0.2; if (w.t <= 0) { L.working = null; document.getElementById('fade').style.display = 'none'; if (w.bank) { moneyTag('Intérim'); L.bank += w.payN; L.earned = (L.earned || 0) + w.payN; banner('Mission terminée +' + w.payN + ' $ (banque)', 2200); phoneNotify('👔 Intérim', w.label + ' : +' + w.payN + ' $ versés sur ton compte'); } else pay(w.payN, '💼 ' + w.label); } }
  // needs decay on the game clock (1 real hour = 24 game hours, gm = game minutes elapsed this frame):
  // a full bar empties in 16 game h (hunger), 12 h (thirst), 24 h (hygiene), 20 h (sleep) = 40 / 30 / 60 / 50 real minutes; running costs 50 % more
  const run = keys.has('ShiftLeft') && !car, gm = dt * 1440 / DAY_SEC, rk = run ? 1.5 : 1;
  n.faim -= gm * 100 / (16 * 60) * rk; n.soif -= gm * 100 / (12 * 60) * rk; n.hygiene -= gm * 100 / (24 * 60) * rk; n.sommeil -= gm * 100 / ((L.sick ? 14 : 20) * 60);
  if (n.faim <= 0 || n.soif <= 0) n.sante -= gm * 100 / (5 * 60);   // starving / dehydrated: health drains over 5 game h (12 real min)
  if (L.sick) n.sante -= gm * 100 / (18 * 60);                       // illness: slow drain until cured
  for (const k in n) n[k] = Math.max(0, Math.min(k === 'sante' ? hpMax() : 100, n[k])); // boost over: back to 100 max
  lifeT += dt;
  if (lifeT > 60) { lifeT = 0; if (n.hygiene < 15 && !L.sick && Math.random() < 0.12) { L.sick = true; banner('🤒 Tu es tombé malade (hygiène) : médicament ou hôpital', 2600); } }
  if ((n.sommeil <= 0 || n.sante <= 0) && !L.fainting) { L.fainting = true; faint(n.sommeil <= 0 ? 'Épuisé, tu tombes dans les pommes' : 'Tu t’effondres'); setTimeout(() => { L.fainting = false; }, 3000); }
  // vehicle fuel, damage, red lights
  for (const c of (L.owned || [])) if (c !== car && c.obj.parent) carSmoke(c, dt);
  if (car) { carSmoke(car, dt);
    if ((car.hp ?? 100) <= 0 && !car.brokeMsg) { car.brokeMsg = true; banner('💥 Moteur en panne ! Appelle la dépanneuse (téléphone → Réparateur)', 4000); phoneNotify('🔧 Panne', (car.name || 'Ton véhicule') + ' ne roule plus : appelle la dépanneuse'); }
    if ((car.fuel ?? 100) <= 0 && !car.fuelMsg) { car.fuelMsg = true; banner('⛽ Panne d’essence ! Appelle la dépanneuse (téléphone → Réparateur)', 4000); }
    if ((car.hp ?? 100) > 0) car.brokeMsg = false; if ((car.fuel ?? 100) > 0) car.fuelMsg = false;
    car.fuel = car.fuel ?? rr(45, 100); car.hp = car.hp ?? 100;
    carWear(car, dt); car.used = gameNow();
    car.fuel = Math.max(0, car.fuel - Math.abs(car.speed) * dt * 0.018 * (car.cons ? (car.electric ? car.cons / 18 : car.cons / 7) : 1) * MOTORS[car.mot].cons * TIRES[car.tg].cons);
    for (const it of intersections.values()) {
      if (Math.abs(it.x - car.obj.position.x) < 3 && Math.abs(it.z - car.obj.position.z) < 3 && Math.abs(car.speed) > 6) {
        const h = car.obj.rotation.y, axis = Math.abs(Math.sin(h)) > Math.abs(Math.cos(h)) ? 'x' : 'z';
        const key = it.i + ',' + it.j;
        if (lightState(it, axis) === 'r' && L.lastFine !== key && !sirenOn()) { L.lastFine = key; const cop = policeWitness(car.obj.position, 45); if (cop) { L.fines += 30; banner('🚨 Une voiture de police t’a vu griller le feu : amende 30 $', 2400); phoneNotify('🚓 Police', 'Feu rouge grillé : amende 30 $'); } }
      } else if (L.lastFine === it.i + ',' + it.j && Math.hypot(it.x - car.obj.position.x, it.z - car.obj.position.z) > 10) L.lastFine = '';
    }
  }
  // rent
  updateProps(dt);
  if (L.gps && !inside && Math.hypot(L.gps.x - player.pos.x, L.gps.z - player.pos.z) < 8) { L.gps = null; banner('Arrivé : ' + L.gpsLabel, 1200); }
  saveT += dt; if (saveT > 15) { saveT = 0; saveGame(true); }
  updateNeedsHud();
}
// ---- money flows: every change of cash + bank is logged with its source and shown as a floating +/− chip
const NH = { w: null, tag: '', tagT: 0 };
function moneyTag(s) { NH.tag = s; NH.tagT = performance.now(); }
function passiveIncome() { // per game day (rents arrive every RENT_PERIOD s = 2 game hours)
  let rent = 0, cost = 0;
  for (const p of L.props || []) { const u = doors[p.uid]; if (!u) continue; const r = unitRent(u, p.furnished) * (1440 / (RENT_PERIOD / 60 * 24)); if (p.own && p.mode === 'invest' && !(p.tenant > 0)) rent += r; else if (!p.own) cost += r; }
  return { rent: Math.round(rent), cost: Math.round(cost) };
}
function trackMoney() {
  const w = walletOf(); if (NH.w === null) { NH.w = w; return; } const d = w - NH.w; if (!d) return; NH.w = w;
  const src = performance.now() - NH.tagT < 1500 ? NH.tag : ''; (L.ledger = L.ledger || []).push({ d, s: src, t: 'J' + GT.day + ' ' + hourStr() }); if (L.ledger.length > 40) L.ledger.splice(0, L.ledger.length - 40);
  const box = document.getElementById('needs'); if (!box) return; const f = document.createElement('div'); f.className = 'mfloat ' + (d > 0 ? 'up' : 'dn'); f.textContent = (d > 0 ? '+' : '−') + Math.abs(d).toLocaleString('fr-FR') + ' $' + (src ? ' · ' + src : '');
  const r = box.getBoundingClientRect(); f.style.left = (r.left + 8) + 'px'; f.style.top = (r.top + 30) + 'px'; document.body.append(f); setTimeout(() => f.remove(), 2600);
}
function financesMenu() {
  menu(() => { const p = passiveIncome(), r = [{ sep: '📈 Revenus passifs (par jour de jeu)' }];
    r.push({ t: '🏠 Loyers reçus — +' + p.rent + ' $', fn: () => {} }); r.push({ t: '🔑 Loyers payés — −' + p.cost + ' $', fn: () => {} });
    for (const p2 of L.props || []) { const u = doors[p2.uid]; if (u && p2.own && p2.mode === 'invest') r.push({ t: '🏢 Appartement ' + u.label + (p2.tenant > 0 ? ' (en attente de locataire)' : '') + ' — +' + unitRent(u, p2.furnished) + ' $', fn: () => {} }); }
    r.push({ sep: '🧾 Derniers mouvements' });
    const lg = (L.ledger || []).slice(-15).reverse(); if (!lg.length) r.push({ t: 'Aucun mouvement pour l’instant', dis: true, fn: () => {} });
    for (const e of lg) r.push({ t: (e.d > 0 ? '💵 ' : '💸 ') + (e.s || (e.d > 0 ? 'Entrée d’argent' : 'Dépense')) + ' (' + e.t + ') — ' + (e.d > 0 ? '+' : '−') + Math.abs(e.d).toLocaleString('fr-FR') + ' $', fn: () => {} });
    openMenu('💳 Mes finances', r, 'Liquide + banque. Les revenus passifs arrivent tout seuls, même quand tu fais autre chose.'); });
}
window._fin = financesMenu;
function updateNeedsHud() {
  trackMoney();
  { const mi = document.getElementById('mission'), jb = document.getElementById('job'); if (mi && jb && jb.style.display !== 'none') { const y = Math.round(mi.getBoundingClientRect().bottom + 8) + 'px'; if (jb.style.top !== y) jb.style.top = y; } }
  const el = document.getElementById('needs'); if (!el) return;
  const mo = document.getElementById('money'); if (mo && mo.textContent !== M.money + ' $') mo.textContent = M.money + ' $';
  const n = L.needs; const pi = passiveIncome(); let h = '<p class="cash" onclick="_fin()"><span>💵 ' + M.money + ' $</span><small>🏦 ' + L.bank + ' $</small></p>' + (pi.rent || pi.cost ? '<p class="pas" onclick="_fin()">📈 Passif <b>' + (pi.rent - pi.cost >= 0 ? '+' : '−') + Math.abs(pi.rent - pi.cost) + ' $</b>/jour</p>' : '') + '<em>🕗 ' + hourStr() + ' · Jour ' + GT.day + ' · ' + phase(GT.min / 60) + '</em>';
  for (const k of Object.keys(NEED_ICONS)) { const v = Math.round(n[k]), c = v < 20 ? '#ff5a3c' : v < 45 ? '#ffc21a' : '#3cff8a'; h += '<div><span>' + NEED_ICONS[k] + '</span><i><b style="width:' + v + '%;background:' + c + '"></b></i></div>'; }
  if (L.sick) h += '<em>🤒 Malade</em>';
  h += wevHud(); if (wxState().s === 'pluie' && !inside) h += '<em>🌧️ Pluie</em>';
  const car = player.inCar; if (car) h += '<em>⛽ ' + Math.round(car.fuel ?? 100) + ' % · 🔧 ' + Math.round(car.hp ?? 100) + ' %</em>';
  if (L.gps && !inside) h += '<em>📍 ' + L.gpsLabel + ' : ' + Math.round(Math.hypot(L.gps.x - player.pos.x, L.gps.z - player.pos.z)) + ' m</em>';
  if (el._h !== h) { el._h = h; el.innerHTML = h; }
}
function lifePrompt() {
  { const tp = taxiPrompt(); if (tp) return tp; }
  if (L.placing) return '';
  if (L.sitting) return 'Assis (repos) · E : se lever';
  if (player.inCar && gatePrompt()) return gatePrompt();
  if (inside && inside.door.type === 'lobby' && lobbyPrompt()) return lobbyPrompt();
  if (parkomatNear()) return L.street ? 'E : horodateur — payer 1 h (' + PAID.price + ' $)' : 'Horodateur';
  if (player.inCar) {
    const c = player.inCar, at = (list) => list.find(p => Math.hypot(p.x - c.obj.position.x, p.z - c.obj.position.z) < 2.2);
    if (at(pumpSpots)) return Math.abs(c.speed) < 1 ? 'E : faire le plein (' + Math.ceil((100 - (c.fuel ?? 100)) / 5 * (at(pumpSpots).hw ? 1.5 : 1)) + ' $) · essence ' + Math.round(c.fuel ?? 100) + ' %' : 'Arrête-toi dans le cercle';
    if (at(repairSpots)) return Math.abs(c.speed) < 1 ? 'E : faire réparer (20 $) · état ' + Math.round(c.hp ?? 100) + ' %' : 'Arrête-toi sur la place';
    return (c.fuel ?? 100) <= 0 ? '⛽ Panne d’essence ! Jerrycan (I) ou station-service' : '';
  }
  if (nearDrop()) return 'E : ramasser ' + itemName(nearDrop().id);
  if (inside) {
    const near = (s, r = 1.8) => s && Math.hypot(s.x - player.pos.x, s.z - player.pos.z) < r;
    const home = homeRoom();
    if (inside.room.desks) { const i = inside.room.desks.findIndex(s => near(s, 1.0)); if (i >= 0) return finInit().desk === i ? 'E : ordinateur · Bourse' : 'Bureau ' + (i + 1) + ' (non loué)'; }
    if (inside.room.counter && near(inside.room.counter, 1.6)) return 'E : ' + (inside.door.service ? 'guichet · ' + SERVICES[inside.door.service].label : inside.door.type === 'resto' ? 'comptoir (à emporter · livreur)' : 'accueil');
    if (inside.room.seats && inside.room.seats.some(s => near(s, 1.3))) return 'E : s’asseoir et commander';
    if (near(roomSpot('bed'), 2.2)) return home ? 'E : dormir' : 'Lit (pas chez toi)';
    if (near(roomSpot('bath'), 2.0)) return home ? 'E : se laver' : 'Baignoire (pas chez toi)';
    if (near(roomSpot('chest')) && home) return 'E : ouvrir le coffre';
    if (near(roomSpot('kitchen'), 2.4)) return 'E : cuisiner (recettes)';
    if (inside.room.shelves) for (const s of inside.room.shelves) if (near(s, 1.6)) return 'E : prendre un produit sur l’étagère';
    if (home) for (const e of furnOf(inside.door.id)) if (Math.hypot(inside.room.ox + e.x - player.pos.x, inside.room.oz + e.z - player.pos.z) < 1.8) return 'X : reprendre ce meuble';
    return '';
  }
  const d = nearDoor(); if (d && d.service) return 'E : ' + SERVICES[d.service].label;
  if (d && d.type === 'appart' && L.props.some(p => doors[p.uid] && doors[p.uid].of === d)) return 'E : entrer dans mon immeuble';
  if (nearBench()) return 'E : s’asseoir';
  return '';
}
function drawLifeOnMap(c, k) {
  for (const d of doors) if (d.service) { c.fillStyle = SERVICES[d.service].color; c.fillRect((d.x + HALF) * k - 2.5, (d.z + HALF) * k - 2.5, 5, 5); }
  if (L.home !== null) { const h = doors[L.home]; c.fillStyle = '#fff'; c.font = '11px sans-serif'; c.fillText('🏠', (h.x + HALF) * k - 6, (h.z + HALF) * k + 4); }
  { const gt = gpsTarget(); if (gt && !L.gps) { c.strokeStyle = '#ffd54f'; c.lineWidth = 2; c.setLineDash([3, 3]); c.beginPath(); c.moveTo((player.pos.x + HALF) * k, (player.pos.z + HALF) * k); c.lineTo((gt.x + HALF) * k, (gt.z + HALF) * k); c.stroke(); c.setLineDash([]); } }
  if (L.gps) { c.strokeStyle = '#fff'; c.lineWidth = 2; c.setLineDash([3, 3]); c.beginPath(); c.moveTo((player.pos.x + HALF) * k, (player.pos.z + HALF) * k); c.lineTo((L.gps.x + HALF) * k, (L.gps.z + HALF) * k); c.stroke(); c.setLineDash([]); }
}
// ---- save / load (this browser)
function saveGame(quiet) {
  try { localStorage.setItem('cartooncity_save', JSON.stringify({ t: Date.now(), money: M.money, bank: L.bank, inv: L.inv, needs: L.needs, sick: L.sick, props: L.props.map(p => ({ b: doors[p.uid].of.id, k: doors[p.uid].of.units.indexOf(doors[p.uid]), own: p.own, mode: p.mode, furnished: p.furnished, due: p.due, tenant: p.tenant, furn: (p.furn || []).map(e => ({ m: e.m, x: e.x, z: e.z, r: e.r, y: e.y || 0 })) })), fines: L.fines, permis: L.permis, x2: { biz: L.biz || {}, bizDay: L.bizDay, fac: L.fac || null, ads: L.ads || [], cars: L.owned.filter(c => c.vmp).map(c => ({ n: c.vmp, x: +c.obj.position.x.toFixed(1), z: +c.obj.position.z.toFixed(1), r: +c.obj.rotation.y.toFixed(2), fuel: Math.round(c.fuel), hp: Math.round(c.hp), plate: carKey(c), trunk: c.trunk || {}, tire: c.tire, tg: c.tg, mot: c.mot, km: c.km })), taxes: L.taxes, taxDay: L.taxDay, earned: L.earned, hotel: L.hotel, prison: L.prison && { until: L.prison.until }, interim: L.interim, fin: L.fin, eco: L.eco, wh: L.wh, comptoir: L.comptoir, pack: L.pack, truck: L.truck, truckDay: L.truckDay, loans: L.loans, startLoanUsed: L.startLoanUsed, resM: L.resM, util: L.util, eau: L.eau, elec: L.elec, eauDay: L.eauDay, elecDay: L.elecDay, utilDay: L.utilDay, loan: L.loan, loanBase: L.loanBase, loanDay: L.loanDay, ins: L.ins, insDay: L.insDay, gymUntil: L.gymUntil, wev: L.wev, wx: L.wx, tickets: L.tickets }, chest, job: J.job, jinv: J.inv })); if (!quiet) banner('💾 Sauvegardé', 900); } catch (e) {}
  cloudPush(!!quiet === false);
}
function loadGame() {
  try {
    const s = JSON.parse(localStorage.getItem('cartooncity_save') || 'null'); if (!s) return;
    M.money = s.money; L.bank = s.bank; L.inv = s.inv || {}; Object.assign(L.needs, s.needs || {}); L.sick = !!s.sick; L.props = [];
    for (const q of s.props || []) { const b = doors[q.b]; if (!b) continue; const u = unitsOf(b)[q.k]; if (!u) continue; u.npc = false; u.furnished = q.furnished; L.props.push({ uid: u.id, own: q.own, mode: q.mode, furnished: q.furnished, due: q.due || RENT_PERIOD, tenant: q.tenant || 0, furn: q.furn || [] }); }
    if (!s.props && s.home != null && doors[s.home]) { setHome(doors[s.home], !!s.homeRent); const p = L.props[0]; if (p) p.furn = s.furn || []; }
    syncHome(); L.furn = []; L.fines = s.fines || 0; L.permis = !!s.permis; Object.assign(L, s.x2 || {}); const savedCars = (s.x2 && s.x2.cars) || []; delete L.cars; (async () => { if (!VCAT.length) await loadVCat(); for (const q of savedCars) { const v = VCAT.find(v => v.n === q.n); if (v) { const c = await buyVeh(null, v, { x: q.x, z: q.z, r: q.r }); c.fuel = q.fuel; c.hp = q.hp; if (q.plate) c.plate = q.plate; if (q.tire != null) { c.tire = q.tire; c.tg = q.tg; c.mot = q.mot; c.km = q.km || 0; c.electric = q.mot === 'elec' || c.electric; } c.trunk = q.trunk || {}; } } })(); Object.assign(chest, s.chest || {}); J.job = s.job || null; J.inv = s.jinv || {};
    if (L.props.some(p => p.furn.length)) loadInteriorPack();
    updateMissionHud();
  } catch (e) {}
}

// ================================================================ INTERIORS (enterable buildings)
const doors = [];          // { id, x, z, out:[ox,oz], type, built }
const INT_TYPES = {
  lobby: { label: 'Hall', color: 0xb0bec5 }, hotelroom: { label: 'Chambre d’hôtel', color: 0xb0bec5 },
  appart: { label: 'Appartement', color: 0x7ad3ff },
  resto: { label: 'Restaurant', color: 0xff8a3c },
  epicerie: { label: 'Épicerie', color: 0x6ee06e },
  jouets: { label: '🏋️ Salle de sport', color: 0xff5ad0 },
  entrepot: { label: 'Entrepôt', color: 0xc9a46a },
  service: { label: 'Service', color: 0xffffff },
};
const INT_W = [['appart', 45], ['resto', 15], ['epicerie', 15], ['jouets', 13], ['entrepot', 12]];
function pickIntType(i) { let r = ((i * 2654435761) >>> 0) % 100; for (const [t, w] of INT_W) { if (r < w) return t; r -= w; } return 'appart'; }
// called during layout for each building that gets a street door
function registerDoor(x, z, ox, oz) {
  const id = doors.length, type = pickIntType(id + 7);
  doors.push({ id, x, z, out: [ox, oz], type, built: null });

}
let doorMarks = null;
function initDoorMarks() {
  const g = new THREE.RingGeometry(0.55, 0.85, 28); g.rotateX(-Math.PI / 2);
  doorMarks = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, opacity: 0.9, depthWrite: false }), doors.length);
  const c = new THREE.Color();
  doors.forEach((d, i) => { _m.makeTranslation(d.x, SW + 0.05, d.z); doorMarks.setMatrixAt(i, _m); doorMarks.setColorAt(i, c.setHex(INT_TYPES[d.type].color)); });
  doorMarks.computeBoundingSphere(); doorMarks.frustumCulled = false; scene.add(doorMarks);
}

// ---- lazy asset loading
let ipackReady = null, ipackDone = false, IPFAST = false;
function loadInteriorPack(bg) {
  if (!bg) { IPFAST = true; if (!ipackDone) say('Ouverture du bâtiment…'); }
  if (ipackReady) return ipackReady.then(() => { say(''); });
  ipackReady = (async () => {
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const PK = [['miindex.json', 'mipack0.bin'], ['mgindex.json', 'mgpack0.bin']].map(([ix, bin]) => Promise.all([fetch(BASE + ix).then(r => r.json()), fetchPackBuf(bin)])); // both downloads in parallel
    for (const pk of PK) {
    const [idx, buf] = await pk;
    // parsed in small time slices so the game keeps running while the pack streams in (no freeze on the first door)
    let slice = performance.now();
    for (const [name, [off, len]] of Object.entries(idx)) {
      window.__ipn = (window.__ipn || 0) + 1;
      if (!IPFAST && performance.now() - slice > 6) { await new Promise(r => setTimeout(r, 0)); slice = performance.now(); }
      try {
        const g = await loader.parseAsync(buf.slice(off, off + len), '');
        g.scene.traverse(o => { if (o.isMesh) floatGeo(o.geometry); });
        g.scene.updateMatrixWorld(true);
        const parts = [];
        g.scene.traverse(o => { if (o.isMesh) { const mats = Array.isArray(o.material) ? o.material : [o.material]; if (mats.length === 1) parts.push({ geo: o.geometry, mat: sharedMat(mats[0]), mtx: o.matrixWorld.clone() }); else for (const grp of o.geometry.groups) { const geo = o.geometry.clone(); geo.clearGroups(); geo.setIndex(new THREE.BufferAttribute(geo.index.array.slice(grp.start, grp.start + grp.count), 1)); parts.push({ geo, mat: sharedMat(mats[grp.materialIndex]), mtx: o.matrixWorld.clone(), wheel: isWheel(o) }); } } });
        proto[name] = { parts: mergeParts(parts), bb: new THREE.Box3().setFromObject(g.scene) };
      } catch (e) { console.warn('int', name, e && e.message); }
    }
    }
     await Promise.race([loadX2(), new Promise(r => setTimeout(r, 6000))]); // hospital extras never hold the door shut
    say('');
  })();
  return ipackReady;
}
const fbxSets = {};
async function loadFbxSet(set) {
  if (fbxSets[set]) return fbxSets[set];
  fbxSets[set] = (async () => {
    say('Chargement des objets…');
    const list = (await (await fetch(BASE + 'int/sets.json')).json())[set] || [];
    const tex = set === 'toys' ? 'cc_models' : 'cc_food';
    const mgr = new THREE.LoadingManager(); mgr.setURLModifier(u => /\.(png|jpg|tga)$/i.test(u) ? 'data:,' : u);
    const L = new FBXLoader(mgr);
    let n = 0; let PIDX = null, PBUF = null; // one packed file per set instead of hundreds of requests
    try { [PIDX, PBUF] = await Promise.all([fetch(BASE + 'int/' + set + '.json').then(r => r.json()), fetchPackBuf('int/' + set + '.bin')]); } catch (e) { PIDX = null; }
    await Promise.all(list.map(async (name) => {
      let o; try { if (PIDX && PIDX[name]) { const [off, len] = PIDX[name]; o = L.parse(PBUF.slice(off, off + len), BASE + 'int/'); } else o = await L.loadAsync(BASE + 'int/' + name + '.fbx'); } catch (e) { return; }
      o.traverse(m => { if (!m.isMesh) return; const ms = Array.isArray(m.material) ? m.material : [m.material];
        const out = ms.map(mt => { const f = new THREE.MeshStandardMaterial({ name: 'CC_' + tex, color: 0xffffff, roughness: 0.85, metalness: 0 }); f.userData = { tex }; return sharedMat(f); });
        m.material = Array.isArray(m.material) ? out : out[0]; });
      const wrap = new THREE.Group(); wrap.add(o); wrap.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(wrap), c = bb.getCenter(new THREE.Vector3());
      o.position.set(-c.x, -bb.min.y, -c.z); wrap.updateMatrixWorld(true);
      const parts = [];
      wrap.traverse(m => { if (!m.isMesh) return; const ms = Array.isArray(m.material) ? m.material : [m.material];
        if (ms.length === 1 || !m.geometry.groups.length) parts.push({ geo: m.geometry, mat: ms[0], mtx: m.matrixWorld.clone() });
        else for (const g of m.geometry.groups) { const geo = m.geometry.clone(); geo.clearGroups(); if (geo.index) geo.setIndex(new THREE.BufferAttribute(geo.index.array.slice(g.start, g.start + g.count), 1)); else for (const key in geo.attributes) { const at = geo.attributes[key]; geo.setAttribute(key, new THREE.BufferAttribute(at.array.slice(g.start * at.itemSize, (g.start + g.count) * at.itemSize), at.itemSize)); } parts.push({ geo, mat: ms[g.materialIndex], mtx: m.matrixWorld.clone(), wheel: isWheel(m) }); } });
      proto[name] = { parts: mergeParts(parts), bb: new THREE.Box3().setFromObject(wrap) };
      if (++n % 40 === 0) say(`Chargement des objets… ${n}/${list.length}`);
    }));
    say('');
    return list.filter(nm => proto[nm]);
  })();
  return fbxSets[set];
}

// ---- room building helpers
let curRoom = null;         // room being built
function iput(name, x, z, rot = 0, y = 0, col = true, sc = 1) {
  if (!proto[name]) return null;
  const o = makeObject(name); if (/^K_/.test(name)) sc *= 0.45;
  o.position.set(curRoom.ox + x, y, curRoom.oz + z); o.rotation.y = rot; o.scale.setScalar(sc);
  curRoom.group.add(o);
  if (col) {
    const f = footprint(name, rot);
    if ((f.maxx - f.minx) > 0.25 || (f.maxz - f.minz) > 0.25) curRoom.cols.push([curRoom.ox + x + f.minx * sc, curRoom.oz + z + f.minz * sc, curRoom.ox + x + f.maxx * sc, curRoom.oz + z + f.maxz * sc]);
  }
  return o;
}
const topOf = (name, sc = 1) => proto[name] ? proto[name].bb.max.y * sc : 0.8;
const pickExisting = (arr) => { const a = arr.filter(n => proto[n]); return a.length ? a[Math.floor(rnd() * a.length)] : null; };
function iputOn(baseName, items, x, z, rot, n = 4, spread = 0.5, sc = 1) {
  const y = topOf(baseName);
  for (let k = 0; k < n; k++) { const it = pickExisting(items); if (!it) continue; const a = rot, lx = n > 1 ? -spread + (2 * spread) * k / (n - 1) : 0, lz = 0; const bb = proto[it] && proto[it].bb, dim = bb ? Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z) : 0, s2 = dim > 0 ? Math.min(sc, 0.55 / dim) : sc; /* nothing on a shelf bigger than the shelf itself */ iput(it, x + lx * Math.cos(a) + lz * Math.sin(a), z - lx * Math.sin(a) + lz * Math.cos(a), a, y, false, s2); } // evenly spaced along the shelf / table, facing its front
}
// room shell: W x D tiles of 2.5 m, door gap on the south wall at tile doorI
// storage: boxes lined up and stacked (no random scatter): rows along the area, same orientation, 2-3 high depending on their size
function stockPile(list, x0, z0, x1, z1, n) { const L = list.filter(k => proto[k]); if (!L.length) return; let placed = 0, x = x0, z = z0, rowD = 0;
  while (placed < n) { const nm = L[placed % L.length], f = footprint(nm, 0), w = f.maxx - f.minx, d = f.maxz - f.minz, h = proto[nm].bb.max.y - proto[nm].bb.min.y;
    if (x + w > x1) { x = x0; z += rowD + 0.15; rowD = 0; } if (z + d > z1) break; const lv = Math.max(1, Math.min(3, Math.floor(1.3 / Math.max(0.2, h))));
    for (let k = 0; k < lv && placed < n; k++, placed++) iput(nm, x + w / 2 - (f.minx + f.maxx) / 2, z + d / 2 - (f.minz + f.maxz) / 2, 0, k * h, false);
    x += w + 0.1; rowD = Math.max(rowD, d); } }
function shell(W, D, floor, wall, doorI) {
  const r = curRoom, T = 2.5;
  r.w = W * T; r.d = D * T;
  r.walls = { N: new THREE.Group(), S: new THREE.Group(), W: new THREE.Group(), E: new THREE.Group() };
  for (const k in r.walls) r.group.add(r.walls[k]);
  for (let i = 0; i < W; i++) for (let j = 0; j < D; j++) iput(floor, i * T + T / 2, j * T + T / 2, 0, -topOf(floor), false);
  const wallAt = (side, cx, cz, rot) => { const o = makeObject(wall); o.position.set(r.ox + cx, 0, r.oz + cz); o.rotation.y = rot; r.walls[side].add(o); };
  for (let i = 0; i < W; i++) {
    wallAt('N', i * T + T / 2, 0, 0);
    if (i !== doorI) wallAt('S', i * T + T / 2, r.d, Math.PI);
  }
  for (let j = 0; j < D; j++) { wallAt('W', 0, j * T + T / 2, Math.PI / 2); wallAt('E', r.w, j * T + T / 2, -Math.PI / 2); }
  // wall colliders (south wall leaves the door gap)
  const t = 0.2;
  r.cols.push([r.ox - t, r.oz - t, r.ox + r.w + t, r.oz + t], [r.ox - t, r.oz, r.ox + t, r.oz + r.d], [r.ox + r.w - t, r.oz, r.ox + r.w + t, r.oz + r.d]);
  // entrance: 1.3 m opening (one door wide) in the middle of the door tile, wall pieces close the rest
  const OP = 1.3, sd = (T - OP) / 2;
  for (const x0 of [doorI * T, doorI * T + sd + OP]) { const o = makeObject(wall); o.position.set(r.ox + x0 + sd / 2, 0, r.oz + r.d); o.rotation.y = Math.PI; o.scale.x = sd / T; r.walls.S.add(o); }
  r.cols.push([r.ox - t, r.oz + r.d - t, r.ox + doorI * T + sd, r.oz + r.d + t], [r.ox + doorI * T + sd + OP, r.oz + r.d - t, r.ox + r.w + t, r.oz + r.d + t]);
  // door leaf standing open against the wall beside the opening + exit marker
  iput(pickExisting(['I_Door_01', 'I_Door_02', 'I_Door_03']) || 'I_Door_01', doorI * T + sd + 0.05, r.d - 0.05, Math.PI / 2, 0, false);
  // closed volume around the room: nothing behind the walls but a dark building shell (no sky, no void)
  { const M = 4, bx = new THREE.Mesh(new THREE.BoxGeometry(r.w + 2 * M, 7, r.d + 2 * M), new THREE.MeshBasicMaterial({ color: 0x1b1f27, side: THREE.BackSide, fog: false }));
    bx.position.set(r.ox + r.w / 2, 3.5 - 0.05, r.oz + r.d / 2); r.group.add(bx);
    const fl = new THREE.Mesh(new THREE.PlaneGeometry(r.w + 2 * M, r.d + 2 * M).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a2f38, roughness: 1 })); fl.position.set(r.ox + r.w / 2, -0.04, r.oz + r.d / 2); r.group.add(fl); }
  r.exit = new THREE.Vector3(r.ox + doorI * T + T / 2, 0, r.oz + r.d - 0.6);
  r.spawn = new THREE.Vector3(r.ox + doorI * T + T / 2, 0, r.oz + r.d - 1.8);
  const mk = makeMarker(0x3cff8a, 2.2); mk.position.copy(r.exit); mk.scale.set(0.55, 1, 0.55); r.group.add(mk);
  r.exitMk = mk;
}
function roomNPC(x, z, clip = 'Idle_A-loop', face = 0) {
  const names = Object.keys(skinned).filter(n => curRoom && curRoom.door && curRoom.door.service === 'police' ? true : !/^(PoliceMan|Mayor|Character_Z_)/.test(n)); // no police uniform behind a civil counter
  const ch = makeChar(names[Math.floor(rnd() * names.length)]);
  ch.o.position.set(curRoom.ox + x, 0, curRoom.oz + z); ch.o.rotation.y = face; play(ch, clip);
  curRoom.npcs.push(ch);
  return ch;
}

// ---- the five interior layouts (all coordinates inside the room: x right, z toward the entrance)
const BOOKS = ['I_Book_01', 'I_Book_02', 'I_Book_03', 'I_Book_04', 'I_Candle_01', 'I_Clock_01', 'I_PhotoFrame', 'I_KubikRubik', 'I_NoteBook_01'];
const KITCHEN_OBJ = ['I_Kettle', 'I_Toaster', 'I_Microvawe', 'I_Pot_01', 'I_Pan_01', 'I_Plate_01', 'I_Cup_01', 'I_Bread', 'I_Apple', 'I_Banana', 'I_Orange'];
function buildAppartOld() {
  curRoom.wallName = pickExisting(['I_Wall_01', 'I_Wall_02', 'I_Wall_03', 'I_Wall_04', 'I_Wall_05']);
  shell(5, 4, pickExisting(['I_Floor_03', 'I_Floor_05', 'I_Floor_08', 'I_Floor_12']), curRoom.wallName, 2);
  partition('x', 5, 0, 5, [1, 2]); partition('z', 5, 0, 2, []); partition('z', 10, 2, 4, [2]);
  // living room (south-west)
  iput(pickExisting(['I_Catpet_01', 'I_Catpet_02', 'I_Catpet_03']), 2.6, 7.4, 0, 0.01, false);
  iput(pickExisting(['I_Sofa_01', 'I_Sofa_03', 'I_Sofa_05', 'I_Sofa_07']), 2.6, 5.6, Math.PI); // faces the TV (south)
  iput('I_TV_Shelf', 2.6, 9.6, Math.PI, 0.45, false); iput('I_RoomTable_01', 2.6, 9.55, Math.PI); iput('I_TV', 2.6, 9.6, Math.PI, topOf('I_RoomTable_01'), false);
  iput('I_Lamp_01', 0.5, 5.9); iput('I_Library', 0.25, 7.6, Math.PI / 2); iputOn('I_Library', BOOKS, 0.25, 7.6, Math.PI / 2, 0);
  iput(pickExisting(['I_Flower_01', 'I_Flower_02', 'I_Flower_03']), 0.5, 9.5); iput(pickExisting(['I_Fireplace_01', 'I_Fireplace_02']), 4.7, 9.75, Math.PI);
  // bedroom (north-west)
  iput(pickExisting(['I_Bed1_01', 'I_Bed1_02', 'I_Bed2_01', 'I_Bed2_02']), 2.0, 1.45, 0);
  iput(pickExisting(['I_Bed_Table_01', 'I_Bed_Table_02']), 0.55, 0.35); iput('I_Lamp_03', 0.55, 0.35, 0, topOf('I_Bed_Table_01'), false);
  iput(pickExisting(['I_RoomFurniture_01', 'I_RoomFurniture_02', 'I_RoomFurniture_03', 'I_RoomFurniture_04']), 4.6, 0.4);
  iput(pickExisting(['I_Catpet_04', 'I_Catpet_05']), 2.0, 3.2, 0, 0.01, false);
  for (const [n, x] of [['I_Picture_01', 2.0], ['I_Picture_03', 6.5], ['I_Clock_02', 9]]) iput(n, x, 0.16, 0, 1.55, false);
  // kitchen (north-east)
  const tops = ['I_KitchenTabletop1_01', 'I_KitchenTabletop1_02', 'I_KitchenTabletop1_03', 'I_KitchenTabletop1_04'];
  let kx = 7.9; for (let i = 0; i < 4; i++) { const n = i === 2 ? 'I_Oven' : pickExisting(tops); iput(n, kx, 0.4, 0); if (i !== 2) iputOn(n, KITCHEN_OBJ, kx, 0.4, 0, 1, 0.3); kx += 1.14; }
  iput('I_RangeHood', 7.9 + 2 * 1.14, 0.25, 0, 1.75, false);
  iput(pickExisting(['I_KitchenTable_01', 'I_KitchenTable_02', 'I_KitchenTable_03']), 10.2, 3.0, 0);
  for (const [dx, dz, r] of [[-0.55, -0.85, 0], [0.55, -0.85, 0], [-0.55, 0.85, Math.PI], [0.55, 0.85, Math.PI]]) iput(pickExisting(['I_KitchenChair_01', 'I_KitchenChair_02']), 10.2 + dx, 3.0 + dz, r);
  iputOn('I_KitchenTable_01', ['I_Plate_01', 'I_Cup_02', 'I_Pizza_01', 'I_Cake', 'I_Watermelon_01'], 10.2, 3.0, 0, 3, 0.5);
  // bathroom corner (south-east)
  iput('I_Bath', 11.6, 6.8, Math.PI / 2); iput(pickExisting(['I_Toilet_01', 'I_Toilet_02']), 12.1, 9.3, -Math.PI / 2);
  iput('I_Washer_01', 12.1, 5.6, -Math.PI / 2); iput(pickExisting(['I_ShowerCarpet_01', 'I_ShowerCarpet_02']), 10.7, 6.8, Math.PI / 2, 0.01, false);
  iput('I_Towel_01', 12.3, 8.2, -Math.PI / 2, 1.2, false); iput('I_Trash_01', 10.6, 9.6);
  // office corner
  iput('I_PC_Table', 8.4, 8.9, Math.PI); iput('I_PC_Screen', 8.4, 9.0, Math.PI, topOf('I_PC_Table'), false); iput('I_OfficeChair_01', 8.4, 8.1, Math.PI);
  
}
function buildResto() {
  shell(6, 4, pickExisting(['I_Floor_10', 'I_Floor_14', 'I_Floor_20']), pickExisting(['I_Wall_06', 'I_Wall_07', 'I_Wall_08', 'I_Wall_01']), 3);
  // kitchen line on the north wall (restaurant pack)
  const line = ['R_Furnit_A_1_A', 'R_Furnit_A_2_A', 'R_Owen_A', 'R_Furnit_A_4_A', 'R_Sink_A', 'R_Furnit_A_6_A', 'R_Furnit_A_5_A', 'R_Furnit_A_2_A'];
  let x = 0.6;
  for (const n of line) { if (!proto[n]) continue; const f = footprint(n, 0); iput(n, x + (f.maxx - f.minx) / 2, 0.5, 0); if (n !== 'R_Owen_A' && n !== 'R_Sink_A') iputOn(n, ['R_Pan_1_A', 'R_CookingPot_1_A', 'R_CuttingBoard_1_A', 'R_KnifeHolder', 'R_Bowl_1_A', 'R_Toster_1_A', 'R_CoffeeMachine_1_A', 'R_Microvawe_A'], x + (f.maxx - f.minx) / 2, 0.5, 0, 1, 0.2); if (n === 'R_Owen_A') iput('R_RangeHood_A', x + 0.5, 0.35, 0, 1.8, false); x += f.maxx - f.minx + 0.02; }
  iput('R_StationTable_3_A', 4.5, 2.6, 0); iputOn('R_StationTable_3_A', ['R_Dish_1_PlateReady', 'R_Dish_3_Ready', 'R_Cake_1_A', 'R_Bread_1', 'R_Plate_3_A'], 4.5, 2.6, 0, 4, 1);
  roomNPC(4.5, 1.6, 'Idle_A-loop', 0);
  // bar
  iput(pickExisting(['I_Bar_01', 'I_Bar_02']), 11.5, 2.4, 0); for (const dx of [-0.8, 0, 0.8]) iput(pickExisting(['I_BarChair_01', 'I_BarChair_02']), 11.5 + dx, 3.3, 0);
  // dining room
  const dishes = ['Burger', 'HotDog_1', 'HotDog_2', 'Pizza_A', 'PizzaSlice_A', 'Food_1_A', 'Food_2_B', 'Food_3', 'Mug_1_A', 'Mug_2_B', 'Coffee_1', 'R_Dish_1_PlateReady', 'R_Dish_2_Ready', 'R_Dish_3_Ready', 'R_Dish_4_Ready', 'R_Dish_5_Ready', 'R_Dish_6_Ready', 'R_Coffy_A', 'R_ChessBurger_Ready', 'R_Cake_3_Ready'];
  for (const tx of [2.5, 6.5, 10.5]) for (const tz of [5.4, 8.2]) {
    if (tx === 6.5 && tz === 8.2) continue; // keep the entrance free
    iput(pickExisting(['I_KitchenTable_01', 'I_KitchenTable_03']), tx, tz, 0);
    for (const [dx, dz, r] of [[-0.45, -0.85, 0], [0.45, -0.85, 0], [-0.45, 0.85, Math.PI], [0.45, 0.85, Math.PI]]) iput(pickExisting(['R_Chair_1_A', 'R_Chair_2_A', 'R_Chair_3_A']), tx + dx, tz + dz, r);
    iputOn('I_KitchenTable_01', dishes, tx, tz, 0, 2, 0.4);
    (curRoom.seats = curRoom.seats || []).push({ x: curRoom.ox + tx + 0.45, z: curRoom.oz + tz + 0.85, rot: 0 });
    if (chance(0.6)) { const c = roomNPC(tx - 0.45, tz - 0.85, 'Idle_B-loop', 0); if (c) sitters.push(c); }
  }
  curRoom.counter = new THREE.Vector3(curRoom.ox + 10.4, 0, curRoom.oz + 2.4); roomNPC(12.4, 2.4, 'Idle_A-loop', -Math.PI / 2);
  iput('R_Sofa_2_A', 14.4, 6.8, -Math.PI / 2); iput('R_Gramophone', 14.5, 9.4, -Math.PI / 2);
  for (const vx of [1, 5, 9, 13]) iput(pickExisting(['R_Vines_1_1', 'R_Vines_3_1']), vx, 0.15, 0, 2.0, false);
  iput(pickExisting(['I_Flower_04', 'I_Flower_05']), 0.5, 9.5); iput(pickExisting(['I_Flower_06', 'I_Flower_07']), 14.5, 4.5);
}
// products lined up in tidy rows (assets only)
const GROCERY = ['Jar_1_A', 'Jar_1_D', 'Jar_1_G', 'Jar_2_A', 'Jar_2_E', 'Jar_2_I', 'Jar_3_B', 'Jar_3_F', 'Jar_3_K', 'BagFood_1_A', 'BagFood_1_C', 'BagFood_2_B', 'Ketchap', 'G_Can_1', 'G_Can_2', 'G_Can_3', 'G_Milk_1', 'G_Milk_2', 'G_Milk_3', 'G_Juice_Carton_1', 'G_Juice_Carton_4', 'G_Juice_Carton_5', 'G_Bottle_1', 'G_Bottle_2', 'G_Bottle_4', 'G_Fish_Can_1', 'G_Fish_Can_3', 'G_Honey_Container_1', 'G_Salt_Pot_1', 'G_Food_Box'];
const PRODUCE = ['G_Apple_1', 'G_Apple_2', 'G_Orange_1', 'G_Lemon_1', 'G_Tomato_1', 'G_Carrot_1', 'G_Pear_1', 'G_Peach_1', 'G_Potato_1', 'G_Eggplant_1', 'G_Corn_1', 'G_Cucumber_1', 'G_Pepper_1'];
const BAKERY = ['Bread_1_A', 'Bread_1_B', 'Bread_1_C', 'Cake_1_A', 'Cake_1_B', 'Cookie_1_A', 'Cookie_2_B', 'Donat_1_B', 'Donat_1_C', 'Donat_1_D', 'G_Bread_1_Tall', 'G_Bread_2_Tall', 'G_Bread_1_Small', 'G_Croissant_1', 'G_Donut_1', 'G_Cake_1', 'G_Cake_2', 'G_Chocolate_1', 'G_Pizza_1'];
const PHARMA = ['G_Pills_1', 'G_Pills_2', 'G_Pills_3', 'G_Fluid_Soap_1', 'G_Fluid_Soap_2', 'G_Fluid_Soap_3', 'G_Solid_Soap_1', 'G_Solid_Soap_2', 'G_Bottle_3', 'G_Bottle_5'];
function stock(items, x0, x1, z, y, rot = 0, rows = 2, sc = 1.6, depth = 0.18) {
  const pool = items.filter(n => proto[n]); if (!pool.length) return;
  for (let r = 0; r < rows; r++) {
    const it = pool[Math.floor(rnd() * pool.length)], b = proto[it].bb, w = Math.max(b.max.x - b.min.x, b.max.z - b.min.z) * sc + 0.05;
    for (let x = x0 + w / 2; x + w / 2 <= x1; x += w) {
      const lz = (r - (rows - 1) / 2) * depth;
      const wx = rot ? z + lz : x, wz = rot ? x : z + lz;
      iput(it, wx, wz, rot, y, false, sc);
    }
  }
}
function wallShelves(x, z0, z1, side, items, levels = [0.75, 1.25, 1.75]) { // planks on a side wall, along z
  const rot = side < 0 ? Math.PI / 2 : -Math.PI / 2;
  for (let z = z0; z + 1.16 <= z1; z += 1.2) for (const y of levels) { iput('G_Shelf_1', x, z + 0.58, rot, y, false); stock(items, z + 0.05, z + 1.11, x, y + 0.1, Math.PI / 2, 1, 1.5); }
}
function buildEpicerie(food) {
  shell(5, 4, pickExisting(['I_Floor_03', 'I_Floor_05', 'I_Floor_08', 'I_Floor_12']), pickExisting(['I_Wall_02', 'I_Wall_09', 'I_Wall_10']), 2);
  const R = curRoom; R.shelves = [];
  // fresh produce stand: Kay Lousberg vegetable crates along the west wall, two levels
  for (let k = 0; k < 6; k++) { const n = 'CR_' + CR_NAMES[k % 4]; iput(n, 0.45, 4.6 + k * 0.7, Math.PI / 2); if (k % 2 === 0) iput('CR_' + CR_NAMES[(k + 1) % 4], 0.45, 4.6 + k * 0.7, Math.PI / 2, 0.42, false); }
  // refrigerated wall (north)
  const fr = ['G_Fridge_1', 'G_Fridge_2', 'G_Fridge_3'].filter(n => proto[n]);
  for (let k = 0; k < 9 && fr.length; k++) iput(fr[k % fr.length], 1.6 + k * 1.05, 0.55, 0);
  // two aisles of stand shelves, products in rows on top
  const st = proto.R_StandShelf_1_A ? 'R_StandShelf_1_A' : null, y = st ? topOf(st) : 0.9;
  for (const [z, items] of [[3.6, GROCERY], [6.0, BAKERY]]) {
    for (let k = 0; k < 6; k++) if (st) iput(st, 2.5 + k * 1.0, z, Math.PI / 2);
    stock(items, 2.0, 8.0, z, y, 0, 3, 1.6, 0.16);
    R.shelves.push(new THREE.Vector3(R.ox + 4, 0, R.oz + z + 0.9), new THREE.Vector3(R.ox + 7, 0, R.oz + z + 0.9));
  }
  // wall shelves (west) and fruit tables
  wallShelves(0.25, 2.0, 8.2, -1, GROCERY);
  for (const [x, z] of [[10.6, 3.4], [10.6, 5.2]]) { iput('G_Table_1', x, z); stock(PRODUCE, x - 0.6, x + 0.6, z, topOf('G_Table_1'), 0, 4, 1.8, 0.28); R.shelves.push(new THREE.Vector3(R.ox + x - 1.1, 0, R.oz + z)); }
  for (const [n, x, z] of [['K_Food_Crate_Large_Apples', 1.0, 8.9], ['K_Food_Basket_A_Berries', 2.1, 9.3], ['K_Food_Barrel_Fish', 3.1, 8.9]]) iput(n, x, z, 0);
  // checkout: kitchen counter + screen + laptop (no cash-register model in the packs)
  if (proto.G_Kitchen_Cabinet_1) { iput('G_Kitchen_Cabinet_1', 9.9, 7.6, 0); const t = topOf('G_Kitchen_Cabinet_1'); iput('G_Screen_1', 9.2, 7.5, Math.PI, t, false); iput('G_Laptop_1', 10.6, 7.5, Math.PI, t, false); }
  roomNPC(9.9, 7.0, 'Idle_A-loop', 0); curRoom.counter = new THREE.Vector3(curRoom.ox + 9.9, 0, curRoom.oz + 8.5); roomNPC(5, 4.9, 'LookingAround-loop', 0); if (chance(0.5)) roomNPC(7.5, 7.2, 'Idle_B-loop', Math.PI);
}
// gym (the GymSign shop): reception desk at the entrance, machines on mats, free weights on the wall side, boxing corner, members training
function buildGym(toys) {
  shell(6, 5, 'I_Floor_12', pickExisting(['I_Wall_03', 'I_Wall_11', 'I_Wall_12']), 2);
  const R = curRoom, all = toys.filter(n => /^T_Gym_\d+$/.test(n) && proto[n]), mats = toys.filter(n => /^T_Carpet_/.test(n)), box = toys.filter(n => /^T_Boxer_/.test(n)), net = toys.find(n => /^T_Basketball_Net/.test(n));
  const size = n => { const s = proto[n].bb.getSize(new THREE.Vector3()); return Math.max(s.x, s.y, s.z); };
  const bigBox = box.filter(b => proto[b] && size(b) > 1.2); /* toy-size boxing items are not punching bags */
  const machines = all.filter(n => size(n) > 1.0), weights = all.filter(n => size(n) <= 1.0);
  // reception just inside the door
  counter(9.6, 10.0, 2); roomNPC(9.6, 9.3, 'Idle_A-loop', 0); R.counter = new THREE.Vector3(R.ox + 9.6, 0, R.oz + 11.2); labelAt('Accueil · abonnements', 9.6, 12.2, Math.PI);
  // machines in a row on mats, 2.6 m apart
  const spots = []; machines.forEach((g, i) => { const x = 1.8 + (i % 5) * 2.6, z = i < 5 ? 2.2 : 5.6; if (mats.length) iput(mats[i % mats.length], x, z, 0, 0.01, false); iput(g, x, z, 0); spots.push({ x, z: z + 1.5, face: Math.PI }); });
  // free weights lined up along the left wall like on a rack
  if (proto.R_StandShelf_1_A && weights.length) { for (let k = 0; k < Math.ceil(weights.length / 3); k++) { const z = 5.0 + k * 1.1; iput('R_StandShelf_1_A', 0.45, z, Math.PI / 2); iputOn('R_StandShelf_1_A', weights.slice(k * 3, k * 3 + 3), 0.45, z, Math.PI / 2, Math.min(3, weights.length - k * 3), 0.35); } } else weights.forEach((g, i) => iput(g, 0.6, 5.0 + i * 0.7, Math.PI / 2, 0, false)); // free weights on a real rack, not lying on the floor
  // boxing corner + hoop
  bigBox.slice(0, 2).forEach((b, i) => iput(b, 13.6, 1.6 + i * 2.4, -Math.PI / 2)); if (net) iput(net, 14.4, 7.4, -Math.PI / 2);
  PLANT('large', 0.8, 11.8); PLANT('medium', 14.2, 11.8);
  const pts = spots.map(s => ({ ...s, clip: pick(['Idle_B-loop', 'LookingAround-loop']) }));
  bigBox.slice(0, 2).forEach((b, i) => pts.push({ x: 12.4, z: 1.6 + i * 2.4, face: Math.PI / 2, clip: 'FightM_Combo_A' }));
  for (let k = 0; k < Math.min(3, Math.floor(pts.length / 2)); k++) roomActor(pts.slice(k * 2).concat(pts.slice(0, k * 2)));
  R.hallBox = [1.5, 12.0, 7.8, 9.2];
}
function buildJouets(toys) {
  shell(5, 4, pickExisting(['I_Floor_03', 'I_Floor_05', 'I_Floor_08', 'I_Floor_12', 'I_Floor_10', 'I_Floor_14', 'I_Floor_20']), pickExisting(['I_Wall_03', 'I_Wall_11', 'I_Wall_12']), 2);
  const tables = toys.filter(n => /^T_(Table|Clothes_Table)_/.test(n)), carpets = toys.filter(n => /^T_Carpet_/.test(n));
  const small = toys.filter(n => /^T_(Car_Toy|Robot_Toy|Star_Toy|Pig_Toy|Cube_Toy|Bat_Toy|Mashroom|Dice|Color_Cube|Joystick|Cap|Helmet|Boxer|Basketball_Ball|Football|Volleyball|Rugby|Beach_Ball|Bowling_Pin|Water_Gun|Referee|Laptop|Speaker|Boombox)/.test(n));
  const gym = toys.filter(n => /^T_Gym_/.test(n)), games = toys.filter(n => /^T_(Game|Bowling)_/.test(n));
  if (carpets.length) { iput(carpets[0], 3.5, 4.5, 0, 0.01, false); iput(carpets[1 % carpets.length], 9.5, 5.5, 0, 0.01, false); }
  for (const tz of [3.0, 6.0]) for (const tx of [2.0, 4.8]) { const t = tables.length ? pick(tables) : pickExisting(['R_StationTable_1_A', 'I_KitchenTable_01', 'I_KitchenTable_03']); if (!t || !proto[t]) continue; /* no table → no floating toys */ iput(t, tx, tz, 0); iputOn(t, small, tx, tz, 0, 5, 0.6); }
  // games corner + gym corner
  games.slice(0, 4).forEach((g, i) => iput(g, 1.0 + i * 1.6, 0.8, 0));
  gym.forEach((g, i) => iput(g, 8.0 + (i % 4) * 1.2, 1.2 + Math.floor(i / 4) * 1.6, 0));
  const net = toys.find(n => /^T_Basketball_Net/.test(n)); if (net) iput(net, 12.3, 7.5, -Math.PI / 2);
  { const balls = small.filter(n => /Ball/.test(n)); if (proto.R_StandShelf_1_A && balls.length) { iput('R_StandShelf_1_A', 12.0, 6.5, -Math.PI / 2); iputOn('R_StandShelf_1_A', balls, 12.0, 6.5, -Math.PI / 2, 4, 0.4); } } // balls on a rack, not thrown on the floor
  iput('R_StationTable_1_A', 10.5, 9.0, 0); roomNPC(10.5, 8.1, 'Idle_A-loop', Math.PI);
  roomNPC(3.4, 4.5, 'LookingAround-loop', 0);
  // sport corner: a customer walks between the machines (stops in front of each one, facing it) instead of running in place inside them
  const gp = gym.slice(0, 4).map((g, i) => ({ x: 8.0 + (i % 4) * 1.2, z: 1.2 + 1.05, face: Math.PI, clip: 'Idle_B-loop' })); if (gp.length >= 2) roomActor(gp.concat([{ x: 10, z: 4.4, face: 0, clip: 'LookingAround-loop' }]));
}
function buildEntrepot() {
  shell(6, 4, pickExisting(['I_Floor_03', 'I_Floor_05', 'I_Floor_08', 'I_Floor_12', 'I_Floor_10', 'I_Floor_14', 'I_Floor_20']), pickExisting(['I_Wall_13', 'I_Wall_14', 'I_Wall_02']), 3);
  const kk = Object.keys(proto).filter(n => n.startsWith('K_'));
  const big = kk.filter(n => /Containers|Pile|Stack|Barrel|Crate/.test(n)), smallk = kk.filter(n => !big.includes(n));
  for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) {
    const x = 1.5 + i * 2.2, z = 1.2 + row * 2.6;
    if (x > 6 && x < 9 && row === 2) continue;
    iput('R_StandShelf_1_A', x, z, 0); iputOn('R_StandShelf_1_A', row === 1 ? T_NAMES.map(n => 'T_' + n) : smallk, x, z, 0, 3, 0.4);
  }
  stockPile(big.slice(0, 6), 0.8, 7.8, 14.2, 9.6, 14);
  for (let k = 0; k < 6; k++) iput(pickExisting(CR_NAMES.map(n => 'CR_' + n)), 1 + k * 0.7, 9.4, 0); iput('T_anvil', 13.6, 8.4, 0.3); iput('T_grindstone', 12.2, 9.2);
  roomNPC(4, 8.8, 'LookingAround-loop', 0); roomNPC(11, 6.4, 'Idle_A-loop', Math.PI);
}

// ---- enter / exit
const interiors = [];
let inside = null; // { door, room }
async function buildInterior(door) {
  await loadInteriorPack();
  let extra = [];
  if (door.type === 'epicerie') extra = await loadFbxSet('food');
  if (door.type === 'jouets') extra = await loadFbxSet('toys');
  if (!interiors.length) { const g = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x8a9a7a, roughness: 1 })); g.position.set(6250, -0.2, 900); g.visible = false; scene.add(g); }
  const k = interiors.length;
  curRoom = { door, group: new THREE.Group(), cols: [], npcs: [], ox: 6000 + (k % 12) * 40, oz: 600 + Math.floor(k / 12) * 40 };
  scene.add(curRoom.group);
  const saved = seed; seed = 1000 + door.id * 7919;
  ({ service: () => buildService(door.service), appart: buildAppart, resto: buildRestoPlan, epicerie: () => buildEpicerie(extra), jouets: () => buildGym(extra), entrepot: buildEntrepot, hotelroom: buildHotelRoom, lobby: () => buildLobby(door) })[door.type]();
  seed = saved;
  for (const c of curRoom.cols) addCol(...c, 0);
  const room = curRoom; curRoom = null;
  onRoomBuilt(room, door);
  interiors.push(room); door.built = room;
  return room;
}
let entering = false;
async function enterDoor(door) {
  if (door.type === 'appart' && !door._viaLobby) door = lobbyFor(door);
  if (entering) return; entering = true;
  try {
    const room = door.built || await buildInterior(door);
    inside = { door, room }; if (room.group && !room.group.parent) scene.add(room.group); cullT = 0;
    player.pos.copy(room.spawn); player.heading = Math.PI; cam.yaw = 0; cam.pitch = 0.75; cam.prevDist = cam.dist; cam.dist = 8;
    banner(door.type === 'lobby' ? (door.kind === 'hopital' ? '🏥 Hall de l’hôpital' : '🏢 Hall de l’immeuble') : door.service ? SERVICES[door.service].label : INT_TYPES[door.type].label, 1400);
  } finally { entering = false; }
}
function exitInterior(force) {
  if (L.prison && !L.prison.free) { banner('⛓️ Tu es en prison : encore ' + Math.ceil(L.prison.until - gameNow()) + ' min', 1500); return; }
  const d0 = inside.door;
  if (!force && d0.unit && !SHOT && !window.PENDING) { openMenu('🚪 Sortir', [{ t: '🛗 Ascenseur → hall de l’immeuble', fn: () => { closeMenu(); inside = null; enterDoor(lobbyFor(d0.of)); }, keep: false }, { t: '🏙️ Sortir dans la rue', fn: () => { closeMenu(); exitInterior(true); }, keep: false }]); return; }
  const d = d0.unit ? d0.of : d0;
  player.pos.set(d.x + d.out[0] * 1.6, SW, d.z + d.out[1] * 1.6);
  player.heading = Math.atan2(d.out[0], d.out[1]); cam.yaw = Math.atan2(-d.out[0], -d.out[1]) + Math.PI; cam.pitch = 0.42; cam.dist = cam.prevDist || 9;
  inside = null; cullT = 0; terrT = 0; GRASS.cx = 1e9;
}
function nearDoor() {
  if (player.inCar || player.onBus || inside) return null;
  let best = null, bd = 1.6;
  for (const d of doors) { const dd = Math.hypot(d.x - player.pos.x, d.z - player.pos.z); if (dd < bd) { bd = dd; best = d; } }
  return best;
}
function interiorAction() {
  if (!inside && !player.inCar && WH.list) { const w = WH.list.find(w => Math.hypot(w.d.x - player.pos.x, w.d.z - player.pos.z) < 2.2); if (w) { warehouseMenu(w); return true; } }
  if (inside) { if (inside.room.exit.distanceTo(player.pos) < 1.8) { exitInterior(); return true; } return false; }
  const d = nearDoor(); if (d) { const w = whOf(d); if (w) { warehouseMenu(w); return true; } enterDoor(d); return true; }
  return false;
}
function interiorPrompt() {
  if (!inside && !player.inCar && WH.list) { const w = WH.list.find(w => Math.hypot(w.d.x - player.pos.x, w.d.z - player.pos.z) < 2.2); if (w) return 'E : ' + ECO.WAREHOUSE[w.size].n + ' (comptoir)'; }
  if (inside) return inside.room.exit.distanceTo(player.pos) < 1.8 ? 'E : sortir' : (inside.door.type === 'lobby' ? '' : inside.door.service ? SERVICES[inside.door.service].label : INT_TYPES[inside.door.type].label);
  const d = nearDoor(); if (d && whOf(d)) return 'E : ' + ECO.WAREHOUSE[whOf(d).size].n + ' (comptoir)'; return d ? 'E : entrer · ' + INT_TYPES[d.type].label : '';
}
// cut-away: hide the walls between the camera and the room
function updateInterior(dt) {
  if (inside && inside.room.npcs) for (const n of inside.room.npcs) n.mixer.update(dt); // only the room the player is in
  if (!inside) return;
  const r = inside.room, cx = camera.position.x - r.ox, cz = camera.position.z - r.oz;
  r.walls.N.visible = cz > 0.5; r.walls.S.visible = cz < r.d - 0.5; r.walls.W.visible = cx > 0.5; r.walls.E.visible = cx < r.w - 0.5;
  r.exitMk.rotation.y += dt;
}
function drawDoorsOnMap(c, k) {
  for (const d of doors) {
    const dx = d.x - player.pos.x, dz = d.z - player.pos.z; if (dx * dx + dz * dz > 180 * 180) continue;
    c.fillStyle = '#' + INT_TYPES[d.type].color.toString(16).padStart(6, '0'); c.fillRect((d.x + HALF) * k - 1.5, (d.z + HALF) * k - 1.5, 3, 3);
  }
}

// ================================================================ BUS LINES
const BUS_LINES = [
  { name: 'Ligne 1', color: 0xe53935, loop: [[2, 2], [11, 2], [11, 11], [2, 11]] },
  { name: 'Ligne 2', color: 0x1e88e5, loop: [[4, 4], [4, 9], [9, 9], [9, 4]] },
  { name: 'Ligne 3', color: 0x2e9e4f, loop: [[1, 6], [13, 6], [13, 13], [1, 13]] },
];
const BUS_MODELS = ['RVCar_A', 'RVCar_B', 'RVCar_C', 'RVCar_D', 'RVCar_E', 'RVCar_F', 'RVCar_G', 'RVCar_H', 'RVCar_J', 'RVCar_K', 'RVCar_L'];
const busStops = [], buses = [];
const STOP_U = 0.55; // position of the stop along a 56 m segment
const STOP_NAMES = ['Mairie', 'Grand Parc', 'Gare', 'Marché', 'Stade', 'Hôpital', 'Bibliothèque', 'Usine', 'Musée', 'Lycée', 'Port', 'Théâtre', 'Cinéma', 'Piscine', 'Église', 'Banque', 'Poste', 'Zoo', 'Université', 'Centre', 'Fontaine', 'Basket', 'Pompiers', 'Commissariat', 'Hôtel', 'Pharmacie', 'Boulangerie', 'Square', 'Belvédère', 'Les Tours'];
function expandLoop(loop) {
  const nodes = [];
  for (let k = 0; k < loop.length; k++) {
    const [a, b] = [loop[k], loop[(k + 1) % loop.length]];
    const dx = Math.sign(b[0] - a[0]), dz = Math.sign(b[1] - a[1]);
    let [x, z] = a;
    while (x !== b[0] || z !== b[1]) { nodes.push([x, z]); x += dx; z += dz; }
  }
  return nodes;
}
function initBusLines() {
  let nameI = 0;
  BUS_LINES.forEach((L, li) => {
    L.nodes = expandLoop(L.loop);
    L.stops = {};
    L.nodes.forEach((a, k) => {
      if (k % 3 !== 1) return;
      const b = L.nodes[(k + 1) % L.nodes.length];
      const ax = lineX(a[0]), az = lineX(a[1]), dx = Math.sign(lineX(b[0]) - ax), dz = Math.sign(lineX(b[1]) - az);
      const rx = -dz, rz = dx; // right-hand side
      const along = P * STOP_U;
      const qx = ax + dx * along + rx * 6, qz = az + dz * along + rz * 6;
      const bi = Math.floor((qx + HALF) / P), bj = Math.floor((qz + HALF) / P);
      if (bi < 0 || bj < 0 || bi >= N || bj >= N) return;
      const cx = blockC(bi), cz = blockC(bj);
      let edge, t;
      if (Math.abs(qx - cx) > Math.abs(qz - cz)) { edge = qx > cx ? 'E' : 'W'; t = qz - cz; } else { edge = qz > cz ? 'S' : 'N'; t = qx - cx; }
      t = Math.max(-17, Math.min(17, t));
      const stop = {
        line: li, seg: k, segT: (along - STOP) / (P - 2 * STOP), block: bi + ',' + bj, edge, t,
        model: ['BusStop_A', 'BusStop_B', 'BusStop_C'][li % 3],
        pos: new THREE.Vector3(qx, SW, qz), name: STOP_NAMES[nameI++ % STOP_NAMES.length],
      };
      L.stops[k] = stop; busStops.push(stop);
    });
  });
}
function busExcl(bi, bj) {
  const ex = {};
  for (const st of busStops) if (st.block === bi + ',' + bj) (ex[st.edge] || (ex[st.edge] = [])).push([st.t - 3.4, st.t + 3.4]);
  return ex;
}
function spawnBuses() {
  BUS_LINES.forEach((L, li) => {
    const n = 3, len = L.nodes.length;
    for (let k = 0; k < n; k++) {
      const ri = Math.floor(k * len / n);
      // one model per line + a route board in the line's colour on both sides and the front (same colour for every bus of the line)
      const ok = BUS_MODELS.filter(m => proto[m]), name = proto['Bus_1'] ? 'Bus_1' : (ok[li % ok.length] || 'RVCar_A');
      const obj = makeObject(name); scene.add(obj);
      // the bus body takes its line's colour (windows, wheels and lights keep theirs)
      obj.traverse(o => { if (!o.isMesh) return; const mm = o.material; if (/glass|window|wheel|tire|tyre|light|lamp/i.test(mm.name || '')) return; const c = mm.clone(); c.color = new THREE.Color(L.color).lerp(new THREE.Color(0xffffff), 0.25); o.material = c; });
      const a = L.nodes[ri], b = L.nodes[(ri + 1) % len];
      const bus = { obj, a, b, seg: laneEnds(a, b), t: 0.05, mode: 'lane', speed: 8, v: 0, curve: null, route: L.nodes, ri, line: li, served: false, dwell: 0, atStop: null };
      cars.push(bus); buses.push(bus);
    }
  });
}
// called from updateCars for buses: returns a speed cap
function busTarget(c, target, dt) {
  if (c.dwell > 0) { c.dwell -= dt; if (c.dwell <= 0) { c.atStop = null; } return 0; }
  const st = BUS_LINES[c.line].stops[c.ri];
  if (c.mode === 'lane' && st && !c.served) {
    const rem = (st.segT - c.t) * c.seg.s.distanceTo(c.seg.e);
    if (rem < 14) target = Math.min(target, Math.max(0.4, rem * 1.1));
    if (rem < 0.35) { c.served = true; c.dwell = 7; c.atStop = st; c.v = 0; return 0; }
  }
  return target;
}
function nextStopOf(bus) {
  const L = BUS_LINES[bus.line], len = L.nodes.length;
  for (let k = 0; k < len; k++) {
    const idx = (bus.ri + k) % len, st = L.stops[idx];
    if (st && !(k === 0 && (bus.served || bus.t > st.segT))) return st;
  }
  return null;
}
function stopNearPlayer() {
  let best = null, bd = 5;
  for (const st of busStops) { const d = Math.hypot(st.pos.x - player.pos.x, st.pos.z - player.pos.z); if (d < bd) { bd = d; best = st; } }
  return best;
}
function busAtStop(st) { return buses.find(b => b.atStop === st); }
const BUS_FARE = 2;
function busAction() { // E key while on foot near a stop, or on a bus
  if (player.onBus && player.onBus.taxi) { banner('🚕 Course en cours', 1000); return true; }
  if (player.onBus) {
    const b = player.onBus;
    if (!b.atStop) { banner('Attends le prochain arrêt', 1400); return true; }
    player.pos.copy(b.atStop.pos); player.pos.y = SW; collide(player.pos, 0.5);
    player.onBus = null; player.ch.o.visible = true; banner('Arrêt ' + b.atStop.name, 1400);
    return true;
  }
  const st = stopNearPlayer(); if (!st) return false;
  const b = busAtStop(st); if (!b) { busBoard(st); return true; }
  if (M.money < BUS_FARE) { banner('Pas assez d’argent (' + BUS_FARE + ' $)', 1600); return true; }
  M.money -= BUS_FARE; updateMissionHud();
  b.dwell = Math.max(b.dwell, 2.5);
  player.onBus = b; player.ch.o.visible = false; cam.yaw = b.obj.rotation.y;
  banner(BUS_LINES[b.line].name + ' · ' + BUS_FARE + ' $', 1500);
  return true;
}
function busPrompt() {
  if (player.onBus && player.onBus.taxi) return FL ? '✈️ Vol vers ' + FL.to.c : '🚕 Course vers ' + (TX && TX.dest ? TX.dest.n : '…');
  if (player.onBus) {
    const b = player.onBus, nx = nextStopOf(b);
    return BUS_LINES[b.line].name + (b.atStop ? ' · Arrêt ' + b.atStop.name + ' · E : descendre' : ' · Prochain arrêt : ' + (nx ? nx.name : '…'));
  }
  if (player.inCar) return '';
  const st = stopNearPlayer(); if (!st) return '';
  const b = busAtStop(st);
  return b ? 'E : monter dans le bus ' + BUS_LINES[st.line].name + ' (' + BUS_FARE + ' $)' : 'Arrêt ' + st.name + ' · ' + BUS_LINES[st.line].name + ' · E : plan de la ligne & horaires';
}
// stop board: the line's stops in order with the time to reach each one, the next bus, and a map of every line
function busBoard(st) {
  const Ln = BUS_LINES[st.line], stops = Object.keys(Ln.stops).sort((a, b) => a - b).map(q => Ln.stops[q]).filter(Boolean), n = stops.length, i0 = stops.indexOf(st), col = '#' + Ln.color.toString(16).padStart(6, '0');
  const idxOf = s => stops.indexOf(s);
  let wait = busAtStop(st) ? 0 : null; if (wait === null) for (const b of buses) if (b.line === st.line) { const nx = nextStopOf(b); if (!nx) continue; const d = (i0 - idxOf(nx) + n) % n; if (wait === null || d < wait) wait = d; }
  togglePhone(false);
  const ov = document.createElement('div'); ov.id = 'bigmap'; ov.innerHTML = '<div class="bmh"><b></b><button>✕</button></div><div class="busb"><canvas></canvas><ol></ol></div><p class="bmt"></p>';
  document.body.append(ov); UI.open = true; keys.clear(); if (document.pointerLockElement) document.exitPointerLock();
  ov.querySelector('b').innerHTML = '🚏 Arrêt <u>' + st.name + '</u> · <span style="color:' + col + '">' + Ln.name + '</span> · ticket ' + BUS_FARE + ' $';
  // live countdown: distance the next bus still has to drive along the line (stop to stop) at its cruising speed, plus the stops it serves on the way
  const eta = () => { let best = null; for (const b of buses) { if (b.line !== st.line) continue; if (busAtStop(st) === b) return 0; const nx = nextStopOf(b); if (!nx) continue; let i = idxOf(nx), dist = Math.hypot(b.obj.position.x - nx.pos.x, b.obj.position.z - nx.pos.z), stopsN = 0; while (i !== i0 && stopsN < n) { const a = stops[i], c = stops[(i + 1) % n]; dist += Math.hypot(a.pos.x - c.pos.x, a.pos.z - c.pos.z) * 1.25; i = (i + 1) % n; stopsN++; } const s = dist / 7.5 + stopsN * 6; if (best === null || s < best) best = s; } return best; };
  const tick = () => { if (!ov.isConnected) return clearInterval(iv); const s = eta(); ov.querySelector('.bmt').textContent = s === null ? 'Aucun bus en service sur la ligne' : s < 3 ? '🚌 Le bus arrive — reste à l’arrêt' : '🚌 Prochain bus dans ' + Math.floor(s / 60) + ' min ' + String(Math.round(s % 60)).padStart(2, '0') + ' s'; };
  const iv = setInterval(tick, 1000); tick();
  const c = ov.querySelector('canvas'), S = Math.min(innerWidth - 360, innerHeight - 140, 640); c.width = c.height = Math.max(240, S); const k = c.width / (2 * HALF);
  const g = c.getContext('2d'); g.drawImage(hud.bg, 0, 0, c.width, c.width); g.globalAlpha = 0.35; for (const o of BUS_LINES) { if (o === Ln) continue; } g.globalAlpha = 1; drawBusOnMap(g, k);
  g.strokeStyle = col; g.lineWidth = 6; g.beginPath(); Ln.nodes.forEach(([a, b], q) => { const x = (lineX(a) + HALF) * k, z = (lineX(b) + HALF) * k; q ? g.lineTo(x, z) : g.moveTo(x, z); }); g.closePath(); g.stroke();
  stops.forEach(s => { const x = (s.pos.x + HALF) * k, z = (s.pos.z + HALF) * k; g.fillStyle = s === st ? '#ffeb3b' : '#fff'; g.beginPath(); g.arc(x, z, s === st ? 7 : 4, 0, 7); g.fill(); g.font = 'bold 11px sans-serif'; g.fillStyle = '#fff'; g.strokeStyle = '#000'; g.lineWidth = 3; g.strokeText(s.name, x + 7, z + 4); g.fillText(s.name, x + 7, z + 4); });
  { const px = (player.pos.x + HALF) * k, pz = (player.pos.z + HALF) * k; g.fillStyle = 'rgba(255,82,82,.35)'; g.beginPath(); g.arc(px, pz, 16, 0, 7); g.fill(); g.fillStyle = '#ff5252'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(px, pz, 8, 0, 7); g.fill(); g.stroke(); g.font = 'bold 14px sans-serif'; g.lineWidth = 4; g.strokeStyle = '#000'; g.strokeText('📍 Tu es ici', px + 12, pz - 10); g.fillStyle = '#fff'; g.fillText('📍 Tu es ici', px + 12, pz - 10); }
  const ol = ov.querySelector('ol');
  for (let q = 0; q < n; q++) { const s = stops[(i0 + q) % n], li = document.createElement('li'); li.innerHTML = (q === 0 ? '<b>● ' + s.name + ' (ici)</b>' : s.name + ' <i>+' + Math.round(q * 1.5) + ' min</i>'); if (q) li.onclick = () => { close(); gpsSet(s.pos.x, s.pos.z, '🚏 Arrêt ' + s.name); }; ol.append(li); }
  const close = () => { ov.remove(); UI.open = false; };
  ov.querySelector('button').onclick = close;
}
function drawBusOnMap(c, k) {
  for (const L of BUS_LINES) {
    c.strokeStyle = '#' + L.color.toString(16).padStart(6, '0'); c.lineWidth = 2.5; c.globalAlpha = 0.85;
    c.beginPath();
    L.nodes.forEach(([i, j], n) => { const x = (lineX(i) + HALF) * k, z = (lineX(j) + HALF) * k; n ? c.lineTo(x, z) : c.moveTo(x, z); });
    c.closePath(); c.stroke(); c.globalAlpha = 1;
  }
  for (const st of busStops) { c.fillStyle = '#fff'; c.fillRect((st.pos.x + HALF) * k - 2, (st.pos.z + HALF) * k - 2, 4, 4); }
  for (const b of buses) { c.fillStyle = '#' + BUS_LINES[b.line].color.toString(16).padStart(6, '0'); c.fillRect((b.obj.position.x + HALF) * k - 3, (b.obj.position.z + HALF) * k - 3, 6, 6); }
}

// ================================================================ TRAFFIC LIGHTS
let simTime = 0;
const CYCLE = 24;
function lightState(inter, axis) {
  const t = (simTime + inter.off) % CYCLE;
  if (axis === 'x') return t < 10 ? 'g' : t < 12 ? 'y' : 'r';
  return t < 12 ? 'r' : t < 22 ? 'g' : 'y';
}
let sigMesh, sigHalo, sigT = 1; const BLACK = new THREE.Color(0);
const SIGOFF = { g: new THREE.Color(0x0b3315), y: new THREE.Color(0x3a2a05), r: new THREE.Color(0x3a0909) };
const SIGCOL = { g: new THREE.Color(0x5cff86), y: new THREE.Color(0xffd84a), r: new THREE.Color(0xff4a4a) };
function initSignals() {
  sigMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 10, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), signals.length);
  signals.forEach((s, i) => { _m.makeTranslation(s.p.x, s.p.y, s.p.z); sigMesh.setMatrixAt(i, _m); sigMesh.setColorAt(i, SIGCOL.r); });
  sigMesh.computeBoundingSphere(); sigMesh.frustumCulled = false;
  scene.add(sigMesh);
  // glow around the lit lamp (additive, so an unlit lamp's black halo is invisible)
  sigHalo = new THREE.InstancedMesh(new THREE.SphereGeometry(0.15, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, transparent: true, opacity: 0.6, depthWrite: false }), signals.length);
  signals.forEach((s, i) => { _m.makeTranslation(s.p.x, s.p.y, s.p.z); sigHalo.setMatrixAt(i, _m); sigHalo.setColorAt(i, BLACK); });
  sigHalo.computeBoundingSphere(); sigHalo.frustumCulled = false; scene.add(sigHalo);
}
function updateSignals(dt) {
  simTime += dt; sigT += dt;
  if (!sigMesh || sigT < 0.25) return; sigT = 0;
  signals.forEach((s, i) => { const on = lightState(s.inter, s.axis) === s.c; sigMesh.setColorAt(i, on ? SIGCOL[s.c] : SIGOFF[s.c]); sigHalo.setColorAt(i, SIGCOL[s.c]); _m.makeTranslation(s.p.x, s.p.y, s.p.z); if (!on) _m.scale(new THREE.Vector3(0, 0, 0)); sigHalo.setMatrixAt(i, _m); });
  sigMesh.instanceColor.needsUpdate = true; sigHalo.instanceColor.needsUpdate = true; sigHalo.instanceMatrix.needsUpdate = true;
}

// ================================================================ MISSIONS
const M = { money: 20, active: null, givers: [], done: 0 };
const markerGeo = new THREE.CylinderGeometry(1.6, 1.6, 40, 24, 1, true);
const ringGeo = new THREE.RingGeometry(1.2, 1.8, 32); ringGeo.rotateX(-Math.PI / 2);
const MARKERS = [];
// the ring sits just above the real surface (block paving top = SW + 0.1, road tiles, ground): it was drawn under the raised paving
function fixRings() { for (const g of MARKERS) { if (!g.parent) continue; const surf = Math.max(groundY(g.position.x, g.position.z) + (groundY(g.position.x, g.position.z) >= SW - 0.01 ? 0.1 : 0.02), 0.02); g.userData.ring.position.y = Math.max(0.06, surf + 0.05 - g.position.y); } }
function makeMarker(color, h = 40) {
  const g = new THREE.Group();
  const beam = new THREE.Mesh(markerGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.28, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  beam.position.y = h / 2; beam.scale.y = h / 40;
  const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, toneMapped: false, depthWrite: false }));
  ring.position.y = 0.06; g.userData.ring = ring; MARKERS.push(g);
  g.add(beam, ring); scene.add(g); return g;
}
// random point on a sidewalk
function sidewalkPoint(minD = 0, maxD = 1e9, from = player.pos) {
  for (let k = 0; k < 400; k++) {
    const L = lots[Math.floor(rnd() * lots.length)];
    const s = rr(0, 4), [x, z] = perimPos(22, s);
    const p = new THREE.Vector3(L.cx + x, SW, L.cz + z);
    const d = Math.hypot(p.x - from.x, p.z - from.z);
    if (d < minD || d > maxD) continue;
    const v = p.clone(); if (collide(v, 0.6)) continue;
    return p;
  }
  return new THREE.Vector3(lineX(MAIN) + 6, SW, lineX(MAIN) + 9);
}
const MTYPES = [
  { id: 'race', title: 'Contre la montre', color: 0x3aa0ff },
  { id: 'taxi', title: 'Taxi', color: 0xffc21a },
  { id: 'coins', title: 'Collecte', color: 0x3cff8a },
  { id: 'colis', title: 'Livraison de colis', color: 0xb07cff },
];
function initMissions() {
  const spots = [
    [lineX(MAIN) + 10, lineX(MAIN) + 6], [blockC(5) - 22, blockC(8) + 2], [blockC(7) + 22, blockC(5)],
    [blockC(3) + 2, blockC(10) - 22], [blockC(9) - 22, blockC(4) + 4], [blockC(10) + 3, blockC(10) + 22],
    [blockC(4) + 22, blockC(3) + 4], [blockC(11) - 22, blockC(7) + 2],
  ];
  spots.forEach(([x, z], i) => {
    const t = MTYPES[i % MTYPES.length];
    const p = new THREE.Vector3(x, SW, z); collide(p, 1.2); p.y = groundY(p.x, p.z);
    const mk = makeMarker(t.color, 26); mk.position.copy(p);
    M.givers.push({ p, t, mk });
  });
  updateMissionHud();
}
function banner(text, ms = 2600) {
  const b = document.getElementById('banner'); if (!b) return;
  b.textContent = text; b.style.display = 'block'; clearTimeout(banner.t);
  banner.t = setTimeout(() => { b.style.display = 'none'; }, ms);
}
function startMission(g) {
  const type = g.t.id;
  const a = { type, title: g.t.title, giver: g, t: 0 };
  g.mk.visible = false;
  if (type === 'race') {
    let dd = 0; for (let k = 0; k < 8 && dd < 120; k++) { a.dest = sidewalkPoint(140 + rr(0, 200), 260 + rr(0, 220)); dd = Math.hypot(a.dest.x - player.pos.x, a.dest.z - player.pos.z); }
    a.limit = Math.round(dd / rr(4.8, 6) + 15);
    a.goal = 'Rejoins le point bleu'; a.reward = Math.round(60 + dd * rr(0.35, 0.55)); // varies with the distance and the time given
    a.mk = makeMarker(0x3aa0ff); a.mk.position.copy(a.dest);
  } else if (type === 'taxi') {
    a.pick = sidewalkPoint(40, 160);
    a.dest = sidewalkPoint(200, 420, a.pick);
    a.stage = 'pick'; a.limit = Math.round(rr(110, 190)); a.reward = Math.round(80 + Math.hypot(a.dest.x - a.pick.x, a.dest.z - a.pick.z) * rr(0.6, 0.95)); a.title = 'Taxi · ' + a.reward + ' $';
    a.goal = 'Prends une voiture (E) et va chercher le client';
    a.client = makeChar(pick(Object.keys(skinned)));
    a.client.o.position.copy(a.pick); play(a.client, 'Idle_B-loop');
    a.mk = makeMarker(0xffc21a); a.mk.position.copy(a.pick);
  } else if (type === 'coins') {
    a.coins = [];
    const coinGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.12, 20); coinGeo.rotateX(Math.PI / 2);
    const coinMat = new THREE.MeshStandardMaterial({ color: 0xffd23f, metalness: 0.6, roughness: 0.3, emissive: 0x553300 });
    a.n = 6 + Math.floor(rr(0, 11)); for (let k = 0; k < a.n; k++) {
      const p = sidewalkPoint(20, 100 + a.n * 6);
      const c = new THREE.Mesh(coinGeo, coinMat); c.position.set(p.x, p.y + 1, p.z); c.castShadow = true; scene.add(c);
      a.coins.push(c);
    }
    a.limit = Math.round(40 + a.n * rr(7, 10)); a.reward = a.n * 15 + Math.round(rr(20, 80)); a.goal = 'Ramasse les ' + a.n + ' pièces';
  } else if (type === 'colis') { // 1 to 4 parcels, each to its own address; paid per parcel by distance
    a.stops = []; let from = player.pos.clone(); const n = 1 + Math.floor(rr(0, 4)); a.reward = 0;
    for (let k = 0; k < n; k++) { const p = sidewalkPoint(60, 260, from); a.stops.push(p); a.reward += Math.round(25 + from.distanceTo(p) * rr(0.25, 0.4)); from = p; }
    a.n = n; a.limit = Math.round(a.reward * 0.9 + 60); a.title = 'Livraison · ' + n + ' colis'; a.goal = 'Livre le colis 1 / ' + n;
    a.mk = makeMarker(0xb07cff); a.mk.position.copy(a.stops[0]); a.dest = a.stops[0];
  }
  M.active = a;
  banner('Mission : ' + a.title); if (typeof phoneNotify === 'function') phoneNotify('🎯 Mission', a.title + ' — le GPS te guide');
  updateMissionHud();
}
function endMission(ok) {
  const a = M.active; if (!a) return;
  if (a.mk) scene.remove(a.mk);
  if (a.coins) a.coins.forEach(c => scene.remove(c));
  if (a.client) { scene.remove(a.client.o); const i = mixers.indexOf(a.client.mixer); if (i >= 0) mixers.splice(i, 1); }
  if (ok) { moneyTag('Mission'); L.bank += a.reward; M.done++; banner('Mission réussie ! +' + a.reward + ' $ (banque)'); } // every mission is paid on the bank account
  else banner('Mission échouée');
  phoneNotify('🎯 Mission', ok ? 'Réussie : +' + a.reward + ' $' : 'Échouée');
  const g = a.giver; setTimeout(() => { g.mk.visible = true; }, 4000);
  M.active = null;
  updateMissionHud();
}
const near = (p, r) => Math.hypot(player.pos.x - p.x, player.pos.z - p.z) < r;
function updateMissions(dt) {
  for (const g of M.givers) {
    g.mk.rotation.y += dt;
    if (!M.active && g.mk.visible && near(g.p, 2.2)) startMission(g);
  }
  const a = M.active; if (!a) return;
  a.t += dt;
  if (a.mk) a.mk.rotation.y += dt;
  if (a.t > a.limit) return endMission(false);
  if (a.type === 'race') { if (near(a.dest, 3)) return endMission(true); }
  else if (a.type === 'taxi') {
    const car = player.inCar;
    if (a.stage === 'pick') {
      a.goal = car ? 'Arrête-toi près du client' : 'Prends une voiture (E) et va chercher le client';
      if (a.client) a.client.o.rotation.y = Math.atan2(player.pos.x - a.pick.x, player.pos.z - a.pick.z);
      if (car && near(a.pick, 7) && Math.abs(car.speed) < 3) {
        a.stage = 'drop'; a.client.o.visible = false; a.mk.position.copy(a.dest);
        a.goal = 'Dépose le client au point jaune'; a.t = 0; a.limit = Math.round(Math.hypot(a.dest.x - a.pick.x, a.dest.z - a.pick.z) / 9 + 25);
        banner('Client à bord !', 1500);
      }
    } else if (a.stage === 'drop') {
      if (!car) a.goal = 'Remonte en voiture !';
      else a.goal = 'Dépose le client au point jaune';
      if (car && near(a.dest, 7) && Math.abs(car.speed) < 3) {
        a.client.o.position.copy(a.dest); a.client.o.visible = true;
        return endMission(true);
      }
    }
  } else if (a.type === 'coins') {
    for (let i = a.coins.length - 1; i >= 0; i--) {
      const c = a.coins[i]; c.rotation.y += dt * 3;
      if (Math.hypot(player.pos.x - c.position.x, player.pos.z - c.position.z) < 1.6 && Math.abs(player.pos.y + 1 - c.position.y) < 2.5) {
        scene.remove(c); a.coins.splice(i, 1);
      }
    }
    a.goal = 'Ramasse les pièces : ' + (a.n - a.coins.length) + ' / ' + a.n;
    if (!a.coins.length) return endMission(true);
  } else if (a.type === 'colis') {
    if (near(a.stops[0], 3.5) && !(player.inCar && Math.abs(player.inCar.speed) > 3)) { a.stops.shift(); banner('📦 Colis livré', 1000); if (!a.stops.length) return endMission(true); a.mk.position.copy(a.stops[0]); a.dest = a.stops[0]; a.t = Math.max(0, a.t - 20); }
    a.goal = 'Livre le colis ' + (a.n - a.stops.length + 1) + ' / ' + a.n;
  }
  updateMissionHud();
}
function missionTarget() {
  const a = M.active; if (!a) return null;
  if (a.type === 'coins') { let best = null, bd = 1e9; for (const c of a.coins) { const d = c.position.distanceTo(player.pos); if (d < bd) { bd = d; best = c.position; } } return best; }
  if (a.type === 'taxi') return a.stage === 'pick' ? a.pick : a.dest;
  return a.dest;
}
function updateMissionHud() {
  const el = document.getElementById('mission'), money = document.getElementById('money');
  if (money) money.textContent = M.money + ' $';
  if (!el) return;
  const a = M.active;
  if (!a) { el.innerHTML = '<b>Missions</b><span>Marche dans une colonne de lumière pour commencer</span>'; return; }
  const tgt = missionTarget();
  const dist = tgt ? Math.round(Math.hypot(tgt.x - player.pos.x, tgt.z - player.pos.z)) + ' m' : '';
  const left = Math.max(0, Math.ceil(a.limit - a.t));
  el.innerHTML = '';
  const b = document.createElement('b'); b.textContent = a.title + ' · ' + left + ' s';
  const s1 = document.createElement('span'); s1.textContent = a.goal;
  const s2 = document.createElement('span'); s2.textContent = dist ? 'Objectif à ' + dist : '';
  el.append(b, s1, s2);
  if (left <= 10) b.style.color = '#ff5a3c';
}
function drawMissionsOnMap(c, k) {
  for (const g of M.givers) if (g.mk.visible) {
    c.fillStyle = '#' + g.t.color.toString(16).padStart(6, '0'); c.beginPath();
    c.arc((g.p.x + HALF) * k, (g.p.z + HALF) * k, 4, 0, 7); c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.stroke();
  }
  const a = M.active; if (!a) return;
  const pts = a.type === 'coins' ? a.coins.map(c => c.position) : [missionTarget()];
  for (const p of pts) { if (!p) continue; c.fillStyle = '#ffffff'; c.beginPath(); c.arc((p.x + HALF) * k, (p.z + HALF) * k, a.type === 'coins' ? 2.5 : 5, 0, 7); c.fill(); c.strokeStyle = '#ff3b3b'; c.lineWidth = 2; c.stroke(); }
}

// ---------------------------------------------------------------- loop / post
let composer, gtao, useAO = !Q.has('noao') && (SHOT || (QS.ao && !MOBILE));
function setupPost() {
  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
  gtao.updateGtaoMaterial({ radius: 1.6, distanceExponent: 1.4, thickness: 2, scale: 1.2, samples: 16 });
  gtao.blendIntensity = 0.9;
  composer.addPass(gtao);
  composer.addPass(new OutputPass());
}

// ---- mobile: on-screen buttons + visible joystick
function initTouchUI() {
  const isTouch = matchMedia('(pointer:coarse)').matches || 'ontouchstart' in window || Q.get('touch');
  if (!isTouch) return; document.body.classList.add('touch');
  for (const b of document.querySelectorAll('#touchUI .tb')) {
    if (b.dataset.zoom) { const z = +b.dataset.zoom; const f = (e) => { e.preventDefault(); e.stopPropagation(); cam.dist = Math.max(3.5, Math.min(40, cam.dist * z)); }; b.addEventListener('touchstart', f, { passive: false }); b.addEventListener('mousedown', f); continue; }
    const code = b.dataset.k, hold = !!b.dataset.hold;
    const down = (e) => { e.preventDefault(); e.stopPropagation(); b.classList.add('down'); if (hold) keys.add(code); dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true })); };
    const up = (e) => { e.preventDefault(); b.classList.remove('down'); if (hold) keys.delete(code); dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true })); };
    b.addEventListener('touchstart', down, { passive: false }); b.addEventListener('touchend', up, { passive: false }); b.addEventListener('touchcancel', up, { passive: false });
    b.addEventListener('mousedown', down); b.addEventListener('mouseup', up);
  }
  const joy = document.getElementById('joy'), knob = joy.firstChild;
  setInterval(() => {
    const on = touch.id !== null; joy.style.display = on ? 'block' : 'none';
    if (on) { joy.style.left = touch.sx + 'px'; joy.style.top = touch.sy + 'px'; let dx = touch.x - touch.sx, dy = touch.y - touch.sy; const d = Math.hypot(dx, dy); if (d > 45) { dx *= 45 / d; dy *= 45 / d; } knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; }
    document.getElementById('tR').style.display = document.getElementById('tX').style.display = L.placing ? 'block' : (inside && L.home === (inside.door && inside.door.id) ? 'block' : 'none');
    document.getElementById('tE').textContent = player.inCar ? '🚗' : 'E'; { const de = document.getElementById('dExit'), pt = (document.getElementById('prompt') || {}).textContent || '', act = player.inCar && /^E : (?!descendre|sortir)/i.test(pt), lab = act ? (/pay|péage|parking/i.test(pt) ? 'Payer' : 'Action') : ''; // in a vehicle the same button does the action on screen (pay the toll / car park…) and says so
      if (de && de.dataset.lab !== lab) { de.dataset.lab = lab; de.innerHTML = act ? 'E<small>' + lab + '</small>' : '🚪<small>Sortir</small>'; de.classList.toggle('act', act); } } document.body.classList.toggle('driving', !!player.inCar && !player.onBus);
  }, 50);
}

// ---- GPS (phone): destination, distance, arrow, ETA, arrival time; follows the active mission/job automatically
function navTarget() {
  const nearestOf = (list) => { let b = null, bd = 1e9; for (const p of list) { const d = Math.hypot(p.x - player.pos.x, p.z - player.pos.z); if (d < bd) { bd = d; b = p; } } return b; };
  const a = M.active;
  if (a) { const p = missionTarget(); if (p) return { x: p.x, z: p.z, label: '🎯 ' + a.title + (a.goal ? ' — ' + a.goal : '') }; }
  const k = J.task;
  if (k) {
    if (k.mks && k.mks.length) { const c = nearestOf(k.mks.filter(m => m.parent).map(m => m.position)); if (c) return { x: c.x, z: c.z, label: '📦 ' + (k.goal || 'Livraison') }; }
    if (k.stage === 'load') { const s = nearestSpot('delivery'); if (s) return { x: s.pos.x, z: s.pos.z, label: '📦 Dépôt' }; }
    const p = k.mk && k.mk.parent ? k.mk.position : (k.stage === 'drop' || k.stage === 'go') && k.dest ? k.dest : k.pos;
    if (p) return { x: p.x, z: p.z, label: '💼 ' + (k.goal || JOBS[J.job]?.label || 'Métier') };
  }
  return null;
}
function gpsTarget() { if (L.gps) return { x: L.gps.x, z: L.gps.z, label: L.gpsLabel || 'Destination', manual: true }; return navTarget(); }
function gpsInfo() {
  const g = gpsTarget(); if (!g) return null;
  const dx = g.x - player.pos.x, dz = g.z - player.pos.z, d = Math.hypot(dx, dz);
  // direction relative to where the player is looking (car heading when driving)
  const yaw = player.inCar ? player.inCar.obj.rotation.y : cam.yaw;
  let rel = Math.atan2(dx, dz) - Math.atan2(-Math.sin(yaw), -Math.cos(yaw)); rel = Math.atan2(Math.sin(rel), Math.cos(rel));
  const v = player.inCar ? Math.max(8, Math.abs(player.inCar.speed)) : (keys.has('ShiftLeft') ? 7 : 4);
  const sec = d * 1.3 / v; // 1.3 = detour factor along streets
  const gmin = sec * 0.4; // 1 real hour = 1440 game min
  const arr = (GT.min + gmin) % 1440;
  return { ...g, d, rel, sec, arr: String(Math.floor(arr / 60)).padStart(2, '0') + ':' + String(Math.floor(arr % 60)).padStart(2, '0') };
}
const fmtD = (d) => d >= 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m';
const fmtT = (s) => s < 60 ? Math.round(s) + ' s' : Math.round(s / 60) + ' min';
function updateGpsStrip() {
  const el = document.getElementById('gpsStrip'); if (!el) return;
  const g = !inside && gpsInfo(); if (!g) { el.style.display = 'none'; return; }
  el.style.display = 'flex';
  el.querySelector('i').style.transform = 'rotate(' + (-g.rel) + 'rad)';
  el.querySelector('b').textContent = g.label;
  el.querySelector('span').textContent = fmtD(g.d) + ' · ' + fmtT(g.sec) + ' · arrivée ' + g.arr;
}

// ---- two-wheelers (C_Femintine / C_Mascuilo scooters): visible riders with a seated pose built from the character rig
const TWO_WHEEL = /^C_(Femintine|Mascuilo)$/;
const isTwo = (obj) => obj && TWO_WHEEL.test(obj.userData.name || '');
const SEAT = { y: 0.22, z: 0.32 }; // seat point in scooter space (forward is -Z); tuned on the model
const riders = [];
function legBones(o) { const b = {}; o.traverse(n => { if (!n.isBone) return; const k = n.name.replace(/[^A-Za-z]/g, ''); if (/^UpperLeg[LR]$/.test(k)) b[k] = n; if (/^Leg[LR]$/.test(k)) b[k] = n; if (/^Hips$/.test(k)) b.Hips = n; if (/^Arm[LR]$/.test(k)) b[k] = n; if (/^ForeArm[LR]$/.test(k)) b[k] = n; }); return b; }
function standPose(ch) { if (!ch.bones || !ch.rest) return; for (const [k, r] of Object.entries(ch.rest)) ch.bones[k].rotation.x = r; }
// height to give a seated character so its thighs rest on a seat of height seatY (hip height measured on the rig)
const HIPC = {};
function sitDrop(ch, seatY) {
  const k = ch.o.userData.model || ch.o.name || 'x'; let hip = HIPC[k];
  if (hip === undefined) { let hb = null; ch.o.traverse(n => { if (n.isBone && /UpperLeg/.test(n.name) && !hb) hb = n; }); const p0 = ch.o.position.clone(); ch.o.position.set(0, 0, 0); ch.o.updateMatrixWorld(true); hip = hb ? hb.getWorldPosition(new THREE.Vector3()).y : 0.45; ch.o.position.copy(p0); HIPC[k] = hip; }
  return seatY - hip + 0.06;
}
function seatPose(ch, rider) {
  if (!ch.bones) { ch.bones = legBones(ch.o); ch.rest = {}; for (const [k, b] of Object.entries(ch.bones)) ch.rest[k] = b.rotation.x; }
  const b = ch.bones, P = SEATPOSE;
  for (const s of ['L', 'R']) {
    // measured on the rig (auto=seattest): +x on the thigh brings the knee forward, +x on the shin drops the foot under the knee
    if (b['UpperLeg' + s]) b['UpperLeg' + s].rotation.x = ch.rest['UpperLeg' + s] + P.thigh;
    if (b['Leg' + s]) b['Leg' + s].rotation.x = ch.rest['Leg' + s] + P.knee;
    // arms (bind pose = T-pose; measured with auto=armtest: x -1.2 swings the arm forward, z lowers it outward-down, mirrored on the right)
    const sg = s === 'L' ? 1 : -1;
    if (b['Arm' + s]) { if (rider) b['Arm' + s].rotation.set(0.24 - 1.3, 0, sg * 0.32); else b['Arm' + s].rotation.set(0.24 - 0.55, 0, sg * 1.05); }
  }
}
const SEATPOSE = { thigh: 1.5, knee: 1.5, arm: -0.9 };
function placeRider(ch, obj) {
  const h = obj.rotation.y, c = Math.cos(h), s = Math.sin(h);
  ch.o.position.set(obj.position.x + s * SEAT.z, obj.position.y + SEAT.y, obj.position.z + c * SEAT.z);
  ch.o.rotation.y = h + Math.PI;
}
function addRider(car) {
  const models = Object.keys(skinned); if (!models.length) return;
  const ch = makeChar(pick(models)); play(ch, 'Idle_A-loop'); car.rider = ch; riders.push({ ch, car });
}
function updateRiders() {
  if (player.inCar && !isTwo(player.inCar.obj) && player.ch) player.ch.o.visible = false; // the body is never left standing beside the car
  for (const r of riders) { if (!r.car.obj.parent) { r.ch.o.visible = false; continue; } r.ch.o.visible = true; placeRider(r.ch, r.car.obj); seatPose(r.ch, true); }
  if (L.sitting && !player.inCar) { seatPose(player.ch); player.ch.o.position.y = player.pos.y + sitDrop(player.ch, L.sitting.y || 0.45); player.ch.o.rotation.y = L.sitting.rot; }
  for (const s of sitters) seatPose(s);
  if (player.inCar && isTwo(player.inCar.obj)) { player.ch.o.visible = true; placeRider(player.ch, player.inCar.obj); seatPose(player.ch, true); }
}
// ================================================================ PUBLIC BUILDINGS: counters, tables, contracts
// state kept in L: interim, offers, itask, util, utilDay, loan, loanDay, ins, insDay, gymUntil
const counterRings = [];
function addCounterRing(room) {
  if (!room.counter) return;
  const r = stopRing(0xffd54f); r.scale.setScalar(0.45); r.position.set(room.counter.x, 0.03, room.counter.z); room.group.add(r); counterRings.push(r);
}
const weekly = (key) => { const d = L[key + 'Day'] ?? GT.day; if (GT.day - d >= 7) { L[key + 'Day'] = GT.day; return true; } if (L[key + 'Day'] == null) L[key + 'Day'] = GT.day; return false; };
function updateContracts(dt) {
  packTick(); loanTick();
  if (L.fac && L.fac.mode === 'rent' && GT.day - (L.fac.day ?? GT.day) >= ECO.MONTH_DAYS) { L.fac.day = GT.day; const co = myCompany(), r = co ? FAC_RENT(ECO.FACTORY_PRICE[co.factory]) : 0; if (payBill(r)) phoneNotify('🏭 Usine', 'Loyer mensuel : −' + r + ' $'); else { L.fac = null; phoneNotify('🏭 Usine', 'Location résiliée (loyer impayé)'); } }
  for (const [id, b] of Object.entries(L.biz || {})) if (b.mode === 'office' && GT.day - (b.day ?? GT.day) >= ECO.MONTH_DAYS) { b.day = GT.day; if (payBill(OFFICE_RENT)) phoneNotify('🏢 Bureau', 'Loyer mensuel : −' + OFFICE_RENT + ' $'); else { delete L.biz[id]; phoneNotify('🏢 Bureau', 'Location résiliée (loyer impayé)'); } }
  if (L.truck === 'rent' && GT.day - (L.truckDay ?? GT.day) >= ECO.MONTH_DAYS) { L.truckDay = GT.day; if (payBill(TRUCK_RENT)) phoneNotify('🚚 Camion', 'Location : −' + TRUCK_RENT + ' $'); else { dropTruck(); phoneNotify('🚚 Camion', 'Location résiliée (impayé)'); } }
  if (L.wh) for (const [id, s] of Object.entries(L.wh)) if (s.mode !== 'pack' && GT.day - (s.day ?? GT.day) >= ECO.MONTH_DAYS) { s.day = GT.day; const S = ECO.WAREHOUSE[s.size];
    if (s.mode === 'rent') { if (payBill(S.rentMonth)) phoneNotify('📦 Entrepôt', 'Loyer mensuel : −' + S.rentMonth + ' $'); else { delete L.wh[id]; phoneNotify('📦 Entrepôt', 'Location résiliée (loyer impayé)'); } }
    else { const tax = Math.round(S.buy * ECO.WH_TAX_MONTH); payBill(tax); phoneNotify('📦 Entrepôt', 'Taxe foncière : −' + tax + ' $'); } }
  if (L.resM && Math.floor(gameNow()) > L.resM.deadline) { phoneNotify('📋 Comptoir général', 'Mission de ressources expirée'); L.resM = null; delivMarker(null); }
  if (L.comptoir && L.comptoir.rented && GT.day - (L.comptoir.day ?? GT.day) >= ECO.MONTH_DAYS) { L.comptoir.day = GT.day; if (payBill(ECO.COMPTOIR.rentMonth)) phoneNotify('📦 Comptoir général', 'Location : −' + ECO.COMPTOIR.rentMonth + ' $'); else { L.comptoir.rented = false; phoneNotify('📦 Comptoir général', 'Location résiliée (impayé)'); } }
  if (L.fin && L.fin.desk != null && weekly('finDesk')) { if (payBill(FIN.rent)) phoneNotify('📈 Finance', 'Loyer du bureau : −' + FIN.rent + ' $ (semaine)'); else { L.fin.desk = null; phoneNotify('📈 Finance', 'Bureau repris (loyer impayé)'); } }
  utilMigrate(); for (const [k, u] of Object.entries(UTILS)) if (L[k] && L.home !== null && weekly(k)) { if (payBill(u.p)) phoneNotify(u.ic + ' ' + u.n, '−' + u.p + ' $ (semaine)'); else { L[k] = false; phoneNotify(u.ic + ' ' + u.n, 'Contrat suspendu (impayé)'); } }
  if (L.ins && weekly('ins')) { const p = INSURANCE[L.ins].p; if (payBill(p)) phoneNotify('🛡️ Assurance', INSURANCE[L.ins].n + ' : −' + p + ' $ (semaine)'); else { L.ins = null; phoneNotify('🛡️ Assurance', 'Contrat résilié (impayé)'); } }
  if (L.loan > 0 && weekly('loan')) { const p = Math.min(L.loan, Math.ceil(L.loanBase / 10)); if (payBill(p)) { L.loan -= p; phoneNotify('🏦 Banque', 'Remboursement prêt : −' + p + ' $ · reste ' + L.loan + ' $'); } }
  if (L.gymUntil && gameNow() > L.gymUntil) { L.gymUntil = 0; phoneNotify('🏀 Sport', 'Abonnement terminé'); }
  // temp agency: a new offer every ~90 s while registered
  if (L.interim) { L.offerT = (L.offerT ?? 20) - dt; if (L.offerT <= 0) { L.offerT = 90; newOffer(); } }
}
const UTIL_PRICE = 35;
// ================================================================ FINANCE: simulated stock market (no physical stock, fake NPC volumes)
const FIN = { course: 150, rent: 40, tax: 0.01,
  SESS: [[360, 480], [660, 780], [960, 1080], [1260, 1380]], // 4 sessions a game day, 2 game hours each
  ASSETS: [
    ['petrole', 'Pétrole (baril)', 'Ressources', 80], ['essence', 'Essence (litre)', 'Ressources', 2], ['ble', 'Blé (tonne)', 'Ressources', 220], ['cafe', 'Café (sac)', 'Ressources', 140], ['acier', 'Acier (tonne)', 'Ressources', 600], ['bois', 'Bois (m³)', 'Ressources', 90],
    ['citadine', 'Voitures citadines', 'Véhicules', 120], ['sport', 'Voitures de sport', 'Véhicules', 480], ['camion', 'Camions', 'Véhicules', 260], ['scooter', 'Scooters', 'Véhicules', 35],
    ['tours', 'Tours de bureaux', 'Bâtiments', 900], ['apparts', 'Immeubles d’appartements', 'Bâtiments', 650], ['hotels', 'Hôtels', 'Bâtiments', 520],
    ['e_usine', 'Usine Cartoon', 'Entreprises', 45], ['e_super', 'Supermarchés Cartoon', 'Entreprises', 30], ['e_bus', 'Bus de la Ville', 'Entreprises', 18], ['e_conc', 'Concession Cartoon', 'Entreprises', 60], ['e_cafe', 'Cafés Cartoon', 'Entreprises', 12],
  ] };
function finInit() {
  const F = L.fin || (L.fin = { course: false, desk: null, cash: 0, hold: {}, mk: null });
  if (!F.mk) { F.mk = {}; for (const [id, , , p] of FIN.ASSETS) F.mk[id] = { p, ref: p, h: [p], vol: rr(0.004, 0.012), flow: 0, drift: 0 }; F.last = -1; F.wasOpen = false; }
  for (const [id, , , p] of FIN.ASSETS) if (!F.mk[id]) F.mk[id] = { p, ref: p, h: [p], vol: 0.008, flow: 0, drift: 0 };
  return F;
}
const finSession = () => { const m = Math.floor(GT.min) % 1440; const i = FIN.SESS.findIndex(([a, b]) => m >= a && m < b); return i; };
function finNext() { const m = Math.floor(GT.min) % 1440; for (const [a] of FIN.SESS) if (a > m) return a; return FIN.SESS[0][0] + 1440; }
const gauss = () => { let u = 0; for (let k = 0; k < 6; k++) u += Math.random(); return (u - 3) / 1.22; };
const ASSET = (id) => FIN.ASSETS.find(a => a[0] === id);
// random news: mostly small moves, sometimes a big shock (up to −90 %), on one asset or a whole category
function finEvent(F, big) {
  const a = pick(FIN.ASSETS), cat = Math.random() < 0.25, up = Math.random() < 0.5;
  const mag = big ? rr(0.35, up ? 1.2 : 0.9) : rr(0.04, 0.25);
  const k = up ? 1 + mag : 1 - Math.min(0.9, mag);
  const list = cat ? FIN.ASSETS.filter(x => x[2] === a[2]) : [a];
  for (const x of list) { const q = F.mk[x[0]]; q.p = Math.max(0.05, +(q.p * (cat ? 1 + (k - 1) * rr(0.5, 1) : k)).toFixed(2)); }
  const why = up ? pick(['forte demande', 'pénurie annoncée', 'rachat surprise', 'record de ventes', 'rumeur de fusion', 'nouveau contrat']) : pick(['effondrement de la demande', 'scandale', 'surproduction', 'grève', 'faillite d’un concurrent qui inonde le marché', 'mauvais résultats']);
  const name = cat ? 'Secteur ' + a[2] : a[1];
  const pc = Math.round((k - 1) * 100);
  F.news = F.news || []; F.news.unshift(hourStr() + ' · ' + name + ' ' + (pc > 0 ? '+' : '') + pc + ' % (' + why + ')'); F.news.length = Math.min(F.news.length, 12);
  phoneNotify('📈 Bourse', name + ' ' + (pc > 0 ? '▲ +' : '▼ ') + pc + ' % · ' + why);
}
let finT = 0;
function marketTick() {
  const F = L.fin; if (!F || !F.mk) return;
  const now = Math.floor(gameNow()); if (F.last < 0) F.last = now;
  let steps = Math.min(240, now - F.last); if (steps <= 0) return; F.last = now;
  while (steps-- > 0) {
    const open = finSession() >= 0;
    if (open && !F.wasOpen) { // opening: the gap reflects the (fake) NPC orders counted during the close plus the player's own net buying
      for (const [id] of FIN.ASSETS) { const q = F.mk[id]; const buy = Math.round(rr(200, 5000)), sell = Math.round(rr(200, 5000)); const press = (buy - sell) / (buy + sell) * rr(0.02, 0.12) + Math.max(-0.15, Math.min(0.15, q.flow * q.p / 40000)) + gauss() * 0.03; q.p = Math.max(0.05, +(q.p * (1 + press)).toFixed(2)); q.ref = q.p; q.buy = buy; q.sell = sell; q.flow = 0; q.drift = gauss() * 0.0015; }
      if (Math.random() < 0.55) finEvent(F, Math.random() < 0.25);
      phoneNotify('📈 Bourse', 'Ouverture de la séance (' + hourStr() + ')');
    }
    if (!open && F.wasOpen) phoneNotify('📈 Bourse', 'Clôture de la séance · prochaine ouverture ' + String(Math.floor(finNext() % 1440 / 60)).padStart(2, '0') + ':00');
    F.wasOpen = open;
    if (open) {
      for (const [id] of FIN.ASSETS) { const q = F.mk[id]; q.p = Math.max(0.05, +(q.p * (1 + q.drift + gauss() * q.vol)).toFixed(2)); }
      if (Math.random() < 0.012) finEvent(F, Math.random() < 0.2); // news during the session
    }
    if ((now - steps) % 15 === 0 || steps === 0) for (const [id] of FIN.ASSETS) { const q = F.mk[id], h = q.h; if (h[h.length - 1] !== q.p) { h.push(q.p); if (h.length > 96) h.shift(); } }
  }
  if (BOURSE.open) bourseRender();
}
// ================================================================ PHASE 9 — WORLD EVENTS (GDD §21) AND WEATHER (GDD §22)
// One world event at most, occasional (random check every game hour, never right after the previous one), lasting 2 game days (2 real hours, §21.1).
// Its effects apply to everyone and are removed at the end. Only the events listed in the GDD exist here.
const WEV_DUR = 2 * 1440, WEV_CALM = 1440; // game minutes: duration (§21.1) and a quiet day at least after an event (provisional, to keep them occasional)
const WEV_KINDS = {
  rupture: { n: 'Rupture de stock chez les PNJ', i: '📉', d: (e) => 'Plus disponibles à l’achat chez les entreprises PNJ : ' + e.items.map(ECO.itemName).join(', ') },
  foret: { n: 'Épuisement d’une zone forestière', i: '🌲', d: (e) => WORLD.forests[e.z].n + ' : le bois ne repousse plus. Va récolter dans une autre forêt.' },
  mine: { n: 'Épuisement d’une zone minière', i: '⛏️', d: (e) => WORLD.quarries[e.z].n + ' : plus de ressources exploitables pour le moment.' },
  travaux: { n: 'Autoroute bloquée pour travaux', i: '🚧', d: (e) => 'Autoroute vers ' + WEV_AXES[e.a].c + ' coupée par des travaux.' },
  accident: { n: 'Accident sur l’autoroute', i: '🚨', d: (e) => 'Autoroute vers ' + WEV_AXES[e.a].c + ' bloquée par un accident : on peut en sortir, pas y entrer.' },
  inondation: { n: 'Inondation', i: '🌊', d: (e) => 'Accès à ' + WEV_AXES[e.a].c + ' inondé, barrage sur la route.' },
  penurie: { n: 'Pénurie d’essence', i: '⛽', d: () => 'Les stations-service d’autoroute ne vendent plus de carburant.' },
  greve: { n: 'Grève des transports', i: '✊', d: () => 'Transports PNJ suspendus : plus de livraison par PNJ pendant la grève.' } };
const WEV_AXES = [{ c: 'Ville Nord', k: 'nord', ax: 'z', s: -1 }, { c: 'Ville Portuaire', k: 'port', ax: 'z', s: 1 }, { c: 'Ville Ouest', k: 'ouest', ax: 'x', s: -1 }, { c: 'Ville Est', k: 'est', ax: 'x', s: 1 }];
const EVB = []; let EVP = []; // active road blocks (boxes) and the props placed for the event
function wevState() { return L.wev || (L.wev = { cur: null, calm: 0, last: null, chk: -1 }); }
const wevOn = (k) => { const c = wevState().cur; return !!(c && (!k || c.k === k)); };
function wevPausesNpc() { const c = wevState().cur; return !!c && ['greve', 'travaux', 'accident', 'inondation'].includes(c.k); } // §23: PNJ stop and wait while the event blocks them
function evBlocked(p, m = 0) { for (const b of EVB) if (p.x > b[0] - m && p.x < b[2] + m && p.z > b[1] - m && p.z < b[3] + m) return true; return false; }
function wevBox(e) { // where the road event sits: on the motorway of that axis (half way, or at the town gate for a flood)
  const A = WEV_AXES[e.a], C = WORLD.cities[A.k], TH = WORLD.townN * P / 2 + 4, ax = lineX(8), d = A.ax === 'z' ? Math.abs(C[1]) : Math.abs(C[0]), t = e.k === 'inondation' ? d - TH - 60 : d * 0.55, along = A.s * t;
  return A.ax === 'z' ? { x: ax, z: along, rot: 0, box: [ax - 22, along - 4, ax + 22, along + 4] } : { x: along, z: ax, rot: Math.PI / 2, box: [along - 4, ax - 22, along + 4, ax + 22] };
}
function wevProps(e, on) {
  for (const o of EVP) scene.remove(o); EVP = []; EVB.length = 0; if (!on || !['travaux', 'accident', 'inondation'].includes(e.k)) return;
  const B = wevBox(e); EVB.push(B.box); const across = (k) => B.rot ? [B.x, B.z - 18 + k] : [B.x - 18 + k, B.z];
  const bar = ['RB_Barrier_Long_Left', 'RB_Barrier_Long_Right', 'RB_Barrier_Long_Metal'].filter(n => proto[n]);
  const add = (name, x, z, rot, s = 1) => { if (!proto[name]) return; const o = makeObject(name); o.position.set(x, worldH(x, z), z); o.rotation.y = rot; o.scale.setScalar(s); scene.add(o); EVP.push(o); };
  for (let k = 0; k <= 36; k += 2.4) { const [x, z] = across(k); if (bar.length) add(bar[Math.round(k / 2.4) % bar.length], x, z, B.rot, 2.2); }
  if (e.k === 'accident' && CARS.length) { add(CARS[e.a % CARS.length], B.x + (B.rot ? 7 : 3), B.z + (B.rot ? 3 : 7), 0.9); add(CARS[(e.a + 3) % CARS.length], B.x - 4, B.z - 5, 2.6); }
  if (e.k === 'inondation') { const w = new THREE.Mesh(new THREE.PlaneGeometry(B.rot ? 60 : 48, B.rot ? 48 : 60).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x5f8fb8, roughness: 0.3, transparent: true, opacity: 0.85 })); w.position.set(B.x + (B.rot ? -B.box[0] + B.box[0] : 0), 0.12, B.z); if (B.rot) w.position.x += Math.sign(B.x) * 26; else w.position.z += Math.sign(B.z) * 26; scene.add(w); EVP.push(w); }
}
function wevStart(k) {
  const S = wevState(), now = gameNow(), e = { k, t0: now, until: now + WEV_DUR };
  if (k === 'rupture') { const all = Object.keys(ECO.RAW).slice().sort(() => rnd() - 0.5); e.items = all.slice(0, 3); if (!e.items.length) return false; }
  if (k === 'foret') e.z = Math.floor(rnd() * WORLD.forests.length);
  if (k === 'mine') e.z = Math.floor(rnd() * WORLD.quarries.length);
  if (['travaux', 'accident', 'inondation'].includes(k)) e.a = Math.floor(rnd() * 4);
  S.cur = e; S.last = k; wevProps(e, true); const K = WEV_KINDS[k];
  banner(K.i + ' Événement : ' + K.n, 3200); phoneNotify(K.i + ' ' + K.n, K.d(e) + ' (2 jours de jeu)'); return true;
}
function wevEnd() { const S = wevState(), e = S.cur; if (!e) return; wevProps(e, false); S.cur = null; S.calm = gameNow() + WEV_CALM; const K = WEV_KINDS[e.k]; phoneNotify('✅ Fin de l’événement', K.n + ' : tout est revenu à la normale.'); banner('✅ Fin de l’événement : ' + K.n, 2400); }
function updateWorldEvents() {
  const S = wevState(), now = gameNow();
  if (S.cur) { if (!EVP.length && ['travaux', 'accident', 'inondation'].includes(S.cur.k)) wevProps(S.cur, true); if (now >= S.cur.until) wevEnd(); return; }
  const h = Math.floor(now / 60); if (h === S.chk) return; S.chk = h; if (now < S.calm || (SHOT && !window.WEVSIM)) return;
  if (rnd() < 1 / 48) { const ks = Object.keys(WEV_KINDS).filter(k => k !== S.last); wevStart(ks[Math.floor(rnd() * ks.length)]); } // on average one every 2 game days of calm, sometimes several quiet days
}
function wevHud() { const c = wevState().cur; if (!c) return ''; const K = WEV_KINDS[c.k], left = Math.max(0, c.until - gameNow()); return '<em class="wev">' + K.i + ' ' + K.n + ' · ' + (left >= 1440 ? Math.floor(left / 1440) + ' j ' : '') + Math.floor(left % 1440 / 60) + ' h</em>'; }
// zones hit by an exhaustion event: harvesting there gives a message instead of resources
function wevNodeBlocked(n) { const c = wevState().cur; if (!c || (c.k !== 'foret' && c.k !== 'mine')) return false; const r = c.k === 'foret' ? WORLD.forests[c.z].rect : WORLD.quarries[c.z].rect; return n.pos.x > r[0] - 2 && n.pos.x < r[2] + 2 && n.pos.z > r[1] - 2 && n.pos.z < r[3] + 2; }
// ---- weather (§22.2): clear → cloudy → rain → cloudy → clear, each state lasting a few game hours; the rain is only visual
const WX = { rain: null };
function wxState() { return L.wx || (L.wx = { s: 'clair', until: 0 }); }
function updateWeather(dt) {
  const W = wxState(), now = gameNow();
  if (now >= W.until) { const next = { clair: rnd() < 0.5 ? 'nuageux' : 'clair', nuageux: rnd() < 0.55 ? 'pluie' : 'clair', pluie: 'nuageux' }[W.s]; W.s = next; W.until = now + 60 * (next === 'pluie' ? 2 + rnd() * 4 : 3 + rnd() * 6); }
  const want = W.s === 'pluie' && !inside;
  if (want && !WX.rain) { const N = 3500, g = new THREE.BufferGeometry(), p = new Float32Array(N * 6); for (let i = 0; i < N; i++) { const x = rr(-45, 45), y = rr(0, 40), z = rr(-45, 45); p.set([x, y, z, x + 0.05, y - 0.9, z + 0.05], i * 6); }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); WX.rain = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xaecbe6, transparent: true, opacity: 0.55 })); WX.rain.frustumCulled = false; scene.add(WX.rain); }
  if (WX.rain) { WX.rain.visible = want; if (want) { const a = WX.rain.geometry.attributes.position.array; for (let i = 0; i < a.length; i += 6) { a[i + 1] -= dt * 28; a[i + 4] -= dt * 28; if (a[i + 1] < 0) { a[i + 1] += 40; a[i + 4] += 40; } } WX.rain.geometry.attributes.position.needsUpdate = true; WX.rain.position.set(camera.position.x, camera.position.y - 20, camera.position.z); } }
  WX.dim = THREE.MathUtils.lerp(WX.dim || 0, inside ? 0 : W.s === 'pluie' ? 0.35 : W.s === 'nuageux' ? 0.15 : 0, Math.min(1, dt * 0.5)); // greyer light under clouds / rain
}
// ---- economy / industry foundations (GDD §17): one registry of companies (one per player) + the 4 NPC industrial companies
function ecoState() { const E = L.eco || (L.eco = { companies: {}, pnj: {}, last: -1 }); ECO.initPnj(E.pnj); return E; }
function ecoTick() {
  const E = ecoState(), now = Math.floor(gameNow()); if (E.last < 0) E.last = now; const dm = now - E.last; if (dm <= 0) return; E.last = now;
  ECO.pnjTick(E.pnj, Math.min(dm, 1440));
  const co = myCompany(); if (!co) return;
  if (wevPausesNpc()) { for (const o of co.orders || []) if (o.state === 'acceptée' && o.mode && o.mode !== 'self') o.deadline += dm; } // PNJ wait, their delay is suspended
  for (const ev of ECO.refreshOrders(co, now)) if (ev.type === 'fail') phoneNotify('🏭 ' + co.name, 'Commande échouée (délai dépassé) : ' + ev.o.client + ' · réputation ' + co.rep + '/3' + (co.rep === ECO.REP_MIN ? ' — attention, une commande ratée de plus et tu perds ton usine' : ''));
  if (checkRepLoss(co)) return;
  for (const ev of (wevPausesNpc() ? [] : ECO.tickDeliveries(co, dm, now))) {
    const who = ev.o.mode === 'ext' ? 'Transporteur extérieur' : 'Chauffeur';
    if (ev.type === 'ext-accept') phoneNotify('🚚 ' + co.name, 'Un transporteur extérieur a accepté la livraison pour ' + ev.o.client);
    if (ev.type === 'trip') phoneNotify('🚚 ' + co.name, who + ' : ' + ev.o.delivered + '/' + ev.o.qty + ' livrés à ' + ev.o.client);
    if (ev.type === 'done') phoneNotify('✅ ' + co.name, 'Commande livrée à ' + ev.o.client + ' : +' + ev.r.amount + ' $');
    if (ev.type === 'nostock') phoneNotify('🚚 ' + co.name, who + ' en attente : stock insuffisant de ' + ECO.itemName(ev.o.pid));
  }
  for (const ev of ECO.tickProduction(co, dm)) {
    if (ev.type === 'done') phoneNotify('🏭 ' + co.name, ev.n + ' × ' + ECO.itemName(ev.pid) + ' fabriqué' + (ev.n > 1 ? 's' : ''));
    if (ev.type === 'stop') phoneNotify('🏭 ' + co.name, 'Fabrication automatique arrêtée : ' + ev.why);
  }
  co.costDay = co.costDay ?? GT.day; if (GT.day > co.costDay) { const r = ECO.payDailyCosts(co, GT.day - co.costDay); co.costDay = GT.day; phoneNotify('🏭 ' + co.name, 'Électricité ' + r.elec + ' $ + eau ' + r.eau + ' $ par jour : −' + r.paid + ' $' + (r.short ? ' (trésorerie insuffisante)' : '')); }
  co.salDay = co.salDay ?? GT.day; if (GT.day > co.salDay) { const r = ECO.paySalaries(co, GT.day - co.salDay); co.salDay = GT.day; if (r.paid) phoneNotify('🏭 ' + co.name, 'Salaires : −' + r.paid + ' $' + (r.short ? ' (trésorerie insuffisante, automatique arrêté)' : '')); }
  if (FAC.open) facRender();
}
const myCompany = () => ecoState().companies[playerId()] || null;
// ---- warehouses & general storage counter (phase 6, GDD §20)
const WH = { list: null, comptoir: null, npcT: 0, msgT: 0, unload: null };
const nowS = () => performance.now() / 1000;
function whState() { L.wh = L.wh || {}; L.comptoir = L.comptoir || { store: ECO.newStore(ECO.COMPTOIR.slots), rented: false }; return L.wh; }
function initWarehouses() {
  if (WH.list) return; whState(); WH.list = [];
  whYards.forEach((Y, i) => {
    const S = ECO.WAREHOUSE[Y.size], zy = Y.door.z + 4;
    const zones = ECO.makeZones(S.zones).map((z, k) => { z.pos = Y.zonesPos[k].clone(); const r = stopRing(0x22c55e); r.position.copy(z.pos); r.position.y = SW + 0.06; z.ring = r; return z; });
    const park = Y.bays.map(p => { const r = stopRing(0x60a5fa); r.scale.setScalar(0.8); r.position.copy(p); r.position.y = SW + 0.06; return p; });
    const d = { id: 'y' + i, x: Y.door.x, z: Y.door.z, out: [0, 1], yard: Y }; WH.list.push({ d, size: Y.size, zones, park });
  });
  const s = jobSpots.find(s => s.kind === 'warehouse');
  if (s) { const zones = ECO.makeZones(ECO.COMPTOIR.zones).map((z, k) => { z.pos = new THREE.Vector3(s.cx - 14 + (k % 4) * 9, SW, s.cz + 6 + Math.floor(k / 4) * 8); const r = stopRing(0x22c55e); r.position.copy(z.pos); r.position.y = SW + 0.06; z.ring = r; return z; }); WH.comptoir = { s, zones }; }
}
const whOf = (d) => WH.list && WH.list.find(w => w.d === d);
const myWh = (w) => { const s = whState()[w.d.id]; return s && s.mode ? s : null; };
const NPC_TRUCKS = ['Van_3', 'PostCar_4', 'PickUp_3', 'C_X_van'];
function updateZones() {
  if (!WH.list) return; const t = nowS();
  // freed zones: remove the NPC truck that was parked there
  for (const zs of [...WH.list.map(w => w.zones), WH.comptoir ? WH.comptoir.zones : []]) for (const z of zs) if (z.by && z.until <= t) { if (z.npcObj) { scene.remove(z.npcObj); z.npcObj = null; } z.by = null; }
  // the general counter is public: NPC trucks come and unload there (saturation)
  if (WH.comptoir && t > WH.npcT) { WH.npcT = t + rr(4, 12); const z = ECO.claimZone(WH.comptoir.zones.filter(z => z.pos.distanceTo(player.pos) > 4), 'npc' + Math.floor(t * 10), t, rr(25, 70)); if (z) { const nm = NPC_TRUCKS.find(n => proto[n]) ; if (nm) { const o = makeObject(nm); o.position.set(z.pos.x, SW + 0.24, z.pos.z); o.rotation.y = Math.PI; scene.add(o); z.npcObj = o; } } }
  for (const zs of [WH.comptoir && WH.comptoir.zones, ...WH.list.map(w => w.zones)]) if (zs) for (const z of zs) z.ring.material.color.setHex(z.by && z.until > t ? 0xdc2626 : 0x22c55e);
  // player's vehicle stopped on a delivery zone: automatic unloading of the carried resources
  const car = player.inCar; if (!car || Math.abs(car.speed) > 0.6) return;
  if (L.resM && !L.resM.load && L.resM.taken < L.resM.total && WH.comptoir) { const z = WH.comptoir.zones.find(z => z.pos.distanceTo(player.pos) < 2.6);
    if (z) { if (z.by && z.by !== 'player' && z.until > t) { if (t > WH.msgT) { WH.msgT = t + 4; banner('Zone occupée par un autre véhicule : attends', 1500); } return; }
      ECO.claimZone([z], 'player', t, 5); const cap = trunkSlots(car) * ECO.SLOT_UNITS, r = ECO.resLoad(L.resM, cap);
      if (r.ok) { const p = destPos(L.resM); delivMarker(p); L.gps = p.clone(); L.gpsLabel = L.resM.dest; banner('📦 ' + r.n + ' ' + ECO.itemName(L.resM.res) + ' chargés (capacité ' + cap + ') · direction ' + L.resM.dest, 2600); } return; } }
  const spots = []; if (WH.comptoir && L.comptoir.rented) spots.push({ zs: WH.comptoir.zones, st: L.comptoir.store, name: 'Comptoir général' });
  for (const w of WH.list) { const s = myWh(w); if (s) spots.push({ zs: w.zones, st: s.store, name: ECO.WAREHOUSE[w.size].n }); }
  const near = spots.map(sp => ({ sp, z: sp.zs.find(z => z.pos.distanceTo(player.pos) < 2.6) })).find(x => x.z);
  const nearAny = spots.find(sp => sp.zs.some(z => z.pos.distanceTo(player.pos) < 14));
  if (!near) { if (nearAny && t > WH.msgT && ECO.zonesFree(nearAny.zs, t) === 0) { WH.msgT = t + 4; banner('⏳ Toutes les zones de livraison sont occupées : attends qu’une zone se libère', 2500); } return; }
  const items = Object.entries(J.inv).filter(([k, v]) => v > 0 && ECO.RAW[k]); if (!items.length) { if (t > WH.msgT) { WH.msgT = t + 5; banner('Rien à décharger (ressources récoltées)', 1500); } return; }
  const z = near.z; if (z.by && z.by !== 'player' && z.until > t) { if (t > WH.msgT) { WH.msgT = t + 4; banner('Zone occupée par un autre véhicule', 1500); } return; }
  ECO.claimZone([z], 'player', t, 5); let n = 0, left = 0;
  for (const [k, v] of items) { const s = ECO.storeIn(near.sp.st, k, v); n += s; J.inv[k] = v - s; if (!J.inv[k]) delete J.inv[k]; left += v - s; }
  banner('📦 Déchargement automatique : ' + n + ' unités stockées au ' + near.sp.name + (left ? ' · ' + left + ' sans place (stockage plein)' : ''), 2600); z.until = t + 5;
}
function storeRows(st, back) { const r = Object.entries(st.items).map(([k, v]) => ({ t: ECO.itemName(k) + ' : ' + v + ' (' + Math.ceil(v / ECO.PILE) + ' empl.)', dis: true })); return r.length ? r : [{ t: 'vide', dis: true }]; }
function warehouseMenu(w) {
  const S = ECO.WAREHOUSE[w.size], s = whState()[w.d.id], co = myCompany();
  const rows = [{ sep: S.n + ' · ' + S.parking + ' places de parking privées · ' + S.zones + ' zones de livraison' }];
  if (!s || !s.mode) {
    rows.push({ t: '🔑 Louer — ' + S.rentMonth + ' $ / mois', fn: () => { if (!payMoney(S.rentMonth)) return; L.wh[w.d.id] = { mode: 'rent', size: w.size, extra: 0, day: GT.day, store: ECO.newStore(ECO.WH_START_SLOTS) }; banner('🔑 Entrepôt loué', 1500); warehouseMenu(w); }, keep: true });
    rows.push({ t: '🏷️ Acheter — ' + S.buy.toLocaleString('fr-FR') + ' $ (plus de loyer, taxe ' + ECO.WH_TAX_MONTH * 100 + ' %/mois)', dis: L.bank + M.money < S.buy, fn: () => { if (!payMoney(S.buy)) return; L.wh[w.d.id] = { mode: 'buy', size: w.size, extra: 0, day: GT.day, store: ECO.newStore(ECO.WH_START_SLOTS) }; banner('🏷️ Entrepôt acheté', 1500); warehouseMenu(w); }, keep: true });
  } else {
    rows.push({ sep: (s.mode === 'buy' ? 'Propriétaire' : s.mode === 'pack' ? 'Pack Entrepreneur de la mairie' : 'Locataire') + ' · ' + ECO.usedSlots(s.store) + ' / ' + s.store.slots + ' emplacements (piles de ' + ECO.PILE + ')' }, ...storeRows(s.store));
    const price = ECO.whExtraPrice(s.extra);
    rows.push({ t: '➕ Acheter ' + ECO.WH_EXTRA_STEP + ' emplacements — ' + price + ' $', fn: () => { if (!payMoney(price)) return; s.extra++; s.store.slots += ECO.WH_EXTRA_STEP; warehouseMenu(w); }, keep: true });
    if (co) {
      rows.push({ sep: 'Transferts avec mon usine (' + co.name + ')' });
      for (const [k, v] of Object.entries(s.store.items)) rows.push({ t: '➡ Envoyer ' + v + ' ' + ECO.itemName(k) + ' au stock de l’usine', fn: () => { const n = ECO.takeFrom(s.store, k, v); ECO.addStock(co, k, n); warehouseMenu(w); }, keep: true });
      for (const [k, v] of Object.entries(co.stockProd)) rows.push({ t: '⬅ Stocker ' + v + ' ' + ECO.itemName(k) + ' (produits finis)', fn: () => { const n = ECO.storeIn(s.store, k, v); co.stockProd[k] -= n; if (!co.stockProd[k]) delete co.stockProd[k]; if (n < v) banner('Stockage plein : ' + n + ' stockés', 1500); warehouseMenu(w); }, keep: true });
    }
    if (s.mode === 'rent') rows.push({ t: '❌ Résilier la location (le stock est perdu)', fn: () => { delete L.wh[w.d.id]; warehouseMenu(w); }, keep: true });
  }
  openMenu('📦 ' + S.n, rows, 'Gare ton véhicule sur une zone verte : les ressources récoltées sont déchargées automatiquement.');
}
function resOffers() { const now = Math.floor(gameNow()); L.resOffers = (L.resOffers || []).filter(o => o.deadline - 300 > now); while (L.resOffers.length < 3) L.resOffers.push(ECO.newResMission(now)); return L.resOffers; }
function resMissionRows() {
  const r = [{ sep: '📋 Missions de ressources (PNJ du comptoir)' }], m = L.resM, now = Math.floor(gameNow());
  if (m) { r.push({ t: 'En cours : ' + m.total + ' ' + ECO.itemName(m.res) + ' → ' + m.dest + ' · chargé ' + m.taken + '/' + m.total + ' · livré ' + m.delivered + ' · ' + fmtMin(m.deadline - now) + ' restant', dis: true });
    r.push({ t: '❌ Abandonner la mission', fn: () => { L.resM = null; delivMarker(null); banner('Mission abandonnée', 1200); }, keep: false }); return r; }
  for (const o of resOffers()) r.push({ t: '🚚 ' + o.total + ' ' + ECO.itemName(o.res) + ' → ' + o.dest + ' · ' + o.pay + ' $ · délai ' + fmtMin(o.deadline - now), fn: () => { L.resM = o; o.client = o.dest; L.resOffers = L.resOffers.filter(x => x !== o); banner('📋 Mission acceptée : gare ton véhicule sur une zone verte du comptoir pour charger', 2600); }, keep: false });
  return r;
}
function comptoirRows() {
  const C = L.comptoir || whState() && L.comptoir, r = [{ sep: '📦 Comptoir général de stockage · ' + ECO.COMPTOIR.slots + ' emplacements fixes · ' + ECO.COMPTOIR.zones + ' zones de livraison' }];
  r.push(...resMissionRows());
  if (!C.rented) r.push({ t: '🔑 Louer mes 5 emplacements — ' + ECO.COMPTOIR.rentMonth + ' $ / mois', fn: () => { if (!payMoney(ECO.COMPTOIR.rentMonth)) return; C.rented = true; C.day = GT.day; banner('🔑 Emplacements loués au comptoir général', 1500); }, keep: false });
  else { r.push(...storeRows(C.store)); for (const [k, v] of Object.entries(C.store.items)) r.push({ t: '💰 Vendre ' + v + ' ' + ECO.itemName(k) + ' aux PNJ (' + Math.round((ECO.itemPrice(k) || 1) * v) + ' $)', fn: () => { const n = ECO.takeFrom(C.store, k, v); M.money += Math.round((ECO.itemPrice(k) || 1) * n); updateMissionHud(); banner('💰 Vendu au comptoir', 1200); }, keep: false }); }
  return r;
}
// ---- deliveries (phase 5): order destinations are real places of the city
const DEST_SVC = { 'Restaurant de la ville': { type: 'resto' }, 'Supermarché': { svc: 'supermarche' }, 'Café / Bar': { svc: 'cafe' }, 'Hôtel': { svc: 'hotel' }, 'Magasin de meubles': { svc: 'meubles' }, 'Fleuriste': { svc: 'fleuriste' },
  'Concession auto': { svc: 'concession' }, 'Bureaux': { svc: 'bureaux' }, 'Agence immobilière': { svc: 'immobilier' }, 'Mairie (travaux publics)': { svc: 'mairie' }, 'Mairie (véhicules de service)': { svc: 'mairie' },
  'Station-service': { job: 'gas' }, 'Garage': { job: 'garage' }, 'Agence de taxis': { job: 'taxi' }, 'Dépôt de livraison': { job: 'delivery' }, 'Entrepôt logistique': { job: 'warehouse' },
  'Usine de mobilier': { job: 'factory' }, 'Usine d’assemblage automobile': { job: 'factory' }, 'Chantier de la ville': { site: true } };
function factoryPos() { const f = myFactory(), s = f ? facSpots()[f.i] : null; return s ? s.pos : player.pos; } // the player's own factory (was: the first factory of the map)
function destPos(o) {
  if (o.pos) return new THREE.Vector3(o.pos[0], 0, o.pos[1]);
  const D = DEST_SVC[o.client] || {}, f = factoryPos(); let p = null;
  const near = (arr) => arr.sort((a, b) => Math.hypot(a.x - f.x, a.z - f.z) - Math.hypot(b.x - f.x, b.z - f.z))[0];
  if (D.svc || D.type) { const d = near(doors.filter(x => (D.svc ? x.service === D.svc : x.type === D.type && !x.service)).slice()); if (d) p = new THREE.Vector3(d.x + d.out[0] * 2, 0, d.z + d.out[1] * 2); }
  if (D.job) { const s = D.job === 'factory' ? jobSpots.filter(s => s.kind === 'factory' && s.pos.distanceTo(f) > 30)[0] : jobSpots.find(s => s.kind === D.job); if (s) p = s.pos.clone(); }
  if (D.site && consLots.length) { const c = consLots[0]; p = new THREE.Vector3(c[0], 0, c[1] + 21); }
  if (!p) p = new THREE.Vector3(f.x + 120, 0, f.z + 80);
  o.pos = [p.x, p.z]; return p;
}
const tripMinutes = (o) => Math.max(10, Math.round(destPos(o).distanceTo(factoryPos()) / 25)); // trajet aller en minutes de jeu (camion ~10 m/s)
let coTruck = null, delivMk = null;
// ---- company logo: drawn from a shape, two colours, initials and one icon of the user's icon pack; shown on the company truck and on city billboards
const LOGO_COL_ALL = ['#c0392b', '#e67e22', '#27ae60', '#16a085', '#2980b9', '#8e44ad', '#e84393', '#1d2740', '#6d4c41', '#00897b', '#d81b60', '#3949ab'];
const LOGO_COL = ['#1d2740', '#ffffff', '#c0392b', '#e67e22', '#f1c40f', '#27ae60', '#16a085', '#2980b9', '#8e44ad', '#e84393', '#111111', '#7f8c8d'];
const LOGO_ICONS = ['Star', 'Heart', 'Leaf', 'Lighting', 'Hammer', 'Box', 'Planet', 'Pizza', 'Burger', 'Cart', 'Blue_House', 'Cloud'];
const LOGO_IMG = {};
function defaultLogo(co) { const w = String(co.name || 'E').split(/\s+/).filter(Boolean); return { shape: 'cercle', bg: '#2980b9', fg: '#ffffff', txt: (w[0] || 'E')[0].toUpperCase() + ((w[1] || '')[0] || '').toUpperCase(), icon: '' }; }
function logoCanvas(lg, S = 256) { const cv = document.createElement('canvas'); cv.width = cv.height = S; const g = cv.getContext('2d'), c = S / 2, r = S * 0.46; g.fillStyle = lg.bg; g.strokeStyle = lg.fg; g.lineWidth = S * 0.04; g.beginPath();
  if (lg.shape === 'carre') g.roundRect(S * 0.05, S * 0.05, S * 0.9, S * 0.9, S * 0.12); else if (lg.shape === 'losange') { g.moveTo(c, c - r); g.lineTo(c + r, c); g.lineTo(c, c + r); g.lineTo(c - r, c); g.closePath(); }
  else if (lg.shape === 'hexagone') { for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; g[k ? 'lineTo' : 'moveTo'](c + Math.cos(a) * r, c + Math.sin(a) * r); } g.closePath(); }
  else if (lg.shape === 'blason') { g.moveTo(S * 0.1, S * 0.08); g.lineTo(S * 0.9, S * 0.08); g.lineTo(S * 0.9, S * 0.5); g.quadraticCurveTo(S * 0.9, S * 0.85, c, S * 0.95); g.quadraticCurveTo(S * 0.1, S * 0.85, S * 0.1, S * 0.5); g.closePath(); }
  else g.arc(c, c, r, 0, Math.PI * 2);
  g.fill(); g.stroke();
  const im = lg.icon && LOGO_IMG[lg.icon]; if (im && im.complete && im.naturalWidth) { const s = S * (lg.txt ? 0.36 : 0.56); g.drawImage(im, c - s / 2, lg.txt ? S * 0.16 : c - s / 2, s, s); }
  else if (lg.icon && !LOGO_IMG[lg.icon]) { const i2 = new Image(); i2.src = BASE + 'ui/' + lg.icon + '.png'; LOGO_IMG[lg.icon] = i2; i2.onload = () => { const co = myCompany(); if (co && co.logo === lg) applyLogo(co); if (FAC.open && FAC.tab === 'logo') facRender(); }; }
  // free assembly: up to 8 geometric pieces placed by the player inside the badge (clipped to it)
  if (lg.parts && lg.parts.length) { g.save(); g.clip(); for (const p of lg.parts) { g.save(); g.translate(p.x * S, p.y * S); g.rotate((p.r || 0) * Math.PI / 180); const z = p.s * S / 2; g.fillStyle = p.c; g.beginPath();
      if (p.t === 'rond') g.arc(0, 0, z, 0, Math.PI * 2); else if (p.t === 'carre') g.rect(-z, -z, 2 * z, 2 * z); else if (p.t === 'barre') g.rect(-z, -z * 0.25, 2 * z, z * 0.5); else if (p.t === 'triangle') { g.moveTo(0, -z); g.lineTo(z, z * 0.8); g.lineTo(-z, z * 0.8); g.closePath(); } else if (p.t === 'losange') { g.moveTo(0, -z); g.lineTo(z, 0); g.lineTo(0, z); g.lineTo(-z, 0); g.closePath(); } else if (p.t === 'anneau') { g.arc(0, 0, z, 0, Math.PI * 2); g.arc(0, 0, z * 0.6, 0, Math.PI * 2, true); } else if (p.t === 'etoile') { for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr2 = k % 2 ? z * 0.45 : z; g[k ? 'lineTo' : 'moveTo'](Math.cos(a) * rr2, Math.sin(a) * rr2); } g.closePath(); }
      g.fill('evenodd'); g.restore(); } g.restore(); }
  if (lg.txt) { g.fillStyle = lg.fg; g.font = '900 ' + Math.round(S * (lg.txt.length > 2 ? 0.26 : 0.34) * (lg.icon ? 0.8 : 1)) + 'px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(lg.txt, c, lg.icon ? S * 0.7 : c + S * 0.02); }
  return cv; }
let LOGO_TEX = null; const LOGO_MESHES = [];
function logoMat() { return new THREE.MeshBasicMaterial({ map: LOGO_TEX, transparent: true, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 }); }
function applyLogo(co) { if (!co || !co.logo) return; const cv = logoCanvas(co.logo); if (!LOGO_TEX) { LOGO_TEX = new THREE.CanvasTexture(cv); LOGO_TEX.colorSpace = THREE.SRGBColorSpace; } else { LOGO_TEX.image = cv; LOGO_TEX.needsUpdate = true; }
  if (!LOGO_MESHES.length && Q.get('boards')) placeLogoBoards(); if (coTruck && coTruck.obj.children.length) truckLogo(coTruck.obj); }
function truckLogo(o) { if (o.userData.logo || !LOGO_TEX) return; o.updateMatrixWorld(true); const inv = o.matrixWorld.clone().invert(), b = new THREE.Box3().setFromObject(o).applyMatrix4(inv); const w = b.max.x - b.min.x, d = b.max.z - b.min.z, hgt = b.max.y - b.min.y, s = Math.min(hgt * 0.36, Math.max(d, w) * 0.22); const along = d > w; // logo proportional to the cargo box
  for (const sd of [-1, 1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), logoMat()); if (along) { m.position.set(sd > 0 ? b.max.x + 0.02 : b.min.x - 0.02, b.min.y + hgt * 0.58, (b.min.z + b.max.z) / 2 + d * 0.2 * (o.userData.logoSign || 1)); m.rotation.y = sd * Math.PI / 2; } else { m.position.set((b.min.x + b.max.x) / 2 - w * 0.12, b.min.y + hgt * 0.58, sd > 0 ? b.max.z + 0.02 : b.min.z - 0.02); m.rotation.y = sd > 0 ? 0 : Math.PI; } o.add(m); }
  o.userData.logo = true; }
function placeLogoBoards() { // the logo on the 10 nearest street billboards (both faces)
  const all = PUTLOG.filter(p => /^Bilboard_2_/.test(p[0]) && Math.abs(p[1]) < HALF && Math.abs(p[3]) < HALF), step = Math.max(1, Math.floor(all.length / 10)), P = all.filter((_, i) => i % step === 0).slice(0, 10).map(p => ({ p })); // spread over the whole main city
  for (const { p } of P) { const bb = proto[p[0]] && proto[p[0]].bb; if (!bb) continue; const sx = bb.max.x - bb.min.x, sz = bb.max.z - bb.min.z, h = bb.max.y - bb.min.y, wide = Math.max(sx, sz), s = Math.min(wide * 0.5, h * 0.45);
    const g = new THREE.Group(); g.position.set(p[1], p[2], p[3]); g.rotation.y = p[4]; for (const sd of [-1, 1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), logoMat()); const fx = sx > sz; /* the poster faces are the two largest sides: normal along the thin axis */ m.position.set(fx ? (sd > 0 ? bb.max.x + 0.04 : bb.min.x - 0.04) : (bb.min.x + bb.max.x) / 2, bb.min.y + h * 0.66, fx ? (bb.min.z + bb.max.z) / 2 : (sd > 0 ? bb.max.z + 0.04 : bb.min.z - 0.04)); m.rotation.y = fx ? sd * Math.PI / 2 : (sd > 0 ? 0 : Math.PI); g.add(m); }
    g.userData.keepIn = false; scene.add(g); LOGO_MESHES.push(g); } }
// ---- advertising: 4 poster layouts, shown in turn on the city billboards (player campaigns + NPC companies)
const AD_MODELS = ['logo à gauche, nom et slogan', 'grand logo centré', 'bandeau couleur avec le nom', 'logo répété en motif'];
const AD_PRICES = [[1, 150], [3, 400], [7, 800]];
function adCanvas(co, model) { const W = 512, H = 256, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d'), lg = co.logo || defaultLogo(co), lc = logoCanvas(lg, 256);
  const bg = lg.bg || '#1d2740', fg = lg.fg || '#fff'; g.fillStyle = model === 2 ? bg : '#ffffff'; g.fillRect(0, 0, W, H); g.textBaseline = 'middle';
  const txt = (s, x, y, size, col, al = 'left') => { g.fillStyle = col; g.textAlign = al; g.font = '900 ' + size + 'px system-ui,sans-serif'; let f = size; while (g.measureText(s).width > (al === 'center' ? W - 30 : W - x - 16) && f > 14) { f -= 2; g.font = '900 ' + f + 'px system-ui,sans-serif'; } g.fillText(s, x, y); };
  const slogan = co.slogan || 'Fabriqué dans notre ville';
  if (model === 0) { g.drawImage(lc, 16, 28, 200, 200); txt(co.name, 232, 100, 44, bg); g.font = '600 24px system-ui'; txt(slogan, 232, 160, 24, '#444'); }
  else if (model === 1) { g.fillStyle = bg; g.fillRect(0, H - 56, W, 56); g.drawImage(lc, W / 2 - 90, 10, 180, 180); txt(co.name, W / 2, H - 28, 36, fg, 'center'); }
  else if (model === 2) { g.drawImage(lc, W - 150, 50, 140, 140); txt(co.name, 24, 100, 56, fg); txt(slogan, 24, 170, 24, fg); }
  else { for (let y = -20; y < H; y += 70) for (let x = (y / 70 % 2) * 35 - 20; x < W; x += 70) { g.globalAlpha = 0.18; g.drawImage(lc, x, y, 50, 50); } g.globalAlpha = 1; g.fillStyle = 'rgba(255,255,255,.88)'; g.fillRect(40, 70, W - 80, 116); txt(co.name, W / 2, 112, 44, bg, 'center'); txt(slogan, W / 2, 160, 22, '#333', 'center'); }
  g.strokeStyle = bg; g.lineWidth = 8; g.strokeRect(4, 4, W - 8, H - 8); return cv; }
const ADS = { tex: [], boards: [], i: 0, t: null };
function adsList() { const now = gameNow(), co = myCompany(), out = []; for (const a of (L.ads || [])) if (a.until > now && co) out.push({ co, model: a.model }); for (const [k, c] of NPC_COMPANIES.concat(bigCompanies()).entries()) out.push({ co: c, model: k % 4 }); return out; }
// the poster face of each billboard model is found by casting rays at it (no guessing from the bounding box)
const BOARD_FACE = {};
function boardFace(name) { if (BOARD_FACE[name] !== undefined) return BOARD_FACE[name]; const o = makeObject(name); o.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), h = b.max.y - b.min.y, y = b.min.y + h * 0.7, rc = new THREE.Raycaster(), hit = (from, dir) => { rc.set(from, dir); const r = rc.intersectObject(o, true)[0]; return r ? r.point : null; };
  const px = hit(new THREE.Vector3(b.max.x + 5, y, c.z), new THREE.Vector3(-1, 0, 0)), nx = hit(new THREE.Vector3(b.min.x - 5, y, c.z), new THREE.Vector3(1, 0, 0)), pz = hit(new THREE.Vector3(c.x, y, b.max.z + 5), new THREE.Vector3(0, 0, -1)), nz = hit(new THREE.Vector3(c.x, y, b.min.z - 5), new THREE.Vector3(0, 0, 1));
  const tx = px && nx ? px.x - nx.x : 1e9, tz = pz && nz ? pz.z - nz.z : 1e9; let f = null;
  if (tx < tz && px && nx) f = { axis: 'x', p: px.x + 0.03, n: nx.x - 0.03, c: c.z, w: b.max.z - b.min.z }; else if (pz && nz) f = { axis: 'z', p: pz.z + 0.03, n: nz.z - 0.03, c: c.x, w: b.max.x - b.min.x };
  if (f) { // poster height: scan upward/downward from y along the face to find the panel
    let top = y, bot = y; for (let yy = y; yy < b.max.y; yy += 0.1) { const q = f.axis === 'x' ? hit(new THREE.Vector3(b.max.x + 5, yy, c.z), new THREE.Vector3(-1, 0, 0)) : hit(new THREE.Vector3(c.x, yy, b.max.z + 5), new THREE.Vector3(0, 0, -1)); if (!q) break; top = yy; }
    for (let yy = y; yy > b.min.y; yy -= 0.1) { const q = f.axis === 'x' ? hit(new THREE.Vector3(b.max.x + 5, yy, c.z), new THREE.Vector3(-1, 0, 0)) : hit(new THREE.Vector3(c.x, yy, b.max.z + 5), new THREE.Vector3(0, 0, -1)); if (!q) break; bot = yy; } f.y = (top + bot) / 2; f.h = Math.max(0.5, top - bot); }
  return BOARD_FACE[name] = f; }
function placeAdBoards() { if (ADS.boards.length) return; const all = PUTLOG.filter(p => /^Bilboard_2_/.test(p[0]) && Math.abs(p[1]) < HALF + 400 && Math.abs(p[3]) < HALF + 400);
  for (let k = 0; k < 3; k++) { const tx = new THREE.CanvasTexture(document.createElement('canvas')); tx.colorSpace = THREE.SRGBColorSpace; ADS.tex.push(tx); }
  all.forEach((p, i) => { const f = boardFace(p[0]); if (!f) return; const w = Math.min(f.w * 0.92, f.h * 0.92 * 2), hh = w / 2; const g = new THREE.Group(); g.position.set(p[1], p[2], p[3]); g.rotation.y = p[4]; const mat = new THREE.MeshBasicMaterial({ map: ADS.tex[i % 3], polygonOffset: true, polygonOffsetFactor: -4 });
    for (const sd of [1, -1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, hh), mat); if (f.axis === 'x') { m.position.set(sd > 0 ? f.p : f.n, f.y, f.c); m.rotation.y = sd * Math.PI / 2; } else { m.position.set(f.c, f.y, sd > 0 ? f.p : f.n); m.rotation.y = sd > 0 ? 0 : Math.PI; } g.add(m); }
    scene.add(g); ADS.boards.push(g); });
  adsRefresh(true); if (!ADS.t) ADS.t = setInterval(() => adsRefresh(false), 8000); }
function adsRefresh(now) { if (!ADS.tex.length) return; const L2 = adsList(); if (!L2.length) return; if (!now) ADS.i++; ADS.tex.forEach((tx, k) => { const a = L2[(ADS.i + k * 3) % L2.length], mine = L2[0] && L2[0].co === myCompany() && (L.ads || []).length; tx.image = adCanvas((k === 0 && mine ? L2[0] : a).co, (k === 0 && mine ? L2[0] : a).model); tx.needsUpdate = true; }); }
// logo of any company on any vehicle of the pack (both flanks of the load area, proportioned to the vehicle)
const CO_TEX = new Map();
function coTex(co) { if (!CO_TEX.has(co)) { const tx = new THREE.CanvasTexture(logoCanvas(co.logo || defaultLogo(co))); tx.colorSpace = THREE.SRGBColorSpace; CO_TEX.set(co, tx); } return CO_TEX.get(co); }
function vehicleLogo(o, co) { if (o.userData.logo) return; o.updateMatrixWorld(true); const inv = o.matrixWorld.clone().invert(), b = new THREE.Box3().setFromObject(o).applyMatrix4(inv), w = b.max.x - b.min.x, d = b.max.z - b.min.z, h = b.max.y - b.min.y, along = d > w, L0 = Math.max(d, w), s = Math.min(h * 0.36, L0 * 0.22);
  const mat = new THREE.MeshBasicMaterial({ map: coTex(co), transparent: true, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  for (const sd of [-1, 1]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(s, s), mat); if (along) { m.position.set(sd > 0 ? b.max.x + 0.02 : b.min.x - 0.02, b.min.y + h * 0.55, (b.min.z + b.max.z) / 2 + L0 * 0.12); m.rotation.y = sd * Math.PI / 2; } else { m.position.set((b.min.x + b.max.x) / 2 + L0 * 0.12, b.min.y + h * 0.55, sd > 0 ? b.max.z + 0.02 : b.min.z - 0.02); m.rotation.y = sd > 0 ? 0 : Math.PI; } o.add(m); }
  o.userData.logo = true; }
function logoNpcVans() { const C = NPC_COMPANIES.concat(bigCompanies()); NPC_VANS.forEach((o, i) => vehicleLogo(o, C[i % C.length])); return NPC_VANS.length; }
// building walls: large posters high on the street facade of tall buildings, showing the same rotating ads as the billboards
const WALL_ADS = [];
function placeWallAds() { if (WALL_ADS.length || !ADS.tex.length) return; const tall = doors.filter(d => !d.unit && d.bld && d.bld.h >= 16 && d.bld.p && Math.abs(d.x) < HALF && Math.abs(d.z) < HALF);
  const pickd = tall.filter((_, i) => i % Math.max(1, Math.floor(tall.length / 16)) === 0).slice(0, 16);
  pickd.forEach((d, i) => { const P = d.bld.p, wid = (d.out[0] ? P.z1 - P.z0 : P.x1 - P.x0), w = Math.min(8, wid * 0.7), h = w / 2, y = SW + Math.min(d.bld.h - h / 2 - 1.5, Math.max(h / 2 + 6, d.bld.h * 0.6));
    const fx = d.out[0] ? (d.out[0] > 0 ? P.x1 : P.x0) : (P.x0 + P.x1) / 2, fz = d.out[1] ? (d.out[1] > 0 ? P.z1 : P.z0) : (P.z0 + P.z1) / 2;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: ADS.tex[(i + 1) % ADS.tex.length], polygonOffset: true, polygonOffsetFactor: -4 })); m.position.set(fx + d.out[0] * 0.12, y, fz + d.out[1] * 0.12); m.rotation.y = Math.atan2(d.out[0], d.out[1]); scene.add(m); WALL_ADS.push(m); }); return WALL_ADS.length; }
function companyTruck() {
  if (L.truck === undefined && myCompany()) L.truck = 'own'; /* companies created before the Pack: they keep the truck they had */ if (!L.truck) return null;
  if (coTruck && coTruck.obj.parent) return coTruck;
  const f = factoryPos(), o = new THREE.Group(); o.position.set(f.x + 4, SW + 0.24, f.z + 2); scene.add(o);
  loadVeh('Truck_030').then(() => { if (proto.V_Truck_030) { const t = makeObject('V_Truck_030'); o.add(t); const co = myCompany(); if (co) { if (!co.logo) co.logo = defaultLogo(co); applyLogo(co); truckLogo(o); } } }); // box truck of the vehicle pack
  coTruck = { obj: o, speed: 0, fuel: 100, hp: 100, name: 'Camion de l’entreprise', company: true }; parkedPlayerCars.push(coTruck); return coTruck;
}
function delivMarker(p) { if (!delivMk) { delivMk = makeMarker(0x16a34a, 30); } delivMk.visible = !!p; if (p) delivMk.position.set(p.x, SW, p.z); }
function selfOrder() { const co = myCompany(); return co && (co.orders || []).find(o => o.state === 'acceptée' && o.mode === 'self'); }
function deliveryPrompt() {
  { const m = L.resM; if (m && m.load && player.inCar && player.pos.distanceTo(destPos(m)) < 9) return 'E : décharger ' + m.load + ' ' + ECO.itemName(m.res); }
  const o = selfOrder(); if (!o || !player.inCar || player.inCar !== coTruck) return null;
  if (o.loaded && player.pos.distanceTo(destPos(o)) < 9) return 'E : décharger ' + o.loaded + ' × ' + ECO.itemName(o.pid);
  if (!o.loaded && player.pos.distanceTo(factoryPos()) < 12) return 'E : charger le camion (' + (o.qty - o.delivered) + ' restants)';
  return null;
}
function resMissionAction() {
  const m = L.resM; if (!m || !m.load || !player.inCar || player.pos.distanceTo(destPos(m)) > 9) return false;
  const r = ECO.resUnload(m, Math.floor(gameNow()));
  if (r.done) { L.resM = null; delivMarker(null); L.gps = null; if (r.ok) { moneyTag('Mission livraison'); L.bank += r.pay; updateMissionHud(); banner('✅ Mission terminée : +' + r.pay + ' $ (banque)', 2400); phoneNotify('📋 Comptoir général', 'Mission livrée : +' + r.pay + ' $'); } else banner('⌛ Mission livrée hors délai : pas de paiement', 2200); }
  else { const c = WH.comptoir.s.pos; delivMarker(c); L.gps = c.clone(); L.gpsLabel = 'Comptoir général'; banner('📦 ' + r.n + ' déchargés · reste ' + r.left + ' : retourne au comptoir', 2400); }
  return true;
}
function deliveryAction() {
  if (resMissionAction()) return true;
  const o = selfOrder(), co = myCompany(); if (!o || player.inCar !== coTruck) return false;
  if (o.loaded && player.pos.distanceTo(destPos(o)) < 9) { const r = ECO.unloadCargo(co, o.id, Math.floor(gameNow())); if (r.done) { banner('✅ Commande livrée : +' + r.amount + ' $', 2200); delivMarker(null); L.gps = null; } else if (r.ok) { banner('📦 ' + r.n + ' déchargés · reste ' + r.left + ' : retourne à l’usine', 2200); delivMarker(factoryPos()); L.gps = factoryPos().clone(); L.gpsLabel = 'Usine'; } else banner(r.why, 1500); return true; }
  if (!o.loaded && player.pos.distanceTo(factoryPos()) < 12) { const r = ECO.loadCargo(co, o.id); if (r.ok) { banner('🚚 ' + r.n + ' chargés · direction ' + o.client, 2000); const p = destPos(o); delivMarker(p); L.gps = p.clone(); L.gpsLabel = o.client; } else banner(r.why, 1500); return true; }
  return false;
}
function checkRepLoss(co) { if (!co || !ECO.repLost(co)) return false; ECO.loseCompany(ecoState().companies, playerId()); phoneNotify('🏭 ' + co.name, 'Réputation trop basse : tu as perdu ton usine (stocks et trésorerie saisis).'); banner('🏭 Usine perdue : réputation trop basse', 3000); if (FAC.open) facRender(); return true; }
// ---- factory management (GDD §17.6 / §17.8): no interior, the factory door opens this screen. Tabs: Production, Stocks, Livraisons, Ventes, Commandes, Employés
const FAC = { open: false, tab: 'production', qty: 1, pick: null };
function openFactory() { FAC.open = true; UI.open = true; keys.clear(); if (document.pointerLockElement) document.exitPointerLock(); let el = document.getElementById('usine'); if (!el) { el = document.createElement('div'); el.id = 'usine'; document.body.append(el); } el.style.display = 'flex'; facRender(); }
function closeFactory() { FAC.bank = false; FAC.mairie = false; FAC.open = false; UI.open = false; const el = document.getElementById('usine'); if (el) el.style.display = 'none'; }
const fmtMin = (m) => m < 60 ? Math.ceil(m) + ' min' : m < 1440 ? (m / 60).toFixed(1) + ' h' : (m / 1440).toFixed(1) + ' j';
const REG_FEE = 300; // registration at the town hall (provisional)
function facRender() {
  const el = document.getElementById('usine'); if (!el) return; if (FAC.bank) return loanRender(el); const E = ecoState(), co = myCompany();
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  let h = '<div class="uh"><b>🏭 ' + (co ? esc(co.name) + ' · ' + ECO.FACTORIES[co.factory].n : 'Créer mon entreprise') + '</b><button data-x="close">✕</button></div>';
  if (!co && !FAC.mairie) { el.innerHTML = h + '<p class="ux">Tu n’as pas encore d’entreprise : elle se crée à la mairie.</p></div>'; bindFac(el); return; }
  if (!co) { // town hall: 6-step creation (sector → pack → independent → comparison → contract → confirmation)
    const C = FAC.cs = FAC.cs || { step: 1 }, k = C.k, $ = (n) => n.toLocaleString('fr-FR') + ' $', back = C.step > 1 ? '<button class="uc" data-cs="back">← Retour</button>' : '';
    const steps = ['Secteur', 'Pack', 'Indépendant', 'Comparaison', 'Contrat', 'Confirmation'];
    h += '<p class="ux"><b>Mairie · création d’entreprise</b> — étape ' + C.step + ' / 6 : ' + steps[C.step - 1] + '</p>';
    if (C.step === 1) { h += '<p class="ux">Choisis le secteur d’activité de ton entreprise (une seule entreprise par joueur).</p><div class="ug">';
      for (const [kk, f] of Object.entries(ECO.FACTORIES)) h += '<button class="uc" data-cs="k:' + kk + '"><b>' + f.n + '</b><small>' + f.products.map(p => p[1]).join(' · ') + '</small></button>';
      el.innerHTML = h + '</div></div>'; bindFac(el); return; }
    const F = ECO.FACTORIES[k], A = C.alloc || (C.alloc = packAlloc(k)), rent = packRent(k), months = packMonths(k), WS = ECO.WAREHOUSE[PACK_WH[k]];
    const fs = A.fac !== null ? facSpots()[A.fac] : null, wl = WH.list.find(w => w.d.id === A.wh), od = A.office != null ? doors[A.office] : null;
    const items = [['🏭 ' + F.n, fs ? packPlace(fs.pos.x, fs.pos.z) : ' — aucune libre', FAC_RENT(ECO.FACTORY_PRICE[k]) * PACK_X], ['📦 ' + WS.n, wl ? packPlace(wl.d.x, wl.d.z) : ' — aucun libre', WS.rentMonth * PACK_X]];
    if (PACK_OFFICE(k)) items.push(['🏢 Bureau', od ? ' · ' + (shopName(od) || 'Bureaux') + packPlace(od.x, od.z) : ' — aucun libre', OFFICE_RENT]); items.push(['🚚 Camion de l’entreprise (avec ton logo)', '', TRUCK_RENT]);
    const list = '<ul class="ux">' + items.map(([a, b, c]) => '<li>' + a + b + ' — ' + $(c) + ' / mois</li>').join('') + '</ul>';
    const indep = [['🏭 ' + F.n, 'achat ' + $(ECO.FACTORY_PRICE[k]) + ' ou location ' + $(FAC_RENT(ECO.FACTORY_PRICE[k])) + ' / mois — agence immobilière ou devant une usine'], ['📦 Entrepôt', 'petit : location ' + $(ECO.WAREHOUSE.petit.rentMonth) + ' / mois ou achat ' + $(ECO.WAREHOUSE.petit.buy) + ' · grand : ' + $(ECO.WAREHOUSE.grand.rentMonth) + ' / mois ou ' + $(ECO.WAREHOUSE.grand.buy) + ' — devant l’entrepôt'], ['🏢 Bureau', 'location ' + $(OFFICE_RENT) + ' / mois — devant un immeuble de bureaux' + (PACK_OFFICE(k) ? '' : ' (facultatif pour ce secteur)')], ['🚚 Camion', 'achat ' + $(TRUCK_PRICE) + ' ou location ' + $(TRUCK_RENT) + ' / mois — concession']];
    if (C.step === 2) { h += '<p class="ux"><b>Pack Entrepreneur de la mairie</b> — tout est prêt dès la signature, en location sous contrat :</p>' + list + '<p class="ux">Loyer : <b>' + $(rent) + ' / mois</b> · engagement : <b>' + months + ' mois</b> (1 mois = ' + ECO.MONTH_DAYS + ' jours de jeu) · total sur la durée : <b>' + $(rent * months) + '</b>' + (A.ok ? '' : '<br>⚠️ Pack indisponible : pas assez de bâtiments libres pour ce secteur.') + '</p><div class="ug">' + back + '<button class="uc" data-cs="next">Suivant : installation indépendante →</button></div>'; }
    if (C.step === 3) { h += '<p class="ux"><b>Installation indépendante</b> — tu crées l’entreprise seule et tu choisis toi-même chaque élément :</p><ul class="ux">' + indep.map(([a, b]) => '<li>' + a + ' : ' + b + '</li>').join('') + '</ul><p class="ux">Aucun engagement de durée : tu loues ou achètes ce que tu veux, quand tu veux.</p><div class="ug">' + back + '<button class="uc" data-cs="next">Suivant : comparer →</button></div>'; }
    if (C.step === 4) { const cheap = FAC_RENT(ECO.FACTORY_PRICE[k]) + WS.rentMonth + (PACK_OFFICE(k) ? OFFICE_RENT : 0) + TRUCK_RENT;
      h += '<table class="ux" style="width:100%;border-collapse:collapse;text-align:left" border="1" cellpadding="6"><tr><th></th><th>Pack Entrepreneur</th><th>Indépendant</th></tr><tr><td>Installation</td><td>clé en main, immédiate</td><td>à organiser toi-même</td></tr><tr><td>À la signature</td><td>' + $(REG_FEE + rent) + '</td><td>' + $(REG_FEE) + '</td></tr><tr><td>Par mois</td><td>' + $(rent) + '</td><td>dès ' + $(cheap) + ' (tout en location)</td></tr><tr><td>Engagement</td><td>' + months + ' mois, total ' + $(rent * months) + '</td><td>aucun</td></tr><tr><td>Choix des bâtiments</td><td>attribués par la mairie</td><td>libre</td></tr></table><div class="ug">' + back + '<button class="uc" data-cs="pack" ' + (A.ok ? '' : 'disabled') + '><b>Choisir le Pack</b><small>voir le contrat</small></button><button class="uc" data-cs="indep"><b>Choisir l’installation indépendante</b></button></div>'; }
    if (C.step === 5) { h += '<div class="ux" style="max-height:46vh;overflow:auto;border:1px solid #8884;padding:8px"><b>CONTRAT DE LOCATION — PACK ENTREPRENEUR</b><p>Entre la Mairie et ' + esc(L.name || 'le joueur') + ', pour une entreprise du secteur ' + F.n + '.</p><p><b>1. Biens mis à disposition</b></p>' + list + '<p><b>2. Loyer</b> : ' + $(rent) + ' par mois, prélevé sur ton compte en banque tous les ' + ECO.MONTH_DAYS + ' jours de jeu. Le 1er mois se paie à la signature.</p><p><b>3. Durée</b> : ' + months + ' mois. Tu t’engages à payer ' + $(rent * months) + ' au total.</p><p><b>4. Impayés</b> : au 1er loyer impayé, rappel et pénalité de 10 % (' + $(Math.round(rent * 0.1)) + '), dus avec le loyer suivant. Au 2e impayé, le contrat est résilié : usine, entrepôt, bureau et camion sont repris et le stock de l’entrepôt est perdu.</p><p><b>5. Résiliation anticipée</b> : possible à la mairie contre une indemnité d’un mois de loyer (' + $(rent) + '). Les biens sont rendus, le stock de l’entrepôt est perdu.</p><p><b>6. Fin du contrat</b> : tu as 1 mois pour renouveler, acheter les biens (' + $(packBuyPrice({ k, office: A.office })) + ', soit −20 %) ou tout rendre. Sans décision, tout est rendu.</p><p><b>7. Conditions</b> : les biens restent la propriété de la mairie ; tu ne peux ni les revendre ni les sous-louer.</p></div><label class="ux" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="csRead" style="width:22px;height:22px;flex:none"' + (C.read ? ' checked' : '') + '> J’ai lu et compris les conditions de ce contrat et l’engagement financier.</label><div class="ug">' + back + '<button class="uc" data-cs="sign" ' + (C.read ? '' : 'disabled') + '><b>J’accepte le contrat</b></button></div>'; }
    if (C.step === 6) { const pay = REG_FEE + (C.mode === 'pack' ? rent : 0);
      h += '<p class="ux">Récapitulatif : ' + F.n + ' · ' + (C.mode === 'pack' ? 'Pack Entrepreneur (' + $(rent) + ' / mois, ' + months + ' mois)' : 'installation indépendante') + '.<br>À payer maintenant : <b>' + $(pay) + '</b> (inscription ' + $(REG_FEE) + (C.mode === 'pack' ? ' + 1er loyer ' + $(rent) : '') + ').</p><input id="ucoName" maxlength="28" placeholder="Nom de l’entreprise" value="' + esc(C.name || (L.name || 'Mon') + ' Industries') + '"><div class="ug">' + back + '<button class="uc" data-cs="create" ' + (L.bank + M.money >= pay ? '' : 'disabled') + '><b>Créer mon entreprise</b><small>' + (L.bank + M.money >= pay ? 'confirmation définitive' : 'il te faut ' + $(pay)) + '</small></button></div>'; }
    el.innerHTML = h + '</div>'; bindFac(el); return;
  }
  if (!myFactory() && FAC.tab !== 'logo') FAC.tab = 'nofac';
  const tabs = [['production', 'Production'], ['stocks', 'Stocks'], ['livraisons', 'Livraisons'], ['ventes', 'Ventes'], ['prix', 'Prix'], ['commandes', 'Commandes'], ['machines', 'Machines'], ['employes', 'Employés'], ['logo', 'Logo']];
  h += '<div class="ut">' + tabs.map(([k, n]) => '<button data-tab="' + k + '" class="' + (FAC.tab === k ? 'on' : '') + '">' + n + '</button>').join('') + '</div><div class="ub">';
  const p = co.production;
  if (FAC.tab === 'nofac') { h += '<div class="ut"><button data-tab="logo">Logo</button></div><div class="ub"><p class="ux">Ton entreprise est enregistrée (installation indépendante). Ce qu’il te reste à trouver :</p><ul class="ux"><li>' + (myFactory() ? '✅' : '⬜') + ' Usine : agence immobilière ou devant une usine à vendre</li><li>' + (Object.values(L.wh || {}).some(w => w.mode) ? '✅' : '⬜') + ' Entrepôt : devant un entrepôt (location ou achat)</li><li>' + (Object.values(L.biz || {}).some(b => ['pack', 'siege', 'office'].includes(b.mode)) ? '✅' : '⬜') + ' Bureau : devant un immeuble de bureaux' + (PACK_OFFICE(co.factory) ? '' : ' (facultatif)') + '</li><li>' + (L.truck ? '✅' : '⬜') + ' Camion : concession (achat ou location)</li></ul>'; el.innerHTML = h + '</div>'; bindFac(el); return; }
  if (FAC.tab === 'logo') { const lg = co.logo || (co.logo = defaultLogo(co));
    const sw = (k, arr) => arr.map(c => '<button data-lg="' + k + '" data-v="' + c + '" style="width:30px;height:30px;border-radius:8px;border:' + (lg[k] === c ? '3px solid #ffc107' : '1px solid #556') + ';background:' + c + '"></button>').join('');
    h += '<div style="display:flex;gap:16px;flex-wrap:wrap"><img id="lgPrev" src="' + logoCanvas(lg).toDataURL() + '" style="width:150px;height:150px;border-radius:14px;background:#eee"><div style="flex:1;min-width:220px">'
      + '<b>Forme</b><div>' + ['cercle', 'carre', 'blason', 'hexagone', 'losange'].map(s => '<button data-lg="shape" data-v="' + s + '" class="' + (lg.shape === s ? 'on' : '') + '" style="margin:2px">' + s + '</button>').join('') + '</div>'
      + '<b>Fond</b><div>' + sw('bg', LOGO_COL) + '</div><b>Texte / icône</b><div>' + sw('fg', LOGO_COL) + '</div>'
      + '<b>Formes assemblées (' + (lg.parts || []).length + ' / 8)</b><div>' + ['rond', 'carre', 'barre', 'triangle', 'losange', 'anneau', 'etoile'].map(s => '<button data-add="' + s + '" style="margin:2px">+ ' + s + '</button>').join('') + '</div>'
      + ((lg.parts || []).length ? '<div>' + lg.parts.map((p, i) => '<button data-sel="' + i + '" style="margin:2px;' + (FAC.lsel === i ? 'outline:3px solid #ffc107' : '') + '">' + (i + 1) + ' ' + p.t + '</button>').join('') + '</div>' : '')
      + (lg.parts && lg.parts[FAC.lsel] ? (() => { const p = lg.parts[FAC.lsel]; const sl = (k, min, max, st, v) => '<label style="display:block">' + k + ' <input type="range" data-pk="' + k + '" min="' + min + '" max="' + max + '" step="' + st + '" value="' + v + '" style="width:160px"></label>'; return '<div style="background:rgba(0,0,0,.05);padding:6px;border-radius:8px">' + sl('x', 0.1, 0.9, 0.01, p.x) + sl('y', 0.1, 0.9, 0.01, p.y) + sl('taille', 0.05, 0.8, 0.01, p.s) + sl('rotation', 0, 360, 5, p.r || 0) + '<div>' + LOGO_COL.map(c => '<button data-pc="' + c + '" style="width:24px;height:24px;border-radius:6px;border:' + (p.c === c ? '3px solid #ffc107' : '1px solid #556') + ';background:' + c + '"></button>').join('') + '</div><button data-del="1" style="margin-top:4px">Supprimer cette forme</button></div>'; })() : '')
      + '<b>Initiales</b><div><input id="lgTxt" maxlength="3" value="' + esc(lg.txt) + '" style="width:80px"></div>'
      + '<b>Icône</b><div>' + ['', ...LOGO_ICONS].map(i => '<button data-lg="icon" data-v="' + i + '" style="margin:2px;width:38px;height:38px;border-radius:8px;border:' + (lg.icon === i ? '3px solid #ffc107' : '1px solid #556') + '">' + (i ? '<img src="ui/' + i + '.png" style="width:26px">' : 'Aa') + '</button>').join('') + '</div>'
      + '<small>Le logo apparaît sur le camion de l’entreprise.</small></div></div>';
    el.innerHTML = h + '</div>'; bindFac(el);
    el.querySelectorAll('[data-lg]').forEach(b => b.onclick = () => { lg[b.dataset.lg] = b.dataset.v; applyLogo(co); facRender(); });
    el.querySelectorAll('[data-add]').forEach(b => b.onclick = () => { lg.parts = lg.parts || []; if (lg.parts.length >= 8) return banner('8 formes au maximum', 1200); lg.parts.push({ t: b.dataset.add, x: 0.5, y: 0.5, s: 0.3, r: 0, c: lg.fg }); FAC.lsel = lg.parts.length - 1; applyLogo(co); facRender(); });
    el.querySelectorAll('[data-sel]').forEach(b => b.onclick = () => { FAC.lsel = +b.dataset.sel; facRender(); });
    const P0 = lg.parts && lg.parts[FAC.lsel];
    if (P0) { el.querySelectorAll('[data-pk]').forEach(i => { i.oninput = () => { const k = { taille: 's', rotation: 'r' }[i.dataset.pk] || i.dataset.pk; P0[k] = +i.value; document.getElementById('lgPrev').src = logoCanvas(lg).toDataURL(); }; i.onchange = () => applyLogo(co); });
      el.querySelectorAll('[data-pc]').forEach(b => b.onclick = () => { P0.c = b.dataset.pc; applyLogo(co); facRender(); }); const del = el.querySelector('[data-del]'); if (del) del.onclick = () => { lg.parts.splice(FAC.lsel, 1); FAC.lsel = -1; applyLogo(co); facRender(); }; }
    const ti = el.querySelector('#lgTxt'); ti.oninput = () => { lg.txt = ti.value.toUpperCase(); document.getElementById('lgPrev').src = logoCanvas(lg).toDataURL(); }; ti.onchange = () => applyLogo(co); ti.onkeydown = e => e.stopPropagation();
    return; }
  if (FAC.tab === 'production') {
    h += p ? '<div class="up"><b>En cours : ' + p.n + ' × ' + ECO.itemName(p.pid) + (p.auto ? ' (automatique)' : '') + '</b><div class="bar"><i style="width:' + Math.round((1 - p.left / p.total) * 100) + '%"></i></div><small>Reste ' + fmtMin(p.left) + ' de jeu</small></div>' : '<div class="up"><b>Aucune fabrication en cours</b></div>';
    const sel = FAC.pick || ECO.companyProducts(co)[0]; FAC.pick = sel;
    h += '<div class="ul">'; for (const pid of ECO.companyProducts(co)) { const ok = ECO.canMake(co, pid, 1).ok; h += '<button data-pick="' + pid + '" class="' + (pid === sel ? 'on' : '') + '">' + (ok ? '✅ ' : '⛔ ') + ECO.itemName(pid) + '<small>' + ECO.PRODUCTS[pid].price.toLocaleString('fr-FR') + ' $</small></button>'; } h += '</div>';
    const P = ECO.PRODUCTS[sel], c = ECO.canMake(co, sel, FAC.qty), own = ECO.companyProducts(co);
    h += '<div class="ud"><b>' + P.n + '</b> · ' + fmtMin(P.minutes / ECO.speedOf(co)) + ' par unité<table>';
    for (const [mat, q] of Object.entries(P.recipe)) { const have = (co.stockRaw[mat] || 0) + (own.includes(mat) ? co.stockProd[mat] || 0 : 0), need = q * FAC.qty; h += '<tr class="' + (have >= need ? 'okk' : 'ko') + '"><td>' + ECO.itemName(mat) + '</td><td>' + have + ' / ' + need + '</td></tr>'; }
    h += '</table><div class="uq">' + [1, 5, 10, 50].map(v => '<button data-qty="' + v + '" class="' + (FAC.qty === v ? 'on' : '') + '">×' + v + '</button>').join('') + '</div>';
    h += '<button class="go" data-make="1" ' + (c.ok && !p ? '' : 'disabled') + '>Fabriquer ' + FAC.qty + ' · ' + fmtMin(P.minutes * FAC.qty / ECO.speedOf(co)) + '</button>';
    const A = co.auto || {}, w = ECO.hasWorker(co);
    h += '<div class="ua"><b>🤖 Fabrication programmée par PNJ</b>' + (w ? '<small>Produit : ' + ECO.itemName(A.pid || sel) + ' · ' + (A.batch || FAC.qty) + ' par série · relance tant qu’il reste des matières</small><button data-auto="' + (A.on ? 'off' : 'on') + '">' + (A.on ? '⏹ Arrêter le mode automatique' : '▶ Programmer ' + FAC.qty + ' × ' + ECO.itemName(sel) + ' en automatique') + '</button>' : '<small>Recrute un ouvrier de fabrication (onglet Employés) pour programmer la production.</small>') + '</div></div>';
  } else if (FAC.tab === 'stocks') {
    const list = (s) => Object.keys(s).length ? Object.entries(s).map(([k, v]) => '<tr><td>' + ECO.itemName(k) + '</td><td>' + (Math.round(v * 100) / 100) + '</td></tr>').join('') : '<tr><td colspan=2><i>vide</i></td></tr>';
    h += '<div class="us"><div><b>📦 Matières premières</b><table>' + list(co.stockRaw) + '</table></div><div><b>🏷️ Produits finis</b><table>' + list(co.stockProd) + '</table></div></div>';
    const need = new Set(); for (const pid of ECO.companyProducts(co)) for (const mat of Object.keys(ECO.PRODUCTS[pid].recipe)) if (!ECO.companyProducts(co).includes(mat)) need.add(mat);
    const offers = ECO.buyOffers().filter(o => need.has(o.id)), E2 = ecoState();
    h += '<div class="ua"><b>🛒 Acheter des matières (' + FAC.qty + ' unités)</b><div class="uq" style="flex-wrap:wrap">' + offers.map(o => '<button data-buy="' + o.id + '|' + (o.pnj || '') + '" ' + (co.cash >= o.p * FAC.qty ? '' : 'disabled') + '>' + o.n + ' · ' + o.p + ' $<small> — ' + o.from + (o.pnj ? ' (stock ' + Math.floor(E2.pnj[o.pnj].stock[o.id]) + ')' : '') + '</small></button>').join('') + '</div><small>Produits d’autres usines : achetez-les aux autres entreprises (phase 6/7) ou fabriquez-les.</small><div class="uq">' + [1, 5, 10, 50].map(v => '<button data-qty="' + v + '" class="' + (FAC.qty === v ? 'on' : '') + '">×' + v + '</button>').join('') + '</div></div>';
    const dep = Object.entries(J.inv).filter(([k, v]) => v > 0 && ECO.RAW[k]);
    h += '<div class="ua"><b>Déposer mes ressources récoltées</b>' + (dep.length ? dep.map(([k, v]) => '<button data-dep="' + k + '">' + ECO.itemName(k) + ' × ' + v + '</button>').join('') : '<small>Aucune ressource utilisable dans ton inventaire de récolte.</small>') + '</div>';
    h += '<div class="ua"><b>💰 Trésorerie : ' + Math.round(co.cash) + ' $</b><small>Sert aux salaires et formations.</small>' + [100, 500, 2000].map(v => '<button data-cash="' + v + '" ' + (L.bank >= v ? '' : 'disabled') + '>Virer ' + v + ' $ depuis la banque</button>').join('') + '<button data-cashout="1" ' + (co.cash >= 1 ? '' : 'disabled') + '>Retirer vers la banque</button></div>';
  } else if (FAC.tab === 'machines') { // §3 — 4 versions, uniquement dans l'interface
    const lv = co.machine || 0, T = ECO.MACHINE_TYPE[co.factory], c = ECO.dailyCosts(co);
    h += '<p class="ux">Machine numérique de l’usine : ' + T + '. Elle n’apparaît pas dans le monde, elle change le rendement de fabrication et la consommation électrique. Dépenses actuelles : électricité ' + c.elec + ' $ + eau ' + c.eau + ' $ par jour (trésorerie).</p><table class="ue">';
    ECO.MACHINE_V.forEach((V, i) => { const im = machImg(co.factory, i); h += '<tr' + (i === lv ? ' class="okk"' : '') + '><td>' + (im ? '<img class="machimg" src="' + im + '">' : '') + '<b>' + V.v + '</b> · ' + V.n + '</td><td>Rendement ×' + V.yield + '</td><td>⚡ ' + V.kwh + ' kWh/j (' + Math.round(V.kwh * 0.2) + ' $)</td><td>' + (i === lv ? '✅ Installée' : i < lv ? '—' : i === lv + 1 ? '<button data-mach="1" ' + (co.cash >= ECO.machinePrice(co, i) ? '' : 'disabled') + '>Acheter ' + ECO.machinePrice(co, i).toLocaleString('fr-FR') + ' $</button>' : ECO.machinePrice(co, i).toLocaleString('fr-FR') + ' $') + '</td></tr>'; });
    h += '</table>';
  } else if (FAC.tab === 'prix') { // §2.2 — grille complète, verrouillée ensemble jusqu'au lundi
    const open = ECO.gridOpen(co, GT.day), g = co.grid || { prices: {} };
    h += '<p class="ux">' + (open ? 'Fixe le prix de chaque produit (entre ' + Math.round(ECO.PRICE_MIN * 100) + ' % et ' + Math.round(ECO.PRICE_MAX * 100) + ' % du prix du marché), puis valide la grille : tous les prix sont verrouillés ensemble jusqu’au lundi suivant.' : '🔒 Grille verrouillée jusqu’au lundi (jour ' + g.until + '). Les prix ne peuvent pas être modifiés.') + '</p><table class="ue">';
    for (const id of ECO.companyProducts(co)) { const b = ECO.itemPrice(id), cur = ECO.salePrice(co, id); h += '<tr><td>' + ECO.itemName(id) + '</td><td>marché ' + b + ' $</td><td><b>' + cur + ' $</b></td><td>' + (open ? '<button data-pr="' + id + '|-">−5 %</button><button data-pr="' + id + '|+">+5 %</button>' : '🔒') + '</td></tr>'; }
    h += '</table>' + (open ? '<button class="go" data-lock="1">✅ Valider et verrouiller la grille</button>' : '');
  } else if (FAC.tab === 'employes') {
    const emps = co.employees || [];
    h += '<p class="ux">Salaire : ' + ECO.EMPLOYEE.salaryPerDay + ' $ par jour de jeu chacun, payé sur la trésorerie (' + Math.round(co.cash) + ' $). La formation accélère la fabrication de ' + Math.round(ECO.EMPLOYEE.trainBonus * 100) + ' % par niveau.</p>';
    h += emps.length ? '<table class="ue">' + emps.map(e => '<tr><td>👷 ' + esc(e.name) + '</td><td>' + ECO.ROLES[e.role] + '</td><td>Niveau ' + e.level + '/' + ECO.EMPLOYEE.maxLevel + '</td><td>' + (e.level < ECO.EMPLOYEE.maxLevel ? '<button data-train="' + e.id + '">Former (' + ECO.EMPLOYEE.trainCost[e.level] + ' $)</button>' : '') + '<button data-fire="' + e.id + '">Renvoyer</button></td></tr>').join('') + '</table>' : '<p class="ux"><i>Aucun employé.</i></p>';
    h += '<div class="ua">' + Object.entries(ECO.ROLES).map(([k, n]) => '<button data-hire="' + k + '">➕ Recruter : ' + n + '</button>').join('') + '</div>';
  } else if (FAC.tab === 'ventes') {
    const day = GT.day; h += '<p class="ux">Chiffre d’affaires : <b>' + Math.round(co.revenue || 0).toLocaleString('fr-FR') + ' $</b> · trésorerie ' + Math.round(co.cash).toLocaleString('fr-FR') + ' $</p>';
    const prods = Object.entries(co.stockProd).filter(([, v]) => v > 0);
    if (!prods.length) h += '<p class="ux"><i>Aucun produit fini en stock.</i></p>';
    for (const [id, v] of prods) { const left = ECO.shopDemand(id) - (co.sold && co.sold.day === day ? co.sold.q[id] || 0 : 0), q = Math.min(FAC.qty, v);
      h += '<div class="ua"><b>' + ECO.itemName(id) + ' · ' + v + ' en stock</b><div class="uq">' + Object.entries(ECO.DEST).map(([k, D]) => '<button data-sell="' + id + '|' + k + '" ' + (q < 1 || (D.daily && left < q) ? 'disabled' : '') + '>' + D.n + ' : ' + q + ' × ' + (Math.round(ECO.salePrice(co, id) * D.k * 100) / 100) + ' $' + (D.daily ? ' (encore ' + Math.max(0, left) + ' aujourd’hui)' : '') + '</button>').join('') + '</div></div>'; }
    h += '<div class="uq" style="margin-top:8px">Quantité : ' + [1, 5, 10, 50].map(v => '<button data-qty="' + v + '" class="' + (FAC.qty === v ? 'on' : '') + '">×' + v + '</button>').join('') + '</div>';
  } else if (FAC.tab === 'commandes') {
    const now = Math.floor(gameNow()), os = (co.orders || []).slice().sort((a, b) => ['acceptée', 'offre'].indexOf(b.state) - ['acceptée', 'offre'].indexOf(a.state));
    h += '<p class="ux">Réputation : ' + '★'.repeat(co.rep ?? 2) + '☆'.repeat(ECO.REP_MAX - (co.rep ?? 2)) + ' (sous ' + ECO.REP_MIN + ' ★ tu perds ton usine)' + ' · CA des commandes : ' + Math.round(co.ordersRevenue || 0).toLocaleString('fr-FR') + ' $</p><table class="ue"><tr><td><b>Client / destination</b></td><td><b>Produit</b></td><td><b>Qté</b></td><td><b>Montant</b></td><td><b>Délai</b></td><td><b>État</b></td><td></td></tr>';
    for (const o of os) { const st = co.stockProd[o.pid] || 0;
      h += '<tr><td>' + esc(o.client) + '</td><td>' + ECO.itemName(o.pid) + '</td><td>' + o.qty + (o.state === 'acceptée' ? ' (stock ' + st + ')' : '') + '</td><td>' + o.amount.toLocaleString('fr-FR') + ' $</td><td>' + (['offre', 'acceptée'].includes(o.state) ? fmtMin(o.deadline - now) : '—') + '</td><td>' + o.state + '</td><td>' +
        (o.state === 'offre' ? '<button data-ord="' + o.id + '|accept">Accepter</button><button data-ord="' + o.id + '|refuse">Refuser</button>' : o.state === 'acceptée' ? (o.mode ? '<small>' + ECO.MODES[o.mode] + ' · ' + (o.delivered || 0) + '/' + o.qty + ' livrés' + (o.loaded ? ' · ' + o.loaded + ' en route' : '') + (o.ext > 0 ? ' · en attente d’un transporteur' : '') + '</small>' : '<button data-ord="' + o.id + '|deliver">Livrer…</button>') + '<button data-ord="' + o.id + '|abandon">Abandonner</button>' : '') + '</td></tr>';
      if (FAC.deliv === o.id && o.state === 'acceptée' && !o.mode) { const cap = ECO.capacityFor(o.pid, 20), trips = Math.ceil((o.qty - (o.delivered || 0)) / cap), tm = tripMinutes(o);
        h += '<tr><td colspan=7><div class="ua"><b>Comment livrer ' + o.qty + ' × ' + ECO.itemName(o.pid) + ' à ' + esc(o.client) + ' ?</b><small>Camion de l’entreprise : ' + cap + ' par voyage → ' + trips + ' voyage' + (trips > 1 ? 's' : '') + ' · trajet ≈ ' + fmtMin(tm) + ' de jeu · stock actuel ' + st + '</small>' +
          '<button data-mode="' + o.id + '|self">🚚 Livrer soi-même — le camion sort sur la zone de chargement, tu conduis jusqu’à la destination (allers-retours si besoin)</button>' +
          '<button data-mode="' + o.id + '|npc" ' + (ECO.hasDriver(co) && !wevOn('greve') ? '' : 'disabled') + '>' + (wevOn('greve') ? '✊ Grève des transports — ' : '') + '👷 Mon chauffeur PNJ — il charge et livre tout seul, sans frais (salaire déjà payé)' + (ECO.hasDriver(co) ? '' : ' · recrute un chauffeur') + '</button>' +
          '<button data-mode="' + o.id + '|ext" ' + (wevOn('greve') ? 'disabled' : '') + '>' + (wevOn('greve') ? '✊ Grève des transports — ' : '') + '🏢 Entreprise extérieure — un transporteur accepte la mission et livre, frais ' + Math.round(ECO.EXT_FEE * 100) + ' % du montant</button></div></td></tr>'; } }
    h += '</table>';
  } else if (FAC.tab === 'livraisons') {
    const L2 = (co.orders || []).filter(o => o.state === 'acceptée');
    h += '<p class="ux">Livraisons des commandes acceptées. Choisis le mode depuis l’onglet Commandes (bouton « Livrer… »).</p>';
    h += L2.length ? '<table class="ue"><tr><td><b>Destination</b></td><td><b>Produit</b></td><td><b>Mode</b></td><td><b>Livré</b></td><td><b>En route</b></td><td><b>Délai</b></td></tr>' + L2.map(o => '<tr><td>' + esc(o.client) + '</td><td>' + ECO.itemName(o.pid) + '</td><td>' + (o.mode ? ECO.MODES[o.mode] : '<i>à choisir</i>') + '</td><td>' + (o.delivered || 0) + ' / ' + o.qty + '</td><td>' + (o.loaded || 0) + '</td><td>' + fmtMin(o.deadline - Math.floor(gameNow())) + '</td></tr>').join('') + '</table>' : '<p class="ux"><i>Aucune livraison en cours.</i></p>';
  }
  el.innerHTML = h + '</div>'; bindFac(el);
}
const NPC_NAMES = ['Paul', 'Léa', 'Karim', 'Sofia', 'Hugo', 'Inès', 'Malik', 'Chloé', 'Yanis', 'Emma'];
function bindFac(el) {
  const co = myCompany(), say2 = (r) => { if (r && !r.ok) banner(r.why, 1500); facRender(); };
  el.querySelectorAll('[data-x]').forEach(b => b.onclick = closeFactory);
  el.querySelectorAll('[data-cs]').forEach(b => b.onclick = () => { const C = FAC.cs, a = b.dataset.cs; const nm = document.getElementById('ucoName'); if (nm) C.name = nm.value;
    if (a.startsWith('k:')) Object.assign(C, { k: a.slice(2), step: 2, alloc: null, read: false });
    else if (a === 'back') C.step = C.step === 6 && C.mode === 'indep' ? 4 : C.step - 1;
    else if (a === 'next') C.step++;
    else if (a === 'pack') { C.mode = 'pack'; C.step = 5; } else if (a === 'indep') { C.mode = 'indep'; C.step = 6; }
    else if (a === 'sign') { if (C.read) C.step = 6; }
    else if (a === 'create') { const n = (C.name || '').trim() || 'Mon entreprise', k = C.k, pack = C.mode === 'pack', rent = packRent(k), pay = REG_FEE + (pack ? rent : 0);
      if (myCompany()) return banner('Une seule entreprise par joueur', 1500);
      const A = pack ? packAlloc(k) : null; if (pack && !A.ok) return banner('Pack indisponible : plus de bâtiment libre', 1600);
      if (!payMoney(pay)) return; try { ECO.createCompany(ecoState().companies, playerId(), n, k); } catch (e) { M.money += pay; return banner(e.message, 1500); }
      L.facMig = true; L.truck = null; FAC.mairie = false; const c2 = myCompany(); c2.day0 = GT.day; c2.logo = defaultLogo(c2); applyLogo(c2);
      if (pack) { L.pack = { k, rent, months: packMonths(k), start: GT.day, due: GT.day + ECO.MONTH_DAYS, paid: 1, missed: 0, arrears: 0, pen: 0, fac: A.fac, wh: A.wh, whSize: A.whSize, office: A.office, state: 'actif' }; packGrant(L.pack); companyTruck(); }
      FAC.cs = null; FAC.tab = pack ? 'production' : 'nofac'; updateMissionHud(); phoneNotify('🏭 Entreprise', n + ' créée' + (pack ? ' · Pack Entrepreneur signé' : '')); banner('🏭 Entreprise créée : ' + n + ' (−' + pay.toLocaleString('fr-FR') + ' $)', 1800); }
    facRender(); });
  { const cb = el.querySelector('#csRead'); if (cb) cb.onchange = () => { FAC.cs.read = cb.checked; facRender(); }; }
  el.querySelectorAll('[data-create]').forEach(b => b.onclick = () => { const n = (document.getElementById('ucoName').value || '').trim() || 'Mon entreprise', fee = REG_FEE; if (L.bank < fee) return banner('Il faut ' + fee + ' $ en banque', 1500); try { ECO.createCompany(ecoState().companies, playerId(), n, b.dataset.create); L.bank -= fee; L.facMig = true; FAC.mairie = false; { const c2 = myCompany(); c2.logo = defaultLogo(c2); applyLogo(c2); FAC.tab = 'logo'; } updateMissionHud(); banner('🏭 Entreprise créée : ' + n + ' (−' + fee + ' $)', 1800); } catch (e) { banner(e.message, 1500); } facRender(); });
  el.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => { FAC.tab = b.dataset.tab; facRender(); });
  el.querySelectorAll('[data-pick]').forEach(b => b.onclick = () => { FAC.pick = b.dataset.pick; facRender(); });
  el.querySelectorAll('[data-qty]').forEach(b => b.onclick = () => { FAC.qty = +b.dataset.qty; facRender(); });
  el.querySelectorAll('[data-make]').forEach(b => b.onclick = () => say2(ECO.startProduction(co, FAC.pick, FAC.qty)));
  el.querySelectorAll('[data-auto]').forEach(b => b.onclick = () => say2(b.dataset.auto === 'on' ? ECO.setAuto(co, FAC.pick, FAC.qty, true) : (co.auto.on = false, { ok: true })));
  el.querySelectorAll('[data-dep]').forEach(b => b.onclick = () => { const k = b.dataset.dep; ECO.addStock(co, k, J.inv[k]); delete J.inv[k]; facRender(); });
  el.querySelectorAll('[data-cash]').forEach(b => b.onclick = () => { const v = +b.dataset.cash; if (L.bank < v) return; L.bank -= v; co.cash += v; updateMissionHud(); facRender(); });
  el.querySelectorAll('[data-cashout]').forEach(b => b.onclick = () => { const v = Math.floor(co.cash); co.cash -= v; L.bank += v; updateMissionHud(); facRender(); });
  el.querySelectorAll('[data-hire]').forEach(b => b.onclick = () => { ECO.hire(co, b.dataset.hire, pick(NPC_NAMES)); facRender(); });
  el.querySelectorAll('[data-train]').forEach(b => b.onclick = () => say2(ECO.train(co, b.dataset.train)));
  el.querySelectorAll('[data-mach]').forEach(b => b.onclick = () => { const r = ECO.upgradeMachine(co); if (r.ok) toast('Machine ' + ECO.MACHINE_V[co.machine].v + ' installée · −' + r.cost + ' $', 'ok'); say2(r); });
  el.querySelectorAll('[data-pr]').forEach(b => b.onclick = () => { const [id, s] = b.dataset.pr.split('|'); say2(ECO.setGridPrice(co, id, ECO.salePrice(co, id) + (s === '+' ? 1 : -1) * ECO.itemPrice(id) * 0.05, GT.day)); });
  el.querySelectorAll('[data-lock]').forEach(b => b.onclick = () => { const r = ECO.lockGrid(co, GT.day); if (r.ok) toast('Grille de prix verrouillée jusqu’au jour ' + r.until + ' (lundi)', 'ok'); say2(r); });
  el.querySelectorAll('[data-fire]').forEach(b => b.onclick = () => { ECO.fire(co, b.dataset.fire); facRender(); });
  el.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { const [id, mode] = b.dataset.mode.split('|'); if (mode !== 'self' && wevOn('greve')) { banner('✊ Grève des transports : livraison PNJ indisponible', 1800); return; } const o = co.orders.find(x => x.id === id);
    const r = ECO.startDelivery(co, id, mode, { slots: 20, tripMin: tripMinutes(o), wait: Math.round(rr(30, 120)) }); if (!r.ok) return say2(r); FAC.deliv = null;
    if (mode === 'self') { const tr = companyTruck(); if (!tr) return banner('Il te faut un camion : concession (achat ou location) ou Pack Entrepreneur', 2000); const l = ECO.loadCargo(co, id); closeFactory(); const p = destPos(o); delivMarker(p); L.gps = p.clone(); L.gpsLabel = o.client; banner(l.ok ? '🚚 Camion chargé (' + l.n + ') sur la zone de chargement : conduis jusqu’à ' + o.client : l.why, 2600); }
    else { banner(mode === 'npc' ? '👷 Le chauffeur part livrer (' + r.trips + ' voyage' + (r.trips > 1 ? 's' : '') + ')' : '🏢 Mission publiée : un transporteur va l’accepter', 2000); facRender(); } });
  el.querySelectorAll('[data-buy]').forEach(b => b.onclick = () => { const [id, pnj] = b.dataset.buy.split('|'); const o = ECO.buyOffers().find(x => x.id === id && (x.pnj || '') === pnj); if (o && wevOn('rupture') && wevState().cur.items.includes(o.id)) { say2({ ok: false, why: '📉 Rupture de stock chez les PNJ : ' + ECO.itemName(o.id) + ' indisponible pendant l’événement' }); return; } say2(ECO.buy(co, o, FAC.qty, ecoState().pnj)); });
  el.querySelectorAll('[data-sell]').forEach(b => b.onclick = () => { const [id, d] = b.dataset.sell.split('|'); const r = ECO.sell(co, id, Math.min(FAC.qty, co.stockProd[id] || 0), d, GT.day); if (r.ok) banner('💰 +' + r.gain + ' $ (trésorerie)', 1200); say2(r); });
  el.querySelectorAll('[data-ord]').forEach(b => b.onclick = () => { const [id, a] = b.dataset.ord.split('|'); if (a === 'deliver') { FAC.deliv = FAC.deliv === id ? null : id; facRender(); } else { const r = ECO.orderAction(co, id, a); if (!checkRepLoss(co)) say2(r); } });
}
const playerId = () => (typeof sbUser !== 'undefined' && sbUser && sbUser.id) || 'local';
window.ECO = ECO; window.ecoState = ecoState;
function financeMenu() {
  const F = finInit(); const rows = [];
  rows.push({ sep: '📚 Formation trader' });
  rows.push({ t: F.course ? '✔ Formation suivie — relire' : '🎓 Suivre la formation — ' + FIN.course + ' $', fn: () => { if (!F.course) { if (!payMoney(FIN.course)) return; F.course = true; } financeCourse(); }, keep: true });
  rows.push({ sep: '🏢 Bureau' + (F.desk != null ? ' : n°' + (F.desk + 1) : '') });
  if (F.desk == null) rows.push({ t: '🔑 Louer un bureau — ' + FIN.rent + ' $ / semaine', dis: !F.course, fn: () => { if (!payMoney(FIN.rent)) return; F.desk = Math.floor(Math.random() * 4); L.finDeskDay = GT.day; banner('🔑 Bureau n°' + (F.desk + 1) + ' loué — va à l’ordinateur (cercle vert)', 2200); financeMenu(); }, keep: true });
  else rows.push({ t: '❌ Rendre le bureau', fn: () => { F.desk = null; financeMenu(); }, keep: true });
  rows.push({ sep: '💼 Compte Finance : ' + Math.round(F.cash) + ' $' });
  for (const v of [100, 500, 2000]) rows.push({ t: '⬅ Virer ' + v + ' $ depuis la banque', dis: L.bank < v, fn: () => { L.bank -= v; F.cash += v; updateMissionHud(); financeMenu(); }, keep: true });
  rows.push({ t: '➡ Retirer tous les gains vers la banque (' + Math.round(F.cash) + ' $)', dis: F.cash < 1, fn: () => { const v = Math.floor(F.cash); F.cash -= v; L.bank += v; updateMissionHud(); banner('🏦 +' + v + ' $ sur ton compte', 1600); financeMenu(); }, keep: true });
  openMenu('📈 Finance — accueil', rows, F.course ? (F.desk == null ? 'Loue un bureau pour accéder à la bourse.' : 'Ton bureau t’attend : ordinateur dans le cercle vert.') : 'La formation est obligatoire avant de louer un bureau.');
}
function financeCourse() {
  openMenu('🎓 Formation trader', [
    { sep: '1 · Le compte Finance' }, { t: 'Vire de l’argent de ta banque vers ton compte Finance au comptoir. Tu achètes avec ce compte et tu retires tes gains vers la banque.', dis: true },
    { sep: '2 · Acheter / vendre' }, { t: 'À l’ordinateur de ton bureau : choisis un actif, une quantité, puis Acheter. Tu possèdes des parts, sans stock réel. Vends quand le prix est plus haut que ton prix moyen = bénéfice.', dis: true },
    { sep: '3 · Taxe' }, { t: 'Chaque achat et chaque vente coûte ' + FIN.tax * 100 + ' % du montant.', dis: true },
    { sep: '4 · Séances' }, { t: '4 séances par jour : 06h–08h, 11h–13h, 16h–18h, 21h–23h. Hors séance, impossible d’acheter ou vendre. À la réouverture, le prix bouge selon les achats/ventes de la séance précédente (et les tiens).', dis: true },
    { sep: '5 · Risques' }, { t: 'Des événements imprévus font bondir ou chuter les prix (parfois −90 %). ▲ vert = hausse, ▼ rouge = baisse. Ne mets jamais tout sur un seul actif.', dis: true },
    { t: '← Retour à l’accueil', fn: () => financeMenu(), keep: true },
  ]);
}
function deskAction(i) {
  const F = finInit();
  if (!F.course) return banner('🎓 Formation requise : passe au comptoir', 1600);
  if (F.desk !== i) return banner(F.desk == null ? '🔑 Loue un bureau au comptoir' : 'Ce n’est pas ton bureau (le tien : n°' + (F.desk + 1) + ')', 1600);
  openBourse();
}
// ---- trading screen
const BOURSE = { open: false, sel: 'petrole', cat: 'Tous', qty: 1 };
function openBourse() { finInit(); BOURSE.open = true; UI.open = true; keys.clear(); if (document.pointerLockElement) document.exitPointerLock(); document.getElementById('bourse').style.display = 'flex'; bourseRender(); }
function closeBourse() { BOURSE.open = false; UI.open = false; document.getElementById('bourse').style.display = 'none'; }
function finTrade(id, n) {
  const F = L.fin, q = F.mk[id]; if (finSession() < 0) return banner('🔒 Bourse fermée', 1200);
  const h = F.hold[id] || (F.hold[id] = { n: 0, avg: 0 });
  if (n > 0) { const cost = q.p * n * (1 + FIN.tax); if (cost > F.cash) return banner('Solde Finance insuffisant', 1200); F.cash -= cost; h.avg = (h.avg * h.n + q.p * n) / (h.n + n); h.n += n; }
  else { n = Math.min(h.n, -n); if (!n) return; F.cash += q.p * n * (1 - FIN.tax); h.n -= n; if (!h.n) delete F.hold[id]; n = -n; }
  q.flow += n; bourseRender();
}
function spark(h, w, hgt, col) { if (h.length < 2) return ''; const mn = Math.min(...h), mx = Math.max(...h), d = mx - mn || 1; const pts = h.map((v, i) => (i / (h.length - 1) * w).toFixed(1) + ',' + (hgt - (v - mn) / d * (hgt - 4) - 2).toFixed(1)).join(' '); return '<svg viewBox="0 0 ' + w + ' ' + hgt + '" width="' + w + '" height="' + hgt + '"><polyline fill="none" stroke="' + col + '" stroke-width="2" points="' + pts + '"/></svg>'; }
function bourseRender() {
  const F = L.fin, el = document.getElementById('bourse'); if (!el || !F) return;
  const si = finSession(), open = si >= 0;
  const fmt = (v) => v >= 100 ? v.toFixed(0) : v.toFixed(2);
  let pv = 0, pnl = 0; for (const [id, h] of Object.entries(F.hold)) { pv += h.n * F.mk[id].p; pnl += h.n * (F.mk[id].p - h.avg); }
  const cats = ['Tous', ...new Set(FIN.ASSETS.map(a => a[2]))];
  let html = '<div class="bh"><b>📈 Bourse Cartoon</b><span class="' + (open ? 'up' : 'dn') + '">' + (open ? '● OUVERTE · fermeture ' + String(Math.floor(FIN.SESS[si][1] / 60)).padStart(2, '0') + ':00' : '● FERMÉE · ouverture ' + String(Math.floor(finNext() % 1440 / 60)).padStart(2, '0') + ':00') + '</span><span>' + hourStr() + '</span><button id="bxClose">✕</button></div>';
  html += '<div class="bs">💼 Compte Finance <b>' + Math.round(F.cash) + ' $</b> · Portefeuille <b>' + Math.round(pv) + ' $</b> · Gain/perte <b class="' + (pnl >= 0 ? 'up' : 'dn') + '">' + (pnl >= 0 ? '+' : '') + Math.round(pnl) + ' $</b></div>';
  html += '<div class="bc">' + cats.map(c => '<button data-cat="' + c + '" class="' + (BOURSE.cat === c ? 'on' : '') + '">' + c + '</button>').join('') + '</div><div class="bm"><div class="bl">';
  for (const [id, n, c] of FIN.ASSETS) { if (BOURSE.cat !== 'Tous' && BOURSE.cat !== c) continue; const q = F.mk[id], ch = (q.p / q.ref - 1) * 100, up = ch >= 0;
    html += '<button class="br' + (BOURSE.sel === id ? ' on' : '') + '" data-id="' + id + '"><span>' + n + (F.hold[id] ? ' · <i>' + F.hold[id].n + '</i>' : '') + '</span>' + spark(q.h.slice(-30), 70, 22, up ? '#16a34a' : '#dc2626') + '<b>' + fmt(q.p) + ' $</b><em class="' + (up ? 'up' : 'dn') + '">' + (up ? '▲ +' : '▼ ') + ch.toFixed(1) + ' %</em></button>'; }
  const q = F.mk[BOURSE.sel], a = ASSET(BOURSE.sel), h = F.hold[BOURSE.sel], ch = (q.p / q.ref - 1) * 100, up = ch >= 0;
  html += '</div><div class="bd"><b>' + a[1] + '</b> <small>' + a[2] + '</small><div class="bp">' + fmt(q.p) + ' $ <em class="' + (up ? 'up' : 'dn') + '">' + (up ? '▲ +' : '▼ ') + ch.toFixed(1) + ' %</em></div>' + spark(q.h, 300, 110, up ? '#16a34a' : '#dc2626');
  html += '<p class="bx">Séance précédente : ' + (q.buy || 0) + ' achats · ' + (q.sell || 0) + ' ventes<br>Tu possèdes : <b>' + (h ? h.n + '</b> (prix moyen ' + fmt(h.avg) + ' $ · ' + ((q.p - h.avg) * h.n >= 0 ? '+' : '') + Math.round((q.p - h.avg) * h.n) + ' $)' : '0</b>') + '</p>';
  html += '<div class="bq">' + [1, 10, 100, 1000].map(v => '<button data-q="' + v + '" class="' + (BOURSE.qty === v ? 'on' : '') + '">×' + v + '</button>').join('') + '</div>';
  html += '<div class="bt"><button id="bxBuy" ' + (open ? '' : 'disabled') + '>Acheter ' + BOURSE.qty + ' · ' + Math.round(q.p * BOURSE.qty * (1 + FIN.tax)) + ' $</button><button id="bxSell" ' + (open && h ? '' : 'disabled') + '>Vendre ' + Math.min(BOURSE.qty, h ? h.n : 0) + '</button></div><p class="bx">Taxe ' + FIN.tax * 100 + ' % sur chaque opération</p>';
  html += '<div class="bn">' + ((F.news || []).slice(0, 5).map(n => '<div>📰 ' + n + '</div>').join('') || '<div>Pas d’actualité</div>') + '</div></div></div>';
  el.innerHTML = html;
  el.querySelector('#bxClose').onclick = closeBourse;
  el.querySelectorAll('[data-cat]').forEach(b => b.onclick = () => { BOURSE.cat = b.dataset.cat; bourseRender(); });
  el.querySelectorAll('[data-id]').forEach(b => b.onclick = () => { BOURSE.sel = b.dataset.id; bourseRender(); });
  el.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { BOURSE.qty = +b.dataset.q; bourseRender(); });
  const bb = el.querySelector('#bxBuy'), bs = el.querySelector('#bxSell'); if (bb) bb.onclick = () => finTrade(BOURSE.sel, BOURSE.qty); if (bs) bs.onclick = () => finTrade(BOURSE.sel, -BOURSE.qty);
}
// separate contracts, taken out or cancelled online (phone → Internet): water for the bathroom, electricity + gas for the kitchen
const UTILS = { eau: { n: 'Eau', ic: '💧', p: 15 }, elec: { n: 'Électricité + gaz', ic: '⚡', p: 20 } };
function utilMigrate() { if (L.util) { L.eau = L.elec = true; L.util = false; } }
function utilToggle(k) { utilMigrate(); const u = UTILS[k];
  if (L[k]) { L[k] = false; phoneNotify('🌐 ' + u.n, 'Contrat résilié'); return; }
  if (L.home === null) { banner('Il faut un logement pour souscrire', 1500); return; }
  if (!payBill(u.p)) { banner('Paiement refusé', 1400); return; }
  L[k] = true; L[k + 'Day'] = GT.day; phoneNotify('🌐 ' + u.n, 'Contrat actif · ' + u.p + ' $ / semaine'); }
const INSURANCE = { basique: { n: 'Formule Tiers', p: 10, c: 0.3 }, confort: { n: 'Formule Confort', p: 20, c: 0.6 }, premium: { n: 'Tous risques', p: 35, c: 0.9 } };
function repairPrice(base) { const c = L.ins ? INSURANCE[L.ins].c : 0; return Math.max(1, Math.round(base * (1 - c))); }
// training: temporary boost, NOT cumulative: health can go up to 120 for 6 game hours after a session (another session only refreshes it)
function hpMax() { return L.boostUntil && gameNow() < L.boostUntil ? 120 : 100; }

// ---- temp agency offers
const OFFERS = [['bureaux', 'Saisie de dossiers', 15, 55], ['bureaux', 'Standard téléphonique', 12, 42], ['banque', 'Classement d’archives', 12, 45], ['banque', 'Comptage de caisse', 14, 60], ['supermarche', 'Mise en rayon', 15, 50], ['supermarche', 'Inventaire des stocks', 18, 62], ['mairie', 'Accueil du public', 12, 45], ['mairie', 'Tri du courrier', 10, 35], ['meubles', 'Montage de meubles', 18, 65], ['meubles', 'Déchargement de livraison', 16, 58], ['pharmacie', 'Inventaire', 12, 40], ['pharmacie', 'Préparation de commandes', 14, 48], ['hotel', 'Ménage des chambres', 16, 52], ['hotel', 'Réception de nuit', 20, 70], ['police', 'Saisie de rapports', 14, 50], ['cafe', 'Service en salle', 15, 46]];
function newOffer() {
  L.offers = (L.offers || []).filter(o => !o.done).slice(-3);
  const [svc, label, sec0, pay0] = pick(OFFERS), k = rr(0.7, 1.4), sec = Math.round(sec0 * k), payN = Math.round(pay0 * k * rr(0.9, 1.15)); // length and pay vary from one offer to the next
  const d = doors.filter(x => x.service === svc).sort((a, b) => Math.hypot(a.x - player.pos.x, a.z - player.pos.z) - Math.hypot(b.x - player.pos.x, b.z - player.pos.z))[0]; if (!d) return;
  const o = { id: Date.now() % 100000, svc, label, sec, pay: payN, door: d.id };
  L.offers.push(o); phoneNotify('👔 Intérim', label + ' — ' + payN + ' $ (appli Missions)');
}
function acceptOffer(o) { L.itask = o; const d = doors[o.door]; L.gps = new THREE.Vector3(d.x, 0, d.z); L.gpsLabel = o.label; phoneNotify('👔 Intérim', 'Mission acceptée : va au guichet, le GPS te guide'); }
function offerRows() {
  const r = [];
  if (L.itask) r.push({ sep: 'En cours : ' + L.itask.label + ' (' + L.itask.pay + ' $) — présente-toi au guichet' });
  for (const o of (L.offers || []).filter(o => o !== L.itask && !o.done)) r.push({ t: o.label + ' — ' + o.pay + ' $ · ' + o.sec + ' s', fn: () => acceptOffer(o) });
  if (!r.length) r.push({ sep: 'Pas d’offre pour l’instant (une nouvelle toutes les ~90 s)' });
  return r;
}

// ---- dealership catalogue: image rendered from the model + specs
const DEALER = [
  ['C_Thunderball', 'Thunderball', 700, 'Berline sportive, la plus rapide du catalogue.', 180, 8.5, 4, 380],
  ['C_car3', 'Classique V3 (familiale)', 380, 'Familiale confortable et polyvalente.', 130, 6.4, 5, 480],
  ['C_Galacci', 'Galacci', 520, 'Compacte élégante pour la ville.', 120, 6.0, 4, 300],
  ['C_Rammer', 'Rammer', 480, 'Robuste et facile à garer.', 110, 7.2, 5, 420],
  ['C_Mascuilo', 'Mascuilo (scooter)', 250, 'Scooter économique, se faufile partout.', 15, 2.4, 2, 30],
  ['C_Femintine', 'Femintine (scooter)', 250, 'Scooter urbain au look rétro.', 15, 2.4, 2, 30],
  ['C_car3', 'Classique V3', 380, 'Petite citadine increvable.', 90, 5.5, 4, 260],
  ['SportCar_1', 'Voiture de sport', 600, 'Deux portes, beaucoup de chevaux.', 210, 9.8, 2, 180],
  ['SportCar_7', 'Sportive rouge', 650, 'Coupé sport au freinage précis.', 230, 10.2, 2, 160],
  ['PickUp_2', 'Pick-up', 450, 'Benne pour transporter du matériel.', 150, 9.5, 3, 900],
];
const thumbs = {};
let thumbR = null;
function carThumb(name) {
  if (thumbs[name]) return thumbs[name];
  try {
    if (!thumbR) { thumbR = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); thumbR.setSize(220, 140); thumbR.outputColorSpace = THREE.SRGBColorSpace; }
    const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(0xffffff, 0x667788, 2.2)); const dl = new THREE.DirectionalLight(0xffffff, 2); dl.position.set(3, 5, 4); sc.add(dl);
    const o = makeObject(name); sc.add(o); const bb = new THREE.Box3().setFromObject(o), c = bb.getCenter(new THREE.Vector3()), s = bb.getSize(new THREE.Vector3()).length();
    const cm = new THREE.PerspectiveCamera(30, 220 / 140, 0.1, 100); cm.position.set(c.x - s * 1.1, c.y + s * 0.55, c.z - s * 1.2); cm.lookAt(c);
    thumbR.render(sc, cm); thumbs[name] = thumbR.domElement.toDataURL();
  } catch (e) { thumbs[name] = ''; }
  return thumbs[name];
}
function dealerUI(d) {
  UI.open = true; keys.clear(); if (document.pointerLockElement) document.exitPointerLock();
  const m = document.getElementById('menu'); m.style.display = 'flex'; m.innerHTML = ''; m._refresh = null;
  const h = document.createElement('div'); h.className = 'mh'; h.innerHTML = '<b>🚗 Concession — véhicules disponibles</b><span>💵 ' + M.money + ' $ · 🏦 ' + L.bank + ' $</span>'; m.append(h);
  if (!L.permis) { const p = document.createElement('p'); p.textContent = 'Il te faut le permis de conduire (mairie) pour acheter.'; m.append(p); }
  const grid = document.createElement('div'); grid.className = 'dgrid'; m.append(grid);
  for (const v of DEALER.filter(v => proto[v[0]] && !/^C_(Thunderball|Neptune|Galacci|Rammer)$/.test(v[0]))) {
    const [model, n, price, desc, ch, conso, seats, trunk] = v;
    const c = document.createElement('div'); c.className = 'dcar';
    c.innerHTML = '<img src="' + carThumb(model) + '"><b></b><p></p><ul><li>⚡ Puissance : ' + ch + ' ch</li><li>⛽ Consommation : ' + conso + ' L/100 km</li><li>💺 Places : ' + seats + '</li><li>🧳 Coffre : ' + trunk + ' L</li></ul>';
    c.querySelector('b').textContent = n + ' — ' + price + ' $'; c.querySelector('p').textContent = desc;
    const btn = document.createElement('button'); btn.textContent = 'Choisir'; btn.disabled = !L.permis;
    btn.onclick = () => { btn.textContent = 'Confirmer l’achat (' + price + ' $)'; btn.onclick = () => { if (!payMoney(price)) return; buyDealerCar(d, v); closeMenu(); }; };
    c.append(btn); grid.append(c);
  }
  const cl = document.createElement('button'); cl.className = 'mc'; cl.textContent = 'Fermer (Échap)'; cl.onclick = closeMenu; m.append(cl);
}
function buyDealerCar(d, v) {
  const [model, n, , , ch] = v; const o = makeObject(model);
  o.position.set(d.x + d.out[0] * 3 + d.out[1] * 5, SW + 0.24, d.z + d.out[1] * 3 + d.out[0] * 5); o.rotation.y = Math.atan2(d.out[1], -d.out[0]); scene.add(o);
  const car = { obj: o, speed: 0, owned: true, fuel: 100, hp: 100, name: n, power: ch }; parkedPlayerCars.push(car); L.owned.push(car);
  banner('🚗 ' + n + ' achetée, garée devant la concession', 2000); phoneNotify('🚗 Concession', n + ' achetée');
}

// ---- restaurant: tables (sit + order) and counter (takeaway + food delivery job)
const RESTO_DISHES = ['plat', 'pates_bolo', 'sandwich', 'salade_comp', 'soupe', 'omelette', 'dessert', 'smoothie', 'biere', 'cafe'];
function tableUI(seat) {
  L.sitting = seat; player.pos.set(seat.x, 0, seat.z); player.heading = seat.rot;
  const q = {};
  const draw = () => {
    UI.open = true; keys.clear();
    const m = document.getElementById('menu'); m.style.display = 'flex'; m.innerHTML = ''; m._refresh = null;
    const h = document.createElement('div'); h.className = 'mh'; h.innerHTML = '<b>🍽️ Menu du restaurant</b><span>💵 ' + M.money + ' $</span>'; m.append(h);
    const list = document.createElement('div'); list.className = 'ml'; m.append(list);
    let tot = 0;
    for (const id of RESTO_DISHES) { const it = ITEMS[id]; if (!it) continue; const n = q[id] || 0; tot += n * it.p;
      const row = document.createElement('div'); row.className = 'qrow dish';
      const th = itemThumb(id), pic = document.createElement('div'); pic.className = 'dpic'; pic.innerHTML = th ? '<img src="' + th + '">' : '<i>' + (ITEM_EMOJI[id] || '🍽️') + '</i>'; row.append(pic);
      const lab = document.createElement('span'); lab.innerHTML = '<strong>' + it.n + '</strong><small>' + [it.eat && ('🍔 +' + it.eat), it.drink && ('💧 +' + it.drink), it.sleep && ('😴 +' + it.sleep)].filter(Boolean).join(' · ') + '</small><em>' + it.p + ' $</em>'; row.append(lab);
      const minus = document.createElement('button'); minus.textContent = '−'; minus.disabled = !n; minus.onclick = () => { q[id] = n - 1; draw(); };
      const qty = document.createElement('b'); qty.textContent = n;
      const plus = document.createElement('button'); plus.textContent = '+'; plus.onclick = () => { q[id] = n + 1; draw(); };
      row.append(minus, qty, plus); list.append(row); }
    const go = document.createElement('button'); go.className = 'mc'; go.textContent = tot ? '🍴 Commander et manger — ' + tot + ' $' : 'Choisis des plats';
    go.disabled = !tot; go.onclick = () => { if (!payMoney(tot)) return; for (const [id, n] of Object.entries(q)) for (let k = 0; k < n; k++) consume(id); banner('😋 Bon appétit ! (−' + tot + ' $)', 1600); toast('Commande validée : ' + Object.entries(q).filter(e => e[1]).map(([id, n]) => n + '× ' + ITEMS[id].n).join(', ') + ' · −' + tot + ' $', 'ok', 3200); closeMenu(); };
    const cl = document.createElement('button'); cl.className = 'mc'; cl.textContent = 'Se lever'; cl.onclick = () => { closeMenu(); L.sitting = null; };
    m.append(go, cl);
  };
  draw();
}
function consume(id) {
  const it = ITEMS[id], n = L.needs; if (!it) return;
  if (it.eat) n.faim = Math.min(100, n.faim + it.eat); if (it.drink) n.soif = Math.min(100, n.soif + it.drink); if (it.sleep) n.sommeil = Math.min(100, n.sommeil + it.sleep);
}
function restoCounterMenu() {
  openMenu('🍕 Comptoir du restaurant', [
    { sep: 'À emporter (dans ton inventaire)' },
    ...['plat', 'pates_bolo', 'sandwich', 'dessert', 'smoothie'].filter(id => ITEMS[id]).map(id => ({ t: ITEMS[id].n + ' — ' + ITEMS[id].p + ' $', fn: () => { if (payMoney(ITEMS[id].p)) { give(id); banner('À emporter : ' + ITEMS[id].n + ' (dans ton inventaire)', 1200); } } })),
    { sep: 'Travail' },
    { t: J.task && J.task.food ? '🛵 Tournée en cours…' : '🛵 Devenir livreur : livrer 3 repas à domicile', dis: !!(J.task && J.task.food), fn: () => { closeMenu(); startFoodRun(); }, keep: false },
  ]);
}
function startFoodRun() {
  if (J.task) clearTask();
  J.job = 'livreur';
  const list = doors.filter(d => d.type === 'appart' && !d.unit).sort(() => rnd() - 0.5).slice(0, 3);
  const mks = list.map(d => { const m = makeMarker(0xff7043, 20); m.position.set(d.x, SW, d.z); return m; });
  J.task = { type: 'deliver', food: true, stage: 'go', list, mks, t: 0, limit: 600, goal: 'Livre les repas : ' + list.length + ' clients' };
  updateJobHud(); banner('🛵 3 repas à livrer : suis le GPS', 2000);
}

// ---- gym / sport: basketball hoops of the city pack (no gym machines in the packs)
const hoops = [];
function hoopNear() { if (player.inCar || inside) return null; return hoops.find(h => Math.hypot(h.x - player.pos.x, h.z - player.pos.z) < 3) || null; }
function gymMenu(title) {
  const active = L.gymUntil && gameNow() < L.gymUntil;
  openMenu(title || '🏀 Terrain de sport', [
    { sep: active ? 'Abonnement actif : santé max 120 %' : 'Pas d’abonnement' },
    { t: '🏋️ S’entraîner 10 s', fn: () => { closeMenu(); work(10, 0, 'Entraînement'); setTimeout(() => { L.boostUntil = gameNow() + 6 * 60; L.needs.sante = Math.min(hpMax(), L.needs.sante + 25); L.needs.sommeil = Math.max(0, L.needs.sommeil - 10); L.needs.hygiene = Math.max(0, L.needs.hygiene - 20); banner('💪 Entraînement terminé', 1400); }, 10500); }, keep: false },
    { t: '🎟️ Abonnement hebdomadaire — 15 $', dis: active, fn: () => { if (payMoney(15)) { L.gymUntil = gameNow() + 7 * 1440; phoneNotify('🏀 Sport', 'Abonnement actif 7 jours : santé max +20 %'); } } },
  ]);
}

// ---- counters: one entry point per building type
function counterMenu(door) {
  const k = door.service || door.type;
  if (k === 'concession') return VCAT.length ? dealerUI2(door) : dealerUI(door);
  if (k === 'hotel') return hotelMenu(door);
  if (k === 'finance') return financeMenu();
  if (k === 'resto') return restoCounterMenu();
  if (k === 'emploi') return openMenu('👔 Agence d’intérim', [
    { t: L.interim ? '✔ Inscrit à l’agence' : '📝 S’inscrire (gratuit)', dis: L.interim, fn: () => { L.interim = true; L.offerT = 3; phoneNotify('👔 Intérim', 'Inscription validée : les offres arrivent sur ton téléphone'); } },
    ...(L.interim ? offerRows() : []),
    { sep: 'Métiers de la ville' },
    ...Object.entries(JOBS).map(([j, def]) => { const s = jobSpots.find(s => s.def.job === j); return { t: def.icon + ' ' + def.label + ' — GPS', fn: () => { if (s) { L.gps = s.pos.clone(); L.gpsLabel = def.label; } }, keep: false }; }),
  ], 'Inscris-toi pour recevoir des missions sur ton téléphone (appli Missions).');
  if (k === 'mairie') return openMenu('🏛️ Mairie — accueil', [
    { sep: 'Eau et électricité : contrats à souscrire ou résilier sur ton téléphone (Internet)' },
    { t: myCompany() ? '🏭 Mon entreprise : ' + myCompany().name : '🏭 Créer mon entreprise', fn: () => { closeMenu(); FAC.mairie = true; FAC.cs = { step: 1 }; openFactory(); }, keep: false }, ...packMairieRows(),
    { t: L.permis ? '🪪 Permis de conduire ✔' : '🪪 Permis de conduire — 100 $', dis: L.permis, fn: () => { if (payMoney(100)) { L.permis = true; banner('Permis obtenu', 1200); } } },
    { t: '🤝 Aide sociale (+50 $ si moins de 20 $)', dis: M.money + L.bank >= 20 || performance.now() - (L.aide || -1e9) < 300000, fn: () => { M.money += 50; L.aide = performance.now(); updateMissionHud(); } },
  ], 'Sans contrat d’eau pas de douche, sans électricité pas de cuisine chez toi.');
  if (k === 'banque') {
    const r = [{ sep: '🏦 Solde : ' + L.bank + ' $ · 💵 Liquide : ' + M.money + ' $' + (L.loan ? ' · Prêt restant : ' + L.loan + ' $' : '') }];
    for (const v of [20, 100, 500]) r.push({ t: 'Déposer ' + v + ' $', dis: M.money < v, fn: () => { M.money -= v; L.bank += v; updateMissionHud(); } });
    for (const v of [20, 100, 500]) r.push({ t: 'Retirer ' + v + ' $', dis: L.bank < v, fn: () => { L.bank -= v; M.money += v; updateMissionHud(); } });
    r.push({ sep: '💳 Prêts' + (myLoans().some(l => !l.done) ? ' · en cours : ' + myLoans().filter(l => !l.done).length : '') }, { t: '💳 Prêts : mes dettes et prêts disponibles', fn: () => { closeMenu(); openLoans(); }, keep: false });
    if (L.loan) r.push({ t: 'Rembourser le prêt maintenant (' + L.loan + ' $)', fn: () => { if (payMoney(L.loan)) { L.loan = 0; phoneNotify('🏦 Banque', 'Prêt soldé'); } } });
    return openMenu('🏦 Banque — guichet', r);
  }
  if (k === 'assurance') return openMenu('🛡️ Assurance auto', [
    { sep: L.ins ? 'Contrat : ' + INSURANCE[L.ins].n + ' (rembourse ' + INSURANCE[L.ins].c * 100 + ' % des réparations)' : 'Aucun contrat' },
    ...Object.entries(INSURANCE).map(([id, f]) => ({ t: f.n + ' — ' + f.p + ' $ / semaine · rembourse ' + f.c * 100 + ' %', dis: L.ins === id, fn: () => { if (payMoney(f.p)) { L.ins = id; L.insDay = GT.day; phoneNotify('🛡️ Assurance', f.n + ' souscrite'); } } })),
    { t: 'Résilier', dis: !L.ins, fn: () => { L.ins = null; } },
  ], 'Les réparations au garage et via l’appli Réparateur sont remboursées selon la formule.');
  if (k === 'police') return openMenu('🚓 Commissariat — accueil', [
    { sep: 'Amendes impayées : ' + L.fines + ' $' + (L.fines >= FINE_LIMIT ? ' — au-delà de ' + FINE_LIMIT + ' $, retenue automatique sur tes salaires' : '') },
    { t: 'Payer mes amendes', dis: !L.fines, fn: () => { if (payMoney(L.fines)) { L.fines = 0; banner('Amendes payées', 1200); } } },
    ...impoundRows(door),
  ]);
  if (!door.service && door.type === 'jouets') return gymMenu('🏋️ Salle de sport — accueil');
  if (!door.service) { if (k === 'epicerie') return serviceMenu({ ...door, service: 'supermarche' }); return openMenu('🧸 Caisse', [{ sep: 'Les articles se prennent directement sur les étagères (E) et sont payés à ce moment-là.' }]); }
  return serviceMenu(door);
}
const FINE_LIMIT = 150;
// salary garnishment: called from pay()
function garnish(n) {
  if (L.fines < FINE_LIMIT || n <= 0) return n;
  const cut = Math.min(L.fines, Math.ceil(n / 2)); L.fines -= cut; phoneNotify('🚓 Police', 'Retenue sur salaire : ' + cut + ' $ (amendes)'); return n - cut;
}

// ---- café / restaurant terraces (city pack Table_1_A, Chair_1_A, Parasol_1_A) with seated customers
const sitters = [];
function buildTerrace(d) {
  if (!proto.Table_1_A || !proto.Chair_1_A) return;
  const ox = d.out[0], oz = d.out[1], tx = -oz, tz = ox; // out = toward street, t = along facade
  const fx = d.x - ox * 0.7, fz = d.z - oz * 0.7; // facade point
  const models = Object.keys(skinned);
  for (const lat of [-3.2, 3.2, -6.0]) {
    const x = fx + ox * 1.9 + tx * lat, z = fz + oz * 1.9 + tz * lat;
    if (propCols.some(c => Math.hypot((c[0] + c[2]) / 2 - x, (c[1] + c[3]) / 2 - z) < 1.9) || parkedSpots.some(p => { const rx = p.x - x, rz = p.z - z; return Math.abs(rx * tx + rz * tz) < 4 && Math.abs(rx * ox + rz * oz) < 4.5; }) || busStops.some(b => Math.hypot(b.x - x, b.z - z) < 4) || doors.some(o => o !== d && Math.hypot(o.x - x, o.z - z) < 2.5)) continue;
    put('Table_1_A', x, SW, z, 0); propCols.push([x - 0.6, z - 0.6, x + 0.6, z + 0.6]); addCol(x - 0.6, z - 0.6, x + 0.6, z + 0.6, 0);
    if (proto.Parasol_1_A) put('Parasol_1_A', x, SW + 0.86, z, 0, 1.2);
    for (const side of [-1, 1]) {
      const cx = x + tx * side * 0.95, cz = z + tz * side * 0.95, face = Math.atan2(x - cx, z - cz);
      put('Chair_1_A', cx, SW, cz, face);
      if (models.length && chance(0.85)) { const ch = makeChar(pick(models)); play(ch, chance(0.5) ? 'Idle_A-loop' : 'Idle_B-loop'); ch.o.position.set(cx, SW + TERR.y, cz); ch.o.rotation.y = face; sitters.push(ch); }
    }
  }
}
const TERR = { y: 0.0 };

// ---- rolling wheels: angle follows the distance driven
function spinWheels(obj, v, dt) { const w = obj && obj.userData.wheels; if (!w) return; for (const x of w) x.pv.rotation.x -= v * dt / x.r; }
function updateWheels(dt) {
  for (const c of cars) spinWheels(c.obj, c.v || 0, dt);
  if (typeof buses !== 'undefined') for (const b of buses) spinWheels(b.obj, b.v || b.speed || 0, dt);
  if (player.inCar) spinWheels(player.inCar.obj, player.inCar.speed || 0, dt);
  if (typeof stationVisitors !== 'undefined') for (const s of stationVisitors) if (s.obj) spinWheels(s.obj, s.v || 0, dt);
}

// ---- NPC activities: indoor actors walk between activity points (sit / use / look), outdoor errands, benches, night
const actors = [];
function roomActor(points, room = curRoom) {
  const names = Object.keys(skinned); if (!names.length || points.length < 2) return;
  const ch = makeChar(pick(names.filter(m => (room && room.door && room.door.service === 'police') || !/^(PoliceMan|Mayor)/.test(m)))); const a = { ch, room, points, i: Math.floor(rnd() * points.length), state: 'do', t: rr(2, 8) };
  const p = points[a.i]; ch.o.position.set(room.ox + p.x, 0, room.oz + p.z); ch.o.rotation.y = p.face; play(ch, p.clip || 'Idle_A-loop');
  room.group.add(ch.o); room.npcs.push(ch); actors.push(a);
}
function updateActors(dt) {
  for (const a of actors) {
    if (!inside || inside.room !== a.room) continue;
    const o = a.ch.o; o.visible = !(inside.door.unit && !inside.door.npc);
    if (a.state === 'do') { a.t -= dt; if (a.points[a.i].sit) seatPose(a.ch); if (a.t <= 0) { a.i = (a.i + 1 + Math.floor(rnd() * (a.points.length - 1))) % a.points.length; a.state = 'go'; play(a.ch, 'Walk_A-loop'); } continue; }
    const p = a.points[a.i], tx = a.room.ox + p.x, tz = a.room.oz + p.z, dx = tx - o.position.x, dz = tz - o.position.z, d = Math.hypot(dx, dz);
    if (d < 0.08) { a.state = 'do'; a.t = rr(6, 14); o.rotation.y = p.face; play(a.ch, p.clip || 'Idle_A-loop'); continue; }
    const s = Math.min(d, 1.3 * dt); o.position.x += dx / d * s; o.position.z += dz / d * s; o.rotation.y = Math.atan2(dx, dz);
  }
}
const APPART_POINTS = [
  { x: 2.6, z: 5.75, face: 0, sit: true }, { x: 8.5, z: 1.25, face: Math.PI, clip: 'Idle_B-loop' }, { x: 9.65, z: 2.2, face: 0, sit: true },
  { x: 8.4, z: 8.15, face: Math.PI, sit: true }, { x: 2.0, z: 3.0, face: Math.PI, clip: 'LookingAround-loop' }, { x: 11.0, z: 8.3, face: Math.PI / 2 }, { x: 0.9, z: 7.6, face: -Math.PI / 2, clip: 'Idle_B-loop' },
];
function hallPoints(n, room) { const hb = room && room.hallBox || [4.2, 10.8, 7.4, 8.8]; const r = []; for (let k = 0; k < n; k++) r.push({ x: rr(hb[0], hb[1]), z: rr(hb[2], hb[3]), face: rr(-3, 3), clip: pick(['Idle_A-loop', 'LookingAround-loop', 'Idle_B-loop']) }); return r; }
// outdoor: errands into shops, benches, fewer people at night
const benchSpots = [];
function updatePedLife(dt) {
  const night = GT.min < 6 * 60 || GT.min > 22 * 60;
  for (const p of peds) {
    p.lt = (p.lt ?? rr(0, 20)) - dt;
    if (p.away) { if (p.lt <= 0 && !(night && p.nightHome)) { p.away = false; p.o.visible = true; pedAttach(p); p.walking = true; play(p, pick(['Walk_A-loop', 'Walk_B-loop'])); } continue; }
    if (p.benched) { seatPose(p); if (p.lt <= 0) { p.benched = false; standPose(p); p.o.position.x += Math.sin(p.o.rotation.y) * 0.8; p.o.position.z += Math.cos(p.o.rotation.y) * 0.8; p.walking = true; play(p, 'Walk_A-loop'); } continue; }
    if (night && p.nightHome === undefined) p.nightHome = chance(0.6);
    if (!night) p.nightHome = undefined;
    if (p.lt > 0) continue;
    p.lt = rr(8, 25);
    const x = p.o.position.x, z = p.o.position.z;
    if (night && p.nightHome) { p.away = true; p.o.visible = false; pedAttach(p); p.lt = 30; continue; }
    const d = doors.find(d => (d.service || d.type === 'resto') && Math.hypot(d.x - x, d.z - z) < 6);
    if (d && chance(0.5)) { p.away = true; p.o.visible = false; pedAttach(p); p.lt = rr(15, 45); continue; } // goes into the shop
    const b = benchSpots.find(b => !b.used && Math.hypot(b.x - x, b.z - z) < 8);
    if (b && chance(0.6)) { b.used = true; p.benched = true; p.walking = false; p.o.position.set(b.x, SW + sitDrop(p, b.y || 0.45), b.z); p.o.rotation.y = b.rot; play(p, 'Idle_A-loop'); p.lt = rr(20, 60); setTimeout(() => b.used = false, p.lt * 1000); continue; }
    if (!p.walking) { p.walking = true; play(p, pick(['Walk_A-loop', 'Walk_B-loop', 'Walk_C-loop'])); }
  }
}
// ================================================================ PLAN-BASED INTERIORS (hospital, dealership, company, flat, police, town hall)
// extra packs: AR Hospital Assets (H_*) and Tiny Treats House Plants (P_*), loaded with the interiors
const X2_HOSP = ['bed_1', 'bed_2', 'bed_4', 'cupboard_bottom', 'cupboard_top', 'machine_1', 'machine_2', 'overhead_light', 'tray_1'];
const X2_PLANTS = ['monstera', 'pothos', 'sansevieria', 'yucca', 'zzplant'].flatMap(p => ['large', 'medium', 'small'].map(s => p + '_plant_' + s + '_potted'));
async function loadX2() {
  const loader = new GLTFLoader();
  const one = async (url, name, scale, targetH) => {
    try {
      const g = await loader.loadAsync(BASE + url);
      const root = new THREE.Group(); root.add(g.scene); root.updateMatrixWorld(true);
      let k = scale;
      if (targetH) { const b = new THREE.Box3().setFromObject(root); k = targetH / Math.max(0.01, b.max.y - b.min.y); }
      root.scale.setScalar(k); root.updateMatrixWorld(true);
      const parts = [];
      root.traverse(o => { if (!o.isMesh) return; const mats = Array.isArray(o.material) ? o.material : [o.material]; parts.push({ geo: o.geometry, mat: mats[0], mtx: o.matrixWorld.clone() }); });
      proto[name] = { parts: mergeParts(parts), bb: new THREE.Box3().setFromObject(root) };
    } catch (e) { console.warn('x2 missing', url); }
  };
  await Promise.all([
    ...X2_HOSP.map(n => one('x2/hosp/' + n + '.glb', 'H_' + n, 1.45)),
    ...X2_PLANTS.map(n => one('x2/plants/' + n + '.gltf', 'P_' + n, 1, /large/.test(n) ? 1.35 : /medium/.test(n) ? 0.95 : 0.55)),
  ]);
}
const PLANT = (size, x, z) => iput(pickExisting(X2_PLANTS.filter(n => n.includes('_' + size + '_')).map(n => 'P_' + n)) || pickExisting(['I_Flower_01', 'I_Flower_03', 'I_Flower_05']), x, z, rr(0, 6));
function labelAt(text, x, z, rot = 0) { const s = textPlaque(text, '#1d4ed8', 1.4); s.position.set(curRoom.ox + x, 2.25, curRoom.oz + z); s.rotation.y = rot; curRoom.group.add(s); }
const H = (n, x, z, rot = 0, y = 0, col = true) => iput('H_' + n, x, z, rot, y, col);
// 17.5 x 15 m plan: hall in the middle, rooms on the back row and on both sides
function planShell(floor, wall, D = 6, W = 7) {
  curRoom.wallName = wall || pickExisting(IW);
  shell(W, D, floor || pickExisting(['I_Floor_08', 'I_Floor_12', 'I_Floor_03']), curRoom.wallName, Math.floor(W / 2));
  curRoom.hallBox = [6.2, 11.3, 9.4, D * 2.5 - 2.2];
}
function waitingArea(z = 11.6) {
  const sofa = pickExisting(['I_Sofa_01', 'I_Sofa_03', 'I_Sofa_07']), sofa2 = pickExisting(['I_Sofa_02', 'I_Sofa_04']) || sofa;
  iput(sofa, 6.6, z, Math.PI / 2); iput(sofa2, 10.9, z, -Math.PI / 2); iput('I_RoomTable_01', 8.75, z);
  PLANT('large', 5.6, 13.9); PLANT('large', 11.9, 13.9); PLANT('medium', 5.6, 5.6); PLANT('medium', 11.9, 5.6);
}

// ---- HOSPITAL (plan: Urgences, Service de soins, Consultation / Radiologie, Laboratoire / Bureau médical, Administration)
function buildHospital() {
  planShell('I_Floor_03', 'I_Wall_01');
  partition('x', 5, 0, 7, [1, 3, 5]); partition('z', 5, 0, 2, []); partition('z', 12.5, 0, 2, []);
  partition('z', 5, 2, 6, [2, 4]); partition('x', 10, 0, 2, []);
  partition('z', 12.5, 2, 6, [2, 4]); partition('x', 10, 5, 7, []);
  // urgences
  labelAt('🚑 Urgences', 2.5, 0.3); H('bed_4', 1.4, 2.2, 0); H('machine_1', 0.5, 0.6, 0); H('cupboard_bottom', 3.7, 0.25, 0); H('cupboard_top', 3.7, 0.25, 0, 1.55, false); H('tray_1', 2.8, 3.2, 0); roomNPC(2.6, 2.4, 'Idle_B-loop', -Math.PI / 2);
  // service de soins
  labelAt('Service de soins', 8.75, 0.3); for (const x of [6.2, 8.75, 11.3]) { H('bed_1', x, 1.5, 0); H('machine_2', x + 0.95, 0.5, 0); }
  roomNPC(10.0, 3.4, 'Idle_A-loop', Math.PI);
  // consultation
  labelAt('Consultation', 15, 0.3); H('bed_2', 16.6, 1.8, 0); OFFICE(14.2, 2.2); H('cupboard_bottom', 16.6, 4.4, Math.PI); roomNPC(14.2, 3.0, 'Idle_B-loop', Math.PI);
  // radiologie (no scanner in the packs: machines + exam table)
  labelAt('Radiologie', 2.5, 5.3); H('bed_2', 1.6, 7.4, Math.PI / 2); H('machine_2', 0.5, 6.0, 0); H('machine_1', 0.5, 9.0, Math.PI / 2); OFFICE(3.6, 8.9, Math.PI);
  // laboratoire
  labelAt('Laboratoire', 2.5, 10.3); for (const z of [11.1, 12.6, 14.1]) { H('cupboard_bottom', 0.05, z, Math.PI / 2); H('cupboard_top', 0.05, z, Math.PI / 2, 1.55, false); }
  H('tray_1', 2.8, 12.4, 0); H('machine_1', 3.8, 14.4, Math.PI); roomNPC(2.0, 12.6, 'Idle_B-loop', -Math.PI / 2);
  // bureau médical
  labelAt('Bureau médical', 15, 5.3); OFFICE(15.0, 6.8); iput('I_Library', 17.3, 8.6, -Math.PI / 2); PLANT('medium', 13.1, 9.4); roomNPC(15.0, 7.6, 'Idle_A-loop', Math.PI);
  // administration
  labelAt('Administration', 15, 10.3); OFFICE(14.1, 11.8); OFFICE(16.2, 11.8); iput('I_Library', 17.3, 14.0, -Math.PI / 2); PLANT('small', 13.1, 14.4);
  // hall: reception + waiting room
  counter(8.75, 6.6, 3); roomNPC(8.15, 5.95, 'Idle_A-loop', 0); roomNPC(9.35, 5.95, 'Idle_A-loop', 0); waitingArea();
  labelAt('➕ Accueil', 8.75, 5.3);
  curRoom.lift = null;
}

// ---- CAR DEALERSHIP (plan: Vente, Financement, Direction, Atelier + showroom with cars and lounge)
function buildConcession() {
  // big showroom: 22.5 x 25 m, offices at the back, 8 vehicles of different kinds on the floor, lounge in the middle
  planShell('I_Floor_12', 'I_Wall_02', 10, 9);
  partition('x', 5, 0, 2, [1]); partition('z', 5, 0, 2, []); partition('x', 5, 7, 9, [7]); partition('z', 17.5, 0, 2, []);
  labelAt('Vente', 2.5, 0.3); OFFICE(2.5, 2.0); iput('I_Library', 0.3, 2.4, Math.PI / 2); roomNPC(2.5, 2.8, 'Idle_B-loop', Math.PI);
  labelAt('Direction / Financement', 20, 0.3); OFFICE(20.0, 2.0); iput('I_Library', 22.2, 2.4, -Math.PI / 2); PLANT('medium', 18.2, 0.6); roomNPC(20.0, 2.8, 'Idle_B-loop', Math.PI);
  labelAt('🚗 Concession', 11.25, 0.3); counter(11.25, 2.6, 3); roomNPC(11.25, 1.9, 'Idle_A-loop', 0);
  const R0 = curRoom, pick3 = (cat, n, biz) => { const L2 = VCAT.filter(v => v.cat === cat && (biz || !v.business)).sort((a, b) => a.price - b.price); return Array.from({ length: Math.min(n, L2.length) }, (_, k) => L2[Math.floor((k + 0.5) * L2.length / n)]); };
  const picks = [...pick3('car', 3), ...pick3('race', 2), ...pick3('bike', 2), ...pick3('emergency', 1, true)];
  const spots = [[3.4, 8.5, 0.7], [3.4, 14.0, 0.7], [3.4, 19.5, 0.7], [18.9, 8.5, -0.7], [18.9, 14.0, -0.7], [16.8, 18.6, -0.3], [7.6, 20.5, 0.2], [12.6, 20.6, -0.2]] /* utility van kept clear of the side wall */;
  // bikes on the two front spots (short), the rest in order
  const order = [picks[0], picks[1], picks[2], picks[3], picks[4], picks[7], picks[5], picks[6]];
  spots.forEach(([x, z, r], i) => { const v = order[i]; const big = v && v.cat !== 'bike'; R0.cols.push([R0.ox + x - (big ? 1.4 : 0.6), R0.oz + z - (big ? 2.3 : 1.1), R0.ox + x + (big ? 1.4 : 0.6), R0.oz + z + (big ? 2.3 : 1.1)]); });
  Promise.all(order.filter(Boolean).map(v => loadVeh(v.n))).then(() => spots.forEach(([x, z, r], i) => {
    const v = order[i]; if (!v || !proto['V_' + v.n]) return; const o = makeObject('V_' + v.n); o.position.set(R0.ox + x, 0.24, R0.oz + z); o.rotation.y = r; R0.group.add(o);
    const tag = textPlaque(v.n.replace(/_/g, ' ') + ' · ' + v.price.toLocaleString('fr-FR') + ' $' + (v.business ? ' · pro' : ''), v.business ? '#455a64' : '#c62828', 2.4); scene.remove(tag); tag.position.set(R0.ox + x, 2.4, R0.oz + z); R0.group.add(tag);
  }));
  // lounge in the middle, armchairs spaced around the low table
  iput(pickExisting(['I_Catpet_01', 'I_Catpet_02']), 11.25, 13.5, 0, 0.01, false);
  for (const [x, z, r] of [[9.6, 12.0, Math.PI / 4], [12.9, 12.0, -Math.PI / 4], [9.6, 15.0, 3 * Math.PI / 4], [12.9, 15.0, -3 * Math.PI / 4]]) iput(pickExisting(['I_Sofa_06', 'I_Sofa_08', 'I_Sofa_04']), x, z, r);
  iput('I_RoomTable_01', 11.25, 13.5); PLANT('large', 6.6, 23.6); PLANT('large', 15.9, 23.6); PLANT('medium', 6.6, 6.0); PLANT('medium', 15.9, 6.0);
  curRoom.hallBox = [8.0, 14.5, 17.0, 22.5];
}

// ---- COMPANY OFFICES (plan: open space, salle de réunion, direction, bureaux, cafétéria, toilettes)
function buildEntreprise() {
  planShell('I_Floor_08', 'I_Wall_03');
  partition('x', 7.5, 0, 2, [1]); partition('z', 5, 0, 3, [2]); partition('x', 5, 2, 5, [3]); partition('z', 12.5, 0, 6, [1, 4]); partition('x', 7.5, 5, 7, []);
  partition('x', 10, 0, 2, []);
  labelAt('Open space', 2.5, 0.3); for (const [x, z] of [[1.4, 1.6], [3.6, 1.6], [1.4, 4.4], [3.6, 4.4]]) { OFFICE(x, z); if (chance(0.7)) roomNPC(x, z + 0.8, 'Idle_B-loop', Math.PI); }
  labelAt('Salle de réunion', 8.75, 0.3); iput(pickExisting(['I_KitchenTable_02', 'I_KitchenTable_01']), 8.75, 2.4); for (const [dx, dz, r] of [[-0.5, -0.85, 0], [0.5, -0.85, 0], [-0.5, 0.85, Math.PI], [0.5, 0.85, Math.PI]]) iput('I_OfficeChair_01', 8.75 + dx, 2.4 + dz, r); iput('I_TV', 8.75, 0.25, 0, 1.2, false); PLANT('medium', 5.6, 0.6);
  labelAt('Direction', 15, 0.3); OFFICE(15, 2.2); iput('I_Library', 17.2, 3.0, -Math.PI / 2); iput(pickExisting(['I_Sofa_06', 'I_Sofa_04']), 15, 5.6, Math.PI); PLANT('large', 13.2, 0.6); roomNPC(15, 3.0, 'Idle_B-loop', Math.PI);
  labelAt('Bureau', 15, 7.8); OFFICE(15, 9.6); PLANT('small', 17.0, 8.4);
  labelAt('Cafétéria', 2.5, 7.8); iput(pickExisting(['I_KitchenTable_01', 'I_KitchenTable_03']), 2.5, 12.0); for (const [dx, dz, r] of [[-0.5, -0.85, 0], [0.5, -0.85, 0], [-0.5, 0.85, Math.PI], [0.5, 0.85, Math.PI]]) iput('I_KitchenChair_01', 2.5 + dx, 12.0 + dz, r);
  if (proto.G_Fridge_2) iput('G_Fridge_2', 0.5, 8.4, Math.PI / 2); if (proto.G_Cofe_Maker_1) iput('G_Cofe_Maker_1', 0.4, 9.6, Math.PI / 2, 0.8, false);
  partition('x', 12.5, 5, 7, [5]); /* toilets closed off from the office */ labelAt('Toilettes', 15, 12.8); iput('I_Toilet_01', 16.9, 13.9, -Math.PI / 2); iput('I_Toilet_02', 14.1, 14.4, Math.PI);
  labelAt('🏢 Entreprise', 8.75, 7.8); counter(8.75, 9.0, 3); roomNPC(8.75, 8.3, 'Idle_A-loop', 0); PLANT('large', 6.0, 13.8); PLANT('large', 11.5, 13.8);
  curRoom.hallBox = [6.2, 11.3, 11.2, 13.4];
}

// ---- POLICE STATION (plan: Bureau du commandant, Bureaux enquête, Cellules, Interrogatoire)
function buildPolice() {
  planShell('I_Floor_12', 'I_Wall_04');
  partition('z', 5, 0, 6, [1, 4]); partition('x', 7.5, 0, 2, []); partition('z', 12.5, 0, 6, [1, 4]); partition('x', 7.5, 5, 7, []);
  labelAt('Bureau du commandant', 2.5, 0.3); OFFICE(2.5, 2.4); iput('I_Library', 0.3, 3.4, Math.PI / 2); PLANT('medium', 4.4, 0.6); roomNPC(2.5, 3.2, 'Idle_B-loop', Math.PI);
  labelAt('Bureaux enquête', 2.5, 7.8); OFFICE(1.6, 10.2); OFFICE(3.6, 10.2); iput('I_Library', 0.3, 13.6, Math.PI / 2); roomNPC(1.6, 11.0, 'Idle_B-loop', Math.PI);
  labelAt('Cellules', 15, 0.3); iput('Fence_1_A_3', 15.0, 4.2, Math.PI / 2, 0, true); // one 4 m barred front inside the cell room iput('Bench_1_A', 15, 0.7, 0); iput('I_Toilet_01', 17.0, 0.5, -Math.PI / 2); if (chance(0.7)) roomNPC(14.4, 1.6, 'Idle_A-loop', Math.PI);
  labelAt('Interrogatoire', 15, 7.8); iput(pickExisting(['I_KitchenTable_01']), 15, 10.6); iput('I_OfficeChair_02', 15, 9.7, 0); iput('I_OfficeChair_02', 15, 11.5, Math.PI); iput('I_Lamp_02', 17.1, 8.4);
  labelAt('🚓 Accueil', 8.75, 0.3); counter(8.75, 2.6, 3); roomNPC(8.75, 1.9, 'Idle_A-loop', 0); waitingArea(10.6);
  curRoom.hallBox = [6.2, 11.3, 12.4, 13.4];
}

// ---- TOWN HALL (plan: Secrétariat, Salle du conseil, Bureau du maire, État civil, Archives)
function buildFinance() {
  const R = curRoom;
  planShell('I_Floor_12', 'I_Wall_03');
  partition('x', 5, 0, 7, [1, 5]); partition('z', 5, 0, 2, []); partition('z', 12.5, 0, 2, []);
  partition('z', 5, 2, 6, [3]); partition('z', 12.5, 2, 6, [3]);
  const D = [[2.5, 2.2, 0.3, 'Bureau 1'], [2.5, 8.0, 5.3, 'Bureau 2'], [15, 2.2, 0.3, 'Bureau 3'], [15, 8.0, 5.3, 'Bureau 4']];
  R.desks = [];
  for (const [x, z, lz, lab] of D) { labelAt(lab, x, lz); OFFICE(x, z); PLANT('small', x + 1.9, lz + 0.4); const p = new THREE.Vector3(R.ox + x, 0, R.oz + z + 1.25); R.desks.push(p); const r = stopRing(0x22c55e); r.scale.setScalar(0.32); r.position.set(p.x, 0.03, p.z); R.group.add(r); }
  labelAt('Salle des marchés', 8.75, 0.3); for (const dx of [-2.2, 0, 2.2]) { OFFICE(8.75 + dx, 1.6); if (chance(0.8)) roomNPC(8.75 + dx, 2.4, 'Idle_B-loop', Math.PI); } iput('I_TV', 8.75, 0.25, 0, 1.2, false); PLANT('large', 5.6, 0.6); PLANT('large', 11.9, 0.6);
  labelAt('📈 Finance · accueil', 8.75, 5.3); counter(8.75, 6.6, 3); roomNPC(8.75, 5.95, 'Idle_A-loop', 0); waitingArea();
}
function buildMairie() {
  planShell('I_Floor_08', 'I_Wall_05');
  partition('x', 5, 0, 7, [1, 5]); partition('z', 5, 0, 2, []); partition('z', 12.5, 0, 2, []);
  partition('z', 5, 2, 6, [3]); partition('z', 12.5, 2, 6, [3]);
  labelAt('Secrétariat', 2.5, 0.3); OFFICE(2.5, 2.2); iput('I_Library', 0.3, 2.6, Math.PI / 2); roomNPC(2.5, 3.0, 'Idle_B-loop', Math.PI);
  labelAt('Salle du conseil', 8.75, 0.3); for (const dx of [-1.2, 1.2]) iput(pickExisting(['I_KitchenTable_02', 'I_KitchenTable_01']), 8.75 + dx, 2.2); for (const dx of [-1.7, -0.6, 0.6, 1.7]) { iput('I_OfficeChair_02', 8.75 + dx, 1.3, 0); iput('I_OfficeChair_02', 8.75 + dx, 3.1, Math.PI); } PLANT('large', 5.6, 0.6); PLANT('large', 11.9, 0.6);
  labelAt('Bureau du maire', 15, 0.3); OFFICE(15, 2.2); iput('I_Library', 17.2, 2.6, -Math.PI / 2); iput(pickExisting(['I_Fireplace_02', 'I_Fireplace_01']), 15, 4.6, Math.PI); roomNPC(15, 3.0, 'Idle_B-loop', Math.PI);
  labelAt('État civil', 2.5, 5.3); OFFICE(1.5, 7.2); OFFICE(3.6, 7.2); OFFICE(2.5, 11.4); roomNPC(1.5, 8.0, 'Idle_B-loop', Math.PI); iput('I_Library', 0.3, 13.6, Math.PI / 2);
  labelAt('Archives', 15, 5.3); for (const z of [7.0, 9.5, 12.0]) { iput('I_Library', 13.4, z, Math.PI / 2); iput('I_Library', 17.2, z, -Math.PI / 2); } stockPile(['K_Containers_Box_Small', 'K_Containers_Box_Medium'], 14.4, 6.5, 16.2, 14, 5);
  labelAt('🏛️ Mairie', 8.75, 5.3); counter(8.75, 6.6, 3); roomNPC(8.75, 5.95, 'Idle_A-loop', 0); waitingArea();
}

// ---- FLAT (plan: 3 bedrooms, kitchen + dining, living room, bathroom, laundry)
const FLAT2_POINTS = [
  { x: 6.7, z: 9.0, face: Math.PI / 2, sit: true }, { x: 7.5, z: 1.25, face: Math.PI, clip: 'Idle_B-loop' }, { x: 8.3, z: 3.5, face: 0, sit: true },
  { x: 15.2, z: 8.4, face: Math.PI, sit: true }, { x: 2.5, z: 3.7, face: Math.PI, clip: 'LookingAround-loop' }, { x: 14.6, z: 3.6, face: 0 }, { x: 2.5, z: 10.2, face: 0, clip: 'Idle_B-loop' },
];
function buildAppart() {
  curRoom.wallName = pickExisting(IW);
  shell(7, 5, pickExisting(['I_Floor_03', 'I_Floor_05', 'I_Floor_08', 'I_Floor_12']), curRoom.wallName, 3);
  partition('z', 5, 0, 5, [1, 3]); partition('x', 6.25, 0, 2, []); partition('z', 12.5, 0, 5, [1, 3]); partition('x', 5, 5, 7, []);
  const EMPTY = curRoom.door && curRoom.door.unit && !curRoom.door.furnished;
  const fur = EMPTY ? () => null : iput; // movable furniture only when furnished
  // bedroom 1 (north-west)
  labelAt('Chambre', 2.5, 0.3); fur(pickExisting(['I_Bed2_01', 'I_Bed2_02', 'I_Bed1_01']), 2.5, 1.6, 0); fur('I_Bed_Table_01', 0.6, 0.4); fur('I_Lamp_03', 0.6, 0.4, 0, topOf('I_Bed_Table_01'), false); fur('I_Bed_Table_02', 4.4, 0.4);
  fur(pickExisting(['I_Catpet_04', 'I_Catpet_05']), 2.5, 4.3, 0, 0.01, false); EMPTY || PLANT('small', 4.4, 5.6);
  // bedroom 2 (south-west) with wardrobe
  fur(pickExisting(['I_Bed1_01', 'I_Bed1_02']), 1.4, 10.6, Math.PI / 2); fur(pickExisting(['I_RoomFurniture_01', 'I_RoomFurniture_02', 'I_RoomFurniture_03']), 4.6, 7.6, -Math.PI / 2); fur('I_Bed_Table_01', 0.5, 8.6); EMPTY || PLANT('medium', 4.4, 12.0);
  // kitchen + dining (north, centre)
  const tops = ['I_KitchenTabletop1_01', 'I_KitchenTabletop1_02', 'I_KitchenTabletop1_03', 'I_KitchenTabletop1_04'];
  let kx = 5.8; for (let i = 0; i < 5; i++) { const n = i === 2 ? 'I_Oven' : pickExisting(tops); iput(n, kx, 0.4, 0); if (i !== 2) iputOn(n, KITCHEN_OBJ, kx, 0.4, 0, 1, 0.2); kx += 1.14; } iput('I_RangeHood', 5.8 + 2 * 1.14, 0.25, 0, 1.75, false);
  if (proto.G_Fridge_2) iput('G_Fridge_2', 11.6, 0.5, 0);
  fur(pickExisting(['I_KitchenTable_01', 'I_KitchenTable_02', 'I_KitchenTable_03']), 8.75, 4.3, 0);
  for (const [dx, dz, r] of [[-0.55, -0.85, 0], [0.55, -0.85, 0], [-0.55, 0.85, Math.PI], [0.55, 0.85, Math.PI]]) fur(pickExisting(['I_KitchenChair_01', 'I_KitchenChair_02']), 8.75 + dx, 4.3 + dz, r);
  if (!EMPTY) iputOn('I_KitchenTable_01', ['I_Plate_01', 'I_Cup_02', 'I_Pizza_01', 'I_Watermelon_01'], 8.75, 4.3, 0, 3, 0.5);
  // living room (south, centre): sofa facing the TV
  fur(pickExisting(['I_Catpet_01', 'I_Catpet_02', 'I_Catpet_03']), 8.75, 9.4, 0, 0.01, false);
  // sofa and TV in the south part of the living room, clear of the bedroom / office doors (x = 5 and x = 12.5, z 7.5-10) and of the entrance (x 8.1-9.4)
  fur(pickExisting(['I_Sofa_01', 'I_Sofa_03', 'I_Sofa_05', 'I_Sofa_07']), 5.9, 11.35, -Math.PI / 2); fur('I_RoomTable_01', 7.1, 11.35);
  fur('I_TV_Shelf', 12.0, 11.35, -Math.PI / 2, 0.45, false); fur('I_RoomTable_01', 11.95, 11.35, -Math.PI / 2); fur('I_TV', 12.0, 11.35, -Math.PI / 2, topOf('I_RoomTable_01'), false);
  fur('I_Lamp_01', 5.6, 5.8); EMPTY || PLANT('large', 10.6, 12.0); fur('I_Library', 12.2, 6.4, -Math.PI / 2); if (!EMPTY) iputOn('I_Library', BOOKS, 12.2, 6.4, -Math.PI / 2, 0);
  // bathroom (north-east)
  labelAt('Salle de bain', 15, 0.3); iput('I_Bath', 16.4, 2.0, Math.PI / 2); iput(pickExisting(['I_Toilet_01', 'I_Toilet_02']), 13.3, 0.5, 0); iput('I_Washer_01', 14.6, 0.45, 0); // (was beside the bathroom door and blocked it)
  iput(pickExisting(['I_ShowerCarpet_01', 'I_ShowerCarpet_02']), 15.2, 2.0, Math.PI / 2, 0.01, false); iput('I_Towel_01', 17.3, 4.0, -Math.PI / 2, 1.2, false);
  // bedroom 3 / office (south-east)
  fur('I_PC_Table', 15.2, 7.4, 0); fur('I_PC_Screen', 15.2, 7.3, 0, topOf('I_PC_Table'), false); fur('I_OfficeChair_01', 15.2, 8.2, Math.PI);
  fur(pickExisting(['I_Bed1_01', 'I_Bed1_03']), 16.4, 11.0, -Math.PI / 2); EMPTY || PLANT('small', 13.1, 12.0);
  if (!curRoom.door || !curRoom.door.unit || curRoom.door.npc) { roomActor(FLAT2_POINTS); if (chance(0.6)) roomActor(FLAT2_POINTS); }
  curRoom.flat2 = true;
}
function flatSpots(room) {
  return { bed: new THREE.Vector3(room.ox + 2.5, 0, room.oz + 3.0), bath: new THREE.Vector3(room.ox + 15.0, 0, room.oz + 2.4), kitchen: new THREE.Vector3(room.ox + 8.0, 0, room.oz + 1.4), chest: new THREE.Vector3(room.ox + 11.8, 0, room.oz + 11.6) };
}

// ---- FAST FOOD / RESTAURANT (plan: réserve, cuisine, vestiaire, toilettes, comptoir, salle)
function buildRestoPlan() {
  planShell(pickExisting(['I_Floor_10', 'I_Floor_14', 'I_Floor_20']), pickExisting(['I_Wall_06', 'I_Wall_07', 'I_Wall_08']));
  partition('z', 5, 0, 2, [1]); partition('z', 12.5, 0, 4, [1, 3]); partition('x', 5, 5, 7, []); partition('x', 10, 5, 7, []);
  labelAt('Réserve', 2.5, 0.3); for (const x of [1.0, 2.6, 4.2]) iput('I_Library', x, 0.25, 0); stockPile(['K_Containers_Box_Medium', 'K_Containers_Box_Small', 'K_Containers_Box_Large'], 0.8, 1.8, 4.2, 4.4, 7);
  labelAt('Cuisine', 8.75, 0.3);
  const line = ['R_Furnit_A_1_A', 'R_Owen_A', 'R_Furnit_A_4_A', 'R_Sink_A', 'R_Furnit_A_6_A'];
  let x = 5.4; for (const n of line) { if (!proto[n]) continue; const f = footprint(n, 0); iput(n, x + (f.maxx - f.minx) / 2, 0.5, 0); if (n !== 'R_Owen_A' && n !== 'R_Sink_A') iputOn(n, ['R_Pan_1_A', 'R_CookingPot_1_A', 'R_CuttingBoard_1_A', 'R_Bowl_1_A'], x + (f.maxx - f.minx) / 2, 0.5, 0, 2, 0.3); x += f.maxx - f.minx; }
  if (proto.G_Fridge_2) iput('G_Fridge_2', 12.0, 0.5, 0);
  roomNPC(7.5, 1.7, 'Idle_A-loop', Math.PI); roomNPC(10.2, 1.7, 'Idle_B-loop', Math.PI);
  labelAt('Vestiaire', 15, 0.3); iput(pickExisting(['I_RoomFurniture_01', 'I_RoomFurniture_02']), 15, 0.4, 0); iput('Bench_1_A', 15, 3.6, 0, 0, true, 0.7);
  labelAt('Toilettes', 15, 5.3); iput('I_Toilet_01', 13.3, 9.4, Math.PI); iput('I_Toilet_02', 16.8, 9.4, Math.PI);
  // counter facing the dining room
  counter(8.75, 3.6, 4); { const cm = pickExisting(['CoffeeMachine_1_A', 'CoffeeMachine_1_C', 'CoffeeMachine_1_E']); if (cm) iput(cm, 7.4, 3.6, Math.PI, 1.0, false); }
  roomNPC(8.75, 2.9, 'Idle_A-loop', 0); curRoom.counter = new THREE.Vector3(curRoom.ox + 8.75, 0, curRoom.oz + 4.9);
  const dishes = ['R_Dish_1_PlateReady', 'R_Dish_3_Ready', 'R_ChessBurger_Ready', 'R_Coffy_A', 'R_Cake_3_Ready'];
  curRoom.seats = [];
  for (const [tx, tz] of [[2.3, 7.4], [2.3, 11.6], [6.6, 7.6], [11.0, 7.6], [6.6, 11.4], [11.0, 11.4], [15.0, 12.6]]) {
    iput(pickExisting(['I_KitchenTable_01', 'I_KitchenTable_03']), tx, tz, 0);
    for (const [dx, dz, r] of [[-0.45, -0.85, 0], [0.45, -0.85, 0], [-0.45, 0.85, Math.PI], [0.45, 0.85, Math.PI]]) iput(pickExisting(['R_Chair_1_A', 'R_Chair_2_A', 'R_Chair_3_A']), tx + dx, tz + dz, r);
    iputOn('I_KitchenTable_01', dishes, tx, tz, 0, 2, 0.4);
    curRoom.seats.push({ x: curRoom.ox + tx + 0.45, z: curRoom.oz + tz + 0.85, rot: 0 });
    if (chance(0.6)) { const c = roomNPC(tx - 0.45, tz - 0.85, 'Idle_B-loop', 0); if (c) sitters.push(c); }
  }
  PLANT('large', 4.4, 14.2); PLANT('large', 13.1, 14.2); PLANT('medium', 8.75, 9.5);
}
// ---- AGENCIES (plan "Accueil": two offices, reception, lounge, coffee corner) — intérim, immobilier, assurance, banque
function buildAgency(kind) {
  planShell(pickExisting(['I_Floor_08', 'I_Floor_12']), pickExisting(IW));
  partition('z', 5, 0, 2, []); partition('x', 5, 0, 2, [1]); partition('z', 12.5, 0, 2, []); partition('x', 5, 5, 7, [5]);
  const T = { emploi: ['👔 Agence d’intérim', 'Conseiller', 'Conseillère'], immobilier: ['🏠 Agence immobilière', 'Ventes', 'Locations'], assurance: ['🛡️ Assurance auto', 'Contrats', 'Sinistres'], banque: ['🏦 Banque', 'Conseiller', 'Coffre'], hotel: ['🏨 Hôtel — réception', 'Bagagerie', 'Direction'] }[kind];
  labelAt(T[0], 8.75, 0.3); counter(8.75, 2.4, 3); roomNPC(8.75, 1.7, 'Idle_A-loop', 0); PLANT('large', 6.0, 0.7); PLANT('large', 11.5, 0.7);
  labelAt(T[1], 2.5, 0.3); OFFICE(2.5, 2.2); iput('I_Library', 0.3, 2.6, Math.PI / 2); for (const dx of [-0.5, 0.5]) iput('I_OfficeChair_02', 2.5 + dx, 3.6, Math.PI); roomNPC(2.5, 3.0, 'Idle_B-loop', Math.PI);
  labelAt(T[2], 15, 0.3);
  if (kind === 'banque') { for (const [n, x, z] of [['K_Gold_Bars_Stack_Large', 13.6, 1.0], ['K_Money_Pile_Large', 15.4, 1.0], ['K_Money_Bills_Stack_Large', 17.0, 1.2], ['K_Gems_Chest', 15.4, 3.4]]) iput(n, x, z, 0); }
  else { OFFICE(15, 2.2); iput('I_Library', 17.2, 2.6, -Math.PI / 2); for (const dx of [-0.5, 0.5]) iput('I_OfficeChair_02', 15 + dx, 3.6, Math.PI); roomNPC(15, 3.0, 'Idle_B-loop', Math.PI); }
  // lounge
  iput(pickExisting(['I_Catpet_01', 'I_Catpet_02']), 8.75, 10.2, 0, 0.01, false); iput('I_RoomTable_01', 8.75, 10.2);
  for (const [x, z, r] of [[7.5, 9.3, Math.PI / 4], [10.0, 9.3, -Math.PI / 4], [7.5, 11.1, 3 * Math.PI / 4], [10.0, 11.1, -3 * Math.PI / 4]]) iput(pickExisting(['I_Sofa_06', 'I_Sofa_08', 'I_Sofa_04']), x, z, r);
  iput(pickExisting(['I_Sofa_01', 'I_Sofa_03']), 0.9, 10.5, Math.PI / 2); PLANT('medium', 0.6, 8.0); iput('I_Lamp_01', 0.6, 13.2);
  if (proto.G_Cofe_Maker_1) { iput('I_RoomFurniture_05', 16.9, 10.5, -Math.PI / 2); iput('G_Cofe_Maker_1', 16.9, 10.5, -Math.PI / 2, 0.9, false); }
  PLANT('large', 16.8, 13.8); PLANT('large', 5.4, 13.8); PLANT('medium', 12.1, 13.8);
  curRoom.hallBox = [6.0, 11.5, 12.2, 13.4];
}
// ================================================================ REAL ESTATE: several flats per building, residences and investments
// L.props: [{ uid, own, mode: 'principal'|'secondaire'|'invest', furnished, due, furn: [], tenant }]
const UNITS_PER_BUILDING = 6;
const RENT_PERIOD = 300; // s between rents (same rhythm as before)
const FURNISHED_ITEMS = ['I_Sofa_01', 'I_Bed2_02', 'I_Bed1_01', 'I_Bed1_01', 'I_KitchenTable_01', 'I_KitchenChair_01', 'I_KitchenChair_01', 'I_KitchenChair_01', 'I_KitchenChair_01', 'I_RoomTable_01', 'I_TV', 'I_Library', 'I_Lamp_01', 'I_Flower_05', 'I_Flower_05', 'I_PC_Table', 'I_Catpet_02'];
function furnitureValue() { let s = 0; for (const n of FURNISHED_ITEMS) { const f = FURN.find(f => f[0] === n); s += f ? f[2] : 0; } return s; }
function unitsOf(b) {
  if (b.unit) return [];
  if (!b.units) {
    b.units = [];
    for (let k = 0; k < (b.nUnits || UNITS_PER_BUILDING); k++) {
      const floor = 1 + Math.floor(k / 2), u = { id: doors.length, type: 'appart', unit: true, of: b, floor, label: floor + (k % 2 ? 'B' : 'A'), x: b.x, z: b.z, out: b.out, built: null, _viaLobby: true,
        base: 1200 + floor * 150, npc: hash01(b.id * 7 + k) < 0.45, furnished: true };
      doors.push(u); b.units.push(u);
    }
  }
  return b.units;
}
function hash01(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
const propOf = (uid) => L.props.find(p => p.uid === uid);
const isRes = (uid) => { const p = propOf(uid); return !!p && (p.mode === 'principal' || p.mode === 'secondaire'); };
const residences = () => L.props.filter(p => p.mode === 'principal' || p.mode === 'secondaire');
function syncHome() { const p = L.props.find(p => p.mode === 'principal') || residences()[0]; L.home = p ? p.uid : null; L.homeRent = !!(p && !p.own); L.rentDue = p && !p.own ? p.due : 0; }
function unitPrice(u, furnished) { return u.base + (furnished ? furnitureValue() : 0); }
function unitRent(u, furnished) { return Math.round((35 + u.floor * 5) * (furnished ? 1.35 : 1)); }
function furnOf(uid) { const p = propOf(uid); return p ? (p.furn = p.furn || []) : []; }
function rebuildUnit(u) { if (u.built) { scene.remove(u.built.group); u.built = null; } }
// buy or rent a unit; mode decided by the player (max 2 residences)
function acquire(u, own, furnished, mode) {
  if (u.npc || propOf(u.id)) { banner('Cet appartement n’est pas disponible', 1400); return false; }
  if (mode !== 'invest' && residences().length >= 2) { banner('🏠 Maximum 2 résidences (principale + secondaire)', 1800); return false; }
  if (!own && mode === 'invest') return false;
  const cost = own ? unitPrice(u, furnished) : unitRent(u, furnished);
  if (!payMoney(cost)) return false;
  if (mode === 'principal') for (const p of L.props) if (p.mode === 'principal') p.mode = 'secondaire';
  L.props.push({ uid: u.id, own, mode, furnished, due: RENT_PERIOD, furn: [], tenant: mode === 'invest' ? 120 : 0 });
  if (u.furnished !== furnished) { u.furnished = furnished; rebuildUnit(u); }
  syncHome();
  const what = (own ? 'Acheté' : 'Loué') + ' : appartement ' + u.label + (furnished ? ' (meublé)' : ' (vide)') + ' — ' + cost + ' $';
  banner('🏠 ' + what, 2000); phoneNotify('🏠 Immobilier', what + ' · ' + MODE_LABEL[mode]);
  return true;
}
const MODE_LABEL = { principal: 'résidence principale', secondaire: 'résidence secondaire', invest: 'investissement (mis en location)' };
function setMode(p, mode) {
  if (!p.own && mode === 'invest') { banner('Il faut être propriétaire pour mettre en location', 1600); return; }
  if (mode !== 'invest' && p.mode === 'invest' && residences().length >= 2) { banner('🏠 Maximum 2 résidences', 1600); return; }
  if (mode === 'principal') for (const q of L.props) if (q !== p && q.mode === 'principal') q.mode = 'secondaire';
  p.mode = mode; p.tenant = mode === 'invest' ? 120 : 0; p.due = RENT_PERIOD;
  if (mode === 'invest' && inside && inside.door.id === p.uid) exitInterior();
  syncHome(); phoneNotify('🏠 Immobilier', 'Appartement ' + doors[p.uid].label + ' : ' + MODE_LABEL[mode]);
}
function release(p, sell) {
  const u = doors[p.uid];
  if (sell && p.own) { const v = Math.round(unitPrice(u, p.furnished) * 0.8); M.money += v; banner('💰 Vendu ' + v + ' $ (80 % du prix)', 1800); phoneNotify('🏠 Immobilier', 'Appartement ' + u.label + ' vendu : +' + v + ' $'); }
  else banner('Location résiliée', 1400);
  for (const e of p.furn || []) give('F:' + e.m); // your own furniture comes back to the inventory
  if (inside && inside.door.id === p.uid) exitInterior();
  L.props.splice(L.props.indexOf(p), 1); syncHome();
}
// rents: as a tenant you pay, as an investor your tenant pays you
function updateProps(dt) {
  for (const p of L.props.slice()) {
    const u = doors[p.uid]; if (!u) continue;
    if (!p.own) {
      p.due -= dt; if (p.due <= 0) { const r = unitRent(u, p.furnished); moneyTag('Loyer payé'); if (payBill(r)) { p.due = RENT_PERIOD; banner('🔑 Loyer payé (' + r + ' $)', 1500); } else { banner('Expulsé de l’appartement ' + u.label + ' : loyer impayé', 2500); release(p, false); } }
    } else if (p.mode === 'invest') {
      if (p.tenant > 0) { p.tenant -= dt; if (p.tenant <= 0) phoneNotify('🏠 Immobilier', 'Un locataire s’installe dans l’appartement ' + u.label); continue; }
      p.due -= dt; if (p.due <= 0) { p.due = RENT_PERIOD; const r = unitRent(u, p.furnished); moneyTag('Loyer ' + u.label); L.bank += r; phoneNotify('🏠 Immobilier', 'Loyer reçu : +' + r + ' $ (appartement ' + u.label + ')'); }
    }
  }
  syncHome();
}
// ---- building lobby: every flat of the building
function lobbyUnitsMenu(b) {
  const rows = [];
  for (const u of unitsOf(b)) {
    const p = propOf(u.id);
    if (p) {
      rows.push({ sep: '🔑 ' + u.label + ' — ' + (p.own ? 'à toi' : 'loué par toi') + ' · ' + MODE_LABEL[p.mode] + (p.furnished ? ' · meublé' : ' · vide') + (p.mode === 'invest' ? (p.tenant > 0 ? ' · recherche de locataire' : ' · loué ' + unitRent(u, p.furnished) + ' $ / 5 min') : '') });
      if (p.mode !== 'invest') rows.push({ t: '⬆️ Monter à l’appartement ' + u.label, fn: () => goUnit(u), keep: false });
      if (p.mode !== 'principal') rows.push({ t: '🏠 En faire ma résidence principale', fn: () => setMode(p, 'principal') });
      if (p.mode === 'principal' || p.mode === 'invest') rows.push({ t: '🏡 Résidence secondaire', dis: p.mode === 'invest' && residences().length >= 2, fn: () => setMode(p, 'secondaire') });
      if (p.own && p.mode !== 'invest') rows.push({ t: '📈 Mettre en investissement (le louer ; tu n’y vis plus)', fn: () => setMode(p, 'invest') });
      rows.push({ t: p.own ? '💰 Vendre (' + Math.round(unitPrice(u, p.furnished) * 0.8) + ' $)' : '❌ Résilier la location', fn: () => release(p, true) });
    } else if (u.npc) rows.push({ sep: '🚪 ' + u.label + ' — occupé' });
    else {
      rows.push({ sep: '✨ ' + u.label + ' — libre (étage ' + u.floor + ')' });
      rows.push({ t: '👀 Visiter', fn: () => goUnit(u, true), keep: false });
      for (const f of [false, true]) {
        rows.push({ t: '🏠 Acheter ' + (f ? 'meublé' : 'vide') + ' — ' + unitPrice(u, f) + ' $', fn: () => chooseMode(u, true, f), keep: false });
        rows.push({ t: '🔑 Louer ' + (f ? 'meublé' : 'vide') + ' — ' + unitRent(u, f) + ' $ / 5 min', fn: () => chooseMode(u, false, f), keep: false });
      }
    }
  }
  openMenu('🛎️ Accueil — appartements de l’immeuble', rows, 'Max 2 résidences (principale + secondaire). Un bien en investissement est loué : tu ne peux plus y vivre. Meublé : prix des meubles inclus, loyer un peu plus cher.');
}
function chooseMode(u, own, furnished) {
  const opts = [];
  if (!L.props.some(p => p.mode === 'principal')) opts.push(['principal', '🏠 Résidence principale']);
  if (residences().length < 2) opts.push(['secondaire', '🏡 Résidence secondaire']);
  if (own) opts.push(['invest', '📈 Investissement (à louer)']);
  if (!opts.length) { banner('🏠 Tu as déjà 2 résidences', 1600); return; }
  setTimeout(() => openMenu('Appartement ' + u.label + ' — ' + (own ? 'achat' : 'location') + (furnished ? ' meublé' : ' vide'), opts.map(([m, t]) => ({ t, fn: () => acquire(u, own, furnished, m), keep: false }))), 50);
}
async function goUnit(u, visit) {
  const p = propOf(u.id);
  if (!visit && (!p || p.mode === 'invest')) { banner(p ? '📈 Appartement loué à un locataire' : '🔒 Réservé aux résidents', 1500); return; }
  closeMenu(); inside = null; L.visiting = visit ? u.id : null; await enterDoor(u);
  if (visit) banner('👀 Visite de l’appartement ' + u.label + (u.furnished ? ' (meublé)' : ' (vide)') + ' · E à la porte pour sortir', 2200);
}

// ================================================================ ONLINE ACCOUNT + CLOUD SAVE (Supabase)
// public project URL + publishable key (safe in the browser; data protected by RLS on the `saves` table)
const SUPABASE_URL = 'https://oedocghuqyqksrtbopdk.supabase.co';
const SUPABASE_KEY = 'sb_publishable_8c8Ds6ytzlzUib4EJXoAIg_BDeUUXlm';
let sb = null, sbUser = null;
try { sb = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } }); } catch (e) { console.warn('supabase', e); }
function accountUI(msg) {
  const st = document.getElementById('accStatus'); if (!st) return;
  st.textContent = msg || (sbUser ? '✔ Connecté : ' + sbUser.email + ' — ta partie est sauvegardée en ligne' : 'Non connecté : sauvegarde seulement sur cet appareil');
  document.getElementById('accForm').style.display = sbUser ? 'none' : 'flex'; { const nx = document.getElementById('accNext'); if (nx) { nx.textContent = sbUser ? 'Continuer ➜' : 'Continuer sans compte ➜'; nx.classList.toggle('pri', !!sbUser); } }
  document.getElementById('accOut').style.display = sbUser ? 'inline-block' : 'none';
}
async function accountInit() {
  if (!sb || SHOT) return;
  const { data } = await sb.auth.getSession(); sbUser = data.session ? data.session.user : null; accountUI();
  sb.auth.onAuthStateChange((_e, s) => { sbUser = s ? s.user : null; accountUI(); });
  const em = document.getElementById('accEmail'), pw = document.getElementById('accPw');
  const go = async (signup) => {
    accountUI('…'); const fn = signup ? sb.auth.signUp.bind(sb.auth) : sb.auth.signInWithPassword.bind(sb.auth);
    const { data, error } = await fn({ email: em.value.trim(), password: pw.value });
    if (error) return accountUI(/Invalid login/i.test(error.message) ? 'E-mail ou mot de passe incorrect' : /already registered/i.test(error.message) ? 'Ce compte existe déjà : appuie sur Connexion' : /Password should/i.test(error.message) ? 'Mot de passe trop court (6 caractères minimum)' : /fetch|network|JSON/i.test(error.message) ? 'Serveur de comptes injoignable : vérifie ta connexion internet' : error.message);
    sbUser = data.user || (data.session && data.session.user) || null;
    if (signup && !data.session) return accountUI('Compte créé : confirme ton e-mail (lien reçu), puis appuie sur Connexion');
    accountUI(); await cloudPull(); if (document.getElementById('scrAcc').classList.contains('on')) document.getElementById('accNext').click(); // logged in: straight to the next step
  };
  document.getElementById('accIn').onclick = () => go(false);
  document.getElementById('accUp').onclick = () => go(true);
  document.getElementById('accOut').onclick = async () => { await sb.auth.signOut(); sbUser = null; accountUI(); };
  for (const i of [em, pw]) i.addEventListener('keydown', e => e.stopPropagation());
  if (sbUser) await cloudPull();
}
// cloud -> this device (the most recent of the two wins)
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && game.started) { saveGame(true); cloudPush(true); } });
async function cloudPull() {
  if (!sb || !sbUser) return;
  const { data, error } = await sb.from('saves').select('data, updated_at').eq('user_id', sbUser.id).maybeSingle();
  if (error) { accountUI('⚠️ Sauvegarde en ligne indisponible : ' + error.message); return; }
  if (!data) { cloudPush(); return; }
  const local = JSON.parse(localStorage.getItem('cartooncity_save') || 'null');
  if (!local || (data.data && (data.data.t || 0) >= (local.t || 0))) { localStorage.setItem('cartooncity_save', JSON.stringify(data.data)); loadGame(); accountUI('☁️ Partie en ligne chargée — ' + sbUser.email); }
}
let cloudBusy = false, cloudLast = '', cloudAt = 0; window.CLOUDN = 0;
// sent only when the save content changed (time stamp aside), at most once a minute; forced when the page is hidden / closed
async function cloudPush(force) {
  if (!sb || !sbUser || cloudBusy) return; const raw = localStorage.getItem('cartooncity_save') || '', sig = raw.replace(/"t":\d+,?/, '');
  if (sig === cloudLast || (!force && Date.now() - cloudAt < 60000)) return; cloudBusy = true; cloudLast = sig; cloudAt = Date.now(); window.CLOUDN++;
  try { const d = JSON.parse(localStorage.getItem('cartooncity_save') || 'null'); if (d) { const { error } = await sb.from('saves').upsert({ user_id: sbUser.id, data: d, updated_at: new Date().toISOString() }); if (error) { cloudLast = ''; console.warn('cloud save', error.message); } } }
  finally { cloudBusy = false; }
}

// ---- performance: animation level of detail, far pedestrians hidden, shadow throttling, auto quality
let shFrame = 0;
const _lp = new THREE.Vector3();
// objects out of range are detached from the scene graph (not just hidden): three.js then neither walks their bones
// nor updates their matrices every frame — the main CPU cost of a frame with hundreds of walkers and cars
function pedAttach(p) { const want = !p.away && !p.o.userData.lodHidden; if (want && !p.o.parent) scene.add(p.o); else if (!want && p.o.parent === scene) scene.remove(p.o); }
function animLOD(dt) {
  const LIVE = !SHOT || window.LIVELOD, fx = camera.position.x, fz = camera.position.z, near = !LIVE ? 1e9 : QS.anim, far2 = near * near, mid2 = (near * 0.45) ** 2;
  for (const m of mixers) {
    const o = m.getRoot(); if (!o.parent || o.visible === false && !o.userData.lodHidden) { continue; }
    if (o.parent === scene) _lp.copy(o.position); else o.getWorldPosition(_lp); const d2 = (_lp.x - fx) ** 2 + (_lp.z - fz) ** 2;
    if (d2 > far2) { m._acc = (m._acc || 0) + dt; continue; } // not animated far away
    if (d2 > mid2) { m._acc = (m._acc || 0) + dt; if ((m._acc) < 0.1) continue; m.update(m._acc); m._acc = 0; continue; } // 10 fps mid distance
    m.update(dt + (m._acc || 0)); m._acc = 0;
  }
  // street pedestrians beyond the animation range are not drawn
  // every other animated character (workers, seated people, counters): hidden with its animation beyond the animation range
  if (LIVE) { animLOD._t = (animLOD._t || 0) - dt; if (animLOD._t <= 0) { animLOD._t = 0.3; const far3 = far2 * 1.6;
    for (const m of mixers) { const o = m.getRoot(); if (!o || o.userData.pedObj) continue; if (!o.userData.statLOD) { if (!o.parent || peds.some(q => q.o === o) || players.some(q => q.o === o) || (o.parent !== scene && o.parent.type !== 'Scene' && o.parent.parent !== scene)) { if (peds.some(q => q.o === o) || players.some(q => q.o === o)) o.userData.pedObj = 1; continue; } o.userData.statLOD = 1; }
      if (inside) continue; o.getWorldPosition(_lp); const hide = (_lp.x - fx) ** 2 + (_lp.z - fz) ** 2 > far3; if (o.visible === hide) o.visible = !hide; } } }
  if (LIVE) for (const p of peds) { if (p.away) continue; const d2 = (p.o.position.x - fx) ** 2 + (p.o.position.z - fz) ** 2; const hide = d2 > far2 * 1.6; if (hide !== !!p.o.userData.lodHidden) { p.o.userData.lodHidden = hide; pedAttach(p); } }
}
const FPS = { t: 0, n: 0, low: 0, done: false };
// dynamic resolution: the render scale follows the frame rate (sharp whenever the device can, never lowers lighting or models)
const DYN = { js: 0, rd: 0, t: 0, n: 0, s: 0, max: Math.min(devicePixelRatio || 1, MOBILE ? 1.25 : 2), min: MOBILE ? 1 : 0.7, /* phones: never below 1 (it looked pixelated and did not help: the cost is on the CPU) */ fps: 0, ms: 0, worst: 0 };
function dynRes(dt) {
  DYN.t += dt; DYN.n++; DYN.worst = Math.max(DYN.worst, dt);
  if (DYN.t < 1) return; const fps = DYN.n / DYN.t; DYN.fps = fps; DYN.ms = DYN.t / DYN.n * 1000; DYN.t = 0; DYN.n = 0;
  const mode = localStorage.getItem('cc_res') || 'auto'; if (!DYN.s) DYN.s = MOBILE ? Math.min(devicePixelRatio || 1, 1.25) : Math.min(DYN.max, QS.dpr);
  let s = DYN.s;
  if (mode === 'auto') { const lo = MOBILE ? 28 : 50, hi = MOBILE ? 50 : 58; if (fps < lo) s = Math.max(DYN.min, s - (fps < lo * 0.7 ? 0.15 : 0.08)); else if (fps > hi && s < DYN.max) s = Math.min(DYN.max, s + 0.05); }
  else s = Math.min(DYN.max, +mode * (devicePixelRatio || 1));
  if (Math.abs(s - renderer.getPixelRatio()) > 0.02) { renderer.setPixelRatio(s); renderer.setSize(innerWidth, innerHeight); } DYN.s = s;
  const f = document.getElementById('fps'); if (f && f.style.display !== 'none') { f.textContent = Math.round(fps) + ' FPS · ' + DYN.ms.toFixed(1) + ' ms (pire ' + (DYN.worst * 1000).toFixed(0) + ') · JS ' + (DYN.js / Math.max(1, fps)).toFixed(1) + ' · rendu ' + (DYN.rd / Math.max(1, fps)).toFixed(1) + ' · résolution ' + Math.round(s / (devicePixelRatio || 1) * 100) + ' % · ' + renderer.info.render.calls + ' appels · ' + (renderer.info.render.triangles / 1e6).toFixed(1) + ' M tri · ' + QUAL; }
  DYN.worst = 0; DYN.js = 0; DYN.rd = 0;
}
function adaptQuality(dt) {
  dynRes(dt);
  if (true) return;
  FPS.t += dt; FPS.n++;
  if (FPS.t >= 4) { const fps = FPS.n / FPS.t; FPS.t = 0; FPS.n = 0;
    if (fps < 32) { FPS.low++; if (FPS.low >= 2) { const next = QUAL === 'haut' ? 'moyen' : QUAL === 'moyen' ? 'bas' : null; if (next) { applyQuality(next, true); FPS.low = 0; } else FPS.done = true; } }
    else { FPS.low = 0; if (fps > 50) FPS.done = true; } }
}
function applyQuality(q, auto) {
  QUAL = q; QS = QSET[q]; if (!auto) { try { localStorage.setItem('cc_quality', q); } catch (e) {} }
  renderer.setPixelRatio(Math.min(devicePixelRatio, QS.dpr)); renderer.setSize(innerWidth, innerHeight);
  useAO = QS.ao && !MOBILE; camera.far = QS.far; camera.updateProjectionMatrix(); if (scene.fog) { scene.fog.near = QS.fog[0]; scene.fog.far = QS.fog[1]; }
  renderer.shadowMap.enabled = QS.shadow > 0 && !MOBILE; sun.castShadow = QS.shadow > 0 && !MOBILE; if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } if (QS.shadow) sun.shadow.mapSize.set(QS.shadow, QS.shadow);
  scene.traverse(o => { if (o.material) [].concat(o.material).forEach(mm => mm.needsUpdate = true); });
  lampLights.forEach((l, i) => { l.visible = i < QS.lights; });
  banner('⚙️ Qualité graphique : ' + q + (auto ? ' (réglée automatiquement)' : ''), 1800);
  const sel = document.getElementById('qualSel'); if (sel && !auto) sel.value = q;
}
// ================================================================ CITY SERVICES 2: hotel, map picking, tow truck / ambulance on call, sirens, prison, public services, debt
// ---- bank loans (validated Dec 2026, provisional values): personal debts of the player, never of the company; they survive any loss of factory, contract or company
const LOANS = { demarrage: { n: 'Prêt de démarrage', min: 1000, max: 20000, step: 1000, months: 6, rate: 0, once: true, why: 'Prêt exceptionnel pour lancer ton activité, sans intérêts, une seule fois par joueur.' },
  perso: { n: 'Prêt personnel', min: 1000, max: 10000, step: 1000, months: 3, rate: 0.03, why: 'Il faut avoir déjà gagné de l’argent (métier ou intérim).' },
  equip: { n: 'Prêt équipement', min: 5000, max: 50000, step: 5000, months: 6, rate: 0.02, why: 'Réservé aux joueurs qui ont une entreprise.' },
  invest: { n: 'Prêt investissement', min: 50000, max: 150000, step: 10000, months: 12, rate: 0.015, why: 'Entreprise créée depuis au moins 1 mois, avec un chiffre d’affaires.' } };
const LOAN_DEBT_RATIO = 0.4, LOAN_PEN = 0.05;
const loanMonthly = (A, r, n) => r ? Math.ceil(A * r / (1 - Math.pow(1 + r, -n))) : Math.ceil(A / n);
const myLoans = () => (L.loans = L.loans || []);
const instSum = (l, from, n) => { let t = 0; for (let i = from; i < from + n; i++) t += i === l.months - 1 && !l.rate ? l.amount - l.monthly * (l.months - 1) : l.monthly; return t; }; // 0 % loan: the last instalment is adjusted so the total is exactly the amount borrowed
const loanLeft = (l) => instSum(l, l.paidN, l.months - l.paidN) + (l.pen || 0); // what is still owed (arrears are months not counted as paid)
function loanCapital(l) { if (!l.rate) return instSum(l, l.paidN, l.months - l.paidN); let c = l.amount; for (let i = 0; i < l.paidN; i++) c = c * (1 + l.rate) - l.monthly; return Math.max(0, Math.ceil(c)); } // remaining principal (early repayment: no future interest)
function monthlyIncome() { const co = myCompany(), m = Math.max(1, GT.day / ECO.MONTH_DAYS); return ((L.earned || 0) + (co ? co.revenue || 0 : 0)) / m; }
function loanCheck(k) { const D = LOANS[k], ls = myLoans().filter(l => !l.done), co = myCompany();
  if (ls.some(l => l.missed)) return { ok: false, why: 'Refusé : tu as une mensualité impayée à régulariser.' };
  if (ls.some(l => l.k === k)) return { ok: false, why: 'Tu as déjà un ' + D.n.toLowerCase() + ' en cours.' };
  if (k === 'demarrage') return L.startLoanUsed ? { ok: false, why: 'Déjà utilisé (une seule fois par joueur).' } : { ok: true, max: D.max };
  if (k === 'perso' && !((L.earned || 0) > 0)) return { ok: false, why: 'Refusé : il faut avoir gagné de l’argent (métier ou intérim).' };
  if (k === 'equip' && !co) return { ok: false, why: 'Refusé : il faut une entreprise (mairie).' };
  if (k === 'invest' && (!co || !(co.revenue > 0) || GT.day - (co.day0 ?? 0) < ECO.MONTH_DAYS)) return { ok: false, why: 'Refusé : entreprise d’au moins 1 mois avec un chiffre d’affaires.' };
  const room = monthlyIncome() * LOAN_DEBT_RATIO - ls.filter(l => l.k !== 'demarrage').reduce((a, l) => a + l.monthly, 0);
  let max = D.max; while (max >= D.min && loanMonthly(max, D.rate, D.months) > room) max -= D.step;
  return max >= D.min ? { ok: true, max } : { ok: false, why: 'Refusé : mensualités trop élevées pour tes revenus (plafond ' + Math.round(LOAN_DEBT_RATIO * 100) + ' % de ' + Math.round(monthlyIncome()).toLocaleString('fr-FR') + ' $ / mois).' }; }
function loanTake(k, A) { const D = LOANS[k], c = loanCheck(k); if (!c.ok || A < D.min || A > c.max) return false;
  const l = { id: 'L' + Date.now().toString(36), k, amount: A, rate: D.rate, months: D.months, monthly: loanMonthly(A, D.rate, D.months), start: GT.day, due: GT.day + ECO.MONTH_DAYS, paidN: 0, paidAmt: 0, missed: 0, pen: 0, hist: [] };
  myLoans().push(l); if (k === 'demarrage') L.startLoanUsed = true; L.bank += A; phoneNotify('🏦 Banque', D.n + ' accordé : +' + A.toLocaleString('fr-FR') + ' $ · ' + l.monthly.toLocaleString('fr-FR') + ' $ / mois pendant ' + l.months + ' mois'); return l; }
function loanTick() { for (const l of myLoans()) { if (l.done || GT.day < l.due) continue; l.due += ECO.MONTH_DAYS; // one due date handled once (the next one moves 30 days on): no double debit, missed months caught up one by one
    const n = Math.max(1, Math.min(l.missed + 1, l.months - l.paidN)), amt = instSum(l, l.paidN, n) + l.pen;
    if (payBill(amt)) { l.paidN += n; l.paidAmt += amt; l.hist.push([GT.day, amt, 1]); l.missed = 0; l.pen = 0; phoneNotify('🏦 ' + LOANS[l.k].n, 'Mensualité : −' + amt.toLocaleString('fr-FR') + ' $ (' + l.paidN + ' / ' + l.months + ')'); if (l.paidN >= l.months) { l.done = true; phoneNotify('🏦 ' + LOANS[l.k].n, 'Prêt entièrement remboursé'); } }
    else { l.missed = Math.min(l.missed + 1, l.months - l.paidN); l.pen += Math.ceil(l.monthly * LOAN_PEN); l.hist.push([GT.day, amt, 0]); phoneNotify('🏦 ' + LOANS[l.k].n, 'Mensualité impayée : reportée avec une pénalité de ' + Math.ceil(l.monthly * LOAN_PEN) + ' $. La dette reste due. Nouveaux prêts bloqués.'); } } }
function loanRepayNow(l) { const amt = loanCapital(l) + l.pen; if (!payMoney(amt)) return; l.paidAmt += amt; l.hist.push([GT.day, amt, 1]); l.paidN = l.months; l.missed = 0; l.pen = 0; l.done = true; phoneNotify('🏦 ' + LOANS[l.k].n, 'Prêt soldé par anticipation : −' + amt.toLocaleString('fr-FR') + ' $'); }
function openLoans() { FAC.bank = true; FAC.loan = FAC.loan || {}; openFactory(); }
function loanRender(el) { const $ = (n) => Math.round(n).toLocaleString('fr-FR') + ' $', S = FAC.loan; let h = '<div class="uh"><b>🏦 Banque · prêts</b><button data-x="close">✕</button></div><div class="ub" style="overflow:auto">';
  if (!S.k) { const ls = myLoans(); h += '<p class="ux"><b>Mes prêts</b> — dettes personnelles : elles restent dues même si tu perds ton usine ou ton entreprise.</p>';
    if (L.loan > 0) h += '<p class="ux">Ancien prêt : reste ' + $(L.loan) + ' (remboursement chaque semaine, règles d’origine).</p>';
    if (!ls.length) h += '<p class="ux">Aucun prêt.</p>';
    for (const l of [...ls].reverse()) { const D = LOANS[l.k]; h += '<div class="ua"><b>' + D.n + (l.done ? ' · remboursé ✅' : '') + '</b><small>Emprunté ' + $(l.amount) + ' · ' + (l.rate ? (l.rate * 100).toLocaleString('fr-FR') + ' % / mois' : 'sans intérêts') + ' · mensualité ' + $(l.monthly) + '<br>Payé : ' + l.paidN + ' / ' + l.months + ' mensualités (' + $(l.paidAmt) + ')' + (l.done ? '' : ' · reste à payer ' + $(loanLeft(l)) + ' · prochaine échéance jour ' + l.due) + (l.missed ? '<br>⚠️ ' + l.missed + ' impayé(s) · pénalités ' + $(l.pen) : '') + '<br>Historique : ' + (l.hist.length ? l.hist.slice(-6).map(([d, a, ok]) => 'j' + d + ' ' + (ok ? '✔ ' : '✘ ') + $(a)).join(' · ') : '—') + '</small>' + (l.done ? '' : '<button data-lrepay="' + l.id + '">Rembourser maintenant (' + $(loanCapital(l) + l.pen) + ')</button>') + '</div>'; }
    h += '<p class="ux"><b>Prêts disponibles</b></p><div class="ug">'; for (const [k, D] of Object.entries(LOANS)) { const c = loanCheck(k); h += '<button class="uc" data-lk="' + k + '" ' + (c.ok ? '' : 'disabled') + '><b>' + D.n + '</b><small>' + $(D.min) + ' – ' + $(D.max) + ' · ' + D.months + ' mois · ' + (D.rate ? (D.rate * 100).toLocaleString('fr-FR') + ' % / mois' : 'sans intérêts') + '<br>' + (c.ok ? 'Accessible jusqu’à ' + $(c.max) : c.why) + '</small></button>'; } h += '</div>'; }
  else { const D = LOANS[S.k], c = loanCheck(S.k), A = Math.max(D.min, Math.min(S.a || D.min, c.max || D.min)), m = loanMonthly(A, D.rate, D.months), tot = D.rate ? m * D.months : A;
    h += '<p class="ux"><b>' + D.n + '</b> — ' + D.why + '</p><p class="ux">Montant : <b>' + $(A) + '</b></p><input type="range" id="lamt" min="' + D.min + '" max="' + (c.max || D.min) + '" step="' + D.step + '" value="' + A + '" style="width:100%">';
    h += '<table class="ux" border="1" cellpadding="6" style="border-collapse:collapse;text-align:left"><tr><td>Durée</td><td>' + D.months + ' mois (1 mois = ' + ECO.MONTH_DAYS + ' jours de jeu)</td></tr><tr><td>Taux</td><td>' + (D.rate ? (D.rate * 100).toLocaleString('fr-FR') + ' % par mois' : 'sans intérêts') + '</td></tr><tr><td>Mensualité</td><td><b>' + $(m) + '</b></td></tr><tr><td>Total à rembourser</td><td><b>' + $(tot) + '</b></td></tr><tr><td>Coût des intérêts</td><td>' + $(tot - A) + '</td></tr></table>';
    h += '<p class="ux">Conditions : prélèvement automatique sur ton compte tous les ' + ECO.MONTH_DAYS + ' jours. Mensualité impayée : reportée avec une pénalité de ' + LOAN_PEN * 100 + ' % et nouveaux prêts bloqués jusqu’à régularisation. C’est une dette personnelle : elle reste due même si tu perds ton usine ou ton entreprise. Remboursement anticipé possible (capital restant, sans intérêts futurs).</p><label class="ux" style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="lread" style="width:22px;height:22px;flex:none"' + (S.read ? ' checked' : '') + '> J’ai lu les conditions de ce prêt.</label><div class="ug"><button class="uc" data-lback>← Retour</button><button class="uc" data-ltake ' + (S.read && c.ok ? '' : 'disabled') + '><b>Emprunter ' + $(A) + '</b></button></div>'; S.amt = A; }
  el.innerHTML = h + '</div>';
  el.querySelector('[data-x]').onclick = closeFactory;
  el.querySelectorAll('[data-lk]').forEach(b => b.onclick = () => { FAC.loan = { k: b.dataset.lk }; facRender(); });
  el.querySelectorAll('[data-lrepay]').forEach(b => b.onclick = () => { loanRepayNow(myLoans().find(l => l.id === b.dataset.lrepay)); facRender(); });
  const r = el.querySelector('#lamt'); if (r) r.oninput = () => { S.a = +r.value; facRender(); };
  const cb = el.querySelector('#lread'); if (cb) cb.onchange = () => { S.read = cb.checked; facRender(); };
  const bk = el.querySelector('[data-lback]'); if (bk) bk.onclick = () => { FAC.loan = {}; facRender(); };
  const tk = el.querySelector('[data-ltake]'); if (tk) tk.onclick = () => { if (loanTake(S.k, S.amt)) { FAC.loan = {}; banner('🏦 Prêt accordé', 1500); } facRender(); }; }
const DEBT_LIMIT = 500;       // the bank account may go down to -500 $ for automatic bills
const ARREST_LIMIT = 300;     // unpaid fines above this -> arrested
const PRISON_MIN = 30;        // game minutes behind bars
// automatic bills (rent, utilities, insurance, loan...) may overdraw the account up to the limit
function payBill(n, label) {
  if (M.money + L.bank - n < -DEBT_LIMIT) return false;
  const c = Math.min(Math.max(0, L.bank), n); L.bank -= c; n -= c; if (n > 0) { const m = Math.min(M.money, n); M.money -= m; n -= m; } if (n > 0) L.bank -= n;
  if (L.bank < 0) phoneNotify('🏦 Banque', 'Compte à découvert : ' + L.bank + ' $ (limite −' + DEBT_LIMIT + ' $)');
  updateMissionHud(); return true;
}
// ---- taxes: accrue every game day, paid at the town hall
// machine pictures (user-supplied): factory type → image set; versions without a picture show none
const MACH_IMG = { scierie: 'scierie', chimie: 'chimie', metal: 'presse', automobile: 'robot', agro: 'emball', mobilier: 'cnc' };
const MACH_HAS = { scierie: 3, chimie: 3, presse: 4, robot: 4, emball: 4, cnc: 4 };
function machImg(fac, lv) { const k = MACH_IMG[fac]; return k && lv < MACH_HAS[k] ? 'ui/mach/' + k + '_v' + (lv + 1) + '.png' : null; }
const MOTOR_IMG = { origine: 'ui/mach/moteur_origine.png', perf: 'ui/mach/moteur_perf.png', elec: 'ui/mach/moteur_elec.png' };
const TIRE_IMG = (i) => 'ui/mach/pneu_' + (i + 1) + '.png';
// §2.3 — taxe progressive selon la richesse (liquide + banque), en plus de la taxe de base ; tranches provisoires (P)
const WEALTH_TAX = [[5000, 0], [20000, 0.002], [100000, 0.005], [Infinity, 0.01]];
function wealthTax(w) { let r = 0; for (const [cap, k] of WEALTH_TAX) if (w <= cap) { r = k; break; } return Math.round(Math.max(0, w) * r); }
function updateTaxes() { if (L.taxDay == null) L.taxDay = GT.day; if (GT.day > L.taxDay) { const n = (GT.day - L.taxDay) * (8 + L.props.filter(p => p.own).length * 6 + wealthTax(M.money + L.bank)); L.taxDay = GT.day; L.taxes = (L.taxes || 0) + n; phoneNotify('🏛️ Impôts', 'Nouvel impôt : ' + n + ' $ (à payer à la mairie)'); } }
// ---- prison
function arrest() {
  if (L.prison) return; if (player.inCar) toggleCar();
  const p = doors.find(d => d.service === 'police'); if (!p) return;
  L.prison = { until: gameNow() + PRISON_MIN }; L.fines = 0; banner('🚓 Arrêté par la police : ' + PRISON_MIN + ' min de prison', 3000); phoneNotify('🚓 Police', 'Arrêté pour amendes impayées');
  jailIn(p);
}
function jailIn(p) { // (re)puts the player in the police cell; also used when he got out by another way (save loaded, taxi, menu…)
  if (L.prison.entering) return; L.prison.entering = true; if (player.inCar) toggleCar(); if (UI.open) closeMenu();
  inside = null; enterDoor(p).then(() => { L.prison && (L.prison.entering = false); if (inside) { const r = inside.room; player.pos.set(r.ox + 15, 0, r.oz + 2.2); } }).catch(() => { if (L.prison) L.prison.entering = false; });
}
function updatePrison() {
  if (!L.prison) { if (L.fines > ARREST_LIMIT && !inside && !UI.open) arrest(); return; }
  const left = L.prison.until - gameNow();
  const pd = doors.find(d => d.service === 'police');
  if (left > 0 && pd && !L.prison.entering && (!inside || inside.door !== pd)) { jailIn(pd); return; }
  if (inside && !L.prison.entering) { const r = inside.room; if (player.pos.x < r.ox + 12.6 || player.pos.x > r.ox + 17.6 || player.pos.z > r.oz + 4.0 || player.pos.z < r.oz + 0.2) player.pos.set(Math.min(Math.max(player.pos.x, r.ox + 12.8), r.ox + 17.4), 0, Math.max(Math.min(player.pos.z, r.oz + 3.8), r.oz + 0.4)); }
  if (left <= 0) { L.prison.free = true; L.prison = null; banner('🔓 Libéré', 2000); phoneNotify('🚓 Police', 'Tu es libre'); if (inside) exitInterior(true); }
  else if (Math.random() < 0.01) banner('⛓️ Prison : encore ' + Math.ceil(left) + ' min', 1200);
}
// ---- sirens on service vehicles (police, ambulance, fire): flashing lights, no fines while on duty
const SIREN_RE = /Police|Ambulance|Fire|SMAT/i;
const sirenLights = [new THREE.PointLight(0xff1a1a, 0, 18, 1.5), new THREE.PointLight(0x1a4dff, 0, 18, 1.5)];
sirenLights.forEach(l => scene.add(l));
function isServiceCar(c) { return c && SIREN_RE.test(c.obj.userData.name || c.name || ''); }
function sirenOn() { return player.inCar && isServiceCar(player.inCar) && (L.siren || J.task); }
function updateSirens(t) {
  const on = sirenOn();
  sirenLights.forEach((l, i) => { if (!on) { l.intensity = 0; return; } const o = player.inCar.obj, h = o.rotation.y, side = i ? 0.5 : -0.5; l.position.set(o.position.x + Math.cos(h) * side, o.position.y + 2.2, o.position.z - Math.sin(h) * side); l.intensity = (Math.floor(t * 6) % 2 === i) ? 40 : 0; });
}
// ---- vehicles sent to the player (tow truck, ambulance)
const callouts = [];
function callVehicle(model, label, onArrive) {
  if (!proto[model]) model = ['Ambulance', 'Ambulance_2_A', 'PickUp_3', 'PickUp_1'].find(m => proto[m]);
  const o = makeObject(model); const a = Math.random() * 6.28, R = 90;
  o.position.set(player.pos.x + Math.cos(a) * R, SW + 0.24, player.pos.z + Math.sin(a) * R); scene.add(o);
  callouts.push({ o, label, onArrive, t: 0 }); banner(label + ' en route…', 1800); phoneNotify('📞 ' + label, 'En route vers toi');
}
function updateCallouts(dt, t) {
  for (const c of callouts.slice()) {
    const tx = player.pos.x + 3, tz = player.pos.z + 2, dx = tx - c.o.position.x, dz = tz - c.o.position.z, d = Math.hypot(dx, dz);
    if (c.done) { c.t += dt; if (c.t > 6) { scene.remove(c.o); callouts.splice(callouts.indexOf(c), 1); } continue; }
    if (d < 2) { c.done = true; c.onArrive(); continue; }
    const s = Math.min(d, 16 * dt); c.o.position.x += dx / d * s; c.o.position.z += dz / d * s; c.o.rotation.y = Math.atan2(dx, dz); spinWheels(c.o, 16, dt);
    if (SIREN_RE.test(c.o.userData.name)) { const l = sirenLights[Math.floor(t * 6) % 2]; if (!sirenOn()) { l.position.set(c.o.position.x, 2.4, c.o.position.z); l.intensity = 40; sirenLights[1 - Math.floor(t * 6) % 2].intensity = 0; } }
  }
}
// ---- hotel: rooms for one night (studio: double bed, plants, table, TV)
// furniture orientation: which local direction is the 'front' of each model (seat side of a sofa, screen of a TV, front of a toilet...); default +Z
const FRONT = { TV: 1, I_TV: 1, I_Toilet: 1, I_Sofa: 1, I_Bed: 1, I_Bath: 1 };
function frontSign(n) { for (const k in FRONT) if (n.startsWith(k)) return FRONT[k]; return 1; }
function iface(n, x, z, dx, dz, y, col) { const r = Math.atan2(dx, dz) + (frontSign(n) < 0 ? Math.PI : 0); return iput(n, x, z, r, y, col); } // place n at (x,z) with its front looking along (dx,dz)
// hotel suite 10 x 7.5 m: bedroom (top left), bathroom (top right), living room with the entrance (bottom); real walls and doors between them
function buildHotelRoom() { // suite 12.5 x 10 m: bedroom (back left), hall with desk (back middle), bathroom (back right), living room across the front; the hall strip z 2.5..5 and the entrance stay free
  curRoom.wallName = pickExisting(IW); shell(5, 4, pickExisting(['I_Floor_05', 'I_Floor_08']), curRoom.wallName, 3);
  partition('x', 5, 0, 2, []);            // bedroom / living room wall (z = 5, x 0..5)
  partition('z', 5, 0, 2, [1]);           // bedroom door (x = 5, z 2.5..5)
  partition('z', 10, 0, 2, [1]);          // bathroom door (x = 10, z 2.5..5)
  partition('x', 5, 4, 5, []);            // bathroom / living room wall (z = 5, x 10..12.5)
  // bedroom
  iface(pickExisting(['I_Bed2_01', 'I_Bed2_02']), 2.5, 1.7, 0, 1); iput('I_Bed_Table_01', 0.6, 0.45); iput('I_Bed_Table_02', 4.4, 0.45); iput(pickExisting(['I_Lamp_03', 'I_Lamp_04']), 0.6, 0.45, 0, topOf('I_Bed_Table_01'), false);
  if (proto.R_StandShelf_1_A) iface('R_StandShelf_1_A', 0.45, 3.4, 1, 0); PLANT('small', 0.6, 4.5);
  // hall: writing desk against the back wall, chair tucked in front of it (corridor kept free)
  iput(pickExisting(['I_KitchenTable_01', 'I_KitchenTable_03']), 7.5, 0.9); iface('I_KitchenChair_01', 7.5, 1.75, 0, -1);
  // bathroom
  iface('I_Toilet_01', 11.2, 0.55, 0, 1); iface(pickExisting(['I_InteractiveSink_01', 'I_InteractiveSink_02', 'R_Sink_A']), 12.0, 1.9, -1, 0); if (proto.I_Mirror_01) iput('I_Mirror_01', 12.4, 1.9, -Math.PI / 2, 1.3, false);
  if (proto.I_Towel_01) iput('I_Towel_01', 11.9, 0.1, 0, 1.0, false);
  if (proto.I_Shower_01) iface('I_Shower_01', 11.75, 4.0, -1, 0); else if (proto.I_Bath) iface('I_Bath', 11.6, 4.0, -1, 0); // shower in the back corner of the bathroom
  // living room: TV against the west wall, sofa facing it; plants in the corners away from the entrance
  iface('I_RoomTable_01', 0.55, 7.5, 1, 0); iface('I_TV', 0.55, 7.5, 1, 0, topOf('I_RoomTable_01'), false);
  iface(pickExisting(['I_Sofa_06', 'I_Sofa_04']), 3.6, 7.5, -1, 0);
  PLANT('large', 12.0, 5.6); PLANT('medium', 0.6, 9.4);
  curRoom.spots = { bed: new THREE.Vector3(curRoom.ox + 2.5, 0, curRoom.oz + 3.0) }; curRoom.hotel = true;
}
const HOTEL_NIGHT = 45;
function hotelMenu(door) { // hotel reception: nights only (no flats, no lease)
  const now = gameNow(), mine = L.hotel && L.hotel.until > now, nights = mine ? Math.max(1, Math.round((L.hotel.until - now) / 1440)) : 0;
  const checkout = n => (Math.floor(now / 1440) + n) * 1440 + 11 * 60; // leaving at 11:00 after the last night
  const book = n => { const p = n >= 7 ? Math.round(HOTEL_NIGHT * n * 0.8) : n >= 3 ? Math.round(HOTEL_NIGHT * n * 0.9) : HOTEL_NIGHT * n; return { p, fn: () => { if (!payMoney(p)) return; const base = mine ? Math.floor(L.hotel.until / 1440) - Math.floor(now / 1440) : 0; L.hotel = { until: checkout(base + n), door: door.id }; phoneNotify('🏨 Hôtel', 'Chambre réservée : ' + n + ' nuit(s) de plus, départ à 11 h'); menu(() => hotelMenu(door)); }, keep: true }; };
  const rows = [{ sep: mine ? '🔑 Ta chambre : départ le jour ' + Math.floor(L.hotel.until / 1440) + ' à 11 h (' + nights + ' nuit(s) restante(s))' : 'Chambre studio : lit double, TV, coin salon · départ à 11 h' }];
  for (const n of [1, 3, 7]) { const b = book(n); rows.push({ t: (mine ? '➕ Prolonger de ' : '🛏️ Réserver ') + n + ' nuit' + (n > 1 ? 's' : '') + ' — ' + b.p + ' $' + (n >= 3 ? ' (' + (n >= 7 ? '-20' : '-10') + ' %)' : ''), fn: b.fn, keep: true }); }
  rows.push({ t: '🛗 Monter à ma chambre', dis: !mine, fn: () => { closeMenu(); inside = null; enterDoor(hotelRoomDoor(door)); }, keep: false });
  if (mine) rows.push({ t: '🧳 Libérer la chambre (sans remboursement)', fn: () => { L.hotel = null; phoneNotify('🏨 Hôtel', 'Chambre libérée'); menu(() => hotelMenu(door)); }, keep: true });
  openMenu('🏨 Hôtel — réception', rows, 'Nuits d’hôtel uniquement : l’hôtel ne loue pas d’appartement.');
}
function hotelRoomDoor(d) { if (!d.room) d.room = { id: 80000 + d.id, type: 'hotelroom', of: d, x: d.x, z: d.z, out: d.out, built: null, _viaLobby: true }; return d.room; }
// ---- big map: tap to choose a destination (GPS) or to send the taxi there
function openBigMap(mode) { // full-screen map of the whole world (5 towns, motorways, roads, villages): pinch / wheel to zoom, drag to pan, tap a destination, ✕ to come back
  togglePhone(false);
  const ov = document.createElement('div'); ov.id = 'bigmap'; ov.innerHTML = '<div class="bmh"><b></b><span class="bmz"><button data-z="1.5">＋</button><button data-z="0.67">－</button></span><button class="bmx">✕</button></div><canvas></canvas>';
  document.body.append(ov); UI.open = true; keys.clear(); if (document.pointerLockElement) document.exitPointerLock();
  ov.querySelector('b').textContent = mode === 'taxi' ? '🚕 Touche l’endroit où le taxi doit t’emmener' : '📍 Touche une destination (tes biens en jaune)';
  const c = ov.querySelector('canvas'), dpr = Math.min(2, devicePixelRatio || 1); let CW = 0, CH = 0;
  let E = HALF + 100; for (const r of WORLD_ROADS) for (const p of r.pts) E = Math.max(E, Math.abs(p[0]) + 150, Math.abs(p[1]) + 150);
  const V = { x: player.pos.x, z: player.pos.z, s: 1 }; // view centre (world) and pixels per metre
  const fit = () => { const hh = ov.querySelector('.bmh').offsetHeight || 44; CW = innerWidth - 16; CH = innerHeight - hh - 20; c.style.width = CW + 'px'; c.style.height = CH + 'px'; c.width = CW * dpr; c.height = CH * dpr; };
  const minS = () => Math.min(CW, CH) / (2 * E);
  const w2s = (x, z) => [(x - V.x) * V.s + CW / 2, (z - V.z) * V.s + CH / 2], s2w = (px, pz) => [(px - CW / 2) / V.s + V.x, (pz - CH / 2) / V.s + V.z];
  const draw = () => { const g = c.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = '#78b955'; g.fillRect(0, 0, CW, CH);
    const box = (x0, z0, x1, z1, col) => { const [a, b] = w2s(x0, z0), [a2, b2] = w2s(x1, z1); g.fillStyle = col; g.fillRect(a, b, a2 - a, b2 - b); };
    box(-HALF, -HALF, HALF, HALF, '#c9ccd6'); for (const T of TOWNS) box(T.x - T.h, T.z - T.h, T.x + T.h, T.z + T.h, '#c9ccd6');
    g.fillStyle = 'rgba(40,44,60,.5)'; if (V.s > 0.25) for (const p of placed) { const [a, b] = w2s(p.x0, p.z0); g.fillRect(a, b, Math.max(1, (p.x1 - p.x0) * V.s), Math.max(1, (p.z1 - p.z0) * V.s)); }
    g.lineCap = 'round'; for (const r of WORLD_ROADS) { if (r.rail) continue; g.strokeStyle = r.hw ? '#f5b041' : '#3c3f47'; g.lineWidth = Math.max(r.hw ? 3 : 2, r.w * V.s); g.beginPath(); r.pts.forEach((p, k2) => { const [a, b] = w2s(p[0], p[1]); k2 ? g.lineTo(a, b) : g.moveTo(a, b); }); g.stroke(); }
    const dot = (x, z, col, r, txt) => { const [a, b] = w2s(x, z); g.fillStyle = col; g.beginPath(); g.arc(a, b, r, 0, 7); g.fill(); if (txt) { g.font = 'bold 13px sans-serif'; g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 3; g.strokeText(txt, a + r + 3, b + 4); g.fillText(txt, a + r + 3, b + 4); } };
    for (const [n, x, z] of [['Ville Principale', 0, 0], ...Object.entries(WORLD.cities).map(([k2, q]) => [CITY_NAME[k2], q[0], q[1]]), ...WORLD.villages.map(v => [v.n, v.road[v.road.length - 1][0], v.road[v.road.length - 1][1]])]) dot(x, z, 'rgba(0,0,0,0)', 0, n);
    if (V.s > 0.12) for (const [n, x, z] of destinations()) dot(x, z, 'rgba(255,255,255,.9)', 5, V.s > 0.35 ? n : '');
    for (const p of L.props) { const u = doors[p.uid]; if (u) dot(u.x, u.z, '#ffd54f', 7, '🏠'); }
    dot(player.pos.x, player.pos.z, '#e53935', 7, 'Moi'); };
  const zoom = (f, px = CW / 2, pz = CH / 2) => { const [wx, wz] = s2w(px, pz); V.s = Math.max(minS(), Math.min(3, V.s * f)); V.x = wx - (px - CW / 2) / V.s; V.z = wz - (pz - CH / 2) / V.s; draw(); };
  fit(); V.s = Q.get('world') ? minS() : Math.max(minS(), 0.6); if (Q.get('world')) { V.x = 0; V.z = 0; } draw();
  const onResize = () => { fit(); V.s = Math.max(minS(), V.s); draw(); }; addEventListener('resize', onResize);
  const close = () => { removeEventListener('resize', onResize); ov.remove(); UI.open = false; };
  ov.querySelector('.bmx').onclick = close; ov.querySelectorAll('.bmz button').forEach(b => b.onclick = () => zoom(+b.dataset.z));
  c.addEventListener('wheel', (e) => { e.preventDefault(); const r = c.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1.2 : 0.83, e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  const pts = new Map(); let moved = 0, pinch = 0;
  c.addEventListener('pointerdown', (e) => { c.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); moved = 0; if (pts.size === 2) { const [p1, p2] = [...pts.values()]; pinch = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]); } });
  c.addEventListener('pointermove', (e) => { const o = pts.get(e.pointerId); if (!o) return; const n = [e.clientX, e.clientY];
    if (pts.size === 1) { V.x -= (n[0] - o[0]) / V.s; V.z -= (n[1] - o[1]) / V.s; moved += Math.abs(n[0] - o[0]) + Math.abs(n[1] - o[1]); pts.set(e.pointerId, n); draw(); }
    else { pts.set(e.pointerId, n); const [p1, p2] = [...pts.values()], d = Math.hypot(p1[0] - p2[0], p1[1] - p2[1]), r = c.getBoundingClientRect(); if (pinch) zoom(d / pinch, (p1[0] + p2[0]) / 2 - r.left, (p1[1] + p2[1]) / 2 - r.top); pinch = d; moved = 99; } });
  const up = (e) => { const was = pts.size; pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; if (was !== 1 || moved > 8) return;
    const r = c.getBoundingClientRect(), [x, z] = s2w(e.clientX - r.left, e.clientY - r.top);
    const near = [...destinations(), ...L.props.map(p => ['🏠 Appartement ' + doors[p.uid].label, doors[p.uid].x, doors[p.uid].z])].sort((a, b) => Math.hypot(a[1] - x, a[2] - z) - Math.hypot(b[1] - x, b[2] - z))[0];
    const pickN = near && Math.hypot(near[1] - x, near[2] - z) < 14 / V.s + 10 ? near : ['📍 Point choisi', x, z];
    close();
    if (mode === 'taxi') { banner('Le taxi ne va qu’aux destinations de la liste', 1500); }
    else gpsSet(pickN[1], pickN[2], pickN[0]); };
  c.addEventListener('pointerup', up); c.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); pinch = 0; });
}
// ================================================================ LOWPOLY VEHICLE MEGA PACK: catalogue (price, power, consumption, electric, business-only), lazy loading
let VCAT = [];
const VCATN = { car: 'Voitures', race: 'Sport & course', emergency: 'Urgence & service', truck: 'Camions & bus', bike: 'Deux-roues', construction: 'Chantier & ferme' };
function hv(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } const x = Math.sin(h) * 43758.5453; return x - Math.floor(x); }
function vehSpecs(n, cat) {
  const r = hv(n), r2 = hv(n + 'x');
  const B = { car: [6000, 26000, 70, 190, 4.5, 8.5, 5, 380], race: [30000, 160000, 250, 650, 9, 16, 2, 120], emergency: [35000, 90000, 150, 380, 9, 18, 4, 900], truck: [45000, 160000, 230, 520, 22, 38, 3, 12000], bike: [800, 9000, 5, 90, 1.8, 4.5, 2, 20], construction: [40000, 140000, 120, 420, 15, 30, 1, 2000] }[cat];
  const electric = (cat === 'car' && r2 < 0.25) || (cat === 'bike' && r2 < 0.4);
  const price = Math.round((B[0] + (B[1] - B[0]) * r) / 50) * 50;
  return { price, power: Math.round(B[2] + (B[3] - B[2]) * r), cons: electric ? +(12 + 10 * r).toFixed(1) : +(B[4] + (B[5] - B[4]) * r).toFixed(1), electric,
    seats: B[6], trunk: Math.round(B[7] * (0.7 + 0.6 * r2)), business: cat === 'truck' || cat === 'construction' || cat === 'emergency' };
}
async function loadVCat() {
  try { const info = await (await fetch(BASE + 'vmp/info.json')).json(); VCAT = info.map(i => ({ n: i.n, cat: i.cat, ...vehSpecs(i.n, i.cat) })); } catch (e) { VCAT = []; }
}
const vLoading = {};
function loadVeh(n) {
  if (proto['V_' + n]) return Promise.resolve();
  return vLoading[n] = vLoading[n] || new GLTFLoader().loadAsync(BASE + 'vmp/' + n + '.glb').then(g => {
    const root = g.scene; root.updateMatrixWorld(true);
    let bb = new THREE.Box3().setFromObject(root); const s = bb.getSize(new THREE.Vector3());
    const wrap = new THREE.Group(); wrap.add(root); if (s.x > s.z) root.rotation.y = Math.PI / 2;
    const cat = (VCAT.find(v => v.n === n) || {}).cat, LEN = { car: 4.3, race: 4.6, emergency: 5.6, truck: 9.5, bike: 2.0, construction: 7 }[cat] || 4.3; wrap.scale.setScalar(LEN / Math.max(s.x, s.z)); wrap.updateMatrixWorld(true);
    bb = new THREE.Box3().setFromObject(wrap); const c = bb.getCenter(new THREE.Vector3()); root.position.set(-c.x, -bb.min.y - 0.24, -c.z); wrap.updateMatrixWorld(true);
    const parts = []; wrap.traverse(o => { if (!o.isMesh) return; const mats = Array.isArray(o.material) ? o.material : [o.material]; parts.push({ geo: o.geometry, mat: mats[0], mtx: o.matrixWorld.clone(), wheel: /wheel/i.test(o.name) || /wheel/i.test(o.parent && o.parent.name || '') }); });
    proto['V_' + n] = { parts: mergeParts(parts), bb: new THREE.Box3().setFromObject(wrap) };
  }).catch(e => console.warn('vmp', n, e));
}
const DSTATE = { cat: 'car', page: 0, sel: null };
async function dealerUI2(d) {
  UI.open = true; keys.clear(); if (document.pointerLockElement) document.exitPointerLock();
  const m = document.getElementById('menu'); m.style.display = 'flex'; m.innerHTML = ''; m._refresh = null;
  const h = document.createElement('div'); h.className = 'mh'; h.innerHTML = '<b>🚗 Concession — catalogue · ' + CITY_NAME[cityKeyAt(d.x, d.z)] + ' (★ = exclusivité de la ville)</b><span>💵 ' + M.money + ' $ · 🏦 ' + L.bank + ' $</span>'; m.append(h);
  const tabs = document.createElement('div'); tabs.className = 'dtabs'; m.append(tabs);
  for (const [k, lab] of Object.entries(VCATN)) { const b = document.createElement('button'); b.textContent = lab; b.className = DSTATE.cat === k ? 'on' : ''; b.onclick = () => { DSTATE.cat = k; DSTATE.page = 0; dealerUI2(d); }; tabs.append(b); }
  if (!L.permis) { const p = document.createElement('p'); p.textContent = '⚠️ Il te faut le permis de conduire (mairie) pour acheter.'; m.append(p); }
  const list = VCAT.filter(v => v.cat === DSTATE.cat && soldHere(v.n, d.x, d.z)), PER = 8, pages = Math.max(1, Math.ceil(list.length / PER)), page = list.slice(DSTATE.page * PER, DSTATE.page * PER + PER);
  const grid = document.createElement('div'); grid.className = 'dgrid'; m.append(grid);
  await Promise.all(page.map(v => loadVeh(v.n)));
  for (const v of page) {
    const c = document.createElement('div'); c.className = 'dcar';
    c.innerHTML = '<img src="' + carThumb('V_' + v.n) + '"><b></b><ul><li>💰 ' + v.price.toLocaleString('fr-FR') + ' $</li><li>⚡ Puissance : ' + v.power + ' ch</li><li>' + (v.electric ? '🔋 Électrique : ' + v.cons + ' kWh/100 km' : '⛽ Consommation : ' + v.cons + ' L/100 km') + '</li><li>💺 Places : ' + v.seats + ' · 🧳 ' + v.trunk + ' L</li>' + (v.business ? '<li>🏢 Réservé aux entreprises</li>' : '') + '</ul>';
    c.querySelector('b').textContent = (exclusiveCity(v.n) ? '★ ' : '') + v.n.replace(/_/g, ' ');
    const btn = document.createElement('button'); btn.textContent = v.business ? 'Entreprises uniquement' : 'Choisir'; btn.disabled = !L.permis || v.business;
    btn.onclick = () => { btn.textContent = 'Confirmer l’achat (' + v.price.toLocaleString('fr-FR') + ' $)'; btn.onclick = () => { if (!payMoney(v.price)) return; buyVeh(d, v); closeMenu(); }; };
    c.append(btn); grid.append(c);
  }
  const nav = document.createElement('div'); nav.className = 'dnav';
  const prev = document.createElement('button'); prev.textContent = '◀'; prev.disabled = DSTATE.page === 0; prev.onclick = () => { DSTATE.page--; dealerUI2(d); };
  const lab = document.createElement('span'); lab.textContent = 'Page ' + (DSTATE.page + 1) + ' / ' + pages + ' · ' + list.length + ' véhicules';
  const next = document.createElement('button'); next.textContent = '▶'; next.disabled = DSTATE.page >= pages - 1; next.onclick = () => { DSTATE.page++; dealerUI2(d); };
  nav.append(prev, lab, next); m.append(nav);
  const cl = document.createElement('button'); cl.className = 'mc'; cl.textContent = 'Fermer (Échap)'; cl.onclick = closeMenu; m.append(cl);
}
// ---- vehicles (GDD §6, §9, §10): engine wear, tyres (4 ranges), motorisation, colour, accident damage by impact speed; values provisional (P)
const TIRES = [{ n: 'Petit prix', life: 60, cons: 1, p: 120 }, { n: 'Moyen prix', life: 90, cons: 1.03, p: 240 }, { n: 'Haut de gamme', life: 140, cons: 1.07, p: 480 }, { n: 'Très haut de gamme', life: 200, cons: 1.1, p: 900 }]; // life = km until 0 %
const TIRE_FIT = 40, TIRE_TAX = 0.2;
const MOTORS = { origine: { n: 'Moteur d’origine', p: 900, perf: 1, cons: 1, wear: 0.5 }, perf: { n: 'Moteur plus performant', p: 3500, perf: 1.25, cons: 1.3, wear: 0.8 }, elec: { n: 'Motorisation électrique', p: 6000, perf: 1.05, cons: 0.6, wear: 0.3 } }; // wear = % per km
const CAR_COLORS = [['Origine', null], ['Rouge', 0xff6b6b], ['Bleu', 0x6b9bff], ['Vert', 0x7bd67b], ['Jaune', 0xffe066], ['Noir', 0x555555], ['Blanc', 0xffffff]];
function carInit(c) { if (c.tire == null) c.tire = 100; if (c.tg == null) c.tg = 1; if (!c.mot) c.mot = c.electric ? 'elec' : 'origine'; if (c.km == null) c.km = 0; if (c.hp == null) c.hp = 100; return c; }
function carWear(c, dt) { carInit(c); const d = Math.abs(c.speed) * dt / 1000; if (!d) return; c.km += d; c.tire = Math.max(0, c.tire - d / TIRES[c.tg].life * 100); c.hp = Math.max(0, c.hp - d * MOTORS[c.mot].wear); }
function crashDamage(c, kmh) { carInit(c); const dmg = kmh < 20 ? 0 : kmh < 50 ? 5 : kmh < 90 ? 15 : kmh < 150 ? 40 : 100; if (dmg) { c.hp = Math.max(0, c.hp - dmg); c.tire = Math.max(0, c.tire - dmg); } return dmg; } // §10.4: tiers of impact speed, from 20 km/h
function paintCar(c, col) { c.color = col; c.obj.traverse(o => { if (!o.isMesh) return; if (!o.userData.mat0) { o.userData.mat0 = o.material; o.material = [].concat(o.material).map(m => m.clone()); if (o.material.length === 1) o.material = o.material[0]; } [].concat(o.material).forEach((m, i) => { const m0 = [].concat(o.userData.mat0)[i]; m.color.copy(m0.color); if (col != null) m.color.multiply(new THREE.Color(col)); }); }); }
function vehicleMenu(c) { // §6.1: one management screen per vehicle
  carInit(c); menu(() => { const T = TIRES[c.tg], Mo = MOTORS[c.mot]; openMenu('🚗 ' + (c.name || 'Véhicule'), [
    { sep: 'État' }, { pic: MOTOR_IMG[c.mot], t: '⚙️ Moteur : ' + Math.round(c.hp) + ' % — ' + Mo.n, fn: () => {} }, { pic: TIRE_IMG(c.tg), t: '🛞 Pneus : ' + Math.round(c.tire) + ' % — ' + T.n, fn: () => {} },
    { t: (c.mot === 'elec' ? '🔋 Charge : ' : '⛽ Carburant : ') + Math.round(c.fuel ?? 100) + ' % — consommation ×' + (Mo.cons * T.cons).toFixed(2), fn: () => {} }, { t: '📏 Compteur : ' + c.km.toFixed(1) + ' km', fn: () => {} },
    { sep: 'Entretien' }, { t: '🔧 Réparations, moteur et pneus : au garage (atelier de la ville)', fn: () => { const s = nearestSpot('garage'); if (s) { L.gps = s.pos.clone(); L.gpsLabel = 'Garage'; } } }],
    'Moteur : usure à l’utilisation. Pneus : usure selon les kilomètres et leur gamme. À 0 % de moteur, le véhicule fume et n’avance plus.'); });
}
function garageMenu(first) { // §9 / §10.1: the garage interface lists the vehicles, the one used most recently first
  const list = (L.owned || []).slice().sort((a, b) => (b === first) - (a === first) || (b.used || 0) - (a.used || 0));
  if (!list.length) { banner('Aucun véhicule à toi', 1400); return; }
  menu(() => { const c = carInit(GAR.sel && list.includes(GAR.sel) ? GAR.sel : list[0]); GAR.sel = c; const r = [{ sep: 'Véhicule' }];
    for (const v of list) r.push({ t: (v === c ? '✅ ' : '🚗 ') + (v.name || 'Véhicule') + ' — moteur ' + Math.round(carInit(v).hp) + ' % · pneus ' + Math.round(v.tire) + ' %', fn: () => { GAR.sel = v; } });
    const miss = 100 - c.hp, repP = Math.ceil(miss * 0.5 * 6);
    r.push({ sep: '⚙️ Moteur (' + Math.round(c.hp) + ' % · ' + MOTORS[c.mot].n + ')' }, { t: '🔧 Réparer le moteur (rend 50 % de l’usure) — ' + repP + ' $', dis: miss < 1, fn: () => { if (payMoney(repP)) c.hp = Math.min(100, c.hp + miss * 0.5); } });
    for (const [k, Mo] of Object.entries(MOTORS)) r.push({ pic: MOTOR_IMG[k], t: '🔩 ' + (k === c.mot ? 'Remplacer par un ' + Mo.n.toLowerCase() + ' neuf' : 'Installer : ' + Mo.n) + ' (perf ×' + Mo.perf + ', conso ×' + Mo.cons + ') — ' + Mo.p + ' $', fn: () => { if (payMoney(Mo.p)) { c.mot = k; c.hp = 100; c.electric = k === 'elec'; } } });
    r.push({ sep: '🛞 Pneus (' + Math.round(c.tire) + ' % · ' + TIRES[c.tg].n + ')' });
    TIRES.forEach((T, i) => { const tot = Math.round((T.p + TIRE_FIT) * (1 + TIRE_TAX)); r.push({ pic: TIRE_IMG(i), t: '🛞 ' + T.n + ' (pneus ' + T.p + ' $ + pose ' + TIRE_FIT + ' $ + taxes ' + Math.round(TIRE_TAX * 100) + ' %, durée ' + T.life + ' km, conso ×' + T.cons + ') — ' + tot + ' $', fn: () => { if (payMoney(tot)) { c.tg = i; c.tire = 100; } } }); });
    openMenu('🔧 Garage', r, 'Choisis le véhicule, puis la réparation ou la pièce : le prix s’affiche avant de confirmer.'); });
}
const GAR = { sel: null };
async function buyVeh(d, v, pos) {
  await loadVeh(v.n); const o = makeObject('V_' + v.n);
  if (pos) { o.position.set(pos.x, SW + 0.24, pos.z); o.rotation.y = pos.r || 0; }
  else { o.position.set(d.x + d.out[0] * 3 + d.out[1] * 5, SW + 0.24, d.z + d.out[1] * 3 + d.out[0] * 5); o.rotation.y = Math.atan2(d.out[1], -d.out[0]); }
  scene.add(o);
  const car = { obj: o, speed: 0, owned: true, fuel: 100, hp: 100, name: v.n.replace(/_/g, ' '), vmp: v.n, power: v.power, cons: v.cons, electric: v.electric };
  parkedPlayerCars.push(car); L.owned.push(car);
  if (!pos) { banner('🚗 ' + car.name + ' achetée, garée devant la concession', 2000); phoneNotify('🚗 Concession', car.name + ' achetée'); }
  return car;
}
// ================================================================ PARKING BARRIERS, PAID ZONE, LOBBIES, PHONE
// ---- lifting barrier (RoadStop_1_A from the city pack: the arm is its own node, we pivot it)
const gates = [];
function makeGate(x, z, rot, lot) {
  if (!proto.RoadStop_1_A) return null;
  const g = makeObject('RoadStop_1_A');
  let arm = null, best = 0;
  for (const m of g.children) { m.geometry.computeBoundingBox(); const b = m.geometry.boundingBox.clone().applyMatrix4(m.matrix); const s = b.max.z - b.min.z; if (s > best) { best = s; arm = m; } }
  let pivot = null;
  if (arm && best > 2) {
    arm.geometry.computeBoundingBox(); const b = arm.geometry.boundingBox.clone().applyMatrix4(arm.matrix);
    pivot = new THREE.Group(); pivot.position.set((b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, b.min.z);
    g.remove(arm); arm.position.sub(pivot.position); pivot.add(arm); g.add(pivot);
  }
  g.position.set(x, SW, z); g.rotation.y = rot; scene.add(g);
  const gate = { g, pivot, lift: 0, open: 0, x, z, rot, len: best || 3.3, lot };
  gates.push(gate); return gate;
}
// world-space segment covered by the arm
function gateSeg(gt) { const dx = Math.sin(gt.rot), dz = Math.cos(gt.rot); return [gt.x, gt.z, gt.x + dx * gt.len, gt.z + dz * gt.len]; }
function distSeg(px, pz, [ax, az, bx, bz]) { const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz))); return Math.hypot(px - ax - vx * t, pz - az - vz * t); }
function nearGate(maxD = 5) {
  if (!player.inCar) return null; const o = player.inCar.obj.position; let best = null, bd = maxD;
  for (const gt of gates) { const d = distSeg(o.x, o.z, gateSeg(gt)); if (d < bd) { bd = d; best = gt; } } return best;
}
function openGate(gt) { for (const o of gates) if (o.lot === gt.lot) o.open = 6; }
function updateGates(dt) {
  const ng = nearGate(7);
  if (ng && (L.lotTicket === ng.lot || (ng.lot.priv && ng.lot.access()))) openGate(ng);
  if (L.lotTicket && player.inCar) { const o = player.inCar.obj.position; if (Math.hypot(o.x - L.lotTicket.x, o.z - L.lotTicket.z) > 60) L.lotTicket = null; }
  for (const gt of gates) {
    if (gt.lot.toll) { // one arm per lane: up only for the car that paid in that lane, down again as soon as it is through (or gone)
      if (gt.paid) { const c = player.inCar, d = c ? distSeg(c.obj.position.x, c.obj.position.z, gateSeg(gt)) : 99; if (d < 2.5) gt.near = 1; if (d > 7 || (gt.near && d > 4)) { gt.paid = false; gt.near = 0; } }
      gt.open = gt.paid || gt.npcBy ? 1 : 0;
    } else
    gt.open = Math.max(0, gt.open - dt);
    gt.lift += ((gt.open > 0 ? 1 : 0) - gt.lift) * Math.min(1, dt * 3);
    if (gt.pivot) gt.pivot.rotation.x = -1.45 * gt.lift;
  }
}
// called from updatePlayerCar after movement: a closed arm is solid for the player's car
function gateBlock(car) {
  const o = car.obj.position; let hit = false;
  for (const gt of gates) {
    if (gt.lift > 0.8) continue;
    const s = gateSeg(gt); const d = distSeg(o.x, o.z, s);
    if (d < 1.4) { const nx = Math.cos(gt.rot), nz = -Math.sin(gt.rot); const side = Math.sign((o.x - gt.x) * nx + (o.z - gt.z) * nz) || 1; o.x += nx * side * (1.4 - d); o.z += nz * side * (1.4 - d); hit = true; }
  }
  if (hit) car.speed = 0;
  return hit;
}
const LOT_PRICE = 5;
function gateAction() {
  const gt = nearGate(5); if (!gt || L.lotTicket === gt.lot) return false;
  if (gt.lot.toll) { if (Math.abs(player.inCar.speed) > 1) { banner('Arrête-toi au péage', 1200); return true; } if (M.money + L.bank < TOLL) { banner('Pas assez d’argent pour le péage : la barrière reste fermée', 1800); return true; } if (!payMoney(TOLL)) return true; gt.paid = true; gt.open = 1; banner('🛣️ Péage payé (−' + TOLL + ' $)', 1600); return true; }
  if (gt.lot.priv) { if (!gt.lot.access()) banner('🔒 Accès privé · ' + gt.lot.label + ' : réservé aux locataires / propriétaires', 1800); return true; }
  if (Math.abs(player.inCar.speed) > 1) { banner('Arrête-toi devant la barrière', 1200); return true; }
  if (!payMoney(LOT_PRICE)) return true;
  L.lotTicket = gt.lot; openGate(gt); banner('🅿️ Ticket parking payé (−' + LOT_PRICE + ' $) · la barrière se lève', 1800); phoneNotify('🅿️ Parking', 'Ticket payé : ' + LOT_PRICE + ' $'); return true;
}
const TOLL = 5;
function gatePrompt() { const gt = nearGate(5); if (gt && gt.lot.toll) return gt.open > 0 ? '' : M.money + L.bank < TOLL ? 'Pas assez d’argent pour le péage (' + TOLL + ' $)' : 'E : payer le péage (' + TOLL + ' $)'; if (gt && gt.lot.priv) return gt.lot.access() ? '' : '🔒 Accès privé · ' + gt.lot.label; return gt && L.lotTicket !== gt.lot ? 'E : payer le parking (' + LOT_PRICE + ' $) · la barrière se lève' : ''; }

// ---- paid street parking zone (city centre)
const PAID = { x0: 0, z0: 0, x1: 0, z1: 0, price: 3 };
function initPaidZone() { PAID.x0 = blockC(5) - 28; PAID.x1 = blockC(8) + 28; PAID.z0 = blockC(5) - 28; PAID.z1 = blockC(8) + 28; }
function inPaid(x, z) { return x > PAID.x0 && x < PAID.x1 && z > PAID.z0 && z < PAID.z1; }
// L.street = { car, x, z, paidUntil (game minutes absolute), since }
function gameNow() { return GT.day * 1440 + GT.min; }
// ---- impound (fourrière): a player car left badly parked for 2 minutes gets a fine and is towed; it is given back at a police station once the fine is paid
const IMPOUND_FINE = 75, IMPOUND_DELAY = 120; let BAYS = null;
function badlyParked(car) {
  const p = car.obj.position;
  if (lotsParking.some(l => Math.abs(p.x - l.x) < 21 && Math.abs(p.z - l.z) < 21)) return false;
  if (jobLots.some(l => Math.abs(p.x - l.cx) < 20 && Math.abs(p.z - l.cz) < 20)) return false;
  if (Math.abs(p.x) > HALF + 2 || Math.abs(p.z) > HALF + 2) return false; // countryside (farm, quarry)
  if (!BAYS) BAYS = parkedSpots.map(s => [s.x, s.z]).concat(L.impoundBays || []);
  if (BAYS.some(([x, z]) => Math.abs(p.x - x) < 2.6 && Math.abs(p.z - z) < 2.6)) return false; // in a parking bay
  if (ticketUntil(car) > gameNow()) return false;
  return true;
}
function updateImpound(dt) {
  for (const car of parkedPlayerCars.slice()) {
    if (!car.owned || player.inCar === car) { car.badT = 0; continue; }
    const p = car.obj.position; if (car.badAt && Math.hypot(p.x - car.badAt[0], p.z - car.badAt[1]) > 2) car.badT = 0;
    if (!car.badT) { if (!badlyParked(car)) continue; car.badT = 0.001; car.badAt = [p.x, p.z]; phoneNotify('🚓 Police', 'Ton véhicule est mal stationné : déplace-le dans les 2 minutes ou il part en fourrière'); continue; }
    car.badT += dt;
    if (car.badT > IMPOUND_DELAY) {
      car.badT = 0; scene.remove(car.obj); parkedPlayerCars.splice(parkedPlayerCars.indexOf(car), 1);
      (L.impound = L.impound || []).push({ car, fine: IMPOUND_FINE }); if (L.street && L.street.car === car) L.street = null;
      phoneNotify('🚨 Fourrière', (car.name || 'Ton véhicule') + ' a été enlevé · amende ' + IMPOUND_FINE + ' $ · récupère-le au commissariat'); banner('🚨 Ton véhicule est parti en fourrière (amende ' + IMPOUND_FINE + ' $)', 3500);
    }
  }
}
function impoundRows(door) {
  const r = [{ sep: '🚗 Fourrière' + ((L.impound || []).length ? '' : ' : aucun de tes véhicules') }];
  for (const it of (L.impound || [])) r.push({ t: 'Récupérer ' + (it.car.name || 'mon véhicule') + ' — payer ' + it.fine + ' $', fn: () => {
    if (!payMoney(it.fine)) return; L.impound.splice(L.impound.indexOf(it), 1);
    const dx = door.x + door.out[0] * 5 + door.out[1] * 6, dz = door.z + door.out[1] * 5 - door.out[0] * 6; it.car.obj.position.set(dx, SW + 0.24, dz); it.car.obj.rotation.y = Math.atan2(door.out[0], door.out[1]); scene.add(it.car.obj); parkedPlayerCars.push(it.car);
    (L.impoundBays = L.impoundBays || []).push([dx, dz]); BAYS = null; closeMenu(); exitInterior && inside && exitInterior(true); gpsSet(dx, dz, '🚗 ' + (it.car.name || 'Mon véhicule')); banner('✅ Véhicule rendu : il t’attend devant le commissariat', 2600);
  } });
  return r;
}
// a red light is only fined if a police car sees it (traffic patrols and parked patrol cars, within the radius)
function policeWitness(p, R) {
  const isCop = o => /Police/i.test(o.userData.name || '');
  for (const c of cars) if (isCop(c.obj) && c.obj.parent && c.obj.position.distanceTo(p) < R) return c;
  for (const o of scene.children) if (o.isGroup && isCop(o) && o.position.distanceTo(p) < R) return o;
  return null;
}
// damaged engine: smoke from the bonnet below 35 %, breakdown at 0 % (only a tow truck can fix it)
const smokeMat = new THREE.MeshBasicMaterial({ color: 0x6b6b6b, transparent: true, opacity: 0.55, depthWrite: false });
function carSmoke(car, dt) {
  const bad = (car.hp ?? 100) < 35;
  if (bad && !car.smk) { const g = new THREE.Group(), bb = new THREE.Box3().setFromObject(car.obj), zf = car.obj.worldToLocal(new THREE.Vector3(car.obj.position.x - Math.sin(car.obj.rotation.y) * 1.5, 0, car.obj.position.z - Math.cos(car.obj.rotation.y) * 1.5)).z; g.position.set(0, bb.max.y - car.obj.position.y - 0.2, zf); for (let k = 0; k < 7; k++) { const s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.25, 0), smokeMat); s.userData.t = k / 7; g.add(s); } car.obj.add(g); car.smk = g; }
  if (!bad && car.smk) { car.obj.remove(car.smk); car.smk = null; }
  if (car.smk) for (const s of car.smk.children) { s.userData.t = (s.userData.t + dt * (car.hp <= 0 ? 0.6 : 0.4)) % 1; const k = s.userData.t; s.position.set(Math.sin(k * 9) * 0.2, k * 2.2, -k * 0.6); s.scale.setScalar(0.6 + k * 2.2); s.visible = k < 0.95; }
}
// ---- my vehicle: info panel + trunk. Capacity from the vehicle's size: 1 (bike) .. 20 slots (big trucks); planes 20-60, boats 60-80
// top speed (km/h) and pick-up by vehicle kind: scooters 30 km/h, heavy trucks/buses slow, cars depend on their engine
function vehicleSpec(car) {
  if (car._spec) return car._spec;
  const s = new THREE.Box3().setFromObject(car.obj).getSize(new THREE.Vector3()), len = Math.max(s.x, s.z);
  let vmax, acc;
  const nm = (car.obj.userData.name || '') + ' ' + (car.vmp || '');
  if (isTwo(car.obj)) { vmax = 30; acc = 0.9; }
  else if (len >= 7 || /Truck|Bus|Garbage|Fire|Tow|Cement|Dump|Tractor|Forklift/i.test(nm)) { vmax = 55; acc = 0.45; } // truck, bus
  else if (len >= 5.2 || /Van|Ambulance|PickUp|Pick_Up|Delivery/i.test(nm)) { vmax = 80; acc = 0.7; }                  // van, pick-up
  else if (/Police/i.test(nm)) { vmax = 120; acc = 1.15; }
  else if (/Sport|Race|Super/i.test(nm)) { vmax = 140; acc = 1.3; }
  else { const p = car.power ? Math.max(0.8, Math.min(1.3, car.power / 130)) : 1; vmax = Math.round(100 * p); acc = p; }
  return (car._spec = { vmax, acc });
}
function trunkSlots(car) {
  const s = new THREE.Box3().setFromObject(car.obj).getSize(new THREE.Vector3()), len = Math.max(s.x, s.z), n = (car.name || car.vmp || '') + '';
  if (/plane|avion|aircraft/i.test(n)) return Math.round(Math.min(60, Math.max(20, len * 2)));
  if (/boat|bateau|ship/i.test(n)) return Math.round(Math.min(80, Math.max(60, len * 3)));
  return Math.round(Math.min(20, Math.max(1, (len - 2.4) * 4.5)));
}
const trunkUsed = (car) => Object.values(car.trunk || {}).reduce((a, b) => a + b, 0);
function nearOwnCarOnFoot() { if (player.inCar || inside) return null; let b = null, bd = 3.2; for (const c of (L.owned || [])) { if (!c.obj.parent) continue; const d = Math.hypot(c.obj.position.x - player.pos.x, c.obj.position.z - player.pos.z); if (d < bd) { bd = d; b = c; } } return b; }
function vehiclePanel(car) {
  car.trunk = car.trunk || {}; const cap = trunkSlots(car), v = car.vmp ? VCAT.find(q => q.n === car.vmp) : null;
  UI.open = true; keys.clear(); if (document.pointerLockElement) document.exitPointerLock();
  const m = document.getElementById('menu'); m.style.display = 'flex'; m.innerHTML = ''; m._refresh = null;
  const h = document.createElement('div'); h.className = 'mh'; h.innerHTML = '<b>🚗 ' + (car.name || 'Mon véhicule') + '</b><span>⛽ ' + Math.round(car.fuel ?? 100) + ' % · 🔧 ' + Math.round(car.hp ?? 100) + ' %</span>'; m.append(h);
  const spec = document.createElement('p'); spec.textContent = v ? ('⚡ ' + v.power + ' ch · ' + (v.electric ? '🔋 ' + v.cons + ' kWh/100 km' : '⛽ ' + v.cons + ' L/100 km') + ' · 👥 ' + v.seats + ' places · valeur ' + v.price.toLocaleString('fr-FR') + ' $') : ('⚡ ' + (car.power || '—') + ' ch'); m.append(spec);
  const tt = document.createElement('i'); tt.textContent = '🧳 Coffre : ' + trunkUsed(car) + ' / ' + cap + ' emplacements'; m.append(tt);
  const grid = document.createElement('div'); grid.className = 'tgrid'; m.append(grid);
  const cells = []; for (const [id, q] of Object.entries(car.trunk)) for (let k = 0; k < q; k++) cells.push(id);
  for (let i = 0; i < cap; i++) { const id = cells[i], c = document.createElement('button'); c.className = 'tcell'; if (id) { const th = itemThumb(id); c.innerHTML = th ? '<img src="' + th + '">' : '📦'; c.title = itemName(id) + ' — reprendre'; c.onclick = () => { car.trunk[id]--; if (!car.trunk[id]) delete car.trunk[id]; give(id); vehiclePanel(car); }; } else c.disabled = true; grid.append(c); }
  const inv = Object.keys(L.inv).filter(k => L.inv[k] > 0 && !k.startsWith('F:'));
  const it = document.createElement('i'); it.textContent = inv.length ? '🎒 Mettre dans le coffre :' : '🎒 Inventaire vide'; m.append(it);
  const list = document.createElement('div'); list.className = 'ml'; m.append(list);
  for (const id of inv) { const b = document.createElement('button'); b.className = 'mimg'; const th = itemThumb(id); b.innerHTML = (th ? '<img src="' + th + '">' : '<i>📦</i>') + '<span></span>'; b.lastChild.textContent = itemName(id) + ' ×' + L.inv[id]; b.disabled = trunkUsed(car) >= cap; b.onclick = () => { take(id); car.trunk[id] = (car.trunk[id] || 0) + 1; vehiclePanel(car); }; list.append(b); }
  const go = document.createElement('button'); go.className = 'mc'; go.textContent = '🚗 Monter dans le véhicule'; go.onclick = () => { closeMenu(); toggleCar(); }; m.append(go);
  const cl = document.createElement('button'); cl.className = 'mc'; cl.textContent = 'Fermer'; cl.onclick = () => closeMenu(); m.append(cl);
}
// street parking: one ticket per car (like a plate), valid until it expires wherever the car stands in the paid zone; every parked car is followed
const carKey = (c) => c.plate || (c.plate = 'P' + Math.random().toString(36).slice(2, 8));
function ticketUntil(car) { return ((L.tickets || {})[carKey(car)]) || 0; }
function onCarParked(car) {
  const p = car.obj.position; L.parkedCars = (L.parkedCars || []).filter(s => s.car !== car);
  if (!inPaid(p.x, p.z) || lotsParking.some(l => Math.abs(p.x - l.x) < 21 && Math.abs(p.z - l.z) < 21)) { L.street = null; return; }
  const s = { car, x: p.x, z: p.z, since: gameNow(), fined: false }; L.parkedCars.push(s); L.street = s;
  const left = Math.round(ticketUntil(car) - gameNow());
  if (left > 0) banner('🅿️ Ticket encore valable ' + left + ' min pour ce véhicule', 2400);
  else banner('🅿️ Zone payante : ' + PAID.price + ' $ / heure — paie dans l’appli Parking du téléphone (T) ou à l’horodateur', 3200);
}
function updatePaid() {
  const now = gameNow(); L.parkedCars = (L.parkedCars || []).filter(s => player.inCar !== s.car && Math.hypot(s.car.obj.position.x - s.x, s.car.obj.position.z - s.z) <= 3);
  if (L.street && !L.parkedCars.includes(L.street)) L.street = null;
  for (const s of L.parkedCars) if (!s.fined && now > Math.max(ticketUntil(s.car), s.since + 20)) { s.fined = true; L.fines += 25; phoneNotify('🚓 Police', 'Amende stationnement : 25 $ (' + (s.car.name || 'véhicule') + ' sans ticket)'); banner('🚨 Amende de stationnement : 25 $', 2200); }
}
function payStreet(hours) { const s = L.street || (L.parkedCars || []).slice(-1)[0]; if (!s) return; if (!payMoney(PAID.price * hours)) return; const k = carKey(s.car); L.tickets = L.tickets || {}; L.tickets[k] = Math.max(L.tickets[k] || 0, gameNow()) + hours * 60; s.fined = false; phoneNotify('🅿️ Parking', 'Stationnement payé : ' + hours + ' h (' + (s.car.name || 'véhicule') + ')'); }
function parkomatNear() { if (player.inCar || inside) return null; return parkomats.find(p => Math.hypot(p.x - player.pos.x, p.z - player.pos.z) < 1.8) || null; }
const parkomats = [];
function drawPaidOnMap(c, k) {
  c.fillStyle = 'rgba(66,165,245,0.18)'; c.fillRect((PAID.x0 + HALF) * k, (PAID.z0 + HALF) * k, (PAID.x1 - PAID.x0) * k, (PAID.z1 - PAID.z0) * k);
  c.strokeStyle = 'rgba(66,165,245,0.8)'; c.lineWidth = 1; c.strokeRect((PAID.x0 + HALF) * k, (PAID.z0 + HALF) * k, (PAID.x1 - PAID.x0) * k, (PAID.z1 - PAID.z0) * k);
}

// ---- lobbies (halls d'immeuble) for apartment buildings and the hospital
function lobbyFor(door) {
  if (!door.lobbyDoor) door.lobbyDoor = { id: 60000 + door.id, type: 'lobby', of: door, kind: 'appart', x: door.x, z: door.z, out: door.out, built: null };
  return door.lobbyDoor;
}
let hospDoor = null;
function hospitalDoor() {
  const h = nearestSpot('hospital'); if (!h) return null;
  if (!hospDoor) hospDoor = { id: 70001, type: 'lobby', kind: 'hopital', x: h.pos.x, z: h.pos.z, out: [0, 1], built: null };
  return hospDoor;
}
function buildLobby(door) {
  const R = curRoom;
  if (door.kind === 'hopital') return buildHospital();
  serviceShell(pickExisting(['I_Floor_08', 'I_Floor_12', 'I_Floor_03']));
  counter(7.5, 6.0, 3); roomNPC(7.5, 5.45, 'Idle_A-loop', 0);
  if (proto.G_Screen_1) iput('G_Screen_1', 6.3, 6.0, Math.PI, topOf('I_Bar_01'), false);
  iput(pickExisting(['I_Sofa_01', 'I_Sofa_03', 'I_Sofa_07']), 2.3, 9.0, Math.PI); iput('I_RoomTable_01', 2.3, 7.8);
  iput(pickExisting(['I_Sofa_02', 'I_Sofa_04']), 13.0, 9.0, Math.PI); DECO(0.6, 5.8); DECO(14.4, 5.8);
  iput('I_Clock_04', 14.85, 7.6, -Math.PI / 2, 1.8, false);
  if (door.kind === 'appart') {
    // mailboxes + stairs/lift corridor in the back
    for (let k = 0; k < 4; k++) if (proto.PostBox_2_A) iput('PostBox_2_A', 0.4, 6.4 + k * 0.7, Math.PI / 2, 0, true, 0.8);
    iput('I_Picture_04', 0.15, 8.4, Math.PI / 2, 1.5, false); roomLabel('🛗 Ascenseur', 11.25);
    for (const x of [1.5, 3.5]) iput('I_Library', x, 0.25, 0);
    R.lift = new THREE.Vector3(R.ox + 11.2, 0, R.oz + 2.4);
    roomNPC(3.0, 7.8, 'LookingAround-loop', 0.4);
  } else {
    // hospital: waiting chairs in the hall, beds in the back rooms
    const ch = pickExisting(['G_Chair_10', 'G_Chair_11', 'I_OfficeChair_01']);
    for (let k = 0; k < 5; k++) iput(ch, 4.4 + k * 0.8, 9.3, Math.PI);
    for (const [x, z] of [[1.6, 1.4], [4.0, 1.4], [9.6, 1.4], [12.0, 1.4]]) { iput(pickExisting(['I_Bed1_01', 'I_Bed1_03']), x, z); iput('I_Bed_Table_01', x + 1.2, z - 0.8); }
    roomNPC(4.0, 2.8, 'Idle_B-loop', 0); roomNPC(12.0, 2.8, 'Idle_B-loop', 0); roomNPC(5.2, 8.6, 'Idle_A-loop', Math.PI);
    roomLabel('Urgences', 3.75); roomLabel('Service de soins', 11.25);
    R.lift = null;
  }
}
function lobbyAction() {
  const r = inside.room, d = inside.door, near = (v, m) => v && Math.hypot(v.x - player.pos.x, v.z - player.pos.z) < m;
  if (near(r.counter, 2.2)) {
    if (d.kind === 'hopital') { hospitalMenu(); return true; }
    lobbyUnitsMenu(d.of);
    return true;
  }
  if (r.lift && near(r.lift, 1.8)) {
    const mine = unitsOf(d.of).filter(u => isRes(u.id));
    if (!mine.length) { banner('🔒 Ascenseur réservé aux résidents (accueil pour acheter, louer ou visiter)', 1800); return true; }
    if (mine.length === 1) goUnit(mine[0]); else openMenu('🛗 Ascenseur', mine.map(u => ({ t: 'Appartement ' + u.label + ' (' + MODE_LABEL[propOf(u.id).mode] + ')', fn: () => goUnit(u), keep: false })));
    return true;
  }
  return false;
}
function lobbyPrompt() {
  const r = inside.room, near = (v, m) => v && Math.hypot(v.x - player.pos.x, v.z - player.pos.z) < m;
  if (near(r.counter, 2.2)) return inside.door.kind === 'hopital' ? 'E : accueil des urgences' : 'E : accueil (acheter, louer, visiter, mes appartements)';
  if (r.lift && near(r.lift, 1.8)) return unitsOf(inside.door.of).some(u => isRes(u.id)) ? 'E : monter à mon appartement' : 'Ascenseur — réservé aux résidents';
  return '';
}
function hospitalMenu() {
  openMenu('🏥 Hôpital — accueil', [
    { t: '🩺 Se faire soigner (60 $)', fn: () => { if (payMoney(60)) { L.needs.sante = 100; L.sick = false; banner('Soigné', 1200); } }, keep: false },
    { t: J.job === 'ambulancier' ? 'Quitter le métier d’ambulancier' : '🚑 Devenir ambulancier', fn: () => { clearTask(); J.job = J.job === 'ambulancier' ? null : 'ambulancier'; J.cooldown = 1; updateJobHud(); banner(J.job ? '🚑 Tu es ambulancier' : 'Métier quitté', 1500); }, keep: false },
    { t: '💊 Acheter un médicament (20 $)', fn: () => { if (payMoney(20)) give('medicament'); } },
  ]);
}

// ================================================================ PHONE (Smart Phone Asset by PogoNR + Free Icon Pack)
const PH = { open: false, app: null, stack: [], notifs: [], battery: 100, q: '' };
const APPS = [
  { id: 'carte', n: 'Carte', ic: 'Location_Pin' }, { id: 'taxi', n: 'Taxi', ic: 'Star' }, { id: 'urgences', n: 'Urgences', ic: 'Heart' },
  { id: 'reparateur', n: 'Réparateur', ic: 'Hammer' }, { id: 'vehicules', n: 'Mes véhicules', ic: 'Lighting' }, { id: 'livraison', n: 'Livraison', ic: 'Pizza' }, { id: 'banque', n: 'Banque', ic: 'Credit_Card' },
  { id: 'meteo', n: 'Météo', ic: 'Cloud' }, { id: 'missions', n: 'Missions', ic: 'Scroll' }, { id: 'parking', n: 'Parking', ic: 'Cash' },
  { id: 'logement', n: 'Logement', ic: 'Blue_House' }, { id: 'publics', n: 'Services publics', ic: 'Scroll' }, { id: 'fournisseurs', n: 'Fournisseurs', ic: 'Box' }, { id: 'internet', n: 'Internet', ic: 'Planet' },
];
const $ = (id) => document.getElementById(id);
function phoneNotify(app, text) {
  const hh = String(Math.floor(GT.min / 60)).padStart(2, '0') + ':' + String(Math.floor(GT.min % 60)).padStart(2, '0');
  PH.notifs.unshift({ app, text, hh }); PH.notifs.length = Math.min(PH.notifs.length, 20);
  const b = $('phBadge'); if (b) { b.textContent = PH.notifs.length; b.style.display = 'block'; }
  if (PH.open && !PH.app) phoneRender();
}
function togglePhone(v = !PH.open) {
  PH.open = v; $('phone').classList.toggle('on', v); document.body.classList.toggle('phon', v);
  if (v) { keys.clear(); if (document.pointerLockElement) document.exitPointerLock(); $('phBadge').style.display = 'none'; phoneRender(); }
}
function phoneGo(app) { PH.stack.push(PH.app); PH.app = app; phoneRender(); }
function phoneBack() { if (PH.app) { PH.app = PH.stack.pop() || null; phoneRender(); } else togglePhone(false); }
function phoneHome() { PH.app = null; PH.stack = []; phoneRender(); }
function pel(tag, cls, txt) { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; }
function prow(label, fn, dis) { const b = pel('button', 'pr', label); if (dis) b.disabled = true; b.onclick = () => { fn(); phoneRender(); }; return b; }
function gpsSet(x, z, label) { L.gps = new THREE.Vector3(x, 0, z); L.gpsLabel = label; phoneNotify('📍 GPS', 'Itinéraire vers ' + label); gpsOpen(); }
function gpsOpen() { if (PH.open && PH.app && PH.app !== 'carte') return; if (!PH.open) togglePhone(true); if (PH.app !== 'carte') phoneGo('carte'); }
const pdist = (x, z) => Math.hypot(x - player.pos.x, z - player.pos.z);
function travelTo(x, z, label, price) {
  if (player.inCar || inside) { banner(inside ? 'Sors du bâtiment d’abord' : 'Descends de voiture d’abord', 1400); return false; }
  if (!payMoney(price)) return false;
  togglePhone(false);
  const f = $('fade'); f.style.display = 'flex'; f.textContent = '🚕 Trajet vers ' + label + '…';
  setTimeout(() => { const v = new THREE.Vector3(x, SW, z); collide(v, 0.6); player.pos.set(v.x, groundY(v.x, v.z), v.z); GT.min += Math.min(60, Math.round(Math.hypot(x, z) / 40) + 5); f.style.display = 'none'; banner('Arrivé : ' + label, 1400); phoneNotify('🚕 Taxi', 'Arrivé : ' + label); }, 1500);
  return true;
}
// ---- taxis (GDD §19): one service per city, they follow the road grid of their city and never leave it
function cityGrids() { return [{ name: 'Ville Principale', x: 0, z: 0, h: HALF, n: N }].concat(TOWNS.map(T => ({ name: T.name, x: T.x, z: T.z, h: T.h, n: WORLD.townN }))); }
const airportAt = (x, z) => WORLD.airports.find(A => { const r = apRect(A, -100, 95, 100, 180); return x > r[0] - 8 && x < r[2] + 8 && z > r[1] - 8 && z < r[3] + 8; }) || null; // landside (terminal front + car park)
const atAirport = (x, z) => !!airportAt(x, z);
function cityAt(x, z) { const A = airportAt(x, z); if (A) return cityGrids().find(c => c.name === A.c); return cityGrids().find(c => Math.abs(x - c.x) < c.h + 6 && Math.abs(z - c.z) < c.h + 6) || null; }
function taxiRoute(c, A, B) { // city grid + the access road of the airport of this city when one end is at the airport
  const AP = WORLD.airports.find(a => a.c === c.name), V = (x, z) => new THREE.Vector3(x, RT + 0.24, z);
  if (!AP) return gridRoute(c, A, B);
  const g = new THREE.Vector3(AP.gate[0], 0, AP.gate[1]), via = AP.via.map(([x, z]) => V(x, z)), park = () => { const [x, z] = apW(AP, 0, 150); return V(x, z); };
  const a = atAirport(A.x, A.z), b = atAirport(B.x, B.z);
  if (a && b) return [V(A.x, A.z), park()];
  if (b) return gridRoute(c, A, g).concat(via, [park()]);
  if (a) return [park(), ...via.slice().reverse()].concat(gridRoute(c, g, B));
  return gridRoute(c, A, B);
}
function gridRoute(c, A, B) { // A, B: world points; route on the road centre lines: A' -> crossing -> crossing -> B'
  const L0x = c.x - c.h, L0z = c.z - c.h, snap = (v, o) => Math.max(0, Math.min(c.n, Math.round((v - o) / P))) * P + o;
  const onRoad = (p) => { const sx = snap(p.x, L0x), sz = snap(p.z, L0z); return Math.abs(p.x - sx) < Math.abs(p.z - sz) ? { x: sx, z: Math.max(L0z, Math.min(L0z + c.n * P, p.z)), v: true } : { x: Math.max(L0x, Math.min(L0x + c.n * P, p.x)), z: sz, v: false }; };
  const a = onRoad(A), b = onRoad(B), cross = (p, toward) => p.v ? { x: p.x, z: snap(toward.z, L0z) === p.z ? p.z : (toward.z > p.z ? Math.ceil((p.z - L0z) / P) : Math.floor((p.z - L0z) / P)) * P + L0z } : { x: (toward.x > p.x ? Math.ceil((p.x - L0x) / P) : Math.floor((p.x - L0x) / P)) * P + L0x, z: p.z };
  const ia = cross(a, b), ib = cross(b, a), pts = [a, ia, { x: ib.x, z: ia.z }, ib, b].map(p => new THREE.Vector3(p.x, RT + 0.24, p.z));
  return laneShift(pts.filter((p, k) => k === 0 || p.distanceTo(pts[k - 1]) > 0.5));
}
// drive on the right-hand lane (2 m from the centre line), like the traffic: every segment is shifted to its right, corners meet where both shifted lines cross
function laneShift(pts, lane = LANE) { if (pts.length < 2) return pts; const out = [], seg = [];
  for (let k = 0; k + 1 < pts.length; k++) { const d = pts[k + 1].clone().sub(pts[k]); d.y = 0; const L2 = d.length(); if (L2 < 1e-3) continue; d.divideScalar(L2); seg.push({ a: pts[k], b: pts[k + 1], d, r: new THREE.Vector3(-d.z, 0, d.x) }); }
  if (!seg.length) return pts; out.push(seg[0].a.clone().addScaledVector(seg[0].r, lane));
  for (let k = 1; k < seg.length; k++) { const p = seg[k].a, A = seg[k - 1], B = seg[k], cr = A.d.x * B.d.z - A.d.z * B.d.x;
    if (Math.abs(cr) < 1e-3) out.push(p.clone().addScaledVector(B.r, lane)); else out.push(p.clone().addScaledVector(A.r, lane).addScaledVector(B.r, lane)); }
  const z = seg[seg.length - 1]; out.push(z.b.clone().addScaledVector(z.r, lane)); return out; }
const routeLen = (pts) => pts.reduce((s, p, k) => k ? s + p.distanceTo(pts[k - 1]) : 0, 0);
function taxiDests(c) { // main places of THIS city + home / office / factory when owned and in this city
  const inC = (x, z) => cityAt(x, z) === c || (cityAt(x, z) && cityAt(x, z).name === c.name), r = [];
  if (L.home !== null && L.home !== undefined) { const h = doors[L.home], b = h.unit ? h.of : h; if (inC(b.x, b.z)) r.push(['🏠 Ma résidence principale', b.x + b.out[0] * 2, b.z + b.out[1] * 2]); }
  if (L.fin && L.fin.desk != null) { const d = doors.find(x => x.service === 'finance'); if (d && inC(d.x, d.z)) r.push(['💼 Mon bureau', d.x + d.out[0] * 2, d.z + d.out[1] * 2]); }
  if (myCompany()) { const f = jobSpots.filter(s => s.kind === 'factory' && inC(s.pos.x, s.pos.z)).sort((a, b) => pdist(a.pos.x, a.pos.z) - pdist(b.pos.x, b.pos.z))[0]; if (f) r.push(['🏭 Mon usine', f.pos.x, f.pos.z]); }
  for (const [k, s] of Object.entries(SERVICES)) { const d = doors.filter(x => x.service === k && inC(x.x, x.z)).sort((a, b) => pdist(a.x, a.z) - pdist(b.x, b.z))[0]; if (d) r.push([s.label, d.x + d.out[0] * 2, d.z + d.out[1] * 2]); }
  r.push(['🏙️ Centre de ' + c.name, c.x + P / 2 - 26, c.z + P / 2 - 26]);
  { const AP = WORLD.airports.find(a => a.c === c.name); if (AP) { const [x, z] = apW(AP, 0, 150); r.push(['✈️ Aéroport (parking devant le terminal)', x, z]); } }
  for (const s of jobSpots) if (s.def && s.def.label && s.kind !== 'depot' && s.kind !== 'air' && inC(s.pos.x, s.pos.z) && !r.some(e => e[0] === s.def.label)) r.push([s.def.label, s.pos.x, s.pos.z]);
  return r;
}
let TX = null; const TX_SPEED = 16;
function callTaxi(c) {
  const corners = []; for (let i = 0; i <= c.n; i++) for (let j = 0; j <= c.n; j++) corners.push(new THREE.Vector3(c.x - c.h + i * P, 0, c.z - c.h + j * P));
  const far = corners.filter(p => pdist(p.x, p.z) > 90).sort((a, b) => pdist(a.x, a.z) - pdist(b.x, b.z))[0] || corners[0];
  const nm = ['C_Taxi', 'Taxi_1', 'Taxi', 'Taxi_2'].find(n => proto[n]); const obj = makeObject(nm); scene.add(obj);
  const path = taxiRoute(c, far, player.pos); obj.position.copy(path[0]);
  TX = { c, obj, path, i: 1, stage: 'come', wait: player.pos.clone() }; L.gps = null; banner('🚕 Taxi en route vers toi', 1800); phoneNotify('🚕 Taxi', 'Un taxi de ' + c.name + ' arrive');
}
function taxiEnd() { if (!TX) return; if (TX.stage === 'ride') { player.onBus = null; player.ch.o.visible = true; } scene.remove(TX.obj); TX = null; }
function taxiBoard() { // in the taxi: choose one of the fixed destinations
  const c = TX.c; openMenu('🚕 Taxi · ' + c.name, taxiDests(c).map(([n, x, z]) => { const route = taxiRoute(c, TX.obj.position, new THREE.Vector3(x, 0, z)), price = 2 + Math.round(routeLen(route) / 50);
    return { t: n + ' — ' + price + ' $', fn: () => { if (!payMoney(price)) return; closeMenu(); TX.path = route; TX.i = 1; TX.stage = 'ride'; TX.dest = { x, z, n }; player.onBus = { obj: TX.obj, taxi: true }; player.ch.o.visible = false; banner('🚕 Direction : ' + n, 1600); }, keep: false }; }), 'Destinations de ' + c.name + ' uniquement : les taxis ne font pas de trajets entre les villes.');
}
function updateTaxi(dt) {
  if (!TX) return; const o = TX.obj;
  if (TX.stage === 'come' || TX.stage === 'ride') {
    let step = TX_SPEED * dt;
    while (step > 0 && TX.i < TX.path.length) { const tg = TX.path[TX.i], d = o.position.distanceTo(tg); if (d <= step) { o.position.copy(tg); step -= d; TX.i++; } else { const v = tg.clone().sub(o.position).normalize(); o.position.addScaledVector(v, step); o.rotation.y = Math.atan2(v.x, v.z) + Math.PI; step = 0; } } // vehicle models face −Z, like the traffic
    if (TX.i >= TX.path.length) {
      if (TX.stage === 'come') { TX.stage = 'wait'; banner('🚕 Ton taxi est arrivé : E pour monter', 2200); phoneNotify('🚕 Taxi', 'Ton taxi t’attend'); }
      else { const v = new THREE.Vector3(TX.dest.x, SW, TX.dest.z); collide(v, 0.6); player.onBus = null; player.ch.o.visible = true; player.pos.set(v.x, groundY(v.x, v.z), v.z); banner('Arrivé : ' + TX.dest.n, 1600); phoneNotify('🚕 Taxi', 'Arrivé : ' + TX.dest.n); scene.remove(o); TX = null; }
    }
  }
}
function taxiPrompt() { return TX && TX.stage === 'wait' && !player.inCar && !inside && TX.obj.position.distanceTo(player.pos) < 6 ? 'E : monter dans le taxi' : null; }
function destinations() {
  const r = [];
  if (L.home !== null) { const h = doors[L.home]; r.push(['🏠 Mon logement', h.x + h.out[0] * 2, h.z + h.out[1] * 2]); }
  const hs = nearestSpot('hospital'); if (hs) r.push(['🏥 Hôpital', hs.pos.x, hs.pos.z + 2]);
  for (const [k, s] of Object.entries(SERVICES)) { const d = doors.filter(x => x.service === k).sort((a, b) => pdist(a.x, a.z) - pdist(b.x, b.z))[0]; if (d) r.push([s.label, d.x + d.out[0] * 2, d.z + d.out[1] * 2]); }
  for (const s of jobSpots) if (s.def && s.def.label && !r.some(e => e[0] === s.def.label)) r.push([s.def.label, s.pos.x, s.pos.z]);
  return r;
}
const RESTO_MENU = ['plat', 'pates_bolo', 'sandwich', 'salade_comp', 'soupe', 'dessert', 'smoothie', 'biere'];
const APP = {
  carte(s) { const c = pel('canvas', 'pmap'); c.width = 240; c.height = 240; s.append(c); PH.mapCanvas = c; drawPhoneMap();
    const box = pel('div', 'pgps'); s.append(box); PH.gpsBox = box; drawPhoneGps();
    if (L.gps) s.append(prow('Effacer l’itinéraire', () => { L.gps = null; }));
    const mt = navTarget(); if (mt) s.append(prow('🎯 Suivre la mission : ' + mt.label, () => { L.gps = null; }));
    s.append(prow('🗺️ Agrandir la carte / choisir une destination', () => openBigMap('gps')));
    s.append(prow('🌍 Carte du monde (5 villes, zones, autoroutes)', () => { togglePhone(false); openWorldMap(); }));
    s.append(prow('🔎 Choisir une destination (Internet)', () => { phoneGo('internet'); })); },
  taxi(s) { // GDD §19: call from where you are, the taxi drives to you on the roads, fixed destinations of this city only
    const c = cityAt(player.pos.x, player.pos.z);
    if (!c) { s.append(pel('p', 'pt', '🚫 Pas de taxi ici : les taxis roulent uniquement dans les villes (chaque ville a son propre service).')); return; }
    s.append(pel('p', 'pt', '🚕 Taxis de ' + c.name + ' · 2 $ + 1 $ / 50 m de route'));
    if (TX) { s.append(pel('p', 'pt', TX.stage === 'come' ? 'Ton taxi arrive…' : TX.stage === 'wait' ? 'Ton taxi t’attend : approche-toi et appuie sur E' : 'Course en cours')); if (TX.stage !== 'ride') s.append(prow('❌ Annuler le taxi', () => taxiEnd())); return; }
    s.append(prow('📞 Appeler un taxi ici', () => { if (inside || player.inCar) { banner(inside ? 'Sors du bâtiment d’abord' : 'Descends de voiture d’abord', 1400); return; } callTaxi(c); togglePhone(false); }));
    s.append(pel('p', 'pt', 'Destinations (choisies une fois dans le taxi) :')); for (const [n] of taxiDests(c)) s.append(pel('p', 'pt', '• ' + n));
  },
  urgences(s) {
    s.append(pel('p', 'pt', 'Santé : ' + Math.round(L.needs.sante ?? 100) + ' %' + (L.sick ? ' · malade' : '')));
    s.append(prow('🚑 Appeler une ambulance (80 $, soins compris)', () => { if (inside || player.inCar) { banner('Sors dans la rue pour que l’ambulance te trouve', 1600); return; } if (!payMoney(80)) return; togglePhone(false); callVehicle('Ambulance', '🚑 Ambulance', () => { const h = nearestSpot('hospital'); setTimeout(() => { if (h) { const hd = hospitalDoor(); if (hd) enterDoor(hd); } L.needs.sante = hpMax(); L.sick = false; phoneNotify('🏥 Hôpital', 'Tu as été pris en charge et soigné'); }, 1500); }); }));
    s.append(prow('🚨 Gyrophares de mon véhicule de service : ' + (L.siren ? 'ON' : 'OFF'), () => { L.siren = !L.siren; }));
    if (false) s.append(prow('', () => { if (L.fines && payMoney(L.fines)) { L.fines = 0; phoneNotify('🚓 Police', 'Amendes réglées'); } }, !L.fines));
    s.append(prow('🚒 Caserne — GPS', () => { const f = nearestSpot('fire'); if (f) gpsSet(f.pos.x, f.pos.z, 'Caserne'); }));
  },
  vehicules(s) { const L2 = L.owned || []; if (!L2.length) { s.append(pel('p', 'pt dim', 'Aucun véhicule. Achète-en un à la concession.')); return; } for (const c of L2) { carInit(c); s.append(prow('🚗 ' + (c.name || 'Véhicule') + ' — moteur ' + Math.round(c.hp) + ' % · pneus ' + Math.round(c.tire) + ' %', () => { togglePhone(false); vehicleMenu(c); })); } },
  reparateur(s) {
    const mine = L.owned || []; if (!mine.length) s.append(pel('p', 'pt', 'Tu n’as pas de voiture (concession auto).'));
    for (const c of mine) { const dmg = 100 - Math.round(c.hp ?? 100), p = repairPrice(Math.ceil(dmg * 1.5) + 15);
      s.append(pel('p', 'pt', '🚗 ' + (c.name || 'Voiture') + ' — état ' + (100 - dmg) + ' % · essence ' + Math.round(c.fuel ?? 100) + ' %'));
      s.append(prow('🔧 Dépanneuse : réparation sur place (' + p + ' $)', () => { if (payMoney(p)) { togglePhone(false); callVehicle('PickUp_3', '🔧 Dépanneuse', () => { c.hp = 100; banner('🔧 ' + (c.name || 'Voiture') + ' réparée par le dépanneur', 2000); phoneNotify('🔧 Réparateur', (c.name || 'Voiture') + ' réparée'); }); } }, dmg <= 0));
      s.append(prow('⛽ Dépanneuse : livraison d’essence (' + (10 + Math.ceil((100 - (c.fuel ?? 100)) / 5) * 2) + ' $)', () => { if (payMoney(10 + Math.ceil((100 - (c.fuel ?? 100)) / 5) * 2)) { togglePhone(false); callVehicle('PickUp_3', '⛽ Dépanneuse (essence)', () => { c.fuel = 100; banner('⛽ Plein fait par le dépanneur', 2000); phoneNotify('⛽', 'Plein livré'); }); } }, (c.fuel ?? 100) >= 99)); }
    const g = jobSpots.filter(x => x.kind === 'garage').sort((a, b) => pdist(a.pos.x, a.pos.z) - pdist(b.pos.x, b.pos.z))[0];
    if (g) s.append(prow('📍 GPS vers le garage le plus proche', () => gpsSet(g.pos.x, g.pos.z, 'Garage')));
  },
  livraison(s) {
    if (L.home === null) { s.append(pel('p', 'pt', 'Livraison à domicile : il te faut un logement.')); return; }
    if (PH.order) { s.append(pel('p', 'pt', '🛵 Commande en route : ' + Math.ceil(PH.order.t) + ' s')); return; }
    const restos = doors.filter(d => d.type === 'resto' || d.service === 'cafe').sort((a, b) => pdist(a.x, a.z) - pdist(b.x, b.z)).slice(0, 5);
    if (!PH.resto) { s.append(pel('p', 'pt', 'Restaurants à proximité')); restos.forEach((d, i) => s.append(prow((d.service ? '☕ Café n°' : '🍕 Restaurant n°') + (d.id) + ' — ' + Math.round(pdist(d.x, d.z)) + ' m', () => { PH.resto = d; }))); return; }
    s.append(pel('p', 'pt', 'Menu · livraison 4 $')); s.append(prow('← autres restaurants', () => { PH.resto = null; }));
    for (const id of RESTO_MENU) if (ITEMS[id]) s.append(prow(ITEMS[id].n + ' — ' + (ITEMS[id].p + 4) + ' $', () => { if (payMoney(ITEMS[id].p + 4)) { PH.order = { id, t: 25 }; PH.resto = null; phoneNotify('🛵 Livraison', ITEMS[id].n + ' commandé, livraison dans 25 s'); } }));
  },
  banque(s) {
    s.append(pel('p', 'pt', '💵 Liquide : ' + M.money + ' $\n🏦 Compte : ' + L.bank + ' $\n🚓 Amendes : ' + L.fines + ' $' + (L.loan ? '\n💳 Ancien prêt restant : ' + L.loan + ' $' : '') + myLoans().filter(l => !l.done).map(l => '\n💳 ' + LOANS[l.k].n + ' : reste ' + loanLeft(l).toLocaleString('fr-FR') + ' $ (' + l.paidN + '/' + l.months + ')' + (l.missed ? ' ⚠️ impayé' : '')).join('') + (L.ins ? '\n🛡️ ' + INSURANCE[L.ins].n : '') + ((L.eau ? '\n💧 Eau active' : '') + (L.elec ? '\n⚡ Électricité active' : ''))));
    for (const n of [20, 100]) { s.append(prow('Déposer ' + n + ' $', () => { if (M.money >= n) { M.money -= n; L.bank += n; } }, M.money < n)); s.append(prow('Retirer ' + n + ' $', () => { if (L.bank >= n) { L.bank -= n; M.money += n; } }, L.bank < n)); }
    s.append(pel('p', 'pt dim', 'Amendes et impôts : appli Services publics (paiement sur place).'));
  },
  meteo(s) {
    const h = GT.min / 60, ph = h < 5 || h >= 21 ? '🌙 Nuit' : h < 7.5 ? '🌅 Aube' : h < 18.5 ? '☀️ Jour' : '🌇 Coucher de soleil';
    s.append(pel('p', 'pbig', String(Math.floor(h)).padStart(2, '0') + ':' + String(Math.floor(GT.min % 60)).padStart(2, '0')));
    s.append(pel('p', 'pt', 'Jour ' + GT.day + ' · ' + ph + '\nLever ~6 h · coucher ~20 h\n1 h réelle = 1 journée'));
    { const W = wxState(), lab = { clair: '☀️ Ciel dégagé', nuageux: '☁️ Nuageux', pluie: '🌧️ Pluie' }[W.s], left = Math.max(0, Math.round((W.until - gameNow()) / 60)); s.append(pel('p', 'pt', 'Météo : ' + lab + ' · encore ~' + left + ' h\nLa pluie est seulement visuelle.')); }
    { const c = wevState().cur; s.append(pel('p', 'pt' + (c ? '' : ' dim'), c ? WEV_KINDS[c.k].i + ' Événement en cours : ' + WEV_KINDS[c.k].n + '\n' + WEV_KINDS[c.k].d(c) : 'Aucun événement mondial en cours.')); }
  },
  missions(s) {
    const m = $('mission'); s.append(pel('p', 'pt', m && m.textContent ? m.textContent : 'Aucune mission active.'));
    if (J.job) s.append(pel('p', 'pt', JOBS[J.job].icon + ' Métier : ' + JOBS[J.job].label + (J.task ? '\n' + (J.task.goal || '') : '')));
    if (L.interim) { s.append(pel('p', 'pt', '👔 Offres d’intérim')); for (const r of offerRows()) s.append(r.sep ? pel('p', 'pt dim', r.sep) : prow(r.t, r.fn)); }
    { const best = {}; for (const g of M.givers) { if (!g.mk.visible) continue; const d = pdist(g.p.x, g.p.z); if (!best[g.t.id] || d < best[g.t.id].d) best[g.t.id] = { g, d }; } // one line per mission type: the nearest one
      for (const { g, d } of Object.values(best).sort((a, b) => a.d - b.d)) s.append(prow('📍 ' + g.t.title + ' — ' + Math.round(d) + ' m', () => gpsSet(g.p.x, g.p.z, g.t.title))); }
  },
  parking(s) {
    const st = L.street;
    if (!st) s.append(pel('p', 'pt', 'Aucune voiture garée en zone payante.\nZone payante = centre-ville (bleu sur la carte), ' + PAID.price + ' $ / h.\nParkings à barrière : ' + LOT_PRICE + ' $ à l’entrée.'));
    else { const left = Math.max(0, ticketUntil(st.car) - gameNow()); s.append(pel('p', 'pt', '🚗 Garée en zone payante\n' + (left > 0 ? 'Ticket valable encore ' + Math.round(left) + ' min (jeu)' : st.fined ? 'Amende reçue — paie un ticket' : 'Sans ticket !')));
      for (const hh of [1, 3, 6]) s.append(prow('Payer ' + hh + ' h — ' + PAID.price * hh + ' $', () => payStreet(hh))); }
    const lot = lotsParking.slice().sort((a, b) => pdist(a.x, a.z) - pdist(b.x, b.z))[0];
    if (lot) s.append(prow('📍 GPS vers le parking le plus proche', () => gpsSet(lot.x, lot.z, 'Parking')));
  },
  logement(s) {
    if (!L.props.length) s.append(pel('p', 'pt', 'Aucun bien. Va à l’accueil d’un immeuble (acheter, louer, visiter) ou à l’agence immobilière.'));
    for (const p of L.props) { const u = doors[p.uid];
      s.append(pel('p', 'pt', '🏠 ' + u.label + ' — ' + (p.own ? 'à toi' : 'loué') + ' · ' + MODE_LABEL[p.mode] + (p.furnished ? ' · meublé' : ' · vide') + (p.mode === 'invest' ? (p.tenant > 0 ? '\nRecherche de locataire…' : '\nRevenu : ' + unitRent(u, p.furnished) + ' $ / 5 min') : !p.own ? '\nLoyer : ' + unitRent(u, p.furnished) + ' $ dans ' + Math.ceil(p.due) + ' s' : '')));
      s.append(prow('📍 GPS', () => gpsSet(u.x, u.z, 'Appartement ' + u.label)));
      if (p.mode !== 'principal') s.append(prow('🏠 Résidence principale', () => setMode(p, 'principal')));
      if (p.own && p.mode !== 'invest') s.append(prow('📈 Mettre en investissement', () => setMode(p, 'invest')));
      if (p.mode === 'invest') s.append(prow('🏡 Reprendre comme résidence secondaire', () => setMode(p, 'secondaire'), residences().length >= 2)); }
    const a = doors.filter(d => d.type === 'appart' && !d.unit).sort((x, y) => pdist(x.x, x.z) - pdist(y.x, y.z)).slice(0, 3);
    for (const d of a) s.append(prow('🏢 Immeuble à ' + Math.round(pdist(d.x, d.z)) + ' m — GPS', () => gpsSet(d.x, d.z, 'Immeuble')));
  },
  publics(s) {
    s.append(pel('p', 'pt', '🚓 Amendes : ' + L.fines + ' $' + (L.fines ? ' (arrestation au-delà de ' + ARREST_LIMIT + ' $)' : '') + '\n🧾 Impôts : ' + (L.taxes || 0) + ' $\n🏦 Compte : ' + L.bank + ' $ (découvert max −' + DEBT_LIMIT + ' $)\nLe paiement se fait au guichet du bâtiment.'));
    const go = (svc, label) => { const d = doors.filter(x => x.service === svc).sort((a, b) => pdist(a.x, a.z) - pdist(b.x, b.z))[0]; if (d) gpsSet(d.x, d.z, label); };
    s.append(prow('🚓 Payer mes amendes → commissariat le plus proche', () => go('police', 'Commissariat'), !L.fines));
    s.append(prow('🧾 Payer mes impôts → mairie la plus proche', () => go('mairie', 'Mairie'), !L.taxes));
  },
  fournisseurs(s) { s.append(pel('p', 'pt', '🔒 S’activera avec le système d’entreprise (pas encore dans le jeu).')); },
  internet(s) {
    utilMigrate(); s.append(pel('p', 'pt', '🔌 Mes contrats' + (L.home === null ? ' · il faut un logement pour souscrire' : '')));
    for (const [k, u] of Object.entries(UTILS)) s.append(prow(L[k] ? u.ic + ' ' + u.n + ' ✔ actif — résilier' : u.ic + ' Souscrire ' + u.n + ' · ' + u.p + ' $ / semaine', () => utilToggle(k), !L[k] && L.home === null));
    const bar = pel('input', 'psearch'); bar.placeholder = 'Rechercher dans Cartoon City…'; bar.value = PH.web || ''; s.append(bar);
    const out = pel('div'); s.append(out);
    const run = () => { PH.web = bar.value; out.innerHTML = ''; const q = bar.value.toLowerCase().trim(); if (!q) { out.append(pel('p', 'pt dim', 'Ex. : banque, pizza, hôpital, garage, métier, appartement')); return; }
      const norm = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''), nq = norm(q), hit = (...ss) => ss.some(s => norm(s).includes(nq));
      const res = destinations().filter(([n]) => hit(n));
      for (const d of doors) { if (d.unit) continue; const nm = shopName(d), lab = d.service ? SERVICES[d.service].label : d.type === 'resto' ? 'Restaurant' : d.type === 'epicerie' ? 'Épicerie' : d.type === 'jouets' ? 'Salle de sport' : d.type === 'appart' ? 'Immeuble appartements' : '';
        if (lab && hit(nm, lab, d.service, d.type)) res.push([(nm ? nm + ' · ' : '') + lab.replace(/^\S+\s/, ''), d.x, d.z]); }
      for (const c of NPC_COMPANIES.concat(bigCompanies())) if (hit(c.name, c.sector, c.slogan)) { const f = jobSpots.find(s => s.kind === 'factory'); if (f) res.push(['🏭 ' + c.name + ' — ' + c.slogan, f.pos.x, f.pos.z]); }
      for (const s of jobSpots) if (hit(s.def && s.def.label, s.kind)) res.push([(s.def && s.def.label) || s.kind, s.pos.x, s.pos.z]);
      for (const [id, it] of Object.entries(ITEMS)) if (hit(it.n, id)) { const d = doors.filter(x => x.service === 'supermarche' || x.service === 'pharmacie' || x.type === 'epicerie').sort((a, b) => pdist(a.x, a.z) - pdist(b.x, b.z))[0]; if (d) res.push(['🛒 ' + it.n + ' · ' + (shopName(d) || 'magasin'), d.x, d.z]); }
      for (const w of (WH.list || [])) if (hit('entrepot', 'stockage', ECO.WAREHOUSE[w.size].n)) res.push(['📦 ' + ECO.WAREHOUSE[w.size].n, w.d.x, w.d.z]);
      { const seen = new Set(); for (let i = res.length - 1; i >= 0; i--) { const k = res[i][0] + Math.round(res[i][1]) + Math.round(res[i][2]); if (seen.has(k)) res.splice(i, 1); else seen.add(k); } res.sort((a, b) => pdist(a[1], a[2]) - pdist(b[1], b[2])); }
      if (/resto|pizza|manger|faim/.test(q)) res.push(...doors.filter(d => d.type === 'resto').slice(0, 3).map(d => ['🍕 Restaurant n°' + d.id, d.x, d.z]));
      if (/appart|logement|immeuble|louer/.test(q)) res.push(...doors.filter(d => d.type === 'appart').sort((a, b) => pdist(a.x, a.z) - pdist(b.x, b.z)).slice(0, 3).map(d => ['🏢 Immeuble (accueil)', d.x, d.z]));
      if (/m[ée]tier|job|travail|emploi/.test(q)) for (const [k, j] of Object.entries(JOBS)) { const sp = jobSpots.find(x => x.def.job === k); if (sp) res.push([j.icon + ' ' + j.label, sp.pos.x, sp.pos.z]); }
      if (!res.length) out.append(pel('p', 'pt dim', 'Aucun résultat'));
      for (const [n, x, z] of res.slice(0, 15)) { const b = pel('button', 'pr', n + ' · ' + Math.round(pdist(x, z)) + ' m'); b.onclick = () => { gpsSet(x, z, n); }; out.append(b); } };
    bar.oninput = run; bar.onkeydown = (e) => e.stopPropagation(); run(); setTimeout(() => bar.focus(), 50);
  },
};
function phoneRender() {
  const scr = $('phScreen'); if (!scr) return;
  const sb = $('phStatus'); const hh = String(Math.floor(GT.min / 60)).padStart(2, '0') + ':' + String(Math.floor(GT.min % 60)).padStart(2, '0');
  sb.innerHTML = ''; sb.append(pel('span', '', hh), pel('span', 'phm', '💵 ' + M.money + ' $'), pel('span', '', (PH.battery < 20 ? '🪫 ' : '🔋 ') + Math.round(PH.battery) + ' %'));
  const body = $('phBody'); body.innerHTML = ''; PH.mapCanvas = null; PH.gpsBox = null;
  if (!PH.app) {
    const q = pel('input', 'psearch'); q.placeholder = '🔎 Rechercher une appli'; q.value = PH.q; body.append(q);
    const grid = pel('div', 'pgrid'); body.append(grid);
    const fill = () => { grid.innerHTML = ''; for (const a of APPS.filter(a => a.n.toLowerCase().includes(PH.q.toLowerCase()))) { const b = pel('button', 'papp'); const im = pel('img'); im.src = 'ui/' + a.ic + '.png'; b.append(im, pel('span', '', a.n)); b.onclick = () => phoneGo(a.id); grid.append(b); } };
    q.oninput = () => { PH.q = q.value; fill(); }; q.onkeydown = (e) => e.stopPropagation(); fill();
    const nt = pel('div', 'pnot'); nt.append(pel('b', '', 'Notifications'));
    if (!PH.notifs.length) nt.append(pel('p', 'dim', 'Rien de nouveau'));
    for (const n of PH.notifs.slice(0, 5)) nt.append(pel('p', '', n.hh + ' · ' + n.app + ' — ' + n.text));
    body.append(nt);
  } else {
    const a = APPS.find(x => x.id === PH.app); const h = pel('div', 'phead'); const im = pel('img'); im.src = 'ui/' + a.ic + '.png'; h.append(im, pel('b', '', a.n)); body.append(h);
    APP[PH.app](body);
  }
}
function drawPhoneGps() {
  const b = PH.gpsBox; if (!b) return; const g = gpsInfo();
  b.innerHTML = g ? '<i style="transform:rotate(' + (-g.rel) + 'rad)">⬆</i><div><b></b><br>' + fmtD(g.d) + ' restants · ' + fmtT(g.sec) + '<br>Arrivée prévue ' + g.arr + (g.manual ? '' : ' · mission') + '</div>' : '<div>Aucune destination. Choisis-en une dans Internet, Taxi, Logement ou prends une mission.</div>';
  if (g) b.querySelector('b').textContent = g.label;
}
// whole-world map (phase 8 step 5): drawn once from the world data — biomes, sea, lakes, river, roads, the 5 cities, zones, airports, service areas
const WMAP = { c: null, S: 1024, ext: 4300 };
function worldMapCanvas() {
  if (WMAP.c) return WMAP.c; const S = WMAP.S, E = WMAP.ext, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d'), k = S / (2 * E), P2 = (x, z) => [(x + E) * k, (z + E) * k];
  const im = g.createImageData(S, S); for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const x = i / k - E, z = j / k - E, o = (j * S + i) * 4; let col;
    if (z > WORLD.beachZ + 40 && mountainH(x, z) <= 0) col = [70, 140, 210]; else if (mountainH(x, z) > 0) col = [150, 140, 128]; else if (z > WORLD.beachZ - 15) col = [236, 216, 160];
    else { const B = biomeW(x, z), L = levelAt(x, z); col = B.d > 0.5 ? [222, 196, 140] : B.f > 0.5 ? [86, 150, 70] : [128, 190, 96]; if (L > 0) col = col.map(v => Math.max(0, v - L * 7)); }
    im.data[o] = col[0]; im.data[o + 1] = col[1]; im.data[o + 2] = col[2]; im.data[o + 3] = 255; }
  g.putImageData(im, 0, 0);
  g.fillStyle = '#4a9ad8'; for (const [, lx, lz, r] of WORLD.lakes) { const [a, b] = P2(lx, lz); g.beginPath(); g.ellipse(a, b, r * k, r * 0.75 * k, 0, 0, 7); g.fill(); }
  const line = (pts, w, col) => { g.strokeStyle = col; g.lineWidth = w; g.lineJoin = 'round'; g.beginPath(); pts.forEach((p, i) => { const [a, b] = P2(p[0], p[1]); i ? g.lineTo(a, b) : g.moveTo(a, b); }); g.stroke(); };
  if (WORLD.river) line(WORLD.river, 3, '#4a9ad8');
  for (const r of WORLD_ROADS) line(r.closed ? r.pts.concat([r.pts[0]]) : r.pts, r.hw ? 4 : 2, r.hw ? '#f7c948' : '#ececec');
  const box = (x0, z0, x1, z1, col) => { const [a, b] = P2(x0, z0), [c2, d] = P2(x1, z1); g.fillStyle = col; g.fillRect(a, b, c2 - a, d - b); };
  box(-HALF, -HALF, HALF, HALF, '#7c8696'); for (const T of TOWNS) box(T.x - T.h, T.z - T.h, T.x + T.h, T.z + T.h, '#7c8696');
  for (const f of WORLD.forests) box(...f.rect, '#2e6b2a'); for (const q of WORLD.quarries) box(...q.rect, '#9e8f86'); if (WORLD.farm && WORLD.farm.rect) box(...WORLD.farm.rect, '#c9b458');
  g.font = 'bold 22px sans-serif'; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = 'rgba(0,0,0,.6)'; g.fillStyle = '#fff';
  const lab = (s, x, z) => { const [a, b] = P2(x, z); g.strokeText(s, a, b); g.fillText(s, a, b); };
  lab('Ville Principale', 0, 30); for (const T of TOWNS) lab(T.name, T.x, T.z + 8); g.font = '16px sans-serif';
  for (const f of WORLD.forests) lab('🌲 ' + f.n, (f.rect[0] + f.rect[2]) / 2, f.rect[1] - 14); for (const q of WORLD.quarries) lab('⛏️ ' + q.n, (q.rect[0] + q.rect[2]) / 2, q.rect[1] - 14);
  for (const v of WORLD.villages) { const e = v.road[v.road.length - 1]; lab('🏘️ ' + v.n, e[0], e[1]); }
  for (const A of WORLD.airports) lab('✈️', A.rx, A.rz); for (const A of WORLD.aires || []) lab('⛽', A.x, A.z);
  return WMAP.c = c;
}
function drawWorldOn(cv, cx, cz, span) { // world map centred on (cx, cz), span metres wide, player arrow + GPS
  const g = cv.getContext('2d'), W = cv.width, src = worldMapCanvas(), k = WMAP.S / (2 * WMAP.ext), s = span * k; g.fillStyle = '#2b3240'; g.fillRect(0, 0, W, W);
  g.drawImage(src, (cx + WMAP.ext) * k - s / 2, (cz + WMAP.ext) * k - s / 2, s, s, 0, 0, W, W);
  const toC = (x, z) => [((x - cx) / span + 0.5) * W, ((z - cz) / span + 0.5) * W];
  const tg = gpsTarget(); if (tg) { const [a, b] = toC(player.pos.x, player.pos.z), [c2, d] = toC(tg.x, tg.z); g.strokeStyle = '#2196f3'; g.lineWidth = 3; g.beginPath(); g.moveTo(a, b); g.lineTo(c2, d); g.stroke(); g.fillStyle = '#e53935'; g.beginPath(); g.arc(c2, d, 6, 0, 7); g.fill(); }
  const [px, pz] = toC(player.pos.x, player.pos.z); g.fillStyle = '#fff'; g.strokeStyle = '#1565c0'; g.lineWidth = 3; g.beginPath(); g.arc(px, pz, 7, 0, 7); g.fill(); g.stroke();
}
function openWorldMap() { const d = document.createElement('div'); d.id = 'wmapov'; d.style.cssText = 'position:fixed;inset:0;z-index:70;background:rgba(10,14,24,.88);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px';
  const cv = document.createElement('canvas'), S = Math.min(innerWidth, innerHeight) - 90; cv.width = cv.height = Math.max(240, Math.floor(S)); cv.style.borderRadius = '14px'; d.append(cv);
  const b = document.createElement('button'); b.className = 'btn'; b.textContent = 'Fermer la carte du monde'; b.onclick = () => d.remove(); d.append(b); document.body.append(d); drawWorldOn(cv, 0, 0, 8600); }
window._wmap = openWorldMap;
function drawPhoneMap() {
  if (PH.mapCanvas && (Math.abs(player.pos.x) > HALF + 20 || Math.abs(player.pos.z) > HALF + 20) && !inside) { drawWorldOn(PH.mapCanvas, player.pos.x, player.pos.z, 900); return; }
  const c = PH.mapCanvas; if (!c || !hud.bg) return; const g = c.getContext('2d'), W = c.width, k = hud.k; // static road map (drawn even when the minimap is hidden)
  const span = 260 * k, sx = (player.pos.x + HALF) * k - span / 2, sz = (player.pos.z + HALF) * k - span / 2;
  g.fillStyle = '#2b3240'; g.fillRect(0, 0, W, W); g.imageSmoothingEnabled = true; g.drawImage(hud.bg, sx, sz, span, span, 0, 0, W, W);
  const toC = (x, z) => [((x + HALF) * k - sx) / span * W, ((z + HALF) * k - sz) / span * W];
  const tg = gpsTarget(); if (tg) { const [ax, ay] = toC(player.pos.x, player.pos.z), [bx, by] = toC(tg.x, tg.z); g.strokeStyle = '#2196f3'; g.lineWidth = 5; g.beginPath(); g.moveTo(ax, ay); g.lineTo(ax, by); g.lineTo(bx, by); g.stroke(); g.fillStyle = '#e53935'; g.beginPath(); g.arc(Math.max(6, Math.min(W - 6, bx)), Math.max(6, Math.min(W - 6, by)), 7, 0, 7); g.fill(); }
  g.textAlign = 'center'; g.font = '15px sans-serif'; for (const [n, x, z] of destinations()) { const [cx, cy] = toC(x, z); if (cx > -10 && cy > -10 && cx < W + 10 && cy < W + 10) { g.fillStyle = 'rgba(255,255,255,.85)'; g.beginPath(); g.arc(cx, cy, 10, 0, 7); g.fill(); g.fillText(n.split(' ')[0], cx, cy + 5); } } g.textAlign = 'left';
  const h = player.inCar ? player.inCar.obj.rotation.y + Math.PI : player.heading; // car models face −Z
  g.save(); g.translate(W / 2, W / 2); g.rotate(-h + Math.PI); g.fillStyle = '#fff'; g.strokeStyle = '#1565c0'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, -11); g.lineTo(8, 8); g.lineTo(0, 4); g.lineTo(-8, 8); g.closePath(); g.fill(); g.stroke(); g.restore();
}
let phTick = 0;
function updatePhone(dt) {
  PH.battery = Math.max(0, PH.battery - dt * (PH.open ? 0.12 : 0.02));
  if (inside) PH.battery = Math.min(100, PH.battery + dt * 2);
  if (PH.order) { PH.order.t -= dt; if (PH.order.t <= 0) { chest[PH.order.id] = (chest[PH.order.id] || 0) + 1; phoneNotify('🛵 Livraison', ITEMS[PH.order.id].n + ' livré chez toi (coffre)'); PH.order = null; } }
  updatePaid(); updateImpound(dt); updateGates(dt); updateGpsStrip(); updateContracts(dt); try { marketTick(); } catch (e) {} try { ecoTick(); } catch (e) {} updateTaxes(); updatePrison(); updateSirens(performance.now() / 1000); updateCallouts(dt, performance.now() / 1000);
  if (M.active !== PH.lastMis) { PH.lastMis = M.active; if (M.active) gpsOpen(); }
  if (J.task !== PH.lastTask) { PH.lastTask = J.task; if (J.task) phoneNotify(JOBS[J.job] ? JOBS[J.job].icon + ' ' + JOBS[J.job].label : '💼 Métier', J.task.goal || 'Nouvelle tâche'); }
  phTick += dt; if (PH.open && phTick > (PH.app === 'carte' ? 0.1 : 0.5)) { phTick = 0; if (PH.app === 'carte') { drawPhoneMap(); drawPhoneGps(); } else { const sb = $('phStatus'); if (sb && sb.firstChild) { sb.firstChild.textContent = String(Math.floor(GT.min / 60)).padStart(2, '0') + ':' + String(Math.floor(GT.min % 60)).padStart(2, '0'); if (sb.children[1]) sb.children[1].textContent = '💵 ' + M.money + ' $'; } } }
}
function initPhone() {
  const p = $('phone'); if (!p) return;
  $('phBackBtn').onclick = phoneBack; $('phHomeBtn').onclick = phoneHome; $('phClose').onclick = () => togglePhone(false); $('phOpen').onclick = () => togglePhone(true);
  // the phone replaces the always-on map
  if (hud.mm) hud.mm.classList.add('hidden');
  addEventListener('keydown', (e) => { if (!game.on) return; if (e.code === 'KeyT' && !UI.open && document.activeElement.tagName !== 'INPUT') togglePhone(); else if (e.code === 'Escape' && PH.open) togglePhone(false); });
  phoneNotify('📱 Téléphone', 'Bienvenue à Cartoon City ! T pour ouvrir/fermer');
}

const clock = new THREE.Clock();
function updateShadowCam() {
  const d = Math.min(SHOT ? 260 : QS.area, Math.max(60, camera.position.distanceTo(controls.target) * 1.1));
  const sc = sun.shadow.camera; sc.left = -d; sc.right = d; sc.top = d; sc.bottom = -d; sc.near = 1; sc.far = 900; sc.updateProjectionMatrix();
  sun.target.position.copy(controls.target);
  sun.position.copy(controls.target).addScaledVector(SUN_DIR, 400);
}
// ---- performance counter (pause menu → 📊): FPS, 1 % low, frame time, CPU time (game / rendering), draw calls, memory
const PERF = { on: (() => { try { return localStorage.getItem('cc_perf') === '1' || Q.get('perf') === '1'; } catch (e) { return false; } })(), ft: [], js: [], rd: [], last: 0, at: 0, el: null };
function perfTick(T0, T1, T2) {
  if (PERF.last) { PERF.ft.push(T0 - PERF.last); PERF.js.push(T1 - T0); PERF.rd.push(T2 - T1); if (PERF.ft.length > 600) { PERF.ft.shift(); PERF.js.shift(); PERF.rd.shift(); } } PERF.last = T0;
  if (!PERF.on) { if (PERF.el) PERF.el.style.display = 'none'; return; } if (T0 - PERF.at < 1000 || PERF.ft.length < 10) return; PERF.at = T0;
  if (!PERF.el) { PERF.el = document.createElement('div'); PERF.el.style.cssText = 'position:fixed;left:6px;bottom:46px;z-index:60;background:rgba(0,0,0,.72);color:#b9f6ca;font:11px/1.35 monospace;padding:5px 7px;border-radius:6px;pointer-events:none;white-space:pre'; document.body.appendChild(PERF.el); }
  PERF.el.style.display = 'block'; const avg = a => a.reduce((s, v) => s + v, 0) / a.length, s = [...PERF.ft].sort((a, b) => a - b), p99 = s[Math.floor(s.length * 0.99)] || s[s.length - 1];
  const I = renderer.info, mem = performance.memory ? (performance.memory.usedJSHeapSize / 1e6).toFixed(0) + ' Mo' : '—';
  PERF.el.textContent = `FPS ${(1000 / avg(PERF.ft)).toFixed(0)} · 1% bas ${(1000 / p99).toFixed(0)}\nimage ${avg(PERF.ft).toFixed(1)} ms (jeu ${avg(PERF.js).toFixed(1)} · rendu ${avg(PERF.rd).toFixed(1)})\ndessins ${I.render.calls} · ${(I.render.triangles / 1e6).toFixed(2)} M tri\ngéo ${I.memory.geometries} · tex ${I.memory.textures} · JS ${mem} · ${QUAL}`;
}
window.togglePerf = () => { PERF.on = !PERF.on; try { localStorage.setItem('cc_perf', PERF.on ? '1' : '0'); } catch (e) {} banner(PERF.on ? '📊 Compteur de performances affiché' : '📊 Compteur masqué', 1200); };
function frame() {
  const T0 = performance.now();
  const dt = Math.min(0.05, clock.getDelta()); const t = clock.elapsedTime;
  if (window.PAUSED) { renderer.render(scene, camera); return; }
  updateSignals(dt); if (game.on) { try { initWarehouses(); updateZones(); } catch (e) { console.warn('zones', e); } }
  updateDayNight(dt);
  updateGame(dt);
  if (game.on) updatePhone(dt);
  if (!game.on || game.freeCam) controls.update();
  updateCars(dt); updateRouteTraffic(dt); updatePeds(dt); updateSmoke(dt); updateFlyers(dt, t);
  animLOD(dt); cullCity(dt); updateTerrainLOD(dt); updateGrass(dt);
  if (!SHOT) { shFrame++; renderer.shadowMap.autoUpdate = false; if (shFrame % QS.shEvery === 0) renderer.shadowMap.needsUpdate = true; adaptQuality(dt); }
  updateRiders(); updateWheels(dt); updateActors(dt); if (game.on) updatePedLife(dt);
  updateShadowCam();
  const T1 = performance.now();
  if (useAO) composer.render(); else renderer.render(scene, camera);
  const T2 = performance.now(); DYN.js += T1 - T0; DYN.rd += T2 - T1; perfTick(T0, T1, T2);
}
function start() {
  setupPost();
  if (SHOT && !Q.get('preload')) try { renderer.compile(scene, camera); } catch (e) {} // tests: compiled here; the game compiles every shader asynchronously in preloadAll (no frozen frame at 92 %)
  if (!SHOT) setTimeout(() => { const idle = window.requestIdleCallback || (f => setTimeout(f, 50)); idle(() => loadInteriorPack(true).then(() => { ipackDone = true; setTimeout(() => idle(() => loadFbxSet('food')), 20000); })); }, 1500);
  if (SHOT) {
    // advance simulation a little so cars/people are spread, then render once
    const step = () => { updateSignals(0.05); updateDayNight(0.05); updateGame(0.05); updatePhone(0.05); updateCars(0.05); updateRouteTraffic(0.05); updatePeds(0.05); updateSmoke(0.05); updateFlyers(0.05, 0); for (const m of mixers) m.update(0.05); try { updateRiders(); } catch (e) {} };
    for (let i = 0; i < 40; i++) step();
    if (SHOT === 'play') {
      window.startGame(false);
      const auto = Q.get('auto') || 'walk';
      if (auto === 'drive') {
        const c = cars[0]; player.pos.set(c.obj.position.x + 2, RT, c.obj.position.z + 2); step(); toggleCar();
        keys.add('KeyW'); for (let i = 0; i < 70; i++) step(); keys.add('KeyD'); for (let i = 0; i < 12; i++) step(); keys.delete('KeyD');
      } else if (auto === 'redlight') {
        for (let i = 0; i < 120; i++) step();
        window.REDTEST = signals.length;
        const it = intersections.get('6,6'); camera.position.set(it.x + 26, 22, it.z + 26); controls.target.set(it.x, 0, it.z); setFreeCam(true); controls.update();
      } else if (auto === 'mission') {
        const g = M.givers[0]; player.pos.copy(g.p); step(); step();
        window.MSTATE = M.active && { type: M.active.type, goal: M.active.goal };
      } else if (auto === 'coins') {
        const g = M.givers[2]; player.pos.copy(g.p); step(); step();
        const c = M.active.coins[0]; player.pos.set(c.position.x, SW, c.position.z); step(); step();
        window.MSTATE = { money: M.money, left: M.active.coins.length };
      } else if (auto === 'treecam') {
        // stand on a park path with trees around, camera low
        player.pos.set(blockC(4), SW, blockC(9) + 8); cam.yaw = 0.3; cam.pitch = 0.25; cam.dist = 14; for (let i = 0; i < 6; i++) step();
      } else if (auto === 'bus') {
        // wait for a bus to stop at a stop, put player there, board, ride
        let st = null; for (let i = 0; i < 600 && !st; i++) { step(); const b = buses.find(b => b.atStop); if (b) st = b.atStop; }
        player.pos.copy(st.pos); step();
        if (location.search.includes('board')) { busBoard(st); window.DONE = 1; return; }
        const ok = busAction(); for (let i = 0; i < 60; i++) step();
        window.MSTATE = { boarded: ok && !!player.onBus, money: M.money, line: player.onBus && player.onBus.line, prompt: busPrompt() };
      } else if (auto === 'busstop') {
        const st = busStops.find(s => s.line === 1) ; const o = OUT[st.edge]; player.pos.set(st.pos.x - o[0] * 4, SW, st.pos.z - o[1] * 4); cam.yaw = Math.atan2(-o[0] + o[1] * 0.8, -o[1] - o[0] * 0.8); cam.dist = 10; cam.pitch = 0.3;
        for (let i = 0; i < 4; i++) step(); console.log('LAZYMEM ' + (lazyMem / 1e6).toFixed(2) + 'M verts built=' + LAZY.filter(L => L.me).length + '/' + LAZY.length);
      } else if (auto === 'parking') {
        { const nm = Object.keys(names).find(n => new RegExp(Q.get('veh') || '^Car_').test(n)); const o = makeObject(nm); scene.add(o); player.inCar = { obj: o, speed: 0 }; player.ch.o.visible = false; }
        window.MSTATE = { inCar: !!player.inCar, parked: parkedSpots.length };
        keys.add('KeyW'); for (let i = 0; i < 30; i++) step(); keys.clear();
      } else if (auto === 'lot') {
        const L = lotsParking[3]; setFreeCam(true); camera.position.set(L.x + 26, 30, L.z + 30); controls.target.set(L.x, 0, L.z); controls.update();
      } else if (auto === 'veh') {
        const names = (Q.get('v') || 'C_Fire_Truck,C_Ambulance,C_Police,C_Taxi,C_Pizza_Time,C_Thunderball,C_car3,Taxi_1').split(',').filter(n => proto[n]);
        const x0 = 2000, z0 = 0;
        const gnd = new THREE.Mesh(new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x777777 })); gnd.position.set(x0, 0.4, z0); scene.add(gnd);
        names.forEach((n, i) => { const o = makeObject(n); o.position.set(x0 - 12 + i * 5, 0.64, z0); o.rotation.y = i * 0.8; scene.add(o); if (isTwo(o)) addRider({ obj: o }); });
        // arrow showing the direction of travel (-Z)
        const ar = new THREE.Mesh(new THREE.ConeGeometry(1, 3, 12).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xff0000 })); ar.position.set(x0, 1, z0 - 9); scene.add(ar);
        window.MSTATE = names.map(n => n + ':' + proto[n].bb.getSize(new THREE.Vector3()).toArray().map(v => v.toFixed(1)).join('x'));
        setFreeCam(true); camera.position.set(x0 + 14, 14, z0 + 22); controls.target.set(x0, 1, z0 - 2); controls.update();
      } else if (auto === 'int') {
        const d = doors.find(d => d.type === (Q.get('t') || 'appart'));
        window.PENDING = (async () => { await enterDoor(d); const r = inside.room; player.pos.set(r.ox + r.w / 2, 0, r.oz + r.d - 2); cam.pitch = +(Q.get('p') || 0.95); cam.dist = +(Q.get('d') || 15); cam.yaw = 0; for (let i = 0; i < 8; i++) step(); window.MSTATE = { type: d.type, doors: doors.length, objs: r.group.children.length }; console.log('INT ' + JSON.stringify(window.MSTATE)); })();
      } else if (auto === 'door') {
        const d = doors[5]; player.pos.set(d.x + d.out[0] * 0.8, SW, d.z + d.out[1] * 0.8); cam.yaw = Math.atan2(d.out[0], d.out[1]); cam.pitch = 0.3; cam.dist = 7; for (let i = 0; i < 4; i++) step();
        window.MSTATE = { prompt: interiorPrompt(), doors: doors.length };
        if (Q.get('press')) { game.on = true; window.PENDING = (async () => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE', key: 'e', bubbles: true })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyE', key: 'e', bubbles: true })); document.getElementById('tE') && 0; await new Promise(r => setTimeout(r, 45000)); console.log('PRESS inside=' + !!inside + ' ui=' + UI.open + ' paused=' + window.PAUSED); })(); }
      } else if (auto === 'job') {
        const kind = Q.get('k') || 'fire';
        const s = jobSpots.find(s => s.kind === kind);
        player.pos.copy(s.pos); step(); const ok = jobAction(); J.cooldown = 0; for (let i = 0; i < 4; i++) step();
        if (kind === 'fire') { const tr = parkedPlayerCars.find(c => c.obj.userData.fire); player.pos.copy(tr.obj.position); player.pos.x += 2; step(); toggleCar(); const t = J.task; tr.obj.position.set(t.pos.x, RT + 0.24, t.pos.z); player.pos.copy(tr.obj.position); keys.add('KeyF'); for (let i = 0; i < 20; i++) step(); window.MSTATE = { job: J.job, hp: Math.round(J.task && J.task.hp), money: M.money }; cam.yaw = Math.atan2(t.door.out[0], t.door.out[1]) + 0.6; cam.dist = 16; cam.pitch = 0.45; step(); }
        else window.MSTATE = { ok, job: J.job, task: J.task && J.task.type, prompt: jobPrompt() };
      } else if (auto === 'farm') {
        const s = jobSpots.find(s => s.kind === 'farm'); player.pos.copy(s.pos); step(); jobAction();
        const pl = plots[0]; player.pos.set(pl.x + 2.9, 0, pl.z); step(); jobAction(); jobAction(); pl.t = 0; step(); step(); jobAction();
        window.MSTATE = { job: J.job, inv: J.inv, plots: plots.map(p => p.state) }; plots[1].state = 'mur'; setPlot(plots[1]); plots[2].state = 'pousse'; setPlot(plots[2]);
        cam.yaw = -0.6; cam.dist = 24; cam.pitch = 0.6; for (let i = 0; i < 3; i++) step();
      } else if (auto === 'taxi2') { // call a taxi, wait for it, board, ride to a destination, check that it stayed on the road lines of the city
        game.on = true; window.PENDING = (async () => { const o = {}; const c = cityAt(player.pos.x, player.pos.z); o.city = c && c.name; M.money = 200; callTaxi(c); let n = 0, off = 0;
          const onLine = (p) => { const L0 = c.x - c.h, Z0 = c.z - c.h, dx = Math.abs(((p.x - L0) % P + P) % P), dz = Math.abs(((p.z - Z0) % P + P) % P); const ex = Math.min(dx, P - dx), ez = Math.min(dz, P - dz); return (Math.abs(ex - LANE) < 0.6 || Math.abs(ez - LANE) < 0.6 || (ex < LANE + 0.6 && ez < LANE + 0.6)); }; // on a lane 2 m from the centre (or turning inside a crossing)
          let wrong = 0, pp = null; while (TX && TX.stage === 'come' && n < 3000) { step(); n++; { const q = TX.obj.position.clone(); if (pp) { const d = q.clone().sub(pp); if (d.length() > 0.05) { d.normalize(); const fx = -Math.sin(TX.obj.rotation.y), fz = -Math.cos(TX.obj.rotation.y); if (fx * d.x + fz * d.z < 0.5) wrong++; } } pp = q; } if (!onLine(TX.obj.position)) off++; } o.arrivedSteps = n; o.stage = TX && TX.stage; player.pos.copy(TX.obj.position); player.pos.x += 2; o.prompt = lifePrompt(); lifeAction();
          const rows = [...document.querySelectorAll('#menu button')].map(b => b.textContent); o.dests = rows.length; o.sample = rows.slice(0, 4); [...document.querySelectorAll('#menu button')][1].click(); o.riding = !!player.onBus;
          n = 0; while (TX && n < 6000) { step(); n++; if (TX && !onLine(TX.obj.position)) off++; } o.rideSteps = n; o.done = !TX; o.offRoad = off; o.wrongFacing = typeof wrong !== 'undefined' ? wrong : -1; o.money = M.money; o.pos = [Math.round(player.pos.x), Math.round(player.pos.z)];
          player.pos.set(-900, 0, 300); o.country = !cityAt(player.pos.x, player.pos.z);
          console.log('TAXI2 ' + JSON.stringify(o)); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'fly') {
        game.on = true; window.PENDING = (async () => { const o = { airfields: airfields.map(a => a.c + (a.plane ? '+avion' : '')) }; M.money = 300; const af = airfields[0]; player.pos.copy(af.pos); step(); o.prompt = jobPrompt(); jobAction();
          const b = [...document.querySelectorAll('#menu button')]; o.rows = b.map(x => x.textContent).slice(0, 5); b[0].click(); let n = 0; while (FL && n < 2000) { step(); n++; } o.steps = n; o.pos = [Math.round(player.pos.x), Math.round(player.pos.z)]; o.city = (cityAt(player.pos.x, player.pos.z) || {}).name || 'hors ville'; o.money = M.money; o.planeBack = af.plane.position.distanceTo(af.home) < 0.1;
          const c = cityAt(TOWNS[0].x, TOWNS[0].z); player.pos.set(TOWNS[0].x + 5, 0, TOWNS[0].z + 30); callTaxi(c); n = 0; while (TX && TX.stage === 'come' && n < 3000) { step(); n++; } o.townTaxi = TX && TX.stage; o.townDests = taxiDests(c).map(d => d[0]).slice(0, 6); taxiEnd();
          delete o.rows; console.log('FLY ' + JSON.stringify(o)); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'airtaxi') {
        game.on = true; window.PENDING = (async () => { const o = {}; M.money = 500; const c = cityGrids()[0]; callTaxi(c); let n = 0; while (TX && TX.stage === 'come' && n < 4000) { step(); n++; }
          player.pos.copy(TX.obj.position); player.pos.x += 2; lifeAction(); const btn = [...document.querySelectorAll('#menu button')].find(b => /Aéroport/.test(b.textContent)); o.row = btn && btn.textContent; btn.click();
          n = 0; while (TX && n < 8000) { step(); n++; } o.arrived = [Math.round(player.pos.x), Math.round(player.pos.z)]; o.atAirport = atAirport(player.pos.x, player.pos.z);
          const af = airfields[0]; o.counter = af && [Math.round(af.pos.x), Math.round(af.pos.z)]; o.dist = af && Math.round(af.pos.distanceTo(player.pos));
          callTaxi(cityAt(player.pos.x, player.pos.z)); n = 0; while (TX && TX.stage === 'come' && n < 8000) { step(); n++; } o.back = TX && TX.stage; o.taxiAt = TX && [Math.round(TX.obj.position.x), Math.round(TX.obj.position.z)]; taxiEnd();
          console.log('AIRTAXI ' + JSON.stringify(o)); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'aircargo') {
        game.on = true; window.PENDING = (async () => { const o = { depots: airDepots.map(d => d.c) }; M.money = 500; J.inv = { bois: 6, fer: 2 }; const d = airDepots[0]; player.pos.copy(d.pos); step(); o.prompt = jobPrompt(); jobAction();
          const clk = (re) => { const b = [...document.querySelectorAll('#menu button')].find(b => re.test(b.textContent)); if (b) b.click(); return !!b; };
          o.dep1 = clk(/Décharger 6/); o.dep2 = clk(/Décharger 2/); o.ship = clk(/Charger l’avion vers Ville Nord/); closeMenu(); o.here = L.airc[d.c].items; o.nord = L.airc['Ville Nord'] && L.airc['Ville Nord'].items; o.money = M.money;
          // fence: try to walk from the parking straight onto the runway
          player.pos.set(300, 0, -500); for (let i = 0; i < 400; i++) { keys.add('KeyW'); player.heading = Math.PI; step(); } keys.delete('KeyW'); o.walkZ = Math.round(player.pos.z); o.blocked = player.pos.z > -532;
          console.log('AIRC ' + JSON.stringify(o)); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'relief') {
        game.on = true; const o = {}; let best = null; for (let i = 0; i < 400; i++) { const x = rr(-600, 1200), z = rr(-1200, 1100), h = worldH(x, z); if (!best || h > best[2]) best = [x, z, h]; } o.peak = best.map(v => +v.toFixed(1));
        player.pos.set(best[0], 0, best[1]); for (let i = 0; i < 30; i++) step(); o.playerY = +player.pos.y.toFixed(2); o.groundY = +groundY(player.pos.x, player.pos.z).toFixed(2);
        keys.add('KeyW'); for (let i = 0; i < 200; i++) step(); keys.delete('KeyW'); o.afterWalk = [+player.pos.y.toFixed(2), +groundY(player.pos.x, player.pos.z).toFixed(2)];
        o.roadFlat = +worldH(lineX(8), -800).toFixed(3); o.townFlat = +worldH(WORLD.cities.nord[0], WORLD.cities.nord[1]).toFixed(3);
        console.log('RELIEF ' + JSON.stringify(o));
      } else if (auto === 'rail') {
        game.on = true; window.PENDING = (async () => { const o = { stations: railDepots.map(d => d.c), loop: Math.round(RAIL.total), cars: RAIL.train.length }; const p0 = RAIL.train[0].o.position.clone(); for (let i = 0; i < 60; i++) step(); o.trainMoved = +RAIL.train[0].o.position.distanceTo(p0).toFixed(1);
          M.money = 300; J.inv = { bois: 8 }; const d = railDepots[0]; player.pos.copy(d.pos); step(); o.prompt = jobPrompt(); jobAction(); const clk = (re) => { const b = [...document.querySelectorAll('#menu button')].find(b => re.test(b.textContent)); if (b) b.click(); return !!b; };
          o.unload = clk(/Décharger 8/); o.ship = clk(/Charger le train vers la gare de Ville Est/); closeMenu(); o.est = L.railc && L.railc['Ville Est'] && L.railc['Ville Est'].items; o.money = M.money;
          const q = railAt(RAIL.s); setFreeCam(true); camera.position.set(q.p.x + 25, 18, q.p.z + 25); controls.target.set(q.p.x, 0, q.p.z); controls.update();
          console.log('RAIL ' + JSON.stringify(o)); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'zones') {
        game.on = true; const o = { villages: WORLD.villages.map(v => ({ n: v.n, doors: doors.filter(d => d.village === v.n).map(d => d.type + (d.service ? ':' + d.service : '')).join(' ') })), plots: plots.length, depots: depots.map(d => d.name), nodes: {} };
        for (const n of nodes) o.nodes[n.res] = (o.nodes[n.res] || 0) + 1;
        o.villageService = doors.some(d => d.village && d.service && d.service !== 'station'); o.stations = doors.filter(d => d.service === 'station').length;
        J.job = 'recolteur'; const fn = nodes.find(n => n.res === 'bois'); player.pos.set(fn.pos.x + 1.5, 0, fn.pos.z); o.p0 = [fn.pos.x, fn.pos.z]; step(); o.p1 = [player.pos.x, player.pos.z].map(v => +v.toFixed(1)); keys.add('KeyE'); for (let i = 0; i < 400 && !J.inv.bois; i++) step(); keys.delete('KeyE'); o.inv = Object.assign({}, J.inv); o.dbg = [!!J.nearNode, +Math.hypot(fn.pos.x - player.pos.x, fn.pos.z - player.pos.z).toFixed(2), player.inCar ? 1 : 0, !!inside, fn.alive];
        J.inv.pierre = 3; const dp = depots.find(d => d.kind === 'foret'); depotMenu(dp); const btn = [...document.querySelectorAll('#menu button')].map(b => b.textContent); o.depotRows = btn; [...document.querySelectorAll('#menu button')].find(b => /Déposer/.test(b.textContent))?.click(); o.depotStore = L.depots[dp.name].items; o.pierreKept = J.inv.pierre; closeMenu();
        { const js = JSON.stringify(o); for (let i = 0; i < js.length; i += 250) console.log('ZONES' + i + ' ' + js.slice(i, i + 250)); }
      } else if (auto === 'quarry') {
        const s = jobSpots.find(s => s.kind === 'quarry') ; J.job = 'recolteur';
        const n = nodes.find(n => n.res === 'or') || nodes[0]; player.pos.set(n.pos.x + 2, 0, n.pos.z); keys.add('KeyE'); for (let i = 0; i < 60; i++) step(); keys.delete('KeyE');
        window.MSTATE = { inv: J.inv, nodes: nodes.length }; cam.dist = 30; cam.pitch = 0.6; for (let i = 0; i < 3; i++) step();
      } else if (auto === 'pump') {
        const p = pumpSpots[0]; const c = parkedPlayerCars.find(c => c.obj.userData.fire) || parkedPlayerCars[0]; c.obj.position.set(p.x, SW + 0.24, p.z); player.pos.copy(c.obj.position); player.pos.x += 2; step(); toggleCar(); player.inCar.fuel = 30; step();
        window.MSTATE = { prompt: lifePrompt() }; const ok = lifeAction(); window.MSTATE.fuel = player.inCar.fuel; window.MSTATE.ok = ok;
        for (let i = 0; i < 160; i++) step(); setFreeCam(true); camera.position.set(p.x + 22, 20, p.z + 26); controls.target.set(p.x, 0, p.z - 4); controls.update();
      } else if (auto === 'jobview') {
        const s = jobSpots.find(s => s.kind === (Q.get('k') || 'fire')) || (() => { const d = doors.find(d => d.service === 'station'); return { cx: d.x - 12, cz: d.z - 8 }; })(); setFreeCam(true); camera.position.set(s.cx + 30, 28, s.cz + 48); controls.target.set(s.cx, 2, s.cz + 4); controls.update();
      } else if (auto === 'bank') {
        const d = doors.find(d => d.service === (Q.get('k') || 'banque')); player.pos.set(d.x + d.out[0] * 0.8, SW, d.z + d.out[1] * 0.8); step(); M.money = 260; lifeAction(); step();
        window.MSTATE = { prompt: lifePrompt(), open: UI.open, services: doors.filter(d => d.service).length, benches: benches.length };
      } else if (auto === 'home') {
        const d = doors.find(d => d.type === 'appart' && !d.service); setHome(d, true); M.money = 900; d._viaLobby = true; L.eau = L.elec = true;
        window.PENDING = (async () => { await loadInteriorPack(); give('F:I_Sofa_05'); give('F:I_Flower_05'); give('pain'); give('fromage'); give('tomate'); L.needs.hygiene = 10; L.needs.faim = 30;
          await enterDoor(d); const r = inside.room; player.pos.set(r.ox + 6, 0, r.oz + 5); player.heading = 0; startPlace('F:I_Sofa_05'); step(); confirmPlace(); player.pos.set(r.ox + 9, 0, r.oz + 6); startPlace('F:I_Flower_05'); step(); confirmPlace();
          player.pos.copy(r.spots.bath); lifeAction(); player.pos.copy(r.spots.kitchen); lifeAction();
          window.MSTATE = { furn: L.furn.length, hyg: Math.round(L.needs.hygiene), menu: UI.open, prompt: lifePrompt() };
          player.pos.set(r.ox + r.w / 2, 0, r.oz + r.d - 2); cam.pitch = 0.95; cam.dist = 15; cam.yaw = 0; for (let i = 0; i < 6; i++) step(); console.log('LIFE ' + JSON.stringify(window.MSTATE)); })();
      } else if (auto === 'faint') {
        L.needs.sommeil = 0.01; for (let i = 0; i < 3; i++) step();
        window.PENDING = new Promise(r => setTimeout(() => { for (let i = 0; i < 4; i++) step(); window.MSTATE = { pos: player.pos.toArray().map(Math.round), sommeil: Math.round(L.needs.sommeil), sante: L.needs.sante }; console.log('LIFE ' + JSON.stringify(window.MSTATE)); r(); }, 2600));
      } else if (auto === 'svc') {
        const d = doors.find(d => d.service === (Q.get('k') || 'banque'));
        window.PENDING = (async () => { await enterDoor(d); const r = inside.room; player.pos.set(r.ox + 7.5, 0, r.oz + 8.5); player.heading = Math.PI; cam.pitch = 1.0; cam.dist = 17; cam.yaw = 0; for (let i = 0; i < 6; i++) step(); window.MSTATE = { prompt: lifePrompt(), objs: r.group.children.length }; console.log('INT ' + JSON.stringify(window.MSTATE)); })();
      } else if (auto === 'colview') {
        const p0 = player.pos, mat = new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.45, depthTest: false }), seen = new Set();
        for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) for (const c of (cgrid.get((Math.floor(p0.x / CG) + i) + ',' + (Math.floor(p0.z / CG) + j)) || [])) { if (seen.has(c)) continue; seen.add(c); const b = new THREE.Mesh(new THREE.BoxGeometry(c.x1 - c.x0, 0.3, c.z1 - c.z0), mat); b.position.set((c.x0 + c.x1) / 2, SW + 1.2, (c.z0 + c.z1) / 2); b.renderOrder = 9; scene.add(b); }
        setFreeCam(true); camera.position.set(p0.x, 150, p0.z + 1); controls.target.set(p0.x, 0, p0.z); controls.update(); mat.opacity = 0.35;
      } else if (auto === 'yield') {
        const c = cars.find(c => c.mode === 'lane' && c.seg.s.distanceTo(c.seg.e) > 30); c.t = 0.6; step();
        const fx = -Math.sin(c.obj.rotation.y), fz = -Math.cos(c.obj.rotation.y), e = new THREE.Object3D(); e.position.set(c.obj.position.x - fx * 12, 0, c.obj.position.z - fz * 12); e.rotation.y = c.obj.rotation.y; scene.add(e); window.EMTEST = e;
        const p0 = c.obj.position.clone(); for (let i = 0; i < 60; i++) { e.position.x += fx * 0.05; e.position.z += fz * 0.05; step(); }
        const lat = (c.obj.position.x - p0.x) * -fz + (c.obj.position.z - p0.z) * fx, v = c.v;
        // car-car: put a second car 6 m ahead on the same path, mode turn so lane-following can't see it
        window.EMTEST = null; for (let i = 0; i < 40; i++) step();
        c.mode = 'lane'; c.t = 0.2; step(); const gx = -Math.sin(c.obj.rotation.y), gz = -Math.cos(c.obj.rotation.y); { const fx = gx, fz = gz;
        const o = cars.find(q => q !== c); o.mode = 'turn'; o.curve = new THREE.QuadraticBezierCurve3(c.obj.position.clone().addScaledVector(new THREE.Vector3(fx, 0, fz), 15), c.obj.position.clone().addScaledVector(new THREE.Vector3(fx, 0, fz), 15.01), c.obj.position.clone().addScaledVector(new THREE.Vector3(fx, 0, fz), 15.02)); o.ct = 0; o.v = 0; o.speed = 0;
        for (let i = 0; i < 80; i++) step(); var gap = c.obj.position.distanceTo(o.obj.position); }
        console.log('YIELD pull=' + c.pull.toFixed(2) + ' lat=' + lat.toFixed(2) + ' v=' + v.toFixed(2) + ' gapAfterBrake=' + gap.toFixed(2) + ' vc=' + c.v.toFixed(2));
      } else if (auto === 'invui') {
        for (const id of ['eau', 'pain', 'fromage', 'tomate', 'medicament', 'pioche', 'cle', 'savon', 'dessert', 'jerrycan', 'F:I_Sofa_01', 'soda']) give(id, 1 + (id.length % 3));
        window.PENDING = openInventory().then(() => { const c = document.querySelector('#inv .invc'); c && c.click(); });
      } else if (auto === 'phone2') { togglePhone(true);
      } else if (auto === 'prof') {
        const P = {}, tm = (k, f) => { const a = performance.now(); f(); const d = performance.now() - a; const e = P[k] || (P[k] = { s: 0, m: 0 }); e.s += d; e.m = Math.max(e.m, d); };
        player.pos.set(blockC(6), SW, blockC(6) + 21); const N = 120;
        for (let i = 0; i < N; i++) { const dt = 0.033; tm('signals', () => updateSignals(dt)); tm('daynight', () => updateDayNight(dt)); tm('game', () => updateGame(dt)); tm('phone', () => updatePhone(dt)); tm('cars', () => updateCars(dt)); tm('peds', () => updatePeds(dt)); tm('smoke', () => updateSmoke(dt)); tm('flyers', () => updateFlyers(dt, i * dt)); tm('anim', () => animLOD(dt)); tm('riders', () => updateRiders()); tm('wheels', () => updateWheels(dt)); tm('actors', () => updateActors(dt)); tm('pedlife', () => updatePedLife(dt)); tm('shcam', () => updateShadowCam()); }
        console.log('PROF ' + Object.entries(P).map(([k, e]) => k + '=' + (e.s / N).toFixed(2) + '/' + e.m.toFixed(1)).join(' ') + ' cars=' + cars.length + ' peds=' + peds.length + ' mixers=' + mixers.length + ' calls=' + renderer.info.render.calls);
      } else if (auto === 'chars') {
        const g = {}; for (const n of Object.keys(skinned).sort()) { const k = n.split('_').slice(0, 3).join('_'); if (!g[k] && !/_Z_|Police/.test(n)) g[k] = n; }
        const ov = document.createElement('div'); ov.style.cssText = 'position:fixed;inset:0;z-index:999;background:#fff;display:grid;grid-template-columns:repeat(9,1fr);font:11px sans-serif'; document.body.append(ov);
        for (const [k, n] of Object.entries(g)) ov.insertAdjacentHTML('beforeend', '<div><img style="width:100%" src="' + charThumb(n) + '"><br>' + k + '</div>');
      } else if (auto === 'stats') {
        if (Q.get('q')) { camera.far = QS.far; camera.updateProjectionMatrix(); scene.fog.near = QS.fog[0]; scene.fog.far = QS.fog[1]; renderer.shadowMap.enabled = QS.shadow > 0; }
        player.pos.set(blockC(6), SW, blockC(6) + 21); for (let i = 0; i < 5; i++) step(); cullT = 0; cullCity(1); animLOD(0.05); for (const p of peds) { const d = Math.hypot(p.o.position.x - camera.position.x, p.o.position.z - camera.position.z); p.o.visible = d < QS.anim * 1.26; }
        renderer.info.autoReset = false; renderer.info.reset(); renderer.render(scene, camera);
        const c1 = renderer.info.render.calls, t1 = renderer.info.render.triangles; console.log('FRAME calls=' + c1 + ' tris=' + t1); const vis = CHUNKS.filter(c => c.visible).length; let ms = 0; const t0 = performance.now(); for (let k = 0; k < 3; k++) renderer.render(scene, camera); ms = (performance.now() - t0) / 3;
        const cat = {}; const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
        scene.traverseVisible(o => { if (!o.isMesh) return; if (o.geometry.boundingSphere === null) o.geometry.computeBoundingSphere(); const k = CHUNKS.includes(o) ? 'chunk' : o.isInstancedMesh ? 'inst' : o.isSkinnedMesh ? 'skin' : 'mesh:' + (o.parent && o.parent !== scene ? (o.parent.name || o.parent.type) : o.name || 'top'); const e = cat[k] || (cat[k] = { n: 0, tri: 0 }); e.n++; const ix = o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count; e.tri += ix / 3 * (o.isInstancedMesh ? o.count : 1); });
        { const nm = {}; const bk = new Map(); for (const [k, b] of buckets) for (const im of (b.meshes || [])) bk.set(im, b.name); scene.traverseVisible(o => { if (o.isInstancedMesh) { const k = (bk.get(o) || '?').replace(/_\d.*$/, ''); nm['I:' + k] = (nm['I:' + k] || 0) + 1; } else if (o.isMesh && o.parent === scene && !CHUNKS.includes(o)) { const k = 'M:' + o.geometry.type + ':' + (o.material.type || ''); nm[k] = (nm[k] || 0) + 1; } }); console.log('NAMES ' + Object.entries(nm).sort((a, b) => b[1] - a[1]).slice(0, 25).map(e => e.join('=')).join(' ')); }
        console.log('CAT ' + Object.entries(cat).sort((a, b) => b[1].n - a[1].n).slice(0, 14).map(([k, e]) => k + ':' + e.n + '/' + Math.round(e.tri / 1000) + 'k').join(' '));
        console.log('STATS q=' + QUAL + ' calls=' + renderer.info.render.calls + ' tris=' + renderer.info.render.triangles + ' chunks=' + CHUNKS.length + ' visChunks=' + vis + ' carsVis=' + cars.filter(c => c.obj.visible).length + ' renderMs(sw)=' + ms.toFixed(0) + ' geomMB=' + (renderer.info.memory.geometries));
      } else if (auto === 'impound') {
        const car = parkedPlayerCars.find(c => c.owned) || (() => { const o = makeObject(CARS[0]); scene.add(o); const c = { obj: o, speed: 0, owned: true, name: 'Test' }; parkedPlayerCars.push(c); return c; })();
        car.obj.position.set(lineX(6), RT + 0.24, lineX(6) + 20); const b0 = badlyParked(car); for (let i = 0; i < 260; i++) updateImpound(0.5);
        const imp = (L.impound || []).length; M.money = 200; const d = doors.find(d => d.service === 'police'); const rows = impoundRows(d); rows[1] && rows[1].fn(); console.log('IMPOUND bad=' + b0 + ' impounded=' + imp + ' back=' + parkedPlayerCars.includes(car) + ' money=' + M.money);
      } else if (auto === 'armtest') {
        const ch = makeChar(Object.keys(skinned)[0]); scene.add(ch.o); ch.o.position.set(0, 0, 0); ch.o.updateMatrixWorld(true);
        const bn = {}; ch.o.traverse(n => { if (n.isBone) bn[n.name.replace(/[^A-Za-z]/g, '')] = n; }); const A = bn[Q.get('side') || 'ArmL'], S = null, H = bn[(Q.get('side') || 'ArmL').replace('Arm', 'Hand')], r0 = A.rotation.clone(); const wp = n => n.getWorldPosition(new THREE.Vector3());
        console.log('ARM rest hand-sh ' + wp(H).sub(wp(A)).toArray().map(v => v.toFixed(2)) + ' arm rot ' + r0.toArray().slice(0, 3).map(v => (+v).toFixed(2)));
        for (const ax of ['x', 'y', 'z']) for (const s of [-1, 1]) { A.rotation.copy(r0); A.rotation[ax] += s * 1.2; ch.o.updateMatrixWorld(true); console.log('ARM ' + ax + s + ' ' + wp(H).sub(wp(A)).toArray().map(v => v.toFixed(2))); }
      } else if (auto === 'sitview') {
        const p0 = player.pos.clone(); player.ch.o.visible = false;
        const bn = Q.get('b') || 'Bench_1_A', bo = makeObject(bn); const br = 0.6; bo.position.set(p0.x + 2, SW, p0.z); bo.rotation.y = br; scene.add(bo);
        const s = benchSeat(bn, p0.x + 2, p0.z, br), c = makeChar(Object.keys(skinned)[2]); scene.add(c.o); c.o.position.set(s.x, SW + sitDrop(c, s.y), s.z); c.o.rotation.y = s.rot; play(c, 'Idle_A-loop'); sitters.push(c);
        const sc = makeObject('C_Femintine'); sc.position.set(p0.x - 1.5, SW + 0.24, p0.z + 1); sc.rotation.y = 1.2; scene.add(sc); const rc = makeChar(Object.keys(skinned)[5]); scene.add(rc.o); play(rc, 'Idle_A-loop'); riders.push({ ch: rc, car: { obj: sc } });
        setFreeCam(true); camera.position.set(p0.x + 0.5, SW + 1.6, p0.z + 5.5); controls.target.set(p0.x + 0.3, SW + 0.6, p0.z + 0.5); controls.update();
      } else if (auto === 'foods') {
        window.PENDING = (async () => { await loadInteriorPack(); const ns = Object.keys(proto).filter(n => /^(Food|FoodProp|Burger|HotDog|Pizza|Cake|Cookie|Donat|Bread|Coffee|Mug|Plate|R_Dish|R_Chess|R_Cake|R_Coffy|G_Pizza|G_Cake|G_Croissant|G_Meat|G_Fish|G_Cheese|R_)/.test(n)).filter(n => !Q.get('rp') || new RegExp(Q.get('rp')).test(n)).sort().slice(0, 96);
          const ov = document.createElement('div'); ov.style.cssText = 'position:fixed;inset:0;z-index:999;background:#fff;display:grid;grid-template-columns:repeat(12,1fr);font:9px sans-serif;overflow:hidden'; document.body.append(ov);
          for (const n of ns) { ITEM_MODEL['__' + n] = [n]; delete THUMB['__' + n]; ov.insertAdjacentHTML('beforeend', '<div><img style="width:100%" src="' + itemThumb('__' + n) + '"><br>' + n + '</div>'); } })();
      } else if (auto === 'restomenu') {
        const d = doors.find(d => d.type === 'resto'); window.PENDING = (async () => { await enterDoor(d); const s = inside.room.seats && inside.room.seats[0]; if (s) tableUI(s); })();
      } else if (auto === 'svcfit') {
        const r = {}; for (const d of doors) if (d.service) (r[d.service] = r[d.service] || []).push(Math.round(d.bld.h)); console.log('SVCFIT ' + JSON.stringify(r) + ' types ' + JSON.stringify(doors.reduce((a, d) => (a[d.type] = (a[d.type] || 0) + 1, a), {})));
      } else if (auto === 'tris') {
        const tri = n => proto[n].parts.reduce((s, p) => s + (p.geo.index ? p.geo.index.count : p.geo.attributes.position.count) / 3, 0);
        const agg = {}; for (const b of buckets.values()) { const k = b.name.replace(/_[A-Z0-9]+$/, ''); const e = agg[k] || (agg[k] = { n: 0, per: tri(b.name), tot: 0 }); e.n += b.mats.length; e.tot += b.mats.length * tri(b.name); }
        const top = Object.entries(agg).sort((a, b) => b[1].tot - a[1].tot).slice(0, 30).map(([k, e]) => k + ':' + Math.round(e.per) + 'x' + e.n + '=' + Math.round(e.tot / 1000) + 'k');
        console.log('TRIS total=' + Math.round(Object.values(agg).reduce((s, e) => s + e.tot, 0) / 1e6 * 10) / 10 + 'M ' + top.join(' '));
        const ch = Object.keys(skinned)[0]; let st = 0; skinned[ch].traverse(o => { if (o.isMesh) st += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; }); const cr = cars[0] && cars[0].obj; let ct = 0; cr && cr.traverse(o => { if (o.isMesh) ct += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
        console.log('TRIS char=' + st + ' car=' + ct + ' peds=' + peds.length + ' cars=' + cars.length);
      } else if (auto === 'istats') {
        const d = doors.find(d => d.type === (Q.get('k') || 'jouets')); window.PENDING = (async () => { await enterDoor(d); for (let i = 0; i < 5; i++) step(); cullT = 0; cullCity(1); animLOD(0.05);
          for (const p of peds) { const dd = Math.hypot(p.o.position.x - camera.position.x, p.o.position.z - camera.position.z); p.o.visible = dd < QS.anim * 1.26; }
          renderer.info.autoReset = false; renderer.info.reset(); renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera); console.log('IFRAME calls=' + renderer.info.render.calls + ' tris=' + renderer.info.render.triangles);
          const cat = {}; scene.traverseVisible(o => { if (!o.isMesh) return; let k = CHUNKS.includes(o) ? 'chunk' : o.isSkinnedMesh ? 'skin' : 'mesh'; let p = o; while (p.parent && p.parent !== scene) p = p.parent; if (p === inside.room.group) k = 'room:' + (o.parent.userData.name || o.parent.name || '?').replace(/_\d+$/, ''); const e = cat[k] || (cat[k] = { n: 0, tri: 0 }); e.n++; e.tri += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
          console.log('ICAT ' + Object.entries(cat).sort((a, b) => b[1].tri - a[1].tri).slice(0, 20).map(([k, e]) => k + ':' + e.n + '/' + Math.round(e.tri / 1000) + 'k').join(' ')); let objs = 0; scene.traverse(() => objs++); const tc = {}; for (const c of scene.children) { const k = c.type + ':' + (c.userData.name ? c.userData.name.replace(/_.*/, '') : c.geometry ? c.geometry.type : '') + (peds.some(p => p.o === c) ? ':ped' : cars.some(q => q.obj === c) ? ':car' : CHUNKS.includes(c) ? ':chunk' : ''); tc[k] = (tc[k] || 0) + 1; } console.log('TOP ' + Object.entries(tc).sort((a, b) => b[1] - a[1]).slice(0, 25).map(e => e.join('=')).join(' ')); console.log('SCENE objects=' + objs + ' children=' + scene.children.length);
        })();
      } else if (auto === 'clips') { console.log('CLIPS ' + Object.keys(clips).join(','));
      } else if (auto === 'needs') {
        game.on = true; Object.assign(L.needs, { faim: 100, soif: 100, hygiene: 100, sommeil: 100, sante: 100 }); const g0 = gameNow(); for (let i = 0; i < 600; i++) { updateLife(1); GT.min += 1440 / DAY_SEC; }
        console.log('NEEDS after 10 real min: ' + JSON.stringify(Object.fromEntries(Object.entries(L.needs).map(([k, v]) => [k, Math.round(v)]))) + ' sick=' + L.sick + ' gameMin=' + Math.round(gameNow() - g0));
      } else if (auto === 'enterT') {
        window.PENDING = (async () => { const ds = [doors.find(d => d.service === 'banque'), doors.find(d => d.service === 'pharmacie'), doors.find(d => d.type === 'resto'), doors.find(d => d.service === 'banque')]; const r = [];
          for (const d of ds) { const a = performance.now(); await enterDoor(d); r.push(Math.round(performance.now() - a)); exitInterior(true); }
          console.log('ENTER ms (cold, warm, warm, revisit) = ' + r.join(', ')); })();
      } else if (auto === 'busview') {
        const b = buses[+(Q.get('n') || 4)]; setFreeCam(true); const p = b.obj.position; for (const mk of scene.children) if (mk.isGroup && mk.children.some(c => c.material && c.material.transparent && c.material.opacity < 0.4)) mk.visible = false; camera.position.set(p.x + 6, 14, p.z + 6); controls.target.set(p.x, 1.5, p.z); controls.update();
      } else if (auto === 'hotelT') {
        window.PENDING = (async () => { const hd = doors.find(d => d.service === 'hotel'); const a = performance.now(); try { await enterDoor(hotelRoomDoor(hd)); } catch (e) { console.log('HERR ' + e.message + (e.stack || '').slice(0, 300)); } console.log('HOTELT inside=' + !!inside + ' ms=' + Math.round(performance.now() - a)); })();
      } else if (auto === 'basket') {
        const c = players[0]; for (let i = 0; i < 70; i++) step(); setFreeCam(true); const B = updatePeds.courts[c.ox + ',' + c.oz].ball.position; camera.position.set(B.x + 5, 4, B.z - 5); controls.target.set(B.x, 0.8, B.z); controls.update();
      } else if (auto === 'kerb') {
        setFreeCam(true); const x = blockC(6) + 24, z = blockC(6); camera.position.set(x + 14, 3.2, z + 18); controls.target.set(x - 2, 0.5, z - 8); controls.update();
      } else if (auto === 'lotview') {
        const lot = gates[0].lot; setFreeCam(true); camera.position.set(lot.x + 34, 30, lot.z + 40); controls.target.set(lot.x, 0, lot.z); controls.update();
      } else if (auto === 'toll') { // drive north-bound into the inner lane of the north toll, check arms one by one
        const T = WORLD.tolls[0], c = parkedPlayerCars.find(c => !c.obj.userData.fire) || parkedPlayerCars[0], lane = +(Q.get('lane') || HW.lanes[0]), sd = +(Q.get('sd') || 1);
        const poor = Q.get('poor'); c.obj.position.set(T.x + sd * lane, SW + 0.24, T.z + 14); c.obj.rotation.y = 0; player.pos.copy(c.obj.position); player.pos.x += 2.5; step(); toggleCar(); M.money = poor ? 1 : 50; L.bank = poor ? 0 : 100;
        keys.add('KeyW'); for (let i = 0; i < 70; i++) step(); keys.clear(); player.inCar.speed = 0; for (let i = 0; i < 10; i++) step();
        for (let i = 0; i < 3; i++) step(); const st = { tolls: WORLD.tolls.length, tollGates: gates.filter(g => g.lot === T).length, stopZ: +(player.inCar.obj.position.z - T.z).toFixed(1), prompt: lifePrompt(), touchBtn: (document.getElementById('dExit') || {}).textContent };
        if (Q.get('touch')) { window.PENDING = (async () => { await new Promise(r => setTimeout(r, 500)); const de = document.getElementById('dExit'); st.touchLabel = de.textContent; const m0 = M.money + L.bank; de.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); await new Promise(r => setTimeout(r, 120)); de.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); for (let i = 0; i < 30; i++) step(); st.paidByTouch = m0 - (M.money + L.bank); st.lifted = gates.filter(g => g.lot === T).map(g => +g.lift.toFixed(2)); st.stillInCar = !!player.inCar; console.log('TOLLTOUCH ' + JSON.stringify(st)); })(); return; }
        const ok = lifeAction(); for (let i = 0; i < 30; i++) step(); st.lifted = gates.filter(g => g.lot === T).map(g => +g.lift.toFixed(2)); st.money = M.money + L.bank;
        keys.add('KeyW'); for (let i = 0; i < 90; i++) step(); keys.clear(); st.afterZ = +(player.inCar.obj.position.z - T.z).toFixed(1); for (let i = 0; i < 60; i++) step(); st.liftAfter = gates.filter(g => g.lot === T).map(g => +g.lift.toFixed(2));
        console.log('TOLL ' + JSON.stringify(st)); setFreeCam(true); camera.position.set(T.x + 22, 22, T.z + 26); controls.target.set(T.x, 0, T.z); controls.update();
      } else if (auto === 'roadnet') { // every road end must meet another road, a town grid or a car park / site entrance
        const W2 = WORLD, TH2 = W2.townN * P / 2 + 6, boxes = [[-HALF - 6, -HALF - 6, HALF + 6, HALF + 6]].concat(Object.values(W2.cities).map(([x, z]) => [x - TH2, z - TH2, x + TH2, z + TH2]));
        const roads = WORLD_ROADS.filter(r => !r.rail), segs = r => { const P2 = r.closed ? r.pts.concat([r.pts[0]]) : r.pts; const o = []; for (let k = 0; k + 1 < P2.length; k++) o.push([P2[k][0], P2[k][1], P2[k + 1][0], P2[k + 1][1]]); return o; };
        const dead = []; let ends = 0;
        roads.forEach((r, i) => { if (r.closed) return; for (const [ex, ez] of [r.pts[0], r.pts[r.pts.length - 1]]) { ends++;
          const inBox = boxes.some(b => ex >= b[0] && ex <= b[2] && ez >= b[1] && ez <= b[3]);
          const meets = roads.some((o, j) => j !== i && segs(o).some(sg => distSeg(ex, ez, sg) < o.w / 2 + (o.hw ? 9 : 7)));
          const site = [...(W2.airports || []).map(A => (A.road || [A.gate, ...A.via]).slice(-1)[0]), ...(W2.quarries || []).map(q => q.road[q.road.length - 1]), W2.farm && W2.farm.road[W2.farm.road.length - 1], ...PARK_ENDS, ...(W2.villages || []).map(v => v.road[v.road.length - 1])].filter(Boolean).some(p => Math.hypot(p[0] - ex, p[1] - ez) < 2);
          if (!inBox && !meets && site) ends--, dead.siteN = (dead.siteN || 0) + 1; else if (!inBox && !meets) dead.push({ road: i, hw: !!r.hw, end: [Math.round(ex), Math.round(ez)], site }); } });
        console.log('ROADNET roads=' + roads.length + ' ends=' + ends + ' dead=' + dead.length + ' siteEnds=' + (dead.siteN || 0)); for (const d of dead) { const r = roads[d.road]; console.log('DEAD ' + d.road + ' n=' + r.pts.length + ' w=' + r.w + ' end=' + d.end + ' site=' + d.site + ' first=' + r.pts[0].map(Math.round) + ' last=' + r.pts[r.pts.length - 1].map(Math.round)); }
      } else if (auto === 'rules') { const big = jobSpots.filter(s => s.kind === 'factory' && s.big); const bank = doors.find(d => bizKey(d) === 'banque'); const st = { bigFac: big.length, bigPos: big.map(s => [Math.round(s.pos.x), Math.round(s.pos.z)]), forSale: facSpots().length, bankRows: bank ? bizRows(bank).length : 'nobank' };
        console.log('RULES ' + JSON.stringify(st));
      } else if (auto === 'shops2') { const fl = doors.filter(d => d.service === 'fleuriste'), cc = doors.filter(d => d.service === 'concession'), dl = jobSpots.filter(s => s.kind === 'dealer');
        const per = {}; for (const k of CITY_KEYS) per[k] = { veh: VCAT.filter(v => { const e = exclusiveCity(v.n); return !e || e === k; }).length, excl: VCAT.filter(v => exclusiveCity(v.n) === k).length, furn: FURN.filter(f => soldHere(f[0], ...({ centre: [0, 0] }[k] || WORLD.cities[k]))).length, plants: PLANTS.filter(f => proto[f[0]] && soldHere(f[0], ...({ centre: [0, 0] }[k] || WORLD.cities[k]))).length };
        console.log('PER ' + JSON.stringify(per) + ' vcat=' + VCAT.length); console.log('SHOPS2 ' + JSON.stringify({ fleuristes: fl.map(d => cityKeyAt(d.x, d.z) + ':' + shopName(d)), concessions: cc.map(d => cityKeyAt(d.x, d.z)), gareDealers: dl.length, plantsMissing: PLANTS.filter(p => !proto[p[0]]).map(p => p[0]), vcat: VCAT.length, per }));
        const d = fl[0]; if (d) window.PENDING = (async () => { player.pos.set(d.x + d.out[0] * 0.8, SW, d.z + d.out[1] * 0.8); step(); await enterDoor(d); for (let i = 0; i < 10; i++) step(); const R2 = inside.room; setFreeCam(true); camera.position.set(R2.ox + 7.5, 7, R2.oz + 13); controls.target.set(R2.ox + 7.5, 0, R2.oz + 4); controls.update(); serviceMenu(d); { const t = document.getElementById('menu').innerText.split('\n'); for (let i = 0; i < t.length; i += 12) console.log('MENU ' + t.slice(i, i + 12).join(' | ')); } closeMenu(); })();
      } else if (auto === 'gdealer') { const sp = jobSpots.filter(s => s.kind === 'dealer')[+(Q.get('i') || 0)]; game.on = true; player.pos.set(sp.pos.x, SW, sp.pos.z); for (let i = 0; i < 8; i++) step(); console.log('GD ' + lifePrompt()); L.permis = true; M.money = 0; L.bank = 900000;
        window.PENDING = (async () => { const R = await (await fetch(BASE + 'vmp/info.json')).json(); VCAT = R.map(i => ({ n: i.n, cat: i.cat, ...vehSpecs(i.n, i.cat) })); const v = VCAT.find(v => v.cat === 'car' && soldHere(v.n, sp.pos.x, sp.pos.z)); await buyVeh(sp.door, v); for (let i = 0; i < 6; i++) step(); setFreeCam(true); camera.position.set(sp.pos.x + 18, 16, sp.pos.z + 18); controls.target.set(sp.pos.x, 0, sp.pos.z); controls.update(); for (let i = 0; i < 4; i++) step(); console.log('GD bought ' + v.n); })();
      } else if (auto === 'models') { for (const k of ['concession', 'entrepot', 'fleuriste']) console.log('MODELS ' + k + ' ' + doors.filter(d => d.service === k).map(d => d.bld && d.bld.p ? modelBase(d.bld.p.nm) : '?').join(','));
        console.log('MODELS depots ' + depots.length + ' rail ' + railDepots.length + ' air ' + airDepots.length + ' gareDealers ' + jobSpots.filter(s => s.kind === 'dealer').length);
      } else if (auto === 'conform') { const REF = { mairie: 'Building_14', police: 'Building_26', hospital: 'Building_23', banque: 'Building_27', finance: 'Building_17_3', assurance: 'Building_7_1', emploi: 'Building_9_1', immobilier: 'Building_6', bureaux: 'Building_11_5', supermarche: 'Building_16_1', epicerie: 'Building_16_1', pharmacie: 'Building_12', meubles: 'Building_22_1', cafe: 'Building_19_3', resto: 'Building_13', hotel: 'Building_15', jouets: 'Building_10', concession: 'Building_16_2', taxi: 'Building_24' };
        const by = {}; for (const d of doors) { const k = d.service; if (!k) continue; const m = d.bld && d.bld.p ? modelBase(d.bld.p.nm) : '?'; const c = by[k] || (by[k] = {}); c[cityKeyAt(d.x, d.z) + ':' + m] = (c[cityKeyAt(d.x, d.z) + ':' + m] || 0) + 1; }
        for (const [k, c] of Object.entries(by)) console.log('CONF ' + k + ' ref=' + (REF[k] || '-') + ' now=' + DESIG[k] + ' ' + JSON.stringify(c));
        const reg = {}; for (const c of cars) { const k = cityKeyAt(c.obj.position.x, c.obj.position.z); reg[k] = (reg[k] || 0) + 1; } console.log('CONF traffic ' + JSON.stringify(reg) + ' buses=' + (window.buses ? buses.length : '?'));
        const roads = WORLD_ROADS.filter(r => !r.rail); for (const st of [[WORLD.cities.nord[0] + 28, -3230 + 16], [-3230 + 16, WORLD.cities.ouest[1] + 28], [3230 - 16, WORLD.cities.est[1] - 28], [WORLD.cities.port[0] + 28, 3420 - 16]]) { let best = 1e9; for (const r of roads) for (let k = 0; k + 1 < r.pts.length; k++) best = Math.min(best, distSeg(st[0], st[1], [r.pts[k][0], r.pts[k][1], r.pts[k + 1][0], r.pts[k + 1][1]])); const TH2 = WORLD.townN * P / 2; const tb = Object.values(WORLD.cities).map(([x, z]) => Math.max(0, Math.max(Math.abs(st[0] - x), Math.abs(st[1] - z)) - TH2)); console.log('CONF station ' + st.map(Math.round) + ' nearestRoad=' + Math.round(best) + 'm nearestTownGrid=' + Math.round(Math.min(...tb)) + 'm'); }
      } else if (auto === 'svcshot') { const d = doors.filter(d => (Q.get('v') ? !!d.village : true) && (d.service === (Q.get('k') || 'concession') || (!d.service && (Q.get('v') || !d.village) && d.type === Q.get('k'))))[+(Q.get('i') || 0)]; game.on = true; player.pos.set(d.x, SW, d.z + 3); for (let i = 0; i < 6; i++) step(); setFreeCam(true); camera.position.set(d.x + d.out[0] * 13 + d.out[1] * 4, SW + 5, d.z + d.out[1] * 13 - d.out[0] * 4); controls.target.set(d.x, SW + 2.5, d.z); controls.update(); for (let i = 0; i < 4; i++) step(); console.log('SVCSHOT ' + d.service + ' ' + Math.round(d.x) + ',' + Math.round(d.z) + ' prompt=' + lifePrompt());
      } else if (auto === 'ictraffic') { window.PENDING = (async () => { for (let k = 0; k < 200 && !RVEH.length; k++) await new Promise(r => setTimeout(r, 100));
          const IR = RROUTES.filter(r => r.kind === 'ic'), HR = RROUTES.filter(r => r.kind === 'hw'); let wrong = 0, lanes = 0;
          for (const r of IR) for (const sAt of [10, r.len - 10]) { const [x, z, h] = routeAt(r, sAt); let best = 1e9, bh = 0; for (const hr of HR) for (let i = 1; i < hr.p.length; i++) { const a = hr.p[i - 1], b = hr.p[i], d = distSeg(x, z, [a[0], a[1], b[0], b[1]]); if (d < best) { best = d; bh = Math.atan2(b[0] - a[0], b[1] - a[1]); } } if (best < 3) { lanes++; if (Math.cos(h - bh) < 0.9) wrong++; } else if (!window._bd || window._bd.length < 4) (window._bd = window._bd || []).push(best.toFixed(1)); }
          const V = RVEH.filter(v => v.r.kind === 'ic'), st = new Map(), laps = new Map(); let maxStop = 0, ov = 0, ovS = []; const prev = new Map(V.map(v => [v, v.s]));
          for (let i = 0; i < 3000; i++) { updateRouteTraffic(0.1); updateGates(0.1); for (const v of V) { if (v.s < prev.get(v) - 50) laps.set(v, (laps.get(v) || 0) + 1); prev.set(v, v.s); const t = v.v < 0.3 && v.s > 0 ? (st.get(v) || 0) + 0.1 : 0; st.set(v, t); maxStop = Math.max(maxStop, t); }
            if (i % 10 === 0) for (const a of V) { if (a.s < 0) continue; for (const b of RVEH) { if (b === a || b.s < 0 || (b.r === a.r)) continue; if (b.r.kind === 'ic' && b.uid < a.uid) continue; const dx = b.o.position.x - a.o.position.x, dz = b.o.position.z - a.o.position.z, hh = a.o.rotation.y, fx = Math.sin(hh), fz = Math.cos(hh), al = Math.abs(dx * fx + dz * fz), lt = Math.abs(dx * fz - dz * fx); if (al < 4 && lt < 1.8 && Math.abs(b.o.position.y - a.o.position.y) < 2) { ov++; if (ovS.length < 6) ovS.push(b.r.kind + '@' + Math.round(a.o.position.x) + ',' + Math.round(a.o.position.z)); } } } }
          console.log('ICTRAFFIC ' + JSON.stringify({ routes: IR.length, veh: V.length, mergeLanesChecked: lanes, wrongWay: wrong, maxStopS: +maxStop.toFixed(1), lapsDone: [...laps.values()].reduce((a, b) => a + b, 0), overlaps: ov, ovS, bd: window._bd, maxY: +Math.max(...IR.map(r => Math.max(...r.ys))).toFixed(2) }));
          const v = V[0]; game.on = true; player.pos.set(v.o.position.x + 8, 0, v.o.position.z); for (let i = 0; i < 4; i++) step(); })();
      } else if (auto === 'rtraffic') { window.PENDING = (async () => { for (let k = 0; k < 200 && !RVEH.length; k++) await new Promise(r => setTimeout(r, 100)); const T = WORLD.tolls[0]; let opened = 0, maxGap = 0; const col = { n: 0 };
          for (let i = 0; i < 1200; i++) { updateRouteTraffic(0.1); updateGates(0.1); if (gates.some(g => g.lot === T && g.npcBy)) opened++; }
          for (const r of RROUTES) { const l = RVEH.filter(v => v.r === r).sort((a, b) => a.s - b.s); for (let i = 1; i < l.length; i++) if (l[i].s - l[i - 1].s < 3 && l[i].s > 0) col.n++; }
          const stopped = {}; for (const v of RVEH) if (v.v < 0.3) stopped[v.r.kind] = (stopped[v.r.kind] || 0) + 1; const ovk = {}; for (const r of RROUTES) { const l = RVEH.filter(v => v.r === r).sort((a, b) => a.s - b.s); for (let i = 1; i < l.length; i++) if (l[i].s - l[i - 1].s < 3) ovk[r.kind + (l[i].s < 0 || l[i-1].s < 0 ? '-spawn' : '')] = (ovk[r.kind] || 0) + 1; } console.log('RTK ' + JSON.stringify(ovk)); console.log('RTS ' + RVEH.filter(v => v.v < 0.3 && v.r.kind === 'hw').slice(0, 12).map(v => Math.round(v.s) + '/' + Math.round(v.r.len) + ' g' + v.r.gates.map(g => Math.round(g.s) + (g.gt.npcBy ? '*' : '')).join(',') + (v.lead ? ' L' + Math.round(v.lead.s - v.s) : '')).join(' | ')); console.log('RT ' + JSON.stringify({ veh: RVEH.length, trucks: RVEH.filter(v => v.truck).length, town: RVEH.filter(v => v.r.kind === 'town').length, hw: RVEH.filter(v => v.r.kind === 'hw').length, tollOpenFrames: opened, overlaps: col.n, stopped, trucksInTown: RVEH.filter(v => v.truck && v.r.kind === 'town').length }));
          const v = RVEH.find(v => v.r.kind === 'hw' && v.truck) || RVEH[0]; game.on = true; player.pos.set(v.o.position.x + 8, 0, v.o.position.z); for (let i = 0; i < 4; i++) step(); setFreeCam(true); camera.position.set(v.o.position.x + 25, 18, v.o.position.z + 25); controls.target.copy(v.o.position); controls.update(); step(); })();
      } else if (auto === 'pack') { game.on = true; window.PENDING = (async () => { const md = doors.find(d => d.service === 'mairie'); player.pos.set(md.x, SW, md.z); L.bank = 50000; M.money = 0; L.permis = true; const o = {}; const click = (sel) => { const b = document.querySelector('#usine ' + sel); if (!b) throw new Error('no ' + sel); b.click(); };
          FAC.mairie = true; FAC.cs = { step: 1 }; openFactory(); click('[data-cs="k:metal"]'); o.s2 = /Pack Entrepreneur/.test(document.getElementById('usine').textContent); click('[data-cs="next"]'); o.s3 = /indépendante/.test(document.getElementById('usine').textContent); click('[data-cs="next"]'); o.s4 = !!document.querySelector('#usine table'); click('[data-cs="pack"]');
          o.signLocked = document.querySelector('#usine [data-cs="sign"]').disabled; const cb = document.querySelector('#csRead'); cb.checked = true; cb.onchange(); click('[data-cs="sign"]'); o.step6 = FAC.cs.step; const b0 = L.bank; click('[data-cs="create"]');
          const P = L.pack; o.paid = b0 - L.bank; o.rent = P && P.rent; o.granted = { fac: L.fac && L.fac.mode, wh: L.wh[P.wh] && L.wh[P.wh].mode + '/' + L.wh[P.wh].size, office: P.office != null && L.biz[P.office].mode, truck: L.truck, truckObj: !!(coTruck && coTruck.obj.parent) };
          o.second = (() => { try { ECO.createCompany(ecoState().companies, playerId(), 'X', 'agro'); return 'created!'; } catch (e) { return e.message; } })();
          const bD = L.bank; const dailyBefore = L.bank; bizDaily(); GT.day += 1; bizDaily(); o.officeNoDailyRent = L.bank === dailyBefore;
          GT.day = P.due; updateContracts(0); o.month2 = { paid: bD - L.bank, n: P.paid };
          L.bank = 0; M.money = 0; GT.day = P.due; updateContracts(0); o.unpaid1 = { missed: P.missed, pen: P.pen, state: P.state };
          GT.day = P.due; updateContracts(0); o.unpaid2 = { state: P.state, fac: L.fac, wh: !!L.wh[P.wh], office: !!(L.biz || {})[P.office], truck: L.truck };
          // end of term: renew / buy
          L.bank = 1e6; Object.assign(P, { state: 'actif', paid: P.months, due: GT.day, missed: 0, arrears: 0, pen: 0 }); packGrant(P); updateContracts(0); o.term = P.state; const rows = packMairieRows(); o.termRows = rows.map(r => r.t || r.sep).join(' | '); rows.find(r => /Acheter/.test(r.t || '')).fn(); o.bought = { state: P.state, fac: L.fac.mode, wh: L.wh[P.wh].mode, office: L.biz[P.office].mode, truck: L.truck };
          // independent
          delete ecoState().companies[playerId()]; L.pack = null; L.fac = null; L.wh = {}; L.biz = {}; dropTruck(); L.bank = 50000; FAC.cs = { step: 1 }; FAC.mairie = true; openFactory(); click('[data-cs="k:scierie"]'); click('[data-cs="next"]'); click('[data-cs="next"]'); click('[data-cs="indep"]'); const b1 = L.bank; click('[data-cs="create"]');
          o.indep = { paid: b1 - L.bank, fac: L.fac, truck: L.truck, truckNull: companyTruck() === null, checklist: (document.getElementById('usine').textContent.match(/⬜/g) || []).length };
          for (const [kk, vv] of Object.entries(o)) console.log('PK ' + kk + ' ' + JSON.stringify(vv)); closeFactory(); })();
      } else if (auto === 'packshot') { game.on = true; window.PENDING = (async () => { const md = doors.find(d => d.service === 'mairie'); player.pos.set(md.x, SW, md.z); L.bank = 50000; FAC.mairie = true; FAC.cs = { step: +(Q.get('st') || 5), k: Q.get('k') || 'metal', mode: 'pack' }; openFactory(); })();
      } else if (auto === 'loans') { game.on = true; window.PENDING = (async () => { const o = {}, $c = () => L.bank + M.money; L.bank = 1000; M.money = 0; L.earned = 0; L.loans = []; L.startLoanUsed = false; delete ecoState().companies[playerId()];
          o.refusePerso = loanCheck('perso').why; o.refuseEquip = loanCheck('equip').why;
          // UI: start loan through the panel
          openLoans(); document.querySelector('#usine [data-lk="demarrage"]').click(); const r = document.querySelector('#lamt'); r.value = 20000; r.oninput(); o.takeLocked = document.querySelector('#usine [data-ltake]').disabled; const cb = document.querySelector('#lread'); cb.checked = true; cb.onchange(); const b0 = L.bank; document.querySelector('#usine [data-ltake]').click(); const l = myLoans()[0];
          o.start = { got: L.bank - b0, monthly: l.monthly, again: loanCheck('demarrage').why };
          const b1 = $c(); loanTick(); o.sameDayNoDebit = $c() === b1; GT.day = l.due; loanTick(); loanTick(); o.oneDebit = b1 - $c(); 
          // company lost: debt stays
          ECO.createCompany(ecoState().companies, playerId(), 'T', 'agro'); L.fac = { i: 0, mode: 'rent', day: GT.day }; delete ecoState().companies[playerId()]; L.fac = null; o.afterLoss = { loans: myLoans().length, left: loanLeft(l) };
          // unpaid then regularised
          L.bank = 0; M.money = 0; GT.day = l.due; loanTick(); o.unpaid = { missed: l.missed, pen: l.pen, blocked: loanCheck('perso').why }; L.bank = 100000; const b2 = $c(); GT.day = l.due; loanTick(); o.regul = { paid: b2 - $c(), expect: 2 * l.monthly + 167, paidN: l.paidN, missed: l.missed };
          // long absence: 3 dues late, one per tick, never double
          GT.day = l.due + 2 * ECO.MONTH_DAYS; const b3 = $c(); for (let i = 0; i < 10; i++) loanTick(); o.catchUp = { paid: b3 - $c(), paidN: l.paidN, done: l.done };
          // interest loan with company + income
          ECO.createCompany(ecoState().companies, playerId(), 'T2', 'metal'); const co = myCompany(); co.revenue = 400000; co.day0 = GT.day - 40; L.earned = 5000; const c = loanCheck('equip'); o.equip = c; const l2 = loanTake('equip', 50000); o.equipLoan = { monthly: l2.monthly, total: l2.monthly * 6 };
          GT.day = l2.due; loanTick(); o.capAfter1 = loanCapital(l2); const b4 = $c(); loanRepayNow(l2); o.early = { paid: b4 - $c(), done: l2.done };
          o.invest = loanCheck('invest'); o.saved = (() => { saveGame(true); const sv = JSON.parse(localStorage.getItem('cartooncity_save')); return sv.x2.loans.length + ' loans, startUsed=' + sv.x2.startLoanUsed; })();
          for (const [k, v] of Object.entries(o)) console.log('LN ' + k + ' ' + JSON.stringify(v)); closeFactory(); })();
      } else if (auto === 'loanshot') { game.on = true; window.PENDING = (async () => { L.bank = 5000; L.loans = []; L.startLoanUsed = false; loanTake('demarrage', 15000); GT.day += 31; loanTick(); openLoans(); if (Q.get('k')) { document.querySelector('#usine [data-lk="' + Q.get('k') + '"]').click(); } })();
      } else if (auto === 'gasprice') { game.on = true; const hw = pumpSpots.filter(p => p.hw), city = pumpSpots.find(p => !p.hw); const o = makeObject('Car_1_A'); scene.add(o); const car = { obj: o, speed: 0, owned: true, fuel: 50, hp: 100, name: 'T' }; parkedPlayerCars.push(car); player.inCar = car; const at = (p) => { o.position.set(p.x, SW + 0.24, p.z); car.speed = 0; return lifePrompt(); };
        const r = { hwPumps: hw.map(p => p.hw), cityPrompt: at(city), hwPrompt: hw[0] && at(hw[0]) }; const S = wevState(); S.calm = 0; wevStart('penurie'); at(hw[0]); const m0 = M.money = 500; car.fuel = 50; lifeAction(); r.shortageHw = { paid: m0 - M.money, fuel: car.fuel }; at(city); M.money = 500; car.fuel = 50; lifeAction(); r.shortageCity = { paid: 500 - M.money, fuel: car.fuel }; console.log('GASPRICE ' + JSON.stringify(r));
      } else if (auto === 'gasshot') { const L2 = doors.filter(d => d.service === 'station'); console.log('GASN ' + L2.map(d => cityKeyAt(d.x, d.z)).join(',')); const d = L2[+(Q.get('i') || 0)]; game.on = true; player.pos.set(d.x, SW, d.z + 6); for (let i = 0; i < 30; i++) step(); setFreeCam(true); camera.position.set(d.x + 26, 24, d.z + 40); controls.target.set(d.x, 0, d.z + 10); controls.update(); for (let i = 0; i < 3; i++) step(); console.log('GASAT ' + cityKeyAt(d.x, d.z));
      } else if (auto === 'ctraffic') { let maxOv = 0, ovF = 0, still = 0; for (let i = 0; i < 1500; i++) { updateSignals(0.05); updateCars(0.05); if (i % 50 === 0) { let ov = 0; for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) if (cars[a].obj.position.distanceTo(cars[b].obj.position) < 2.6) ov++; maxOv = Math.max(maxOv, ov); ovF += ov; } }
        const kinds = {}; for (let a = 0; a < cars.length; a++) for (let b = a + 1; b < cars.length; b++) { const A = cars[a], B = cars[b]; if (A.obj.position.distanceTo(B.obj.position) < 2.6) { const dh = Math.abs(Math.atan2(Math.sin(A.obj.rotation.y - B.obj.rotation.y), Math.cos(A.obj.rotation.y - B.obj.rotation.y))); const k = A.mode + '/' + B.mode + ':' + (dh < 0.5 ? 'same' : dh > 2.6 ? 'opp' : 'cross') + (A.route || B.route ? ':bus' : ''); kinds[k] = (kinds[k] || 0) + 1; } } console.log('CTK ' + JSON.stringify(kinds));
        still = cars.filter(c => c.v < 0.2).length; console.log('CT ' + JSON.stringify({ cars: cars.length, overlapSamples: ovF, maxOverlap: maxOv, stoppedEnd: still }));
      } else if (auto === 'signs') { const st = {}, bad = []; for (const g of SIGNLOG) { let res = 'ok'; if (g.d && g.d.bld && g.d.bld.p) { const p = g.d.bld.p, o = g.d.out, H = g.d.bld.h; // facade plane = side of the lot rectangle the door faces
            const face = o[0] > 0.5 ? p.x1 : o[0] < -0.5 ? p.x0 : o[1] > 0.5 ? p.z1 : p.z0, pos = Math.abs(o[0]) > 0.5 ? g.x : g.z, out = (pos - face) * (Math.abs(o[0]) > 0.5 ? Math.sign(o[0]) : Math.sign(o[1]));
            res = out < -0.15 ? 'dans_le_mur' : out > 0.35 ? 'flotte' : 'ok'; if (g.y - SW > H - 0.5) res = 'au_dessus_du_toit'; g.out = +out.toFixed(2); g.H = +H.toFixed(1); } else if (g.k === 'MarketSign_sol') res = 'au_sol'; else if (g.k === 'pied') res = 'panneau_sur_pied';
          const key = g.k + ':' + res; st[key] = (st[key] || 0) + 1; if (res !== 'ok' && res !== 'panneau_sur_pied' && bad.length < 14) bad.push(g.k + ' ' + res + ' out=' + g.out + ' H=' + g.H + ' ' + (g.d ? (g.d.service || g.d.type) + '@' + (g.d.bld && g.d.bld.nm) : g.village)); }
        console.log('SIGNS ' + JSON.stringify(st) + ' villageMarket=' + SIGNLOG.filter(g => g.d && g.d.village && /Market/.test(g.k)).length + ' villagePharma=' + SIGNLOG.filter(g => g.d && g.d.village && g.k === 'plaque').length + ' villageGroc=' + doors.filter(d => d.village && d.type === 'epicerie').length); for (const b of bad) console.log('SIGNBAD ' + b);
      } else if (auto === 'busdrive') { const o = makeObject(Q.get('m') || 'Bus_1'); scene.add(o); o.position.set(+(Q.get('x') || -300), 0.24, +(Q.get('z') || -1400)); o.rotation.y = 0; const car = { obj: o, speed: 0, owned: true, fuel: 100, hp: 100, name: 'Bus' }; parkedPlayerCars.push(car); player.pos.set(o.position.x + 2.5, 0, o.position.z); step(); toggleCar(); if (!player.inCar) { player.inCar = car; }
        keys.add('KeyW'); const dbg = []; for (let i = 0; i < 60; i++) { updatePlayerCar(0.05); if (i < 3) dbg.push([+player.inCar.speed.toFixed(2), Math.round(player.inCar.obj.position.z), keys.size, player.inCar === car]); } console.log('BDBG ' + JSON.stringify(dbg) + ' fuel=' + car.fuel + ' f=' + JSON.stringify(axis())); const v0 = player.inCar.speed; const rs = []; keys.add('KeyD'); let minV = 99; for (let i = 0; i < 40; i++) { updatePlayerCar(0.05); const c = player.inCar, h = c.obj.rotation.y; rs.push([c.obj.position.x + Math.sin(h) * (c.len * 0.3), c.obj.position.z + Math.cos(h) * (c.len * 0.3)]); minV = Math.min(minV, c.speed); if (i % 5 === 0) dbg.push([i, +c.speed.toFixed(1), +h.toFixed(2), +(c.st || 0).toFixed(2)]); } console.log('BDBG2 ' + JSON.stringify(dbg.slice(3)));
        keys.clear(); // turning radius of the rear axle path (3 points)
        const [A, B, C] = [rs[5], rs[20], rs[35]], a2 = Math.hypot(B[0] - C[0], B[1] - C[1]), b2 = Math.hypot(A[0] - C[0], A[1] - C[1]), c2 = Math.hypot(A[0] - B[0], A[1] - B[1]), ar = Math.abs((B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1])) / 2;
        console.log('BUSDRIVE ' + JSON.stringify({ len: +player.inCar.len.toFixed(1), speedStraightKmh: Math.round(v0 * 3.6), speedInTurnKmh: Math.round(minV * 3.6), radius: +(a2 * b2 * c2 / (4 * ar)).toFixed(1) }));
      } else if (auto === 'icdrive') { const ic = ICS[+(Q.get('i') || 0)], sg = +(Q.get('s') || 1); const o = makeObject(Q.get('m') || 'Car_1_A'); scene.add(o); const w0 = sg * (IC.ROW - 8); o.position.set(ic.x + ic.vx * w0, RT + 0.24, ic.z + ic.vz * w0); o.rotation.y = Math.atan2(sg * ic.vx, sg * ic.vz); const car = { obj: o, speed: 0, owned: true, fuel: 100, hp: 100, name: 'T' }; parkedPlayerCars.push(car); player.pos.set(o.position.x + 2.5, 0, o.position.z); step(); toggleCar(); if (!player.inCar) player.inCar = car;
        const rc = new THREE.Raycaster(); keys.add('KeyW'); const log = []; let maxGap = 0, maxU = 0; for (let i = 0; i < 260; i++) { updatePlayerCar(0.05); const c = player.inCar.obj.position, dx = c.x - ic.x, dz = c.z - ic.z, v = dx * ic.vx + dz * ic.vz, u = dx * ic.ux + dz * ic.uz; rc.set(new THREE.Vector3(c.x, c.y + 3, c.z), new THREE.Vector3(0, -1, 0)); const hit = rc.intersectObjects(scene.children, true).filter(h => h.object.visible && !h.object.isSprite && h.object !== player.inCar.obj && !player.inCar.obj.children.includes(h.object))[0]; const gap = hit ? c.y - 0.24 - hit.point.y : 99; if (Math.abs(v) < IC.J) { maxGap = Math.max(maxGap, Math.abs(gap)); maxU = Math.max(maxU, Math.abs(u)); } if (i % 10 === 0) log.push([Math.round(v), +c.y.toFixed(2), +gap.toFixed(2), +u.toFixed(1), Math.round(player.inCar.speed * 3.6)]); if (sg * v < -IC.ROW + 10) break; }
        keys.clear(); const c = player.inCar.obj.position, vEnd = (c.x - ic.x) * ic.vx + (c.z - ic.z) * ic.vz; console.log('ICDRIVE ' + ic.n + ' s=' + sg + ' end_v=' + Math.round(vEnd) + ' crossed=' + (sg * vEnd < -IC.ROW + 12) + ' maxGap=' + maxGap.toFixed(2) + ' maxU=' + maxU.toFixed(1) + ' ' + JSON.stringify(log));
      } else if (auto === 'iccheck') { // every 2 m of every ramp (exit + entry, both sides) must lie on a Kenney road piece
        const K = PUTLOG.filter(p => /^K_road-(straight|curve|crossroad|intersection|side)/.test(p[0]));
        const on = (x, z) => K.some(([n, px, , pz, rot, sc, sz]) => { const dx = x - px, dz = z - pz; if (dx * dx + dz * dz > 400) return false; const c = Math.cos(rot), s = Math.sin(rot), lx = dx * c - dz * s, lz = dx * s + dz * c, b = proto[n].bb;
          if (/curve/.test(n)) { const r = Math.hypot(lx + 8, lz - 8); return Math.abs(lx) <= 8.2 && Math.abs(lz) <= 8.2 && r > 7.6 && r < 16.4; }
          const zs = sz || 1; return lx >= b.min.x - 0.2 && lx <= b.max.x + 0.2 && lz >= b.min.z * zs - 0.2 && lz <= b.max.z * zs + 0.2; });
        const onHw = (x, z) => WORLD_ROADS.some(r => r.hw && r.pts.some((p, i) => i && distSeg(x, z, [r.pts[i - 1][0], r.pts[i - 1][1], p[0], p[1]]) < HW.edge));
        const out = []; for (const ic of ICS) for (const q of [1, -1]) { const rp = icRamps(); for (const [nm, pl] of [['exit', rp.exit], ['entry', rp.entry]]) { const P = icPath(ic, q, pl); let bad = [], col = [], L = 0; for (let i = 1; i < P.length; i++) { const [a, b] = [P[i - 1], P[i]], d = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let f = 0; f < d; f += 2) { const x = a[0] + (b[0] - a[0]) * f / d, z = a[1] + (b[1] - a[1]) * f / d; L += 2; { const v = new THREE.Vector3(x, 0, z); if (collide(v, 1.0)) col.push(pl[i - 1].map(v => Math.round(v)).join('/')); } if (!on(x, z) && !onHw(x, z)) bad.push(pl[i - 1].map(v => Math.round(v)).join('/')); } } out.push(ic.n.slice(-6) + ' q' + q + ' ' + nm + ' len=' + L + ' gaps=' + bad.length + (bad.length ? ' at ' + [...new Set(bad)].slice(0, 4).join(' ') : '') + ' walls=' + col.length + (col.length ? ' at ' + [...new Set(col)].slice(0, 3).join(' ') : '')); } }
        { const ic = ICS[0], H = (t, w) => { const [x, z] = icPath(ic, 1, [[t, w]])[0]; return +(worldH(x, z) - IC.Y0).toFixed(2); }; console.log('ICH exitC ' + H(-112, 70) + ' entryC ' + H(102, 70) + ' leg ' + H(108, 45) + ' row ' + H(50, 76)); }
        for (const o of out) console.log('ICC ' + o);
      } else if (auto === 'icramp') { // the player drives: motorway right lane → exit taper → ramp → junction → entry ramp → merge back onto the motorway
        const res = []; for (const ic of ICS) for (const q of [1, -1]) { const rp = icRamps(), P = icPath(ic, q, [[-240, 6.55], ...rp.exit, ...rp.entry, [240, 6.55]]); let o = (player.inCar && player.inCar.obj); if (!o) { o = makeObject('Car_1_A'); scene.add(o); const car = { obj: o, speed: 0, owned: true, fuel: 100, hp: 100, name: 'T' }; parkedPlayerCars.push(car); player.pos.set(P[0][0] + 3, 0, P[0][1]); step(); toggleCar(); if (!player.inCar) player.inCar = car; }
          const car = player.inCar; o = car.obj; o.position.set(P[0][0], RT + 0.24, P[0][1]); o.rotation.y = Math.atan2(-(P[1][0] - P[0][0]), -(P[1][1] - P[0][1])); car.speed = 0; car.fuel = 100; car.hp = 100; let seg = 1, maxDev = 0, stuck = 0, steps = 0;
          for (; steps < 3000 && seg < P.length; steps++) { const c = o.position; while (seg < P.length - 1 && Math.hypot(P[seg][0] - c.x, P[seg][1] - c.z) < 7) seg++; const [tx, tz] = P[seg], fx = -Math.sin(o.rotation.y), fz = -Math.cos(o.rotation.y), dx = tx - c.x, dz = tz - c.z, cr = fx * dz - fz * dx;
            keys.clear(); keys.add('KeyW'); if (Math.abs(car.speed) * 3.6 > 45) { keys.delete('KeyW'); keys.add('KeyS'); } if (cr > 0.08 * Math.hypot(dx, dz)) keys.add('KeyD'); else if (cr < -0.08 * Math.hypot(dx, dz)) keys.add('KeyA');
            updatePlayerCar(0.05); const a = P[seg - 1], b = P[seg]; maxDev = Math.max(maxDev, distSeg(c.x, c.z, [a[0], a[1], b[0], b[1]])); stuck = Math.abs(car.speed) < 0.3 && steps > 40 ? stuck + 1 : 0; if (stuck > 60) break; if (seg === P.length - 1 && Math.hypot(P[seg][0] - c.x, P[seg][1] - c.z) < 8) { seg = P.length; } }
          keys.clear(); res.push(ic.n.slice(-6) + ' q' + q + ' done=' + (seg >= P.length) + ' at=' + seg + '/' + P.length + ' maxDev=' + maxDev.toFixed(1) + ' t=' + (steps * 0.05).toFixed(0) + 's'); }
        for (const r of res) console.log('ICRAMP ' + r);
      } else if (auto === 'hprobe') { const rc = new THREE.Raycaster(); const probe = (x, z) => { rc.set(new THREE.Vector3(x, 20, z), new THREE.Vector3(0, -1, 0)); const h = rc.intersectObjects(scene.children, true).filter(i => i.object.visible && !i.object.isSprite)[0]; return h ? +h.point.y.toFixed(3) + ':' + (h.object.name || h.object.parent && h.object.parent.name || h.object.type).slice(0, 18) : 'none'; };
        const pts = JSON.parse(Q.get('p') || '[]'); for (const [x, z, lab] of pts) console.log('HP ' + lab + ' ' + probe(x, z) + ' worldH=' + worldH(x, z).toFixed(3) + ' groundY=' + groundY(x, z).toFixed(3));
      } else if (auto === 'icshot') { const ic = ICS[+(Q.get('i') || 0)]; game.on = true; player.pos.set(ic.x + (+(Q.get('px') || 0)), RT, ic.z + (+(Q.get('pz') || 0))); for (let i = 0; i < 40; i++) step(); setFreeCam(true); const h = +(Q.get('h') || 230), d = +(Q.get('d') || 10), dx = +(Q.get('dx') || 0); camera.position.set(ic.x + dx, h, ic.z + d); controls.target.set(ic.x + (+(Q.get('tx') || 0)), +(Q.get('ty') || 0), ic.z + (+(Q.get('tz') || 0))); controls.update(); for (let i = 0; i < 6; i++) step(); console.log('ICSHOT ' + ic.n); { let n = 0, vis = 0; scene.traverse(o => { if (o.isMesh && o.material && o.material.map && o.material.map.image && /colormap/.test(o.material.map.image.src || o.material.map.name || '')) { n++; if (o.visible) vis++; } }); const kb = [...buckets.entries()].filter(([k]) => /^K_road|^K_bridge|^K_sign/.test(k)); console.log('KDBG meshes=' + n + ' vis=' + vis + ' buckets=' + kb.length + ' merged=' + kb.filter(([, b]) => b.merged).length + ' inst=' + kb.filter(([, b]) => b.inst).length + ' sample=' + kb.slice(0, 6).map(e => e[0] + ':' + e[1].mats.length + ':' + (e[1].mats[0] ? e[1].mats[0].elements.map(v => +v.toFixed(2)).join('/') : '')).join(' ; ')); }
      } else if (auto === 'kdbg') { for (const n of ['K_road-side-exit', 'K_road-side-entry', 'K_road-straight-z', 'K_road-straight']) { const p = proto[n]; console.log('KD ' + n + ' parts=' + (p ? p.parts.length : 'none') + ' bb=' + (p ? [p.bb.min.x, p.bb.min.y, p.bb.min.z, p.bb.max.x, p.bb.max.y, p.bb.max.z].map(v => v.toFixed(1)).join(',') : '') + ' verts=' + (p ? p.parts.map(q => q.geo.attributes.position.count).join('/') : '')); }
      } else if (auto === 'gate') {
        const lot = gates.find(g => !g.lot.toll && !g.lot.priv).lot; const c = parkedPlayerCars.find(c => !c.obj.userData.fire) || parkedPlayerCars[0];
        c.obj.position.set(lot.x - 30, SW + 0.24, lot.z - 10); c.obj.rotation.y = -Math.PI / 2; player.pos.copy(c.obj.position); player.pos.z += 2; step(); toggleCar(); M.money = 50;
        keys.add('KeyW'); for (let i = 0; i < 50; i++) step(); keys.clear(); const blockedX = +player.inCar.obj.position.x.toFixed(1);
        window.MSTATE = { gates: gates.length, blockedX, gateX: lot.x - 19.2, prompt: lifePrompt() }; player.inCar.speed = 0; const ok = lifeAction(); window.MSTATE.paid = ok; window.MSTATE.money = M.money;
        for (let i = 0; i < 30; i++) step(); keys.add('KeyW'); for (let i = 0; i < 40; i++) step(); keys.clear(); window.MSTATE.afterX = +player.inCar.obj.position.x.toFixed(1); player.inCar.speed = 0;
        setFreeCam(true); camera.position.set(lot.x - 34, 9, lot.z - 22); controls.target.set(lot.x - 19, 1, lot.z - 10); controls.update();
      } else if (auto === 'lobby') {
        const d = doors.find(d => d.type === 'appart' && !d.service); M.money = 900;
        window.PENDING = (async () => { player.pos.set(d.x + d.out[0] * 0.8, SW, d.z + d.out[1] * 0.8); step(); console.log('L1'); await enterDoor(d); console.log('L2 '+!!inside); const r = inside.room; const st = { type: inside.door.type };
          player.pos.copy(r.lift); st.liftPrompt = lifePrompt(); player.pos.set(r.counter.x, 0, r.counter.z); st.prompt = lifePrompt(); lifeAction(); st.menu = UI.open; closeMenu(); setHome(d, true); st.home = L.home === d.id;
          if (Q.get('up')) { player.pos.copy(r.lift); lifeAction(); await new Promise(res => setTimeout(res, 1500)); st.after = inside && inside.door.type; }
          else { player.pos.set(r.ox + 7.5, 0, r.oz + 8.5); player.heading = Math.PI; cam.pitch = 1.0; cam.dist = 17; cam.yaw = 0; }
          for (let i = 0; i < 4; i++) step(); window.MSTATE = st; console.log('LOBBY '+JSON.stringify(st)); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'hosp') {
        window.PENDING = (async () => { const hd = hospitalDoor(); await enterDoor(hd); const r = inside.room; player.pos.set(r.counter.x, 0, r.counter.z); const st = { prompt: lifePrompt() }; player.pos.set(r.ox + 7.5, 0, r.oz + 8.5); player.heading = Math.PI; cam.pitch = 1.0; cam.dist = 17; cam.yaw = 0; for (let i = 0; i < 4; i++) step(); console.log('HOSP '+JSON.stringify(st)); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'vdrive') {
        const names = {}; for (const sp of parkedSpots) names[sp.name] = sp; const rep = [];
        for (const n of Object.keys(names).slice(0, 40)) { const o = makeObject(n); const sp = vehicleSpec({ obj: o }); rep.push(n + '=' + sp.vmax); } rep.sort();
        console.log('VSPEC ' + rep.join(' '));
        { const nm = Object.keys(names).find(n => new RegExp(Q.get('veh') || '^Car_').test(n)); const o = makeObject(nm); scene.add(o); player.inCar = { obj: o, speed: 0 }; player.ch.o.visible = false; } { const a = cars.splice(+(Q.get('rx') || 0), 1)[0]; a.obj.visible = false; player.inCar.obj.position.copy(a.obj.position); player.inCar.obj.rotation.y = a.obj.rotation.y; for (const c of cars) c.obj.position.y -= 1e4; } keys.add('KeyW'); const tr = []; for (let i = 0; i < 200; i++) { updatePlayerCar(0.05); if (i % 40 == 0) tr.push((player.inCar.speed * 3.6).toFixed(0) + '/' + JSON.stringify(axis())); } console.log('TR ' + tr.join(' ')); keys.delete('KeyW'); console.log('DRIVE ' + (player.inCar && player.inCar.obj.userData.name) + ' kmh=' + Math.round(player.inCar.speed * 3.6) + ' vmax=' + vehicleSpec(player.inCar).vmax); player.inCar.speed = 0;
      } else if (auto === 'fin') {
        window.PENDING = (async () => { const d = doors.find(d => d.service === 'finance'); console.log('FINDOOR ' + !!d + ' dest=' + destinations().some(x => /Finance/.test(x[0]))); await enterDoor(d); const F = finInit(); L.bank = 5000; M.money = 500;
          financeMenu(); F.course = true; F.desk = 1; F.cash = 3000; GT.min = 11 * 60 + 10; marketTick(); const r = inside.room; player.pos.copy(r.desks[1]); const pr = lifePrompt(); closeMenu(); lifeAction();
          finTrade('petrole', 10); const h1 = JSON.stringify(F.hold); GT.min += 60; GT.day += 0; marketTick(); finTrade('petrole', -5);
          console.log('FIN desks=' + r.desks.length + ' prompt=' + pr + ' open=' + BOURSE.open + ' hold=' + h1 + ' cash=' + Math.round(F.cash) + ' after=' + JSON.stringify(F.hold) + ' news=' + (F.news || []).length);
          if (Q.get('view') === 'room') { closeBourse(); setFreeCam(true); camera.position.set(r.ox + 8.75, 14, r.oz + 16); controls.target.set(r.ox + 8.75, 0, r.oz + 6); controls.update(); } })();
      } else if (auto === 'gpsoffer') {
        game.on = true; J.job = 'ambulancier'; J.cooldown = 0; hud.mm.classList.add('hidden'); for (let i = 0; i < 3; i++) step(); const off = !!J.offer && document.getElementById('joboffer').style.display; jobOfferAnswer(true); console.log('OFFER shown=' + off + ' task=' + (J.task && J.task.type));
        player.heading = Math.PI / 2; togglePhone(true); phoneGo('carte'); if (Q.get('big')) openBigMap('gps');
      } else if (auto === 'thumbs') {
        window.PENDING = (async () => { try { await loadInteriorPack(); } catch (e) {} console.log('THP ipack'); try { await Promise.race([loadX2(), new Promise(r => setTimeout(r, 8000))]); } catch (e) {} console.log('THP x2');
          window.PROTOS = Object.keys(proto);
          window.THUMB1 = (nm) => { try { ensureThumb(); const o = makeObject(nm); thumbScene.add(o); const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), r = b.getSize(new THREE.Vector3()).length() / 2 || 0.2;
            const sd = window.SIDE || 0, ax = [[0.5, 2.8], [2.8, 0.5], [-0.5, -2.8], [-2.8, -0.5], [0.05, 0.05]][sd]; thumbCam.position.set(c.x + r * (window.SIDE === undefined ? 2.2 : ax[0]), c.y + r * (window.SIDE === undefined ? 1.6 : sd === 4 ? 3 : 0.35), c.z + r * (window.SIDE === undefined ? 2.6 : ax[1])); thumbCam.lookAt(c); thumbCam.near = r * 0.05; thumbCam.far = r * 20; thumbCam.updateProjectionMatrix();
            renderer.setRenderTarget(thumbRT); renderer.setClearColor(0xffffff, 1); renderer.clear(); renderer.render(thumbScene, thumbCam); const px = new Uint8Array(128 * 128 * 4); renderer.readRenderTargetPixels(thumbRT, 0, 0, 128, 128, px); renderer.setRenderTarget(null); thumbScene.remove(o);
            let s = ''; for (let i = 0; i < px.length; i += 8192) s += String.fromCharCode.apply(null, px.subarray(i, i + 8192)); return btoa(s); } catch (e) { console.log('THERR ' + nm + ' ' + e.message); return null; } };
          const base = n => n.replace(/(_[A-Z])_\d+$/, '$1').replace(/_[A-Z]$/, ''); if (Q.get('front')) { window.TH = {}; const bs = n => n.replace(/(_[A-Z])_\d+$/, '$1').replace(/_[A-Z]$/, ''); try { await loadVCat(); } catch (e) {} for (const n of Q.get('front').split(',')) if (/^V_/.test(n)) await loadVeh(n.slice(2)); window.PROTOS = Object.keys(proto); for (const n of Q.get('front').split(',')) { const real = window.PROTOS.slice().sort().find(p => bs(p) === n) || n; for (let s = 0; s < 5; s++) { window.SIDE = s; window.TH[n + '__' + s] = window.THUMB1(real); } } window.THDONE = 1; return; } const pick = {}; for (const n of window.PROTOS.slice().sort()) if (!(base(n) in pick)) pick[base(n)] = n;
          window.TH = {}; const ks = Object.keys(pick); for (let i = 0; i < ks.length; i++) { window.TH[ks[i]] = window.THUMB1(pick[ks[i]]); if (i % 200 == 0) { console.log('THP ' + i + '/' + ks.length); await new Promise(r => setTimeout(r, 0)); } } window.THDONE = 1; console.log('THP done ' + ks.length);
        })();
      } else if (auto === 'desig') {
        const seen = {}, list = []; for (const d of doors) { const k = d.service || d.type; if (['appart', 'lobby', 'station'].includes(k) || seen[k] || d.unit) continue; seen[k] = 1; list.push([k, d]); }
        for (const j of jobLots) list.push(['job', { x: j.cx, z: j.cz + 8, out: [0, 1], job: true }]);
        let qi = 0; setFreeCam(true);
        const show = () => { const [k, d] = list[qi++]; const o = d.out; camera.position.set(d.x + o[0] * 13 + o[1] * 6, 30, d.z + o[1] * 13 - o[0] * 6); controls.target.set(d.x - o[0] * 6, 3, d.z - o[1] * 6); controls.update(); cullT = 0; cullCity(1); renderer.render(scene, camera); console.log('VIEW ' + (qi - 1) + ' ' + k + ' ' + (d.bld ? d.bld.nm : '')); };
        show(); window.NEXT = qi < list.length ? () => { show(); if (qi >= list.length) window.NEXT = null; setTimeout(() => window.DONE = 1, 1500); } : null;
      } else if (auto === 'b23') {
        const n = Object.keys(proto).filter(k => /^Building_2_3/.test(k)); console.log('B23 ' + n.map(k => k + ':' + proto[k].bb.getSize(new THREE.Vector3()).toArray().map(v => v.toFixed(1))).join(' ') + ' placed=' + placed.filter(p => /^Building_2_3/.test(p.nm)).length);
      } else if (auto === 'b23v') {
        const p = placed.find(p => /^Building_2_3/.test(p.nm)); setFreeCam(true); camera.position.set((p.x0 + p.x1) / 2 + 12, 14, p.z1 + 14); controls.target.set((p.x0 + p.x1) / 2, 3, (p.z0 + p.z1) / 2); controls.update(); console.log('B23V ' + p.nm + ' h=' + proto[p.nm].bb.max.y.toFixed(1));
      } else if (auto === 'eco') {
        const E = ecoState(); const co = ECO.createCompany(E.companies, playerId(), 'Test', 'metal'); ECO.addStock(co, 'fer', 10); ECO.addStock(co, 'pierre', 2);
        const a = ECO.canMake(co, 'acier', 2).ok; ECO.addStock(co, 'acier', 1); const b = ECO.canMake(co, 'plaque_metal', 1).ok; const s0 = JSON.stringify(E.pnj.raffinerie.stock);
        console.log('ECO check=' + JSON.stringify(ECO.selfCheck()) + ' canAcier=' + a + ' ownAcierToPlaque=' + b + ' pnj=' + Object.keys(E.pnj).join(',') + ' raff=' + s0);
      } else if (auto === 'fac') {
        game.on = true; L.bank = 9000; J.inv = { fer: 12, pierre: 6 }; const E = ecoState(); openFactory(); document.querySelector('[data-create="metal"]').click();
        FAC.tab = 'stocks'; facRender(); document.querySelector('[data-dep="fer"]').click(); document.querySelector('[data-dep="pierre"]').click(); document.querySelector('[data-cash="500"]').click();
        FAC.tab = 'employes'; facRender(); document.querySelector('[data-hire="fabrication"]').click();
        FAC.tab = 'production'; FAC.pick = 'acier'; FAC.qty = 1; facRender(); document.querySelector('[data-make]').click();
        const co = myCompany(); const a1 = !!co.production; E.last -= 0; GT.min += 20; ecoTick(); const made = co.stockProd.acier || 0;
        FAC.pick = 'acier'; FAC.qty = 1; facRender(); document.querySelector('[data-auto="on"]').click(); GT.min += 200; ecoTick();
        console.log('FAC created=' + !!co + ' started=' + a1 + ' made1=' + made + ' afterAuto=' + JSON.stringify(co.stockProd) + ' raw=' + JSON.stringify(co.stockRaw) + ' auto=' + JSON.stringify(co.auto) + ' cash=' + co.cash);
        ECO.refreshOrders(co, Math.floor(gameNow())); const o = co.orders[0]; ECO.orderAction(co, o.id, 'accept'); const cash0 = co.cash; co.stockProd[o.pid] = (co.stockProd[o.pid] || 0) + o.qty; const r = ECO.completeOrder(co, o.id, Math.floor(gameNow()));
        const bo = ECO.buyOffers().find(x => x.id === 'fer'); const b = ECO.buy(co, bo, 5, E.pnj); const s = ECO.sell(co, 'acier', 2, 'magasins', GT.day);
        console.log('FAC4 order=' + r.ok + ' +' + r.amount + ' rep=' + co.rep + ' buy=' + b.ok + ' sell=' + s.ok + ' gain=' + s.gain + ' cash=' + co.cash + ' bank=' + L.bank);
        FAC.tab = Q.get('tab') || 'production'; facRender();
      } else if (auto === 'deliv') {
        game.on = true; L.bank = 99999; const E = ecoState(); const co = ECO.createCompany(E.companies, playerId(), 'Test', 'agro'); co.cash = 5000; ECO.refreshOrders(co, Math.floor(gameNow()));
        const o = co.orders[0]; ECO.orderAction(co, o.id, 'accept'); co.stockProd[o.pid] = o.qty + 5; openFactory(); FAC.tab = 'commandes'; FAC.deliv = o.id; facRender();
        const dp = destPos(o), tm = tripMinutes(o); document.querySelector('[data-mode="' + o.id + '|self"]').click();
        const tr = coTruck; player.inCar = tr; tr.obj.position.set(dp.x, SW + 0.24, dp.z); player.pos.copy(tr.obj.position); const pr = deliveryPrompt(); deliveryAction();
        let k = 0; while (o.state === 'acceptée' && k++ < 20) { player.pos.copy(factoryPos()); deliveryAction(); player.pos.copy(dp); deliveryAction(); }
        console.log('DELIV dest=' + o.client + ' at ' + dp.toArray().map(Math.round) + ' trip=' + tm + 'min prompt=' + pr + ' state=' + o.state + ' delivered=' + o.delivered + '/' + o.qty + ' cash=' + co.cash + ' rep=' + co.rep);
        player.inCar = null; closeFactory(); FAC.tab = 'commandes'; FAC.deliv = (co.orders.find(x => x.state === 'offre') || {}).id; if (FAC.deliv) ECO.orderAction(co, FAC.deliv, 'accept'); openFactory();
      } else if (auto === 'wh') {
        game.on = true; L.bank = 99999; M.money = 500; initWarehouses(); const w = WH.list[0]; warehouseMenu(w); const rentRow = [...document.querySelectorAll('#menu button, .menu button')].find(b => /Louer/.test(b.textContent)); if (rentRow) rentRow.click(); else L.wh[w.d.id] = { mode: 'rent', size: w.size, extra: 0, day: GT.day, store: ECO.newStore(10) };
        closeMenu(); const car = { obj: new THREE.Group(), speed: 0 }; scene.add(car.obj); player.inCar = car; J.inv = { bois: 120, fer: 7 };
        player.pos.copy(w.zones[0].pos); updateZones(); const s = L.wh[w.d.id];
        const r1 = 'stored=' + JSON.stringify(s.store.items) + ' left=' + JSON.stringify(J.inv) + ' slots=' + ECO.usedSlots(s.store) + '/' + s.store.slots;
        L.comptoir.rented = true; const t0 = nowS(); for (const z of WH.comptoir.zones) ECO.claimZone([z], 'npcX' + z.i, t0, 100); J.inv = { pierre: 5 }; player.pos.copy(WH.comptoir.zones[0].pos); updateZones(); const blocked = J.inv.pierre === 5;
        for (const z of WH.comptoir.zones) z.until = t0 - 1; updateZones(); const after = !J.inv.pierre;
        console.log('WH ' + w.size + ' zones=' + w.zones.length + ' park=' + w.park.length + ' ' + r1 + ' comptoirBlockedWhenFull=' + blocked + ' unloadedAfterFree=' + after + ' comptoir=' + JSON.stringify(L.comptoir.store.items));
        const Y = whYards[0], g = gates.find(g => g.lot === Y.lot); const car2 = { obj: new THREE.Group(), speed: 0 }; car2.obj.position.set(g.x, SW, g.z + 2); scene.add(car2.obj); player.inCar = car2; const openOK = Y.lot.access(); delete L.wh[w.d.id]; const closedOK = !Y.lot.access();
        console.log('YARD gates=' + gates.filter(x => x.lot.priv).length + ' yards=' + yards.length + ' accessWhenRented=' + openOK + ' deniedWhenNot=' + closedOK + ' prompt=' + gatePrompt());
        player.inCar = null; setFreeCam(true); window.PENDING = loadVeh('Truck_030').then(() => { for (const p of [...Y.bays.slice(0, 2), Y.zonesPos[0]]) { const o = makeObject('V_Truck_030'); o.position.set(p.x, SW + 0.24, p.z); o.rotation.y = 0; o.updateMatrix(); scene.add(o); } }); camera.position.set(Y.cx + (Q.get('cx') ? +Q.get('cx') : 18), Q.get('cy') ? +Q.get('cy') : 40, Y.cz + (Q.get('cz') ? +Q.get('cz') : 40)); controls.target.set(Y.cx, Q.get('cy') ? 1.5 : 0, Y.cz + (Q.get('tz') ? +Q.get('tz') : 0)); controls.update(); renderer.render(scene, camera);
      } else if (auto === 'dims') {
        window.PENDING = (async () => { await loadVeh('Truck_001'); const s = (n) => proto[n] ? proto[n].bb.getSize(new THREE.Vector3()).toArray().map(v => v.toFixed(1)) : 'none'; console.log('DIMS truck=' + s('V_Truck_001') + ' f1=' + s('Building_Factory_1_A') + ' f4=' + s('Building_Factory_4_A') + ' f3=' + s('Building_Factory_3_A')); })();
      } else if (auto === 'resm') {
        game.on = true; initWarehouses(); const o = resOffers()[0]; o.total = 120; L.resM = o; o.client = o.dest; const car = { obj: new THREE.Group(), speed: 0, name: 'Camion' }; car.obj.add(makeObject(Object.keys(proto).find(n => /^Van_/.test(n)))); scene.add(car.obj); player.inCar = car;
        const cap = trunkSlots(car) * ECO.SLOT_UNITS; let trips = 0; const bank0 = L.bank; const acc = gates.filter(g => g.lot.label === 'Comptoir général')[0].lot.access();
        while (L.resM && trips < 20) { for (const z of WH.comptoir.zones) { z.by = null; } player.pos.copy(WH.comptoir.zones[0].pos); updateZones(); player.pos.copy(destPos(o)); const pr = deliveryPrompt(); deliveryAction(); trips++; if (trips === 1) console.log('RESM prompt=' + pr); }
        console.log('RESM cap=' + cap + ' trips=' + trips + ' done=' + !L.resM + ' paid=' + (L.bank - bank0) + ' res=' + ECO.itemName(o.res) + ' dest=' + o.dest + ' gateOpenWithMission=' + acc);
      } else if (auto === 'world') {
        setFreeCam(true); const v = Q.get('v') || 'top'; if (v === 'top') { camera.position.set(0, 2600, 900); controls.target.set(0, 0, 0); } else { const [x, y, z, tx, tz] = v.split(',').map(Number); camera.position.set(x, y, z); controls.target.set(tx, 0, tz); }
        camera.far = 8000; camera.updateProjectionMatrix(); scene.fog.near = 5000; scene.fog.far = 9000; controls.update(); QS.view = 1e9; QS.detail = 1e9; cullT = 0; cullCity(1); { const sv = QS.view; QS.view = 900; for (let k = 0; k < 40; k++) { terrT = 0; updateTerrainLOD(1); } QS.view = sv; }
      } else if (auto === 'utilnet') {
        const d = doors.find(d => d.type === 'appart' && !d.service); setHome(d, true); L.bank = 100; L.eau = L.elec = false; game.on = true; togglePhone(true); phoneGo('internet');
        const r = []; utilToggle('eau'); r.push('eau=' + L.eau + ' bank=' + L.bank); utilToggle('elec'); r.push('elec=' + L.elec + ' bank=' + L.bank); utilToggle('eau'); r.push('eauResil=' + !L.eau); utilToggle('eau'); phoneRender(); console.log('UTILNET ' + r.join(' '));
      } else if (auto === 'phone') {
        game.on = true; M.money = 120; togglePhone(true); const a = Q.get('app'); if (a) phoneGo(a); if (a === 'internet') { PH.web = 'banque'; phoneRender(); }
        window.MSTATE = { apps: document.querySelectorAll('.papp').length, rows: document.querySelectorAll('#phBody .pr').length };
      } else if (auto === 'seattest') {
        const ch = makeChar(Object.keys(skinned)[0]); ch.o.position.set(0, 0, 0); ch.o.rotation.y = 0; scene.add(ch.o); ch.o.updateMatrixWorld(true);
        const bn = {}; ch.o.traverse(n => { if (n.isBone) bn[n.name.replace(/[^A-Za-z]/g, '')] = n; });
        console.log('BONES ' + Object.keys(bn).join(','));
        const B = legBones(ch.o), rest = {}; for (const k in B) rest[k] = B[k].rotation.clone();
        const foot = Object.keys(bn).find(k => /^FootL$/.test(k)) ;
        const wp = n => n.getWorldPosition(new THREE.Vector3());
        for (const ax of ['x', 'z']) for (const ts of [-1, 1]) for (const ks of [-1, 1]) {
          for (const k in B) B[k].rotation.copy(rest[k]);
          B.UpperLegL.rotation[ax] += ts * 1.5; B.LegL.rotation[ax] += ks * 1.5; ch.o.updateMatrixWorld(true);
          const h = wp(B.UpperLegL), kn = wp(B.LegL), f = bn[foot] ? wp(bn[foot]) : null;
          console.log('SEAT ' + ax + ' t' + ts + ' k' + ks + ' knee dz=' + (kn.z - h.z).toFixed(2) + ' dy=' + (kn.y - h.y).toFixed(2) + (f ? ' foot dz=' + (f.z - h.z).toFixed(2) + ' dy=' + (f.y - h.y).toFixed(2) : ''));
        }
        for (const k in B) B[k].rotation.copy(rest[k]);
        const p0 = player.pos; const cp = makeObject(pickExisting(['Chair_1_A', 'R_Chair_1_A'])); cp.position.set(p0.x + 3, p0.y, p0.z); scene.add(cp);
        scene.remove(ch.o); for (const [dz, r] of [[-1.2, 0], [1.2, Math.PI / 2]]) { const c2 = makeChar(Object.keys(skinned)[1] || Object.keys(skinned)[0]); c2.o.position.set(p0.x + 3, p0.y, p0.z + dz); c2.o.rotation.y = r; scene.add(c2.o); play(c2, 'Idle_A-loop'); sitters.push(c2); }
        setFreeCam(true); camera.position.set(p0.x + 7, p0.y + 0.8, p0.z); controls.target.set(p0.x + 3, p0.y + 0.6, p0.z); controls.update();
        const hd = Object.keys(bn).find(k => /Head/.test(k)); console.log('FWD nose? head z ' + wp(bn[hd]).z.toFixed(2));
      } else if (auto === 'wheels') {
        const all = [...new Set([...CARS, ...Object.keys(proto).filter(n => /^(veh_|C_|Bus|Taxi|Police|Ambulance|SportCar|PickUp|Van)/.test(n))])];
        const res = all.map(n => [n, proto[n].parts.filter(p => p.wheel).length]); console.log('WHEELS ' + JSON.stringify(res.filter(r => r[1] === 0).map(r => r[0])) + ' withWheels=' + res.filter(r => r[1] > 0).length + ' total=' + res.length);
      } else if (auto === 'carsizes') {
        console.log('SIZES ' + JSON.stringify(CARS.map(n => { const s = proto[n].bb.getSize(new THREE.Vector3()); return [n, +s.x.toFixed(2), +s.y.toFixed(2), +s.z.toFixed(2)]; }).filter(a => Math.min(a[1], a[3]) < 1.4)));
      } else if (auto === 'counter') {
        const k = Q.get('k') || 'concession'; const d = k === 'resto' ? doors.find(d => d.type === 'resto') : doors.find(d => d.service === k); M.money = 2000; L.permis = true; L.home = doors.find(d => d.type === 'appart').id;
        window.PENDING = (async () => { await enterDoor(d); const r = inside.room; const st = { ring: counterRings.length };
          if (Q.get('seat')) { player.pos.set(r.seats[0].x, 0, r.seats[0].z); st.prompt = lifePrompt(); lifeAction(); document.querySelectorAll('.qrow button')[1].click(); document.querySelectorAll('.qrow button')[1].click(); }
          else { player.pos.set(r.counter.x, 0, r.counter.z); st.prompt = lifePrompt(); lifeAction(); }
          st.open = UI.open; st.rows = document.querySelectorAll('#menu button').length; await new Promise(res => setTimeout(res, 300)); for (let i = 0; i < 3; i++) step(); console.log('CTR ' + JSON.stringify(st)); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'terrace') {
        const d = doors.find(d => d.service === 'cafe'); setFreeCam(true); camera.position.set(d.x + d.out[0] * 9 + d.out[1] * 4, 4, d.z + d.out[1] * 9 + d.out[0] * 4); controls.target.set(d.x + d.out[0] * 2, 1, d.z + d.out[1] * 2); controls.update(); console.log('TERR ' + sitters.length);
      } else if (auto === 'tlight') {
        const s = signals[+(Q.get('n') || 0) * 3]; const inter = s.inter; setFreeCam(true); camera.position.set(inter.x + 9, 4.5, inter.z + 9); controls.target.set(inter.x, 3.4, inter.z); controls.update();
      } else if (auto === 'flat') {
        const d = Q.get('k') ? (Q.get('k') === 'resto' ? doors.find(d => d.type === 'resto') : doors.find(d => d.service === Q.get('k') || d.type === Q.get('k'))) : doors.filter(d => d.type === 'appart')[3]; d._viaLobby = true;
        window.PENDING = (async () => { await enterDoor(d); const r = inside.room; for (let i = 0; i < +(Q.get('n') || 40); i++) step(); setFreeCam(true); camera.position.set(r.ox + r.w / 2, Math.max(r.d, r.w) * 1.3, r.oz + r.d * 1.35); controls.target.set(r.ox + r.w / 2, 0, r.oz + r.d * 0.45); controls.update(); console.log('FLAT ' + actors.length + ' ' + actors.map(a => a.state + a.i).join(',')); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'audit') {
        const isB = (n) => placed.some(p => p.nm === n);
        let ov = []; for (let a = 0; a < placed.length; a++) for (let b = a + 1; b < placed.length; b++) { const A = placed[a], B = placed[b]; const ix = Math.min(A.x1, B.x1) - Math.max(A.x0, B.x0), iz = Math.min(A.z1, B.z1) - Math.max(A.z0, B.z0); if (ix > 0.3 && iz > 0.3) ov.push([A.nm, B.nm, +ix.toFixed(1), +iz.toFixed(1)]); }
        const inside = []; for (const [n, x, y, z] of PUTLOG) { if (isB(n) || /Road|Sidewalk|Grass|Ground|Floor|Parking|Line|Cross/.test(n)) continue; const p = placed.find(p => x > p.x0 + 0.4 && x < p.x1 - 0.4 && z > p.z0 + 0.4 && z < p.z1 - 0.4); if (p) inside.push([n, p.nm, +y.toFixed(1)]); }
        const cnt = {}; for (const i of inside) cnt[i[0]] = (cnt[i[0]] || 0) + 1;
        console.log('AUDIT overlaps=' + ov.length + ' ' + JSON.stringify(ov.slice(0, 15)) + ' propsInBuildings=' + inside.length + ' ' + JSON.stringify(cnt));
      } else if (auto === 'tour') {
        const kinds = (Q.get('ks') || 'banque').split(',');
        const show = async (k) => {
          if (inside) exitInterior && exitInterior();
          const d = k === 'resto' ? doors.find(d => d.type === 'resto') : k === 'hopital' ? hospitalDoor() : k === 'lobby' ? lobbyFor(doors.find(d => d.type === 'appart')) : k === 'appart' ? Object.assign(doors.filter(d => d.type === 'appart')[5], { _viaLobby: true }) : doors.find(d => d.service === k || d.type === k);
          await enterDoor(d); const r = inside.room; setFreeCam(true); camera.position.set(r.ox + r.w / 2, Math.max(r.d, r.w) * 1.3, r.oz + r.d * 1.35); controls.target.set(r.ox + r.w / 2, 0, r.oz + r.d * 0.45); controls.update(); console.log('TOUR ' + k + ' -> ' + (inside && (inside.door.service || inside.door.type)) + ' ox=' + r.ox);
        };
        let qi = 0; window.PENDING = show(kinds[qi++]);
        const nx = () => { show(kinds[qi++]).then(() => { if (qi >= kinds.length) window.NEXT = null; setTimeout(() => { window.DONE = 1; }, 2500); }).catch(e => { console.log('ERR ' + e.stack); window.DONE = 1; }); };
        window.NEXT = qi < kinds.length ? nx : null;
      } else if (auto === 'chk') {
        const w = Q.get('w'), n = +(Q.get('n') || 0); setFreeCam(true); let P, T;
        if (w === 'terr') { const d = doors.filter(d => d.service === 'cafe' || d.type === 'resto')[n]; P = [d.x + d.out[0] * 6 + d.out[1] * 3, 2.6, d.z + d.out[1] * 6 + d.out[0] * 3]; T = [d.x + d.out[0] * 1.9, 0.8, d.z + d.out[1] * 1.9]; }
        if (w === 'sign') { const d = doors.filter(d => d.service)[n]; P = [d.x + d.out[0] * 12, 4, d.z + d.out[1] * 12]; T = [d.x, 3, d.z]; }
        if (w === 'gate') { const g = gates[n]; P = [g.x - 8, 4, g.z - 6]; T = [g.x, 1, g.z + 1.5]; }
        if (w === 'fence') { const l = gates[n * 8].lot; P = [l.x - 34, 7, l.z + 14]; T = [l.x - 20, 1, l.z]; }
        if (w === 'bench') { const b = benchSpots[n]; const p = peds.find(p => p.benched) ; const s = p ? p.o.position : b; P = [s.x + 3, 2.2, s.z + 3]; T = [s.x, 0.7, s.z]; }
        camera.position.set(...P); controls.target.set(...T); controls.update();
      } else if (auto === 'mall') {
        game.on = true; const out = {};
        const run = (g) => { player.pos.copy(g.p); step(); const a = M.active; if (!a) return 'no start';
          if (a.type === 'race') { player.pos.set(a.dest.x, a.dest.y, a.dest.z); step(); }
          if (a.type === 'coins') for (const c of a.coins.slice()) { player.pos.set(c.position.x, c.position.y - 1, c.position.z); step(); }
          if (a.type === 'taxi') { const c = parkedPlayerCars[0] || cars[0]; player.pos.copy(a.pick); c.obj.position.set(a.pick.x + 2, SW + 0.24, a.pick.z); player.pos.x += 3; step(); toggleCar(); player.inCar.speed = 0; player.inCar.obj.position.set(a.pick.x + 1, SW + 0.24, a.pick.z); step(); player.inCar.obj.position.set(a.dest.x + 1, SW + 0.24, a.dest.z); player.inCar.speed = 0; step(); step(); toggleCar(); }
          return M.active ? 'still active: ' + M.active.goal : 'done'; };
        for (const g of M.givers) { const m0 = M.money; const r = run(g); out[g.t.id + '_' + M.givers.indexOf(g)] = r + ' +' + (M.money - m0); for (let i = 0; i < 2; i++) step(); }
        // housing: rent in a lobby, rent charged, buy at the agency, sell
        const flat = doors.find(d => d.type === 'appart'); M.money = 2000; setHome(flat, true); out.rent = L.home === flat.id && L.homeRent; L.rentDue = 0.01; step(); out.rentCharged = M.money === 1960;
        const other = doors.filter(d => d.type === 'appart')[4]; if (payMoney(1500)) setHome(other, false); out.buy = L.home === other.id && !L.homeRent;
        console.log('MALL ' + JSON.stringify(out) + ' money=' + M.money + ' done=' + M.done);
      } else if (auto === 'plans2') {
        game.on = true; const out = {};
        window.PENDING = (async () => {
          const click = (re) => { const b = [...document.querySelectorAll('#menu button')].find(b => re.test(b.textContent)); if (b && !b.disabled) { b.click(); return true; } return false; };
          // dealership: catalogue -> choose -> confirm
          const cd = doors.find(d => d.service === 'concession'); M.money = 3000; L.permis = true; const n0 = L.owned.length;
          await enterDoor(cd); player.pos.copy(inside.room.counter); lifeAction(); out.dealerCards = document.querySelectorAll('.dcar').length;
          const btn = document.querySelectorAll('.dcar button')[1]; btn.click(); btn.click(); out.bought = L.owned.length - n0; out.carName = L.owned[L.owned.length - 1] && L.owned[L.owned.length - 1].name; out.moneyAfterCar = M.money; closeMenu(); exitInterior();
          // flat: rent at the lobby, resign, buy, sell, eviction
          const flat = doors.filter(d => d.type === 'appart')[2]; await enterDoor(flat); player.pos.copy(inside.room.counter); lifeAction(); out.rentClick = click(/Louer/); out.rented = L.home === flat.id && L.homeRent; closeMenu();
          lifeAction(); out.resignClick = click(/Résilier/); out.afterResign = L.home; closeMenu();
          M.money = 2000; lifeAction(); out.buyClick = click(/Acheter/); out.owner = L.home === flat.id && !L.homeRent; closeMenu();
          const m1 = M.money; lifeAction(); out.sellClick = click(/Vendre/); out.sold = L.home === null && M.money - m1 === 1000; closeMenu();
          setHome(flat, true); M.money = 0; L.bank = 0; L.rentDue = 0.01; step(); out.evicted = L.home === null;
          exitInterior();
          // company: work at the desk
          const bd = doors.find(d => d.service === 'bureaux'); M.money = 10; await enterDoor(bd); player.pos.copy(inside.room.counter); lifeAction(); out.workClick = click(/Travailler/); for (let i = 0; i < 440; i++) step(); out.paidWork = M.money - 10;
          console.log('PLANS2 ' + JSON.stringify(out));
        })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'place') {
        game.on = true; const out = {};
        window.PENDING = (async () => {
          await loadInteriorPack(); const d = doors.filter(x => x.type === 'appart')[6]; setHome(d, false); d._viaLobby = true; L.eau = L.elec = true;
          for (const id of ['F:I_Sofa_05', 'F:I_Flower_05', 'F:I_Lamp_02', 'F:I_Sofa_05']) give(id);
          await enterDoor(d); const r = inside.room; out.size = [r.w, r.d];
          const tryAt = (id, x, z) => { player.pos.set(r.ox + x, 0, r.oz + z); player.heading = 0; startPlace(id); step(); if (L.placing) L.placing.g.position.set(r.ox + x, 0, r.oz + z); const ok = confirmPlace(); if (L.placing) { scene.remove(L.placing.g); L.placing = null; } return !!ok; };
          out.freeSpot = tryAt('F:I_Flower_05', 7.0, 6.4);
          out.farCorner = tryAt('F:I_Lamp_02', 13.3, 6.0);
          out.inPartition = tryAt('F:I_Sofa_05', 5.0, 2.0);
          out.onDoor = tryAt('F:I_Sofa_05', 8.75, 11.8);
          out.onOther = tryAt('F:I_Sofa_05', 7.0, 6.4);
          out.furn = L.furn.length;
          player.pos.set(r.ox + 7.0, 0, r.oz + 6.4); pickFurniture(); out.afterPick = L.furn.length; out.backInInv = !!L.inv['F:I_Flower_05'];
          saveGame(true); const saved = JSON.parse(localStorage.getItem('cartooncity_save')); out.saved = (saved.furn || saved.L?.furn || []).length;
          exitInterior(); d._viaLobby = true; await enterDoor(d); out.afterReenter = inside.room.group.children.filter(o => L.furn.some(e => e.o === o)).length;
          setFreeCam(true); const r2 = inside.room; camera.position.set(r2.ox + r2.w / 2, r2.d * 1.45, r2.oz + r2.d * 1.35); controls.target.set(r2.ox + r2.w / 2, 0, r2.oz + r2.d * 0.45); controls.update();
          console.log('PLACE ' + JSON.stringify(out));
        })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'immo') {
        game.on = true; const out = {};
        window.PENDING = (async () => {
          await loadInteriorPack();
          const b = doors.filter(d => d.type === 'appart' && !d.unit)[3]; const us = unitsOf(b); us.forEach(u => u.npc = false); us[5].npc = true;
          M.money = 20000; L.bank = 0; out.furnValue = furnitureValue();
          const m0 = M.money; out.buyFurnished = acquire(us[0], true, true, 'principal'); out.paid1 = m0 - M.money; out.expected1 = us[0].base + furnitureValue();
          const m1 = M.money; out.rentEmpty2nd = acquire(us[1], false, false, 'secondaire'); out.paid2 = m1 - M.money; out.rentFurnished = unitRent(us[1], true); out.rentEmpty = unitRent(us[1], false);
          out.thirdResidenceRefused = !acquire(us[2], true, false, 'secondaire');
          out.investBuy = acquire(us[2], true, false, 'invest');
          out.occupiedRefused = !acquire(us[5], true, false, 'invest');
          out.rentedCantInvest = (setMode(propOf(us[1].id), 'invest'), propOf(us[1].id).mode === 'secondaire');
          await enterDoor(b); player.pos.copy(inside.room.counter); lifeAction(); out.lobbyRows = document.querySelectorAll('#menu button').length; closeMenu();
          await goUnit(us[2]); out.investLocked = inside.door.id !== us[2].id;
          const pI = propOf(us[2].id); pI.tenant = 0.01; step(); pI.due = 0.01; step(); out.investIncome = L.bank;
          const pR = propOf(us[1].id); const m2 = M.money; pR.due = 0.01; step(); out.rentPaid = m2 - M.money;
          await goUnit(us[3], true); out.visitInside = inside.door.id === us[3].id; out.visitNoHome = !homeRoom(); exitInterior();
          await goUnit(us[0]); out.homeInside = !!homeRoom(); give('F:I_Flower_05'); const r = inside.room; player.pos.set(r.ox + 7, 0, r.oz + 6.4); startPlace('F:I_Flower_05'); step(); L.placing.g.position.set(r.ox + 7, 0, r.oz + 6.4); out.placed = !!confirmPlace(); exitInterior();
          // empty vs furnished interior
          const n0 = (await buildInterior(us[1])).group.children.length, n1 = (await buildInterior(us[0])).group.children.length; out.emptyLess = n0 < n1; out.counts = [n0, n1];
          setMode(propOf(us[1].id), 'principal'); out.principalNow = L.home === us[1].id;
          saveGame(true); const before = L.props.length; L.props = []; loadGame(); out.reload = L.props.length === before && L.props.find(p => p.uid === us[0].id).furn.length === 1;
          const m3 = M.money; release(propOf(us[0].id), true); out.sold = M.money - m3; out.expectedSale = Math.round((us[0].base + furnitureValue()) * 0.8);
          const js = JSON.stringify(out); for (let i = 0; i < js.length; i += 250) console.log('IMMO' + i + ' ' + js.slice(i, i + 250));
        })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'npcpose') {
        game.on = true; window.PENDING = (async () => { const o = { clips: Object.keys(clips).filter(k => /Idle/.test(k)), rooms: {} };
          for (const svc of (Q.get('svc') ? [Q.get('svc')] : ['finance', 'banque', 'mairie', 'police', 'hotel'])) { const d = doors.find(x => x.service === svc); if (!d) continue; inside = null; await enterDoor(d); for (let i = 0; i < 30; i++) step(); await new Promise(r => setTimeout(r, 300));
            o.rooms[svc] = inside.room.npcs.map(ch => { let skinnedMesh = null; ch.o.traverse(m => { if (m.isSkinnedMesh && !skinnedMesh) skinnedMesh = m; }); const acts = ch.mixer._actions.filter(a => a.isRunning()).map(a => a.getClip().name);
              const bound = acts.length ? ch.mixer._actions.filter(a => a.isRunning()).every(a => a._propertyBindings.some(b => b && b.binding && b.binding.node)) : false; return { acts, bound, inMix: mixers.includes(ch.mixer) }; });
            if (!Q.get('svc')) exitInterior(true); else { const r = inside.room; player.pos.set(r.ox + 8.75, 0, r.oz + 9); player.heading = Math.PI; } }
          console.log('NPCPOSE ' + JSON.stringify(o)); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'jail') {
        game.on = true; window.PENDING = (async () => { const o = {}, W = ms => new Promise(r => setTimeout(r, ms)), inPol = () => !!(inside && inside.door.service === 'police');
          L.fines = 400; step(); await W(1500); await W(4000); o.dbg = [!!inside, inside && inside.door.service, L.prison && L.prison.entering]; o.arrested = !!L.prison && inPol();
          exitInterior(true); await W(300); o.exitBlocked = inPol();
          inside = null; player.pos.set(0, 0, 0); step(); await W(1500); o.backInCell = inPol();
          if (inside) { const r = inside.room; player.pos.set(r.ox + 5, 0, r.oz + 10); step(); o.clamped = player.pos.x >= r.ox + 12.7 && player.pos.z <= r.oz + 3.9; }
          L.prison.until = gameNow() - 1; step(); await W(800); o.freed = !L.prison && !inside;
          console.log('JAIL ' + JSON.stringify(o)); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'flatbfs') { // every room of a furnished flat reachable from the entrance (player radius 0.35)
        game.on = true; window.PENDING = (async () => { const res = [];
          for (let k = 0; k < 4; k++) { const b = doors.filter(d => d.type === 'appart' && !d.unit && !d.service)[k]; const u = unitsOf(b)[0]; u.furnished = true; inside = null; await enterDoor(u); const r = inside.room, cols = r.cols, S = 0.15, rad = 0.35;
            const free = (x, z) => !cols.some(c => x > c[0] - rad && x < c[2] + rad && z > c[1] - rad && z < c[3] + rad);
            const key = (i, j) => i + ',' + j, i0 = Math.round((r.spawn.x - r.ox) / S), j0 = Math.round((r.spawn.z - r.oz) / S), seen = new Set([key(i0, j0)]), q = [[i0, j0]];
            while (q.length) { const [i, j] = q.pop(); for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b2 = j + dj, x = r.ox + a * S, z = r.oz + b2 * S; if (a < 0 || b2 < 0 || a * S > r.w || b2 * S > r.d || seen.has(key(a, b2)) || !free(x, z)) continue; seen.add(key(a, b2)); q.push([a, b2]); } }
            const reach = (x, z) => { for (let dx = -0.6; dx <= 0.6; dx += S) for (let dz = -0.6; dz <= 0.6; dz += S) if (seen.has(key(Math.round((x + dx) / S), Math.round((z + dz) / S)))) return true; return false; };
            const P = { chambre1: [2.5, 3.2], chambre2: [2.8, 9.0], cuisine: [8.0, 1.6], sdb: [15.0, 2.6], bureau: [14.5, 9.5], salon: [9.5, 8.5], tv: [11.0, 11.3], canape: [7.4, 10.2], toilette: [13.3, 1.5] };
            res.push(Object.fromEntries(Object.entries(P).map(([n, [x, z]]) => [n, reach(x, z)]))); exitInterior(true); }
          console.log('FLATBFS ' + JSON.stringify(res)); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'uiaudit') { // clicks every button of every menu and reports the ones that do nothing or throw
        game.on = true; const rep = []; let errs = [];
        window.addEventListener('error', e => errs.push(String(e.message)));
        const fp = () => { let s = ''; try { s = JSON.stringify([L.gps && L.gps.x, M.money, L.bank, L.inv, J.inv, L.needs, J.job, J.task && J.task.type, L.hotel, L.props && L.props.length, L.owned && L.owned.length, L.wh, L.fin, L.gymUntil, L.interim]); } catch (e) { s = 'x'; } return s + '|' + (document.getElementById('banner') || {}).textContent + '|' + document.getElementById('menu').innerText.slice(0, 400) + '|' + UI.open + '|' + !!inside + '|' + !!document.getElementById('inv'); };
        const audit = async (name, open) => { closeMenu(); try { open(); } catch (e) { rep.push({ name, openErr: e.message }); return; } const n = document.querySelectorAll('#menu button').length; const dead = [], err = [];
          for (let i = 0; i < n; i++) { M.money = 5000; L.bank = 5000; closeMenu(); if (inside) exitInterior(true); try { open(); } catch (e) {} const b = [...document.querySelectorAll('#menu button')][i]; if (!b || b.disabled) continue; const lab = b.textContent.slice(0, 50); if (/Fermer|Se lever/.test(lab)) continue; const f0 = fp(); errs = []; document.getElementById('banner').textContent = '';
            try { b.click(); } catch (e) { err.push(lab + ': ' + e.message); } await new Promise(r => setTimeout(r, 30)); if (errs.length) err.push(lab + ': ' + errs[0]); if (fp() === f0) dead.push(lab); }
          rep.push({ name, buttons: n, dead, err }); };
        window.PENDING = (async () => {
          for (const k of Object.keys(SERVICES)) { const d = doors.find(d => d.service === k); if (d) await audit('svc:' + k, () => serviceMenu(d)); }
          await audit('restoCounter', restoCounterMenu); await audit('hospital', hospitalMenu); await audit('finance', financeMenu);
          const hd = doors.find(d => d.service === 'hotel'); if (hd) await audit('hotel', () => hotelMenu(hd));
          if (WH.list && WH.list[0]) await audit('warehouse', () => warehouseMenu(WH.list[0]));
          if (depots[0]) await audit('depot', () => depotMenu(depots[0])); if (airfields[0]) await audit('flight', () => flightMenu(airfields[0]));
          for (const r of rep) console.log('UIA ' + r.name + ' n=' + r.buttons + ' dead=' + (r.dead || []).map(s => s.replace(/\s+/g, ' ')).join(' | ') + ' err=' + (r.err || []).join(' | ').replace(/\s+/g, ' ') + (r.openErr ? ' OPENERR ' + r.openErr : ''));
        })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'uishot') { game.on = true; M.money = 120; L.bank = 1340;
        window.PENDING = (async () => { const d = doors.find(d => d.service === (Q.get('k') || 'supermarche')); serviceMenu(d); const b = [...document.querySelectorAll('#menu button.mrow')].find(b => !b.disabled); if (b && !Q.get('noclick')) b.click(); L.bank += 60; moneyTag('Loyer A3'); for (let i = 0; i < 3; i++) step(); })();
      } else if (auto === 'intcheck') { game.on = true;
        window.PENDING = (async () => { const o = []; for (const k of ['banque', 'room', 'hotel', 'supermarche']) { const d = k === 'room' ? hotelRoomDoor(doors.find(d => d.service === 'hotel')) : doors.find(d => d.service === k); await enterDoor(d); for (let i = 0; i < 30; i++) step(); const b = new THREE.Box3().setFromObject(inside.room.group); o.push(k + ' y=' + player.pos.y.toFixed(2) + ' room ' + b.min.y.toFixed(1) + '..' + b.max.y.toFixed(1)); if (k !== 'room') exitInterior(true); else break; } console.log('INTC ' + o.join(' | ')); })();
      } else if (auto === 'doorwalk') { game.on = true; // walk up to a real door and press E, like a player
        window.PENDING = (async () => { const k = Q.get('k') || 'banque'; const d = k === 'resto' || k === 'appart' || k === 'epicerie' ? doors.find(d => d.type === k && !d.unit) : doors.find(d => d.service === k);
          player.pos.set(d.x + d.out[0] * 1.2, SW, d.z + d.out[1] * 1.2); for (let i = 0; i < 5; i++) step(); interiorAction(); for (let n = 0; n < 200 && !inside; n++) { await new Promise(r => setTimeout(r, 50)); step(); }
          keys.add('KeyW'); for (let i = 0; i < 60; i++) step(); keys.clear(); for (let i = 0; i < 5; i++) step(); const r = inside && inside.room; const kids = r ? r.group.children.length : 0; let vis = 0; if (r) r.group.traverse(o => { if (o.isMesh && o.visible) vis++; });
          console.log('DOORW ' + k + ' inside=' + !!inside + ' pos=' + player.pos.toArray().map(v => v.toFixed(1)) + ' g=' + groundY(player.pos.x, player.pos.z) + ' kids=' + kids + ' visMeshes=' + vis + ' grpVisible=' + (r && r.group.visible) + ' cam=' + camera.position.toArray().map(v => v.toFixed(1))); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'treecol') { const L = Object.keys(proto).filter(n => /^Tree_[A-F]_\d_?$/.test(n)).sort(); console.log('TROW ' + L.join(' ')); L.forEach((n, k) => put(n, 2000 + (k % 10) * 9, 0.5, -60 + Math.floor(k / 10) * 12, 0, 1.4)); setFreeCam(true); camera.position.set(2040, 40, 10); controls.target.set(2040, 0, -40); controls.update();
      } else if (auto === 'kfbb') { const o = []; for (const n of Object.keys(proto).filter(n => /^KF_Hill_(Top|Cliff_[A-I])/.test(n))) { const b = proto[n].bb; o.push(n.slice(8) + ' [' + [b.min.x, b.min.y, b.min.z].map(v => v.toFixed(2)) + ']..[' + [b.max.x, b.max.y, b.max.z].map(v => v.toFixed(2)) + ']'); } for (const s of o) console.log('KFBB ' + s);
      } else if (auto === 'natwalk') { game.on = true; const x = +(Q.get('x') || 1170), z = +(Q.get('z') || -1990); player.pos.set(x, worldH(x, z), z); collide(player.pos, 0.38); cam.yaw = +(Q.get("yaw") || 0); cam.pitch = +(Q.get("p") || 0.35); cam.dist = +(Q.get("d") || 9);
        for (let i = 0; i < 20; i++) step(); const a = player.pos.clone(); keys.add('KeyW'); let blocked = 0; for (let i = 0; i < 240; i++) { const b = player.pos.clone(); step(); if (b.distanceTo(player.pos) < 0.01) blocked++; } keys.clear(); for (let i = 0; i < 30; i++) step();
        GRASS.cx = 1e9; GRASS.t = 0; updateGrass(1); let gr = 0; if (GRASS.ims) for (const im of GRASS.ims) gr += im.count; let near = 0; for (const [k, arr] of TREECOL) near += arr.length / 3;
        console.log('NATW start=' + a.toArray().map(v => v.toFixed(1)) + ' end=' + player.pos.toArray().map(v => v.toFixed(1)) + ' walked=' + a.distanceTo(player.pos).toFixed(1) + ' blockedFrames=' + blocked + ' grass=' + gr + ' trunks=' + near + ' level=' + levelAt(player.pos.x, player.pos.z));
      } else if (auto === 'wev') { game.on = true; const o = {}; const S = wevState();
        const endNow = () => { S.cur.until = gameNow() - 1; updateWorldEvents(); };
        // road events: block present, player pushed out, car stopped, traffic waits; then everything removed
        for (const k of ['travaux', 'accident', 'inondation']) { S.calm = 0; wevStart(k); const B = EVB[0]; const r = { box: !!B, props: EVP.length };
          const v = new THREE.Vector3((B[0] + B[2]) / 2, 0, (B[1] + B[3]) / 2); collide(v, 0.4); r.pushedOut = !evBlocked(v);
          r.npcWait = cars.filter(c => evBlocked(c.obj.position, 25)).length; r.pauses = wevPausesNpc(); endNow(); r.afterBox = EVB.length; r.afterProps = EVP.length; r.cur = !!S.cur; o[k] = r; }
        // exhaustion: harvest blocked in the zone, no regrowth, back to normal at the end
        for (const k of ['foret', 'mine']) { S.calm = 0; S.cur = null; wevStart(k); const z = S.cur.z, R = k === 'foret' ? WORLD.forests[z].rect : WORLD.quarries[z].rect; const n = nodes.find(n => n.pos.x > R[0] && n.pos.x < R[2] && n.pos.z > R[1] && n.pos.z < R[3]);
          const r = { node: !!n, blocked: n && wevNodeBlocked(n) }; if (n) { n.alive = false; n.t = 0; n.o.visible = false; for (let i = 0; i < 3; i++) step(); r.regrewDuring = n.alive; } endNow(); if (n) { for (let i = 0; i < 3; i++) step(); r.regrewAfter = n.alive; r.blockedAfter = wevNodeBlocked(n); } o[k] = r; }
        // stock-out and strike
        S.calm = 0; wevStart('rupture'); o.rupture = { items: S.cur.items.slice(), on: wevOn('rupture') }; endNow(); o.rupture.after = wevOn('rupture');
        S.calm = 0; wevStart('greve'); o.greve = { on: wevOn('greve'), pauses: wevPausesNpc() }; let co = myCompany(); if (!co) { ECO.createCompany(ecoState().companies, playerId(), 'Test', 'scierie'); co = myCompany(); } if (co) { const f = { state: 'acceptée', mode: 'npc', deadline: Math.floor(gameNow()) + 10, qty: 1, delivered: 0, t: 5, trip: 5, cap: 1, pid: 'x' }; o.greve.d0 = f.deadline; co.orders = (co.orders || []).concat([f]); L.eco.last = Math.floor(gameNow()) - 30; ecoTick(); o.greve.deadlineMoved = f.deadline - o.greve.d0; o.greve.state = f.state; co.orders = co.orders.filter(x => x !== f); } endNow(); o.greve.after = wevOn('greve');
        // occasional: simulate 40 game days hour by hour — one at a time, calm after each one, quiet days happen
        window.WEVSIM = 1; S.cur = null; S.calm = 0; let starts = 0, overlap = 0, maxQuiet = 0, quiet = 0, lastEnd = -1, minGap = 1e9; const d0 = GT.day, m0 = GT.min;
        for (let h = 0; h < 40 * 24; h++) { GT.min += 60; if (GT.min >= 1440) { GT.min -= 1440; GT.day++; } const was = !!S.cur; updateWorldEvents(); if (!was && S.cur) { starts++; if (lastEnd >= 0) minGap = Math.min(minGap, gameNow() - lastEnd); } if (was && !S.cur) lastEnd = gameNow(); if (!S.cur) { quiet++; maxQuiet = Math.max(maxQuiet, quiet); } else quiet = 0; }
        o.sim = { starts, minGapHours: Math.round(minGap / 60), maxQuietDays: +(maxQuiet / 24).toFixed(1) }; if (S.cur) endNow(); window.WEVSIM = 0;
        // weather: never jumps from clear straight to rain
        const W = wxState(); let prev = W.s, bad = 0, seen = {}; for (let h = 0; h < 30 * 24 * 4; h++) { GT.min += 15; if (GT.min >= 1440) { GT.min -= 1440; GT.day++; } updateWeather(0.016); if (W.s !== prev) { if (prev === 'clair' && W.s === 'pluie') bad++; prev = W.s; } seen[W.s] = (seen[W.s] || 0) + 1; }
        o.weather = { bad, seen }; for (const [k, v] of Object.entries(o)) console.log('WEV ' + k + ' ' + JSON.stringify(v));
      } else if (auto === 'wevshot') { game.on = true; const S = wevState(); S.calm = 0; wevStart(Q.get('k') || 'accident'); const B = wevBox(S.cur); if (Q.get('rain')) { wxState().s = 'pluie'; wxState().until = gameNow() + 600; for (let i = 0; i < 80; i++) updateWeather(0.05); }
        player.pos.set(B.x + (B.rot ? -Math.sign(B.x) * 14 : 0), 0, B.z + (B.rot ? 0 : -Math.sign(B.z) * 14)); cam.yaw = B.rot ? (B.x > 0 ? -Math.PI / 2 : Math.PI / 2) : (B.z > 0 ? Math.PI : 0); cam.pitch = 0.3; cam.dist = 14; for (let i = 0; i < 10; i++) step(); updateNeedsHud();
      } else if (auto === 'p10') { game.on = true; const o = {};
        window.PENDING = (async () => {
          // economy: machines, daily costs, price grid, progressive tax
          let co = myCompany(); if (!co) { ECO.createCompany(ecoState().companies, playerId(), 'Test', 'scierie'); co = myCompany(); } co.cash = 100000;
          const s0 = ECO.speedOf(co); const up = ECO.upgradeMachine(co); o.mach = { ok: up.ok, cost: up.cost, speed: [s0, ECO.speedOf(co)], kwh: ECO.dailyCosts(co) };
          const c0 = co.cash; const pc = ECO.payDailyCosts(co, 2); o.costs = { paid: pc.paid, cashDrop: Math.round(c0 - co.cash) };
          const pid = ECO.companyProducts(co)[0], b = ECO.itemPrice(pid); ECO.setGridPrice(co, pid, b * 2, 3); const capped = co.grid.prices[pid]; const lk = ECO.lockGrid(co, 3); const editLocked = ECO.setGridPrice(co, pid, b, 4);
          co.stockProd[pid] = 5; const sl = ECO.sell(co, pid, 1, Object.keys(ECO.DEST).find(k => !ECO.DEST[k].daily) || 'magasins', 3);
          o.grid = { base: b, capped, lock: lk, editWhileLocked: editLocked.ok, openMonday: ECO.gridOpen(co, lk.until), saleGain: sl.gain };
          o.tax = [1000, 10000, 50000, 500000].map(w => wealthTax(w));
          // vehicles: wear, crash tiers, garage, paint
          const v = VCAT.length ? VCAT[0] : null; if (!VCAT.length) await loadVCat(); const car = await buyVeh(null, VCAT[0], { x: player.pos.x + 4, z: player.pos.z }); carInit(car);
          car.speed = 20; for (let i = 0; i < 500; i++) carWear(car, 0.1); car.speed = 0; o.wear = { km: +car.km.toFixed(2), tire: +car.tire.toFixed(1), hp: +car.hp.toFixed(1) };
          o.crash = [15, 30, 70, 120, 160].map(k => { const c = carInit({ hp: 100, tire: 100, obj: car.obj }); return crashDamage(c, k); });
          M.money = 20000; car.hp = 40; car.tire = 10; garageMenu(car); const clk = (re) => { const b = [...document.querySelectorAll('#menu button')].find(b => re.test(b.textContent) && !b.disabled); if (b) b.click(); return !!b; };
          clk(/Réparer le moteur/); o.repair = car.hp; clk(/Très haut de gamme/); o.tires = [car.tire, car.tg]; o.motor0 = car.mot; clk(/Installer : Moteur plus performant/); o.motor = [car.mot, car.electric, car.hp]; closeMenu();
          paintCar(car, 0xff6b6b); let red = 0; car.obj.traverse(m => { if (m.isMesh) red += [].concat(m.material)[0].color.g < 0.9 ? 1 : 0; }); o.paint = red > 0;
          // motorway service area: dearer fuel, nothing during a shortage
          const A = WORLD.aires[0], pump = pumpSpots.find(p => p.hw); car.fuel = 50; car.obj.position.set(pump.x, SW, pump.z); player.inCar = car; car.speed = 0; o.prompt = lifePrompt();
          const S = wevState(); S.cur = null; S.calm = 0; wevStart('penurie'); const m0 = M.money; lifeAction(); o.penurie = { fuel: car.fuel, paid: m0 - M.money }; S.cur.until = gameNow() - 1; updateWorldEvents();
          const m1 = M.money; lifeAction(); o.refuel = { fuel: car.fuel, paid: m1 - M.money }; player.inCar = null;
          // §9.1 engine missions
          let eng = 0; for (let i = 0; i < 200; i++) if (ECO.newResMission(1000).res === 'moteur') eng++; o.engineMissions = eng;
          for (const [k, x] of Object.entries(o)) console.log('P10 ' + k + ' ' + JSON.stringify(x));
        })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'savechk') { game.on = true;
        window.PENDING = (async () => { let co = myCompany(); if (!co) { ECO.createCompany(ecoState().companies, playerId(), 'Test', 'scierie'); co = myCompany(); } co.cash = 9999; ECO.upgradeMachine(co); ECO.lockGrid(co, GT.day);
          if (!VCAT.length) await loadVCat(); const car = await buyVeh(null, VCAT[3], { x: player.pos.x + 4, z: player.pos.z }); carInit(car); car.tire = 42; car.tg = 2; car.mot = 'perf'; paintCar(car, 0x6b9bff);
          const S = wevState(); S.calm = 0; wevStart('greve'); wxState().s = 'pluie'; saveGame(true); const sv = JSON.parse(localStorage.getItem('cartooncity_save')); const x = sv.x2;
          console.log('SAVE wev=' + (x.wev && x.wev.cur && x.wev.cur.k) + ' wx=' + (x.wx && x.wx.s) + ' car=' + JSON.stringify(x.cars.map(c => [c.tire, c.tg, c.mot, c.color])) + ' machine=' + x.eco.companies[playerId()].machine + ' grid=' + !!x.eco.companies[playerId()].grid.locked); })();
      } else if (auto === 'wmap') { game.on = true; openWorldMap();
      } else if (auto === 'bsize') { const out = []; for (const n of Object.keys(proto).filter(n => /^Building_\d+(_\d+)?_A$/.test(n)).sort()) { const f = footprint(n, 0); out.push(n + ':' + (f.maxx - f.minx).toFixed(0) + 'x' + (f.maxz - f.minz).toFixed(0) + 'h' + proto[n].bb.max.y.toFixed(0)); } for (let i = 0; i < out.length; i += 8) console.log('BSZ ' + out.slice(i, i + 8).join(' '));
      } else if (auto === 'names') { const re = new RegExp(Q.get('re') || 'Pallet', 'i'); const L = Object.keys(proto).filter(n => re.test(n)); for (let i = 0; i < L.length; i += 12) console.log('NAMES ' + L.slice(i, i + 12).map(n => n + ':' + proto[n].bb.getSize(new THREE.Vector3()).toArray().map(v => v.toFixed(1)).join('x')).join(' '));
      } else if (auto === 'doorshot') { const k = Q.get('k') || 'resto', i = +(Q.get('i') || 0); const L = doors.filter(d => (d.service === k || (!d.service && d.type === k)) && !d.unit && Math.abs(d.x) < HALF && Math.abs(d.z) < HALF); const d = L[i % Math.max(1, L.length)]; console.log('DSHOT ' + k + ' n=' + L.length + ' at ' + (d ? d.x.toFixed(0) + ',' + d.z.toFixed(0) + ' out ' + d.out + ' ' + (d.bld && d.bld.nm) : '-') + ' outs ' + L.map(q => q.out.join('/')).join(' ')); if (d) { game.on = true; player.pos.set(d.x + d.out[0] * 5, 0, d.z + d.out[1] * 5); cam.yaw = Math.atan2(d.out[0], d.out[1]) + +(Q.get('yaw') || 0); cam.pitch = 0.15 + +(Q.get('pitch') || 0); cam.dist = 13; for (let i = 0; i < 12; i++) step(); }
      } else if (auto === 'tiles') { const ms = (Q.get('m') || '').split(','); game.on = true; const bx = 4000, bz = 4000; let x = bx; for (const m of ms) { if (!proto[m]) { console.log('NO ' + m); continue; } const o = makeObject(m); o.position.set(x, 30, bz); scene.add(o); x += 22; } setFreeCam(true); camera.position.set(bx + (x - bx) / 2 - 11, 30 + +(Q.get('h') || 60), bz + +(Q.get('cz') || 1)); controls.target.set(bx + (x - bx) / 2 - 11, 30, bz); controls.update(); for (let i = 0; i < 4; i++) step(); console.log('DONE');
      } else if (auto === 'tile') { const tx = +(Q.get('x') || 0), tz = +(Q.get('z') || 0); game.on = true; player.pos.set(tx, 0, tz); for (let i = 0; i < 6; i++) step(); setFreeCam(true); const ch = +(Q.get('h') || 70), cd = +(Q.get('d') || 75); camera.position.set(tx, ch, tz + cd); controls.target.set(tx, 0, tz - 5); controls.update(); for (let i = 0; i < 4; i++) step(); for (let i = 0; i < 25; i++) { cullT = 0; cullCity(1); }
      } else if (auto === 'doorfit') { const bad = []; let n = 0; for (const d of doors) { if (d.unit || d.village || Math.abs(d.x) > HALF || Math.abs(d.z) > HALF) continue; const P = d.bld && d.bld.p; if (!P) { bad.push(['nobld', d.service || d.type, d.x.toFixed(0), d.z.toFixed(0)]); continue; } n++;
          const ins = d.x > P.x0 && d.x < P.x1 && d.z > P.z0 && d.z < P.z1; const dx = Math.max(P.x0 - d.x, 0, d.x - P.x1), dz = Math.max(P.z0 - d.z, 0, d.z - P.z1), gap = Math.hypot(dx, dz);
          const lat = d.out[0] ? (d.z < P.z0 - 0.2 || d.z > P.z1 + 0.2) : (d.x < P.x0 - 0.2 || d.x > P.x1 + 0.2);
          if (ins || gap > 2.5 || lat) bad.push([ins ? 'inside' : lat ? 'offside' : 'gap' + gap.toFixed(1), d.service || d.type, modelBase(P.nm), d.x.toFixed(1), d.z.toFixed(1)]); }
        console.log('DOORFIT n=' + n + ' bad=' + bad.length); const by = {}; for (const b of bad) { const k = b[0].replace(/[\d.]+$/, '') + ' ' + b[2]; by[k] = (by[k] || 0) + 1; } console.log('DFBY ' + JSON.stringify(by)); for (let i = 0; i < Math.min(bad.length, 30); i += 6) console.log('DFX ' + JSON.stringify(bad.slice(i, i + 6)));
      } else if (auto === 'savesize') { game.on = true; saveGame(true); const s = localStorage.getItem('cartooncity_save'); console.log('SAVESIZE ' + (s.length / 1e3).toFixed(1) + 'kB'); const o = JSON.parse(s); console.log('SAVEKEYS ' + Object.entries(o).map(([k, v]) => k + ':' + (JSON.stringify(v) || '').length).sort((a, b) => +b.split(':')[1] - +a.split(':')[1]).slice(0, 12).join(' '));
      } else if (auto === 'cloudtest') { game.on = true; let calls = 0; sb = { from: () => ({ upsert: async () => { calls++; return {}; } }) }; sbUser = { id: 'x' }; window.PENDING = (async () => { const W = () => new Promise(r => setTimeout(r, 30)); saveGame(true); await W(); const a = calls; for (let i = 0; i < 5; i++) { saveGame(true); await W(); } const b = calls; M.money += 5; saveGame(true); await W(); const c = calls; cloudAt = 0; saveGame(true); await W(); const d = calls; M.money += 5; cloudAt = 0; saveGame(true); await W(); console.log('CLOUD ' + JSON.stringify({ first: a, unchanged5x: b - a, changedWithin60s: c - b, unchangedAfter60s: d - c, changedAfter60s: calls - d })); })();
      } else if (auto === 'perfhud') { game.on = true; PERF.on = true; let T = 100000; for (let k = 0; k < 300; k++) { const ft = k % 100 === 0 ? 50 : 16.7; T += ft; perfTick(T, T + 4, T + 9); } PERF.at = 0; T += 16.7; perfTick(T, T + 4, T + 9); console.log('PERFHUD ' + (PERF.el ? PERF.el.textContent.replace(/\n/g, ' | ') : 'none'));
      } else if (auto === 'bones') { const nm = Object.keys(skinned).find(n => /^Character_6_1_1$/.test(n)); skinned[nm].traverse(m => { if (m.isSkinnedMesh) console.log('BONES ' + m.skeleton.bones.map(b => b.name).join(' ')); });
      } else if (auto === 'pcdbg') { window.PCDBG = Q.get('n'); partCells(PCDBG);
      } else if (auto === 'latechars') { window.PENDING = (async () => { const b = Object.keys(skinned).length; LATE_CHARS = 'wait'; await loadLateChars(); console.log('LATETEST before=' + b + ' after=' + Object.keys(skinned).length + ' state=' + LATE_CHARS + ' groups=' + Object.keys(charGroups()).length); })();
      } else if (auto === 'colaudit') { window.PENDING = (async () => { const miss = {}; let n = 0, bad = 0; const ex = [];
          for (const G of Object.values(charGroups())) for (const L of Object.values(G)) for (const nm of L) { n++; const P = partCells(nm); const has = new Set(P.cells.map(c => c.part)); const m = ['skin', 'hair', 'top', 'pants', 'shoes'].filter(p => !has.has(p)); if (m.length) { bad++; for (const p of m) miss[p] = (miss[p] || 0) + 1; if (ex.length < 8) ex.push(nm + ' ' + m.join(',')); } }
          console.log('COLAUD2 n=' + n + ' withMissingPart=' + bad + ' ' + JSON.stringify(miss)); for (const e of ex) console.log('COLX ' + e);
          const C = { skin: '#f8d5c0', hair: '#ff6fae', top: '#27ae60', pants: '#2980b9', shoes: '#f1c40f' }; const imgs = []; for (const nm of (Q.get('n') || 'Character_1_1_1,Character_6_1_1,Character_10_1_1').split(',')) if (skinned[nm]) imgs.push([nm, charThumb(nm, {}, 256), charThumb(nm, C, 256)]);
          const d = document.createElement('div'); d.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#ddd;display:flex;flex-wrap:wrap;gap:4px'; for (const [nm, a, b] of imgs) d.innerHTML += '<div style="text-align:center;font:12px sans-serif">' + nm + '<br><img src="' + a + '"><img src="' + b + '"></div>'; document.body.appendChild(d); })();
      } else if (auto === 'dims2') { for (const n of (Q.get('m') || '').split(',')) { const b = proto[n] && proto[n].bb; if (b) console.log('DIM ' + n + ' x ' + b.min.x.toFixed(3) + '..' + b.max.x.toFixed(3) + ' y ' + b.min.y.toFixed(3) + '..' + b.max.y.toFixed(3) + ' z ' + b.min.z.toFixed(3) + '..' + b.max.z.toFixed(3)); }
      } else if (auto === 'roadat') { const R2 = WORLD_ROADS.filter(r => Q.get('k') === 'hw' ? r.hw : r.closed && r.w === 8)[0]; const p = R2.pts[+(Q.get('i') || 0) % R2.pts.length]; console.log('ROADAT ' + p); game.on = true; player.pos.set(p[0], 0, p[1]); for (let i = 0; i < 6; i++) step(); for (let i = 0; i < 25; i++) { cullT = 0; cullCity(1); } setFreeCam(true); camera.position.set(p[0] + 25, 35, p[1] + 25); controls.target.set(p[0], 0, p[1]); controls.update(); for (let i = 0; i < 25; i++) { cullT = 0; cullCity(1); }
      } else if (auto === 'roadshot') { const kind = Q.get('k') || 'hw'; let best = null, bt = 0; for (const R2 of WORLD_ROADS) { if (!!R2.hw !== (kind === 'hw') || (kind !== 'hw' && R2.w !== 8)) continue; const P2 = R2.pts; for (let j = 1; j + 1 < P2.length; j++) { const a1 = Math.atan2(P2[j][0] - P2[j - 1][0], P2[j][1] - P2[j - 1][1]), a2 = Math.atan2(P2[j + 1][0] - P2[j][0], P2[j + 1][1] - P2[j][1]); let d = Math.abs(a2 - a1); if (d > Math.PI) d = 2 * Math.PI - d; if (d > bt) { bt = d; best = P2[j]; } } } console.log('ROADSHOT ' + kind + ' turn=' + bt.toFixed(3) + ' at ' + best); game.on = true; player.pos.set(best[0], 0, best[1]); for (let i = 0; i < 6; i++) step(); setFreeCam(true); camera.position.set(best[0] + 18, 30, best[1] + 18); controls.target.set(best[0], 0, best[1]); controls.update(); for (let i = 0; i < 3; i++) step();
      } else if (auto === 'nearput') { const x0 = +Q.get('x'), z0 = +Q.get('z'), r = +(Q.get('r') || 30); const c = {}; for (const p of PUTLOG) if (Math.hypot(p[1] - x0, p[3] - z0) < r) { const k = p[0] + ' y' + (+p[2]).toFixed(2) + ' s' + JSON.stringify(p[5]); c[k] = (c[k] || 0) + 1; } console.log('NEAR ' + JSON.stringify(c).slice(0, 900)); console.log('GROUND ' + (TERRAIN.ready ? worldH(x0, z0).toFixed(2) : 'flat'));
      } else if (auto === 'probe') { let x0 = +Q.get('x'), z0 = +Q.get('z'); { const qx = x0, qz = z0; let bd = 1e9; for (const p of PUTLOG) if (p[0] === 'Road_A_2') { const d = Math.hypot(p[1] - qx, p[3] - qz); if (d < bd) { bd = d; x0 = p[1]; z0 = p[3]; } } console.log('PROBEAT ' + x0.toFixed(1) + ',' + z0.toFixed(1)); } { const out = []; for (const [k, b] of buckets) if (b.name === 'Road_A_2') for (const m of b.mats) { const e = m.elements; if (Math.hypot(e[12] - x0, e[14] - z0) < 10) out.push(k + ' ' + Array.from(e).map(v => v.toFixed(2)).join(',')); } console.log('BMAT ' + out.length + ' ' + out.slice(0, 2).join(' | ')); const r = PUTREC.find((r, i) => PUTLOG[r.log] && PUTLOG[r.log][0] === 'Road_A_2' && Math.hypot(PUTLOG[r.log][1] - x0, PUTLOG[r.log][3] - z0) < 1); console.log('PREC ' + JSON.stringify(r)); } game.on = true; player.pos.set(x0, 0, z0); for (let i = 0; i < 6; i++) step(); for (let i = 0; i < 25; i++) { cullT = 0; cullCity(1); } scene.updateMatrixWorld(true); { const L3 = LAZY.filter(L => L.items.some(it => Math.hypot(it.m.elements[12] - x0, it.m.elements[14] - z0) < 1))[0]; if (L3) console.log('PROBE3 sph ' + L3.sph.center.x.toFixed(0) + ',' + L3.sph.center.z.toFixed(0) + ' r' + L3.sph.radius.toFixed(0) + ' small=' + L3.small + ' QS.view=' + QS.view + ' detail=' + QS.detail + ' far=' + camera.far + ' inside=' + !!inside + ' freeCam=' + game.freeCam + ' ppos=' + player.pos.x.toFixed(0) + ',' + player.pos.z.toFixed(0)); } const rc = new THREE.Raycaster(new THREE.Vector3(x0, 50, z0), new THREE.Vector3(0, -1, 0)); const hits = rc.intersectObjects(scene.children, true).slice(0, 8).map(h => [h.object.name || h.object.type, (h.object.userData && h.object.userData.name) || '', h.point.y.toFixed(3), h.object.visible, h.instanceId]); console.log('PROBE ' + JSON.stringify(hits)); { let inB = 0, insts = 0; const v = new THREE.Vector3(x0, 0, z0); scene.traverse(o => { if (!o.isMesh) return; if (o.isInstancedMesh) { for (let i = 0; i < o.count; i++) { const m = new THREE.Matrix4(); o.getMatrixAt(i, m); const e = m.elements; if (Math.hypot(e[12] - x0, e[14] - z0) < 1) insts++; } return; } o.geometry.boundingBox || o.geometry.computeBoundingBox(); const b = o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld); if (b.containsPoint(v.set(x0, (b.min.y + b.max.y) / 2, z0))) inB++; }); const L2 = LAZY.filter(L => L.items.some(it => Math.hypot(it.m.elements[12] - x0, it.m.elements[14] - z0) < 1)); console.log('PROBE2 meshesCovering=' + inB + ' instAt=' + insts + ' lazyChunks=' + L2.length + ' built=' + L2.filter(L => L.me).length + ' visible=' + L2.filter(L => L.me && L.me.visible).length + ' inScene=' + L2.filter(L => L.me && L.me.parent).length); }
      } else if (auto === 'townh') { for (const T of TOWNS) { let mx = 0, at = null, cnt = 0, tot = 0; for (let x = T.x - T.h - 10; x <= T.x + T.h + 10; x += 2) for (let z = T.z - T.h - 10; z <= T.z + T.h + 10; z += 2) { const h = worldH(x, z); tot++; if (Math.abs(h) > 0.05) cnt++; if (Math.abs(h) > Math.abs(mx)) { mx = h; at = [x, z]; } } console.log('TOWNH ' + (T.key || T.name) + ' c=' + T.x + ',' + T.z + ' h=' + T.h + ' maxH=' + mx.toFixed(2) + ' at ' + at + ' nonflat=' + (100 * cnt / tot).toFixed(1) + '%'); } console.log('CITIES ' + JSON.stringify(WORLD.cities)); for (const [x, z] of [[-3174, -94], [-3000, 28], [-3100, 100], [-2900, -100]]) console.log('HPT ' + x + ',' + z + ' m=' + mountainH(x, z).toFixed(2) + ' L=' + levelAt(x, z) + ' f=' + flatF(x, z).toFixed(2) + ' w=' + worldH(x, z).toFixed(2) + ' d=' + desertW(x, z).toFixed(2));
      } else if (auto === 'lateair') { window.PENDING = (async () => { const before = Object.keys(proto).filter(n => n.startsWith('AP_')).length; await loadLateAirport(); const A = airfields[0]; console.log('LATEAIRTEST before=' + before + ' after=' + Object.keys(proto).filter(n => n.startsWith('AP_')).length + ' state=' + AP_STATE + ' planes=' + airfields.filter(a => a.plane).length + '/' + airfields.length); game.on = true; player.pos.set(A.pos.x, 0, A.pos.z); for (let i = 0; i < 6; i++) step(); for (let i = 0; i < 25; i++) { cullT = 0; cullCity(1); } setFreeCam(true); camera.position.set(A.pos.x + 160, 170, A.pos.z + 160); controls.target.set(A.pos.x, 0, A.pos.z - 40); controls.update(); for (let i = 0; i < 10; i++) { cullT = 0; cullCity(1); } })();
      } else if (auto === 'decoshot') { window.PENDING = (async () => { game.on = true; M.money = 1e7; const b = doors.filter(d => d.type === 'appart' && !d.unit)[3]; const us = unitsOf(b); us.forEach(u => u.npc = false); acquire(us[0], true, true, 'principal'); await goUnit(us[0]); for (let i = 0; i < 10; i++) step(); give('F:I_Sofa_05'); startPlace('F:I_Sofa_05'); const r = inside.room; L.placing.pos.set(r.ox + 1.5, 0, r.oz + 1.2); decoCheck(); const bad = L.placing.ok; L.placing.pos.set(r.ox + r.w / 2, 0, r.oz + r.d / 2 - 1); L.placing.rot = Math.PI / 2; decoCheck(); for (let i = 0; i < 30; i++) step(); console.log('DECO firstOk=' + bad + ' centreOk=' + L.placing.ok + ' bar=' + (DECOM.el && DECOM.el.style.display)); })();
      } else if (auto === 'doorblock') { const DS = doors.filter(d => !d.unit && d.out); const by = {}; let n = 0; for (const L of PUTLOG) { if (!DOOR_BLOCK.test(L[0]) || L[2] > 3) continue; const pts = propPoints(L[0], L[1], L[3], L[4]); for (const d of DS) if (pts.some(([px, pz]) => doorFrontHit(d, px, pz))) { n++; const k = L[0].replace(/_[A-Z]?\d*$/, ''); by[k] = (by[k] || 0) + 1; break; } } console.log('DOORBLOCK remaining=' + n + ' doors=' + DS.length + ' ' + JSON.stringify(by));
      } else if (auto === 'preload') { window.PENDING = (async () => { const t0 = performance.now(); while (!READY_ALL) await new Promise(r => setTimeout(r, 200)); await READY_ALL; console.log('PRELOADT ' + ((performance.now() - t0) / 1000).toFixed(1) + 's'); })();
      } else if (auto === 'hurt') { game.on = true; const o = { tiers: [15, 30, 70, 120, 160].map(crashHurt) }; L.needs.sante = 100; L.boostUntil = gameNow() + 360; L.needs.sante = 200; step(); o.boostCap = Math.round(L.needs.sante); L.boostUntil = 0; step(); o.afterBoost = Math.round(L.needs.sante); console.log('HURT ' + JSON.stringify(o));
      } else if (auto === 'detach') { window.PENDING = (async () => { game.on = true; const n0 = scene.children.length; const d = doors.find(x => x.service === 'pharmacie'); await enterDoor(d); for (let i = 0; i < 5; i++) { step(); cullCity(0.3); } const n1 = scene.children.length; let objs = 0; scene.traverse(() => objs++); exitInterior(true); await new Promise(r => setTimeout(r, 1500)); for (let i = 0; i < 5; i++) { step(); cullCity(0.3); } console.log('DETACH before=' + n0 + ' inside=' + n1 + ' insideObjs=' + objs + ' after=' + scene.children.length + ' inside?' + !!inside); })();
      } else if (auto === 'assetlist') { window.PENDING = (async () => { await loadLateChars().catch(() => {}); await loadLateAirport().catch(() => {}); await loadInteriorPack(); for (const s of ['food', 'toys']) await loadFbxSet(s).catch(() => {}); for (const k of ['pharmacie', 'supermarche', 'resto', 'hotel']) { const d = doors.find(x => x.service === k || x.type === k); if (d) { await enterDoor(d).catch(() => {}); exitInterior(true); } }
          const U = [...new Set(performance.getEntriesByType('resource').map(e => e.name).filter(u => u.startsWith(location.origin)).map(u => u.slice(location.origin.length + 1)).filter(u => u && !/^(index\.html|city\.js|sw\.js)|\?shot|^$/.test(u.split('?')[0])))]; console.log('ASSETN ' + U.length); for (const u of U) console.log('ASSETU ' + u); })();
      } else if (auto === 'dltest') { window.PENDING = (async () => { document.getElementById('dlBox').style.display = 'block'; await downloadAll(); console.log('DLTEST ' + document.getElementById('dlTxt').textContent); })();
      } else if (auto === 'mtest') { game.on = true; const out = []; for (const id of ['race', 'taxi', 'coins', 'colis']) for (let k = 0; k < 3; k++) { const g = M.givers.find(x => x.t.id === id); startMission(g); const A = M.active; out.push(id + ':' + A.reward + '$/' + A.limit + 's' + (A.n ? '/n' + A.n : '')); if (id === 'colis') { player.pos.copy(A.stops[0]); updateMissions(0.1); out.push('afterStop=' + (M.active ? M.active.stops.length : 'done')); } endMission(false); g.mk.visible = true; } console.log('MTEST ' + out.join(' ')); console.log('MTYPES ' + M.givers.map(g => g.t.id).join(','));
      } else if (auto === 'resaudit') { const o = {}; const m = ECO.newResMission(1000); o.mission = m.total + ' ' + m.res + ' -> ' + m.dest + ' ' + m.pay + '$ deadline+' + (m.deadline - 1000) + 'min'; const trips = []; let guard = 0; while (guard++ < 30) { const l = ECO.resLoad(m, 40); if (!l.ok) break; const u = ECO.resUnload(m, 1100); trips.push(l.n || m.delivered); if (u.done) { o.done = u; break; } } o.trips = trips.length; o.delivered = m.delivered; const m2 = ECO.newResMission(1000); ECO.resLoad(m2, 10000); o.late = ECO.resUnload(m2, m2.deadline + 5); const v = new Set(); for (let i = 0; i < 40; i++) { const x = ECO.newResMission(1000); v.add(x.res + '/' + x.dest); } o.variety = v.size; const offers = []; for (let i = 0; i < 6; i++) { const [svc, label, sec0, pay0] = pick(OFFERS), k = rr(0.7, 1.4); offers.push(label + ' ' + Math.round(sec0 * k) + 's ' + Math.round(pay0 * k) + '$'); } o.interim = offers; console.log('RESAUDIT ' + JSON.stringify(o));
      } else if (auto === 'logo') { game.on = true; window.PENDING = (async () => { let co = myCompany(); if (!co) { ECO.createCompany(ecoState().companies, playerId(), 'Rapido Transports', 'scierie'); co = myCompany(); } co.logo = { shape: Q.get('s') || 'blason', bg: '#1d2740', fg: '#ffffff', txt: Q.get('parts') ? '' : 'RT', icon: Q.get('parts') ? '' : 'Star', parts: Q.get('parts') ? [{ t: 'anneau', x: 0.5, y: 0.5, s: 0.7, r: 0, c: '#f1c40f' }, { t: 'triangle', x: 0.5, y: 0.47, s: 0.35, r: 0, c: '#e74c3c' }, { t: 'barre', x: 0.5, y: 0.7, s: 0.4, r: 0, c: '#ffffff' }, { t: 'etoile', x: 0.5, y: 0.47, s: 0.12, r: 0, c: '#ffffff' }] : [] }; FAC.lsel = 1; logoCanvas(co.logo); await new Promise(r => setTimeout(r, 800)); applyLogo(co); const tr = companyTruck(); await loadVeh('Truck_030'); await new Promise(r => setTimeout(r, 1500)); const p = tr.obj.position; player.pos.set(p.x + 6, 0, p.z + 6); for (let i = 0; i < 6; i++) step(); for (let i = 0; i < 25; i++) { cullT = 0; cullCity(1); } setFreeCam(true); camera.position.set(p.x + +(Q.get('cx') || 12), 5, p.z + +(Q.get('cz') || 0)); controls.target.set(p.x, 1.6, p.z); controls.update(); if (Q.get('board')) { const g = LOGO_MESHES[+Q.get('board')], bp = g.position; player.pos.set(bp.x + 6, 0, bp.z + 6); for (let i = 0; i < 6; i++) step(); for (let i = 0; i < 25; i++) { cullT = 0; cullCity(1); } const a = g.rotation.y; camera.position.set(bp.x + 14, bp.y + 14, bp.z + 14); controls.target.set(bp.x, bp.y + 2, bp.z); console.log('BOARD at ' + bp.x.toFixed(0) + ',' + bp.y.toFixed(1) + ',' + bp.z.toFixed(0) + ' ' + PUTLOG.filter(p => /^Bilboard_2_/.test(p[0])).slice(0, 5).map(p => p[0] + '@' + (+p[2]).toFixed(1)).join(' ')); controls.update(); } if (Q.get('ui')) { FAC.tab = 'logo'; openFactory(); } console.log('LOGO boards=' + LOGO_MESHES.length + ' truck=' + !!tr.obj.userData.logo); })();
      } else if (auto === 'ads') { game.on = true; window.PENDING = (async () => { let co = myCompany(); if (!co) { ECO.createCompany(ecoState().companies, playerId(), 'Rapido Transports', 'scierie'); co = myCompany(); co.logo = { shape: 'blason', bg: '#1d2740', fg: '#ffffff', txt: 'RT', icon: '', parts: [{ t: 'etoile', x: 0.5, y: 0.3, s: 0.2, c: '#f1c40f' }] }; } L.ads = [{ model: +(Q.get('m') || 0), until: gameNow() + 1440 }]; placeAdBoards(); const fs = Object.keys(BOARD_FACE).map(k => k + ':' + JSON.stringify(BOARD_FACE[k] && { a: BOARD_FACE[k].axis, h: +BOARD_FACE[k].h.toFixed(2), w: +BOARD_FACE[k].w.toFixed(2) })); console.log('ADS boards=' + ADS.boards.length + ' ' + fs.join(' ')); const g = ADS.boards[+(Q.get('b') || 0)], bp = g.position; player.pos.set(bp.x + 8, 0, bp.z + 8); for (let i = 0; i < 6; i++) step(); for (let i = 0; i < 25; i++) { cullT = 0; cullCity(1); } setFreeCam(true); const a = g.rotation.y + (BOARD_FACE[PUTLOG.find(p => Math.abs(p[1] - bp.x) < 0.01 && Math.abs(p[3] - bp.z) < 0.01)[0]].axis === 'x' ? Math.PI / 2 : 0); camera.position.set(bp.x + Math.sin(a) * 9, bp.y + 3, bp.z + Math.cos(a) * 9); controls.target.set(bp.x, bp.y + 2.5, bp.z); controls.update(); })();
      } else if (auto === 'bizflow') { game.on = true; window.PENDING = (async () => { const o = {}; L.bank = 20000; FAC.mairie = true; openFactory(); document.getElementById('ucoName').value = 'Bois Durable'; document.querySelector('[data-create="scierie"]').click(); const co = myCompany(); o.created = !!co; o.bank1 = L.bank; o.facBefore = !!myFactory(); o.tab = FAC.tab; closeFactory(); factoryDeal(1, 'rent'); o.facAfter = myFactory() && myFactory().mode; o.bank2 = L.bank; const pubD = doors.find(d => d.service === 'pub'); o.pubDoor = !!pubD; o.pubName = pubD && shopName(pubD); o.pubBld = pubD && pubD.bld && pubD.bld.nm; o.names = ['resto', 'pharmacie', 'cafe'].map(k => { const d = doors.find(x => (x.service || x.type) === k); return d && shopName(d); }); placeAdBoards(); L.ads = [{ model: 2, until: gameNow() + 1440 }]; adsRefresh(true); o.ads = adsList().length; o.boards = ADS.boards.length; console.log('BIZ ' + JSON.stringify(o)); })();
      } else if (auto === 'biz2') { game.on = true; const o = {}; L.bank = 500000; const d = doors.find(x => x.type === 'resto' && !x.unit); const rows = bizRows(d); rows[0].fn(); o.bought = L.biz[d.id] && L.biz[d.id].mode; o.bank1 = L.bank; L.bizDay = GT.day - 1; const b0 = L.bank; bizDaily(); o.dailyIncome = L.bank - b0; o.companies = bigCompanies().length; o.sample = bigCompanies().filter((_, i) => i % 4 === 0).map(c => c.name + '/' + c.sector + '/' + c.logo.txt); const q = (s) => { const nq = s; return doors.filter(x => !x.unit && (shopName(x) || '').toLowerCase().includes(nq)).length; }; o.searchPizza = q('pizza'); o.ads = adsList().length; console.log('BIZ2 ' + JSON.stringify(o));
      } else if (auto === 'walls') { game.on = true; window.PENDING = (async () => { placeAdBoards(); const nw = placeWallAds(), nv = logoNpcVans(); console.log('WALLS walls=' + nw + ' vans=' + nv); const which = Q.get('v'); let tx, tz, cx, cz, cy; if (which) { const o = NPC_VANS[+which]; tx = o.position.x; tz = o.position.z; for (const c of cars) if (c.obj === o) { c.speed = 0; c.v = 0; } cx = tx + 6; cz = tz + 6; cy = 3.5; } else { const m = WALL_ADS[+(Q.get('w') || 0)]; tx = m.position.x; tz = m.position.z; const n = new THREE.Vector3(0, 0, 1).applyQuaternion(m.quaternion); cx = tx + n.x * 30; cz = tz + n.z * 30; cy = m.position.y - 2; } player.pos.set(tx + 4, 0, tz + 4); for (let i = 0; i < 6; i++) step(); for (let i = 0; i < 25; i++) { cullT = 0; cullCity(1); } setFreeCam(true); camera.position.set(cx, cy, cz); controls.target.set(tx, which ? 1.5 : cy + 2, tz); controls.update(); })();
      } else if (auto === 'menus') { game.on = true; window.PENDING = (async () => { const k = Q.get('k'); const d = doors.find(x => x.service === k); await enterDoor(d); for (let i = 0; i < 10; i++) { step(); cullCity(0.3); } if (Q.get('menu')) { L.bank = 400000; let co = myCompany(); if (!co) { ECO.createCompany(ecoState().companies, playerId(), 'Rapido Transports', 'scierie'); co = myCompany(); co.logo = defaultLogo(co); } if (k === 'pub') L.adPick = 1; serviceMenu(d); } })();
      } else if (auto === 'saveload') { game.on = true; window.PENDING = (async () => { L.bank = 500000; ECO.createCompany(ecoState().companies, playerId(), 'Bois Durable', 'scierie'); L.facMig = true; factoryDeal(2, 'buy'); const d = doors.find(x => x.type === 'resto' && !x.unit); bizRows(d)[1].fn(); L.ads = [{ model: 3, until: gameNow() + 2000 }]; myCompany().logo = { shape: 'carre', bg: '#27ae60', fg: '#fff', txt: 'BD', icon: '', parts: [{ t: 'rond', x: 0.5, y: 0.5, s: 0.3, c: '#f1c40f' }] }; saveGame(true); const keep = JSON.stringify({ fac: L.fac, biz: L.biz, ads: L.ads, logo: myCompany().logo }); L.fac = null; L.biz = {}; L.ads = []; ecoState().companies = {}; loadGame(); const after = JSON.stringify({ fac: L.fac, biz: L.biz, ads: L.ads, logo: myCompany() && myCompany().logo }); console.log('SAVELOAD same=' + (keep === after) + ' ' + after.slice(0, 200)); })();
      } else if (auto === 'lineup') { const L = (Q.get('m') || '').split(','); let x = 0; const bx = 0, bz = 0, by = 400; for (const n of L) { const M = proto[n + '_A'] ? n + '_A' : n; if (!proto[M]) continue; const f = footprint(M, 0), w = f.maxx - f.minx; const o = makeObject(M); o.position.set(bx + x - f.minx, by, bz - f.minz); scene.add(o); const tg = textPlaque(n, '#1565c0', 2.2); tg.position.set(bx + x + w / 2, by + 0.7, bz + (f.maxz - f.minz) + 3); x += w + 4; } setFreeCam(true); camera.position.set(bx + x / 2, by + 12, bz + 30 + x * 0.35); controls.target.set(bx + x / 2, by + 5, bz); controls.update(); scene.fog = null;
      } else if (auto === 'facshot') { const F = jobSpots.filter(s => s.kind === 'factory'); const s = F[+(Q.get('i') || 1)]; console.log('FACS ' + F.map(s => s.pos.x.toFixed(0) + ',' + s.pos.z.toFixed(0)).join(' ')); setFreeCam(true); camera.position.set(s.pos.x + 45, 45, s.pos.z + 55); controls.target.set(s.pos.x, 8, s.pos.z - 20); controls.update();
      } else if (auto === 'depchk') { game.on = true; const o = []; for (const d of depots) { player.pos.set(d.pos.x, worldH(d.pos.x, d.pos.z), d.pos.z); collide(player.pos, 0.38); step(); o.push(d.name + ':' + (lifePrompt() || jobPrompt && jobPrompt() || '').slice(0, 40) + ':' + Math.hypot(player.pos.x - d.pos.x, player.pos.z - d.pos.z).toFixed(1)); } console.log('DEPCHK ' + o.join(' | ')); console.log('QUARRIES ' + WORLD.quarries.map(q => q.n + '@' + q.rect[0]).join(' '));
      } else if (auto === 'whlaudit') { // audit: cut every vehicle model, report wheels per model, positions, left/right symmetry
        window.PENDING = (async () => { if (!VCAT.length) await loadVCat(); const A = +(Q.get('a') || 0), B = +(Q.get('b') || 999); const base = Object.keys(proto).filter(n => VEH_RE.test(n) && !/^V_/.test(n)).sort();
          let names; if (Q.get('only')) { names = []; for (const n of Q.get('only').split(',')) { if (/^V_/.test(n)) await loadVeh(n.slice(2)).catch(() => {}); if (proto[n]) names.push(n); } for (const n of names) { makeObject(n); const P2 = proto[n]; console.log('WD ' + n + ' bb=' + P2.bb.min.toArray().map(v => v.toFixed(2)) + '..' + P2.bb.max.toArray().map(v => v.toFixed(2)) + ' W=' + (P2.wheelInfo || []).map(w => '(' + w.c.toArray().map(v => v.toFixed(2)) + ' r' + w.r.toFixed(2) + ' n' + w.n + ')').join(' ')); } }
          else if (Q.get('vmp')) { const vs = VCAT.slice(A, B); for (const v of vs) await loadVeh(v.n).catch(() => {}); names = vs.map(v => 'V_' + v.n).filter(n => proto[n]); } else names = base.slice(A, B); console.log('WHLN total base=' + base.length + ' vmp=' + VCAT.length); const rows = []; let ok = 0;
          for (const n of names) { const o = makeObject(n), PR = proto[n], W = PR.wheelInfo || [], bb = PR.bb || new THREE.Box3().setFromObject(o);
            const L = W.filter(w => w.c.x < 0).length, Rr = W.filter(w => w.c.x > 0).length, grounded = W.every(w => Math.abs(w.c.y - w.r - Math.min(...W.map(x => x.c.y - x.r))) < 0.05);
            const two = W.length === 2 && W.every(w => Math.abs(w.c.x) < 0.15); const good = (two || (W.length >= 4 && L === Rr)) && grounded; if (good) ok++; rows.push(n + ':' + W.length + (good ? '' : '!') + (good ? '' : '[L' + L + ' R' + Rr + (grounded ? '' : ' sol') + ']')); }
          for (let i = 0; i < rows.length; i += 14) console.log('WHL ' + rows.slice(i, i + 14).join(' ')); console.log('WHLSUM ok=' + ok + ' / ' + names.length); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'whlshot') { window.PENDING = (async () => { const L2 = Q.get('only').split(','); setFreeCam(true); let k = 0;
          for (const n of L2) { if (/^V_/.test(n)) await loadVeh(n.slice(2)).catch(() => {}); if (!proto[n]) continue; const o = makeObject(n), x = 3000 + (k % 4) * 7, z = 3000 + Math.floor(k / 4) * 8; o.position.set(x, 300, z); o.rotation.y = Math.PI / 2; scene.add(o); spinWheels(o, 3, 0.37);
            for (const w of o.userData.wheels || []) w.pv.traverse(m => { if (m.isMesh) { m.material = m.material.clone(); m.material.color.setHex(0xff2020); } }); k++; }
          camera.position.set(3010, 302.5, 3017); controls.target.set(3010, 300.6, 3004); controls.update(); })();
      } else if (auto === 'machshot') { game.on = true; window.PENDING = (async () => { let co = myCompany(); if (!co) { ECO.createCompany(ecoState().companies, playerId(), 'Scierie Test', Q.get('f') || 'scierie'); co = myCompany(); } co.cash = 50000; co.machine = 1;
          if (Q.get('g')) { if (!VCAT.length) await loadVCat(); const car = await buyVeh(null, VCAT[0], { x: player.pos.x + 4, z: player.pos.z }); carInit(car); car.mot = 'origine'; M.money = 9999; garageMenu(car); const ml = document.querySelector('#menu .ml'); if (ml) ml.scrollTop = 260; }
          else { openFactory(); FAC.tab = 'machines'; facRender && facRender(); } })();
      } else if (auto === 'doorperf') { game.on = true; window.LIVELOD = 1; window.PENDING = (async () => { const o = [];
          for (const k of ['banque', 'supermarche', 'hotel', 'pharmacie']) { const d = doors.find(d => d.service === k); player.pos.set(d.x + d.out[0] * 1.2, SW, d.z + d.out[1] * 1.2); for (let i = 0; i < 3; i++) step();
            let t0 = performance.now(); await enterDoor(d); const tb = performance.now() - t0; t0 = performance.now(); step(); renderer.render(scene, camera); const tr = performance.now() - t0;
            t0 = performance.now(); exitInterior(true); const ta = performance.now() - t0; t0 = performance.now(); cullT = 0; cullCity(1); const tc = performance.now() - t0; t0 = performance.now(); step(); const ts = performance.now() - t0; t0 = performance.now(); renderer.render(scene, camera); const te = performance.now() - t0; o.push(k + ' exitParts call=' + ta.toFixed(0) + ' cull=' + tc.toFixed(0) + ' step=' + ts.toFixed(0) + ' render=' + te.toFixed(0) + ' lazyMem=' + (lazyMem / 1e6).toFixed(1) + 'M');
            t0 = performance.now(); await enterDoor(d); step(); renderer.render(scene, camera); const t2 = performance.now() - t0; exitInterior(true); step();
            let mesh = 0; d.built.group.traverse(x => { if (x.isMesh) mesh++; }); o.push(k + ' build=' + tb.toFixed(0) + ' firstFrame=' + tr.toFixed(0) + ' exit=' + te.toFixed(0) + ' reenter=' + t2.toFixed(0) + ' meshes=' + mesh); }
          for (const s of o) console.log('DP ' + s); console.log('DP lazyN=' + LAZY.length + ' built=' + LAZY.filter(L => L.me).length); })();
      } else if (auto === 'rstat') { game.on = true; window.LIVELOD = 1; window.PENDING = (async () => { for (let i = 0; i < 12; i++) { cullT = 0; step(); } const o = []; for (const [n, x, z] of [['ville', 0, 0], ['foret', 1170, -1990], ['nord', 28, -2900], ['plaine', -1250, -380]]) { player.pos.set(x, worldH(x, z), z); for (let i = 0; i < 8; i++) { cullT = 0; terrT = 0; step(); animLOD(0.016); } renderer.info.autoReset = false; renderer.info.reset(); renderer.render(scene, camera); const sh = renderer.shadowMap.enabled; renderer.shadowMap.enabled = false; const c1 = renderer.info.render.calls; renderer.info.reset(); renderer.render(scene, camera); const c2 = renderer.info.render.calls; renderer.shadowMap.enabled = sh; renderer.info.autoReset = true; o.push(n + ' withShadow=' + c1 + ' noShadow=' + c2 + ' calls=' + renderer.info.render.calls + ' tris=' + (renderer.info.render.triangles / 1e6).toFixed(2) + 'M'); } { player.pos.set(1170, worldH(1170, -1990), -1990); for (let k = 0; k < 6; k++) { cullT = 0; step(); animLOD(0.016); } const by = {}; const fr = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  scene.traverseVisible(x => { if (!x.isMesh) return; if (x.frustumCulled && !x.isInstancedMesh && !fr.intersectsObject(x)) return; if (x.isInstancedMesh && x.count === 0) return; let k = x.isInstancedMesh ? 'inst' : x.isSkinnedMesh ? 'skin' : CHUNKS.includes(x) ? 'chunk' : 'loose'; if (k === 'loose') { let p = x; while (p.parent && p.parent !== scene && !p.userData.name) p = p.parent; k = 'loose:' + (p.userData.name || p.name || '?').replace(/_\d+$/, ''); } by[k] = (by[k] || 0) + 1; });
  { const nm = {}; scene.traverseVisible(x => { if (x.isInstancedMesh && x.count) { const b = [...buckets.values()].find(b => b.meshes && b.meshes.includes(x)); const k = b ? b.name : '?'; nm[k] = (nm[k] || 0) + 1; } }); console.log('INSTBY ' + JSON.stringify(Object.entries(nm).sort((a, b) => b[1] - a[1]).slice(0, 20))); }
  { const sk = {}; scene.traverseVisible(x => { if (!x.isSkinnedMesh) return; let p = x; while (p.parent && p.parent !== scene) p = p.parent; const k = peds.some(q => q.o === p) ? 'ped' : players.some(q => q.o === p) ? 'player' : cars.some(c => c.obj === p) ? 'carDriver' : (p.userData.name || p.name || p.type).slice(0, 20); sk[k] = (sk[k] || 0) + 1; }); { const ex = []; scene.traverseVisible(x => { if (!x.isSkinnedMesh || ex.length > 6) return; let p = x; while (p.parent && p.parent !== scene) p = p.parent; if (peds.some(q => q.o === p) || players.some(q => q.o === p)) return; const w = new THREE.Vector3(); p.getWorldPosition(w); ex.push((p.userData.name || p.name || '') + '@' + w.toArray().map(v => v.toFixed(0)) + ' kids=' + p.children.length + ' ud=' + Object.keys(p.userData).join('/')); }); console.log('SKINEX ' + ex.join(' | ')); } console.log('SKINBY ' + JSON.stringify(Object.entries(sk).sort((a, b) => b[1] - a[1]).slice(0, 12))); }
  { const fr2 = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)); const c = {}; scene.traverseVisible(x => { if (!x.isMesh) return; if (x.isInstancedMesh) { if (!x.count || !fr2.intersectsSphere(x.boundingSphere)) return; } else if (x.frustumCulled && !fr2.intersectsObject(x)) return; const b = x.isInstancedMesh ? ([...buckets.values()].find(b => b.meshes && b.meshes.includes(x)) || {}).name || 'inst?' : x.isSkinnedMesh ? 'skin' : CHUNKS.includes(x) ? 'chunk' : 'loose'; const k = String(b).replace(/_[A-Z0-9]+$/, '').slice(0, 18); c[k] = (c[k] || 0) + 1; }); let tot = 0; for (const v of Object.values(c)) tot += v; console.log('REAL ' + tot + ' ' + JSON.stringify(Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 16))); }
  console.log('DRAWN ' + JSON.stringify(Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 18))); }console.log('RSTAT ' + o.join(' | ')); })();
      } else if (auto === 'ticket') { game.on = true; window.PENDING = (async () => { if (!VCAT.length) await loadVCat(); M.money = 500; const o = {};
          const A = await buyVeh(null, VCAT[0], { x: 0, z: 0 }), B = await buyVeh(null, VCAT[1], { x: 0, z: 0 }); let spot = null; for (let x = -300; x < 300 && !spot; x += 7) for (let z = -300; z < 300; z += 7) if (inPaid(x, z) && !lotsParking.some(l => Math.abs(x - l.x) < 21 && Math.abs(z - l.z) < 21)) { spot = [x, z]; break; }
          const park = (c, dx) => { c.obj.position.set(spot[0] + dx, RT, spot[1]); onCarParked(c); };
          park(A, 0); payStreet(1); o.paidA = Math.round(ticketUntil(A) - gameNow());
          player.inCar = A; updatePaid(); player.inCar = null; A.obj.position.x += 1; park(A, 0.5); GT.min += 25; updatePaid(); o.reparkSameStillValid = ticketUntil(A) > gameNow(); o.finesAfterRepark = L.fines;
          park(B, 6); o.newCarValid = ticketUntil(B) > gameNow(); GT.min += 25; updatePaid(); o.finesNewCarUnpaid = L.fines; o.tracked = L.parkedCars.length;
          GT.min += 40; updatePaid(); o.finesAfterAExpired = L.fines; console.log('TICKET ' + JSON.stringify(o)); })();
      } else if (auto === 'overlap') { // every street prop of the main city against every other one: real rotated footprints, hidden instances ignored
        const hid = new Set(); for (const r of PUTREC) { const b = buckets.get(r.key); if (b && r.idx >= 0) { const mt = b.mats[r.idx]; if (!mt || (mt.elements[0] === 0 && mt.elements[5] === 0)) hid.add(r.log); } }
        const PROP = /^(Tree_|Lights_|StreetLamp|Lamp_Court|Trashbin|BinB|BinG|Hydrant|Bench_|PlantPot|BushPot|FlowerPot|BusStop|Kiosk|FoodCart|PostBox|NewspaperH|Parkomat|BikePlace|Bilboard|SignHolder|RoadSign|Sign_|Cone_|Bollard|Fountain|Mailbox|Table|Umbrella|Bush_)/;
        const items = []; PUTLOG.forEach((p, i) => { const [n, x, y, z, rot, sc] = p; if (hid.has(i) || Math.abs(x) > HALF || Math.abs(z) > HALF || y > 3 || !PROP.test(n) || !proto[n]) return; const b = proto[n].bb, c = Math.cos(rot), s = Math.sin(rot), xs = [], zs = [];
          for (const [bx, bz] of [[b.min.x, b.min.z], [b.max.x, b.min.z], [b.min.x, b.max.z], [b.max.x, b.max.z]]) { xs.push(x + (bx * c + bz * s) * sc); zs.push(z + (-bx * s + bz * c) * sc); }
          const pole = /^(Tree_|Lights_|StreetLamp|Lamp_Court|RoadSign|Sign_)/.test(n); const cx = pole ? x : (Math.min(...xs) + Math.max(...xs)) / 2, cz = pole ? z : (Math.min(...zs) + Math.max(...zs)) / 2, hx = pole ? 0.3 : (Math.max(...xs) - Math.min(...xs)) / 2, hz = pole ? 0.3 : (Math.max(...zs) - Math.min(...zs)) / 2; items.push({ n, i, x0: cx - hx, x1: cx + hx, z0: cz - hz, z1: cz + hz }); });
        const G = new Map(); for (const it of items) { const k = Math.floor(it.x0 / 8) + ',' + Math.floor(it.z0 / 8); (G.get(k) || G.set(k, []).get(k)).push(it); }
        const hits = []; for (const a2 of items) { const gx = Math.floor(a2.x0 / 8), gz = Math.floor(a2.z0 / 8); for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) for (const b2 of G.get((gx + dx) + ',' + (gz + dz)) || []) { if (b2.i <= a2.i) continue; const ox = Math.min(a2.x1, b2.x1) - Math.max(a2.x0, b2.x0), oz = Math.min(a2.z1, b2.z1) - Math.max(a2.z0, b2.z0); if (ox > 0.08 && oz > 0.08) hits.push([a2.n, b2.n, ((a2.x0 + a2.x1) / 2).toFixed(1), ((a2.z0 + a2.z1) / 2).toFixed(1)]); } }
        const pair = {}; for (const h of hits) { const k = [h[0].replace(/_[A-Z0-9]+(_\d)?$/, ''), h[1].replace(/_[A-Z0-9]+(_\d)?$/, '')].sort().join(' + '); pair[k] = (pair[k] || 0) + 1; }
        console.log('OVL props=' + items.length + ' overlaps=' + hits.length); for (const [k, v] of Object.entries(pair).sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log('OVLP ' + v + ' ' + k); console.log('OVLX ' + JSON.stringify(hits.slice(0, 12)));
      } else if (auto === 'doors') { // each door: walking straight out of it, do you reach the road within 9 m (sidewalk side) ?
        const onRoad = (x, z) => { for (let k = 0; k <= N; k++) { if (Math.abs(x - lineX(k)) < ROAD / 2) return true; if (Math.abs(z - lineX(k)) < ROAD / 2) return true; } return false; };
        const bad = []; let n = 0; for (const d of doors) { if (Math.abs(d.x) > HALF || Math.abs(d.z) > HALF || d.unit || d.village) continue; n++; let ok = false, dist = 0; for (let s = 0.5; s <= 9; s += 0.5) if (onRoad(d.x + d.out[0] * s, d.z + d.out[1] * s)) { ok = true; dist = s; break; }
          if (!ok) bad.push([d.service || d.type, d.x.toFixed(1), d.z.toFixed(1), d.out.map(v => v.toFixed(1)).join(','), (d.bld && d.bld.nm) || '']); }
        console.log('DOORS total=' + n + ' notFacingRoad=' + bad.length); const by = {}; for (const b of bad) by[b[0]] = (by[b[0]] || 0) + 1; console.log('DOORBY ' + JSON.stringify(by)); for (let i = 0; i < Math.min(bad.length, 20); i += 5) console.log('DOORX ' + JSON.stringify(bad.slice(i, i + 5)));
      } else if (auto === 'intview') { // top view of one interior (no roof / no dark shell), then a low view from the entrance
        game.on = true; window.PENDING = (async () => { const k = Q.get('k') || 'hotelroom'; let d;
          if (k === 'hotelroom') d = hotelRoomDoor(doors.find(x => x.service === 'hotel')); else if (k === 'hopital') d = hospitalDoor(); else if (k === 'appart') d = doors.find(x => x.type === 'appart' && x.unit) || lobbyFor(doors.find(x => x.type === 'appart')); else if (['resto', 'epicerie', 'entrepot', 'jouets'].includes(k)) d = doors.find(x => x.type === k && !x.unit); else d = doors.find(x => x.service === k);
          for (let w = 0; !d && w < 60; w++) { await new Promise(r => setTimeout(r, 500)); d = doors.find(x => x.service === k || x.type === k); } if (!d) { console.log('NODOOR ' + k + ' ' + JSON.stringify([...new Set(doors.map(x => x.service || x.type))])); return; }
          d._viaLobby = true; await enterDoor(d); for (let i = 0; i < 15; i++) step(); for (const mx of mixers) mx.update(0.2); const r = inside.room; { const R = performance.getEntriesByType('resource').map(e => [e.name.replace(location.origin, ''), Math.round((e.encodedBodySize || 0) / 1e3), Math.round((e.decodedBodySize || 0) / 1e3)]).filter(e => e[2] > 300).sort((a, b) => b[2] - a[2]); let te = 0, td = 0; for (const e of performance.getEntriesByType('resource')) { te += e.encodedBodySize || 0; td += e.decodedBodySize || 0; } console.log('NET total enc=' + (te / 1e6).toFixed(0) + 'MB dec=' + (td / 1e6).toFixed(0) + 'MB n=' + performance.getEntriesByType('resource').length); for (let i = 0; i < Math.min(R.length, 40); i += 8) console.log('NETF ' + JSON.stringify(R.slice(i, i + 8))); } r.group.traverse(o => { if (o.isMesh && o.material && (o.material.side === THREE.BackSide || /ceil|roof/i.test(o.parent && o.parent.userData.name || ''))) o.visible = false; if (o.userData && /Ceiling|Lamp_Ceil/i.test(o.userData.name || '')) o.visible = false; });
          setFreeCam(true); scene.fog = null; const cx = r.ox + r.w / 2, cz = r.oz + r.d / 2;
          if (Q.get('cv')) { const v = Q.get('cv').split(',').map(Number); camera.position.set(r.ox + v[0], v[1], r.oz + v[2]); controls.target.set(r.ox + v[3], v[4], r.oz + v[5]); } else if (Q.get('low')) { camera.position.set(cx, 1.7, r.oz + r.d - 0.4); controls.target.set(cx, 1.2, r.oz + 1); } else { camera.position.set(cx, Math.max(r.w, r.d) * 1.25, cz + 0.01); controls.target.set(cx, 0, cz); }
          camera.far = 500; camera.updateProjectionMatrix(); controls.update(); console.log('ROOM ' + k + ' w=' + r.w + ' d=' + r.d); })();
      } else if (auto === 'svc2') {
        game.on = true; const out = {};
        window.PENDING = (async () => {
          const hd = doors.find(d => d.service === 'hotel'); out.hotelExists = !!hd; M.money = 500;
          await enterDoor(hd); player.pos.copy(inside.room.counter); lifeAction(); [...document.querySelectorAll('#menu button')].find(b => /Réserver 1 nuit/.test(b.textContent)).click(); out.booked = !!L.hotel; closeMenu();
          await enterDoor(hotelRoomDoor(hd)); out.inRoom = inside.door.type === 'hotelroom'; out.canSleep = !!homeRoom(); exitInterior(true);
          M.money = 0; L.bank = 0; out.bill = payBill(100) && L.bank === -100; out.billOverLimit = !payBill(450);
          L.earned = 0; J.job = null; L.interim = false;
          const c = { obj: makeObject('Car_1_A'), hp: 40, name: 'Test' }; let arrived = 0; callVehicle('PickUp_3', 'Dépanneuse', () => arrived++); for (let i = 0; i < 260; i++) step(); out.towArrived = arrived;
          L.fines = 400; step(); await new Promise(r => setTimeout(r, 1500)); out.arrested = !!L.prison && inside && inside.door.service === 'police'; out.finesAfter = L.fines;
          console.log('SVC2 ' + JSON.stringify(out));
        })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'vmp') {
        window.PENDING = (async () => { await loadVCat(); const cd = doors.find(d => d.service === 'concession'); M.money = 200000; L.permis = true; await enterDoor(cd); player.pos.copy(inside.room.counter); await dealerUI2(cd);
          const cards = document.querySelectorAll('.dcar').length; const b = document.querySelectorAll('.dcar button')[0]; b.click(); b.click(); await new Promise(r => setTimeout(r, 1500));
          const car = L.owned[L.owned.length - 1]; console.log('VMP ' + JSON.stringify({ cat: VCAT.length, cards, bought: car && car.name, electric: car && car.electric, wheels: car && (car.obj.userData.wheels || []).length, size: car && new THREE.Box3().setFromObject(car.obj).getSize(new THREE.Vector3()).toArray().map(v => +v.toFixed(1)) }));
          DSTATE.cat = 'race'; await dealerUI2(cd); })().catch(e => console.log('ERR ' + e.stack));
      } else if (auto === 'gasview') {
        const s = doors.find(d => d.service === 'station'); setFreeCam(true); camera.position.set(s.x + 20, 30, s.z + 55); controls.target.set(s.x - 9, 0, s.z + 5); controls.update(); console.log('GAS ' + ['GS_Pump_Modern_Double', 'T_anvil', 'CR_crate_onions', 'BB_billboard'].map(n => n + ':' + !!proto[n]).join(' '));
      } else if (auto === 'view') {
        const bx = blockC(+Q.get('i')), bz = blockC(+Q.get('j')); const o = (Q.get('o') || '0,30,40').split(',').map(Number); const tg = (Q.get('t') || '0,0,0').split(',').map(Number);
        setFreeCam(true); camera.position.set(bx + o[0], o[1], bz + o[2]); controls.target.set(bx + tg[0], tg[1], bz + tg[2]); controls.update();
      } else if (auto === 'gps') {
        game.on = true; startMission(M.givers[+(Q.get('g') || 1)]); for (let i = 0; i < 3; i++) step(); const g1 = gpsInfo(); keys.add('KeyW'); cam.yaw = Math.atan2(-(g1.x - player.pos.x), -(g1.z - player.pos.z)); for (let i = 0; i < 40; i++) step(); keys.clear(); const g2 = gpsInfo();
        togglePhone(true); phoneGo('carte'); window.MSTATE = { label: g1.label, d1: Math.round(g1.d), d2: Math.round(g2.d), rel: +g2.rel.toFixed(2), arr: g2.arr, strip: document.getElementById('gpsStrip').style.display, box: PH.gpsBox && PH.gpsBox.textContent.slice(0, 80), notifs: PH.notifs.length };
      } else if (auto === 'paid') {
        const c = parkedPlayerCars[0]; c.obj.position.set(blockC(6) + 26, SW + 0.24, blockC(6)); player.pos.copy(c.obj.position); player.pos.x += 2; step(); toggleCar(); step(); toggleCar(); M.money = 50;
        const st = { street: !!L.street }; GT.min += 30; step(); st.fines = L.fines; payStreet(1); st.paid = L.street && ticketUntil(L.street.car) > gameNow(); window.MSTATE = st;
      } else if (auto === 'night') {
        setFreeCam(true); const it = intersections.get('4,9'); camera.position.set(it.x + 34, 22, it.z + 40); controls.target.set(it.x, 0, it.z); controls.update(); player.pos.set(it.x + 30, SW, it.z + 30);
        for (let i = 0; i < 12; i++) step();
      } else if (auto === 'wall') {
        keys.add('KeyW'); keys.add('ShiftLeft'); cam.yaw = Math.PI / 2; for (let i = 0; i < 160; i++) step();
      } else { keys.add('KeyW'); keys.add('ShiftLeft'); cam.yaw = 0.5; for (let i = 0; i < 30; i++) step(); }
      keys.clear(); if (auto !== 'drive') for (let i = 0; i < 2; i++) step();
      window.GAMESTATE = { m: window.MSTATE, pos: player.pos.toArray().map(v => +v.toFixed(2)), inCar: !!player.inCar, speed: player.inCar ? +player.inCar.speed.toFixed(1) : 0 };
      console.log('GAME ' + JSON.stringify(window.GAMESTATE));
    }
    controls.enabled = false;
    const wait = () => { if (!skyReady) return setTimeout(wait, 200); if (window.PENDING && !window.PENDING_DONE) { window.PENDING.then(() => { window.PENDING_DONE = 1; }); return setTimeout(wait, 300); } setTimeout(() => { updateShadowCam(); if (!game.on || game.freeCam) controls.update(); cullT = 0; cullCity(1); if (useAO) composer.render(); else renderer.render(scene, camera); window.DONE = 1; }, 1500); };
    wait();
    return;
  }
  renderer.setAnimationLoop(frame);
}
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer && composer.setSize(innerWidth, innerHeight);
});
window.setPreset = setPreset;
window.toggleAO = () => { useAO = !useAO; return useAO; };
window.setQuality = (q) => { if (q === 'auto') { try { localStorage.setItem('cc_quality', 'auto'); } catch (e) {} banner('⚙️ Qualité automatique (au prochain lancement)', 1600); return; } applyQuality(q, false); };
{ const sel = document.getElementById('qualSel'); if (sel) sel.value = (() => { try { return localStorage.getItem('cc_quality') || 'auto'; } catch (e) { return 'auto'; } })(); }
main().catch(e => { console.error(e); say('Erreur : ' + e.message); });
