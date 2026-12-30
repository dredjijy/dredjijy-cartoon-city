-- Cartoon City, coop : profils (pseudonyme unique, code ID, personnage), amis, partie ouverte de chacun, et bâtiments de chacun
-- À coller dans Supabase > SQL Editor > New query, puis "Run". Peut être relancé sans danger. La table des sauvegardes n'est pas touchée.

-- ---------------------------------------------------------------- profils
create table if not exists public.profils (
  user_id uuid primary key references auth.users (id) on delete cascade,
  pseudo  text not null,
  cle     text not null unique,             -- pseudonyme en minuscules : « Léo » et « léo » sont le même
  code    text not null unique,             -- code ID donné aux amis, ex. K7PM-3XQD
  perso   jsonb not null default '{}'::jsonb,
  cree_le timestamptz not null default now()
);
alter table public.profils add column if not exists partie text;              -- code de la partie ouverte, montré aux amis seulement
alter table public.profils add column if not exists partie_le timestamptz;
alter table public.profils enable row level security;
drop policy if exists "profils_moi" on public.profils;
create policy "profils_moi" on public.profils for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.profils from anon, authenticated;
grant select on public.profils to authenticated;   -- on ne lit que son profil ; on n'écrit que par la fonction ci-dessous

create or replace function public.pseudo_cle(p text) returns text language sql immutable set search_path = '' as $$
  select lower(regexp_replace(btrim(coalesce(p, '')), '\s+', ' ', 'g')) $$;

create or replace function public.profil_enregistrer(p_pseudo text, p_perso jsonb) returns table (pseudo text, code text, perso jsonb)
language plpgsql security definer set search_path = '' as $$
declare moi uuid := auth.uid(); p text := regexp_replace(btrim(coalesce(p_pseudo, '')), '\s+', ' ', 'g'); c text;
  abc constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   -- sans I, L, O, 0 ni 1, faciles à confondre
begin
  if moi is null then raise exception 'non_connecte'; end if;
  if char_length(p) < 3 or char_length(p) > 18 then raise exception 'pseudo_longueur'; end if;
  if p !~ '^[[:alnum:]][[:alnum:] ._-]*$' then raise exception 'pseudo_signes'; end if;
  if p_perso is null or jsonb_typeof(p_perso) <> 'object' or length(p_perso::text) > 4000 then raise exception 'perso_invalide'; end if;
  if exists (select 1 from public.profils q where q.cle = public.pseudo_cle(p) and q.user_id <> moi) then raise exception 'pseudo_pris'; end if;
  update public.profils q set pseudo = p, cle = public.pseudo_cle(p), perso = p_perso where q.user_id = moi;
  if not found then
    for essai in 1..20 loop
      select string_agg(case when i = 5 then '-' else substr(abc, 1 + floor(random() * length(abc))::int, 1) end, '' order by i) into c from generate_series(1, 9) i;
      exit when not exists (select 1 from public.profils q where q.code = c);
    end loop;
    insert into public.profils (user_id, pseudo, cle, code, perso) values (moi, p, public.pseudo_cle(p), c, p_perso);
  end if;
  return query select q.pseudo, q.code, q.perso from public.profils q where q.user_id = moi;
exception when unique_violation then raise exception 'pseudo_pris';
end $$;

-- ---------------------------------------------------------------- amis : une ligne par demande ; « ok » quand elle est acceptée
create table if not exists public.amis (
  de      uuid not null references public.profils (user_id) on delete cascade,
  vers    uuid not null references public.profils (user_id) on delete cascade,
  etat    text not null default 'attente' check (etat in ('attente', 'ok')),
  cree_le timestamptz not null default now(),
  primary key (de, vers), check (de <> vers)
);
create index if not exists amis_vers on public.amis (vers);
alter table public.amis enable row level security;   -- aucune règle : lecture et écriture seulement par les fonctions
revoke all on public.amis from anon, authenticated;

create or replace function public.ami_demander(p_code text) returns table (pseudo text, etat text)
language plpgsql security definer set search_path = '' as $$
declare moi uuid := auth.uid(); lui uuid; nom text; c text := upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g'));
begin
  if moi is null or not exists (select 1 from public.profils q where q.user_id = moi) then raise exception 'non_connecte'; end if;
  select q.user_id, q.pseudo into lui, nom from public.profils q where q.code = substr(c, 1, 4) || '-' || substr(c, 5);
  if lui is null then raise exception 'code_inconnu'; end if;
  if lui = moi then raise exception 'soi_meme'; end if;
  if exists (select 1 from public.amis a where a.etat = 'ok' and ((a.de = moi and a.vers = lui) or (a.de = lui and a.vers = moi))) then raise exception 'deja_ami'; end if;
  update public.amis a set etat = 'ok' where a.de = lui and a.vers = moi;                 -- il m'avait déjà invité : c'est accepté
  if found then return query select nom, 'ok'::text; return; end if;
  if (select count(*) from public.amis a where a.de = moi and a.etat = 'attente') >= 50 then raise exception 'trop_de_demandes'; end if;
  insert into public.amis (de, vers) values (moi, lui) on conflict do nothing;
  return query select nom, 'attente'::text;
