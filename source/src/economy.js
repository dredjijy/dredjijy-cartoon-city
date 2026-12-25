// =====================================================================
// Cartoon City — fondations économiques et industrielles (GDD §17)
// Données pures + fonctions d'entreprise. Aucune dépendance à three.js.
// Chaque entreprise a ses propres données (finances, stocks séparés matières / produits finis,
// production) : toutes les fonctions reçoivent l'entreprise concernée et ne touchent qu'à elle.
// =====================================================================

// ---- matières premières : récoltées / extraites par les joueurs (prix de base en $ par unité)
// Les prix des minerais reprennent ceux déjà utilisés par le métier de récolteur (PRICES du jeu).
export const RAW = {
  bois: { n: 'Bois brut', p: 5, src: 'Forêts' },
  pierre: { n: 'Pierre', p: 4, src: 'Carrière 1 (Pierre)' },
  sable: { n: 'Sable', p: 3, src: 'Carrière 2 (Sable)' },
  argile: { n: 'Argile', p: 3, src: 'Carrière 3 (Argile)' },
  fer: { n: 'Minerai de fer', p: 12, src: 'Carrières' },
  cuivre: { n: 'Minerai de cuivre', p: 10, src: 'Carrières' },
  argent: { n: 'Minerai d’argent', p: 18, src: 'Carrières' },
  or: { n: 'Minerai d’or', p: 30, src: 'Carrières' },
  tomate: { n: 'Tomates', p: 2, src: 'Valley Farm' },
  carotte: { n: 'Carottes', p: 2, src: 'Valley Farm' },
  mais: { n: 'Maïs', p: 2, src: 'Valley Farm' },
  pomme_de_terre: { n: 'Pommes de terre', p: 2, src: 'Valley Farm' },
  ble: { n: 'Blé', p: 2, src: 'Valley Farm' },
  fruits: { n: 'Fruits', p: 3, src: 'Valley Farm' },
  lait: { n: 'Lait', p: 3, src: 'Valley Farm' },
  citrouille: { n: 'Citrouilles', p: 2.5, src: 'Valley Farm' },
  chou: { n: 'Choux', p: 2, src: 'Valley Farm' },
  tournesol: { n: 'Tournesols', p: 2.2, src: 'Valley Farm' },
  laine: { n: 'Laine', p: 3, src: 'Valley Farm' },
  oeuf: { n: 'Œufs', p: 2.5, src: 'Valley Farm' },
};

// ---- les 8 usines joueurs et leurs 7 produits exacts (GDD §17.1). Recette = { matière: quantité } pour 1 unité.
export const FACTORIES = {
  agro: { n: 'Usine agroalimentaire', products: [
    ['conserve_tomate', 'Conserves de tomates', { tomate: 3, plaque_metal: 1 }],
    ['conserve_carotte', 'Conserves de carottes', { carotte: 3, plaque_metal: 1 }],
    ['conserve_mais', 'Conserves de maïs', { mais: 3, plaque_metal: 1 }],
    ['frites', 'Frites emballées', { pomme_de_terre: 3, emballage: 1 }],
    ['farine', 'Farine', { ble: 4 }],
    ['fromage', 'Fromage', { lait: 4 }],
    ['jus_fruits', 'Jus de fruits', { fruits: 4, bouteille: 1 }] ] },
  scierie: { n: 'Scierie', products: [
    ['planche', 'Planches', { bois: 2 }],
    ['poutre', 'Poutres', { bois: 3 }],
    ['bois_construction', 'Bois de construction', { bois: 3 }],
    ['palette', 'Palettes en bois', { planche: 3 }],
    ['panneau_bois', 'Panneaux de bois', { bois: 3 }],
    ['contreplaque', 'Contreplaqué', { planche: 3 }],
    ['cadre', 'Cadres de portes et fenêtres', { poutre: 1, verre: 1 }] ] },
  mobilier: { n: 'Usine de mobilier et d’aménagement', products: [
    ['table', 'Tables', { planche: 3, piece_meca: 1 }],
    ['chaise', 'Chaises', { planche: 2 }],
    ['armoire', 'Armoires', { panneau_bois: 4, piece_meca: 1 }],
    ['canape', 'Canapés', { bois_construction: 2, isolant: 2 }],
    ['fauteuil', 'Fauteuils', { bois_construction: 1, isolant: 1 }],
    ['lit', 'Lits', { planche: 3, isolant: 2 }],
    ['siege_voiture', 'Sièges de voiture', { barre_metal: 1, isolant: 2 }] ] },
  metal: { n: 'Usine métallurgique', products: [
    ['lingot_fer', 'Fer', { fer: 2 }],
    ['acier', 'Acier', { fer: 2, pierre: 1 }],
    ['plaque_metal', 'Plaques métalliques', { acier: 1 }],
    ['barre_metal', 'Barres métalliques', { acier: 1 }],
    ['piece_meca', 'Pièces mécaniques', { acier: 1, cuivre: 1 }],
    ['tuyau', 'Tuyaux métalliques', { acier: 2 }],
    ['structure', 'Structures métalliques', { barre_metal: 3 }] ] },
  construction: { n: 'Usine de matériaux de construction', products: [
    ['brique', 'Briques', { argile: 3 }],
    ['ciment', 'Ciment', { pierre: 2, argile: 1 }],
    ['beton', 'Béton', { ciment: 1, gravier: 2, sable: 1 }],
    ['gravier', 'Gravier', { pierre: 2 }],
    ['verre', 'Verre', { sable: 3 }],
    ['enrobe', 'Enrobé routier', { gravier: 2, petrole_raffine: 1 }],
    ['isolant', 'Matériaux isolants', { sable: 2, granule: 1 }] ] },
  chimie: { n: 'Usine chimique', products: [
    ['granule', 'Granulés plastiques', { petrole_raffine: 2 }],
    ['bouteille', 'Bouteilles plastiques', { granule: 1 }],
    ['contenant', 'Contenants plastiques', { granule: 2 }],
    ['emballage', 'Emballages', { granule: 1 }],
    ['nettoyage', 'Produits de nettoyage', { petrole_raffine: 1, contenant: 1 }],
    ['peinture', 'Peinture', { petrole_raffine: 1, contenant: 1 }],
    ['pneu', 'Pneumatiques', { granule: 3 }] ] },
  electronique: { n: 'Usine électronique', products: [
    ['telephone', 'Téléphones', { composant: 2, verre: 1, contenant: 1 }],
    ['ordinateur', 'Ordinateurs', { composant: 4, plaque_metal: 1 }],
    ['televiseur', 'Téléviseurs', { composant: 3, verre: 2 }],
    ['radio', 'Radios', { composant: 1, contenant: 1 }],
    ['gps', 'GPS', { composant: 2, contenant: 1 }],
    ['composant', 'Composants électroniques', { cuivre: 2, granule: 1 }],
    ['equip_auto', 'Équipements électroniques automobiles', { composant: 2, granule: 1 }] ] },
  automobile: { n: 'Usine automobile', products: [
    ['voiture', 'Voitures', { plaque_metal: 12, piece_meca: 8, pneu: 8, siege_voiture: 4, equip_auto: 2, verre: 4 }],
    ['utilitaire', 'Utilitaires', { plaque_metal: 16, piece_meca: 10, pneu: 8, siege_voiture: 4, equip_auto: 2, verre: 4 }],
    ['camionnette', 'Camionnettes', { plaque_metal: 14, piece_meca: 10, pneu: 8, siege_voiture: 4, equip_auto: 2, verre: 4 }],
    ['camion', 'Camions', { plaque_metal: 24, piece_meca: 16, pneu: 12, siege_voiture: 4, equip_auto: 2, verre: 6 }],
    ['tracteur_routier', 'Tracteurs routiers', { plaque_metal: 28, piece_meca: 20, pneu: 20, siege_voiture: 4, equip_auto: 2, verre: 6 }],
    ['bus', 'Bus', { plaque_metal: 32, piece_meca: 20, pneu: 12, siege_voiture: 40, equip_auto: 4, verre: 16 }],
    ['vehicule_service', 'Véhicules de service', { plaque_metal: 16, piece_meca: 10, pneu: 8, siege_voiture: 4, equip_auto: 4, verre: 4 }] ] },
};

