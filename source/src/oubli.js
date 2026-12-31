// FORGOTTEN PASSWORD (31 Dec 2026): a code sent by e-mail, typed in the game with the new password (works in the installed game too, where a link would open another browser).
// The link of the e-mail, if there is one, is accepted as well: the page then opens on the new password.
const HASH = typeof location === 'undefined' ? '' : location.hash; // read before the Supabase library, which cleans the address
export const LINK = /type=recovery/.test(HASH) ? 'ok' : /error_code=otp_expired|error=access_denied/.test(HASH) ? 'vieux' : '';
const WAIT = 60, MIN = 6;
export function makeOubli(X) {
  const $ = (id) => document.getElementById(id), S = { mail: '', step: 1, next: 0, busy: false, tm: 0 };
  const say = (t, bad) => { const e = $('lostSt'); e.textContent = t || ''; e.classList.toggle('bad', !!bad); };
  const why = (e) => { const c = (e && e.code) || '', m = String((e && e.message) || e);
    if (/fetch|network|JSON/i.test(m)) return 'Serveur de comptes injoignable : vérifie ta connexion internet.';
    if (c === 'email_address_not_authorized' || /not authorized/i.test(m)) return 'L’envoi d’e-mails n’est pas encore activé sur le jeu.';
    if (/after \d+ second/i.test(m)) return 'Attends une minute avant de redemander un code.';
    if (c === 'over_email_send_rate_limit' || c === 'over_request_rate_limit' || (e && e.status === 429)) return 'Trop de demandes pour le moment. Réessaie dans une heure.';
    if (c === 'otp_expired' || /expired|invalid.*token|token.*invalid/i.test(m)) return 'Code faux ou trop ancien. Vérifie-le ou demandes-en un nouveau.';
    if (c === 'same_password' || /different from the old/i.test(m)) return 'C’est déjà ton mot de passe actuel. Choisis-en un autre.';
    if (c === 'weak_password' || /Password should/i.test(m)) return 'Mot de passe trop faible : essaies-en un plus long.';
    if (c === 'email_address_invalid' || /valid(ate)? email|email.*invalid/i.test(m)) return 'Cet e-mail n’est pas valable.';
    if (/sending/i.test(m)) return 'L’e-mail n’a pas pu partir. Réessaie plus tard.';
    return 'Ça n’a pas marché. Réessaie dans un instant.'; };
  // 1: the e-mail ; 2: the code and the new password ; 3: the new password only (code already accepted, or link of the e-mail)
  function step(n) { S.step = n; $('lostA').style.display = n === 1 ? '' : 'none'; $('lostB').style.display = n === 1 ? 'none' : ''; $('lostCode').style.display = $('lostAgain').style.display = n === 2 ? '' : 'none'; $('lostCode').required = n === 2;
    $('lostLead').textContent = n === 1 ? 'Écris l’e-mail de ton compte : tu y recevras un code.' : n === 2 ? 'Si un compte existe avec ' + S.mail + ', le code vient de partir. Regarde aussi dans les spams.' : 'Choisis ton nouveau mot de passe.'; clearInterval(S.tm); if (n === 2) { S.tm = setInterval(again, 500); again(); } }
  function again() { const s = Math.ceil((S.next - Date.now()) / 1000), b = $('lostAgain'); b.disabled = s > 0; b.textContent = s > 0 ? 'Renvoyer dans ' + s + ' s' : 'Renvoyer un code'; if (s <= 0) clearInterval(S.tm); }
  const run = async (btn, fn) => { if (S.busy) return; S.busy = true; btn.disabled = true; say('…'); try { await fn(); } catch (e) { say(why(e), true); } finally { S.busy = false; btn.disabled = false; if (S.step === 2) again(); } };
  const ok = ({ error, data }) => { if (error) throw error; return data; };
  async function send() { ok(await X.sb.auth.resetPasswordForEmail(S.mail, { redirectTo: location.origin + '/' })); S.next = Date.now() + WAIT * 1000; $('lostCode').value = ''; say(''); step(2); }
  function open(mail) { S.mail = ''; say(''); step(1); $('lostEmail').value = mail || ''; $('lostCode').value = $('lostPw').value = ''; X.showScr('scrLost'); }
  function init() {
    $('accLost').onclick = () => open($('accEmail').value.trim());
    $('lostBack').onclick = () => { if (S.step === 2) { say(''); step(1); return; } clearInterval(S.tm); X.showScr('scrAcc'); };
    $('lostA').onsubmit = (e) => { e.preventDefault(); const m = $('lostEmail').value.trim(); if (!/^\S+@\S+\.\S+$/.test(m)) return say('Écris ton e-mail en entier.', true); S.mail = m; run($('lostSend'), async () => { if (S.next > Date.now() && S.to === m) { say(''); step(2); return; } S.to = m; S.next = 0; await send(); }); };
    $('lostAgain').onclick = () => run($('lostAgain'), send);
    $('lostB').onsubmit = (e) => { e.preventDefault(); const code = $('lostCode').value.replace(/\D/g, ''), pw = $('lostPw').value; if (S.step === 2 && code.length < 6) return say('Écris le code reçu par e-mail.', true); if (pw.length < MIN) return say('Mot de passe trop court (' + MIN + ' caractères minimum).', true);
      run($('lostGo'), async () => { if (S.step === 2) { ok(await X.sb.auth.verifyOtp({ email: S.mail, token: code, type: 'recovery' })); step(3); } ok(await X.sb.auth.updateUser({ password: pw })); S.next = 0; $('lostPw').value = ''; clearInterval(S.tm); say('Mot de passe changé.'); await X.done(); }); };
    for (const i of ['lostEmail', 'lostCode', 'lostPw']) $(i).addEventListener('keydown', (e) => e.stopPropagation());
  }
  // the page was opened by the link of the e-mail
  function link(user) { if (!LINK) return; try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {} if (LINK === 'ok' && user) { open(''); step(3); } else { open(''); say('Ce lien n’est plus valable. Demande un nouveau code.', true); } }
  return { S, open, init, link };
}
