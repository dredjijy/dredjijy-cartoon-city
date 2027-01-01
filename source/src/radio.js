// THE RADIO OF THE VEHICLES (1 Jan 2027). Cars: Pop, Électro, Jazz, Chill, Infos Ville; lorries: two stations; buses: two soft ones; taxis: the state of the roads;
// police, ambulances and fire engines: their own set, without music; nothing on two wheels. The music goes on by the clock of the day, so that two friends in one car hear the same title without any exchange.
// The voices are recorded sentences (ui/son/v) chosen from what really happens in the game: weather, closed motorways, jams, matches, epidemic.
export const TRACKS = { // title, artist, seconds: all in the public domain (CC0), ui/son/r
  pop: [["Roller Fever", "Loyalty Freak Music", 138], ["Good Vibes", "HoliznaCC0", 138], ["Downtown Boogie", "Bryan Teoh", 130], ["Can’t Stop My Feet", "Loyalty Freak Music", 138], ["Back in the 80s", "HoliznaCC0", 138], ["City Sunshine", "Kevin MacLeod", 138], ["Summer Pride", "Loyalty Freak Music", 138], ["Make Funk", "HoliznaCC0", 138], ["Pop City", "Komiku", 96]],
  electro: [["Shenzhen Nightlife", "Kevin MacLeod", 138], ["Retro Synths", "HoliznaCC0", 138], ["High Technologic Beat Explosion", "Loyalty Freak Music", 138], ["Action Techno", "Komiku", 138], ["Blippy Trance", "Kevin MacLeod", 117], ["Lost on the Freeway", "HoliznaCC0", 138], ["Sweat Time", "Loyalty Freak Music", 125], ["Static Shoes", "Loyalty Freak Music", 138]],
  jazz: [["Night in Venice", "Kevin MacLeod", 138], ["BeBop for Joey", "FreePD", 135], ["Take the Sting Out", "Kevin MacLeod", 138], ["Bass Meant Jazz", "Kevin MacLeod", 138], ["Tsurugi", "Breuss Arrizabalaga Quintet", 138], ["Flutey Jazz", "Kevin MacLeod", 138], ["Martini Sunset", "FreePD", 138], ["A Good Bass for Gambling", "Komiku", 138]],
  chill: [["Morning Coffee", "HoliznaCC0", 138], ["Chillin with a Drink at the Club", "Loyalty Freak Music", 138], ["Blue Skies", "HoliznaCC0", 138], ["Laundry on the Wire", "HoliznaCC0", 138], ["One Cool Minute", "Loyalty Freak Music", 138], ["Windows Down", "HoliznaCC0", 138], ["Chill Out Theme", "Komiku", 138], ["Vintage", "HoliznaCC0", 138]] };
