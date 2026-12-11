-- =====================================================================
-- PCP Don Jaime · Projeto 2 "Dados seguros e com histórico" (versão 1.9)
-- Banco Neemias · 11/12/2026
--
-- Rode DEPOIS de schema.sql e schema_seguranca.sql. Pode rodar de novo sem estragar nada
-- (idempotente). Nada é removido de verdade (só exclusão lógica).
--
-- O que muda:
--  1) Tabelas separadas: ordens_producao, apontamentos, paradas, recados, diario_producao,
--     pedidos_compra e recebimentos (uma linha por registro, com quem criou/alterou e quando).
--  2) Salvar sem sobrescrever: pcp_salvar junta campo a campo o que cada usuário mudou
--     (dois usuários mexendo na mesma OP não apagam a mudança um do outro).
--     Apontamento soma no servidor (pcp_apontar): dois apontamentos juntos somam os dois.
--  3) Regras de acesso pelo setor E pelas telas liberadas na aba Admin.
--  4) Histórico por registro: pcp_historico mostra quem mudou cada campo.
--  5) Compatibilidade: as versões até a 1.8 continuam lendo/gravando pcp_estado; os gatilhos
--     mantêm os dois lados iguais (espelho), para dar para voltar de versão sem perder nada.
--  6) Cópia de segurança diária (pg_cron, 30 dias) e restauração (pcp_restaurar, só no SQL Editor).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0) Cópia do estado atual antes da migração
-- ---------------------------------------------------------------------
create table if not exists public.backup_20261211_projeto2_pcp_estado as table public.pcp_estado;
alter table public.backup_20261211_projeto2_pcp_estado enable row level security;
revoke all on public.backup_20261211_projeto2_pcp_estado from anon, authenticated;

create extension if not exists pgcrypto with schema extensions;

-- número a partir de texto, sem dar erro
create or replace function public.pcp_num(t text) returns numeric
  language sql immutable set search_path = public
as $$ select case when t ~ '^\s*-?[0-9]+(\.[0-9]+)?([eE][-+]?[0-9]+)?\s*$' then t::numeric end $$;

-- ---------------------------------------------------------------------
-- 1) Tabelas
--    Colunas comuns: versao, criado_em/por, atualizado_em/por, deleted_at/by (exclusão lógica), seq (ordem)
-- ---------------------------------------------------------------------
create table if not exists public.ordens_producao (
  id             text primary key check (length(id) between 1 and 40),
  dados          jsonb not null check (jsonb_typeof(dados) = 'object'),
  sku            text    generated always as (dados->>'sku') stored,
  setor_producao text    generated always as (dados->>'s') stored,
  dia            text    generated always as (dados->>'dt') stored,
  status         text    generated always as (dados->>'st') stored,
  qtd_kg         numeric generated always as (public.pcp_num(dados->>'qtd')) stored,
  produzido_kg   numeric generated always as (public.pcp_num(dados->>'pr')) stored,
  refugo_kg      numeric generated always as (public.pcp_num(dados->>'rf')) stored,
  versao int not null default 1, seq bigint generated always as identity,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  deleted_at timestamptz, deleted_by uuid
);

create table if not exists public.apontamentos (
  id        text primary key default gen_random_uuid()::text check (length(id) between 1 and 64),
  op_id     text not null references public.ordens_producao(id),
  kg        numeric not null check (kg >= 0),
  refugo    numeric not null default 0 check (refugo >= 0),
  origem    text not null default 'tela',
  versao int not null default 1, seq bigint generated always as identity,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  deleted_at timestamptz, deleted_by uuid
);
create index if not exists apontamentos_op on public.apontamentos (op_id);

create table if not exists public.paradas (
  id        text primary key check (length(id) between 1 and 64),
  dados     jsonb not null check (jsonb_typeof(dados) = 'object'),
  setor     text    generated always as (dados->>'s') stored,
  minutos   numeric generated always as (public.pcp_num(dados->>'min')) stored,
  motivo    text    generated always as (dados->>'mot') stored,
  dia       text    generated always as (dados->>'dt') stored,
  versao int not null default 1, seq bigint generated always as identity,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  deleted_at timestamptz, deleted_by uuid
);

create table if not exists public.recados (               -- "Integração entre áreas" (antigo bloco feed)
  id        text primary key check (length(id) between 1 and 64),
  area      text not null check (length(area) between 1 and 60),
  texto     text not null check (length(texto) between 1 and 2000),
  hora      text check (hora is null or length(hora) <= 10),
  versao int not null default 1, seq bigint generated always as identity,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  deleted_at timestamptz, deleted_by uuid
);

create table if not exists public.diario_producao (       -- linhas do histórico do apontamento (antigo bloco log)
  id        text primary key check (length(id) between 1 and 64),
  texto     text not null check (length(texto) between 1 and 1000),
  versao int not null default 1, seq bigint generated always as identity,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  deleted_at timestamptz, deleted_by uuid
);

create table if not exists public.pedidos_compra (
  id         text primary key check (length(id) between 1 and 64),
  dados      jsonb not null check (jsonb_typeof(dados) = 'object'),   -- sem os recebimentos (ficam na tabela recebimentos)
  numero     text generated always as (dados->>'num') stored,
  fornecedor text generated always as (dados->>'forn') stored,
  previsto   text generated always as (dados->>'prev') stored,
  versao int not null default 1, seq bigint generated always as identity,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  deleted_at timestamptz, deleted_by uuid
);

create table if not exists public.recebimentos (
  id        text primary key check (length(id) between 1 and 64),
  pedido_id text not null references public.pedidos_compra(id),
  item      int  not null default 0 check (item >= 0),
  data      text not null check (data ~ '^\d{4}-\d{2}-\d{2}$'),
  qtd       numeric not null check (qtd > 0),
  preco     numeric,
  nf        text check (nf is null or length(nf) <= 40),
  versao int not null default 1, seq bigint generated always as identity,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  deleted_at timestamptz, deleted_by uuid
);
create index if not exists recebimentos_pedido on public.recebimentos (pedido_id);

-- ---------------------------------------------------------------------
-- 2) Permissões: setor + telas liberadas na aba Admin
-- ---------------------------------------------------------------------
create or replace function public.pcp_pode_tela_algum(t text[]) returns boolean
  language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles
                     where id = auth.uid() and ativo and (setor = 'admin' or coalesce(telas, '{}') && t)) $$;

-- Quem grava em cada tabela nova
create or replace function public.pcp_pode(tabela text) returns boolean
  language plpgsql stable security definer set search_path = public
