-- Cartoon City, coop : commerce entre alliés (un joueur vend des ressources ou des produits à un autre, le vendeur livre, une taxe est prise sur la vente)
-- À coller dans Supabase > SQL Editor > New query, puis "Run", APRÈS multijoueur_1_comptes.sql. Peut être relancé sans danger.
-- Un contrat reste ici tant que les deux joueurs ne l'ont pas réglé dans leur partie : une livraison par chauffeur arrive même si l'un des deux a quitté le jeu.

create table if not exists public.contrats (
  id       uuid primary key,
  vendeur  uuid not null references public.profils (user_id) on delete cascade,
  acheteur uuid not null references public.profils (user_id) on delete cascade,
  auteur   uuid not null,                                -- celui qui a proposé ; c'est l'autre qui accepte ou refuse
  objet    text not null,                                -- ressource ou produit
  qte      int not null check (qte between 1 and 5000),
  prix     numeric(12, 2) not null check (prix > 0),     -- prix d'une unité
  taxe     numeric(4, 3) not null default 0.05,          -- impôt sur la vente, retenu au vendeur
  etat     text not null default 'propose' check (etat in ('propose', 'accepte', 'route', 'livre', 'refuse', 'annule')),
  mode     text check (mode in ('soi', 'chauffeur', 'transporteur')),
  lieu     jsonb,                                        -- où l'acheteur veut recevoir la marchandise
  charge   int not null default 0 check (charge >= 0),   -- dans le véhicule du vendeur
  livre    int not null default 0 check (livre >= 0),
  arrivee  timestamptz,                                  -- chauffeur ou transporteur : heure d'arrivée
  vu_v     boolean not null default false,               -- réglé dans la partie du vendeur
  vu_a     boolean not null default false,               -- réglé dans la partie de l'acheteur
  cree_le  timestamptz not null default now(),
  maj      timestamptz not null default now(),
  check (vendeur <> acheteur), check (livre + charge <= qte)
);
create index if not exists contrats_vendeur on public.contrats (vendeur) where not vu_v;
create index if not exists contrats_acheteur on public.contrats (acheteur) where not vu_a;
alter table public.contrats enable row level security;   -- aucune règle : lecture et écriture seulement par les fonctions
revoke all on public.contrats from anon, authenticated;

-- alliés : amis, ou en train de jouer dans la même partie
create or replace function public.sont_allies(p_a uuid, p_b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.amis a where a.etat = 'ok' and ((a.de = p_a and a.vers = p_b) or (a.de = p_b and a.vers = p_a)))
      or exists (select 1 from public.profils x join public.profils y on y.partie = x.partie
                 where x.user_id = p_a and y.user_id = p_b and x.partie_le > now() - interval '12 hours' and y.partie_le > now() - interval '12 hours') $$;