// ---- grandes entreprises industrielles PNJ (GDD §17.2 : les 4 nommées, rien d'autre).
// Stocks et production numériques uniquement, aucune scène physique de vente ou de livraison.
export const PNJ_COMPANIES = {
  raffinerie: { n: 'Raffinerie', sells: { petrole_raffine: { n: 'Pétrole raffiné', p: 6 }, carburant: { n: 'Carburant', p: 2 } } },
  assemblage_auto: { n: 'Usine d’assemblage automobile', sells: { voiture: null, utilitaire: null, camion: null } },
  meubles_pnj: { n: 'Usine de fabrication de meubles et mobilier', sells: { table: null, chaise: null, armoire: null, lit: null } },
  centrale: { n: 'Centrale électrique', sells: { electricite: { n: 'Électricité (kWh)', p: 0.2 } } },
};

// ---- catalogue complet calculé : produit -> { n, factory, recipe, price, minutes }
// Prix = coût des matières x 1,35 + main-d'œuvre (0,10 $ par minute de jeu de fabrication), arrondi.
// Durée (minutes de jeu par unité) = 4 + 2 x unités de matière, puis allongée pour que le bénéfice ne dépasse pas 8 $ par minute de jeu (les produits très rentables sont beaucoup plus longs).
// Véhicules : recettes doublées (pièces plus difficiles à réunir).
export const PRODUCTS = {};
export const DEALER_PRICE = { voiture: 16000, utilitaire: 20000, camionnette: 18000, camion: 102500, tracteur_routier: 120000, bus: 140000, vehicule_service: 62500 };
const MARGIN = 1.35, LABOUR = 0.10, MAX_PROFIT_MIN = 8;
function basePrice(id) {
  if (RAW[id]) return RAW[id].p;
  if (PRODUCTS[id]) return PRODUCTS[id].price;
  for (const c of Object.values(PNJ_COMPANIES)) if (c.sells[id]) return c.sells[id].p;
  return null;
}
(function buildCatalogue() {
  const all = []; for (const [fk, f] of Object.entries(FACTORIES)) for (const [id, n, recipe] of f.products) all.push({ id, n, recipe, factory: fk });
  let left = all.slice(), guard = 0;
  while (left.length && guard++ < 20) left = left.filter(p => {
    let cost = 0, units = 0; for (const [m, q] of Object.entries(p.recipe)) { const b = basePrice(m); if (b === null) return true; cost += b * q; units += q; }
    const minutes = Math.min(360, 4 + 2 * Math.min(units, 40));
    PRODUCTS[p.id] = { n: p.n, factory: p.factory, recipe: p.recipe, minutes, price: Math.round((cost * MARGIN + minutes * LABOUR) * 100) / 100 };
    return false;
  });
  if (left.length) throw new Error('Recettes sans prix : ' + left.map(p => p.id).join(', '));
  // vehicles are sold at dealership prices (same ranges as the car dealership: car 6 000-26 000 $, truck 45 000-160 000 $, emergency 35 000-90 000 $)
  for (const [id, p] of Object.entries(DEALER_PRICE)) PRODUCTS[id].price = p;
  // balance: the more profitable a product, the longer it takes to make — profit capped at MAX_PROFIT_MIN $ per game minute
  for (const p of Object.values(PRODUCTS)) { let cost = 0; for (const [m, q] of Object.entries(p.recipe)) cost += basePrice(m) * q; p.minutes = Math.max(p.minutes, Math.round((p.price - cost) / MAX_PROFIT_MIN)); }
  for (const c of Object.values(PNJ_COMPANIES)) for (const id of Object.keys(c.sells)) if (!c.sells[id]) c.sells[id] = { n: PRODUCTS[id].n, p: PRODUCTS[id].price };
})();

export const itemName = (id) => (id === 'moteur' ? 'Moteurs' : null) || (RAW[id] && RAW[id].n) || (PRODUCTS[id] && PRODUCTS[id].n) || Object.values(PNJ_COMPANIES).map(c => c.sells[id] && c.sells[id].n).find(Boolean) || id;
export const itemPrice = basePrice;
export const isRaw = (id) => !!RAW[id];

// qui peut acheter / utiliser une matière (relie récolte -> usines)
export function usersOf(id) {
  const r = []; for (const [fk, f] of Object.entries(FACTORIES)) for (const [pid, , recipe] of f.products) if (recipe[id]) r.push({ factory: fk, product: pid });
  return r;
}

