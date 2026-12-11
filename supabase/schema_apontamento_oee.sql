-- =====================================================================
-- PCP Don Jaime · Projeto 3 "Apontamento pelo celular e OEE real" (versão 2.2)
-- Banco Neemias · 11/12/2026
--
-- Rode DEPOIS de schema.sql, schema_seguranca.sql e schema_dados_seguros.sql.
-- Pode rodar de novo sem estragar nada (idempotente). Nada é apagado: motivo e turno
-- que não servem mais ficam com ativo = false.
--
-- O que muda:
--  1) pcp_motivos: motivos de parada e de refugo cadastráveis pelo PCP.
--     Parada "planejada" (ex.: preventiva programada) não conta contra a disponibilidade.
--  2) pcp_turnos: turnos de cada setor com horário de início e fim (e pausa, se houver).
--     O número de turnos ativos fica igual ao de pcp_capacidade (os dois lados se acompanham).
--  3) Paradas com início e fim: pcp_parada_registrar (inicia agora, ou lança uma parada passada
--     com início e fim) e pcp_parada_encerrar. A hora vem do servidor.
--  4) Refugo com motivo: pcp_apontar_oee (usa pcp_apontar, que soma no servidor) grava também
--     o motivo do refugo, o setor e o turno do apontamento.
--  5) Cópia diária e restauração passam a incluir as tabelas novas.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) Motivos de parada e de refugo
-- ---------------------------------------------------------------------
create table if not exists public.pcp_motivos (
  id             text primary key default gen_random_uuid()::text check (length(id) between 1 and 64),
  tipo           text not null check (tipo in ('parada','refugo')),
  nome           text not null check (length(btrim(nome)) between 1 and 60),
  planejada      boolean not null default false,
  ativo          boolean not null default true,
  ordem          int not null default 0,
  criado_em      timestamptz not null default now(), criado_por uuid,
  atualizado_em  timestamptz not null default now(), atualizado_por uuid,
  unique (tipo, nome)
);

-- SUPOSIÇÃO: lista inicial; o PCP ajusta na tela Apontamento (Cadastros).
insert into public.pcp_motivos (tipo, nome, planejada, ordem) values
  ('parada', 'Quebra de equipamento', false, 1),
  ('parada', 'Troca de produto', false, 2),
  ('parada', 'Falta de matéria-prima', false, 3),
  ('parada', 'Limpeza / higienização', false, 4),
  ('parada', 'Aguardando Qualidade', false, 5),
  ('parada', 'Falta de energia ou utilidades', false, 6),
  ('parada', 'Falta de pessoal', false, 7),
  ('parada', 'Manutenção preventiva programada', true, 8),
  ('refugo', 'Queimado ou cor fora do padrão', false, 1),
  ('refugo', 'Peso fora do padrão', false, 2),
  ('refugo', 'Temperatura fora do padrão', false, 3),
  ('refugo', 'Embalagem danificada', false, 4),
  ('refugo', 'Queda ou contaminação', false, 5),
  ('refugo', 'Outros', false, 9)
on conflict (tipo, nome) do nothing;

-- ---------------------------------------------------------------------
-- 2) Turnos por setor
-- ---------------------------------------------------------------------
create table if not exists public.pcp_turnos (
  setor          text not null check (setor in ('Aves','Suínos','Bovinos')),
  turno          smallint not null check (turno between 1 and 3),
  inicio         time not null,
  fim            time not null check (fim <> inicio),
  pausa_min      int not null default 0 check (pausa_min between 0 and 240),   -- refeição etc.: fora do tempo planejado
  ativo          boolean not null default true,
  criado_em      timestamptz not null default now(), criado_por uuid,
  atualizado_em  timestamptz not null default now(), atualizado_por uuid,
  primary key (setor, turno)
);

-- SUPOSIÇÃO: 1º turno 06:00–14:00, 2º 14:00–22:00, 3º 22:00–06:00, sem pausa (480 min cada).
-- Ficam ativos tantos turnos quantos estão em pcp_capacidade (hoje 2 por setor).
insert into public.pcp_turnos (setor, turno, inicio, fim, ativo)
select c.setor, t.n, t.ini, t.fim, t.n <= c.turnos
  from public.pcp_capacidade c
 cross join (values (1::smallint, time '06:00', time '14:00'), (2::smallint, time '14:00', time '22:00'),
                    (3::smallint, time '22:00', time '06:00')) as t(n, ini, fim)
