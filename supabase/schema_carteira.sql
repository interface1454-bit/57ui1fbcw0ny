-- =====================================================================
-- PCP Don Jaime · Projeto 6 "Plano sugerido pela carteira de pedidos" (versão 2.5)
-- Banco Neemias · 11/12/2026
--
-- Rode DEPOIS de schema.sql, schema_seguranca.sql, schema_dados_seguros.sql,
-- schema_apontamento_oee.sql, schema_estoque.sql e schema_alertas.sql.
-- Pode rodar de novo sem estragar nada (idempotente). Nada é apagado: pedido que não vale
-- mais fica com situação "cancelado"; sugestão recusada fica registrada como recusada.
--
-- O que muda:
--  1) carteira_pedidos: pedidos de clientes (número, cliente, produto, kg, data de entrega),
--     importados por planilha ou lançados à mão. Situação aberto / atendido / cancelado.
--  2) vendas_semanais: histórico de vendas por produto e semana (segunda-feira), para a
--     previsão "mesmas semanas do ano anterior".
--  3) plano_produtos: por produto, estoque de acabado, estoque de segurança, lote mínimo e
--     múltiplo de produção.
--  4) plano_config: horizonte do plano, antecedência de produção antes da entrega, ajuste da
--     previsão e o layout do arquivo de exportação para o i9.
--  5) plano_sugestoes: cada sugestão que o PCP aceitou, ajustou ou recusou (para medir o
--     critério de pronto: "o PCP aceita a maior parte com poucos ajustes").
--  6) i9_exportacoes: cada arquivo de OPs exportado para o i9 (quais OPs, quando, por quem).
--  7) Funções: pcp_carteira_importar, pcp_vendas_importar, pcp_sugestao_decidir, pcp_i9_exportar.
--  8) Cópia diária e restauração passam a incluir as tabelas novas.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Tabelas
-- ---------------------------------------------------------------------
create table if not exists public.carteira_pedidos (
  id          text primary key check (length(id) between 1 and 80),
  numero      text not null check (length(btrim(numero)) between 1 and 40),
  item        int  not null default 1 check (item between 1 and 9999),
  cliente     text check (cliente is null or length(cliente) <= 120),
  sku         text not null check (length(sku) between 1 and 40),
  kg          numeric(14,3) not null check (kg > 0 and kg <= 10000000),
  entrega     date not null,
  situacao    text not null default 'aberto' check (situacao in ('aberto','atendido','cancelado')),
  urgente     boolean not null default false,
  origem      text not null default 'manual' check (origem in ('planilha','manual','erp','simulacao')),
  op_ids      text[] not null default '{}',
  obs         text check (obs is null or length(obs) <= 300),
  importacao  text check (importacao is null or length(importacao) <= 80),
  versao int not null default 1, seq bigint generated always as identity,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  deleted_at timestamptz, deleted_by uuid
);
create unique index if not exists carteira_pedidos_chave on public.carteira_pedidos (lower(numero), sku, item) where deleted_at is null;
create index if not exists carteira_pedidos_entrega on public.carteira_pedidos (situacao, entrega);

create table if not exists public.vendas_semanais (
  sku           text not null check (length(sku) between 1 and 40),
  semana        date not null check (extract(isodow from semana) = 1),     -- segunda-feira da semana
  kg            numeric(14,3) not null check (kg >= 0 and kg <= 100000000),
  origem        text check (origem is null or length(origem) <= 80),
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  primary key (sku, semana)
);

create table if not exists public.plano_produtos (
  sku           text primary key check (length(sku) between 1 and 40),
  estoque_kg    numeric(14,3) not null default 0 check (estoque_kg >= 0),   -- estoque de acabado (contado)
  estoque_em    date,                                                         -- dia da contagem
  seguranca_kg  numeric(14,3) not null default 0 check (seguranca_kg >= 0),
  lote_min_kg   numeric(14,3) not null default 0 check (lote_min_kg >= 0),
  multiplo_kg   numeric(14,3) not null default 10 check (multiplo_kg > 0),
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid
);