// ---- entreprises des joueurs : une seule par joueur (GDD §1)
export function newCompany(ownerId, name, factory) {
  if (!FACTORIES[factory] && factory !== 'livraison' && factory !== 'ferme') throw new Error('Type d’usine inconnu'); // 'livraison': delivery company, 'ferme': farm company (no factory, no products)
  return { ...(factory === 'ferme' ? { machines: FARM_POSTS } : {}),  id: 'co_' + ownerId, owner: ownerId, name, factory, rep: REP_START, cash: 0, stockRaw: {}, stockProd: {}, production: null, created: Date.now() };
}
export function createCompany(registry, ownerId, name, factory) {
  if (registry[ownerId]) throw new Error('Une seule entreprise par joueur');
  return registry[ownerId] = newCompany(ownerId, name, factory);
}
// ---- farm company (Dec 2026): what Valley Farm gives, sold wholesale. Prices per unit filled by the game (the prices of the farm stand); 4 posts of farm worker
export const FARM_POSTS = 4, FARM_GOODS = {};
export const companyProducts = (co) => FACTORIES[co.factory] ? FACTORIES[co.factory].products.map(([id]) => id) : [];
// stocks séparés : matières (tout ce qui entre dans une recette) / produits finis (ce que l'usine fabrique)
function stockOf(co, id) { return companyProducts(co).includes(id) ? co.stockProd : co.stockRaw; }
export function addStock(co, id, q) { const s = stockOf(co, id); s[id] = (s[id] || 0) + q; if (s[id] <= 0) delete s[id]; }
export function takeStock(co, id, q, from) { const s = from === 'prod' ? co.stockProd : from === 'raw' ? co.stockRaw : stockOf(co, id); if ((s[id] || 0) < q) return false; s[id] -= q; if (!s[id]) delete s[id]; return true; }
// a product of the same factory can be used as an input (acier -> plaques métalliques)
export function canMake(co, pid, n = 1) {
  if (!companyProducts(co).includes(pid)) return { ok: false, why: 'Produit non fabriqué par cette usine' };
  const own = companyProducts(co); const miss = {}; for (const [m, q] of Object.entries(PRODUCTS[pid].recipe)) { const have = (co.stockRaw[m] || 0) + (own.includes(m) ? co.stockProd[m] || 0 : 0); if (have < q * n) miss[m] = q * n - have; }
  return { ok: !Object.keys(miss).length, miss };
}

// ---- entreprises PNJ : stocks numériques qui se reconstituent seuls
export function initPnj(state) {
  for (const [k, c] of Object.entries(PNJ_COMPANIES)) if (!state[k]) { state[k] = { stock: {} }; for (const id of Object.keys(c.sells)) state[k].stock[id] = pnjCap(id); }
  return state;
}
const pnjCap = (id) => { const p = basePrice(id) || 1; return Math.max(5, Math.round(20000 / p)); };
export function pnjTick(state, gameMinutes) { // reconstitution : 1 % du stock maximum par heure de jeu
  for (const [k, c] of Object.entries(PNJ_COMPANIES)) { const s = state[k]; if (!s) continue; for (const id of Object.keys(c.sells)) { const cap = pnjCap(id); s.stock[id] = Math.min(cap, (s.stock[id] || 0) + cap * 0.01 * gameMinutes / 60); } }
}

// ---- auto-contrôle (utilisé par les tests)
export function selfCheck() {
  const err = [];
  if (Object.keys(FACTORIES).length !== 8) err.push('il faut 8 usines');
  const seen = new Set();
  for (const [k, f] of Object.entries(FACTORIES)) { if (f.products.length !== 7) err.push(k + ' : ' + f.products.length + ' produits'); for (const [id] of f.products) { if (seen.has(id)) err.push('doublon ' + id); seen.add(id); } }
  if (seen.size !== 56) err.push('produits : ' + seen.size);
  if (Object.keys(PNJ_COMPANIES).length !== 4) err.push('entreprises PNJ : ' + Object.keys(PNJ_COMPANIES).length);
  return err;
}

// =====================================================================
// Phase 3 — fabrication manuelle et programmée (GDD §18.1, §18.2)
// =====================================================================
// Employés : salaire par jour de jeu, formation 0..3 (chaque niveau = +15 % de vitesse de fabrication)
export const EMPLOYEE = { salaryPerDay: 60, trainCost: [300, 600, 1200], trainBonus: 0.15, maxLevel: 3 };
export const ROLES = { fabrication: 'Ouvrier de fabrication', chauffeur: 'Chauffeur' };
// ---- compétences des PNJ (validé déc. 2026, valeurs provisoires) : spécialité = un des 8 secteurs d'usine ou la conduite ; l'expérience vient du travail réel
export const SPECS = { conduite: 'Conduite' }; // + les 8 secteurs, d'après FACTORIES (voir plus bas)
export const XP_LEVELS = [ // seuil d'expérience, bonus de vitesse, salaire par jour de jeu
  { n: 'Débutant', xp: 0, bonus: 0, pay: 60 }, { n: 'Apprenti', xp: 600, bonus: 0.06, pay: 75 }, { n: 'Confirmé', xp: 1800, bonus: 0.15, pay: 90 },
  { n: 'Avancé', xp: 4000, bonus: 0.22, pay: 120 }, { n: 'Expert', xp: 7200, bonus: 0.30, pay: 150 }, { n: 'Maître', xp: 12000, bonus: 0.40, pay: 200 }];
export const xpLevel = (e) => { let i = 0; while (i < XP_LEVELS.length - 1 && (e.xp || 0) >= XP_LEVELS[i + 1].xp) i++; return i; };
export const empSpec = (co, e) => e.spec || (e.role === 'chauffeur' ? 'conduite' : co.factory); // employés recrutés avant ce système
export function matchOf(co, e, role) { const sp = empSpec(co, e); role = role || e.role; if (role === 'chauffeur') return sp === 'conduite' ? 1 : 0.6; if (sp === 'conduite') return 0.6; return sp === co.factory ? 1 : 0.75; }
export const empSpeed = (co, e, role) => matchOf(co, e, role) * (1 + XP_LEVELS[xpLevel(e)].bonus + (e.level || 0) * EMPLOYEE.trainBonus);
export const empPay = (e) => XP_LEVELS[xpLevel(e)].pay;
export function gainXp(co, e, minutes) { const before = xpLevel(e), m = matchOf(co, e); e.xp = (e.xp || 0) + minutes * m * m; const after = xpLevel(e); return after > before ? after : 0; }
// postes limités : 1 ouvrier par machine, 1 chauffeur par camion
export const MAX_MACHINES = 6;
export const machineCount = (co) => co.machines || 1;
export const extraMachinePrice = (co) => Math.round(FACTORY_PRICE[co.factory] * (1 + MACHINE_V[co.machine || 0].priceK) * 0.5 * Math.pow(2, machineCount(co) - 1));
export function buyMachine(co) { if (machineCount(co) >= MAX_MACHINES) return { ok: false, why: 'Usine pleine (' + MAX_MACHINES + ' machines)' }; const p = extraMachinePrice(co); if (co.cash < p) return { ok: false, why: 'Trésorerie insuffisante (' + p + ' $)' }; co.cash -= p; co.machines = machineCount(co) + 1; return { ok: true, cost: p }; }
export const workersOf = (co) => (co.employees || []).filter(e => e.role === 'fabrication').sort((a, b) => empSpeed(co, b) - empSpeed(co, a)).slice(0, machineCount(co));