on conflict (setor, turno) do nothing;

-- duração em minutos (vira a meia-noite quando o fim é antes do início)
create or replace function public.pcp_turno_min(ini time, fim time, pausa int) returns int
  language sql immutable set search_path = public
as $$ select greatest(0, (extract(epoch from (case when fim > ini then fim - ini else fim - ini + interval '24 hours' end)) / 60)::int - coalesce(pausa, 0)) $$;

-- turno de um setor num instante (hora de Brasília)
create or replace function public.pcp_turno_de(p_setor text, p_em timestamptz) returns smallint
  language sql stable security definer set search_path = public
as $$
  select t.turno from public.pcp_turnos t, lateral (select (p_em at time zone 'America/Sao_Paulo')::time as h) x
   where t.setor = p_setor and t.ativo
     and ((t.inicio < t.fim and x.h >= t.inicio and x.h < t.fim)
       or (t.inicio > t.fim and (x.h >= t.inicio or x.h < t.fim)))
   order by t.turno limit 1
$$;

-- Turnos ativos → pcp_capacidade.turnos; e o contrário (a tela Plano semanal ainda mexe no número)
create or replace function public.pcp_turnos_para_capacidade() returns trigger
  language plpgsql security definer set search_path = public
as $$ begin
  update public.pcp_capacidade c
     set turnos = (select count(*) from public.pcp_turnos t where t.setor = new.setor and t.ativo)
   where c.setor = new.setor
     and c.turnos is distinct from (select count(*) from public.pcp_turnos t where t.setor = new.setor and t.ativo);
  return null;
end $$;

create or replace function public.pcp_capacidade_para_turnos() returns trigger
  language plpgsql security definer set search_path = public
as $$ begin
  if new.turnos is distinct from (select count(*) from public.pcp_turnos t where t.setor = new.setor and t.ativo) then
    update public.pcp_turnos t set ativo = (t.turno <= new.turnos)
     where t.setor = new.setor and t.ativo is distinct from (t.turno <= new.turnos);
  end if;
  return null;
end $$;

create or replace trigger pcp_turnos_carimbo before insert or update on public.pcp_turnos
  for each row execute function public.pcp_estado_carimbo();
create or replace trigger pcp_motivos_carimbo before insert or update on public.pcp_motivos
  for each row execute function public.pcp_estado_carimbo();
create or replace trigger capacidade after insert or update on public.pcp_turnos
  for each row execute function public.pcp_turnos_para_capacidade();
create or replace trigger turnos after update of turnos on public.pcp_capacidade
  for each row execute function public.pcp_capacidade_para_turnos();
create or replace trigger auditoria after insert or update on public.pcp_motivos
  for each row execute function public.fn_registrar_auditoria('id');
create or replace trigger auditoria after insert or update on public.pcp_turnos
  for each row execute function public.fn_registrar_auditoria('setor');

-- Quem cadastra motivos e turnos: administrador ou PCP com a tela Apontamento ou Plano semanal
create or replace function public.pcp_pode_cadastro_apont() returns boolean
  language sql stable security definer set search_path = public
as $$ select public.pcp_setor() = 'admin'
          or (public.pcp_setor() = 'pcp' and public.pcp_pode_tela_algum(array['apontamento','plano'])) $$;

