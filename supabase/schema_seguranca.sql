-- =====================================================================
-- PCP Don Jaime · Blindagem de segurança (versão 1.6)
-- Perfis por setor (RBAC), RLS em todas as tabelas, trilha de auditoria imutável,
-- exclusão lógica, carimbo de autoria no servidor e regras do Storage de fotos.
--
-- Como usar: Supabase > SQL Editor > New query > cole tudo > Run.
-- Pode rodar de novo sem problema: não apaga dados (não usa DROP nem remoção física).
-- Roda DEPOIS do schema.sql.
--
-- Como os módulos pedidos na auditoria correspondem aos dados de hoje
-- (todos os dados ficam na tabela pcp_estado, um bloco jsonb por "chave"):
--   ordens_producao / plano_semanal / calculo_op -> chave 'ops'
--   apontamento                                  -> 'ops' (produzido/refugo/status) + 'log'
--   paradas de produção e de manutenção          -> 'paradas'
--   formulario_separacao                         -> 'frm' + assinaturas em 'sig'
--   aprovação da qualidade (conferência do lote) -> 'sig' (parte 'qual')
--   mrp (estoque de matéria-prima)               -> 'mat'
--   produtos (% de perda)                        -> 'perdas'
--   pedidos_compra_otif                          -> 'ped:<id>'
--   fotos dos produtos                           -> 'foto:<id>' + bucket fotos-produtos
--   integração entre áreas (recados)             -> 'feed'
-- A divisão em tabelas separadas por módulo é um projeto à parte (aprovado em 11/12/2026).
-- =====================================================================

create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------
-- 0) Backup antes de mexer (fica no banco, sem acesso pelo site)
-- ---------------------------------------------------------------------
create table if not exists public.backup_20261211_pcp_estado as table public.pcp_estado;
alter table public.backup_20261211_pcp_estado enable row level security;
revoke all on public.backup_20261211_pcp_estado from anon, authenticated;

-- ---------------------------------------------------------------------
-- 1) Perfis (RBAC): public.profiles ligado a auth.users
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  usuario       text,                               -- login (sem e-mail), ex.: "sabrina"
  nome_completo text,
  setor         text not null default 'producao'
                check (setor in ('admin','pcp','comercial','compras','qualidade','manutencao','producao')),
  ativo         boolean not null default true,
  telas         text[] not null default '{}',       -- telas liberadas pelo admin (admin vê todas)
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid
);
alter table public.profiles enable row level security;

-- Copia os usuários de hoje (pcp_usuarios) para profiles. Quem era administrador vira setor 'admin'.
do $$ begin
  if exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
             where n.nspname = 'public' and c.relname = 'pcp_usuarios' and c.relkind = 'r') then
    insert into public.profiles (id, usuario, nome_completo, setor, ativo, telas, created_at)
    select p.id, split_part(u.email, '@', 1), p.nome,
           case when p.admin then 'admin' else p.usuario end, true, coalesce(p.telas, '{}'), p.criado_em
      from public.pcp_usuarios p join auth.users u on u.id = p.id
    on conflict (id) do nothing;
    -- a tabela antiga vira backup (não é apagada)
    alter table public.pcp_usuarios rename to backup_20261211_pcp_usuarios;
    revoke all on public.backup_20261211_pcp_usuarios from anon, authenticated;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2) Funções de permissão (todas leem profiles; usuário inativo não tem acesso a nada)
-- ---------------------------------------------------------------------
create or replace function public.pcp_setor() returns text
  language sql stable security definer set search_path = public
as $$ select setor from public.profiles where id = auth.uid() and ativo $$;

create or replace function public.pcp_autorizado() returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles where id = auth.uid() and ativo) $$;

create or replace function public.pcp_eh_admin() returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles where id = auth.uid() and ativo and setor = 'admin') $$;

create or replace function public.pcp_pode_tela(t text) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles
                     where id = auth.uid() and ativo and (setor = 'admin' or t = any(coalesce(telas, '{}')))) $$;

-- Quem pode gravar cada bloco de dados (o conteúdo ainda passa pelas regras do item 5)
create or replace function public.pcp_pode_gravar(k text) returns boolean
  language plpgsql stable security definer set search_path = public
