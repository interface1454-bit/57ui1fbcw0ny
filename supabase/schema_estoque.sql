-- =====================================================================
-- PCP Don Jaime · Projeto 4 "Estoque real e rastreabilidade de lotes" (versão 2.3)
-- Banco Neemias · 11/12/2026
--
-- Rode DEPOIS de schema.sql, schema_seguranca.sql, schema_dados_seguros.sql e
-- schema_apontamento_oee.sql. Pode rodar de novo sem estragar nada (idempotente).
-- Nada é apagado: material que não serve mais fica com ativo = false; erro de lançamento
-- se corrige com estorno (baixa da separação) ou ajuste de inventário, que ficam no histórico.
--
-- Decisão do Well (11/12): o i9 continua sendo o sistema oficial da empresa, mas o estoque de
-- matéria-prima também é lançado aqui (entradas e saídas), para o MRP e a rastreabilidade.
--
-- O que muda:
--  1) pcp_materiais: materiais de estoque (MP Aves, Peru, Suínos, Bovinos, Tempero, Sal),
--     com os dias de aviso antes do vencimento.
--  2) estoque_lotes: cada entrada vira um lote (lote do fornecedor, validade, temperatura de
--     chegada, fornecedor, NF, pedido de compra). O saldo do lote é mantido pelo servidor.
--  3) estoque_movimentos: entrada, saída (baixa da separação ligada à OP), ajuste (inventário,
--     com motivo) e estorno. Só o servidor grava, pelas funções abaixo.
--  4) Funções: pcp_estoque_entrada, pcp_estoque_baixar (usa primeiro o lote que vence primeiro,
--     ou o lote escolhido), pcp_estoque_estornar, pcp_estoque_ajustar.
--  5) Cópia diária e restauração passam a incluir as tabelas novas.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Materiais de estoque
-- ---------------------------------------------------------------------
create table if not exists public.pcp_materiais (
  id             text primary key check (id ~ '^[a-z0-9_]{1,20}$'),
  nome           text not null check (length(btrim(nome)) between 1 and 60),
  un             text not null default 'kg' check (un in ('kg')),
  dias_aviso     int  not null default 7 check (dias_aviso between 0 and 365),
  ativo          boolean not null default true,
  ordem          int not null default 0,
  criado_em      timestamptz not null default now(), criado_por uuid,
  atualizado_em  timestamptz not null default now(), atualizado_por uuid
);

-- Mesmas chaves do MRP (M no index.html). SUPOSIÇÃO: aviso 7 dias antes de vencer (o PCP ajusta).
insert into public.pcp_materiais (id, nome, ordem) values
  ('ave', 'MP Aves', 1), ('peru', 'MP Peru', 2), ('suino', 'MP Suínos', 3), ('bovino', 'MP Bovinos', 4),
  ('temp', 'Tempero (mix de injeção)', 5), ('sal', 'Sal refinado', 6)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 2) Lotes e movimentos
-- ---------------------------------------------------------------------
create table if not exists public.estoque_lotes (
  id            text primary key check (length(id) between 1 and 64),
  material      text not null references public.pcp_materiais (id),
  lote_forn     text not null check (length(btrim(lote_forn)) between 1 and 40),
  fornecedor    text check (fornecedor is null or length(fornecedor) <= 120),
  nf            text check (nf is null or length(nf) <= 40),
  pedido_id     text check (pedido_id is null or length(pedido_id) <= 64),
  pedido_num    text check (pedido_num is null or length(pedido_num) <= 40),
  validade      date,
  temp_chegada  numeric(5,1) check (temp_chegada is null or temp_chegada between -40 and 60),
  recebido_em   date not null,
  qtd_entrada   numeric(14,3) not null check (qtd_entrada > 0),
  saldo         numeric(14,3) not null default 0 check (saldo >= 0),
  obs           text check (obs is null or length(obs) <= 300),
  versao int not null default 1, seq bigint generated always as identity,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  deleted_at timestamptz, deleted_by uuid
);
create index if not exists estoque_lotes_material on public.estoque_lotes (material, validade);
create index if not exists estoque_lotes_lote_forn on public.estoque_lotes (lower(lote_forn));