alter table public.pcp_motivos enable row level security;
alter table public.pcp_turnos  enable row level security;
revoke all on public.pcp_motivos, public.pcp_turnos from anon, authenticated;
grant select, insert, update on public.pcp_motivos, public.pcp_turnos to authenticated;   -- sem remover: desativa
do $$ declare t text; begin
  foreach t in array array['pcp_motivos','pcp_turnos'] loop
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t||': ler') then
      execute format('create policy %I on public.%I for select to authenticated using (public.pcp_autorizado())', t||': ler', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t||': incluir') then
      execute format('create policy %I on public.%I for insert to authenticated with check (public.pcp_pode_cadastro_apont())', t||': incluir', t);
    end if;
    if not exists (select 1 from pg_policies where schemaname='public' and tablename=t and policyname=t||': alterar') then
      execute format('create policy %I on public.%I for update to authenticated using (public.pcp_pode_cadastro_apont()) with check (public.pcp_pode_cadastro_apont())', t||': alterar', t);
    end if;
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ---------------------------------------------------------------------
-- 3) Paradas com início e fim
--    Continuam na tabela paradas (dados jsonb), com campos novos:
--    ini, fim (horário do servidor), aberta, plan (motivo planejado), turno, op.
--    min continua sendo o total em minutos (as versões antigas leem só s/min/mot/dt).
-- ---------------------------------------------------------------------
create or replace function public.pcp_parada_registrar(p_id text, p_setor text, p_motivo text,
    p_op text default null, p_ini timestamptz default null, p_fim timestamptz default null)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare ini timestamptz := coalesce(p_ini, now()); plan boolean; d jsonb; m int;
begin
  if not public.pcp_pode('paradas') then
    perform public.pcp_negar('Seu setor ou suas telas liberadas não permitem lançar paradas');
  end if;
  if p_id is null or length(p_id) not between 1 and 64 then perform public.pcp_negar('Identificação inválida'); end if;
  select dados into d from public.paradas where id = p_id;
  if d is not null then return d || jsonb_build_object('id', p_id); end if;            -- reenvio: já gravada
  if p_setor not in ('Aves','Suínos','Bovinos') then perform public.pcp_negar('Setor inválido'); end if;
  select planejada into plan from public.pcp_motivos where tipo = 'parada' and nome = p_motivo and ativo;
  if plan is null then perform public.pcp_negar('Motivo de parada não cadastrado'); end if;
  if p_op is not null and not exists (select 1 from public.ordens_producao where id = p_op and deleted_at is null) then
    perform public.pcp_negar('OP não encontrada');
  end if;
  if ini > now() + interval '5 minutes' then perform public.pcp_negar('O início não pode ser no futuro'); end if;
  if ini < now() - interval '31 days' then perform public.pcp_negar('Parada com mais de 31 dias: fale com o PCP'); end if;
  perform pg_advisory_xact_lock(hashtext('pcp_parada:' || p_setor));
  if p_fim is null then
    if exists (select 1 from public.paradas where setor = p_setor and deleted_at is null and dados->>'aberta' = 'true') then
      perform public.pcp_negar('Já existe uma parada aberta em ' || p_setor || '. Encerre essa antes de abrir outra.');
    end if;
  else
    if p_fim <= ini then perform public.pcp_negar('O fim precisa ser depois do início'); end if;
    if p_fim > now() + interval '5 minutes' then perform public.pcp_negar('O fim não pode ser no futuro'); end if;
    if p_fim - ini > interval '24 hours' then perform public.pcp_negar('Parada com mais de 24 horas: lance por dia'); end if;
  end if;
  m := case when p_fim is null then 0 else greatest(1, round(extract(epoch from (p_fim - ini)) / 60)::int) end;
  d := jsonb_strip_nulls(jsonb_build_object(
         's', p_setor, 'mot', p_motivo, 'min', m,
         'dt', to_char(ini at time zone 'America/Sao_Paulo', 'YYYY-MM-DD'),
         'ini', ini, 'fim', p_fim, 'aberta', p_fim is null, 'plan', plan,
         'turno', public.pcp_turno_de(p_setor, ini), 'op', p_op, 'id', p_id));
  insert into public.paradas (id, dados) values (p_id, d);
  return d;
end $$;

create or replace function public.pcp_parada_encerrar(p_id text, p_fim timestamptz default null)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare d jsonb; ini timestamptz; fim timestamptz := coalesce(p_fim, now());
begin
  if not public.pcp_pode('paradas') then
    perform public.pcp_negar('Seu setor ou suas telas liberadas não permitem encerrar paradas');
  end if;
  select dados into d from public.paradas where id = p_id and deleted_at is null for update;
  if d is null then perform public.pcp_negar('Parada não encontrada'); end if;
  if coalesce(d->>'aberta', 'false') <> 'true' then return d || jsonb_build_object('id', p_id); end if;   -- já encerrada
  ini := (d->>'ini')::timestamptz;
  if fim <= ini then perform public.pcp_negar('O fim precisa ser depois do início'); end if;
  if fim > now() + interval '5 minutes' then perform public.pcp_negar('O fim não pode ser no futuro'); end if;
  d := d || jsonb_build_object('fim', fim, 'aberta', false, 'id', p_id,
                               'min', greatest(1, round(extract(epoch from (fim - ini)) / 60)::int));
  update public.paradas set dados = d where id = p_id;
  return d;