as $$
declare s text := public.pcp_setor();
begin
  if s is null then return false; end if;
  if s = 'admin' then return true; end if;
  return case
    when k = 'ops'        then s in ('pcp','producao')            -- produção: só apontamento (item 5)
    when k = 'paradas'    then s in ('pcp','producao','manutencao')
    when k = 'log'        then s in ('pcp','producao','manutencao')
    when k = 'feed'       then true                                -- recados entre áreas: todos (só incluir)
    when k = 'frm'        then s in ('pcp','producao','qualidade')
    when k = 'sig'        then s in ('pcp','producao','qualidade')
    when k = 'mat'        then s in ('pcp','compras')
    when k = 'perdas'     then s = 'pcp'
    when k = 'colecoes'   then true
    when k like 'ped:%'   then s in ('pcp','compras')
    when k like 'foto:%'  then s in ('pcp','qualidade')
    else false end;
end $$;

-- Quem pode LER cada bloco: todos os usuários ativos, menos pedidos de compra (preços e fornecedores)
create or replace function public.pcp_pode_ler(k text) returns boolean
  language plpgsql stable security definer set search_path = public
as $$
declare s text := public.pcp_setor();
begin
  if s is null then return false; end if;
  if k like 'lixeira:%' then return false; end if;
  if k like 'ped:%' then return s in ('admin','pcp','compras','qualidade'); end if;
  return true;
end $$;

-- Usuário novo no Auth ganha perfil automaticamente.
-- SEGURANÇA: o setor vem só de raw_app_meta_data (que o usuário não consegue alterar).
-- Quem for criado de outro jeito entra como 'producao' e INATIVO, até o admin liberar.
create or replace function public.handle_new_user() returns trigger
  language plpgsql security definer set search_path = public
as $$
declare s text := new.raw_app_meta_data->>'setor';
begin
  if s is null or s not in ('admin','pcp','comercial','compras','qualidade','manutencao','producao') then s := null; end if;
  insert into public.profiles (id, usuario, nome_completo, setor, ativo)
  values (new.id, split_part(new.email, '@', 1),
          coalesce(new.raw_user_meta_data->>'nome', split_part(new.email, '@', 1)),
          coalesce(s, 'producao'), s is not null)
  on conflict (id) do nothing;
  return new;
end $$;
create or replace trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Compatibilidade com as versões 1.4 e 1.5 (leem "pcp_usuarios"): visão sobre profiles
create or replace view public.pcp_usuarios with (security_invoker = true) as
  select id,
         case when setor = 'admin' then 'pcp' else setor end as usuario,
         nome_completo as nome,
         (setor = 'admin') as admin,
         telas,
         created_at as criado_em
    from public.profiles;

-- profiles: cada um lê o próprio perfil; admin lê todos. Ninguém altera direto (só pelas funções do admin).
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='profiles' and policyname='profiles: ler o próprio ou admin') then
    create policy "profiles: ler o próprio ou admin" on public.profiles for select to authenticated
      using (id = auth.uid() or public.pcp_eh_admin());
  end if;
end $$;
revoke all on public.profiles, public.pcp_usuarios from anon, authenticated;
grant select on public.profiles, public.pcp_usuarios to authenticated;

-- ---------------------------------------------------------------------
-- 3) Gestão de usuários (sempre exige ser admin + senha de administrador onde já exigia)
-- ---------------------------------------------------------------------
create or replace function public.pcp_login_salvar(login text, senha text, area text, nome text default null)
  returns uuid language plpgsql security definer set search_path = public, extensions, auth
