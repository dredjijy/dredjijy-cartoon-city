// GAMES WITH FRIENDS (31 Dec 2026, coop): football, basketball, tennis, golf, races and table games, in the same team or against each other.
// The one who invites opens the game: his device computes the match (the computer's players, the ball, the score) and shows it to the others nine times a second ; each friend moves his own man on his own screen, without waiting, and says where he is.
// Nothing goes through the database ; a whole match is a few hundred short messages, that is a few dozen requests for the free server.
export function makeEquipe(X) {
  const { min, random, floor } = Math, S = { N: null, lob: null, inv: null, sel: {}, get kinds() { return X.LEI.DESK.kinds; } }, mk = (...a) => X.mk(...a), T = () => performance.now() / 1000;
  const btn = (c, t, fn, dis) => { const b = mk('button', c, ''); b.type = 'button'; b.textContent = t; b.disabled = !!dis; b.onclick = fn; return b; };
  const on = () => X.COOP.on(), friends = () => (on() ? [...X.COOP.S.P.values()].filter((p) => !p.hid) : []), me = () => X.COOP.S.id, look = () => X.LEI.T.me();
  const to = (id, g, ...m) => X.COOP.send(['@', id, 'eq', [g, ...m]]);

  // ================================================================ choosing the friends, on the screen where the game is started
  // teams: 1 = each friend can be with me or against me ; 0 = everybody plays for himself ; max: how many friends
  function pick(host, kind, redraw, o = {}) { const F = friends(); if (!X.COOP.ready()) return []; const h = mk('h4'); h.textContent = 'Avec tes amis'; host.append(h); if (!F.length) { const p = mk('p', 'lzn'); p.textContent = on() ? 'Personne n’est dans ta partie coop pour l’instant.' : 'Ouvre ta ville en coop (téléphone, appli Amis) pour jouer avec tes amis, dans la même équipe ou contre eux.'; host.append(p); return []; }
    const Z = S.sel[kind] || (S.sel[kind] = {}), w = mk('div', 'eqf'); host.append(w); for (const k of Object.keys(Z)) if (!F.some((p) => p.id === +k)) delete Z[k]; const n = () => Object.values(Z).filter((v) => v != null).length;
    for (const p of F) { const r = mk('div', 'eqp', '<b></b>'), g = mk('nav', 'seg'); r.querySelector('b').textContent = p.n; for (const [v, t] of o.teams ? [[null, 'Non'], [0, 'Avec moi'], [1, 'Contre moi']] : [[null, 'Non'], [1, o.word || 'Oui']]) { const cur = Z[p.id] ?? null, b = btn(cur === v ? 'on' : '', v === null ? 'Non' : t, () => { if (v !== null && cur === null && n() >= (o.max || 5)) for (const k of Object.keys(Z)) delete Z[k]; Z[p.id] = v; redraw(); }); b.setAttribute('aria-pressed', cur === v); g.append(b); } r.append(g); w.append(r); }
    return chosen(kind); }
  const chosen = (kind) => friends().filter((p) => (S.sel[kind] || {})[p.id] != null).map((p) => ({ id: p.id, n: p.n, t: S.sel[kind][p.id] }));

  // ================================================================ inviting: a small screen shows who is ready
  // o: { kind, opts (what the others need to build the same game), sel, title, go: (N) => starts my side }
  function invite(o) { if (S.N) return false; if (S.lob) cancel(); const L = S.lob = { ...o, id: me() + '-' + floor(random() * 1e9).toString(36), P: o.sel.map((p) => ({ ...p, st: '' })), t: T() }; for (const p of L.P) to(p.id, L.id, 'inv', { kind: L.kind, title: L.title, t: p.t, o: L.opts, w: [[me(), myName(), 0], ...L.P.map((q) => [q.id, q.n, q.t])] }); lobby(); return true; }
  const myName = () => X.playerName() || 'Joueur';
  function cancel() { const L = S.lob; S.lob = null; if (L) for (const p of L.P) if (p.st !== 'non') to(p.id, L.id, 'annule'); }
  function lobby() { const L = S.lob; if (!L) return; const b = X.pxOpen('equipe', { ic: 'players', title: 'Invitation envoyée', sub: L.title }); document.getElementById('menu').classList.add('mini'); const s = mk('div', 'pxs'), g = mk('div', 'eqf'); s.append(g); b.append(s);
    for (const p of L.P) { const r = mk('div', 'eqp ' + (p.st || 'att'), '<b></b><em></em>'); r.children[0].textContent = p.n + (L.teams ? (p.t ? ', contre toi' : ', avec toi') : ''); r.children[1].textContent = p.st === 'oui' ? 'Prêt' : p.st === 'non' ? p.why || 'Refuse' : 'Attend sa réponse'; g.append(r); }
    const R = L.P.filter((p) => p.st === 'oui').length, f = mk('div', 'pxf'); f.append(btn('cta', R ? 'Commencer avec ' + R + (R > 1 ? ' amis' : ' ami') : 'En attente', begin, !R), btn('cta low', 'Annuler', () => { cancel(); X.closeMenu(); })); b.append(f); }
  function begin() { const L = S.lob; if (!L) return; const R = L.P.filter((p) => p.st === 'oui'); if (!R.length) return; for (const p of L.P) if (!p.st) to(p.id, L.id, 'annule'); S.lob = null; X.closeMenu(); const H = [{ id: me(), n: myName(), t: 0, k: look() }, ...R.map((p) => ({ id: p.id, n: p.n, t: p.t, k: p.k, x: p.x }))]; for (const p of R) to(p.id, L.id, 'go', { H, o: L.opts }); open(L.id, L.kind, me(), H, L.opts); try { Promise.resolve(L.go(S.N)).catch(fail); } catch (e) { fail(e); } }
  const fail = (e) => { console.error('match entre amis', e); X.toast('La partie n’a pas pu démarrer', 'bad', 2500); if (S.N) S.N.bye(); };

  // ================================================================ the game in progress, the same object for everybody
  function open(id, kind, host, H, o) { const N = S.N = { id, kind, hid: host, host: host === me(), me: me(), H, o, on: null, q: [], ready: new Set([me()]), t0: T(), last: T(), mine: H.find((h) => h.id === me()),
      send: (...m) => (N.H.length > 2 ? X.COOP.send(['e', id, m]) : N.H.length > 1 && to(N.H.find((h) => h.id !== me()).id, id, ...m)), to: (p, ...m) => to(p, id, ...m), listen: (f) => { N.on = f; for (const q of N.q.splice(0)) f(...q); },
      waiting: () => (T() - N.t0 > (kind === 'race' ? 35 : 16) ? null : N.H.find((h) => !N.ready.has(h.id))), loaded: () => N.send('la'), silent: () => T() - N.last,
      bye: () => { if (S.N !== N) return; S.N = null; if (N.H.length > 1) N.send('parti'); } }; return N; }
  function left(id) { const L = S.lob; if (L) { const p = L.P.find((q) => q.id === id); if (p) { p.st = 'non'; p.why = 'Parti'; lobby(); } } if (S.inv && S.inv.p.id === id) card(null); const N = S.N; if (!N) return; const h = N.H.find((q) => q.id === id); if (!h) return; N.H = N.H.filter((q) => q !== h); N.ready.delete(id); if (N.on) N.on(id, 'parti', h); else N.q.push([id, 'parti', h]); }

  // ================================================================ the invitation I receive: a card at the bottom of the screen, nothing is forced
  function card(I) { S.inv = I; let e = document.getElementById('eqInv'); if (!I) { if (e) e.remove(); return; } if (!e) { e = mk('div'); e.id = 'eqInv'; e.setAttribute('role', 'dialog'); document.body.append(e); e.addEventListener('touchstart', (q) => q.stopPropagation(), { passive: true }); } e.innerHTML = '<div><b></b><span></span></div>'; e.querySelector('b').textContent = I.p.n + ' t’invite'; e.querySelector('span').textContent = I.d.title + (I.d.teams === undefined && I.sub ? '. ' + I.sub : ''); const K = document.body.classList.contains('touch'); e.append(btn('cta', 'Jouer' + (K ? '' : ' (O)'), yes), btn('cta low', 'Refuser' + (K ? '' : ' (N)'), no)); }
  const busy = () => (X.LEI.on() || S.N ? 'Déjà en pleine partie' : X.player.onBus ? 'En trajet' : X.player.inCar ? 'Au volant' : X.L.fainting ? 'À l’hôpital' : '');
  function yes() { const I = S.inv; if (!I) return; const w = busy(); if (w) { X.toast(X.player.inCar ? 'Gare-toi et descends d’abord' : 'Termine d’abord : ' + w.toLowerCase(), 'warn', 2400); return; } const K = S.kinds[I.d.kind]; if (!K) return no(); if (K.can && !K.can(I.d.o)) return; to(I.p.id, I.id, 'oui', look(), K.bring ? K.bring() : null); S.wait = I; card(null); X.toast('Tu es prêt, ' + I.p.n + ' lance la partie', 'ok', 2400); }
  function no() { const I = S.inv; if (!I) return; to(I.p.id, I.id, 'non'); card(null); }
  addEventListener('keydown', (e) => { if (!S.inv || e.repeat || X.LEI.on() || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) return; if (e.key === 'o' || e.key === 'O') { e.preventDefault(); e.stopImmediatePropagation(); yes(); } else if (e.key === 'n' || e.key === 'N') { e.preventDefault(); e.stopImmediatePropagation(); no(); } }, true);

  // ================================================================ what arrives: p = the friend, [game, kind of message, ...]
  function heard(p, v) { if (!Array.isArray(v)) return; const [g, k, ...a] = v, L = S.lob, N = S.N;
    if (k === 'inv') { const d = a[0]; if (!d || !S.kinds[d.kind]) return to(p.id, g, 'non', 'Jeu pas à jour'); if (X.LEI.on() || S.N || S.lob) return to(p.id, g, 'non', 'Déjà en partie'); const K = S.kinds[d.kind]; card({ id: g, p, d, sub: K.say ? K.say(d, p.n) : '', t: T() }); X.phoneNotify('🏆 ' + p.n, 't’invite : ' + d.title); return; }
    if (k === 'annule') { if (S.inv && S.inv.id === g) { card(null); X.toast('Invitation annulée', 'warn', 1600); } if (S.wait && S.wait.id === g) { S.wait = null; X.toast(p.n + ' a annulé la partie', 'warn', 2200); } return; }
    if (L && g === L.id && (k === 'oui' || k === 'non')) { const q = L.P.find((r) => r.id === p.id); if (!q) return; q.st = k; if (k === 'oui') { q.k = a[0]; q.x = a[1]; } else q.why = typeof a[0] === 'string' ? a[0].slice(0, 30) : ''; if (L.P.every((r) => r.st === 'oui')) return begin(); lobby(); return; }
    if (k === 'oui') return to(p.id, g, 'annule'); // answered too late
    if (k === 'go') { const I = S.wait; if (!I || I.id !== g || S.N) return; S.wait = null; const w = busy(); if (w) { to(p.id, g, 'parti'); return; } const M = open(g, I.d.kind, p.id, a[0].H, a[0].o); X.closeMenu(); try { Promise.resolve(S.kinds[I.d.kind].guest(M)).catch(fail); } catch (e) { fail(e); } return; }
    if (!N || g !== N.id) return; N.last = T(); if (k === 'la') { N.ready.add(p.id); return; } if (k === 'parti') return left(p.id); if (N.on) N.on(p.id, k, ...a); else if (N.q.length < 60) N.q.push([p.id, k, ...a]); }
  function tick() { const I = S.inv; if (I && (T() - I.t > 45 || !X.COOP.S.P.has(I.p.id))) { if (X.COOP.S.P.has(I.p.id)) to(I.p.id, I.id, 'non', 'Pas de réponse'); card(null); } if (S.lob && T() - S.lob.t > 90) { cancel(); X.toast('Personne n’a répondu', 'warn', 2000); if (document.getElementById('menu')._px === 'equipe') X.closeMenu(); } if (S.lob && !X.UI.open) cancel(); if (!on()) { if (S.lob) S.lob = null; if (S.inv) card(null); S.wait = null; } }
  void min; return { S, pick, chosen, invite, heard, left, tick, friends, yes, no, busy, get N() { return S.N; } };
}