// consomme les matières d'une série (stock matières d'abord, puis produits de la même usine utilisés comme matière)
function consume(co, pid, n) {
  const own = companyProducts(co);
  for (const [m, q] of Object.entries(PRODUCTS[pid].recipe)) {
    let need = q * n; const a = Math.min(need, co.stockRaw[m] || 0); if (a) { co.stockRaw[m] -= a; if (!co.stockRaw[m]) delete co.stockRaw[m]; need -= a; }
    if (need && own.includes(m)) { co.stockProd[m] -= need; if (!co.stockProd[m]) delete co.stockProd[m]; }
  }
}
export function speedOf(co) { // chaque machine occupée par un ouvrier ajoute sa vitesse (spécialité × expérience × formation) ; sans ouvrier, le joueur seul = 1 ; la version de la machine multiplie le rendement (§3)
  const w = workersOf(co); return (w.length ? w.reduce((a, e) => a + empSpeed(co, e), 0) : 1) * MACHINE_V[co.machine || 0].yield;
}
// §3 / §3.1 — machines numériques : 4 versions par type de machine (nom, meilleur rendement, prix plus élevé, consommation électrique plus élevée) ; aucun changement visuel dans le monde
// valeurs provisoires (P) : rendement, prix (multiple du prix de l'usine), consommation en kWh par jour de jeu
export const MACHINE_V = [
  { v: 'V1', n: 'Machine de base', yield: 1, priceK: 0, kwh: 40 },
  { v: 'V2', n: 'Machine améliorée', yield: 1.3, priceK: 0.8, kwh: 60 },
  { v: 'V3', n: 'Machine industrielle', yield: 1.7, priceK: 2, kwh: 90 },
  { v: 'V4', n: 'Machine haute performance', yield: 2.2, priceK: 5, kwh: 130 }];
export const MACHINE_TYPE = { agro: 'Ligne de transformation alimentaire', scierie: 'Scie industrielle', construction: 'Malaxeur à matériaux', chimie: 'Réacteur chimique', metal: 'Laminoir', mobilier: 'Atelier d’ébénisterie', electronique: 'Ligne d’assemblage électronique', automobile: 'Chaîne d’assemblage automobile' };
export const machinePrice = (co, lv) => Math.round(FACTORY_PRICE[co.factory] * MACHINE_V[lv].priceK);
export function upgradeMachine(co) { const lv = (co.machine || 0) + 1; if (lv > 3) return { ok: false, why: 'Machine déjà au maximum (V4)' }; const p = machinePrice(co, lv) * machineCount(co); if (co.cash < p) return { ok: false, why: 'Trésorerie insuffisante (' + p + ' $)' }; co.cash -= p; co.machine = lv; return { ok: true, cost: p }; }
// §2.4 — dépenses régulières de l'usine : électricité (selon la machine, au prix de la centrale PNJ) et eau ; valeurs provisoires (P)
export const WATER_PER_DAY = 10;
export function dailyCosts(co) { const elec = Math.round(MACHINE_V[co.machine || 0].kwh * machineCount(co) * 0.2 * 100) / 100; return { elec, eau: WATER_PER_DAY, total: elec + WATER_PER_DAY }; }
export function payDailyCosts(co, days) { const c = dailyCosts(co), due = Math.round(c.total * days * 100) / 100, paid = Math.min(due, Math.max(0, co.cash)); co.cash -= paid; co.spent = (co.spent || 0) + paid; return { paid, due, short: paid < due, ...c }; }
// §2.2 — grille tarifaire : le joueur fixe le prix de tous ses produits (bornes : 80 % à 120 % du prix du marché, §2.1), la grille validée est verrouillée jusqu'au lundi suivant
export const PRICE_MIN = 0.8, PRICE_MAX = 1.2;
export const isMonday = (day) => (day - 1) % 7 === 0; // jour 1 = lundi
export function gridOpen(co, day) { const g = co.grid; if (!g || !g.locked) return true; if (day >= g.until) { g.locked = false; return true; } return false; }
export function setGridPrice(co, id, price, day) { if (!gridOpen(co, day)) return { ok: false, why: 'Grille verrouillée jusqu’à lundi' }; const b = basePrice(id); co.grid = co.grid || { prices: {}, locked: false }; co.grid.prices[id] = Math.max(Math.round(b * PRICE_MIN * 100) / 100, Math.min(Math.round(b * PRICE_MAX * 100) / 100, Math.round(price * 100) / 100)); return { ok: true }; }
export function lockGrid(co, day) { if (!gridOpen(co, day)) return { ok: false, why: 'Grille déjà verrouillée' }; co.grid = co.grid || { prices: {}, locked: false }; for (const id of companyProducts(co)) if (co.grid.prices[id] == null) co.grid.prices[id] = basePrice(id); let next = day + 1; while (!isMonday(next)) next++; co.grid.locked = true; co.grid.until = next; return { ok: true, until: next }; }
export const salePrice = (co, id) => (co && co.grid && co.grid.prices[id] != null ? co.grid.prices[id] : itemPrice(id));
// lance une série : vérifie les matières, les retire, démarre le chrono (minutes de jeu)
export function startProduction(co, pid, n, auto = false) {
  if (co.production) return { ok: false, why: 'Une fabrication est déjà en cours' };
  const c = canMake(co, pid, n); if (!c.ok) return { ok: false, why: 'Matières insuffisantes', miss: c.miss };
  consume(co, pid, n);
  const total = PRODUCTS[pid].minutes * n / speedOf(co);
  co.production = { pid, n, total, left: total, auto };
  return { ok: true };
}
export const hasWorker = (co) => (co.employees || []).some(e => e.role === 'fabrication');
// programmation par le PNJ : produit + quantité par série + mode automatique
export function setAuto(co, pid, batch, on) {
  if (on && !hasWorker(co)) return { ok: false, why: 'Il faut un ouvrier de fabrication' };
  if (!companyProducts(co).includes(pid)) return { ok: false, why: 'Produit non fabriqué par cette usine' };
  co.auto = { pid, batch: Math.max(1, batch | 0), on: !!on }; return { ok: true };
}
// avance la fabrication de dm minutes de jeu ; renvoie les événements (série terminée, arrêt faute de matières)
export function tickProduction(co, dm) {
  const ev = [];
  let guard = 0;
  while (dm > 0 && guard++ < 1000) {
    const p = co.production;
    if (!p) {
      if (co.auto && co.auto.on && hasWorker(co)) { const r = startProduction(co, co.auto.pid, co.auto.batch, true); if (!r.ok) { co.auto.on = false; ev.push({ type: 'stop', pid: co.auto.pid, why: r.why }); break; } continue; }
      break;
    }
    const d = Math.min(dm, p.left); p.left -= d; dm -= d; for (const e of workersOf(co)) { const up = gainXp(co, e, d); if (up) ev.push({ type: 'levelup', e, lv: up }); }
    if (p.left <= 1e-6) { addStockProd(co, p.pid, p.n); co.production = null; co.made = (co.made || 0) + p.n; ev.push({ type: 'done', pid: p.pid, n: p.n, auto: p.auto }); }
  }
  return ev;
}
function addStockProd(co, id, n) { co.stockProd[id] = (co.stockProd[id] || 0) + n; }
// employés : embauche / formation / salaires (payés sur la trésorerie de l'entreprise)
export function hire(co, role, name, prof) { co.employees = co.employees || []; const e = { id: 'e' + Date.now().toString(36) + co.employees.length, name, role, level: 0, spec: prof ? prof.spec : null, xp: prof ? prof.xp : 0 }; co.employees.push(e); return e; }
export function fire(co, id) { co.employees = (co.employees || []).filter(e => e.id !== id); if (!hasWorker(co) && co.auto) co.auto.on = false; }
export function train(co, id) {
  const e = (co.employees || []).find(e => e.id === id); if (!e) return { ok: false, why: 'Employé introuvable' };
  if (e.level >= EMPLOYEE.maxLevel) return { ok: false, why: 'Formation maximale' };
  const cost = EMPLOYEE.trainCost[e.level]; if (co.cash < cost) return { ok: false, why: 'Trésorerie insuffisante (' + cost + ' $)' };
  co.cash -= cost; e.level++; return { ok: true, cost };
}
export function paySalaries(co, days) { // renvoie le montant payé ; si la trésorerie ne suffit pas, l'automatique s'arrête
  const n = (co.employees || []).length; if (!n) return { paid: 0 };
  const due = (co.employees || []).reduce((a, e) => a + empPay(e), 0) * days; const paid = Math.min(due, Math.max(0, co.cash)); co.cash -= paid;
  if (paid < due && co.auto) co.auto.on = false; return { paid, short: paid < due };
}