as $$
declare s text := public.pcp_setor();
begin
  if s is null then return false; end if;
  if s = 'admin' then return true; end if;
  return case tabela
    when 'ordens_producao' then s = 'pcp' and public.pcp_pode_tela_algum(array['plano','ordens','calculo','produtos','areas'])
    when 'apontamentos'    then s in ('pcp','producao') and public.pcp_pode_tela_algum(array['apontamento'])
    when 'paradas'         then s in ('pcp','producao','manutencao') and public.pcp_pode_tela_algum(array['apontamento'])
    when 'diario_producao' then s in ('pcp','producao','manutencao') and public.pcp_pode_tela_algum(array['apontamento'])
    when 'recados'         then true
    when 'pedidos_compra'  then s in ('pcp','compras') and public.pcp_pode_tela_algum(array['pedidos'])
    when 'recebimentos'    then s in ('pcp','compras') and public.pcp_pode_tela_algum(array['pedidos'])
    else false end;
end $$;

-- Quem lê cada tabela nova (pedidos têm preços e fornecedores)
create or replace function public.pcp_pode_ler_tabela(tabela text) returns boolean
  language plpgsql stable security definer set search_path = public
as $$
declare s text := public.pcp_setor();
begin
  if s is null then return false; end if;
  if tabela in ('pedidos_compra','recebimentos') then return s in ('admin','pcp','compras','qualidade'); end if;
  return true;
end $$;

-- Blocos antigos (pcp_estado): agora também conferem as telas liberadas
create or replace function public.pcp_pode_gravar(k text) returns boolean
  language plpgsql stable security definer set search_path = public
as $$
declare s text := public.pcp_setor();
begin
  if s is null then return false; end if;
  if s = 'admin' then return true; end if;
  return case
    when k = 'ops'        then s in ('pcp','producao') and public.pcp_pode_tela_algum(array['plano','ordens','calculo','produtos','areas','apontamento'])
    when k = 'paradas'    then s in ('pcp','producao','manutencao') and public.pcp_pode_tela_algum(array['apontamento'])
    when k = 'log'        then s in ('pcp','producao','manutencao') and public.pcp_pode_tela_algum(array['apontamento'])
    when k = 'feed'       then true
    when k = 'frm'        then s in ('pcp','producao','qualidade') and public.pcp_pode_tela_algum(array['formulario'])
    when k = 'sig'        then s in ('pcp','producao','qualidade') and public.pcp_pode_tela_algum(array['formulario'])
    when k = 'mat'        then s in ('pcp','compras') and public.pcp_pode_tela_algum(array['materiais'])
    when k = 'perdas'     then s = 'pcp' and public.pcp_pode_tela_algum(array['produtos','calculo'])
    when k = 'colecoes'   then true
    when k like 'ped:%'   then s in ('pcp','compras') and public.pcp_pode_tela_algum(array['pedidos'])
    when k like 'foto:%'  then s in ('pcp','qualidade') and public.pcp_pode_tela_algum(array['fotos','produtos','formulario'])
    else false end;
end $$;

-- ---------------------------------------------------------------------
-- 3) Carimbo (quem/quando) e proteção da exclusão lógica nas tabelas novas
-- ---------------------------------------------------------------------
create or replace function public.pcp_flag(n text) returns boolean
  language sql stable as $$ select coalesce(current_setting('pcp.' || n, true), '') = '1' $$;

create or replace function public.pcp_carimbo_tabela() returns trigger
  language plpgsql set search_path = public
as $$
declare u uuid := auth.uid();
begin
  if tg_op = 'INSERT' then
    new.versao := 1;
    if u is not null then                      -- usuário do site: o banco decide quem e quando
      new.criado_em := now(); new.criado_por := u;
      new.atualizado_em := now(); new.atualizado_por := u;
      if not (public.pcp_flag('sincronizando') or public.pcp_flag('excluindo')) then
        new.deleted_at := null; new.deleted_by := null;
      end if;
    else                                       -- servidor (migração/restauração): mantém o que veio
      new.criado_em := coalesce(new.criado_em, now());
      new.atualizado_em := coalesce(new.atualizado_em, now());
    end if;
    return new;
  end if;
  -- UPDATE
  if new.id <> old.id then perform public.pcp_negar('O número do registro não pode ser trocado'); end if;
  if u is not null and (new.deleted_at is distinct from old.deleted_at or new.deleted_by is distinct from old.deleted_by)
     and not (public.pcp_flag('excluindo') or public.pcp_flag('sincronizando')) then
    perform public.pcp_negar('Exclusão só pelo sistema');
  end if;
  new.versao := old.versao + 1;
  new.criado_em := old.criado_em; new.criado_por := old.criado_por;
  new.atualizado_em := now(); new.atualizado_por := coalesce(u, new.atualizado_por);
  return new;
end $$;

do $$ declare t text; begin
  foreach t in array array['ordens_producao','apontamentos','paradas','recados','diario_producao','pedidos_compra','recebimentos'] loop
    execute format('create or replace trigger carimbo before insert or update on public.%I for each row execute function public.pcp_carimbo_tabela()', t);
    execute format('create or replace trigger auditoria after insert or update or delete on public.%I for each row execute function public.fn_registrar_auditoria(''id'')', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t||': ler') then
      execute format('create policy %I on public.%I for select to authenticated using (deleted_at is null and public.pcp_pode_ler_tabela(%L))', t||': ler', t, t);
    end if;
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
  -- tabelas "só incluir" pelo site (o resto só pelas funções abaixo)
  foreach t in array array['paradas','recados','diario_producao','recebimentos'] loop
    execute format('grant insert on public.%I to authenticated', t);
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t||': incluir') then
      execute format('create policy %I on public.%I for insert to authenticated with check (public.pcp_pode(%L))', t||': incluir', t, t);
    end if;
  end loop;
end $$;

-- Auditoria: não registra o espelho (cópia automática para as versões antigas) nem a migração
create or replace function public.fn_registrar_auditoria() returns trigger
  language plpgsql security definer set search_path = public
as $$
declare chave_col text := coalesce(tg_argv[0], 'id'); a jsonb; d jsonb;
begin
  if public.pcp_flag('migrando') then return null; end if;
  if tg_table_name = 'pcp_estado' and public.pcp_flag('espelho') then return null; end if;
  if tg_op in ('UPDATE','DELETE') then a := public.pcp_auditoria_enxuga(to_jsonb(old)); end if;
  if tg_op in ('INSERT','UPDATE') then d := public.pcp_auditoria_enxuga(to_jsonb(new)); end if;
  if tg_op = 'UPDATE' and (a - array['versao','atualizado_em']) is not distinct from (d - array['versao','atualizado_em']) then return null; end if;
  insert into public.audit_logs (usuario, setor, tabela, operacao, registro, antes, depois)
  values (auth.uid(), public.pcp_setor(), tg_table_name, tg_op, coalesce(d, a)->>chave_col, a, d);
  return null;