create table if not exists public.estoque_movimentos (
  id         text primary key check (length(id) between 1 and 80),
  lote_id    text not null references public.estoque_lotes (id),
  material   text not null references public.pcp_materiais (id),
  tipo       text not null check (tipo in ('entrada','saida','ajuste','estorno')),
  qtd        numeric(14,3) not null,                 -- com sinal: entrada +, saída −, ajuste ±
  saldo_lote numeric(14,3),                          -- saldo do lote logo depois deste movimento
  op_id      text check (op_id is null or length(op_id) <= 40),
  chave      text check (chave is null or length(chave) <= 80),   -- ex.: 'sep:OP-2693' (uma baixa por separação)
  motivo     text check (motivo is null or length(motivo) <= 120),
  data       date not null default ((now() at time zone 'America/Sao_Paulo')::date),
  estornado  boolean not null default false,
  versao int not null default 1, seq bigint generated always as identity,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  deleted_at timestamptz, deleted_by uuid,
  check (qtd <> 0 or tipo = 'ajuste')                -- ajuste 0 = contagem conferida, sem diferença
);
create index if not exists estoque_mov_lote on public.estoque_movimentos (lote_id);
create index if not exists estoque_mov_op on public.estoque_movimentos (op_id);
create index if not exists estoque_mov_chave on public.estoque_movimentos (chave);

-- ---------------------------------------------------------------------
-- 3) Permissões
-- ---------------------------------------------------------------------
-- entrada: PCP ou Compras com a tela Estoque ou Pedidos de compra
-- saida / estorno: PCP ou Produção com a tela Estoque ou Formulário de separação
-- ajuste (inventário) e cadastro de materiais: PCP ou Compras com a tela Estoque
create or replace function public.pcp_pode_estoque(acao text) returns boolean
  language plpgsql stable security definer set search_path = public
as $$
declare s text := public.pcp_setor();
begin
  if s is null then return false; end if;
  if s = 'admin' then return true; end if;
  return case acao
    when 'entrada'  then s in ('pcp','compras') and public.pcp_pode_tela_algum(array['estoque','pedidos'])
    when 'saida'    then s in ('pcp','producao') and public.pcp_pode_tela_algum(array['estoque','formulario'])
    when 'estorno'  then s in ('pcp','producao') and public.pcp_pode_tela_algum(array['estoque','formulario'])
    when 'ajuste'   then s in ('pcp','compras') and public.pcp_pode_tela_algum(array['estoque'])
    when 'cadastro' then s in ('pcp','compras') and public.pcp_pode_tela_algum(array['estoque'])
    else false end;
end $$;

-- carimbo (quem/quando), auditoria, RLS e tempo real
do $$ declare t text; begin
  foreach t in array array['estoque_lotes','estoque_movimentos'] loop
    execute format('create or replace trigger carimbo before insert or update on public.%I for each row execute function public.pcp_carimbo_tabela()', t);
    execute format('create or replace trigger auditoria after insert or update on public.%I for each row execute function public.fn_registrar_auditoria(''id'')', t);
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);          -- gravar só pelas funções
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t||': ler') then
      execute format('create policy %I on public.%I for select to authenticated using (deleted_at is null and public.pcp_autorizado())', t||': ler', t);
    end if;
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

create or replace function public.pcp_carimbo_cadastro() returns trigger
  language plpgsql set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    new.criado_em := now(); new.criado_por := auth.uid();
  else
    if new.id <> old.id then perform public.pcp_negar('O código do material não pode ser trocado'); end if;
    new.criado_em := old.criado_em; new.criado_por := old.criado_por;
  end if;
  new.atualizado_em := now(); new.atualizado_por := auth.uid();
  return new;
end $$;
create or replace trigger carimbo before insert or update on public.pcp_materiais
  for each row execute function public.pcp_carimbo_cadastro();
create or replace trigger auditoria after insert or update on public.pcp_materiais
  for each row execute function public.fn_registrar_auditoria('id');

alter table public.pcp_materiais enable row level security;
revoke all on public.pcp_materiais from anon, authenticated;
grant select, insert, update on public.pcp_materiais to authenticated;   -- sem remover: desativa
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='pcp_materiais' and policyname='pcp_materiais: ler') then
    create policy "pcp_materiais: ler" on public.pcp_materiais for select to authenticated using (public.pcp_autorizado());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='pcp_materiais' and policyname='pcp_materiais: incluir') then
    create policy "pcp_materiais: incluir" on public.pcp_materiais for insert to authenticated with check (public.pcp_pode_estoque('cadastro'));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='pcp_materiais' and policyname='pcp_materiais: alterar') then
    create policy "pcp_materiais: alterar" on public.pcp_materiais for update to authenticated
      using (public.pcp_pode_estoque('cadastro')) with check (public.pcp_pode_estoque('cadastro'));
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='pcp_materiais') then
    alter publication supabase_realtime add table public.pcp_materiais;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 4) Funções que o site chama