// =====================================================================
// Création d'entreprise : prix selon l'usine (les plus rentables coûtent plus cher)
// =====================================================================
export const FACTORY_PRICE = { agro: 1500, scierie: 1500, construction: 3000, chimie: 3000, metal: 3000, mobilier: 5000, electronique: 5000, automobile: 15000 };

// =====================================================================
// Phase 4 — commerce, ventes et commandes (GDD §17.3, §17.8.1, §17.11, §15.3 réputation)
// =====================================================================
// Achats : matières premières au marché (stock numérique), produits des grandes entreprises PNJ
export const BUY_MARKUP = 1.10, PNJ_MARKUP = 1.10; // majoration d'achat (marché et prix fort), déc. 2026 : à 1,25 la marge réelle n'était que de 6 % et la vente aux PNJ (×0,85) ou par contrat (×0,9) faisait perdre de l'argent ; à 1,10, transport compris, toutes les destinations restent rentables au prix du marché
const PNJ_FOR = { scierie: 'meubles_pnj', mobilier: 'meubles_pnj', construction: 'meubles_pnj', chimie: 'raffinerie', agro: 'raffinerie', metal: 'assemblage_auto', electronique: 'assemblage_auto', automobile: 'assemblage_auto' };
export function buyOffers() {
  const r = Object.entries(RAW).map(([id, x]) => ({ id, n: x.n, p: Math.round(x.p * BUY_MARKUP * 100) / 100, from: 'Marché des matières premières' }));
  for (const [k, c] of Object.entries(PNJ_COMPANIES)) for (const [id, s] of Object.entries(c.sells)) r.push({ id, n: s.n, p: s.p, from: c.n, pnj: k });
  // produits des autres usines : vendus au prix fort par la grande entreprise PNJ du secteur
  for (const [id, P] of Object.entries(PRODUCTS)) if (!r.some(o => o.id === id)) { const k = PNJ_FOR[P.factory]; r.push({ id, n: P.n, p: Math.round(P.price * PNJ_MARKUP * 100) / 100, from: PNJ_COMPANIES[k].n + ' (prix fort)', pnj: k, unlimited: true }); }
  return r;
}
export function buy(co, offer, n, pnjState) {
  const cost = Math.round(offer.p * n * 100) / 100; if (co.cash < cost) return { ok: false, why: 'Trésorerie insuffisante (' + cost + ' $)' };
  if (offer.pnj && !offer.unlimited) { const s = pnjState[offer.pnj]; if ((s.stock[offer.id] || 0) < n) return { ok: false, why: 'Stock insuffisant chez ' + offer.from }; s.stock[offer.id] -= n; }
  co.cash -= cost; co.stockRaw[offer.id] = (co.stockRaw[offer.id] || 0) + n; co.spent = (co.spent || 0) + cost; return { ok: true, cost };
}
// ---- coût de revient (déc. 2026) : matières au fournisseur le moins cher + transport (~2 %) ; une pièce que l'usine sait fabriquer
// coûte le moins cher entre l'acheter et la fabriquer elle-même (ses propres matières, et le temps machine en plus)
export const TRANSPORT_K = 0.02;
let CHEAP = null;
export const buyCost = (id) => { if (!CHEAP) { CHEAP = {}; for (const o of buyOffers()) if (CHEAP[o.id] == null || o.p < CHEAP[o.id]) CHEAP[o.id] = o.p; } const p = CHEAP[id] ?? basePrice(id) ?? 0; return Math.round(p * (1 + TRANSPORT_K) * 100) / 100; };
export function costPlan(co, pid, selfMake = true, depth = 0) { // { cost: matières + transport pour 1 unité, min: minutes de machine pour 1 unité (pièces faites sur place comprises) }
  const own = companyProducts(co), P = PRODUCTS[pid]; if (!P) return { cost: 0, min: 1 }; let cost = 0, min = P.minutes;
  for (const [m, q] of Object.entries(P.recipe)) { const b = buyCost(m);
    if (selfMake && own.includes(m) && depth < 4) { const s = costPlan(co, m, true, depth + 1); if (s.cost < b) { cost += q * s.cost; min += q * s.min; continue; } }
    cost += q * b; }
  return { cost: Math.round(cost * 100) / 100, min };
}
export const makeBetter = (co, id) => companyProducts(co).includes(id) && costPlan(co, id).cost < buyCost(id); // fabriquer la pièce revient moins cher que l'acheter
// Ventes : destinations prévues par le GDD, prix selon la destination ; les magasins ont une demande limitée par jour
export const DEST = {
  magasins: { n: 'Magasins de la ville', k: 1.0, daily: 1 },
  usines: { n: 'Autres usines', k: 0.95, daily: 2 },
  pnj: { n: 'Grandes entreprises PNJ', k: 0.85, daily: 3 },
};
export const shopDemand = (id, dest = 'magasins') => Math.max(2, Math.round(3000 / (itemPrice(id) || 1))) * ((DEST[dest] && DEST[dest].daily) || 1); // chaque acheteur a sa demande par jour (les usines 2x, les grandes entreprises 3x les magasins)
export const demandLeft = (co, id, dest, day) => { const q = co.sold && co.sold.day === day ? ((co.sold[dest] || (dest === 'magasins' ? co.sold.q : {}))[id] || 0) : 0; return Math.max(0, shopDemand(id, dest) - q); };
export const destPrice = (co, id, dest) => Math.round(salePrice(co, id) * DEST[dest].k * 100) / 100;
export function marginOf(co, id, dest, selfMake = true) { const cost = costPlan(co, id, selfMake).cost, price = destPrice(co, id, dest); return { cost, price, gain: Math.round((price - cost) * 100) / 100, pct: cost ? (price - cost) / cost * 100 : 100 }; }
export function sell(co, id, n, dest, day) {
  if ((co.stockProd[id] || 0) < n) return { ok: false, why: 'Stock insuffisant' };
  const D = DEST[dest]; if (!D) return { ok: false, why: 'Destination inconnue' };
  { co.sold = co.sold && co.sold.day === day ? co.sold : { day, q: {} }; const T = dest === 'magasins' ? co.sold.q : (co.sold[dest] = co.sold[dest] || {}); const left = shopDemand(id, dest) - (T[id] || 0); if (left < n) return { ok: false, why: D.n + ' : n’achètent plus que ' + Math.max(0, left) + ' aujourd’hui' }; T[id] = (T[id] || 0) + n; }
  const gain = Math.round(salePrice(co, id) * D.k * n * 100) / 100; co.stockProd[id] -= n; if (!co.stockProd[id]) delete co.stockProd[id];
  co.cash += gain; co.revenue = (co.revenue || 0) + gain; return { ok: true, gain };
}
// Commandes PNJ : client, produit, quantité, montant, délai, destination. Accepter / refuser / abandonner. Réputation 0 à 3.
const CLIENTS = {
  agro: ['Restaurant de la ville', 'Supermarché', 'Café / Bar', 'Hôtel'],
  scierie: ['Usine de mobilier', 'Chantier de la ville', 'Entrepôt logistique'],
  mobilier: ['Magasin de meubles', 'Hôtel', 'Usine d’assemblage automobile'],
  metal: ['Usine d’assemblage automobile', 'Chantier de la ville', 'Garage'],
  construction: ['Chantier de la ville', 'Mairie (travaux publics)', 'Agence immobilière'],
  chimie: ['Supermarché', 'Station-service', 'Garage'],
  electronique: ['Supermarché', 'Bureaux', 'Concession auto'],
  automobile: ['Concession auto', 'Agence de taxis', 'Dépôt de livraison', 'Mairie (véhicules de service)'],
  ferme: ['Supermarché', 'Restaurant de la ville', 'Café / Bar', 'Hôtel', 'Usine agroalimentaire', 'Usine agroalimentaire'],
};
export const REP_MAX = 3;
// réputation de l'usine : une nouvelle entreprise démarre à 2 ; si elle tombe sous le seuil (1), le joueur perd son usine
export const REP_START = 2, REP_MIN = 1;
export const repLost = (co) => (co.rep ?? REP_START) < REP_MIN;
const repDown = (co) => { co.rep = Math.max(0, (co.rep ?? REP_START) - 1); };
let ORDER_SEQ = 0;
function farmOrder(co, nowMin, rnd) { // wholesale order of a shop or a factory: 25 to 45 % above the price of the farm stand (+5 % per star), 1 to 3 game days to deliver
  const ids = Object.keys(FARM_GOODS), pid = ids[Math.floor(rnd() * ids.length)], C = CLIENTS.ferme, client = C[Math.floor(rnd() * C.length)], big = client === 'Usine agroalimentaire';
  const qty = 10 * (big ? 6 + Math.floor(rnd() * 15) : 2 + Math.floor(rnd() * 7)), amount = Math.round(FARM_GOODS[pid] * qty * (1.25 + rnd() * 0.2 + (co.rep ?? REP_START) * 0.05));
  return { id: 'o' + nowMin.toString(36) + '_' + (++ORDER_SEQ) + Math.floor(rnd() * 1e6).toString(36), client, pid, qty, amount, deadline: nowMin + Math.round(1440 + rnd() * 1440 + qty * 6), dest: client, state: 'offre' };
}
export function newOrder(co, nowMin, rnd = Math.random) {
  if (co.factory === 'ferme') return farmOrder(co, nowMin, rnd);
  const pids = companyProducts(co), pid = pids[Math.floor(rnd() * pids.length)], P = PRODUCTS[pid];
  const big = P.price > 5000; const qty = big ? 1 + Math.floor(rnd() * 2) : Math.max(5, Math.round((20 + rnd() * 180) * 30 / Math.max(10, P.price)));
  const rep = co.rep ?? REP_START, amount = Math.round(P.price * qty * (1.15 + rnd() * 0.25 + rep * 0.05));
  const deadline = nowMin + Math.round(P.minutes * qty * 1.6 + 240 + rnd() * 600);
  const cl = CLIENTS[co.factory]; const client = cl[Math.floor(rnd() * cl.length)];
  return { id: 'o' + nowMin.toString(36) + '_' + (++ORDER_SEQ) + Math.floor(rnd() * 1e6).toString(36), client, pid, qty, amount, deadline, dest: client, state: 'offre' };
}
export const AD_EXTRA_OFFERS = 3;
export function refreshOrders(co, nowMin, rnd = Math.random) { // garde jusqu'à 4 offres ; les commandes acceptées dépassées échouent
  co.orders = co.orders || []; const ev = [];
  for (const o of co.orders) if (o.state === 'acceptée' && nowMin > o.deadline) { o.state = 'échouée'; repDown(co); ev.push({ type: 'fail', o }); }
  co.orders = co.orders.filter(o => !(o.state === 'offre' && nowMin > o.deadline - 120));
  const cap = 4 + ((co.adUntil || 0) > nowMin ? AD_EXTRA_OFFERS : 0); // une campagne de publicité en cours amène plus de demandes
  while (co.orders.filter(o => o.state === 'offre').length < cap) co.orders.push(newOrder(co, nowMin, rnd));
  const done = co.orders.filter(o => ['livrée', 'échouée', 'refusée', 'abandonnée'].includes(o.state)); if (done.length > 12) co.orders = co.orders.filter(o => !done.slice(0, done.length - 12).includes(o));
  return ev;
}
export function orderAction(co, id, act) {
  const o = (co.orders || []).find(o => o.id === id); if (!o) return { ok: false, why: 'Commande introuvable' };
  if (act === 'accept' && o.state === 'offre') { o.state = 'acceptée'; return { ok: true }; }
  if (act === 'refuse' && o.state === 'offre') { o.state = 'refusée'; return { ok: true }; }
  if (act === 'abandon' && o.state === 'acceptée') { o.state = 'abandonnée'; repDown(co); return { ok: true, lost: repLost(co) }; }
  return { ok: false, why: 'Action impossible' };
}
// livraison réussie (les modes de livraison arrivent en phase 5) : stock retiré, paiement, réputation +1
export function completeOrder(co, id, nowMin) {
  const o = (co.orders || []).find(o => o.id === id); if (!o || o.state !== 'acceptée') return { ok: false, why: 'Commande non acceptée' };
  if (nowMin > o.deadline) return { ok: false, why: 'Délai dépassé' };
  if ((co.stockProd[o.pid] || 0) < o.qty) return { ok: false, why: 'Stock insuffisant : ' + (co.stockProd[o.pid] || 0) + ' / ' + o.qty };
  co.stockProd[o.pid] -= o.qty; if (!co.stockProd[o.pid]) delete co.stockProd[o.pid];
  co.cash += o.amount; co.revenue = (co.revenue || 0) + o.amount; co.ordersRevenue = (co.ordersRevenue || 0) + o.amount; o.state = 'livrée'; co.rep = Math.min(REP_MAX, (co.rep ?? REP_START) + 1);
  return { ok: true, amount: o.amount };
}