as $$
declare uid uuid; em text;
begin
  login := lower(trim(login));
  if login !~ '^[a-z0-9._-]{2,40}$' then raise exception 'Usuário inválido: use só letras, números, ponto, hífen ou _'; end if;
  if length(coalesce(senha,'')) < 8 then raise exception 'A senha precisa ter pelo menos 8 caracteres'; end if;
  if area not in ('admin','pcp','comercial','compras','qualidade','manutencao','producao') then raise exception 'Setor inválido'; end if;
  em := login || '@pcp.donjaime.app';
  select id into uid from auth.users where email = em;
  if uid is null then
    uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                            raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, email_change, email_change_token_new, recovery_token)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em,
            extensions.crypt(senha, extensions.gen_salt('bf')), now(),
            jsonb_build_object('provider','email','providers',jsonb_build_array('email'),'setor',area),
            jsonb_build_object('usuario', login, 'nome', coalesce(nome, login)), now(), now(),
            '', '', '', '');
    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, uid::text,
            jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true),
            'email', now(), now(), now());
  else
    update auth.users set encrypted_password = extensions.crypt(senha, extensions.gen_salt('bf')),
                          raw_app_meta_data = coalesce(raw_app_meta_data,'{}'::jsonb) || jsonb_build_object('setor', area),
                          updated_at = now()
     where id = uid;
  end if;
  insert into public.profiles (id, usuario, nome_completo, setor, ativo)
  values (uid, login, coalesce(nome, login), area, true)
  on conflict (id) do update set usuario = excluded.usuario, nome_completo = excluded.nome_completo,
                                 setor = excluded.setor, ativo = true;
  return uid;
end $$;
revoke all on function public.pcp_login_salvar(text, text, text, text) from public, anon, authenticated;

create or replace function public.pcp_senha_admin_ok(senha text) returns boolean
  language plpgsql security definer set search_path = public, extensions
as $$ begin
  if exists (select 1 from public.pcp_admin where senha_hash = extensions.crypt(senha, senha_hash)) then return true; end if;
  perform pg_sleep(1);
  return false;
end $$;
revoke all on function public.pcp_senha_admin_ok(text) from public, anon, authenticated;

create or replace function public.pcp_criar_usuario(senha_admin text, login text, senha text, area text, nome text default null, adm boolean default false)
  returns uuid language plpgsql security definer set search_path = public, extensions
as $$ begin
  if not public.pcp_eh_admin() then raise exception 'Só administradores podem criar usuários' using errcode = '42501'; end if;
  if not public.pcp_senha_admin_ok(senha_admin) then raise exception 'Senha de administrador incorreta' using errcode = '42501'; end if;
  return public.pcp_login_salvar(login, senha, case when adm then 'admin' else area end, nome);
end $$;
revoke all on function public.pcp_criar_usuario(text, text, text, text, text, boolean) from public, anon;
grant execute on function public.pcp_criar_usuario(text, text, text, text, text, boolean) to authenticated;

-- Lista de usuários (versão nova, com setor e ativo)
create or replace function public.pcp_listar_perfis()
  returns table (id uuid, login text, nome text, setor text, ativo boolean, telas text[])
  language plpgsql stable security definer set search_path = public, auth
as $$ begin
  if not public.pcp_eh_admin() then raise exception 'Só administradores' using errcode = '42501'; end if;
  return query select p.id, split_part(u.email, '@', 1)::text, p.nome_completo, p.setor, p.ativo, p.telas
    from public.profiles p join auth.users u on u.id = p.id order by 2;
end $$;
revoke all on function public.pcp_listar_perfis() from public, anon;
grant execute on function public.pcp_listar_perfis() to authenticated;

-- Lista antiga (1.4/1.5), mesma assinatura
create or replace function public.pcp_listar_usuarios()
  returns table (id uuid, login text, nome text, area text, admin boolean, telas text[])
  language plpgsql stable security definer set search_path = public, auth
as $$ begin
  if not public.pcp_eh_admin() then raise exception 'Só administradores' using errcode = '42501'; end if;
  return query select p.id, split_part(u.email, '@', 1)::text, p.nome_completo, p.setor, p.setor = 'admin', p.telas
    from public.profiles p join auth.users u on u.id = p.id order by 2;
end $$;

-- Definir setor, telas e se está ativo (versão nova)
create or replace function public.pcp_definir_perfil(uid uuid, novo_setor text, novas_telas text[], novo_ativo boolean)
  returns void language plpgsql security definer set search_path = public
as $$ begin
  if not public.pcp_eh_admin() then raise exception 'Só administradores' using errcode = '42501'; end if;
  if novo_setor not in ('admin','pcp','comercial','compras','qualidade','manutencao','producao') then raise exception 'Setor inválido'; end if;
  if uid = auth.uid() and (novo_setor <> 'admin' or not coalesce(novo_ativo, true)) then
    raise exception 'Você não pode tirar o seu próprio acesso de administrador';
  end if;
  update public.profiles set setor = novo_setor, telas = coalesce(novas_telas, '{}'), ativo = coalesce(novo_ativo, true)
   where id = uid;
  update auth.users set raw_app_meta_data = coalesce(raw_app_meta_data,'{}'::jsonb) || jsonb_build_object('setor', novo_setor)
   where id = uid;