end $$;

-- Regras de pcp_estado: o espelho (servidor) passa direto
do $$ begin
  -- injeta o "passa direto" no começo da função de regras existente, sem reescrevê-la
  if position('pcp_flag(''espelho'')' in pg_get_functiondef('public.pcp_estado_regras'::regproc)) = 0 then
    execute replace(pg_get_functiondef('public.pcp_estado_regras'::regproc),
      'if auth.uid() is null then return new; end if;',
      'if auth.uid() is null or public.pcp_flag(''espelho'') then return new; end if;');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 4) Junta mudanças campo a campo (base = o que o usuário viu; meu = o que ele mandou; atual = banco)
--    Campo que só um mudou: fica a mudança dele. Campo que os dois mudaram diferente: fica o último
--    e o nome do campo volta em "c" (conflitos), para a tela avisar.
-- ---------------------------------------------------------------------
create or replace function public.pcp_mesclar(base jsonb, meu jsonb, atual jsonb, caminho text default '')
  returns jsonb language plpgsql immutable set search_path = public
as $$
declare k text; sub jsonb; r jsonb; conf jsonb := '[]'::jsonb;
begin
  if meu is not distinct from base then
    return case when atual is null then jsonb_build_object('c', conf) else jsonb_build_object('v', atual, 'c', conf) end;
  end if;
  if atual is not distinct from base or atual is not distinct from meu then
    return case when meu is null then jsonb_build_object('c', conf) else jsonb_build_object('v', meu, 'c', conf) end;
  end if;
  if jsonb_typeof(base) = 'object' and jsonb_typeof(meu) = 'object' and jsonb_typeof(atual) = 'object' then
    r := atual;
    for k in select jsonb_object_keys(base) union select jsonb_object_keys(meu) union select jsonb_object_keys(atual) loop
      sub := public.pcp_mesclar(base->k, meu->k, atual->k, caminho || case when caminho = '' then '' else '.' end || k);
      if sub ? 'v' then r := jsonb_set(r, array[k], sub->'v', true); else r := r - k; end if;
      conf := conf || (sub->'c');
    end loop;
    return jsonb_build_object('v', r, 'c', conf);
  end if;
  -- os dois mudaram o mesmo campo: fica o de quem salvou por último
  conf := conf || to_jsonb(case when caminho = '' then '(registro)' else caminho end);
  return case when meu is null then jsonb_build_object('c', conf) else jsonb_build_object('v', meu, 'c', conf) end;
end $$;

-- ---------------------------------------------------------------------
-- 5) Funções que o site chama
-- ---------------------------------------------------------------------
-- Salvar OP ou pedido de compra sem sobrescrever o que outro usuário mudou
create or replace function public.pcp_salvar(tabela text, p_id text, base jsonb, novo jsonb)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare ex boolean; atual jsonb; del timestamptz; m jsonb; nid text := p_id; ren boolean := false; tentativa int := 0;
begin
  if tabela not in ('ordens_producao','pedidos_compra') then perform public.pcp_negar('Tabela inválida'); end if;
  if not public.pcp_pode(tabela) then
    perform public.pcp_negar(case tabela when 'ordens_producao'
      then 'Seu setor ou suas telas liberadas não permitem alterar ordens de produção'
      else 'Seu setor ou suas telas liberadas não permitem alterar pedidos de compra' end);
  end if;
  if nid is null or length(nid) not between 1 and 40 then perform public.pcp_negar('Número inválido'); end if;
  if novo is null or jsonb_typeof(novo) <> 'object' then perform public.pcp_negar('Formato inválido'); end if;
  if tabela = 'pedidos_compra' then novo := novo - 'rec'; base := base - 'rec'; end if;

  execute format('select true, dados, deleted_at from public.%I where id = $1 for update', tabela)
    into ex, atual, del using nid;

  if ex and del is not null then perform public.pcp_negar('Este registro foi excluído por outro usuário'); end if;

  if ex is null or (ex and base is null) then
    -- registro novo (ou o número já foi usado por outro usuário ao mesmo tempo: a OP ganha o próximo número)
    loop
      if ex and base is null then
        if tabela <> 'ordens_producao' then perform public.pcp_negar('Já existe um registro com este número'); end if;
        select 'OP-' || (greatest(2300, coalesce(max(public.pcp_num(nullif(regexp_replace(id, '\D', '', 'g'), ''))), 0)) + 1)::bigint
          into nid from public.ordens_producao;
        ren := true;
      end if;
      if tabela = 'ordens_producao' then novo := jsonb_set(novo, '{id}', to_jsonb(nid)); end if;
      begin
        execute format('insert into public.%I (id, dados) values ($1, $2)', tabela) using nid, novo;
        exit;
      exception when unique_violation then
        tentativa := tentativa + 1; ex := true; base := null;
        if tentativa > 5 then perform public.pcp_negar('Não foi possível numerar o registro; tente de novo'); end if;
      end;
    end loop;
    return jsonb_build_object('id', nid, 'dados', novo, 'conflitos', '[]'::jsonb, 'renumerada', ren);
  end if;

  m := public.pcp_mesclar(base, novo, atual);
  if not (m ? 'v') or jsonb_typeof(m->'v') <> 'object' then perform public.pcp_negar('Formato inválido'); end if;
  if tabela = 'ordens_producao' then m := jsonb_set(m, '{v,id}', to_jsonb(nid)); end if;
  if (m->'v') is distinct from atual then
    execute format('update public.%I set dados = $1 where id = $2', tabela) using m->'v', nid;
  end if;
  return jsonb_build_object('id', nid, 'dados', m->'v', 'conflitos', m->'c', 'renumerada', false);
end $$;

-- Apontamento: soma no servidor, com a OP travada (dois apontamentos ao mesmo tempo somam os dois)
create or replace function public.pcp_apontar(p_op text, p_kg numeric, p_refugo numeric default 0, p_id text default null)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare d jsonb; pr numeric; rf numeric;
begin
  if not public.pcp_pode('apontamentos') then
    perform public.pcp_negar('Seu setor ou suas telas liberadas não permitem apontar produção');
  end if;
  if coalesce(p_kg, 0) <= 0 then perform public.pcp_negar('Informe o produzido'); end if;
  if coalesce(p_refugo, 0) < 0 then perform public.pcp_negar('Refugo inválido'); end if;
  select dados into d from public.ordens_producao where id = p_op and deleted_at is null for update;
  if d is null then perform public.pcp_negar('OP não encontrada'); end if;
  if p_id is not null and exists (select 1 from public.apontamentos where id = p_id) then return d; end if;  -- já gravado (reenvio)
  insert into public.apontamentos (id, op_id, kg, refugo) values (coalesce(p_id, gen_random_uuid()::text), p_op, p_kg, coalesce(p_refugo, 0));
  pr := coalesce(public.pcp_num(d->>'pr'), 0) + p_kg;
  rf := coalesce(public.pcp_num(d->>'rf'), 0) + coalesce(p_refugo, 0);
  d := d || jsonb_build_object('pr', pr, 'rf', rf,
         'st', case when pr >= coalesce(public.pcp_num(d->>'qtd'), 0) then 'Concluída' else 'Em produção' end);
  update public.ordens_producao set dados = d where id = p_op;
  return d;