export const SAY = {
  i_matin: "Bonjour à tous, et bienvenue sur Infos Ville, la radio de toute la région.",
  i_midi: "Vous écoutez Infos Ville, l’information de la région en continu.",
  i_soir: "Bonsoir à tous, et merci d’être avec nous sur Infos Ville.",
  i_nuit: "Il est tard, mais Infos Ville reste avec vous toute la nuit.",
  i_suite: "Infos Ville, on continue.",
  i_fin: "C’était Infos Ville. On se retrouve dans un instant.",
  m_soleil: "Côté météo, un grand soleil sur toute la région.",
  m_etoiles: "Côté météo, le ciel est dégagé cette nuit.",
  m_nuages: "Côté météo, le ciel est couvert, mais il ne pleut pas pour le moment.",
  m_pluie: "Côté météo, il pleut sur toute la région. Pensez à vous couvrir.",
  m_grele: "Attention, la grêle tombe en ce moment. Mettez votre voiture à l’abri.",
  e_rupture: "Plusieurs produits sont en rupture de stock chez les grossistes. Les entreprises doivent patienter.",
  e_foret: "Une forêt de la région est épuisée. Les bûcherons doivent travailler dans un autre secteur.",
  e_mine: "Une carrière de la région est épuisée. L’extraction y est suspendue pour le moment.",
  e_penurie: "Pénurie d’essence sur les autoroutes. Faites le plein en ville avant de partir.",
  e_greve: "Grève des transports. Les livraisons des entreprises sont suspendues.",
  e_virus: "Une épidémie est en cours. La police garde les quartiers touchés. Faites-vous vacciner.",
  e_travaux_nord: "Des travaux coupent l’autoroute de Frostwood. Évitez le secteur.",
  e_travaux_ouest: "Des travaux coupent l’autoroute de Cactus Valley. Évitez le secteur.",
  e_travaux_est: "Des travaux coupent l’autoroute de Greenfield. Évitez le secteur.",
  e_travaux_port: "Des travaux coupent l’autoroute de Coral Beach. Évitez le secteur.",
  e_accident_nord: "Un accident bloque l’autoroute de Frostwood. Évitez le secteur.",
  e_accident_ouest: "Un accident bloque l’autoroute de Cactus Valley. Évitez le secteur.",
  e_accident_est: "Un accident bloque l’autoroute de Greenfield. Évitez le secteur.",
  e_accident_port: "Un accident bloque l’autoroute de Coral Beach. Évitez le secteur.",
  e_inondation_nord: "L’accès à Frostwood est inondé. Un barrage est en place sur la route.",
  e_inondation_ouest: "L’accès à Cactus Valley est inondé. Un barrage est en place sur la route.",
  e_inondation_est: "L’accès à Greenfield est inondé. Un barrage est en place sur la route.",
  e_inondation_port: "L’accès à Coral Beach est inondé. Un barrage est en place sur la route.",
  s_foot_centre: "C’est jour de match. Le football attire du monde au stade de Maple City.",
  s_foot_nord: "C’est jour de match. Le football attire du monde au stade de Frostwood.",
  s_foot_ouest: "C’est jour de match. Le football attire du monde au stade de Cactus Valley.",
  s_foot_est: "C’est jour de match. Le football attire du monde au stade de Greenfield.",
  s_foot_port: "C’est jour de match. Le football attire du monde au stade de Coral Beach.",
  s_basket_centre: "C’est jour de match. Le basket attire du monde au gymnase de Maple City.",
  s_basket_nord: "C’est jour de match. Le basket attire du monde au gymnase de Frostwood.",
  s_basket_ouest: "C’est jour de match. Le basket attire du monde au gymnase de Cactus Valley.",
  s_basket_est: "C’est jour de match. Le basket attire du monde au gymnase de Greenfield.",
  s_basket_port: "C’est jour de match. Le basket attire du monde au gymnase de Coral Beach.",
  s_tennis: "C’est le jour de l’open de tennis. Les tribunes se remplissent déjà.",
  s_course: "C’est le jour du grand prix de Cartoon City. Les moteurs chauffent sur le circuit.",
  s_golf: "C’est le jour de la coupe de golf. Les meilleurs joueurs sont sur le parcours.",
  g_1: "La fourrière le rappelle : une voiture mal garée est enlevée au bout de deux minutes.",
  g_2: "L’agence d’intérim recrute. Pompiers, livreurs, policiers, médecins, il y a du travail pour tout le monde.",
  g_3: "Les terrains partent vite. Les agences immobilières en proposent dans les cinq villes.",
  g_4: "Les chauffeurs de taxi cherchent des collègues. Les clients sont de plus en plus nombreux.",
  g_5: "Plusieurs vols de voitures ont été signalés. Un garage fermé reste la meilleure protection.",
  g_6: "Un incendie est vite arrivé. Pensez à assurer votre logement.",
  g_7: "Les restaurants de la région font le plein. Les clients attendent des plats frais.",
  g_plage_port: "Il y a du monde sur la plage de Coral Beach. Baignade et serviettes sont de sortie.",
  g_8: "À la Bourse, les investisseurs surveillent les entreprises de la région.",
  g_9: "À la ferme de Valley Farm, on cherche des bras pour les champs et les enclos.",
  c_debut: "Infos circulation. Bonjour à tous les taxis et à tous les conducteurs.",
  c_debut2: "Infos circulation, le point sur les routes de la région.",
  c_fluide: "La circulation est fluide sur toutes les autoroutes.",
  c_travaux_nord: "Autoroute de Frostwood coupée par des travaux. Prenez un autre itinéraire.",
  c_travaux_ouest: "Autoroute de Cactus Valley coupée par des travaux. Prenez un autre itinéraire.",
  c_travaux_est: "Autoroute de Greenfield coupée par des travaux. Prenez un autre itinéraire.",
  c_travaux_port: "Autoroute de Coral Beach coupée par des travaux. Prenez un autre itinéraire.",
  c_accident_nord: "Accident sur l’autoroute de Frostwood. On peut en sortir, mais pas y entrer.",
  c_accident_ouest: "Accident sur l’autoroute de Cactus Valley. On peut en sortir, mais pas y entrer.",
  c_accident_est: "Accident sur l’autoroute de Greenfield. On peut en sortir, mais pas y entrer.",
  c_accident_port: "Accident sur l’autoroute de Coral Beach. On peut en sortir, mais pas y entrer.",
  c_inondation_nord: "Route inondée à l’entrée de Frostwood. Un barrage est en place.",
  c_inondation_ouest: "Route inondée à l’entrée de Cactus Valley. Un barrage est en place.",
  c_inondation_est: "Route inondée à l’entrée de Greenfield. Un barrage est en place.",
  c_inondation_port: "Route inondée à l’entrée de Coral Beach. Un barrage est en place.",
  c_bouchon_centre: "Ralentissements dans le centre de Maple City. Comptez quelques minutes de plus.",
  c_bouchon_nord: "Ralentissements dans le centre de Frostwood. Comptez quelques minutes de plus.",
  c_bouchon_ouest: "Ralentissements dans le centre de Cactus Valley. Comptez quelques minutes de plus.",
  c_bouchon_est: "Ralentissements dans le centre de Greenfield. Comptez quelques minutes de plus.",
  c_bouchon_port: "Ralentissements dans le centre de Coral Beach. Comptez quelques minutes de plus.",
  c_pluie: "La chaussée est mouillée. Réduisez votre vitesse et gardez vos distances.",
  c_grele: "Averse de grêle en cours. Ralentissez, ou mettez-vous à l’abri.",
  c_sec: "Les routes sont sèches et la visibilité est bonne.",
  c_nuit: "Il fait nuit. Gardez vos feux allumés et restez attentifs.",
  c_pointe: "C’est l’heure de pointe dans les centres-villes. Un peu de patience aux feux.",
  c_penurie: "Les stations d’autoroute n’ont plus de carburant. Faites le plein en ville.",
  c_match: "Jour de match. Les abords du stade et du gymnase sont plus chargés.",
  c_r1: "Rappel : un feu rouge grillé, c’est une amende.",
  c_r2: "Rappel : dans les zones payantes, prenez un ticket avant de quitter votre véhicule.",
  c_r3: "Laissez passer les ambulances, les pompiers et la police.",
  c_fin: "Bonne route à tous. Prochain point dans quelques minutes.",
  p_pat_centre: "Central à toutes les unités. Patrouille en cours à Maple City.",
  p_pat_nord: "Central à toutes les unités. Patrouille en cours à Frostwood.",
  p_pat_ouest: "Central à toutes les unités. Patrouille en cours à Cactus Valley.",
  p_pat_est: "Central à toutes les unités. Patrouille en cours à Greenfield.",
  p_pat_port: "Central à toutes les unités. Patrouille en cours à Coral Beach.",
  p_vol_centre: "Véhicule volé signalé à Maple City. Une équipe est déjà sur place.",
  p_vol_nord: "Véhicule volé signalé à Frostwood. Une équipe est déjà sur place.",
  p_vol_ouest: "Véhicule volé signalé à Cactus Valley. Une équipe est déjà sur place.",
  p_vol_est: "Véhicule volé signalé à Greenfield. Une équipe est déjà sur place.",
  p_vol_port: "Véhicule volé signalé à Coral Beach. Une équipe est déjà sur place.",
  p_four_centre: "Central. Fourrière demandée à Maple City, véhicule mal garé.",
  p_four_nord: "Central. Fourrière demandée à Frostwood, véhicule mal garé.",
  p_four_ouest: "Central. Fourrière demandée à Cactus Valley, véhicule mal garé.",
  p_four_est: "Central. Fourrière demandée à Greenfield, véhicule mal garé.",
  p_four_port: "Central. Fourrière demandée à Coral Beach, véhicule mal garé.",
  p_vit_nord: "Central. Excès de vitesse sur l’autoroute de Frostwood. Une équipe s’en occupe.",
  p_vit_ouest: "Central. Excès de vitesse sur l’autoroute de Cactus Valley. Une équipe s’en occupe.",
  p_vit_est: "Central. Excès de vitesse sur l’autoroute de Greenfield. Une équipe s’en occupe.",
  p_vit_port: "Central. Excès de vitesse sur l’autoroute de Coral Beach. Une équipe s’en occupe.",
  p_ferme_nord: "Central à toutes les unités. L’accès à Frostwood est fermé. Barrage en place.",
  p_ferme_ouest: "Central à toutes les unités. L’accès à Cactus Valley est fermé. Barrage en place.",
  p_ferme_est: "Central à toutes les unités. L’accès à Greenfield est fermé. Barrage en place.",
  p_ferme_port: "Central à toutes les unités. L’accès à Coral Beach est fermé. Barrage en place.",
  p_1: "Patrouille trois au central. Contrôle terminé, rien à signaler.",
  p_2: "Patrouille sept au central. Nous reprenons la route.",
  p_3: "Bien reçu, central. On s’en occupe.",
  p_4: "Central à toutes les unités. Restez prudents et gardez la liaison.",
  p_5: "Patrouille cinq au central. Conducteur contrôlé, papiers en règle.",
  p_virus: "Central. Quartier contaminé fermé. Personne n’entre sans vaccin.",
  p_mission: "Central à votre patrouille. Intervention en cours, suivez le GPS.",
  u_amb_centre: "Centre de secours. Ambulance deux en route vers Maple City.",
  u_amb_nord: "Centre de secours. Ambulance deux en route vers Frostwood.",
  u_amb_ouest: "Centre de secours. Ambulance deux en route vers Cactus Valley.",
  u_amb_est: "Centre de secours. Ambulance deux en route vers Greenfield.",
  u_amb_port: "Centre de secours. Ambulance deux en route vers Coral Beach.",
  u_feu_centre: "Centre de secours. Départ de feu à Maple City. Le premier camion est déjà sur place.",
  u_feu_nord: "Centre de secours. Départ de feu à Frostwood. Le premier camion est déjà sur place.",
  u_feu_ouest: "Centre de secours. Départ de feu à Cactus Valley. Le premier camion est déjà sur place.",
  u_feu_est: "Centre de secours. Départ de feu à Greenfield. Le premier camion est déjà sur place.",
  u_feu_port: "Centre de secours. Départ de feu à Coral Beach. Le premier camion est déjà sur place.",
  u_ferme_nord: "Centre de secours. L’accès à Frostwood est fermé. Prenez un autre itinéraire.",
  u_ferme_ouest: "Centre de secours. L’accès à Cactus Valley est fermé. Prenez un autre itinéraire.",
  u_ferme_est: "Centre de secours. L’accès à Greenfield est fermé. Prenez un autre itinéraire.",
  u_ferme_port: "Centre de secours. L’accès à Coral Beach est fermé. Prenez un autre itinéraire.",
  u_1: "Ambulance quatre. Patient pris en charge, retour à l’hôpital.",
  u_2: "Camion deux au centre de secours. Feu éteint, retour à la caserne.",
  u_3: "Ici l’hôpital. Les urgences sont prêtes à recevoir.",
  u_4: "Centre de secours à toutes les équipes. Vérifiez votre matériel.",
  u_5: "Bien reçu, centre de secours. Nous sommes disponibles.",
  u_virus: "Centre de secours. Épidémie en cours. Protégez-vous avant d’intervenir.",
  u_mission: "Centre de secours à votre équipe. Intervention en cours, suivez le GPS." };