end $$;
revoke all on function public.pcp_definir_perfil(uuid, text, text[], boolean) from public, anon;
grant execute on function public.pcp_definir_perfil(uuid, text, text[], boolean) to authenticated;

-- Versão antiga (1.4/1.5), mesma assinatura
create or replace function public.pcp_definir_acesso(uid uuid, novas_telas text[], adm boolean)
  returns void language plpgsql security definer set search_path = public
as $$ begin
  if not public.pcp_eh_admin() then raise exception 'Só administradores' using errcode = '42501'; end if;
  if uid = auth.uid() and not adm then raise exception 'Você não pode tirar o seu próprio acesso de administrador'; end if;
  update public.profiles
     set telas = coalesce(novas_telas, '{}'),
         setor = case when adm then 'admin' when setor = 'admin' then 'pcp' else setor end
   where id = uid;
end $$;

-- ---------------------------------------------------------------------
-- 4) Carimbo de autoria no servidor: ignora qualquer ID enviado pelo navegador
-- ---------------------------------------------------------------------
alter table public.pcp_estado add column if not exists criado_por uuid;
alter table public.pcp_estado add column if not exists deleted_at timestamptz;
alter table public.pcp_estado add column if not exists deleted_by uuid;
alter table public.pcp_calendario add column if not exists criado_por uuid;
alter table public.pcp_capacidade add column if not exists criado_por uuid;

-- created_by = criado_por, updated_by = atualizado_por (nomes em português, como o resto do banco)
create or replace function public.pcp_estado_carimbo() returns trigger
  language plpgsql set search_path = public
as $$ begin
  new.atualizado_em  := now();
  new.atualizado_por := auth.uid();
  if tg_op = 'INSERT' then
    new.criado_em  := now();
    new.criado_por := auth.uid();
  else
    new.criado_em  := old.criado_em;
    new.criado_por := old.criado_por;
  end if;
  return new;
end $$;

create or replace function public.fn_carimbo_profiles() returns trigger
  language plpgsql set search_path = public
as $$ begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  new.created_at := old.created_at;
  new.id := old.id;
  return new;
end $$;
create or replace trigger profiles_carimbo before update on public.profiles
  for each row execute function public.fn_carimbo_profiles();

-- ---------------------------------------------------------------------
-- 5) Regras de conteúdo por setor em pcp_estado (o banco confere o que mudou dentro do bloco)
--    - produção: em 'ops' só lança produzido/refugo/status de OPs que já existem; não cria nem exclui OP;
--      não diminui o que já foi apontado.
--    - recados ('feed'), histórico ('log') e paradas: só incluir; ninguém (fora o admin) apaga registros antigos.
--    - assinaturas ('sig'): 'prod' só Produção/PCP; 'qual' (aprovação/bloqueio da Qualidade) só Qualidade;
--      assinatura dada não pode ser trocada nem retirada (fora o admin).
--    - exclusão: só pela função pcp_excluir (exclusão lógica); a chave não pode ser trocada pelo navegador.
-- ---------------------------------------------------------------------
create or replace function public.pcp_negar(msg text) returns void
  language plpgsql as $$ begin raise exception '%', msg using errcode = '42501'; end $$;

create or replace function public.pcp_estado_regras() returns trigger
  language plpgsql security definer set search_path = public
as $$
declare
  s text := public.pcp_setor();
  excluindo boolean := coalesce(current_setting('pcp.excluindo', true), '') = '1';
  n_old int; n_new int; e jsonb; o jsonb; fixos text[]; op text; k text;