-- ---------------------------------------------------------------------
create or replace function public.pcp_hoje() returns date
  language sql stable as $$ select (now() at time zone 'America/Sao_Paulo')::date $$;

-- Entrada de matéria-prima (recebimento do pedido de compra ou entrada avulsa / inventário inicial)
create or replace function public.pcp_estoque_entrada(p_id text, p_material text, p_qtd numeric, p_lote_forn text,
    p_validade date default null, p_temp numeric default null, p_fornecedor text default null, p_nf text default null,
    p_data date default null, p_pedido_id text default null, p_pedido_num text default null, p_obs text default null)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare l public.estoque_lotes; d date := coalesce(p_data, public.pcp_hoje()); q numeric := round(p_qtd, 3);
begin
  if not public.pcp_pode_estoque('entrada') then
    perform public.pcp_negar('Seu setor ou suas telas liberadas não permitem lançar entrada no estoque');
  end if;
  if p_id is null or length(p_id) not between 1 and 64 then perform public.pcp_negar('Identificação inválida'); end if;
  select * into l from public.estoque_lotes where id = p_id;
  if found then return to_jsonb(l); end if;                                            -- reenvio: já gravada
  if not exists (select 1 from public.pcp_materiais where id = p_material and ativo) then
    perform public.pcp_negar('Material não cadastrado');
  end if;
  if q is null or q <= 0 or q > 10000000 then perform public.pcp_negar('Quantidade inválida'); end if;
  if p_lote_forn is null or length(btrim(p_lote_forn)) = 0 then perform public.pcp_negar('Informe o lote do fornecedor'); end if;
  if length(btrim(p_lote_forn)) > 40 then perform public.pcp_negar('Lote do fornecedor com mais de 40 letras'); end if;
  if d > public.pcp_hoje() + 1 then perform public.pcp_negar('A data da entrada não pode ser no futuro'); end if;
  if d < public.pcp_hoje() - 400 then perform public.pcp_negar('Data da entrada muito antiga'); end if;
  if p_validade is not null and p_validade < d - 3650 then perform public.pcp_negar('Validade inválida'); end if;
  if p_temp is not null and (p_temp < -40 or p_temp > 60) then perform public.pcp_negar('Temperatura de chegada inválida'); end if;
  insert into public.estoque_lotes (id, material, lote_forn, fornecedor, nf, pedido_id, pedido_num, validade, temp_chegada,
                                    recebido_em, qtd_entrada, saldo, obs)
  values (p_id, p_material, btrim(p_lote_forn), nullif(btrim(left(p_fornecedor, 120)), ''), nullif(btrim(left(p_nf, 40)), ''),
          nullif(left(p_pedido_id, 64), ''), nullif(left(p_pedido_num, 40), ''), p_validade, round(p_temp, 1),
          d, q, q, nullif(btrim(left(p_obs, 300)), ''))
  returning * into l;
  insert into public.estoque_movimentos (id, lote_id, material, tipo, qtd, saldo_lote, data, motivo)
  values (p_id || ':e', p_id, p_material, 'entrada', q, q, d, case when p_pedido_id is null then 'Entrada avulsa' else 'Recebimento do pedido de compra' end);
  return to_jsonb(l);
end $$;

-- Baixa da separação (saída ligada à OP). p_itens = [{"material":"ave","kg":120.5,"lote":"(opcional)"}, ...]
-- Sem lote escolhido, usa primeiro o lote que vence primeiro (depois o mais antigo). Tudo ou nada:
-- se faltar saldo de um material, nada é baixado. Mesma chave = mesma baixa (não baixa duas vezes).
create or replace function public.pcp_estoque_baixar(p_chave text, p_op text, p_itens jsonb)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare it jsonb; mat text; kg numeric; lt text; falta numeric; tira numeric; tem numeric; nome text;
        r record; res jsonb := '[]'::jsonb; n int := 0; dia date := public.pcp_hoje();