// retire l'usine au joueur (réputation sous le seuil) : l'entreprise et ses stocks sont supprimés
export function loseCompany(registry, ownerId) { const co = registry[ownerId]; if (!co) return null; delete registry[ownerId]; return co; }

// =====================================================================
// Phase 5 — transport et livraisons (GDD §18.3, §18.4) : 3 modes, capacité réelle des véhicules, plusieurs voyages
// =====================================================================
export const MODES = { self: 'Livrer soi-même', npc: 'Livraison par mon chauffeur PNJ', ext: 'Entreprise extérieure' };
export const EXT_FEE = 0.10;                       // l'entreprise extérieure prend 10 % du montant
export const SLOT_UNITS = 10;                      // une case de coffre = une pile de 10 unités
export const unitsPerItem = (pid) => (PRODUCTS[pid] && PRODUCTS[pid].factory === 'automobile') ? SLOT_UNITS * 10 : 1; // un véhicule fabriqué occupe 10 cases
export const capacityFor = (pid, slots) => Math.max(1, Math.floor(slots * SLOT_UNITS / unitsPerItem(pid)));
export const hasDriver = (co) => (co.employees || []).some(e => e.role === 'chauffeur');
export const driversOf = (co, trucks) => (co.employees || []).filter(e => e.role === 'chauffeur').sort((a, b) => empSpeed(co, b) - empSpeed(co, a)).slice(0, trucks);
// prépare la livraison d'une commande acceptée : le stock est réservé (retiré) au départ de chaque chargement
export function startDelivery(co, id, mode, opt = {}) {
  const o = (co.orders || []).find(o => o.id === id); if (!o || o.state !== 'acceptée') return { ok: false, why: 'Commande non acceptée' };
  if (o.mode) return { ok: false, why: 'Livraison déjà en cours (' + MODES[o.mode] + ')' };
  if (mode === 'npc' && !hasDriver(co)) return { ok: false, why: 'Recrute un chauffeur (onglet Employés)' };
  if (mode === 'npc' && opt.strike) return { ok: false, why: 'Grève des transports : livraison PNJ indisponible' };
  o.delivered = o.delivered || 0; o.loaded = 0; o.mode = mode; o.cap = capacityFor(o.pid, opt.slots || 20); o.trip = opt.tripMin || 30;
  if (mode !== 'self') { o.t = 0; o.ext = mode === 'ext' ? (opt.wait ?? 60) : 0; }
  return { ok: true, cap: o.cap, trips: Math.ceil((o.qty - o.delivered) / o.cap) };
}
// chargement au départ (mode soi-même) : prend au plus la capacité, dans la limite du stock et du reste à livrer
export function loadCargo(co, id) {
  const o = (co.orders || []).find(o => o.id === id); if (!o || o.mode !== 'self') return { ok: false, why: 'Pas de livraison soi-même' };
  if (o.loaded) return { ok: false, why: 'Déjà chargé : ' + o.loaded };
  const n = Math.min(o.cap, o.qty - o.delivered, co.stockProd[o.pid] || 0); if (n <= 0) return { ok: false, why: 'Stock insuffisant' };
  co.stockProd[o.pid] -= n; if (!co.stockProd[o.pid]) delete co.stockProd[o.pid]; o.loaded = n; return { ok: true, n };
}
// déchargement à destination : ajoute la quantité livrée ; la commande n'est validée que quand tout est livré
export function unloadCargo(co, id, nowMin) {
  const o = (co.orders || []).find(o => o.id === id); if (!o || !o.loaded) return { ok: false, why: 'Rien à décharger' };
  o.delivered += o.loaded; const n = o.loaded; o.loaded = 0;
  if (o.delivered >= o.qty) return finishOrder(co, o, nowMin, 0);
  return { ok: true, n, left: o.qty - o.delivered };
}
function finishOrder(co, o, nowMin, fee) {
  if (nowMin > o.deadline) return { ok: false, why: 'Délai dépassé' };
  const pay = Math.round(o.amount * (1 - fee)); co.cash += pay; co.revenue = (co.revenue || 0) + pay; co.ordersRevenue = (co.ordersRevenue || 0) + pay;
  o.state = 'livrée'; o.mode = null; co.rep = Math.min(REP_MAX, (co.rep ?? REP_START) + 1); return { ok: true, done: true, amount: pay };
}
// modes automatiques (chauffeur PNJ / entreprise extérieure) : allers-retours calculés selon la distance, plusieurs voyages si nécessaire
export function tickDeliveries(co, dm, nowMin, trucks = 1) {
  const ev = [], drv = driversOf(co, trucks); let di = 0;
  for (const o of co.orders || []) {
    if (o.state !== 'acceptée' || !o.mode || o.mode === 'self') continue;
    let d = dm, sp = 1; if (o.mode === 'npc') { const e = drv[di++]; if (!e) { if (!o.waitDrv) ev.push({ type: 'nodriver', o }); o.waitDrv = 1; continue; } o.waitDrv = 0; sp = empSpeed(co, e); const up = gainXp(co, e, dm); if (up) ev.push({ type: 'levelup', e, lv: up }); d = dm * sp; } // un chauffeur et un camion par livraison ; le chauffeur accélère ou ralentit le trajet if (o.ext > 0) { const w = Math.min(o.ext, d); o.ext -= w; d -= w; if (o.ext <= 0) ev.push({ type: 'ext-accept', o }); }
    if (o.mode === 'ext' && o.ext > 0) { const w = Math.min(o.ext, d); o.ext -= w; d -= w; if (o.ext <= 0) ev.push({ type: 'ext-accept', o }); if (d <= 0) continue; } // le transporteur extérieur met du temps à prendre la livraison
    let guard = 0;
    while (d > 0 && o.state === 'acceptée' && guard++ < 200) {
      if (!o.loaded) { const n = Math.min(o.cap, o.qty - o.delivered, co.stockProd[o.pid] || 0); if (n <= 0) { if (!o.waitStock) ev.push({ type: 'nostock', o }); o.waitStock = 1; break; } o.waitStock = 0; co.stockProd[o.pid] -= n; if (!co.stockProd[o.pid]) delete co.stockProd[o.pid]; o.loaded = n; o.t = o.trip; }
      const s = Math.min(o.t, d); o.t -= s; d -= s;
      if (o.t <= 0) { o.delivered += o.loaded; o.loaded = 0; ev.push({ type: 'trip', o }); if (o.delivered >= o.qty) { const r = finishOrder(co, o, nowMin, o.mode === 'ext' ? EXT_FEE : 0); ev.push({ type: r.ok ? 'done' : 'late', o, r }); break; } o.t = o.trip; d -= Math.min(d, o.trip); /* retour à l'usine */ }
    }
  }
  return ev;
}