end $$;

create or replace function public.ami_repondre(p_id uuid, p_oui boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_oui then update public.amis a set etat = 'ok' where a.de = p_id and a.vers = auth.uid() and a.etat = 'attente';
  else delete from public.amis a where a.de = p_id and a.vers = auth.uid() and a.etat = 'attente'; end if;
  if not found then raise exception 'demande_inconnue'; end if;
end $$;

create or replace function public.ami_retirer(p_id uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.amis a where (a.de = auth.uid() and a.vers = p_id) or (a.de = p_id and a.vers = auth.uid()) $$;

-- la partie où je joue (code du salon), ou rien ; mes amis peuvent me rejoindre avec
create or replace function public.partie_dire(p_code text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_code is not null and p_code !~ '^[A-HJKMNP-Z2-9]{5}$' then raise exception 'code_inconnu'; end if;
  update public.profils q set partie = p_code, partie_le = now() where q.user_id = auth.uid();
end $$;

-- sens : 'ami', 'recue' (à accepter ou refuser), 'envoyee'. Le code ID et la partie de l'autre ne sont donnés que s'il est ami.
drop function if exists public.amis_liste();
create function public.amis_liste() returns table (id uuid, pseudo text, code text, perso jsonb, sens text, partie text, depuis timestamptz)
language sql stable security definer set search_path = '' as $$
  select q.user_id, q.pseudo, case when a.etat = 'ok' then q.code end, q.perso,
         case when a.etat = 'ok' then 'ami' when a.vers = auth.uid() then 'recue' else 'envoyee' end,
         case when a.etat = 'ok' and q.partie_le > now() - interval '3 hours' then q.partie end, a.cree_le
  from public.amis a join public.profils q on q.user_id = case when a.de = auth.uid() then a.vers else a.de end
  where auth.uid() in (a.de, a.vers) order by a.cree_le desc $$;

-- ---------------------------------------------------------------- la ville : ce que possède un joueur (terrains, bâtiments, enseigne), montré à ses amis même quand il ne joue pas
alter table public.profils add column if not exists ville jsonb;             -- sa carte : terrains, bâtiments, entreprise
alter table public.profils add column if not exists interieurs jsonb;        -- les meubles de ses logements, donnés seulement à un ami qui le visite

create or replace function public.ville_dire(p_ville jsonb, p_int jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'non_connecte'; end if;
  if p_ville is null or jsonb_typeof(p_ville) <> 'object' or length(p_ville::text) > 12000 then raise exception 'ville_invalide'; end if;
  update public.profils q set ville = p_ville, interieurs = case when p_int is not null and jsonb_typeof(p_int) = 'object' and length(p_int::text) <= 200000 then p_int else q.interieurs end where q.user_id = auth.uid();
end $$;

-- la carte de chacun de mes amis
drop function if exists public.villes_amis();
create function public.villes_amis() returns table (id uuid, pseudo text, ville jsonb)
language sql stable security definer set search_path = '' as $$
  select q.user_id, q.pseudo, q.ville from public.amis a join public.profils q on q.user_id = case when a.de = auth.uid() then a.vers else a.de end
  where a.etat = 'ok' and auth.uid() in (a.de, a.vers) and q.ville is not null $$;

-- les meubles d'un logement d'un ami, s'il accepte les visites (« o » = 0 dans sa carte : il n'en veut pas)
create or replace function public.interieur_ami(p_id uuid, p_cle text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select q.interieurs -> p_cle from public.profils q
  where q.user_id = p_id and coalesce(q.ville ->> 'o', '1') <> '0'
    and exists (select 1 from public.amis a where a.etat = 'ok' and ((a.de = auth.uid() and a.vers = p_id) or (a.de = p_id and a.vers = auth.uid()))) $$;

-- les fonctions sont réservées aux joueurs connectés
do $$ declare f text; begin
  foreach f in array array['pseudo_cle(text)', 'profil_enregistrer(text, jsonb)', 'ami_demander(text)', 'ami_repondre(uuid, boolean)', 'ami_retirer(uuid)', 'partie_dire(text)', 'amis_liste()', 'ville_dire(jsonb, jsonb)', 'villes_amis()', 'interieur_ami(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f); execute format('grant execute on function public.%s to authenticated', f);
  end loop; end $$;
notify pgrst, 'reload schema';