begin
  if not public.pcp_pode_estoque('saida') then
    perform public.pcp_negar('Seu setor ou suas telas liberadas não permitem dar baixa no estoque');
  end if;
  if p_chave is null or length(p_chave) not between 1 and 70 then perform public.pcp_negar('Identificação inválida'); end if;
  if p_op is null or not exists (select 1 from public.ordens_producao where id = p_op and deleted_at is null) then
    perform public.pcp_negar('OP não encontrada');
  end if;
  if p_itens is null or jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    perform public.pcp_negar('Nada para baixar');
  end if;
  perform pg_advisory_xact_lock(hashtext('pcp_estoque_baixa:' || p_chave));
  if exists (select 1 from public.estoque_movimentos where chave = p_chave and tipo = 'saida' and not estornado and deleted_at is null) then
    select coalesce(jsonb_agg(to_jsonb(m) order by m.seq), '[]'::jsonb) into res
      from public.estoque_movimentos m where m.chave = p_chave and m.tipo = 'saida' and not m.estornado and m.deleted_at is null;
    return jsonb_build_object('ja', true, 'movimentos', res);
  end if;
  for it in select * from jsonb_array_elements(p_itens) loop
    mat := it->>'material'; kg := round((it->>'kg')::numeric, 3); lt := nullif(it->>'lote', '');
    continue when kg is null or kg <= 0;
    if kg > 10000000 then perform public.pcp_negar('Quantidade inválida'); end if;
    select m.nome into nome from public.pcp_materiais m where m.id = mat;
    if nome is null then perform public.pcp_negar('Material não cadastrado: ' || coalesce(mat, '—')); end if;
    if lt is not null then
      select saldo into tem from public.estoque_lotes where id = lt and material = mat and deleted_at is null for update;
      if tem is null then perform public.pcp_negar('Lote não encontrado para ' || nome); end if;
      if tem < kg then
        perform public.pcp_negar(format('Saldo insuficiente no lote escolhido de %s: tem %s kg, precisa %s kg', nome, replace(tem::float8::text, '.', ','), replace(kg::float8::text, '.', ',')));
      end if;
    else
      select coalesce(sum(saldo), 0) into tem from public.estoque_lotes where material = mat and saldo > 0 and deleted_at is null;
      if tem < kg then
        perform public.pcp_negar(format('Saldo insuficiente de %s: tem %s kg, precisa %s kg. Lance a entrada ou o inventário antes.', nome, replace(tem::float8::text, '.', ','), replace(kg::float8::text, '.', ',')));
      end if;
    end if;
    falta := kg;
    for r in select id, saldo from public.estoque_lotes
              where material = mat and saldo > 0 and deleted_at is null and (lt is null or id = lt)
              order by validade nulls last, recebido_em, seq for update loop
      exit when falta <= 0;
      tira := least(r.saldo, falta);
      update public.estoque_lotes set saldo = saldo - tira where id = r.id;
      n := n + 1;
      insert into public.estoque_movimentos (id, lote_id, material, tipo, qtd, saldo_lote, op_id, chave, motivo, data)
      values (p_chave || ':' || gen_random_uuid()::text, r.id, mat, 'saida', -tira, r.saldo - tira, p_op, p_chave,
              'Separação da ' || p_op, dia);
      falta := falta - tira;
    end loop;
  end loop;
  if n = 0 then perform public.pcp_negar('Nada para baixar'); end if;
  select coalesce(jsonb_agg(to_jsonb(m) order by m.seq), '[]'::jsonb) into res
    from public.estoque_movimentos m where m.chave = p_chave and m.tipo = 'saida' and not m.estornado and m.deleted_at is null;
  return jsonb_build_object('ja', false, 'movimentos', res);
end $$;

