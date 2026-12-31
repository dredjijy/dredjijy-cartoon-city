// IDENTITY CARD (31 Dec 2026): name, sex, town where the character began, trade, place in society (from beggar to celebrity, according to the money and to what he owns) and police record.
// It is always in the bag and takes no room. It is looked at, shown (a small card stays in the corner, X puts it away) and it follows the player in his save: L.idc = { v: town, c: { p: offences still counted, n: all of them, t: time of the last one, w: wanted, h: [[time, what]] } }
export const SEUIL = 3, PRIX = 150; // offences from which the police looks for the player ; price to clear one at the police station
// name (man, woman), wealth needed, possessions needed (homes, vehicles, lands, company, warehouses)
export const STATUTS = [['Mendiant', 'Mendiante', 0, 0], ['Fauché', 'Fauchée', 100, 0], ['Débrouillard', 'Débrouillarde', 2000, 0], ['Travailleur', 'Travailleuse', 8000, 0], ['Classe moyenne', 'Classe moyenne', 30000, 1], ['Aisé', 'Aisée', 100000, 2], ['Riche', 'Riche', 400000, 4], ['Millionnaire', 'Millionnaire', 1000000, 6], ['Célébrité', 'Célébrité', 3000000, 10]];
export function makeIdentite(X) {
  const { max, floor, round } = Math, $ = (id) => document.getElementById(id), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x != null) e.textContent = x; return e; }, btn = (c, t, fn) => { const b = el('button', c, t); b.type = 'button'; b.onclick = fn; return b; }, n$ = (v) => round(v).toLocaleString('fr-FR');
  const S = { out: false, last: -1, t: 0 };
  function data() { const L = X.L, d = L.idc || (L.idc = {}); if (!X.CITY_NAME[d.v]) d.v = 'centre'; if (!d.c) d.c = { p: 0, n: 0, t: 0, w: 0, h: [] }; return d; }
  const rec = () => data().c, wanted = () => !!rec().w, fem = () => (X.CHAR || {}).sex === 'f', word = (m, f) => (fem() ? f : m);

  // ================================================================ place in society
  function worth() { const L = X.L, co = X.myCompany(), own = (L.props || []).filter((p) => p.own && !((X.doors[p.uid] || {}).of || {}).plot), veh = (L.owned || []).filter((c) => !(c.co && c.co.mode === 'rent')), land = Object.values(L.land || {}).filter((e) => e && e.p), wh = Object.values(L.wh || {}).filter((w) => w && w.mode === 'buy'); let m = X.M.money + L.bank; if (co) m += max(0, co.cash || 0); for (const p of own) m += p.paid || 0; for (const c of veh) try { m += X.sellPrice(c); } catch (e) {} for (const e of land) m += e.p + (e.b || 0); /* the homes of a land are counted with it */ for (const l of L.loans || []) if (!l.done) try { m -= X.loanLeft(l); } catch (e) {}
    return { m: max(0, m), n: own.length + veh.length + land.length + wh.length + (co ? 1 : 0) }; }
  const rankOf = (w) => { let k = 0; STATUTS.forEach((s, i) => { if (w.m >= s[2] && w.n >= s[3]) k = i; }); return k; }, rank = () => rankOf(worth()), title = (k, f) => STATUTS[k][f ? 1 : 0];
  function job() { const co = X.myCompany(), j = X.J.job && X.JOBS[X.J.job]; return j ? j.label : co ? word('Chef d’entreprise', 'Cheffe d’entreprise') : 'Sans métier'; }
  function number() { const d = data(); if (X.CPT.P.code) return X.CPT.P.code; if (!d.no) d.no = Array.from({ length: 8 }, (_, i) => (i === 4 ? '-' : '') + 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[floor(Math.random() * 31)]).join(''); return d.no; }
  const info = () => { const c = rec(), C = X.CHAR || {}; return { n: X.playerName() || 'Joueur', f: fem() ? 1 : 0, v: data().v, j: job(), co: (X.myCompany() || {}).name || '', s: rank(), p: c.p, w: c.w ? 1 : 0, vx: X.VIR.cur() ? (X.VIR.vaccinated() ? 1 : 0) : null, no: number(), k: C.model || '', col: C.colors || {} }; };

  // ================================================================ the card itself (mine, or the one a friend shows)
  const recTxt = (i) => (i.w ? (i.f ? 'Recherchée' : 'Recherché') : i.p ? (i.f ? 'Voleuse' : 'Voleur') + ', ' + i.p + (i.p > 1 ? ' délits' : ' délit') : 'Vierge');
  function photo(i) { const im = el('img'); im.alt = ''; try { im.src = X.charThumb(i.k, i.col, 256); } catch (e) { try { im.src = JSON.parse(localStorage.getItem('cc_me'))[1]; } catch (q) { im.style.visibility = 'hidden'; } } const f = el('span', 'idh'); f.append(im); return f; }
  function card(i) { const c = el('div', 'idcard' + (i.w ? ' w' : i.p ? ' v' : '')), h = el('header'); h.append(el('b', '', 'Cartoon City'), el('span', '', 'Carte d’identité')); const b = el('div', 'idb'), ph = el('div', 'idp'), g = el('div', 'idg'); ph.append(photo(i), el('small', '', i.no));
    g.append(el('strong', '', i.n)); const kv = (k, v, cl) => { const r = el('div', cl || ''); r.append(el('span', '', k), el('b', '', v)); g.append(r); }; kv('Sexe', i.f ? 'Femme' : 'Homme'); kv('Ville de départ', X.CITY_NAME[i.v] || 'Maple City'); kv('Métier', i.j); kv('Statut', title(i.s, i.f), 'st'); kv('Casier', recTxt(i), i.p ? 'bad' : ''); if (i.vx != null) kv('Virus ' + X.VIR.name(), i.vx ? 'Vacciné' + (i.f ? 'e' : '') : 'Pas vacciné' + (i.f ? 'e' : ''));
    const pips = el('i', 'idr'); pips.setAttribute('aria-hidden', 'true'); STATUTS.forEach((s, k) => pips.append(el('u', k <= i.s ? 'on' : ''))); g.append(pips); b.append(ph, g); c.append(h, b); if (i.p) c.append(el('em', 'ids', i.w ? (i.f ? 'Recherchée' : 'Recherché') : i.f ? 'Voleuse' : 'Voleur')); return c; }

  // ---- looked at: the whole card, what the next place asks for, how the record is cleared
  function shut() { const v = $('idv'); if (!v) return; v.remove(); X.UI.open = false; }
  function view() { shut(); X.closeInv(); X.keys.clear(); if (document.pointerLockElement) document.exitPointerLock(); X.UI.open = true; const i = info(), w = worth(), v = el('div'); v.id = 'idv'; const q = el('div', 'idw'), s = el('div', 'idn'); const nx = STATUTS[i.s + 1];
    if (nx) { const m = max(0, nx[2] - w.m), o = max(0, nx[3] - w.n), L = [m ? n$(m) + ' $' : '', o ? o + (o > 1 ? ' biens' : ' bien') : ''].filter(Boolean).join(' et '); const p = el('p'); p.append('Prochain statut : ', el('b', '', title(i.s + 1, i.f)), '. Il te manque ' + (L || 'un rien') + '.'); s.append(p); } else s.append(el('p', '', 'Tu es tout en haut : tout le monde te connaît.'));
    s.append(el('p', 'sm', 'Ta richesse : ' + n$(w.m) + ' $, avec ' + w.n + (w.n > 1 ? ' biens' : ' bien') + ' (logements, véhicules, terrains, entreprise).')); if (i.p) s.append(el('p', 'sm bad', i.w ? 'La police te cherche. Reste loin de ses voitures.' : 'À ' + SEUIL + ' délits, la police te cherche.'), el('p', 'sm', 'Un délit s’efface par jour sans nouveau vol. Tu peux aussi payer au commissariat : ' + PRIX + ' $ par délit.'));
    const f = el('div', 'idf'); f.append(btn('cta', 'Montrer', () => { shut(); show(); }), btn('cta alt', X.MOBILE ? 'Ranger' : 'Ranger (X)', shut)); q.append(card(i), s, f); v.append(q); v.onclick = (e) => { if (e.target === v) shut(); }; document.body.append(v); }
  addEventListener('keydown', (e) => { if ((e.code === 'KeyX' || e.code === 'Escape') && $('idv')) { e.preventDefault(); e.stopImmediatePropagation(); shut(); } }, true);

  // ---- held out: a small card in the corner. Whoever is there (officer, friend) reads it
  function small(i, own) { const o = $('idh'); if (o) o.remove(); const d = el('div'); d.id = 'idh'; d.append(card(i), btn('idx', X.MOBILE ? '✕' : 'X', () => hide())); d.lastChild.setAttribute('aria-label', 'Ranger la carte'); d.dataset.own = own ? 1 : 0; document.body.append(d); }
  function show(quiet) { S.out = true; S.t = 0; small(info(), 1); X.CTL.shown(); if (!quiet) X.banner(X.MOBILE ? 'Tu montres ta carte' : 'Tu montres ta carte. X pour la ranger', 1500); }
  function hide() { S.out = false; X.CTL.S.lastShow = 0; const o = $('idh'); if (o) o.remove(); }
  function other(i) { if (!i || typeof i !== 'object') return; S.out = true; S.t = 0; small({ n: String(i.n || '').slice(0, 18), f: i.f ? 1 : 0, v: X.CITY_NAME[i.v] ? i.v : 'centre', j: String(i.j || '').slice(0, 40), s: max(0, Math.min(STATUTS.length - 1, i.s | 0)), p: max(0, i.p | 0), w: i.w ? 1 : 0, vx: i.vx == null ? null : i.vx ? 1 : 0, no: String(i.no || '').slice(0, 12), k: X.skinned[i.k] ? i.k : '', col: i.col || {} }, 0); }

  // ================================================================ police record
  function offence(what, pts) { const c = rec(), now = floor(X.gameNow()); c.p = Math.min(9, c.p + pts); c.n += pts; c.t = now; c.h = [[now, what], ...(c.h || [])].slice(0, 6); if (!c.w && c.p >= SEUIL) { c.w = 1; const n = X.playerName() || 'Un joueur'; X.jrAdd('ville', n + (fem() ? ' est recherchée' : ' est recherché') + ' par la police', 'Après ' + c.p + ' délits, le dernier pour ' + what + '. La police patrouille pour ' + word('le', 'la') + ' retrouver.'); X.banner('Tu es dans le Journal : la police te cherche', 3600); X.CTL.hunt(); } else X.toast(c.w ? 'Un délit de plus sur ta carte' : 'C’est noté sur ta carte d’identité : ' + word('voleur', 'voleuse'), 'bad', 3200); X.saveGame(true); }
  function settle(p, why) { const c = rec(), w = c.w; c.p = max(0, p); c.t = floor(X.gameNow()); if (c.p < SEUIL) c.w = 0; if (w && !c.w && why) X.banner(why, 2800); X.CTL.calm(); X.saveGame(true); }
  // one offence is forgotten each day without a new one
  function tick(dt) { const c = rec(); if (c.p > 0 && X.gameNow() - c.t >= 1440) { const t = c.t; settle(c.p - 1, 'La police ne te cherche plus'); c.t = Math.max(t + 1440, floor(X.gameNow()) - 1439); X.toast(c.p ? 'Un délit s’efface de ta carte' : 'Ton casier est de nouveau vierge', 'ok', 2600); }
    if (S.out) { S.t += dt; const o = $('idh'); if (!o) S.out = false; else if (o.dataset.own === '0' && S.t > 12) hide(); }
    S.k = (S.k || 0) - dt; if (S.k <= 0 && X.game.started) { S.k = 6; const r = rank(); if (S.last >= 0 && r > S.last) X.toast('Nouveau statut : ' + title(r, fem()), 'gain', 3200); S.last = r; } }
  // rows of the desk of the police station
  const rows = () => { const c = rec(); return [{ sep: 'Casier : ' + (c.p ? c.p + (c.p > 1 ? ' délits' : ' délit') + (c.w ? ', recherché' : '') : 'vierge') }, { t: 'Effacer mon casier' + (c.p ? ', ' + n$(c.p * PRIX) + ' $' : ''), dis: !c.p, fn: () => { const k = rec().p; if (!k || !X.payMoney(k * PRIX)) return; settle(0); X.closeMenu(); X.banner('Casier effacé : ta carte est propre', 2200); } }]; };
  // first cell of the bag
  function cell(on) { const c = el('div', 'invc idcell'); c.append(photo(info()), el('u', '', 'Carte d’identité')); c.onclick = () => on(c); return c; }
  return { S, data, rec, wanted, fem, info, card, view, show, hide, other, offence, settle, tick, rows, cell, rank, worth, title, recTxt, get out() { return S.out; } };
}