begin
  -- chamadas internas do servidor (sem usuário logado, ex.: SQL Editor) passam
  if auth.uid() is null then return new; end if;
  if s is null then perform public.pcp_negar('Usuário inativo ou sem perfil no PCP'); end if;

  if tg_op = 'INSERT' then
    -- upsert de uma chave que já existe: quem confere é a regra de UPDATE
    if exists (select 1 from public.pcp_estado where chave = new.chave) then return new; end if;
    new.deleted_at := null; new.deleted_by := null;
    if new.chave like 'lixeira:%' then perform public.pcp_negar('Chave reservada'); end if;
    if s = 'producao' and new.chave = 'ops' then perform public.pcp_negar('Produção não pode criar ordens de produção'); end if;
    if new.chave = 'sig' and s <> 'admin' then
      for op, k in select a.key, b.key from jsonb_each(new.dados) a, jsonb_each(a.value) b loop
        if k = 'qual' and s <> 'qualidade' then perform public.pcp_negar('Só a Qualidade aprova ou bloqueia o lote'); end if;
        if k = 'prod' and s not in ('producao','pcp') then perform public.pcp_negar('Só Produção ou PCP assinam a separação'); end if;
        if k not in ('qual','prod') then perform public.pcp_negar('Assinatura inválida'); end if;
      end loop;
    end if;
    return new;
  end if;

  -- UPDATE
  if new.chave <> old.chave or new.deleted_at is distinct from old.deleted_at or new.deleted_by is distinct from old.deleted_by then
    if not excluindo then perform public.pcp_negar('Exclusão ou troca de chave só pelo sistema'); end if;
    return new;
  end if;
  if s = 'admin' then return new; end if;

  if new.chave = 'ops' and s = 'producao' then
    if jsonb_typeof(new.dados) <> 'array' then perform public.pcp_negar('Formato inválido'); end if;
    n_old := jsonb_array_length(old.dados); n_new := jsonb_array_length(new.dados);
    if n_old <> n_new then perform public.pcp_negar('Produção não pode criar nem excluir ordens de produção'); end if;
    for e in select x from jsonb_array_elements(new.dados) x loop
      select x into o from jsonb_array_elements(old.dados) x where x->>'id' = e->>'id' limit 1;
      if o is null then perform public.pcp_negar('Produção não pode criar ordens de produção'); end if;
      fixos := array['pr','rf','st'];
      if o->'dt' is null then fixos := fixos || array['dt','d']; end if;   -- dados antigos sem data: a tela completa
      if (e - fixos) <> (o - fixos) then
        perform public.pcp_negar('Produção só pode lançar produzido, refugo e status da OP ' || coalesce(e->>'id',''));
      end if;
      if coalesce((e->>'pr')::numeric,0) < coalesce((o->>'pr')::numeric,0)
         or coalesce((e->>'rf')::numeric,0) < coalesce((o->>'rf')::numeric,0) then
        perform public.pcp_negar('Apontamentos já lançados não podem ser diminuídos');
      end if;
      if e->>'st' is distinct from o->>'st' and e->>'st' not in ('Em produção','Concluída') then
        perform public.pcp_negar('Produção não pode mudar o status da OP para ' || coalesce(e->>'st',''));
      end if;
    end loop;
  end if;

  if new.chave in ('feed','log') then           -- itens novos entram no começo da lista
    n_old := coalesce(jsonb_array_length(old.dados),0); n_new := coalesce(jsonb_array_length(new.dados),0);
    if n_new < n_old or (select coalesce(jsonb_agg(x order by i), '[]'::jsonb)
                           from jsonb_array_elements(new.dados) with ordinality t(x,i) where i > n_new - n_old) <> old.dados then
      perform public.pcp_negar('Registros antigos não podem ser alterados nem apagados');
    end if;
  end if;

  if new.chave = 'paradas' then                -- paradas novas entram no fim da lista
    n_old := coalesce(jsonb_array_length(old.dados),0); n_new := coalesce(jsonb_array_length(new.dados),0);
    if n_new < n_old or (select coalesce(jsonb_agg(x order by i), '[]'::jsonb)
                           from jsonb_array_elements(new.dados) with ordinality t(x,i) where i <= n_old) <> old.dados then
      perform public.pcp_negar('Paradas já registradas não podem ser alteradas nem apagadas');
    end if;
  end if;

  if new.chave = 'sig' then
    for op, k in select a.key, b.key from jsonb_each(old.dados) a, jsonb_each(a.value) b loop
      if (new.dados->op->k) is distinct from (old.dados->op->k) then
        perform public.pcp_negar('Assinatura já registrada não pode ser trocada nem retirada');
      end if;
    end loop;
    for op, k in select a.key, b.key from jsonb_each(new.dados) a, jsonb_each(a.value) b loop
      if old.dados->op->k is null then
        if k = 'qual' and s <> 'qualidade' then perform public.pcp_negar('Só a Qualidade aprova ou bloqueia o lote'); end if;
        if k = 'prod' and s not in ('producao','pcp') then perform public.pcp_negar('Só Produção ou PCP assinam a separação'); end if;
        if k not in ('qual','prod') then perform public.pcp_negar('Assinatura inválida'); end if;
      end if;
    end loop;
  end if;

  return new;