create table if not exists public.plano_config (
  id              int primary key default 1 check (id = 1),
  horizonte_sem   int not null default 4 check (horizonte_sem between 1 and 8),
  antecedencia    int not null default 1 check (antecedencia between 0 and 10),  -- dias úteis entre produzir e entregar
  usar_previsao   boolean not null default true,
  ajuste_prev_pct numeric(6,1) not null default 0 check (ajuste_prev_pct between -90 and 300),
  i9_layout       jsonb not null default '{}'::jsonb check (jsonb_typeof(i9_layout) = 'object'),
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid
);
-- SUPOSIÇÃO: 4 semanas, produzir 1 dia útil antes da entrega e layout CSV genérico até o Filipe
-- receber o formato de importação do i9 (o PCP ajusta colunas e separador na tela, sem mexer no código).
insert into public.plano_config (id, i9_layout) values (1, jsonb_build_object(
  'sep', ';', 'dec', ',', 'data', 'dd/mm/aaaa', 'cab', true,
  'colunas', jsonb_build_array(
    jsonb_build_object('campo','op','titulo','OP'),
    jsonb_build_object('campo','sku','titulo','Codigo produto'),
    jsonb_build_object('campo','produto','titulo','Descricao'),
    jsonb_build_object('campo','kg','titulo','Quantidade (kg)'),
    jsonb_build_object('campo','mp','titulo','Quantidade MP (kg)'),
    jsonb_build_object('campo','dia','titulo','Data producao'),
    jsonb_build_object('campo','setor','titulo','Setor'),
    jsonb_build_object('campo','pedidos','titulo','Pedidos'))))
on conflict (id) do nothing;

create table if not exists public.plano_sugestoes (
  id            text primary key check (length(id) between 1 and 80),
  rodada        text check (rodada is null or length(rodada) <= 80),
  sku           text not null check (length(sku) between 1 and 40),
  setor         text check (setor is null or length(setor) <= 20),
  dia_sugerido  date not null,
  kg_sugerido   numeric(14,3) not null check (kg_sugerido >= 0),
  status        text not null check (status in ('aceita','ajustada','recusada')),
  dia_aprovado  date,
  kg_aprovado   numeric(14,3) check (kg_aprovado is null or kg_aprovado > 0),
  op_id         text check (op_id is null or length(op_id) <= 40),
  motivo        jsonb not null default '{}'::jsonb check (jsonb_typeof(motivo) = 'object'),
  versao int not null default 1, seq bigint generated always as identity,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  deleted_at timestamptz, deleted_by uuid
);
create index if not exists plano_sugestoes_criado on public.plano_sugestoes (criado_em);

create table if not exists public.i9_exportacoes (
  id          text primary key check (length(id) between 1 and 80),
  ops         text[] not null check (cardinality(ops) between 1 and 500),
  linhas      int not null default 0,
  arquivo     text check (arquivo is null or length(arquivo) <= 120),
  layout      jsonb not null default '{}'::jsonb,
  versao int not null default 1, seq bigint generated always as identity,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  deleted_at timestamptz, deleted_by uuid
);

-- ---------------------------------------------------------------------
-- 2) Permissões
-- ---------------------------------------------------------------------
-- carteira   (lançar/importar/alterar pedidos de clientes): PCP ou Comercial com a tela Carteira
-- parametros (estoque de acabado, segurança, lote, histórico de vendas, configuração): PCP com Carteira ou Plano
-- decidir    (aceitar/recusar sugestões; as OPs continuam sendo gravadas pelas regras das OPs): PCP com Carteira ou Plano
-- exportar   (arquivo para o i9): PCP com Carteira, Plano ou Ordens
create or replace function public.pcp_pode_plano(acao text) returns boolean
  language plpgsql stable security definer set search_path = public
as $$
declare s text := public.pcp_setor();
begin
  if s is null then return false; end if;
  if s = 'admin' then return true; end if;
  return case acao
    when 'carteira'   then s in ('pcp','comercial') and public.pcp_pode_tela_algum(array['carteira'])
    when 'parametros' then s = 'pcp' and public.pcp_pode_tela_algum(array['carteira','plano'])
    when 'decidir'    then s = 'pcp' and public.pcp_pode_tela_algum(array['carteira','plano'])
    when 'exportar'   then s = 'pcp' and public.pcp_pode_tela_algum(array['carteira','plano','ordens'])
    when 'ler'        then s in ('pcp','comercial') or public.pcp_pode_tela_algum(array['carteira','plano'])
    else false end;