-- Desfaz uma baixa (devolve aos mesmos lotes). Fica no histórico como estorno.
create or replace function public.pcp_estoque_estornar(p_chave text, p_motivo text default null)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare r record; n int := 0; s numeric;
begin
  if not public.pcp_pode_estoque('estorno') then
    perform public.pcp_negar('Seu setor ou suas telas liberadas não permitem desfazer a baixa');
  end if;
  perform pg_advisory_xact_lock(hashtext('pcp_estoque_baixa:' || p_chave));
  for r in select * from public.estoque_movimentos
            where chave = p_chave and tipo = 'saida' and not estornado and deleted_at is null order by seq for update loop
    update public.estoque_lotes set saldo = saldo - r.qtd where id = r.lote_id returning saldo into s;
    update public.estoque_movimentos set estornado = true where id = r.id;
    insert into public.estoque_movimentos (id, lote_id, material, tipo, qtd, saldo_lote, op_id, chave, motivo)
    values (r.id || ':x', r.lote_id, r.material, 'estorno', -r.qtd, s, r.op_id, p_chave,
            left('Estorno da baixa' || coalesce(': ' || nullif(btrim(p_motivo), ''), ''), 120));
    n := n + 1;
  end loop;
  if n = 0 then perform public.pcp_negar('Não há baixa para desfazer'); end if;
  return jsonb_build_object('estornados', n);
end $$;

-- Inventário: informa o que foi contado no lote; o servidor lança a diferença com o motivo.
create or replace function public.pcp_estoque_ajustar(p_id text, p_lote text, p_contado numeric, p_motivo text)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare l public.estoque_lotes; c numeric := round(p_contado, 3); m public.estoque_movimentos;
begin
  if not public.pcp_pode_estoque('ajuste') then
    perform public.pcp_negar('Seu setor ou suas telas liberadas não permitem ajustar o estoque');
  end if;
  if p_id is null or length(p_id) not between 1 and 64 then perform public.pcp_negar('Identificação inválida'); end if;
  select * into m from public.estoque_movimentos where id = p_id;
  if found then return to_jsonb(m); end if;                                            -- reenvio
  if p_motivo is null or length(btrim(p_motivo)) = 0 then perform public.pcp_negar('Informe o motivo do ajuste'); end if;
  if c is null or c < 0 or c > 10000000 then perform public.pcp_negar('Quantidade contada inválida'); end if;
  select * into l from public.estoque_lotes where id = p_lote and deleted_at is null for update;
  if not found then perform public.pcp_negar('Lote não encontrado'); end if;
  update public.estoque_lotes set saldo = c where id = p_lote;
  insert into public.estoque_movimentos (id, lote_id, material, tipo, qtd, saldo_lote, motivo)
  values (p_id, p_lote, l.material, 'ajuste', c - l.saldo, c, left(btrim(p_motivo), 120))
  returning * into m;
  return to_jsonb(m);
end $$;

revoke all on function public.pcp_pode_estoque(text), public.pcp_hoje(),
  public.pcp_estoque_entrada(text, text, numeric, text, date, numeric, text, text, date, text, text, text),
  public.pcp_estoque_baixar(text, text, jsonb), public.pcp_estoque_estornar(text, text),
  public.pcp_estoque_ajustar(text, text, numeric, text) from public, anon;
grant execute on function public.pcp_pode_estoque(text), public.pcp_hoje(),
  public.pcp_estoque_entrada(text, text, numeric, text, date, numeric, text, text, date, text, text, text),
  public.pcp_estoque_baixar(text, text, jsonb), public.pcp_estoque_estornar(text, text),
  public.pcp_estoque_ajustar(text, text, numeric, text) to authenticated;

-- ---------------------------------------------------------------------
-- 5) Cópia diária e restauração com as tabelas novas
-- ---------------------------------------------------------------------
create or replace function public.pcp_backup_tabelas() returns text[]
  language sql immutable as $$
  select array['pcp_estado','ordens_producao','apontamentos','paradas','recados','diario_producao',
               'pedidos_compra','recebimentos','pcp_calendario','pcp_capacidade','pcp_motivos','pcp_turnos',
               'pcp_materiais','estoque_lotes','estoque_movimentos','profiles','pcp_versao'] $$;

-- pcp_restaurar: acrescenta as tabelas do estoque no fim da lista (materiais → lotes → movimentos)
do $$ declare f text := pg_get_functiondef('public.pcp_restaurar(date, text[])'::regprocedure); begin
  if position('estoque_movimentos' in f) = 0 then
    if position('''pcp_motivos'',''pcp_turnos''] loop' in f) = 0 then
      raise exception 'pcp_restaurar mudou: atualize este trecho do script';
    end if;
    execute replace(f, '''pcp_motivos'',''pcp_turnos''] loop',
                       '''pcp_motivos'',''pcp_turnos'',''pcp_materiais'',''estoque_lotes'',''estoque_movimentos''] loop');
  end if;
end $$;