end $$;
create or replace trigger pcp_estado_regras before insert or update on public.pcp_estado
  for each row execute function public.pcp_estado_regras();

-- Exclusão lógica: a linha vai para a "lixeira" (chave renomeada + deleted_at/deleted_by). Nada é removido.
create or replace function public.pcp_excluir(chaves text[]) returns integer
  language plpgsql security definer set search_path = public
as $$
declare k text; n int := 0;
begin
  if not public.pcp_autorizado() then perform public.pcp_negar('Sem acesso ao PCP'); end if;
  perform set_config('pcp.excluindo', '1', true);
  foreach k in array coalesce(chaves, '{}') loop
    if not (k like 'ped:%' or k like 'foto:%') then perform public.pcp_negar('Só pedidos e fotos podem ser excluídos'); end if;
    if not public.pcp_pode_gravar(k) then perform public.pcp_negar('Seu setor não pode excluir ' || k); end if;
    update public.pcp_estado
       set chave = 'lixeira:' || to_char(clock_timestamp() at time zone 'utc', 'YYYYMMDDHH24MISSUS') || ':' || chave,
           deleted_at = now(), deleted_by = auth.uid()
     where chave = k and deleted_at is null;
    n := n + (case when found then 1 else 0 end);
  end loop;
  perform set_config('pcp.excluindo', '', true);
  return n;
end $$;
revoke all on function public.pcp_excluir(text[]) from public, anon;
grant execute on function public.pcp_excluir(text[]) to authenticated;

-- Admin: "apagar" dados de teste também vira exclusão lógica
create or replace function public.pcp_apagar_dados(senha text, grupos text[]) returns integer
  language plpgsql security definer set search_path = public, extensions
as $$
declare n integer;
begin
  if not public.pcp_eh_admin() then perform public.pcp_negar('Só administradores podem apagar dados'); end if;
  if not public.pcp_senha_admin_ok(senha) then perform public.pcp_negar('Senha de administrador incorreta'); end if;
  perform set_config('pcp.excluindo', '1', true);
  update public.pcp_estado
     set chave = 'lixeira:' || to_char(clock_timestamp() at time zone 'utc', 'YYYYMMDDHH24MISSUS') || ':' || chave,
         deleted_at = now(), deleted_by = auth.uid()
   where deleted_at is null
     and (('pedidos'  = any(grupos) and chave like 'ped:%')
       or ('fotos'    = any(grupos) and chave like 'foto:%')
       or ('producao' = any(grupos) and chave in ('ops','paradas','feed','log','sig')));
  get diagnostics n = row_count;
  perform set_config('pcp.excluindo', '', true);
  return n;
end $$;
revoke all on function public.pcp_apagar_dados(text, text[]) from public, anon;
grant execute on function public.pcp_apagar_dados(text, text[]) to authenticated;

-- ---------------------------------------------------------------------
-- 6) Políticas RLS de pcp_estado, calendário e capacidade (por setor)
-- ---------------------------------------------------------------------
alter policy "pcp_estado: ler" on public.pcp_estado to authenticated
  using (deleted_at is null and public.pcp_pode_ler(chave));
alter policy "pcp_estado: incluir" on public.pcp_estado to authenticated
  with check (public.pcp_pode_gravar(chave));
alter policy "pcp_estado: alterar" on public.pcp_estado to authenticated
  using (deleted_at is null and public.pcp_pode_gravar(chave))
  with check (public.pcp_pode_gravar(chave) or coalesce(current_setting('pcp.excluindo', true), '') = '1');
