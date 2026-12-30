// ACCOUNT, PROFILE AND CODE ID (30 Dec 2026, coop): the account is required ; the pseudonym is unique, the character follows the account, and a code ID lets the friends find the player.
// The database side is sql/multijoueur_1_comptes.sql (every write goes through its functions). When it is not installed the game keeps working as before (P.off).
export const ERR = { pseudo_pris: 'Ce pseudonyme est déjà pris, choisis-en un autre.', pseudo_longueur: 'Choisis un pseudonyme de 3 à 18 caractères.', pseudo_signes: 'Utilise des lettres, des chiffres, un espace, un tiret ou un point.', perso_invalide: 'Ce personnage n’a pas pu être enregistré.', non_connecte: 'Connecte-toi d’abord à ton compte.', code_inconnu: 'Aucun joueur n’a ce code ID.', soi_meme: 'C’est ton propre code ID.', deja_ami: 'Vous êtes déjà amis.', trop_de_demandes: 'Trop d’invitations sans réponse. Attends quelques réponses.', demande_inconnue: 'Cette invitation n’existe plus.' };
export function makeCompte(X) {
  const P = { pseudo: '', code: '', perso: null, ok: false, off: false, need: '' }, LS = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) {} return null; };
  const known = (m) => Object.keys(ERR).find((k) => String(m || '').includes(k));
  async function call(fn, args) { const { data, error } = await X.sb.rpc(fn, args || {}); if (error) { if (/PGRST20[25]|42883/.test(error.code || '')) P.off = true; const k = known(error.message), e = new Error(k ? ERR[k] : 'Serveur injoignable, réessaie dans un instant.'); e.k = k || (P.off ? 'off' : 'net'); throw e; } return data; }
  const take = (r) => { Object.assign(P, { pseudo: r.pseudo, code: r.code, perso: r.perso, ok: true, need: '' }); return P; };
  const register = async (name, perso) => { const r = await call('profil_enregistrer', { p_pseudo: name, p_perso: perso || {} }); return take(Array.isArray(r) ? r[0] : r); };
  // another account on the same device: the game of the former one is put aside (never mixed, never lost), then the page starts again
  function owner(uid) { const was = LS('cc_uid'); if (was === uid) return false; if (was) { LS('cc_part_' + was, JSON.stringify({ s: LS('cartooncity_save'), c: LS('cc_char') })); LS('cartooncity_save', null); LS('cc_char', null); LS('cc_me', null); let k = null; try { k = JSON.parse(LS('cc_part_' + uid) || 'null'); } catch (e) {} if (k) { if (k.s) LS('cartooncity_save', k.s); if (k.c) LS('cc_char', k.c); LS('cc_part_' + uid, null); } } LS('cc_uid', uid); return !!was; }
  // connected: whose device is it, then the profile. The character of the account replaces the one of the device ; a character made before the profiles is registered under its name when it is free
  async function enter() { const u = X.sbUser; if (!u) return; if (owner(u.id)) { X.wiped(true); location.reload(); await new Promise(() => {}); }
    const { data, error } = await X.sb.from('profils').select('pseudo, code, perso').maybeSingle(); if (error) { P.off = /PGRST20[25]|42P01/.test(error.code || ''); return; }
    if (data) { take(data); if (data.perso && data.perso.model) X.setChar({ ...data.perso, name: data.pseudo }); else if (X.CHAR && X.CHAR.model) await register(data.pseudo, look(X.CHAR)).catch(() => {}); return; }
    if (X.CHAR && X.CHAR.model) try { await register(X.CHAR.name, look(X.CHAR)); X.setChar({ ...X.CHAR, name: P.pseudo }); } catch (e) { if (e.k !== 'off' && e.k !== 'net') P.need = e.message; } }
  const look = (c) => ({ sex: c.sex, body: c.body, model: c.model, colors: c.colors || {} });
  return { P, ERR, call, register, enter, look };
}