end $$;

-- carimbo para tabelas sem id/versão (vendas, parâmetros, configuração)
create or replace function public.pcp_carimbo_simples() returns trigger
  language plpgsql set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if tg_table_name <> 'vendas_semanais' then new.criado_em := now(); new.criado_por := auth.uid(); end if;
  elsif tg_table_name <> 'vendas_semanais' then
    new.criado_em := old.criado_em; new.criado_por := old.criado_por;
  end if;
  new.atualizado_em := now(); new.atualizado_por := auth.uid();
  return new;
end $$;

do $$ declare t text; begin
  -- tabelas com id, versão e exclusão lógica: carimbo do Projeto 2
  foreach t in array array['carteira_pedidos','plano_sugestoes','i9_exportacoes'] loop
    execute format('create or replace trigger carimbo before insert or update on public.%I for each row execute function public.pcp_carimbo_tabela()', t);
    execute format('create or replace trigger auditoria after insert or update on public.%I for each row execute function public.fn_registrar_auditoria(''id'')', t);
  end loop;
  foreach t in array array['vendas_semanais','plano_produtos','plano_config'] loop
    execute format('create or replace trigger carimbo before insert or update on public.%I for each row execute function public.pcp_carimbo_simples()', t);
  end loop;
  execute 'create or replace trigger auditoria after insert or update on public.plano_produtos for each row execute function public.fn_registrar_auditoria(''sku'')';
  execute 'create or replace trigger auditoria after insert or update on public.plano_config for each row execute function public.fn_registrar_auditoria(''id'')';
  foreach t in array array['carteira_pedidos','vendas_semanais','plano_produtos','plano_config','plano_sugestoes','i9_exportacoes'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t||': ler') then
      if t = 'carteira_pedidos' then   -- pedidos têm nome de cliente: só quem trabalha com o plano
        execute format('create policy %I on public.%I for select to authenticated using (deleted_at is null and public.pcp_autorizado() and public.pcp_pode_plano(''ler''))', t||': ler', t);
      elsif t in ('plano_sugestoes','i9_exportacoes') then
        execute format('create policy %I on public.%I for select to authenticated using (deleted_at is null and public.pcp_autorizado())', t||': ler', t);
      else
        execute format('create policy %I on public.%I for select to authenticated using (public.pcp_autorizado())', t||': ler', t);
      end if;
    end if;
    if t <> 'vendas_semanais' and not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- carteira: incluir e alterar direto pela tela (sem apagar: cancela)
grant insert, update on public.carteira_pedidos to authenticated;
-- parâmetros por produto e configuração: incluir/alterar direto pela tela
grant insert, update on public.plano_produtos to authenticated;
grant update on public.plano_config to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='carteira_pedidos' and policyname='carteira_pedidos: incluir') then
    create policy "carteira_pedidos: incluir" on public.carteira_pedidos for insert to authenticated with check (public.pcp_pode_plano('carteira'));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='carteira_pedidos' and policyname='carteira_pedidos: alterar') then
    create policy "carteira_pedidos: alterar" on public.carteira_pedidos for update to authenticated
      using (deleted_at is null and public.pcp_pode_plano('carteira')) with check (public.pcp_pode_plano('carteira'));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='plano_produtos' and policyname='plano_produtos: incluir') then
    create policy "plano_produtos: incluir" on public.plano_produtos for insert to authenticated with check (public.pcp_pode_plano('parametros'));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='plano_produtos' and policyname='plano_produtos: alterar') then
    create policy "plano_produtos: alterar" on public.plano_produtos for update to authenticated
      using (public.pcp_pode_plano('parametros')) with check (public.pcp_pode_plano('parametros'));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='plano_config' and policyname='plano_config: alterar') then
    create policy "plano_config: alterar" on public.plano_config for update to authenticated
      using (public.pcp_pode_plano('parametros')) with check (public.pcp_pode_plano('parametros'));
  end if;
end $$;

-- produto do pedido precisa existir no cadastro (pcp_produtos_ref = cópia do catálogo do site)
create or replace function public.pcp_carteira_confere() returns trigger
  language plpgsql set search_path = public