end $$;

-- Exclusão lógica de um registro (vai para a lixeira; nada é removido)
create or replace function public.pcp_excluir_registro(tabela text, p_id text)
  returns boolean language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  if tabela not in ('ordens_producao','pedidos_compra','recebimentos') then perform public.pcp_negar('Tabela inválida'); end if;
  if not public.pcp_pode(tabela) then perform public.pcp_negar('Seu setor ou suas telas liberadas não permitem excluir este registro'); end if;
  perform set_config('pcp.excluindo', '1', true);
  execute format('update public.%I set deleted_at = now(), deleted_by = auth.uid() where id = $1 and deleted_at is null', tabela) using p_id;
  get diagnostics n = row_count;
  perform set_config('pcp.excluindo', '', true);
  return n > 0;
end $$;

-- Blocos que continuam em pcp_estado (frm, sig, mat, perdas): também juntam campo a campo.
-- Roda com as permissões do usuário (RLS e regras de pcp_estado continuam valendo).
create or replace function public.pcp_estado_mesclar(p_chave text, base jsonb, novo jsonb)
  returns jsonb language plpgsql security invoker set search_path = public
as $$
declare atual jsonb; m jsonb; n int;
begin
  if p_chave not in ('frm','sig','mat','perdas') then perform public.pcp_negar('Bloco inválido'); end if;
  if not public.pcp_pode_gravar(p_chave) then perform public.pcp_negar('Seu setor ou suas telas liberadas não permitem alterar estes dados'); end if;
  select dados into atual from public.pcp_estado where chave = p_chave and deleted_at is null for update;
  if not found then
    insert into public.pcp_estado (chave, dados) values (p_chave, novo);
    return jsonb_build_object('dados', novo, 'conflitos', '[]'::jsonb);
  end if;
  m := public.pcp_mesclar(base, novo, atual);
  if (m->'v') is distinct from atual then
    update public.pcp_estado set dados = m->'v' where chave = p_chave;
    get diagnostics n = row_count;
    if n = 0 then perform public.pcp_negar('Seu setor não pode alterar estes dados'); end if;
  end if;
  return jsonb_build_object('dados', m->'v', 'conflitos', m->'c');
end $$;

-- Histórico de um registro: quem mudou cada campo, quando, valor antigo e novo
create or replace function public.pcp_historico(tabela text, p_id text)
  returns table (em timestamptz, quem text, campo text, antes jsonb, depois jsonb)
  language plpgsql stable security definer set search_path = public
as $$
#variable_conflict use_column
declare inicio timestamptz;
begin
  if tabela not in ('ordens_producao','pedidos_compra') then perform public.pcp_negar('Tabela inválida'); end if;
  if not public.pcp_pode_ler_tabela(tabela) then perform public.pcp_negar('Sem acesso a este histórico'); end if;
  select min(o.criado_em) into inicio from public.ordens_producao o;
  return query
  with mud as (
    -- tabelas novas (desde a 1.9)
    select a.em, a.usuario, a.operacao, a.antes->'dados' as va, a.depois->'dados' as vd
      from public.audit_logs a where a.tabela = pcp_historico.tabela and a.registro = p_id
    union all
    -- antes da 1.9 as OPs ficavam no bloco 'ops': pega a OP dentro do bloco
    select a.em, a.usuario, 'UPDATE',
           (select x from jsonb_array_elements(case when jsonb_typeof(a.antes->'dados') = 'array' then a.antes->'dados' else '[]' end) x where x->>'id' = p_id limit 1),
           (select x from jsonb_array_elements(case when jsonb_typeof(a.depois->'dados') = 'array' then a.depois->'dados' else '[]' end) x where x->>'id' = p_id limit 1)
      from public.audit_logs a
     where pcp_historico.tabela = 'ordens_producao' and a.tabela = 'pcp_estado' and a.registro = 'ops'
       and (inicio is null or a.em < inicio)
  ),
  linhas as (
    select m.em, m.usuario, '(criada)'::text as campo, null::jsonb as antes, null::jsonb as depois
      from mud m where m.va is null and m.vd is not null
    union all
    select m.em, m.usuario, '(excluída)', null, null from mud m where m.va is not null and m.vd is null
    union all
    select m.em, m.usuario, k.key, m.va->k.key, m.vd->k.key
      from mud m cross join lateral (select jsonb_object_keys(m.va || m.vd) as key) k
     where m.va is not null and m.vd is not null and (m.va->k.key) is distinct from (m.vd->k.key)
    union all
    select ap.criado_em, ap.criado_por, 'apontamento', null,
           jsonb_build_object('kg', ap.kg, 'refugo', ap.refugo, 'origem', ap.origem)
      from public.apontamentos ap where pcp_historico.tabela = 'ordens_producao' and ap.op_id = p_id and ap.deleted_at is null
  )
  select l.em, coalesce(p.nome_completo, p.usuario, 'sistema'), l.campo,
         public.pcp_auditoria_enxuga(jsonb_build_object('dados', l.antes))->'dados',
         public.pcp_auditoria_enxuga(jsonb_build_object('dados', l.depois))->'dados'
    from linhas l left join public.profiles p on p.id = l.usuario
   order by l.em desc
   limit 300;
end $$;

-- ---------------------------------------------------------------------
-- 6) Espelho para as versões antigas (até a 1.8 leem pcp_estado)
-- ---------------------------------------------------------------------
create or replace function public.pcp_espelhar(bloco text) returns void
  language plpgsql security definer set search_path = public