alter policy "pcp_estado: apagar" on public.pcp_estado to authenticated using (false);  -- remoção física proibida
revoke all on public.pcp_estado from anon, authenticated;
grant select, insert, update on public.pcp_estado to authenticated;

-- capacidade: admin ou PCP com a tela Plano liberada
alter policy "pcp_capacidade: alterar (plano)" on public.pcp_capacidade to authenticated
  using (public.pcp_eh_admin() or (public.pcp_setor() = 'pcp' and public.pcp_pode_tela('plano')))
  with check (public.pcp_eh_admin() or (public.pcp_setor() = 'pcp' and public.pcp_pode_tela('plano')));

-- ---------------------------------------------------------------------
-- 7) Trilha de auditoria imutável
-- ---------------------------------------------------------------------
create table if not exists public.audit_logs (
  id         bigint generated always as identity primary key,
  em         timestamptz not null default now(),          -- gravado em UTC
  usuario    uuid,                                         -- auth.uid() de quem fez
  setor      text,
  tabela     text not null,
  operacao   text not null check (operacao in ('INSERT','UPDATE','DELETE')),
  registro   text,                                         -- chave / id da linha
  antes      jsonb,                                        -- OLD
  depois     jsonb                                         -- NEW
);
create index if not exists audit_logs_em on public.audit_logs (em desc);
create index if not exists audit_logs_registro on public.audit_logs (tabela, registro);
alter table public.audit_logs enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='audit_logs' and policyname='audit_logs: ler (admin e qualidade)') then
    create policy "audit_logs: ler (admin e qualidade)" on public.audit_logs for select to authenticated
      using (public.pcp_setor() in ('admin','qualidade'));
  end if;
end $$;
revoke all on public.audit_logs from public, anon, authenticated;
grant select on public.audit_logs to authenticated;

-- Tira do log o que é muito pesado (PDF do pedido e a imagem da foto), guardando só um marcador
create or replace function public.pcp_auditoria_enxuga(j jsonb) returns jsonb
  language sql immutable as $$
  select case
    when j is null then null
    when j ? 'dados' and jsonb_typeof(j->'dados') = 'object' and (j->'dados'->>'pdf') is not null
      then jsonb_set(j, '{dados,pdf}', '"[PDF omitido]"')
    when j ? 'dados' and jsonb_typeof(j->'dados') = 'object' and (j->'dados') ? 'u' and length(j->'dados'->>'u') > 2000
      then jsonb_set(j, '{dados,u}', '"[imagem omitida]"')
    else j end $$;

create or replace function public.fn_registrar_auditoria() returns trigger
  language plpgsql security definer set search_path = public
as $$
declare chave_col text := coalesce(tg_argv[0], 'id'); a jsonb; d jsonb;
begin
  if tg_op in ('UPDATE','DELETE') then a := public.pcp_auditoria_enxuga(to_jsonb(old)); end if;
  if tg_op in ('INSERT','UPDATE') then d := public.pcp_auditoria_enxuga(to_jsonb(new)); end if;
  if tg_op = 'UPDATE' and a is not distinct from d then return null; end if;
  insert into public.audit_logs (usuario, setor, tabela, operacao, registro, antes, depois)
  values (auth.uid(), public.pcp_setor(), tg_table_name, tg_op, coalesce(d, a)->>chave_col, a, d);
  return null;
end $$;

create or replace trigger auditoria after insert or update or delete on public.pcp_estado
  for each row execute function public.fn_registrar_auditoria('chave');
create or replace trigger auditoria after insert or update or delete on public.profiles
  for each row execute function public.fn_registrar_auditoria('id');
create or replace trigger auditoria after insert or update or delete on public.pcp_calendario
  for each row execute function public.fn_registrar_auditoria('data');
create or replace trigger auditoria after insert or update or delete on public.pcp_capacidade
  for each row execute function public.fn_registrar_auditoria('setor');
create or replace trigger auditoria after insert or update or delete on public.pcp_versao
  for each row execute function public.fn_registrar_auditoria('versao');

-- Ninguém altera nem remove o log (nem pelo SQL Editor sem desligar o gatilho de propósito)
create or replace function public.fn_auditoria_imutavel() returns trigger
  language plpgsql as $$ begin
  raise exception 'A trilha de auditoria não pode ser alterada nem apagada' using errcode = '42501';