// =====================================================================
// Phase 6 — entrepôts et stockage (GDD §20)
// =====================================================================
export const PILE = 10; // une pile = 10 unités d'une même ressource ; un emplacement contient une pile
export const WAREHOUSE = {
  petit: { n: 'Petit entrepôt', parking: 4, zones: 2, buy: 15000, rentMonth: 900 },
  grand: { n: 'Grand entrepôt', parking: 6, zones: 4, buy: 28000, rentMonth: 1600 },
};
export const WH_START_SLOTS = 10, WH_EXTRA_STEP = 5;                      // 10 emplacements au départ, +5 par achat
export const whExtraPrice = (bought) => 1000 * Math.pow(2, bought);       // chaque lot de 5 coûte le double du précédent
export const WH_TAX_MONTH = 0.01;                                          // propriétaire : taxe de 1 % de la valeur par mois
export const COMPTOIR = { slots: 5, rentMonth: 120, zones: 8 };            // comptoir général : 5 emplacements fixes, peu cher
export const MONTH_DAYS = 30;
export const newStore = (slots) => ({ slots, items: {} });
export const usedSlots = (st) => Object.values(st.items).reduce((a, q) => a + Math.ceil(q / PILE), 0);
export const freeFor = (st, id) => { const cur = st.items[id] || 0, room = (st.slots - usedSlots(st)) * PILE + (Math.ceil(cur / PILE) * PILE - cur); return Math.max(0, room); };
export function storeIn(st, id, q) { const n = Math.min(q, freeFor(st, id)); if (n > 0) st.items[id] = (st.items[id] || 0) + n; return n; }
export function takeFrom(st, id, q) { const n = Math.min(q, st.items[id] || 0); if (n > 0) { st.items[id] -= n; if (!st.items[id]) delete st.items[id]; } return n; }
// dépôts spécialisés : un dépôt forestier n'accepte que le bois, une carrière que les minerais/pierres (GDD §20.7.1)
export const DEPOT_ACCEPT = { foret: ['bois'], carriere: ['pierre', 'sable', 'argile', 'fer', 'cuivre', 'argent', 'or'], ferme: ['tomate', 'carotte', 'pomme_de_terre', 'mais', 'ble', 'fruits', 'lait', 'citrouille', 'chou', 'tournesol', 'laine', 'oeuf'] }; // Valley Farm depot: its crops, and the wool, milk and eggs of its pens
export const depotAccepts = (kind, id) => !DEPOT_ACCEPT[kind] || DEPOT_ACCEPT[kind].includes(id);

