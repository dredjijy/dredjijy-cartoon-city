// Cartoon City, serveur de coop (Cloudflare Workers + Durable Objects, offre gratuite).
// Un salon = une partie entre amis, désignée par un code de 5 signes. Le serveur vérifie le compte, donne une place, puis transmet les messages aux autres joueurs du salon.
// Il ne garde rien et ne tourne pas en boucle : entre deux messages il dort (WebSocket Hibernation), ce qui ne consomme rien.
import { DurableObject } from 'cloudflare:workers';
const MAX = 6, VERSION = 1, SIZE = 24000, SILENCE = 95000;
const RELAY = new Set(['p', 'v', 'g', 'e', 'l', 'n', 'h', 'f', 't', 'i']); // position, vehicle, parked vehicles, gesture, place, street of the guide (traffic and passers-by), page put aside, what a player owns, the owners of the town, customers of a shop: sent to everybody else

export default {
  async fetch(req, env) {
    const u = new URL(req.url), m = u.pathname.match(/^\/c\/([A-HJKMNP-Z2-9]{5})$/); if (!m) return new Response('Cartoon City, serveur de coop', { status: u.pathname === '/' ? 200 : 404 });
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket attendu', { status: 426 });
    const o = req.headers.get('Origin') || '', ok = (env.ORIGINES || '').split(',').some((q) => { q = q.trim(); return q && (q.startsWith('*.') ? o.startsWith('https://') && o.endsWith(q.slice(1)) : o === q); }); if (!ok) return new Response('Origine refusée', { status: 403 });
    return env.SALON.get(env.SALON.idFromName(m[1])).fetch(req);
  },
};

export class Salon extends DurableObject {
  constructor(ctx, env) { super(ctx, env); this.rate = new WeakMap(); ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('o', 'k')); } // « o » / « k »: the connection is alive (answered without waking the server)
  att(ws) { return ws.deserializeAttachment() || {}; }
  players() { return this.ctx.getWebSockets().filter((w) => w.readyState === 1 && this.att(w).id); }
  send(ws, o) { try { ws.send(typeof o === 'string' ? o : JSON.stringify(o)); } catch (e) {} }
  all(o, but) { const s = JSON.stringify(o); for (const w of this.players()) if (w !== but) this.send(w, s); }
  no(ws, why) { this.send(ws, ['non', why]); try { ws.close(4000, why); } catch (e) {} }

  async fetch(req) {
    if (this.ctx.getWebSockets().length >= MAX * 3) return new Response('Salon occupé', { status: 503 });
    const { 0: client, 1: ws } = new WebSocketPair(); this.ctx.acceptWebSocket(ws); ws.serializeAttachment({ id: 0, t: Date.now() }); return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, msg) {
    if (typeof msg !== 'string' || msg.length > SIZE) return this.no(ws, 'message');
    const R = this.rate.get(ws) || { n: 40, t: Date.now(), bad: 0 }, now = Date.now(); R.n = Math.min(40, R.n + (now - R.t) * 0.015); R.t = now; this.rate.set(ws, R); if (R.n < 1) { if (++R.bad > 300) this.no(ws, 'debit'); return; } R.n--; // 15 messages a second at most
    let m; try { m = JSON.parse(msg); } catch (e) { return; } if (!Array.isArray(m)) return; const A = this.att(ws);
    if (!A.id) { if (m[0] !== 'hi' || A.w) return; ws.serializeAttachment({ ...A, w: 1 }); return this.hello(ws, m); }
    if (m[0] === 'c') { const t = String(m[1] || '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 200); if (t) this.all(['c', A.id, t]); return; } // the sender gets it too: the same order for everybody
    if (m[0] === '@') { const to = this.players().find((w) => this.att(w).id === m[1]); if (to) this.send(to, ['@', A.id, ...m.slice(2)]); return; } // for one player only (getting in a vehicle)
    if (RELAY.has(m[0])) this.all([m[0], A.id, ...m.slice(1)], ws);
  }

  // first message: ['hi', access token, version, 1 to open the game]
  async hello(ws, [, token, ver, open]) {
    if (ver !== VERSION) return this.no(ws, 'version'); const H = { apikey: this.env.SUPABASE_CLE, Authorization: 'Bearer ' + token }; let user, prof;
    try { const r = await fetch(this.env.SUPABASE_URL + '/auth/v1/user', { headers: H }); if (!r.ok) return this.no(ws, 'compte'); user = await r.json(); const q = await fetch(this.env.SUPABASE_URL + '/rest/v1/profils?select=pseudo,code,perso&user_id=eq.' + user.id, { headers: H }); prof = q.ok ? (await q.json())[0] : null; } catch (e) { return this.no(ws, 'compte'); }
    if (!user || !user.id) return this.no(ws, 'compte'); if (!prof) return this.no(ws, 'profil');
    this.sweep(); const P = this.players(), old = P.find((w) => this.att(w).uid === user.id); // no wait from here on: two players cannot get the same place
    if (!old) { if (open ? P.length : !P.length) return this.no(ws, open ? 'pris' : 'vide'); if (P.length >= MAX) return this.no(ws, 'plein'); }
    let id = 1; if (old) { const a = this.att(old); id = a.id; old.serializeAttachment({ id: 0 }); this.no(old, 'ailleurs'); } else { const used = P.map((w) => this.att(w).id); while (used.includes(id)) id++; }
    const me = { id, uid: user.id, n: prof.pseudo, k: prof.perso || {} }; ws.serializeAttachment(me); const pub = (a) => ({ id: a.id, u: a.uid, n: a.n, k: a.k });
    this.send(ws, ['ok', id, Date.now(), this.players().filter((w) => w !== ws).map((w) => pub(this.att(w))), user.id]); this.all(['+', pub(me), old ? 1 : 0], ws);
  }

  leave(ws) { const A = this.att(ws); if (!A.id) return; ws.serializeAttachment({ id: 0 }); this.all(['-', A.id], ws); }
  // a phone switched off never says goodbye: whoever has been silent for more than a minute and a half gives his place back
  sweep() { const now = Date.now(); for (const w of this.players()) { const t = this.ctx.getWebSocketAutoResponseTimestamp(w), last = Math.max(t ? t.getTime() : 0, (this.rate.get(w) || { t: 0 }).t); if (last && now - last > SILENCE) { this.leave(w); try { w.close(4002, 'silence'); } catch (e) {} } } }
  async webSocketClose(ws, code) { this.leave(ws); try { ws.close(code === 1005 || code === 1006 ? 1000 : code); } catch (e) {} }
  async webSocketError(ws) { this.leave(ws); }
}