as $$
begin
  if exists (select 1 from public.pcp_produtos_ref) and not exists (select 1 from public.pcp_produtos_ref where sku = new.sku) then
    perform public.pcp_negar('Produto não cadastrado: ' || new.sku);
  end if;
  new.numero := btrim(new.numero);
  new.cliente := nullif(btrim(new.cliente), '');
  if tg_op = 'UPDATE' and (new.numero <> old.numero or new.sku <> old.sku or new.item <> old.item) and old.op_ids <> '{}' then
    perform public.pcp_negar('Pedido já ligado a uma OP: não dá para trocar número, item ou produto (cancele e lance outro)');
  end if;
  return new;
end $$;
create or replace trigger confere before insert or update on public.carteira_pedidos
  for each row execute function public.pcp_carteira_confere();

-- ---------------------------------------------------------------------
-- 3) Funções que o site chama
-- ---------------------------------------------------------------------
-- Importa a carteira (planilha/ERP). p_itens = [{"numero","item","cliente","sku","kg","entrega","obs"}...]
-- Mesmo número + produto + item = mesmo pedido: atualiza kg, entrega e cliente (pedido cancelado continua cancelado).
-- Tudo ou nada: uma linha inválida devolve o erro com o número da linha e nada é gravado.
create or replace function public.pcp_carteira_importar(p_itens jsonb, p_origem text default 'planilha', p_lote text default null)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare it jsonb; n int := 0; novos int := 0; mud int := 0; iguais int := 0; r public.carteira_pedidos;
        num text; itm int; sk text; q numeric; ent date; cli text; ob text;
begin
  if not public.pcp_pode_plano('carteira') then
    perform public.pcp_negar('Seu setor ou suas telas liberadas não permitem lançar pedidos de clientes');
  end if;
  if p_origem not in ('planilha','manual','erp') then perform public.pcp_negar('Origem inválida'); end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then perform public.pcp_negar('Nenhum pedido para importar'); end if;
  if jsonb_array_length(p_itens) > 5000 then perform public.pcp_negar('Planilha grande demais (máximo 5.000 linhas por vez)'); end if;
  perform pg_advisory_xact_lock(hashtext('pcp_carteira_importar'));
  for it in select * from jsonb_array_elements(p_itens) loop
    n := n + 1;
    num := nullif(btrim(left(it->>'numero', 40)), ''); sk := btrim(it->>'sku'); cli := nullif(btrim(left(it->>'cliente', 120)), '');
    ob := nullif(btrim(left(it->>'obs', 300)), '');
    begin itm := coalesce((it->>'item')::int, 1); q := round((it->>'kg')::numeric, 3); ent := (it->>'entrega')::date;
    exception when others then perform public.pcp_negar(format('Linha %s: número, quantidade ou data inválida', n)); end;
    if num is null then perform public.pcp_negar(format('Linha %s: falta o número do pedido', n)); end if;
    if q is null or q <= 0 or q > 10000000 then perform public.pcp_negar(format('Linha %s: quantidade inválida', n)); end if;
    if ent is null or ent < public.pcp_hoje() - 400 or ent > public.pcp_hoje() + 400 then perform public.pcp_negar(format('Linha %s: data de entrega inválida', n)); end if;
    if itm is null or itm < 1 or itm > 9999 then itm := 1; end if;
    if sk is null or not exists (select 1 from public.pcp_produtos_ref where sku = sk) then
      perform public.pcp_negar(format('Linha %s: produto não cadastrado (%s)', n, coalesce(sk, '—')));
    end if;
    select * into r from public.carteira_pedidos where lower(numero) = lower(num) and sku = sk and item = itm and deleted_at is null for update;
    if found then
      if r.kg = q and r.entrega = ent and r.cliente is not distinct from cli then iguais := iguais + 1;
      else
        update public.carteira_pedidos set kg = q, entrega = ent, cliente = coalesce(cli, cliente), importacao = left(p_lote, 80),
               obs = coalesce(ob, obs) where id = r.id;
        mud := mud + 1;
      end if;
    else
      insert into public.carteira_pedidos (id, numero, item, cliente, sku, kg, entrega, origem, importacao, obs)
      values (left(lower(num) || '|' || sk || '|' || itm, 80), num, itm, cli, sk, q, ent, p_origem, left(p_lote, 80), ob)
      on conflict (id) do update set kg = excluded.kg, entrega = excluded.entrega, cliente = coalesce(excluded.cliente, carteira_pedidos.cliente),
         importacao = excluded.importacao;
      novos := novos + 1;
    end if;
  end loop;
  return jsonb_build_object('linhas', n, 'novos', novos, 'atualizados', mud, 'iguais', iguais);