end $$;

-- ---------------------------------------------------------------------
-- 4) Apontamento com motivo do refugo, setor e turno
-- ---------------------------------------------------------------------
alter table public.apontamentos add column if not exists motivo_refugo text check (motivo_refugo is null or length(motivo_refugo) <= 60);
alter table public.apontamentos add column if not exists setor text;
alter table public.apontamentos add column if not exists turno smallint;

create or replace function public.pcp_apontar_oee(p_op text, p_kg numeric, p_refugo numeric default 0,
    p_motivo text default null, p_id text default null)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare d jsonb; aid text := coalesce(p_id, gen_random_uuid()::text);
begin
  if coalesce(p_refugo, 0) > 0 then
    if p_motivo is null then perform public.pcp_negar('Escolha o motivo do refugo'); end if;
    if not exists (select 1 from public.pcp_motivos where tipo = 'refugo' and nome = p_motivo and ativo) then
      perform public.pcp_negar('Motivo de refugo não cadastrado');
    end if;
  end if;
  d := public.pcp_apontar(p_op, p_kg, p_refugo, aid);        -- confere permissão, trava a OP e soma
  update public.apontamentos
     set motivo_refugo = case when coalesce(p_refugo, 0) > 0 then p_motivo end,
         setor = d->>'s', turno = public.pcp_turno_de(d->>'s', criado_em)
   where id = aid and setor is null;
  return d;
end $$;

-- ---------------------------------------------------------------------
-- 5) Cópia diária e restauração com as tabelas novas
-- ---------------------------------------------------------------------
create or replace function public.pcp_backup_tabelas() returns text[]
  language sql immutable as $$
  select array['pcp_estado','ordens_producao','apontamentos','paradas','recados','diario_producao',
               'pedidos_compra','recebimentos','pcp_calendario','pcp_capacidade','pcp_motivos','pcp_turnos',
               'profiles','pcp_versao'] $$;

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
                           'diario_producao','recebimentos','pcp_calendario','pcp_capacidade','pcp_motivos','pcp_turnos'] loop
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
  perform public.pcp_espelhar('ops'); perform public.pcp_espelhar('paradas');
  perform public.pcp_espelhar('feed'); perform public.pcp_espelhar('log');
  perform public.pcp_espelhar_pedido(id) from public.pedidos_compra;
  return 'Restaurado da cópia de ' || p_dia || ': ' || rel || 'estado anterior guardado na cópia 99.';
end $$;

-- ---------------------------------------------------------------------
-- 6) Quem pode chamar o quê
-- ---------------------------------------------------------------------
revoke execute on function public.pcp_turnos_para_capacidade(), public.pcp_capacidade_para_turnos(),
  public.pcp_backup_tabelas(), public.pcp_restaurar(date, text[])
  from public, anon, authenticated;
revoke execute on function public.pcp_turno_min(time, time, int), public.pcp_turno_de(text, timestamptz),
  public.pcp_pode_cadastro_apont(), public.pcp_parada_registrar(text, text, text, text, timestamptz, timestamptz),
  public.pcp_parada_encerrar(text, timestamptz), public.pcp_apontar_oee(text, numeric, numeric, text, text)
  from public, anon;
grant execute on function public.pcp_turno_min(time, time, int), public.pcp_turno_de(text, timestamptz),
  public.pcp_pode_cadastro_apont(), public.pcp_parada_registrar(text, text, text, text, timestamptz, timestamptz),
  public.pcp_parada_encerrar(text, timestamptz), public.pcp_apontar_oee(text, numeric, numeric, text, text)
  to authenticated;
-- =====================================================================