export const CREDITS = 'Musiques du domaine public (CC0) : Kevin MacLeod, Bryan Teoh, Komiku, Loyalty Freak Music, HoliznaCC0, Breuss Arrizabalaga Quintet, Rafael Krux. Sons CC0 : Kenney, rubberduck et les auteurs de Freesound. Voix de synthèse Piper, tirée du corpus SIWIS de Honnet, Lazaridis, Garner et Yamagishi (CC BY 4.0).';
export function makeRadio(X, SON) {
  const { min, max, floor, random } = Math, $ = (id) => document.getElementById(id), DIR = 'ui/son/', KEY = 'cc_radio';
  const ST = { pop: ['Pop', '#ff7ab8'], electro: ['Électro', '#5fd0ff'], jazz: ['Jazz', '#ffb648'], chill: ['Chill', '#7be3b0'], infos: ['Infos Ville', '#ffd23f'], route: ['Infos circulation', '#ffd23f'], police: ['Radio police', '#7aa7ff'], urgence: ['Radio d’urgence', '#ff8a7a'] };
  const SETS = { auto: ['pop', 'electro', 'jazz', 'chill', 'infos'], camion: ['pop', 'infos'], bus: ['chill', 'jazz'], taxi: ['route'], police: ['police'], amb: ['urgence'], feu: ['urgence'] };
  const mem = (() => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } })(), S = { set: null, k: '', st: null, v: mem.v ?? 70, off: mem.off ? 1 : 0, last: mem.last || {}, tok: 0, now: '', who: '', said: [], el: null, open: 0, till: 0, music: 0 };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ v: S.v, off: S.off, last: S.last })); } catch (e) {} }, wait = (s) => new Promise((r) => setTimeout(r, s * 1000)), alive = (t) => t === S.tok;
  // ---- the player of the titles: one element for the whole game, heard through the sound engine (the volume of an element cannot be set on an iPhone)
  let el = null, mg = null, vg = null, hs = null; const SILENCE = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQIAAACAgA==';
  function make() { const c = SON.S.c; if (el || !c) return; el = new Audio(); el.preload = 'auto'; mg = c.createGain(); mg.gain.value = 0; mg.connect(SON.S.rad); vg = c.createGain(); vg.gain.value = 1; vg.connect(SON.S.rad); try { c.createMediaElementSource(el).connect(mg); } catch (e) {} el.src = SILENCE; const p = el.play(); if (p && p.catch) p.catch(() => {}); el.onended = () => { if (S.music && el.src.indexOf('data:') !== 0) title(S.music, S.tok, 1); }; el.onerror = () => { if (!S.music || el.src.indexOf('data:') === 0) return; const t = S.tok, m = S.music; text('Pas de signal', ''); setTimeout(() => { if (alive(t) && S.music === m) title(m, t); }, 6000); }; level(); } // first touch: from then on the browser lets it play
  SON.S.onWake = make; if (SON.S.ok) make();
  const level = () => { const c = SON.S.c; if (c) SON.S.rad.gain.setTargetAtTime(S.off ? 0 : S.v / 100 * 0.85, c.currentTime, 0.05); }, fade = (g, v, s = 0.25) => { const c = SON.S.c; if (c && g) g.gain.setTargetAtTime(v, c.currentTime, s / 3); };
  // the title on the air right now
  function air(k) { const L = TRACKS[k], tot = L.reduce((a, q) => a + q[2] + 1, 0); let t = (Date.now() / 1000 + k.length * 97) % tot; for (let i = 0; i < L.length; i++) { if (t < L[i][2] + 1) return { i, t, left: L[i][2] - t }; t -= L[i][2] + 1; } return { i: 0, t: 0, left: 9 }; }
  async function title(k, tok, after) { make(); S.music = k; let a = air(k); if (after && a.i === S.i && a.left < 12 || a.left < 5) a = { i: (a.i + 1) % TRACKS[k].length, t: 0 }; if (after && a.t < 9) a.t = 0; S.i = a.i; const q = TRACKS[k][a.i]; text(q[0], q[1]); if (!el) return; fade(mg, 0, 0.1); const src = DIR + 'r/' + k + (a.i + 1) + '.mp3'; el.src = src; el.load();
    const go = () => { if (!alive(tok) || S.music !== k || el.src.indexOf(src) < 0) return; try { if (a.t > 3 && el.duration) el.currentTime = min(a.t, el.duration - 4); } catch (e) {} const p = el.play(); if (p && p.catch) p.catch(() => {}); fade(mg, 1, 0.5); }; if (el.readyState > 0) go(); else el.addEventListener('loadedmetadata', go, { once: true }); }
  function hushMusic(s = 0.3) { S.music = 0; fade(mg, 0, s); const t = S.tok; setTimeout(() => { if (el && !S.music && (alive(t) || !S.st)) el.pause(); }, s * 1000 + 250); }
  // ---- the voices
  async function voice(id, tok, n = id) { if (!SON.S.c) return 0; const b = await SON.load('v/' + n); if (!alive(tok)) return 0; if (!b) { await wait(2.5); return 0; } const c = SON.S.c, s = c.createBufferSource(); s.buffer = b; s.connect(vg); S.src = s; s.start(); const end = performance.now() + b.duration * 1000; while (alive(tok) && performance.now() < end) { await wait(0.1); while (alive(tok) && SON.S.c.state !== 'running') { await wait(0.3); } } if (!alive(tok)) try { s.stop(); } catch (e) {} return 1; }
  async function say(id, tok) { if (!SAY[id] || !alive(tok)) return; text(SAY[id], '', 1); S.said.push(id); if (S.said.length > 7) S.said.shift(); S.log.push(id); if (S.log.length > 80) S.log.shift(); await voice(id, tok); if (alive(tok)) await wait(0.35); } S.log = [];
  const pick = (L) => { const N = L.filter((i) => !S.said.includes(i)), A = N.length ? N : L; return A[floor(random() * A.length)]; }, CK = ['centre', 'nord', 'ouest', 'est', 'port'], any = () => CK[floor(random() * 5)];
  // what is true at this minute
  function facts() { const h = X.GT.min / 60, e = X.wevState().cur, F = { h, night: h >= 21 || h < 6, hail: X.HAIL.on(), rain: X.raining(), grey: X.sky() === 'nuageux', ev: null, road: null, match: null, jam: null }; if (e) { const live = X.gameNow() >= (e.t1 ?? e.t0); if (['travaux', 'accident', 'inondation'].includes(e.k)) { if (live) F.road = [e.k, X.WEV_AXES[e.a].k]; } else F.ev = e.k; } if (X.VIR.S.Z.some((z) => z.on)) F.ev = 'virus';
    try { const t = X.CLK.now(), d = floor(t / 1440); F.match = X.MD.eventsOf(d).find((m) => t < m.t1) || null; } catch (q) {} const N = {}; for (const c of X.cars) if (!c.route && c.wt > 9 && !(c.v > 0.5)) { const q = X.cityKeyAt(c.obj.position.x, c.obj.position.z); if (q) N[q] = (N[q] || 0) + 1; } const j = Object.entries(N).sort((a, b) => b[1] - a[1])[0]; if (j && j[1] >= 6) F.jam = j[0]; return F; }
  const SITE = { main: 'centre', ouest: 'ouest', port: 'port', nord: 'nord', est: 'est' }, sport = (m) => (m.sp === 'foot' || m.sp === 'basket' ? 's_' + m.sp + '_' + (SITE[m.site] || 'centre') : 's_' + m.sp);
  function town(first) { const F = facts(), L = [first ? (F.h < 5 || F.h >= 23 ? 'i_nuit' : F.h < 11 ? 'i_matin' : F.h < 18 ? 'i_midi' : 'i_soir') : 'i_suite']; L.push(F.hail ? 'm_grele' : F.rain ? 'm_pluie' : F.grey ? 'm_nuages' : F.night ? 'm_etoiles' : 'm_soleil'); if (F.road) L.push('e_' + F.road[0] + '_' + F.road[1]); if (F.ev) L.push('e_' + F.ev); if (F.match && SAY[sport(F.match)]) L.push(sport(F.match)); const G = ['g_1', 'g_2', 'g_3', 'g_4', 'g_5', 'g_6', 'g_7', 'g_8', 'g_9']; if (!F.rain && !F.hail && !F.night) G.push('g_plage_port'); for (let i = 0; i < 2; i++) { const g = pick(G.filter((q) => !L.includes(q))); L.push(g); } return [...L, 'i_fin']; }
  function roads(first) { const F = facts(), L = [first ? 'c_debut' : 'c_debut2']; L.push(F.road ? 'c_' + F.road[0] + '_' + F.road[1] : 'c_fluide'); if (F.jam) L.push('c_bouchon_' + F.jam); else if ((F.h >= 7.5 && F.h < 9) || (F.h >= 17 && F.h < 19)) L.push('c_pointe'); L.push(F.hail ? 'c_grele' : F.rain ? 'c_pluie' : F.night ? 'c_nuit' : 'c_sec'); if (F.ev === 'penurie') L.push('c_penurie'); if (F.match) L.push('c_match'); L.push(pick(['c_r1', 'c_r2', 'c_r3'])); return [...L, 'c_fin']; }
  function patrol() { const F = facts(), L = ['p_1', 'p_2', 'p_3', 'p_4', 'p_5']; for (let i = 0; i < 4; i++) L.push(['p_pat_', 'p_vol_', 'p_four_'][i % 3] + any()); L.push('p_vit_' + CK[1 + floor(random() * 4)]); if (F.road && random() < 0.35) return 'p_ferme_' + F.road[1]; if (F.ev === 'virus' && random() < 0.35) return 'p_virus'; if (X.J.task && X.J.job === 'policier' && random() < 0.4 && !S.said.includes('p_mission')) return 'p_mission'; return pick(L); }
  function rescue() { const F = facts(), L = ['u_1', 'u_2', 'u_3', 'u_4', 'u_5', 'u_amb_' + any(), 'u_amb_' + any(), 'u_feu_' + any(), 'u_feu_' + any()]; if (F.road && random() < 0.35) return 'u_ferme_' + F.road[1]; if (F.ev === 'virus' && random() < 0.35) return 'u_virus'; if (X.J.task && /pompier|ambulancier/.test(X.J.job || '') && random() < 0.4 && !S.said.includes('u_mission')) return 'u_mission'; return pick(L); }
  async function news(tok, k) { let n = 0; while (alive(tok)) { text(ST[k][0], ''); await voice('j', tok, k === 'infos' ? 'j_info' : 'j_route'); for (const id of (k === 'infos' ? town : roads)(!n)) { if (!alive(tok)) return; await say(id, tok); } if (!alive(tok)) return; n++; const m = k === 'infos' ? 'jazz' : 'chill'; title(m, tok); await wait(k === 'infos' ? 32 : 48); if (!alive(tok)) return; hushMusic(1.6); await wait(1.7); } } // a little music between two bulletins
  async function set(tok, k) { const of = k === 'police' ? patrol : rescue; hiss(1); text('À l’écoute', ''); await wait(1.2); while (alive(tok)) { const id = of(); SON.play('grille', { to: vg, v: 0.9 }); await wait(0.28); if (!alive(tok)) return; await say(id, tok); if (!alive(tok)) return; SON.play('grille2', { to: vg, v: 0.9 }); text('À l’écoute', ''); await wait(6 + random() * 9); } }
  function hiss(v) { const c = SON.S.c; if (!c) return; if (v) { const t = S.tok; SON.load('souffle').then((b) => { if (!b || !alive(t)) return; if (hs) try { hs.stop(); } catch (e) {} hs = c.createBufferSource(); hs.buffer = b; hs.loop = true; hs.loopStart = 0.12; hs.loopEnd = 0.12 + SON.LOOP.souffle; hs.connect(vg); hs.start(0, 0.2); }); } else if (hs) { try { hs.stop(); } catch (e) {} hs = null; } }
  // ---- on, off, the next station
  function stop() { S.tok++; S.st = null; hiss(0); if (S.src) { try { S.src.stop(); } catch (e) {} S.src = null; } hushMusic(0.25); }
  function tune(st, quiet) { stop(); S.st = st; S.last[S.k] = st; save(); const t = S.tok; if (!quiet) SON.play('station', { to: vg, v: 0.8 }); draw(); if (S.off) { text('Radio coupée', ''); return; } if (TRACKS[st]) title(st, t); else if (st === 'infos' || st === 'route') news(t, st); else set(t, st); }
  function step(d) { if (!S.set || S.set.length < 2) return; const i = S.set.indexOf(S.st); S.off = 0; level(); tune(S.set[(i + d + S.set.length) % S.set.length]); }
  function mute() { S.off = S.off ? 0 : 1; save(); level(); if (S.st) tune(S.st, 1); draw(); } // cut: nothing is fetched nor played any more
  function volume(v) { S.v = max(0, min(100, +v || 0)); if (S.off && S.v > 0) { S.off = 0; if (S.st) tune(S.st, 1); } save(); level(); draw(); }
  const kindSet = (v) => (v && v.k ? SETS[v.k] || null : null);
  function vehicle(v) { const L = kindSet(v); if (!L) { if (S.set) { stop(); S.set = null; S.k = ''; } show(0); return; } S.set = L; S.k = v.k === 'feu' ? 'amb' : v.k; show(1); const k = L.includes(S.last[S.k]) ? S.last[S.k] : L[0]; tune(k, 1); peek(); } // the last station of this kind of vehicle
  SON.S.onVeh = vehicle;
  // ---- the front of the radio: beside the dashboard on a computer; on a phone, one round button that opens it
  const ic = (p) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + p + '</svg>', I = { prev: ic('<path d="M15 5l-8 7 8 7z"/>'), next: ic('<path d="M9 5l8 7-8 7z"/>'), on: ic('<path d="M4 9.500v5h3.500L12 19V5L7.500 9.500z"/><path class="w" d="M15.500 9a4.200 4.200 0 0 1 0 6M18 6.500a7.800 7.800 0 0 1 0 11"/>'), off: ic('<path d="M4 9.500v5h3.500L12 19V5L7.500 9.500z"/><path class="w" d="M16 9.500l5 5M21 9.500l-5 5"/>'), rad: ic('<path class="w" d="M4 9.500h16a1 1 0 0 1 1 1V19a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-8.500a1 1 0 0 1 1-1zM6 9.500L17 4"/><circle cx="8" cy="14.700" r="2.600"/><path class="w" d="M13.500 13h4.500M13.500 16.500h4.500"/>') };
  const small = () => X.MOBILE || innerHeight < 520 || innerWidth < 1000; let D = null, R = null;
  function build() { if (D) return; D = document.createElement('div'); D.id = 'radio'; D.setAttribute('role', 'group'); D.setAttribute('aria-label', 'Radio'); D.innerHTML = '<div class="radt" aria-live="off"><b></b><span></span></div><div class="radb"><button type="button" data-r="p" aria-label="Station précédente" title="Station précédente">' + I.prev + '</button><button type="button" data-r="n" aria-label="Station suivante" title="Station suivante">' + I.next + '</button><input type="range" min="0" max="100" aria-label="Volume de la radio" title="Volume de la radio"><button type="button" data-r="m"></button></div>'; document.body.append(D);
    const q = (s) => D.querySelector(s); S.el = { n: q('b'), t: q('span'), p: q('[data-r=p]'), x: q('[data-r=n]'), m: q('[data-r=m]'), v: q('input') }; for (const [b, f] of [[S.el.p, () => step(-1)], [S.el.x, () => step(1)], [S.el.m, mute]]) b.onclick = () => { b.blur(); f(); peek(); }; S.el.v.oninput = () => { volume(S.el.v.value); peek(); }; S.el.v.onchange = () => S.el.v.blur(); for (const e of ['mousedown', 'touchstart', 'pointerdown']) D.addEventListener(e, (q) => q.stopPropagation(), { passive: true });
    const H = $('hudBtns'); if (H) { R = document.createElement('button'); R.id = 'hbRad'; R.type = 'button'; R.innerHTML = I.rad; R.setAttribute('aria-label', 'Radio'); R.title = 'Radio'; R.setAttribute('aria-expanded', 'false'); R.onclick = () => { R.blur(); if (S.open) fold(0); else { fold(1); S.till = performance.now() + 9000; } }; const M = $('hbMis'); if (M) M.after(R); else H.append(R); } addEventListener('resize', lay); setInterval(() => { if (!S.open) return; if (small() && document.body.classList.contains('mopen')) { S.re = 0; fold(0); } else if (performance.now() > S.till) fold(0); }, 300); }
  function fold(o) { if (o && !S.open && small() && document.body.classList.contains('mopen')) { S.re = 1; X.missions(0); } const r = !o && S.open && S.re; S.open = o; if (r) { S.re = 0; X.missions(1); } lay(); } // on a phone the missions and the radio open in the same place: one at a time
  function peek() { if (small()) { fold(1); S.till = performance.now() + 5000; } } // a phone: it shows itself for five seconds, then only the round stays
  function lay() { if (!D) return; const s = small(), B = document.body; B.classList.toggle('radS', s && !!S.set); B.classList.toggle('radO', !!S.set && (!s || !!S.open)); if (R) R.setAttribute('aria-expanded', S.open ? 'true' : 'false'); if (s && R && S.open) { const r = R.getBoundingClientRect(); D.style.left = '12px'; D.style.top = Math.round(r.bottom + 8) + 'px'; } else { D.style.left = ''; D.style.top = ''; } }
  function show(o) { if (o) build(); if (!D) return; if (!o) fold(0); lay(); draw(); }
  const put = (e, v) => { if (e.textContent !== v) e.textContent = v; };
  function text(a, b, long) { S.now = a; S.who = b; if (!S.el) return; put(S.el.t, b ? a + ', ' + b : a); D.classList.toggle('lg', !!long); }
  function draw() { if (!D || !S.st) return; const q = ST[S.st], one = S.set && S.set.length < 2; put(S.el.n, q[0]); D.style.setProperty('--rc', q[1]); S.el.p.disabled = S.el.x.disabled = !!one; if (+S.el.v.value !== S.v) S.el.v.value = S.v; S.el.v.style.setProperty('--p', S.v + '%'); S.el.m.innerHTML = S.off ? I.off : I.on; S.el.m.classList.toggle('no', !!S.off); const t = S.off ? 'Remettre la radio' : 'Couper la radio'; S.el.m.title = t; S.el.m.setAttribute('aria-label', t); S.el.m.setAttribute('aria-pressed', S.off ? 'true' : 'false'); const w = $('volRad'); if (w && document.activeElement !== w) w.value = S.v; }
  return { S, ST, SETS, step, mute, volume, vehicle, tune, stop, facts, town, roads, patrol, rescue, air, get audio() { return el; } };
}