// zones de livraison : une zone par véhicule ; si tout est occupé, on attend qu'une zone se libère (GDD §20.5)
export function makeZones(n) { return Array.from({ length: n }, (_, i) => ({ i, by: null, until: 0 })); }
export function claimZone(zones, who, nowS, dur) { if (zones.some(z => z.by === who)) return zones.find(z => z.by === who); const z = zones.find(z => !z.by || z.until <= nowS); if (!z) return null; z.by = who; z.until = nowS + dur; return z; }
export function releaseZones(zones, nowS) { const freed = []; for (const z of zones) if (z.by && z.until <= nowS) { freed.push(z.by); z.by = null; } return freed; }
export const zonesFree = (zones, nowS) => zones.filter(z => !z.by || z.until <= nowS).length;

// =====================================================================
// Phase 7 — missions de ressources au comptoir général (GDD §20.7.1, §20.8)
// =====================================================================
// each kind of goods goes to places that use it (was: any goods to any place, and « Entrepôt logistique » was the depot the player loads at)
export const RES_MISSION_DEST = { bois: ['Usine de mobilier', 'Chantier de la ville'], pierre: ['Chantier de la ville'], sable: ['Chantier de la ville'], argile: ['Chantier de la ville'], fer: ['Usine d’assemblage automobile'], cuivre: ['Usine d’assemblage automobile'], argent: ['Usine d’assemblage automobile'], or: ['Usine d’assemblage automobile'], food: ['Supermarché', 'Restaurant de la ville'] };
export function newResMission(nowMin, rnd = Math.random) {
  if (rnd() < 0.25) { const total = 60; return { id: 'r' + nowMin.toString(36) + Math.floor(rnd() * 1e6).toString(36), res: 'moteur', total, taken: 0, delivered: 0, load: 0, dest: 'Garage', pay: Math.round(total * 18 * (0.8 + rnd() * 0.3) + 80), deadline: nowMin + 600 + total * 4 }; } // §9.1 : approvisionnement des garages (ex. 60 moteurs de l'entrepôt fournisseur au garage)
  const ids = Object.keys(RAW), res = ids[Math.floor(rnd() * ids.length)], total = 10 * Math.round(6 + rnd() * 30); // 60 à 360 unités
  const D = RES_MISSION_DEST[res] || RES_MISSION_DEST.food, dest = D[Math.floor(rnd() * D.length)];
  const pay = Math.round(total * RAW[res].p * (0.5 + rnd() * 0.3) + 80);
  return { id: 'r' + nowMin.toString(36) + Math.floor(rnd() * 1e6).toString(36), res, total, taken: 0, delivered: 0, load: 0, dest, pay, deadline: nowMin + 600 + Math.round(total * 4) };
}
// chargement au comptoir : selon la capacité disponible du véhicule, déduit du reste à prendre
export function resLoad(m, capacity) { if (m.load) return { ok: false, why: 'Déjà chargé : ' + m.load }; const n = Math.min(capacity, m.total - m.taken); if (n <= 0) return { ok: false, why: 'Tout a déjà été chargé' }; m.taken += n; m.load = n; return { ok: true, n }; }
// déchargement à destination ; mission validée uniquement quand toute la quantité est livrée
export function resUnload(m, nowMin) { if (!m.load) return { ok: false, why: 'Rien à décharger' }; m.delivered += m.load; const n = m.load; m.load = 0; if (m.delivered >= m.total) return nowMin > m.deadline ? { ok: false, done: true, late: true } : { ok: true, done: true, pay: m.pay }; return { ok: true, n, left: m.total - m.delivered }; }
// groupe : répartit les quantités selon la capacité de chaque véhicule participant (le reste revient au suivant)
export function splitByCapacity(total, capacities) { const out = []; let left = total; for (const c of capacities) { const n = Math.min(c, left); out.push(n); left -= n; } return { parts: out, left }; }

for (const [k, f] of Object.entries(FACTORIES)) SPECS[k] = f.n.replace(/^Usine /, '').replace(/^\w/, c => c.toUpperCase());
SPECS.ferme = 'Agriculture';