as $$
declare d jsonb; ant text := coalesce(current_setting('pcp.espelho', true), '');
begin
  d := case bloco
    when 'ops'     then (select coalesce(jsonb_agg(dados order by seq), '[]') from public.ordens_producao where deleted_at is null)
    when 'paradas' then (select coalesce(jsonb_agg(dados order by seq), '[]') from public.paradas where deleted_at is null)
    when 'feed'    then (select coalesce(jsonb_agg(jsonb_build_object('a', area, 't', texto, 'h', coalesce(hora, '')) order by seq desc), '[]')
                           from public.recados where deleted_at is null)
    when 'log'     then (select coalesce(jsonb_agg(to_jsonb(texto) order by seq desc), '[]') from public.diario_producao where deleted_at is null)
  end;
  if d is null then return; end if;
  perform set_config('pcp.espelho', '1', true);
  insert into public.pcp_estado (chave, dados) values (bloco, d)
    on conflict (chave) do update set dados = excluded.dados where public.pcp_estado.dados is distinct from excluded.dados;
  perform set_config('pcp.espelho', ant, true);
end $$;

create or replace function public.pcp_espelhar_pedido(pid text) returns void
  language plpgsql security definer set search_path = public
as $$
declare d jsonb; del timestamptz; ant text := coalesce(current_setting('pcp.espelho', true), '');
        ant_x text := coalesce(current_setting('pcp.excluindo', true), '');
begin
  select dados, deleted_at into d, del from public.pedidos_compra where id = pid;
  if d is null then return; end if;
  perform set_config('pcp.espelho', '1', true);
  if del is not null then
    perform set_config('pcp.excluindo', '1', true);
    update public.pcp_estado
       set chave = 'lixeira:' || to_char(clock_timestamp() at time zone 'utc', 'YYYYMMDDHH24MISSUS') || ':' || chave,
           deleted_at = now(), deleted_by = auth.uid()
     where chave = 'ped:' || pid and deleted_at is null;
    perform set_config('pcp.excluindo', ant_x, true);
  else
    d := d || jsonb_build_object('rec', (select coalesce(jsonb_agg(jsonb_build_object('d', data, 'i', item, 'q', qtd, 'p', preco, 'nf', coalesce(nf, ''))
                                                                   order by data, seq), '[]')
                                           from public.recebimentos where pedido_id = pid and deleted_at is null));
    insert into public.pcp_estado (chave, dados) values ('ped:' || pid, d)
      on conflict (chave) do update set dados = excluded.dados where public.pcp_estado.dados is distinct from excluded.dados;
  end if;
  perform set_config('pcp.espelho', ant, true);
end $$;

create or replace function public.pcp_espelho_trg() returns trigger
  language plpgsql security definer set search_path = public
as $$ begin
  if public.pcp_flag('sincronizando') or public.pcp_flag('migrando') then return null; end if;
  perform public.pcp_espelhar(tg_argv[0]);
  return null;
end $$;

create or replace function public.pcp_espelho_pedido_trg() returns trigger
  language plpgsql security definer set search_path = public
as $$ begin
  if public.pcp_flag('sincronizando') or public.pcp_flag('migrando') then return null; end if;
  if tg_table_name = 'recebimentos' then perform public.pcp_espelhar_pedido(new.pedido_id);
  else perform public.pcp_espelhar_pedido(new.id); end if;
  return null;
end $$;

create or replace trigger espelho after insert or update on public.ordens_producao for each statement execute function public.pcp_espelho_trg('ops');
create or replace trigger espelho after insert or update on public.paradas         for each statement execute function public.pcp_espelho_trg('paradas');
create or replace trigger espelho after insert or update on public.recados         for each statement execute function public.pcp_espelho_trg('feed');
create or replace trigger espelho after insert or update on public.diario_producao for each statement execute function public.pcp_espelho_trg('log');
create or replace trigger espelho after insert or update on public.pedidos_compra  for each row execute function public.pcp_espelho_pedido_trg();
create or replace trigger espelho after insert or update on public.recebimentos    for each row execute function public.pcp_espelho_pedido_trg();

-- Caminho inverso: o que as versões antigas gravam em pcp_estado entra nas tabelas novas
-- (só a diferença entre o antes e o depois, juntando campo a campo)
create or replace function public.pcp_estado_sincronizar() returns trigger
  language plpgsql security definer set search_path = public
as $$
declare old_d jsonb; e jsonb; o jsonb; atual jsonb; m jsonb; n_old int; n_new int; i int; pid text; nid text; r jsonb;
        ant_s text := coalesce(current_setting('pcp.sincronizando', true), '');