end $$;

-- Histórico de vendas. p_itens = [{"sku","semana":"AAAA-MM-DD (qualquer dia; vira a segunda)","kg"}...]
-- A mesma semana do mesmo produto é substituída (importar de novo a mesma planilha não soma duas vezes).
create or replace function public.pcp_vendas_importar(p_itens jsonb, p_origem text default null)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare it jsonb; n int := 0; sk text; d date; q numeric;
begin
  if not public.pcp_pode_plano('parametros') then
    perform public.pcp_negar('Seu setor ou suas telas liberadas não permitem importar o histórico de vendas');
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then perform public.pcp_negar('Nenhuma venda para importar'); end if;
  if jsonb_array_length(p_itens) > 20000 then perform public.pcp_negar('Planilha grande demais (máximo 20.000 linhas por vez)'); end if;
  for it in select * from jsonb_array_elements(p_itens) loop
    n := n + 1; sk := btrim(it->>'sku');
    begin d := (it->>'semana')::date; q := round((it->>'kg')::numeric, 3);
    exception when others then perform public.pcp_negar(format('Linha %s: data ou quantidade inválida', n)); end;
    if d is null or d < public.pcp_hoje() - 1200 or d > public.pcp_hoje() + 7 then perform public.pcp_negar(format('Linha %s: data inválida', n)); end if;
    if q is null or q < 0 then perform public.pcp_negar(format('Linha %s: quantidade inválida', n)); end if;
    if sk is null or not exists (select 1 from public.pcp_produtos_ref where sku = sk) then
      perform public.pcp_negar(format('Linha %s: produto não cadastrado (%s)', n, coalesce(sk, '—')));
    end if;
    d := d - (extract(isodow from d)::int - 1);
    insert into public.vendas_semanais (sku, semana, kg, origem) values (sk, d, q, left(p_origem, 80))
    on conflict (sku, semana) do update set kg = excluded.kg, origem = excluded.origem;
  end loop;
  return jsonb_build_object('linhas', n);
end $$;

-- Decisão do PCP sobre as sugestões. p_itens = [{"id","rodada","sku","setor","dia_sugerido","kg_sugerido",
--   "status":"aceita|ajustada|recusada","dia_aprovado","kg_aprovado","op_id","pedidos":[ids],"motivo":{...}}]
-- Aceitar/ajustar liga a OP aos pedidos que ela cobre (carteira_pedidos.op_ids).
create or replace function public.pcp_sugestao_decidir(p_itens jsonb)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare it jsonb; n int := 0; st text; pid text; op text;
begin
  if not public.pcp_pode_plano('decidir') then
    perform public.pcp_negar('Seu setor ou suas telas liberadas não permitem aprovar o plano sugerido');
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then perform public.pcp_negar('Nada para registrar'); end if;
  if jsonb_array_length(p_itens) > 500 then perform public.pcp_negar('Sugestões demais de uma vez'); end if;
  for it in select * from jsonb_array_elements(p_itens) loop
    st := it->>'status'; op := nullif(left(it->>'op_id', 40), '');
    if st not in ('aceita','ajustada','recusada') then perform public.pcp_negar('Situação da sugestão inválida'); end if;
    if st <> 'recusada' and op is null then perform public.pcp_negar('Sugestão aprovada sem OP'); end if;
    if exists (select 1 from public.plano_sugestoes where id = it->>'id') then continue; end if;   -- reenvio
    insert into public.plano_sugestoes (id, rodada, sku, setor, dia_sugerido, kg_sugerido, status, dia_aprovado, kg_aprovado, op_id, motivo)
    values (left(it->>'id', 80), left(it->>'rodada', 80), left(it->>'sku', 40), left(it->>'setor', 20), (it->>'dia_sugerido')::date,
            round((it->>'kg_sugerido')::numeric, 3), st,
            case when st = 'recusada' then null else (it->>'dia_aprovado')::date end,
            case when st = 'recusada' then null else round((it->>'kg_aprovado')::numeric, 3) end,
            case when st = 'recusada' then null else op end,
            coalesce(case when jsonb_typeof(it->'motivo') = 'object' then it->'motivo' end, '{}'::jsonb));
    n := n + 1;
    if st <> 'recusada' and jsonb_typeof(it->'pedidos') = 'array' then
      for pid in select jsonb_array_elements_text(it->'pedidos') loop
        update public.carteira_pedidos set op_ids = array_append(op_ids, op)
         where id = pid and deleted_at is null and not (op = any(op_ids));
      end loop;
    end if;
  end loop;
  return jsonb_build_object('registradas', n);