end $$;
create or replace trigger audit_logs_imutavel before update or delete on public.audit_logs
  for each row execute function public.fn_auditoria_imutavel();
create or replace trigger audit_logs_sem_truncate before truncate on public.audit_logs
  for each statement execute function public.fn_auditoria_imutavel();

-- ---------------------------------------------------------------------
-- 8) Storage: bucket privado fotos-produtos
--    Ler: usuários ativos. Enviar/atualizar: admin, pcp e qualidade.
--    Só JPEG/PNG/WEBP, até 2 MB (o próprio Storage recusa o resto). Sem remoção (histórico).
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('fotos-produtos', 'fotos-produtos', false, 2097152, array['image/jpeg','image/png','image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
                               allowed_mime_types = excluded.allowed_mime_types;

do $$ begin
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='fotos-produtos: ler') then
    create policy "fotos-produtos: ler" on storage.objects for select to authenticated
      using (bucket_id = 'fotos-produtos' and public.pcp_autorizado());
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='fotos-produtos: enviar') then
    create policy "fotos-produtos: enviar" on storage.objects for insert to authenticated
      with check (bucket_id = 'fotos-produtos'
                  and public.pcp_setor() in ('admin','pcp','qualidade')
                  and lower(storage.extension(name)) in ('jpg','jpeg','png','webp'));
  end if;
  if not exists (select 1 from pg_policies where schemaname='storage' and tablename='objects' and policyname='fotos-produtos: atualizar') then
    create policy "fotos-produtos: atualizar" on storage.objects for update to authenticated
      using (bucket_id = 'fotos-produtos' and public.pcp_setor() in ('admin','pcp','qualidade'))
      with check (bucket_id = 'fotos-produtos'
                  and public.pcp_setor() in ('admin','pcp','qualidade')
                  and lower(storage.extension(name)) in ('jpg','jpeg','png','webp'));
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 9) RLS em TODAS as tabelas do esquema public e bloqueio total do papel anon
--    Exceção consciente: pcp_versao (só o número da versão em uso) continua legível sem login,
--    para o site abrir direto na versão escolhida pelo admin.
-- ---------------------------------------------------------------------
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('revoke all on public.%I from anon', t.tablename);
  end loop;
end $$;
revoke all on all sequences in schema public from anon;
revoke execute on all functions in schema public from public, anon;
grant select on public.pcp_versao to anon;

-- funções usadas pelas regras e pela tela
grant execute on function public.pcp_setor(), public.pcp_autorizado(), public.pcp_eh_admin(),
  public.pcp_pode_tela(text), public.pcp_pode_gravar(text), public.pcp_pode_ler(text),
  public.pcp_definir_versao(text), public.pcp_listar_usuarios(), public.pcp_definir_acesso(uuid, text[], boolean)
  to authenticated;

-- funções internas (gatilhos e auxiliares) não podem ser chamadas pelo site
revoke execute on function public.fn_registrar_auditoria(), public.handle_new_user(), public.pcp_estado_regras(),
  public.pcp_estado_carimbo(), public.fn_carimbo_profiles(), public.fn_auditoria_imutavel(), public.pcp_negar(text),
  public.pcp_auditoria_enxuga(jsonb), public.pcp_senha_admin_ok(text), public.pcp_login_salvar(text, text, text, text)
  from public, anon, authenticated;
do $$ begin
  if exists (select 1 from pg_proc where proname = 'pcp_criar_usuario' and pronargs = 5 and pronamespace = 'public'::regnamespace) then
    revoke execute on function public.pcp_criar_usuario(text, text, text, text, text) from public, anon, authenticated;
  end if;
end $$;
alter function public.fn_auditoria_imutavel() set search_path = public;
alter function public.pcp_auditoria_enxuga(jsonb) set search_path = public;
alter function public.pcp_negar(text) set search_path = public;

-- objetos criados no futuro também nascem sem acesso para anon (e funções novas sem acesso para ninguém até liberar)
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;

-- =====================================================================
-- Conferência rápida (rode à parte):
--   select tablename, rowsecurity from pg_tables where schemaname = 'public';
--   select * from public.audit_logs order by em desc limit 20;
-- =====================================================================