-- proposer : p_vends = vrai, je vends à l'autre ; faux, je lui commande (il faut alors dire où livrer)
create or replace function public.contrat_proposer(p_id uuid, p_autre uuid, p_vends boolean, p_objet text, p_qte int, p_prix numeric, p_lieu jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare moi uuid := auth.uid();
begin
  if moi is null then raise exception 'non_connecte'; end if;
  if p_autre is null or p_autre = moi or not public.sont_allies(moi, p_autre) then raise exception 'pas_allies'; end if;
  if p_id is null or p_vends is null or p_objet is null or p_objet !~ '^[a-z0-9_]{2,40}$' or p_qte is null or p_qte < 1 or p_qte > 5000 or p_prix is null or p_prix < 0.01 or p_prix > 5000000 or p_qte * p_prix > 50000000 then raise exception 'contrat_invalide'; end if;
  if not p_vends and p_lieu is null then raise exception 'contrat_invalide'; end if;
  if p_lieu is not null and (jsonb_typeof(p_lieu) <> 'object' or length(p_lieu::text) > 400) then raise exception 'contrat_invalide'; end if;
  if (select count(*) from public.contrats c where c.auteur = moi and c.etat in ('propose', 'accepte', 'route')) >= 30 then raise exception 'contrat_trop'; end if;
  insert into public.contrats (id, vendeur, acheteur, auteur, objet, qte, prix, lieu)
  values (p_id, case when p_vends then moi else p_autre end, case when p_vends then p_autre else moi end, moi, p_objet, p_qte, round(p_prix, 2), case when p_vends then null else p_lieu end);
exception when unique_violation then raise exception 'contrat_invalide';
end $$;

-- accepter ou refuser ce que l'autre a proposé ; l'acheteur dit où livrer
create or replace function public.contrat_repondre(p_id uuid, p_oui boolean, p_lieu jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare moi uuid := auth.uid(); c public.contrats;
begin
  select * into c from public.contrats q where q.id = p_id and moi in (q.vendeur, q.acheteur) and q.auteur <> moi for update;
  if not found then raise exception 'contrat_inconnu'; end if;
  if c.etat <> 'propose' then raise exception 'contrat_change'; end if;
  if p_oui is not true then update public.contrats q set etat = 'refuse', maj = now() where q.id = p_id; return; end if;
  if c.acheteur = moi and (p_lieu is null or jsonb_typeof(p_lieu) <> 'object' or length(p_lieu::text) > 400) then raise exception 'contrat_invalide'; end if;
  update public.contrats q set etat = 'accepte', lieu = case when c.acheteur = moi then p_lieu else q.lieu end, maj = now() where q.id = p_id;
end $$;

-- le vendeur confie tout le contrat à son chauffeur ou à un transporteur : la marchandise arrive toute seule après p_sec secondes
create or replace function public.contrat_expedier(p_id uuid, p_mode text, p_sec int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_mode is null or p_mode not in ('chauffeur', 'transporteur') or p_sec is null or p_sec < 10 or p_sec > 86400 then raise exception 'contrat_invalide'; end if;
  update public.contrats q set mode = p_mode, etat = 'route', charge = q.qte - q.livre, arrivee = now() + make_interval(secs => p_sec), maj = now()
  where q.id = p_id and q.vendeur = auth.uid() and q.etat = 'accepte' and q.charge = 0;
  if not found then raise exception 'contrat_change'; end if;
end $$;

-- le vendeur livre lui-même : p_n unités montées dans son véhicule (p_n négatif : reposées), puis déchargées chez l'acheteur
create or replace function public.contrat_charger(p_id uuid, p_n int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.contrats q set mode = 'soi', charge = q.charge + p_n, etat = case when q.charge + p_n > 0 then 'route' else 'accepte' end, maj = now()
  where q.id = p_id and q.vendeur = auth.uid() and p_n <> 0 and q.charge + p_n >= 0 and q.livre + q.charge + p_n <= q.qte and (q.etat = 'accepte' or (q.etat = 'route' and q.mode = 'soi'));
  if not found then raise exception 'contrat_change'; end if;
end $$;

create or replace function public.contrat_livrer(p_id uuid, p_n int) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.contrats q set charge = q.charge - p_n, livre = q.livre + p_n, etat = case when q.livre + p_n >= q.qte then 'livre' when q.charge - p_n > 0 then 'route' else 'accepte' end, maj = now()
  where q.id = p_id and q.vendeur = auth.uid() and q.etat = 'route' and q.mode = 'soi' and p_n > 0 and p_n <= q.charge;
  if not found then raise exception 'contrat_change'; end if;
end $$;

-- annuler : l'auteur tant que personne n'a répondu ; le vendeur tant qu'il livre lui-même ; l'acheteur tant que rien n'est parti, ou si le vendeur ne donne plus signe depuis 24 heures.
-- Ce qui est déjà livré reste vendu et payé.
create or replace function public.contrat_annuler(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare moi uuid := auth.uid();
begin
  update public.contrats q set etat = 'annule', charge = 0, maj = now()
  where q.id = p_id and (
    (q.etat = 'propose' and q.auteur = moi)
    or (q.vendeur = moi and (q.etat = 'accepte' or (q.etat = 'route' and q.mode = 'soi')))
    or (q.acheteur = moi and (q.etat = 'accepte' or (q.etat = 'route' and q.mode = 'soi' and q.maj < now() - interval '24 hours'))));
  if not found then raise exception 'contrat_change'; end if;
end $$;

-- mes contrats pas encore réglés ; les livraisons arrivées passent à « livre »
drop function if exists public.contrats_liste();
create function public.contrats_liste() returns table (id uuid, vendeur uuid, acheteur uuid, auteur uuid, autre text, objet text, qte int, prix numeric, taxe numeric, etat text, mode text, lieu jsonb, charge int, livre int, reste int, cree_le timestamptz, maj timestamptz)
language plpgsql security definer set search_path = '' as $$
declare moi uuid := auth.uid();
begin
  if moi is null then raise exception 'non_connecte'; end if;
  update public.contrats q set etat = 'livre', livre = q.qte, charge = 0, maj = now() where moi in (q.vendeur, q.acheteur) and q.etat = 'route' and q.mode in ('chauffeur', 'transporteur') and q.arrivee <= now();
  return query select q.id, q.vendeur, q.acheteur, q.auteur, p.pseudo, q.objet, q.qte, q.prix, q.taxe, q.etat, q.mode, q.lieu, q.charge, q.livre,
      case when q.etat = 'route' and q.arrivee is not null then greatest(0, ceil(extract(epoch from q.arrivee - now())))::int end, q.cree_le, q.maj
    from public.contrats q join public.profils p on p.user_id = case when q.vendeur = moi then q.acheteur else q.vendeur end
    where (q.vendeur = moi and not q.vu_v) or (q.acheteur = moi and not q.vu_a) order by q.cree_le;
end $$;

-- contrat fini et réglé dans ma partie ; quand les deux l'ont réglé, la ligne est effacée
create or replace function public.contrat_vu(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare moi uuid := auth.uid();
begin
  update public.contrats q set vu_v = q.vu_v or q.vendeur = moi, vu_a = q.vu_a or q.acheteur = moi where q.id = p_id and moi in (q.vendeur, q.acheteur) and q.etat in ('livre', 'refuse', 'annule');
  delete from public.contrats q where q.id = p_id and q.vu_v and q.vu_a;
end $$;

-- les fonctions sont réservées aux joueurs connectés
do $$ declare f text; begin
  revoke all on function public.sont_allies(uuid, uuid) from public, anon, authenticated;
  foreach f in array array['contrat_proposer(uuid, uuid, boolean, text, int, numeric, jsonb)', 'contrat_repondre(uuid, boolean, jsonb)', 'contrat_expedier(uuid, text, int)', 'contrat_charger(uuid, int)', 'contrat_livrer(uuid, int)', 'contrat_annuler(uuid)', 'contrats_liste()', 'contrat_vu(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated', f);
  end loop; end $$;
notify pgrst, 'reload schema';