end $$;

-- Registro de cada arquivo exportado para o i9
create or replace function public.pcp_i9_exportar(p_id text, p_ops text[], p_linhas int, p_arquivo text, p_layout jsonb)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare e public.i9_exportacoes; falta text;
begin
  if not public.pcp_pode_plano('exportar') then
    perform public.pcp_negar('Seu setor ou suas telas liberadas não permitem exportar OPs para o i9');
  end if;
  if p_id is null or length(p_id) not between 1 and 80 then perform public.pcp_negar('Identificação inválida'); end if;
  select * into e from public.i9_exportacoes where id = p_id;
  if found then return to_jsonb(e); end if;
  if p_ops is null or cardinality(p_ops) = 0 then perform public.pcp_negar('Escolha as OPs para exportar'); end if;
  select o into falta from unnest(p_ops) o where not exists (select 1 from public.ordens_producao where id = o and deleted_at is null) limit 1;
  if falta is not null then perform public.pcp_negar('OP não encontrada: ' || falta); end if;
  insert into public.i9_exportacoes (id, ops, linhas, arquivo, layout)
  values (p_id, p_ops, greatest(0, coalesce(p_linhas, 0)), left(p_arquivo, 120), coalesce(case when jsonb_typeof(p_layout) = 'object' then p_layout end, '{}'::jsonb))
  returning * into e;
  return to_jsonb(e);
end $$;

revoke all on function public.pcp_pode_plano(text), public.pcp_carteira_importar(jsonb, text, text),
  public.pcp_vendas_importar(jsonb, text), public.pcp_sugestao_decidir(jsonb),
  public.pcp_i9_exportar(text, text[], int, text, jsonb) from public, anon;
grant execute on function public.pcp_pode_plano(text), public.pcp_carteira_importar(jsonb, text, text),
  public.pcp_vendas_importar(jsonb, text), public.pcp_sugestao_decidir(jsonb),
  public.pcp_i9_exportar(text, text[], int, text, jsonb) to authenticated;

-- ---------------------------------------------------------------------
-- 4) Cópia diária e restauração com as tabelas novas
-- ---------------------------------------------------------------------
create or replace function public.pcp_backup_tabelas() returns text[]
  language sql immutable as $$
  select array['pcp_estado','ordens_producao','apontamentos','paradas','recados','diario_producao',
               'pedidos_compra','recebimentos','pcp_calendario','pcp_capacidade','pcp_motivos','pcp_turnos',
               'pcp_materiais','estoque_lotes','estoque_movimentos','profiles','pcp_versao',
               'chamados','chamado_eventos','alerta_regras','alerta_contatos','alerta_prefs',
               'carteira_pedidos','vendas_semanais','plano_produtos','plano_config','plano_sugestoes','i9_exportacoes'] $$;

do $$ declare f text := pg_get_functiondef('public.pcp_restaurar(date, text[])'::regprocedure); begin
  if position('carteira_pedidos' in f) = 0 then
    if position('''alerta_contatos'',''alerta_prefs''] loop' in f) = 0 then
      raise exception 'pcp_restaurar mudou: atualize este trecho do script';
    end if;
    execute replace(f, '''alerta_contatos'',''alerta_prefs''] loop',
                       '''alerta_contatos'',''alerta_prefs'',''carteira_pedidos'',''vendas_semanais'',''plano_produtos'',''plano_config'',''plano_sugestoes'',''i9_exportacoes''] loop');
  end if;
end $$;