begin
  if public.pcp_flag('espelho') or public.pcp_flag('migrando') or public.pcp_flag('sincronizando') then return null; end if;
  perform set_config('pcp.sincronizando', '1', true);

  if tg_op = 'UPDATE' and old.chave like 'ped:%' and new.chave like 'lixeira:%' then
    update public.pedidos_compra set deleted_at = now(), deleted_by = auth.uid() where id = substr(old.chave, 5) and deleted_at is null;
    perform set_config('pcp.sincronizando', ant_s, true);
    return null;
  end if;
  if new.deleted_at is not null or new.chave like 'lixeira:%'
     or not (new.chave in ('ops','paradas','feed','log') or new.chave like 'ped:%') then
    perform set_config('pcp.sincronizando', ant_s, true);
    return null;
  end if;
  old_d := case when tg_op = 'UPDATE' then old.dados end;

  if new.chave = 'ops' and jsonb_typeof(new.dados) = 'array' then
    for e in select x from jsonb_array_elements(new.dados) x loop
      continue when coalesce(e->>'id', '') = '' or jsonb_typeof(e) <> 'object';
      o := (select x from jsonb_array_elements(case when jsonb_typeof(old_d) = 'array' then old_d else '[]' end) x where x->>'id' = e->>'id' limit 1);
      atual := null;
      select dados into atual from public.ordens_producao where id = e->>'id' for update;
      if atual is null then
        insert into public.ordens_producao (id, dados) values (e->>'id', e)
          on conflict (id) do update set dados = excluded.dados, deleted_at = null, deleted_by = null;
      elsif e is distinct from o then
        m := public.pcp_mesclar(coalesce(o, atual), e, atual);
        if (m->'v') is distinct from atual then update public.ordens_producao set dados = m->'v' where id = e->>'id'; end if;
        if o is not null and (coalesce(public.pcp_num(e->>'pr'),0) > coalesce(public.pcp_num(o->>'pr'),0)
                              or coalesce(public.pcp_num(e->>'rf'),0) > coalesce(public.pcp_num(o->>'rf'),0)) then
          insert into public.apontamentos (id, op_id, kg, refugo, origem)
          values (gen_random_uuid()::text, e->>'id',
                  greatest(0, coalesce(public.pcp_num(e->>'pr'),0) - coalesce(public.pcp_num(o->>'pr'),0)),
                  greatest(0, coalesce(public.pcp_num(e->>'rf'),0) - coalesce(public.pcp_num(o->>'rf'),0)), 'versão anterior');
        end if;
      end if;
    end loop;
    for o in select x from jsonb_array_elements(case when jsonb_typeof(old_d) = 'array' then old_d else '[]' end) x
              where not exists (select 1 from jsonb_array_elements(new.dados) y where y->>'id' = x->>'id') loop
      update public.ordens_producao set deleted_at = now(), deleted_by = auth.uid() where id = o->>'id' and deleted_at is null;
    end loop;

  elsif new.chave = 'paradas' and jsonb_typeof(new.dados) = 'array' then
    n_old := case when jsonb_typeof(old_d) = 'array' then jsonb_array_length(old_d) else 0 end;
    n_new := jsonb_array_length(new.dados);
    if n_new > n_old then
      for i in n_old .. n_new - 1 loop
        e := new.dados->i;
        continue when jsonb_typeof(e) <> 'object';
        nid := coalesce(nullif(e->>'id', ''), gen_random_uuid()::text);
        insert into public.paradas (id, dados) values (nid, e || jsonb_build_object('id', nid)) on conflict (id) do nothing;
      end loop;
    end if;

  elsif new.chave in ('feed','log') and jsonb_typeof(new.dados) = 'array' then
    n_old := case when jsonb_typeof(old_d) = 'array' then jsonb_array_length(old_d) else 0 end;
    n_new := jsonb_array_length(new.dados);
    if n_new > n_old then
      for i in reverse (n_new - n_old - 1) .. 0 loop      -- itens novos ficam no começo; grava do mais antigo para o mais novo
        e := new.dados->i;
        if new.chave = 'feed' then
          continue when jsonb_typeof(e) <> 'object' or coalesce(e->>'t', '') = '';
          insert into public.recados (id, area, texto, hora)
          values (gen_random_uuid()::text, left(coalesce(nullif(e->>'a', ''), '—'), 60), left(e->>'t', 2000), left(e->>'h', 10));
        else
          continue when coalesce(e #>> '{}', '') = '';
          insert into public.diario_producao (id, texto) values (gen_random_uuid()::text, left(e #>> '{}', 1000));
        end if;
      end loop;
    end if;

  elsif new.chave like 'ped:%' and jsonb_typeof(new.dados) = 'object' then
    pid := substr(new.chave, 5);
    atual := null;
    select dados into atual from public.pedidos_compra where id = pid for update;
    if atual is null then
      insert into public.pedidos_compra (id, dados) values (pid, new.dados - 'rec')
        on conflict (id) do update set dados = excluded.dados, deleted_at = null, deleted_by = null;
    else
      m := public.pcp_mesclar(coalesce(old_d - 'rec', atual), new.dados - 'rec', atual);
      if (m->'v') is distinct from atual then update public.pedidos_compra set dados = m->'v' where id = pid; end if;
    end if;
    -- recebimentos incluídos
    for r in (select x from jsonb_array_elements(case when jsonb_typeof(new.dados->'rec') = 'array' then new.dados->'rec' else '[]' end) x)
             except all
             (select x from jsonb_array_elements(case when jsonb_typeof(old_d->'rec') = 'array' then old_d->'rec' else '[]' end) x) loop
      continue when coalesce(public.pcp_num(r->>'q'), 0) <= 0 or coalesce(r->>'d', '') !~ '^\d{4}-\d{2}-\d{2}$';
      insert into public.recebimentos (id, pedido_id, item, data, qtd, preco, nf)
      values (gen_random_uuid()::text, pid, coalesce(public.pcp_num(r->>'i'), 0)::int, r->>'d', public.pcp_num(r->>'q'),
              public.pcp_num(r->>'p'), left(nullif(r->>'nf', ''), 40));
    end loop;
    -- recebimentos apagados
    for r in (select x from jsonb_array_elements(case when jsonb_typeof(old_d->'rec') = 'array' then old_d->'rec' else '[]' end) x)
             except all
             (select x from jsonb_array_elements(case when jsonb_typeof(new.dados->'rec') = 'array' then new.dados->'rec' else '[]' end) x) loop
      update public.recebimentos set deleted_at = now(), deleted_by = auth.uid()
       where id = (select id from public.recebimentos
                    where pedido_id = pid and deleted_at is null and data = r->>'d'
                      and item = coalesce(public.pcp_num(r->>'i'), 0)::int and qtd = public.pcp_num(r->>'q')
                    order by seq desc limit 1);
    end loop;
  end if;

  perform set_config('pcp.sincronizando', ant_s, true);
  -- devolve para as versões antigas o resultado já juntado (pode diferir do que elas mandaram)
  if new.chave like 'ped:%' then perform public.pcp_espelhar_pedido(substr(new.chave, 5));
  elsif new.chave in ('ops','paradas','feed','log') then perform public.pcp_espelhar(new.chave); end if;
  return null;
end $$;
create or replace trigger sincronizar after insert or update on public.pcp_estado
  for each row execute function public.pcp_estado_sincronizar();

-- ---------------------------------------------------------------------
-- 7) Migração dos dados atuais (só se as tabelas novas estiverem vazias)
-- ---------------------------------------------------------------------
do $$ begin
  perform set_config('pcp.migrando', '1', true);
  perform set_config('pcp.sincronizando', '1', true);
  if not exists (select 1 from public.ordens_producao) then
    insert into public.ordens_producao (id, dados, criado_em)
    select x->>'id', x, e.criado_em
      from public.pcp_estado e, jsonb_array_elements(case when jsonb_typeof(e.dados) = 'array' then e.dados else '[]' end) with ordinality t(x, i)
     where e.chave = 'ops' and e.deleted_at is null and coalesce(x->>'id', '') <> ''
     order by i
    on conflict (id) do nothing;
  end if;
  if not exists (select 1 from public.paradas) then
    insert into public.paradas (id, dados)
    select 'PA-' || i, x || jsonb_build_object('id', 'PA-' || i)
      from public.pcp_estado e, jsonb_array_elements(case when jsonb_typeof(e.dados) = 'array' then e.dados else '[]' end) with ordinality t(x, i)
     where e.chave = 'paradas' and e.deleted_at is null and jsonb_typeof(x) = 'object'
     order by i;
  end if;
  if not exists (select 1 from public.recados) then
    insert into public.recados (id, area, texto, hora)
    select 'RC-' || i, left(coalesce(nullif(x->>'a', ''), '—'), 60), left(x->>'t', 2000), left(x->>'h', 10)
      from public.pcp_estado e, jsonb_array_elements(case when jsonb_typeof(e.dados) = 'array' then e.dados else '[]' end) with ordinality t(x, i)
     where e.chave = 'feed' and e.deleted_at is null and coalesce(x->>'t', '') <> ''
     order by i desc;
  end if;
  if not exists (select 1 from public.diario_producao) then
    insert into public.diario_producao (id, texto)
    select 'DP-' || i, left(x #>> '{}', 1000)
      from public.pcp_estado e, jsonb_array_elements(case when jsonb_typeof(e.dados) = 'array' then e.dados else '[]' end) with ordinality t(x, i)
     where e.chave = 'log' and e.deleted_at is null and coalesce(x #>> '{}', '') <> ''
     order by i desc;
  end if;
  if not exists (select 1 from public.pedidos_compra) then
    insert into public.pedidos_compra (id, dados, criado_em)
    select substr(chave, 5), dados - 'rec', criado_em from public.pcp_estado
     where chave like 'ped:%' and deleted_at is null and jsonb_typeof(dados) = 'object' order by ordem;
    insert into public.recebimentos (id, pedido_id, item, data, qtd, preco, nf)
    select 'RB-' || e.ordem || '-' || i, substr(e.chave, 5), coalesce(public.pcp_num(x->>'i'), 0)::int, x->>'d',
           public.pcp_num(x->>'q'), public.pcp_num(x->>'p'), left(nullif(x->>'nf', ''), 40)
      from public.pcp_estado e, jsonb_array_elements(case when jsonb_typeof(e.dados->'rec') = 'array' then e.dados->'rec' else '[]' end) with ordinality t(x, i)
     where e.chave like 'ped:%' and e.deleted_at is null and coalesce(public.pcp_num(x->>'q'), 0) > 0
       and coalesce(x->>'d', '') ~ '^\d{4}-\d{2}-\d{2}$'
     order by e.ordem, x->>'d';
  end if;
  perform set_config('pcp.migrando', '', true);
  perform set_config('pcp.sincronizando', '', true);
  perform public.pcp_espelhar('paradas');   -- paradas ganham número (id) também no bloco antigo
end $$;

-- ---------------------------------------------------------------------
-- 8) Apagar dados de teste (só admin): agora também nas tabelas novas (exclusão lógica)
-- ---------------------------------------------------------------------
create or replace function public.pcp_apagar_dados(senha text, grupos text[]) returns integer
  language plpgsql security definer set search_path = public, extensions
as $$
declare n integer; m integer; t text;
begin
  if not public.pcp_eh_admin() then perform public.pcp_negar('Só administradores podem apagar dados'); end if;
  if not public.pcp_senha_admin_ok(senha) then perform public.pcp_negar('Senha de administrador incorreta'); end if;
  perform set_config('pcp.excluindo', '1', true);
  perform set_config('pcp.sincronizando', '1', true);
  update public.pcp_estado
     set chave = 'lixeira:' || to_char(clock_timestamp() at time zone 'utc', 'YYYYMMDDHH24MISSUS') || ':' || chave,
         deleted_at = now(), deleted_by = auth.uid()
   where deleted_at is null
     and (('pedidos'  = any(grupos) and chave like 'ped:%')
       or ('fotos'    = any(grupos) and chave like 'foto:%')
       or ('producao' = any(grupos) and chave in ('ops','paradas','feed','log','sig')));
  get diagnostics n = row_count;
  foreach t in array array['ordens_producao','apontamentos','paradas','recados','diario_producao','pedidos_compra','recebimentos'] loop
    if ('producao' = any(grupos) and t in ('ordens_producao','apontamentos','paradas','recados','diario_producao'))
       or ('pedidos' = any(grupos) and t in ('pedidos_compra','recebimentos')) then
      execute format('update public.%I set deleted_at = now(), deleted_by = auth.uid() where deleted_at is null', t);
      get diagnostics m = row_count;
      n := n + m;
    end if;
  end loop;
  perform set_config('pcp.sincronizando', '', true);
  perform set_config('pcp.excluindo', '', true);
  return n;
end $$;

-- ---------------------------------------------------------------------
-- 9) Cópia de segurança diária (30 dias, em rodízio) e restauração
-- ---------------------------------------------------------------------
create table if not exists public.backup_diario (
  slot     smallint not null,          -- 0..29 = dia do rodízio; 99 = cópia feita antes de uma restauração
  tabela   text not null,
  dia      date not null,
  feito_em timestamptz not null default now(),
  linhas   int not null,
  dados    jsonb not null,
  primary key (slot, tabela)
);
alter table public.backup_diario enable row level security;     -- sem política: ninguém do site lê direto
revoke all on public.backup_diario from anon, authenticated;

create or replace function public.pcp_backup_tabelas() returns text[]
  language sql immutable as $$
  select array['pcp_estado','ordens_producao','apontamentos','paradas','recados','diario_producao',
               'pedidos_compra','recebimentos','pcp_calendario','pcp_capacidade','profiles','pcp_versao'] $$;

create or replace function public.pcp_backup_fazer(p_slot int default null) returns int
  language plpgsql security definer set search_path = public
as $$
declare hoje date := (now() at time zone 'America/Sao_Paulo')::date; s int; t text; n int; d jsonb; total int := 0;
begin
  s := coalesce(p_slot, (hoje - date '2026-01-01') % 30);
  foreach t in array public.pcp_backup_tabelas() loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('select count(*)::int, coalesce(jsonb_agg(to_jsonb(x)), ''[]''::jsonb) from public.%I x', t) into n, d;
    insert into public.backup_diario (slot, tabela, dia, feito_em, linhas, dados) values (s, t, hoje, now(), n, d)
      on conflict (slot, tabela) do update set dia = excluded.dia, feito_em = excluded.feito_em, linhas = excluded.linhas, dados = excluded.dados;
    total := total + n;
  end loop;
  return total;
end $$;

-- Lista das cópias (aba Admin)
create or replace function public.pcp_backup_lista()
  returns table (slot int, dia date, feito_em timestamptz, linhas int, tamanho_kb int)
  language plpgsql stable security definer set search_path = public
as $$ begin
  if not public.pcp_eh_admin() then perform public.pcp_negar('Só administradores'); end if;
  return query select b.slot::int, max(b.dia), max(b.feito_em), sum(b.linhas)::int, (sum(pg_column_size(b.dados)) / 1024)::int
                 from public.backup_diario b group by b.slot order by max(b.feito_em) desc;
end $$;

-- Fazer uma cópia agora (aba Admin)
create or replace function public.pcp_backup_agora() returns int
  language plpgsql security definer set search_path = public
as $$ begin
  if not public.pcp_eh_admin() then perform public.pcp_negar('Só administradores'); end if;
  return public.pcp_backup_fazer();
end $$;

-- Baixar uma cópia (aba Admin), sem os dados de login
create or replace function public.pcp_backup_baixar(p_slot int) returns jsonb
  language plpgsql stable security definer set search_path = public
as $$ begin
  if not public.pcp_eh_admin() then perform public.pcp_negar('Só administradores'); end if;
  return (select jsonb_build_object('sistema', 'PCP Don Jaime', 'dia', max(b.dia), 'feito_em', max(b.feito_em),
                                    'tabelas', jsonb_object_agg(b.tabela, b.dados))
            from public.backup_diario b where b.slot = p_slot);
end $$;

-- Restauração: SÓ pelo SQL Editor do Supabase (o site não tem acesso a esta função).
--   select public.pcp_restaurar('2026-12-20');            -- volta tudo para a cópia daquele dia
--   select public.pcp_restaurar('2026-12-20', array['ordens_producao']);   -- só uma tabela
-- Antes de restaurar, guarda o estado atual na cópia 99 ("antes da restauração").
-- Registros que não existiam na cópia vão para a lixeira (nada é removido).
create or replace function public.pcp_restaurar(p_dia date, p_tabelas text[] default null) returns text
  language plpgsql security definer set search_path = public
as $$
declare s int; t text; cols text; pk text; upd text; n int; rel text := ''; tem_del boolean;
begin
  select b.slot into s from public.backup_diario b where b.dia = p_dia and b.slot <> 99 order by b.feito_em desc limit 1;
  if s is null then raise exception 'Não há cópia do dia %', p_dia; end if;
  perform public.pcp_backup_fazer(99);
  perform set_config('pcp.sincronizando', '1', true);
  perform set_config('pcp.excluindo', '1', true);
  foreach t in array array['pcp_estado','ordens_producao','pedidos_compra','apontamentos','paradas','recados',
                           'diario_producao','recebimentos','pcp_calendario','pcp_capacidade'] loop
    continue when p_tabelas is not null and not (t = any(p_tabelas));
    continue when not exists (select 1 from public.backup_diario where slot = s and tabela = t);
    select string_agg(quote_ident(a.attname), ', ' order by a.attnum) into cols
      from pg_attribute a where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and not a.attisdropped and a.attgenerated = '';
    select string_agg(quote_ident(a.attname), ', ') into pk
      from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey)
     where i.indrelid = ('public.' || t)::regclass and i.indisprimary;
    select string_agg(format('%1$I = excluded.%1$I', a.attname), ', ') into upd
      from pg_attribute a where a.attrelid = ('public.' || t)::regclass and a.attnum > 0 and not a.attisdropped
       and a.attgenerated = '' and a.attidentity = '' and format('%I', a.attname) <> all(string_to_array(pk, ', '));
    execute format('insert into public.%1$I (%2$s) overriding system value select %2$s from jsonb_populate_recordset(null::public.%1$I, (select dados from public.backup_diario where slot = %3$s and tabela = %4$L)) on conflict (%5$s) do update set %6$s',
                   t, cols, s, t, pk, upd);
    get diagnostics n = row_count;
    rel := rel || t || ': ' || n || ' registro(s); ';
    select exists (select 1 from pg_attribute where attrelid = ('public.' || t)::regclass and attname = 'deleted_at') into tem_del;
    if tem_del and t <> 'pcp_estado' then
      execute format('update public.%1$I x set deleted_at = now() where x.deleted_at is null and not exists (select 1 from jsonb_array_elements((select dados from public.backup_diario where slot = %2$s and tabela = %3$L)) j where j->>''id'' = x.id)', t, s, t);
    elsif t = 'pcp_estado' then
      update public.pcp_estado x
         set chave = 'lixeira:' || to_char(clock_timestamp() at time zone 'utc', 'YYYYMMDDHH24MISSUS') || ':' || x.chave,
             deleted_at = now()
       where x.deleted_at is null and x.chave not like 'lixeira:%'
         and not exists (select 1 from jsonb_array_elements((select dados from public.backup_diario where slot = s and tabela = 'pcp_estado')) j
                          where j->>'chave' = x.chave);
    end if;
  end loop;
  perform set_config('pcp.sincronizando', '', true);
  perform set_config('pcp.excluindo', '', true);
  -- deixa as versões antigas iguais às tabelas novas
  perform public.pcp_espelhar('ops'); perform public.pcp_espelhar('paradas');
  perform public.pcp_espelhar('feed'); perform public.pcp_espelhar('log');
  perform public.pcp_espelhar_pedido(id) from public.pedidos_compra;
  return 'Restaurado da cópia de ' || p_dia || ': ' || rel || 'estado anterior guardado na cópia 99.';
end $$;

-- Agendamento diário: 03:00 de Brasília (06:00 UTC)
create extension if not exists pg_cron;
select cron.schedule('pcp-backup-diario', '0 6 * * *', 'select public.pcp_backup_fazer()');
select public.pcp_backup_fazer();   -- primeira cópia já agora

-- ---------------------------------------------------------------------
-- 10) Quem pode chamar o quê
-- ---------------------------------------------------------------------
revoke execute on function public.pcp_num(text), public.pcp_flag(text), public.pcp_carimbo_tabela(),
  public.pcp_mesclar(jsonb, jsonb, jsonb, text), public.pcp_espelhar(text), public.pcp_espelhar_pedido(text),
  public.pcp_espelho_trg(), public.pcp_espelho_pedido_trg(), public.pcp_estado_sincronizar(),
  public.pcp_backup_tabelas(), public.pcp_backup_fazer(int),
  public.pcp_restaurar(date, text[]), public.fn_registrar_auditoria()
  from public, anon, authenticated;
grant execute on function public.pcp_num(text), public.pcp_flag(text), public.pcp_mesclar(jsonb, jsonb, jsonb, text) to authenticated;
grant execute on function public.pcp_pode_tela_algum(text[]), public.pcp_pode(text), public.pcp_pode_ler_tabela(text),
  public.pcp_pode_gravar(text), public.pcp_salvar(text, text, jsonb, jsonb), public.pcp_apontar(text, numeric, numeric, text),
  public.pcp_excluir_registro(text, text), public.pcp_estado_mesclar(text, jsonb, jsonb), public.pcp_historico(text, text),
  public.pcp_backup_lista(), public.pcp_backup_agora(), public.pcp_backup_baixar(int), public.pcp_apagar_dados(text, text[])
  to authenticated;

-- =====================================================================
-- Conferência rápida (rode à parte):
--   select count(*) from ordens_producao;  select * from public.pcp_backup_lista();  -- (como admin)
--   select jobname, schedule from cron.job;
--   select * from backup_diario order by feito_em desc;
-- =====================================================================
