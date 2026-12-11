-- =====================================================================
-- PCP Don Jaime · Projeto 5 "Alertas automáticos e chamados entre áreas" (versão 2.4)
-- Banco Neemias e Integrações Filipe · 11/12/2026
--
-- Rode DEPOIS de schema.sql, schema_seguranca.sql, schema_dados_seguros.sql,
-- schema_apontamento_oee.sql e schema_estoque.sql. Pode rodar de novo (idempotente).
-- Nada é apagado: chamado errado vira "cancelado"; aviso que não interessa se desliga.
--
-- O que muda:
--  1) chamados + chamado_eventos: pedido entre áreas com responsável, prazo, situação
--     (aberto, em andamento, resolvido, cancelado) e histórico. Só o servidor grava.
--  2) alerta_regras: quais avisos existem, limites (ex.: parada acima de 30 min), quem recebe
--     por padrão e por quais canais. Admin e PCP ajustam.
--  3) alerta_contatos e alerta_prefs: cada pessoa informa e-mail/WhatsApp e escolhe o que recebe.
--  4) alerta_eventos + alerta_envios: cada aviso gerado e cada entrega (sino do sistema,
--     e-mail, WhatsApp), com situação do envio. O sino lê daqui.
--  5) pcp_alertas_gerar(): roda a cada minuto (pg_cron). Gera: resumo das 7h, parada longa,
--     falta de MP, pedido de compra vencido, OP abaixo do planejado no fim do turno,
--     chamado com prazo vencido. Quando há e-mail/WhatsApp para mandar, chama a Edge Function
--     pcp-avisos (pg_net), que envia pelo Gmail (senha de app guardada nos segredos do Supabase).
--  6) Cópia diária e restauração incluem chamados, regras, contatos e preferências.
--
-- Segredos: NENHUM neste arquivo. A senha do Gmail fica nos segredos das Edge Functions
-- (painel do Supabase). O código que a função usa para saber que o chamado veio do banco
-- é gerado aqui dentro e fica no Vault, nunca no repositório.
-- =====================================================================

create extension if not exists pg_net with schema extensions;

-- ---------------------------------------------------------------------
-- 0) Ajudas
-- ---------------------------------------------------------------------
create or replace function public.pcp_areas() returns text[]
  language sql immutable as $$
  select array['pcp','producao','manutencao','qualidade','compras','comercial','logistica','almoxarifado'] $$;

create or replace function public.pcp_area_nome(a text) returns text
  language sql immutable as $$
  select case a when 'pcp' then 'PCP' when 'producao' then 'Produção' when 'manutencao' then 'Manutenção'
    when 'qualidade' then 'Qualidade' when 'compras' then 'Compras' when 'comercial' then 'Comercial'
    when 'logistica' then 'Logística' when 'almoxarifado' then 'Almoxarifado' when 'admin' then 'Administração'
    else coalesce(a, '') end $$;

-- número no jeito brasileiro: 12.345
create or replace function public.pcp_fmt(n numeric) returns text
  language sql immutable as $$
  select translate(to_char(round(coalesce(n, 0)), 'FM999,999,999,990'), ',', '.') $$;

-- dia com produção (igual ao diaProd do site): seg a sex, menos feriado/sem produção; dia extra conta
create or replace function public.pcp_dia_producao(d date) returns boolean
  language sql stable security definer set search_path = public as $$
  select coalesce((select case c.tipo when 'extra' then true when 'normal' then null else false end
                     from public.pcp_calendario c where c.data = d and c.tipo <> 'normal'),
                  extract(isodow from d) between 1 and 5) $$;

create or replace function public.pcp_meu_nome() returns text
  language sql stable security definer set search_path = public as $$
  select coalesce(nullif(btrim(nome_completo), ''), usuario) from public.profiles where id = auth.uid() $$;

-- lista de pessoas ativas (para escolher responsável do chamado); só nome e setor
create or replace function public.pcp_pessoas()
  returns table (id uuid, nome text, setor text)
  language sql stable security definer set search_path = public as $$
  select p.id, coalesce(nullif(btrim(p.nome_completo), ''), p.usuario), p.setor
    from public.profiles p
   where p.ativo and public.pcp_autorizado()
   order by 2 $$;

-- ---------------------------------------------------------------------
-- 1) Chamados entre áreas
-- ---------------------------------------------------------------------
create sequence if not exists public.chamados_numero_seq;

create table if not exists public.chamados (
  id            text primary key check (id ~ '^CH-[0-9]{1,9}$'),
  chave         text unique check (chave is null or length(chave) between 1 and 64),  -- evita abrir 2x no clique duplo
  origem        text not null,                       -- setor de quem abriu
  destino       text not null check (destino = any(public.pcp_areas())),
  titulo        text not null check (length(btrim(titulo)) between 3 and 120),
  texto         text check (texto is null or length(texto) <= 2000),
  prioridade    text not null default 'normal' check (prioridade in ('baixa','normal','urgente')),
  situacao      text not null default 'aberto' check (situacao in ('aberto','andamento','resolvido','cancelado')),
  responsavel   uuid not null,
  prazo         timestamptz not null,
  op_id         text,
  aberto_em     timestamptz not null default now(),
  iniciado_em   timestamptz,
  resolvido_em  timestamptz,
  resolucao     text check (resolucao is null or length(resolucao) <= 2000),
  versao int not null default 1,
  seq bigint generated by default as identity,
  criado_em timestamptz not null default now(), criado_por uuid,
  atualizado_em timestamptz not null default now(), atualizado_por uuid,
  deleted_at timestamptz, deleted_by uuid
);
create index if not exists chamados_abertos on public.chamados (situacao, prazo) where deleted_at is null;

create table if not exists public.chamado_eventos (
  id          bigint generated by default as identity primary key,
  chamado_id  text not null,
  tipo        text not null check (tipo in ('abriu','assumiu','andamento','resolveu','reabriu','cancelou','responsavel','prazo','comentario')),
  texto       text check (texto is null or length(texto) <= 2000),
  por         uuid,
  por_nome    text,
  em          timestamptz not null default now()
);
create index if not exists chamado_eventos_ch on public.chamado_eventos (chamado_id, id);

do $$ begin
  create or replace trigger carimbo before insert or update on public.chamados
    for each row execute function public.pcp_carimbo_tabela();
  create or replace trigger auditoria after insert or update on public.chamados
    for each row execute function public.fn_registrar_auditoria('id');
  alter table public.chamados enable row level security;
  alter table public.chamado_eventos enable row level security;
  revoke all on public.chamados, public.chamado_eventos from anon, authenticated;
  grant select on public.chamados, public.chamado_eventos to authenticated;   -- gravar só pelas funções
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='chamados' and policyname='chamados: ler') then
    create policy "chamados: ler" on public.chamados for select to authenticated using (deleted_at is null and public.pcp_autorizado());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='chamado_eventos' and policyname='chamado_eventos: ler') then
    create policy "chamado_eventos: ler" on public.chamado_eventos for select to authenticated using (public.pcp_autorizado());
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='chamados') then
    alter publication supabase_realtime add table public.chamados;
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='chamado_eventos') then
    alter publication supabase_realtime add table public.chamado_eventos;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 2) Regras, contatos e preferências de aviso
-- ---------------------------------------------------------------------
create table if not exists public.alerta_regras (
  tipo        text primary key check (tipo ~ '^[a-z_]{3,30}$'),
  nome        text not null,
  descricao   text,
  ativo       boolean not null default true,
  limite      numeric,                       -- significado depende do tipo (minutos, %, hora)
  setores     text[] not null default '{}',  -- quem recebe por padrão
  canais      text[] not null default '{sistema}' check (canais <@ array['sistema','email','whatsapp']),
  ordem       int not null default 0,
  atualizado_em timestamptz not null default now(), atualizado_por uuid
);
-- SUPOSIÇÕES (o PCP ajusta na tela Avisos): limites do projeto aprovado; quem recebe por setor.
insert into public.alerta_regras (tipo, nome, descricao, limite, setores, canais, ordem) values
 ('resumo_diario',   'Resumo do dia às 7h',            'Plano do dia, OPs atrasadas, faltas de MP, entregas de fornecedor previstas, lotes vencendo e chamados atrasados. Só em dia com produção.', 7, '{admin,pcp}', '{sistema,email}', 1),
 ('parada_longa',    'Parada acima do limite',         'Parada aberta (não planejada) há mais minutos que o limite.', 30, '{admin,pcp,manutencao,producao}', '{sistema,email}', 2),
 ('mp_falta',        'Matéria-prima abaixo do necessário', 'Saldo de MP menor que o necessário para as OPs abertas (uma vez por dia por material).', null, '{admin,pcp,compras}', '{sistema,email}', 3),
 ('pedido_vencido',  'Pedido de compra vencido',       'Pedido com entrega prevista já passada e ainda não recebido por completo.', null, '{admin,pcp,compras}', '{sistema,email}', 4),
 ('op_baixa',        'OP abaixo do planejado no turno', 'No fim de cada turno, OP do dia com produção abaixo do limite (%) do esperado até ali.', 80, '{admin,pcp,producao}', '{sistema,email}', 5),
 ('chamado_novo',    'Chamado novo para a minha área', 'Chamado aberto para a área ou para mim.', null, '{}', '{sistema,email}', 6),
 ('chamado_mudou',   'Chamado que eu abri ou cuido mudou', 'Comentário, troca de responsável, prazo ou situação.', null, '{}', '{sistema}', 7),
 ('chamado_atrasado','Chamado com prazo vencido',      'Chamado aberto ou em andamento depois do prazo.', null, '{admin,pcp}', '{sistema,email}', 8),
 ('teste',           'Aviso de teste',                 'Mensagem mandada pelo botão "Enviar teste para mim".', null, '{}', '{sistema,email,whatsapp}', 9)
on conflict (tipo) do nothing;

create table if not exists public.alerta_contatos (
  user_id     uuid primary key,
  email       text check (email is null or email ~* '^[^@\s<>"'']+@[^@\s<>"'']+\.[a-z]{2,}$'),
  whatsapp    text check (whatsapp is null or whatsapp ~ '^[0-9]{12,13}$'),   -- 55 + DDD + número
  atualizado_em timestamptz not null default now(), atualizado_por uuid
);

create table if not exists public.alerta_prefs (
  user_id  uuid not null,
  tipo     text not null,
  canal    text not null check (canal in ('sistema','email','whatsapp')),
  ligado   boolean not null,
  atualizado_em timestamptz not null default now(),
  primary key (user_id, tipo, canal)
);

do $$ begin
  alter table public.alerta_regras enable row level security;
  alter table public.alerta_contatos enable row level security;
  alter table public.alerta_prefs enable row level security;
  revoke all on public.alerta_regras, public.alerta_contatos, public.alerta_prefs from anon, authenticated;
  grant select on public.alerta_regras, public.alerta_contatos, public.alerta_prefs to authenticated;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='alerta_regras' and policyname='alerta_regras: ler') then
    create policy "alerta_regras: ler" on public.alerta_regras for select to authenticated using (public.pcp_autorizado());
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='alerta_contatos' and policyname='alerta_contatos: ler o meu') then
    create policy "alerta_contatos: ler o meu" on public.alerta_contatos for select to authenticated
      using (public.pcp_autorizado() and (user_id = auth.uid() or public.pcp_eh_admin()));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='alerta_prefs' and policyname='alerta_prefs: ler o meu') then
    create policy "alerta_prefs: ler o meu" on public.alerta_prefs for select to authenticated
      using (public.pcp_autorizado() and (user_id = auth.uid() or public.pcp_eh_admin()));
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 3) Avisos gerados e entregas
-- ---------------------------------------------------------------------
create table if not exists public.alerta_eventos (
  id        bigint generated by default as identity primary key,
  tipo      text not null,
  chave     text not null unique,         -- impede o mesmo aviso duas vezes
  titulo    text not null,
  texto     text not null,
  link      text,                         -- tela do sistema (ex.: 'areas')
  dados     jsonb,
  criado_em timestamptz not null default now()
);
create table if not exists public.alerta_envios (
  id          bigint generated by default as identity primary key,
  evento_id   bigint not null references public.alerta_eventos(id),
  user_id     uuid not null,
  canal       text not null check (canal in ('sistema','email','whatsapp')),
  endereco    text,
  status      text not null default 'pendente' check (status in ('pendente','enviado','erro','sem_canal')),
  tentativas  int not null default 0,
  erro        text,
  criado_em   timestamptz not null default now(),
  enviado_em  timestamptz,
  lido_em     timestamptz,
  unique (evento_id, user_id, canal)
);
create index if not exists alerta_envios_pend on public.alerta_envios (status, canal) where status = 'pendente';
create index if not exists alerta_envios_user on public.alerta_envios (user_id, id desc);

-- situação do envio (gravada pela Edge Function): e-mail configurado, último erro
create table if not exists public.alerta_config (
  id            int primary key default 1 check (id = 1),
  email_ok      boolean not null default false,
  whatsapp_ok   boolean not null default false,
  remetente     text,
  ultimo_envio  timestamptz,
  ultimo_erro   text,
  verificado_em timestamptz
);
insert into public.alerta_config (id) values (1) on conflict do nothing;

do $$ begin
  alter table public.alerta_eventos enable row level security;
  alter table public.alerta_envios enable row level security;
  alter table public.alerta_config enable row level security;
  revoke all on public.alerta_eventos, public.alerta_envios, public.alerta_config from anon, authenticated;
  grant select on public.alerta_eventos, public.alerta_envios, public.alerta_config to authenticated;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='alerta_envios' and policyname='alerta_envios: ler o meu') then
    create policy "alerta_envios: ler o meu" on public.alerta_envios for select to authenticated
      using (public.pcp_autorizado() and (user_id = auth.uid() or public.pcp_setor() in ('admin','pcp')));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='alerta_eventos' and policyname='alerta_eventos: ler') then
    create policy "alerta_eventos: ler" on public.alerta_eventos for select to authenticated
      using (public.pcp_autorizado() and (public.pcp_setor() in ('admin','pcp')
             or exists (select 1 from public.alerta_envios e where e.evento_id = alerta_eventos.id and e.user_id = auth.uid())));
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='alerta_config' and policyname='alerta_config: ler') then
    create policy "alerta_config: ler" on public.alerta_config for select to authenticated using (public.pcp_setor() in ('admin','pcp'));
  end if;
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='alerta_envios') then
    alter publication supabase_realtime add table public.alerta_envios;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 4) Emitir um aviso: grava o evento uma vez só e distribui para quem deve receber
--    p_setores / p_users substituem a lista padrão da regra (chamados); p_excluir = quem fez a ação
-- ---------------------------------------------------------------------
create or replace function public.pcp_alerta_emitir(p_tipo text, p_chave text, p_titulo text, p_texto text,
    p_link text default null, p_dados jsonb default null, p_setores text[] default null,
    p_users uuid[] default null, p_excluir uuid default null)
  returns bigint language plpgsql security definer set search_path = public
as $$
declare r public.alerta_regras; ev bigint; u record; c text; lig boolean; ender text;
begin
  select * into r from public.alerta_regras where tipo = p_tipo;
  if r.tipo is null or not r.ativo then return null; end if;
  insert into public.alerta_eventos (tipo, chave, titulo, texto, link, dados)
       values (p_tipo, p_chave, left(p_titulo, 200), left(p_texto, 4000), p_link, p_dados)
  on conflict (chave) do nothing returning id into ev;
  if ev is null then return null; end if;
  for u in
    select p.id, k.email, k.whatsapp from public.profiles p left join public.alerta_contatos k on k.user_id = p.id
     where p.ativo and p.id is distinct from p_excluir
       and (p.setor = any(coalesce(p_setores, r.setores)) or p.id = any(coalesce(p_users, '{}'))
            or (p_setores is not null and p.setor = 'pcp' and exists (   -- área sem ninguém cadastrado: vai para o PCP
                  select 1 from unnest(p_setores) a where not exists (select 1 from public.profiles q where q.ativo and q.setor = a))))
  loop
    foreach c in array array['sistema','email','whatsapp'] loop
      select f.ligado into lig from public.alerta_prefs f where f.user_id = u.id and f.tipo = p_tipo and f.canal = c;
      lig := coalesce(lig, c = any(r.canais));
      continue when not lig;
      ender := case c when 'email' then u.email when 'whatsapp' then u.whatsapp else null end;
      continue when c <> 'sistema' and ender is null;
      insert into public.alerta_envios (evento_id, user_id, canal, endereco, status, enviado_em)
           values (ev, u.id, c, ender, case when c = 'sistema' then 'enviado' else 'pendente' end,
                   case when c = 'sistema' then now() end)
      on conflict do nothing;
    end loop;
  end loop;
  return ev;
end $$;

-- ---------------------------------------------------------------------
-- 5) O que cada pessoa faz na tela Avisos
-- ---------------------------------------------------------------------
create or replace function public.pcp_aviso_contato(p_email text, p_whatsapp text, p_user uuid default null)
  returns void language plpgsql security definer set search_path = public
as $$
declare alvo uuid := coalesce(p_user, auth.uid()); w text := nullif(regexp_replace(coalesce(p_whatsapp, ''), '[^0-9]', '', 'g'), '');
begin
  if not public.pcp_autorizado() then perform public.pcp_negar('Usuário sem acesso'); end if;
  if alvo <> auth.uid() and not public.pcp_eh_admin() then perform public.pcp_negar('Só o administrador muda o contato de outra pessoa'); end if;
  if w is not null and length(w) in (10, 11) then w := '55' || w; end if;   -- DDD + número → 55 na frente
  if w is not null and w !~ '^[0-9]{12,13}$' then perform public.pcp_negar('WhatsApp inválido: use DDD + número, ex.: 11 91234-5678'); end if;
  p_email := nullif(lower(btrim(coalesce(p_email, ''))), '');
  if p_email is not null and p_email !~* '^[^@\s<>"'']+@[^@\s<>"'']+\.[a-z]{2,}$' then perform public.pcp_negar('E-mail inválido'); end if;
  insert into public.alerta_contatos (user_id, email, whatsapp, atualizado_em, atualizado_por)
       values (alvo, p_email, w, now(), auth.uid())
  on conflict (user_id) do update set email = excluded.email, whatsapp = excluded.whatsapp,
       atualizado_em = now(), atualizado_por = auth.uid();
end $$;

create or replace function public.pcp_aviso_pref(p_tipo text, p_canal text, p_ligado boolean)
  returns void language plpgsql security definer set search_path = public
as $$
begin
  if not public.pcp_autorizado() then perform public.pcp_negar('Usuário sem acesso'); end if;
  if not exists (select 1 from public.alerta_regras where tipo = p_tipo) then perform public.pcp_negar('Aviso desconhecido'); end if;
  if p_canal not in ('sistema','email','whatsapp') then perform public.pcp_negar('Canal inválido'); end if;
  insert into public.alerta_prefs (user_id, tipo, canal, ligado) values (auth.uid(), p_tipo, p_canal, coalesce(p_ligado, false))
  on conflict (user_id, tipo, canal) do update set ligado = excluded.ligado, atualizado_em = now();
end $$;

create or replace function public.pcp_aviso_lido(p_ids bigint[] default null)
  returns int language plpgsql security definer set search_path = public
as $$
declare n int;
begin
  if not public.pcp_autorizado() then perform public.pcp_negar('Usuário sem acesso'); end if;
  update public.alerta_envios set lido_em = now()
   where user_id = auth.uid() and canal = 'sistema' and lido_em is null and (p_ids is null or id = any(p_ids));
  get diagnostics n = row_count;
  return n;
end $$;

-- Admin e PCP ajustam as regras (ligar/desligar, limite, setores que recebem, canais padrão)
create or replace function public.pcp_aviso_regra(p_tipo text, p_ativo boolean, p_limite numeric, p_setores text[], p_canais text[])
  returns void language plpgsql security definer set search_path = public
as $$
begin
  if coalesce(public.pcp_setor(), '') not in ('admin','pcp') then perform public.pcp_negar('Só administrador ou PCP mudam as regras de aviso'); end if;
  if p_tipo = 'teste' then perform public.pcp_negar('O aviso de teste não tem regra'); end if;
  if not (coalesce(p_setores, '{}') <@ (public.pcp_areas() || array['admin'])) then perform public.pcp_negar('Setor inválido'); end if;
  if not (coalesce(p_canais, '{}') <@ array['sistema','email','whatsapp']) then perform public.pcp_negar('Canal inválido'); end if;
  if p_limite is not null and (p_limite < 0 or p_limite > 1440) then perform public.pcp_negar('Limite inválido'); end if;
  if p_tipo = 'resumo_diario' and p_limite is not null and (p_limite < 0 or p_limite > 23) then perform public.pcp_negar('Hora do resumo: de 0 a 23'); end if;
  if p_tipo = 'op_baixa' and p_limite is not null and (p_limite < 1 or p_limite > 100) then perform public.pcp_negar('Limite da OP: de 1 a 100%'); end if;
  update public.alerta_regras set ativo = coalesce(p_ativo, ativo), limite = case when tipo in ('resumo_diario','parada_longa','op_baixa') then coalesce(p_limite, limite) else limite end,
         setores = coalesce(p_setores, setores), canais = coalesce(p_canais, canais),
         atualizado_em = now(), atualizado_por = auth.uid()
   where tipo = p_tipo;
  if not found then perform public.pcp_negar('Aviso desconhecido'); end if;
end $$;

create or replace function public.pcp_aviso_teste()
  returns bigint language plpgsql security definer set search_path = public
as $$
declare ev bigint;
begin
  if not public.pcp_autorizado() then perform public.pcp_negar('Usuário sem acesso'); end if;
  if exists (select 1 from public.alerta_eventos where tipo = 'teste' and dados->>'por' = auth.uid()::text and criado_em > now() - interval '1 minute') then
    perform public.pcp_negar('Espere 1 minuto para mandar outro teste');
  end if;
  ev := public.pcp_alerta_emitir('teste', 'teste:' || auth.uid() || ':' || extract(epoch from clock_timestamp())::bigint,
          'Teste de aviso do PCP Don Jaime',
          'Se você recebeu esta mensagem, os avisos estão funcionando para ' || coalesce(public.pcp_meu_nome(), 'você') || '.',
          'avisos', jsonb_build_object('por', auth.uid()), '{}', array[auth.uid()]);
  perform public.pcp_avisos_chamar();
  return ev;
end $$;

-- ---------------------------------------------------------------------
-- 6) Chamados: abrir e mexer (só por função)
-- ---------------------------------------------------------------------
create or replace function public.pcp_pode_chamado() returns boolean
  language sql stable security definer set search_path = public as $$ select public.pcp_pode_tela('areas') $$;

create or replace function public.pcp_chamado_abrir(p_chave text, p_destino text, p_titulo text, p_texto text,
    p_prioridade text, p_responsavel uuid, p_prazo timestamptz, p_op text default null)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare c public.chamados; nid text; quem text := public.pcp_meu_nome();
begin
  if not public.pcp_pode_chamado() then perform public.pcp_negar('Sua tela Integração entre áreas não está liberada'); end if;
  if p_chave is not null then
    select * into c from public.chamados where chave = p_chave;
    if c.id is not null then return to_jsonb(c); end if;
  end if;
  if p_destino is null or not (p_destino = any(public.pcp_areas())) then perform public.pcp_negar('Escolha a área que vai atender'); end if;
  if length(btrim(coalesce(p_titulo, ''))) < 3 then perform public.pcp_negar('Escreva o assunto do chamado (mínimo 3 letras)'); end if;
  if p_responsavel is null or not exists (select 1 from public.profiles where id = p_responsavel and ativo) then
    perform public.pcp_negar('Escolha um responsável ativo');
  end if;
  if p_prazo is null then perform public.pcp_negar('Informe o prazo'); end if;
  if p_prazo < now() - interval '5 minutes' then perform public.pcp_negar('O prazo não pode estar no passado'); end if;
  if p_prazo > now() + interval '90 days' then perform public.pcp_negar('Prazo de no máximo 90 dias'); end if;
  if coalesce(p_prioridade, 'normal') not in ('baixa','normal','urgente') then perform public.pcp_negar('Prioridade inválida'); end if;
  if p_op is not null and not exists (select 1 from public.ordens_producao where id = p_op and deleted_at is null) then
    perform public.pcp_negar('OP não encontrada');
  end if;
  nid := 'CH-' || lpad(nextval('public.chamados_numero_seq')::text, 4, '0');
  insert into public.chamados (id, chave, origem, destino, titulo, texto, prioridade, responsavel, prazo, op_id)
       values (nid, p_chave, coalesce(public.pcp_setor(), 'admin'), p_destino, btrim(p_titulo), nullif(btrim(coalesce(p_texto, '')), ''),
               coalesce(p_prioridade, 'normal'), p_responsavel, p_prazo, p_op)
  returning * into c;
  insert into public.chamado_eventos (chamado_id, tipo, texto, por, por_nome) values (nid, 'abriu', c.titulo, auth.uid(), quem);
  perform public.pcp_alerta_emitir('chamado_novo', 'ch:' || nid,
     (case when c.prioridade = 'urgente' then 'URGENTE · ' else '' end) || 'Chamado ' || nid || ' para ' || public.pcp_area_nome(c.destino) || ': ' || c.titulo,
     coalesce(quem, 'Alguém') || ' (' || public.pcp_area_nome(c.origem) || ') abriu um chamado. Prazo: ' ||
       to_char(c.prazo at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') ||
       '. Responsável: ' || coalesce((select coalesce(nullif(btrim(nome_completo), ''), usuario) from public.profiles where id = c.responsavel), '?') ||
       coalesce('. ' || c.texto, ''),
     'areas', jsonb_build_object('chamado', nid), array[c.destino], array[c.responsavel], auth.uid());
  perform public.pcp_avisos_chamar();
  return to_jsonb(c);
end $$;

create or replace function public.pcp_chamado_acao(p_id text, p_acao text, p_texto text default null,
    p_responsavel uuid default null, p_prazo timestamptz default null)
  returns jsonb language plpgsql security definer set search_path = public
as $$
declare c public.chamados; s text := public.pcp_setor(); eu uuid := auth.uid(); quem text := public.pcp_meu_nome();
        cuida boolean; t text := nullif(btrim(coalesce(p_texto, '')), ''); msg text; avisa uuid[];
begin
  if not public.pcp_pode_chamado() then perform public.pcp_negar('Sua tela Integração entre áreas não está liberada'); end if;
  select * into c from public.chamados where id = p_id and deleted_at is null for update;
  if c.id is null then perform public.pcp_negar('Chamado não encontrado'); end if;
  cuida := s in ('admin','pcp') or s = c.destino or eu = c.responsavel;
  if p_acao = 'comentario' then
    if t is null then perform public.pcp_negar('Escreva o comentário'); end if;
    msg := 'comentou: ' || t;
  elsif p_acao in ('assumir','andamento','resolver','responsavel','prazo') then
    if not cuida then perform public.pcp_negar('Só a área que atende, o responsável ou o PCP mexem neste chamado'); end if;
    if c.situacao in ('resolvido','cancelado') and p_acao <> 'prazo' then perform public.pcp_negar('Chamado encerrado: reabra antes'); end if;
    if p_acao = 'assumir' then
      update public.chamados set responsavel = eu, situacao = 'andamento', iniciado_em = coalesce(iniciado_em, now()) where id = p_id;
      msg := 'assumiu o chamado';
    elsif p_acao = 'andamento' then
      update public.chamados set situacao = 'andamento', iniciado_em = coalesce(iniciado_em, now()) where id = p_id;
      msg := 'começou a atender';
    elsif p_acao = 'resolver' then
      if t is null then perform public.pcp_negar('Conte o que foi feito para resolver'); end if;
      update public.chamados set situacao = 'resolvido', resolvido_em = now(), iniciado_em = coalesce(iniciado_em, now()), resolucao = t where id = p_id;
      msg := 'resolveu: ' || t;
    elsif p_acao = 'responsavel' then
      if p_responsavel is null or not exists (select 1 from public.profiles where id = p_responsavel and ativo) then
        perform public.pcp_negar('Escolha um responsável ativo');
      end if;
      update public.chamados set responsavel = p_responsavel where id = p_id;
      msg := 'passou para ' || (select coalesce(nullif(btrim(nome_completo), ''), usuario) from public.profiles where id = p_responsavel);
    else
      if p_prazo is null or p_prazo < now() - interval '5 minutes' or p_prazo > now() + interval '90 days' then
        perform public.pcp_negar('Prazo inválido (entre agora e 90 dias)');
      end if;
      update public.chamados set prazo = p_prazo where id = p_id;
      msg := 'mudou o prazo para ' || to_char(p_prazo at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI');
    end if;
  elsif p_acao in ('reabrir','cancelar') then
    if not (cuida or eu = c.criado_por) then perform public.pcp_negar('Só quem abriu, a área que atende ou o PCP'); end if;
    if p_acao = 'reabrir' then
      if c.situacao not in ('resolvido','cancelado') then perform public.pcp_negar('O chamado já está aberto'); end if;
      update public.chamados set situacao = 'aberto', resolvido_em = null where id = p_id;
      msg := 'reabriu' || coalesce(': ' || t, '');
    else
      if c.situacao in ('resolvido','cancelado') then perform public.pcp_negar('Chamado já encerrado'); end if;
      if t is null then perform public.pcp_negar('Diga por que está cancelando'); end if;
      update public.chamados set situacao = 'cancelado', resolvido_em = now(), resolucao = t where id = p_id;
      msg := 'cancelou: ' || t;
    end if;
  else
    perform public.pcp_negar('Ação inválida');
  end if;
  insert into public.chamado_eventos (chamado_id, tipo, texto, por, por_nome)
       values (p_id, case p_acao when 'assumir' then 'assumiu' when 'resolver' then 'resolveu' when 'reabrir' then 'reabriu'
                                 when 'cancelar' then 'cancelou' else p_acao end,
               coalesce(t, case p_acao when 'responsavel' then substr(msg, 13) when 'prazo' then to_char(p_prazo at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') end),
               eu, quem);
  select * into c from public.chamados where id = p_id;
  avisa := array_remove(array[c.criado_por, c.responsavel], null);
  perform public.pcp_alerta_emitir('chamado_mudou', 'chm:' || p_id || ':' || (select max(id) from public.chamado_eventos where chamado_id = p_id),
     'Chamado ' || p_id || ': ' || c.titulo, coalesce(quem, 'Alguém') || ' ' || msg,
     'areas', jsonb_build_object('chamado', p_id), '{}', avisa, eu);
  if p_acao = 'responsavel' then   -- o novo responsável recebe como chamado novo
    perform public.pcp_alerta_emitir('chamado_novo', 'chr:' || p_id || ':' || p_responsavel || ':' || extract(epoch from now())::bigint,
       'Chamado ' || p_id || ' agora é seu: ' || c.titulo, coalesce(quem, 'Alguém') || ' passou o chamado para você. Prazo: ' ||
       to_char(c.prazo at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') || '.', 'areas', jsonb_build_object('chamado', p_id), '{}', array[p_responsavel], eu);
  end if;
  perform public.pcp_avisos_chamar();
  return to_jsonb(c);
end $$;

-- ---------------------------------------------------------------------
-- 7) Necessidade de MP no servidor (igual à tela MRP): MP = (acabado − produzido) ÷ (1 − perda)
--    pcp_produtos_ref é cópia do catálogo do site (CAT no index.html): perda total (t), injeção (i)
--    e material. Se um produto novo entrar no catálogo, rode de novo o trecho "insert" abaixo.
-- ---------------------------------------------------------------------
create table if not exists public.pcp_produtos_ref (
  sku      text primary key,
  nome     text not null,
  grupo    text not null,
  material text not null,
  t        numeric,
  i        numeric,
  atualizado_em timestamptz not null default now()
);
alter table public.pcp_produtos_ref enable row level security;
revoke all on public.pcp_produtos_ref from anon, authenticated;
grant select on public.pcp_produtos_ref to authenticated;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='pcp_produtos_ref' and policyname='pcp_produtos_ref: ler') then
    create policy "pcp_produtos_ref: ler" on public.pcp_produtos_ref for select to authenticated using (public.pcp_autorizado());
  end if;
end $$;

-- Catálogo (gerado do CAT do index.html 2.3: 102 produtos)
insert into public.pcp_produtos_ref (sku, nome, grupo, material, t, i) values
('03.01.01.001','GRANEL - FRANGO ASSADO - CP15','Aves','ave',0.22,0.2),
('03.01.01.002','GRANEL - COXA COM SOBRECOXA ASSADA','Aves','ave',0.235,0.24),
('03.01.01.003','GRANEL - FILÉ DE COXA COM SOBRECOXA ASSADA','Aves','ave',0.32,0.12),
('03.01.01.004','GRANEL - FILÉ DE PEITO ASSADO','Aves','ave',0.3137,0.24),
('03.01.01.007','GRANEL - TESTES AVES','Aves','ave',null,null),
('03.01.01.008','GRANEL - SOBRECOXA ASSADA','Aves','ave',0.4048,0.2),
('03.01.01.009','GRANEL - COXINHA DA ASA DE FRANGO ASSADA','Aves','ave',0.3546,0.08),
('03.01.01.010','GRANEL - MEIO DA ASA DE FRANGO ASSADA','Aves','ave',0.4276,0.12),
('03.01.01.011','GRANEL - COXA SOLTEIRA DE FRANGO ASSADA','Aves','ave',0.2647,0.23),
('03.01.01.014','GRANEL - FRANGO ASSADO - CP19','Aves','ave',0.2002,0.2),
('03.01.01.016','GRANEL - GPA -  FRANGO ASSADO - PF 900G','Aves','ave',0.2002,0.27),
('03.01.01.017','BOLSA - FRANGO ASSADO - PF 900G - DON JAIME','Aves','ave',0.28,0.2),
('03.01.01.018','BOLSA - COXA COM SOBRECOXA ASSADA - DON JAIME','Aves','ave',0.265,0.24),
('03.01.01.019','BOLSA - FILE DE COXA COM SOBRECOXA ASSADA - DON JAIME','Aves','ave',0.32,0.12),
('03.01.01.020','BOLSA - FILE DE PEITO ASSADO - DON JAIME','Aves','ave',0.3137,0.24),
('03.01.01.021','BOLSA - SOBRECOXA ASSADA - DON JAIME','Aves','ave',0.4048,0.2),
('03.01.01.022','BOLSA - MEIO DA ASA ASSADA - DON JAIME','Aves','ave',0.4276,0.12),
('03.01.01.024','GRANEL - FRANGO ESPALMADO ASSADO','Aves','ave',0.3029,0.2),
('03.01.01.025','GRANEL - HIROTA -  FRANGO ASSADO','Aves','ave',0.22,0.2),
('03.01.01.028','GRANEL - AVE NATALINA ASSADA','Aves','ave',0.22,0.2),
('03.01.01.031','GRANEL - FRANGO ASSADO COM FAROFA','Aves','ave',0.22,0.2),
('03.01.01.032','GRANEL - CHESTER ASSADO','Aves','ave',0.22,0.2),
('03.01.01.033','BOLSA - KORIN - MEIO FRANGO ASSADO','Aves','ave',null,null),
('03.01.01.034','BOLSA - KORIN - MEIO DA ASA ASSADO','Aves','ave',null,null),
('03.01.01.035','BOLSA - KORIN - COXA COM SOBRECOXA ASSADO','Aves','ave',null,null),
('03.01.01.036','BOLSA - KORIN - COXINHA DA ASA ASSADO','Aves','ave',null,null),
('03.01.01.037','GRANEL -  FRANGO ASSADO - CP12','Aves','ave',0.22,0.2),
('03.01.01.038','GRANEL - FRANGO ASSADO - CP17','Aves','ave',0.22,0.2),
('03.01.01.039','GRANEL  FRANGO ASSADO (DUPLO) CP 17 - ANGELONI','Aves','ave',null,null),
('03.01.01.041','GRANEL - FRANGO ASSADO INTEIRO - PF 900G','Aves','ave',0.22,0.2),
('03.01.01.042','GRANEL - MEIO FRANGO ASSADO - PF 450G','Aves','ave',0.22,0.2),
('03.01.01.043','GRANEL - FILÉ DE COXA COM SOBRECOXA - PF 1200G','Aves','ave',0.32,0.12),
('03.01.01.044','GRANEL- MEIO PEITO DE PERU','Aves','peru',0.4,0),
('03.01.01.045','GRANEL - PERU','Aves','peru',0.4,0),
('03.01.01.046','BOLSA - POLLO ASADO PESO FIJO 900G - DON JAIME','Aves','ave',0.23,0.2),
('03.01.01.047','GRANEL - POLLO DOBLE ASADO','Aves','ave',0.2002,0.2),
('03.01.01.048','GRANEL - FILETE DE PECHUGA DE POLLO','Aves','ave',0.3137,0.24),
('03.01.01.050','GRANEL -0036/5172  FRANGO ASSADO GPA','Aves','ave',0.2002,0.27),
('03.01.01.051','GRANEL - FRANGO ASSADO FP (GPA)','Aves','ave',0.2002,0.27),
('03.01.01.052','MUSLO CON CONTRAMUSLO','Aves','ave',0.265,0.24),
('03.01.01.054','GRANEL - FRANGO ASSADO INTEIRO - PF 900G c/ 2 UNIDADES C/ EMBALAGEM','Aves','ave',0.22,0.2),
('03.01.01.055','FS - SOBRECOXA DE FRANGO ASSADA','Aves','ave',0.4048,0.2),
('03.01.01.056','FS - COXA E SOBRECOXA DE FRANGO ASSADA','Aves','ave',0.2002,0.27),
('03.01.01.057','FS - FILE DE COXA E SOBRECOXA ASSADA','Aves','ave',0.28,0.2),
('03.01.01.058','FS - FILE DE PEITO DE FRANGO ASSADO','Aves','ave',0.32,0.12),
('03.01.01.059','FS – FILEZINHO DE SASSAMI, TEMPERADO, ASSADO E RESFRIADO','Aves','ave',0.4,0.24),
('03.01.01.060','GRANEL – MEIO FRANGO ASSADO','Aves','ave',0.22,0.2),
('03.01.02.002','SKIN - FILÉ DE COXA COM SOBRECOXA ASSADO - PF 190G','Aves','ave',0.32,0.12),
('03.01.02.006','SKIN - FILÉ DE COXA COM SOBRECOXA ASSADO - PF 600G','Aves','ave',0.32,0.12),
('03.01.02.007','SKIN - MEIO FRANGO ASSADO - PF 400G','Aves','ave',0.4276,0.1243),
('03.01.02.008','SKIN MGO - FILÉ DE COXA COM SOBRECOXA ASSADO - PF 190G','Aves','ave',0.32,0.12),
('03.01.03.001','BANDEJA - FRANGO ASSADO - PF 900G - DON JAIME','Aves','ave',null,null),
('03.01.03.002','BANDEJA - MEIO FRANGO ASSADO - PF 425G - DON JAIME','Aves','ave',null,null),
('03.01.03.004','BANDEJA- COXA COM SOBRECOXA ASSADA - PF 300G  - DON JAIME','Aves','ave',null,null),
('03.02.01.002','GRANEL - PERNIL SUINO ASSADO','Suínos','suino',0.217,0.3),
('03.02.01.003','GRANEL - LOMBO SUINO ASSADO','Suínos','suino',0.13,0.4),
('03.02.01.005','GRANEL - TESTES SUINOS','Suínos','suino',null,null),
('03.02.01.006','GRANEL - PANCETA SUINA ASSADA','Suínos','suino',0.15,0.4),
('03.02.01.008','GRANEL - SOBREPALETA SUINA ASSADA','Suínos','suino',0.3,0.3),
('03.02.01.009','GRANEL - PERNIL SUINO MARINADO ASSADO','Suínos','suino',0.32,0.3),
('03.02.01.010','GRANEL - COSTELA SUINA ASSADA','Suínos','suino',0.2,0.24),
('03.02.01.014','BOLSA - COSTELA SUINA ASSADA - DON JAIME','Suínos','suino',0.2,0.24),
('03.02.01.015','BOLSA - PERNIL SUINO ASSADO - DON JAIME','Suínos','suino',0.28,0.3),
('03.02.01.016','BOLSA - LOMBO SUINO ASSADO - DON JAIME','Suínos','suino',0.22,0.4),
('03.02.01.017','GRANEL - LINGUICA ASSADA','Suínos','suino',null,null),
('03.02.01.020','GRANEL - COSTELA RIPA FINA ASSADA','Suínos','suino',0.15,0.24),
('03.02.01.021','GRANEL - COSTELA SUINA ASSADA - FATIADA - PF 400G','Suínos','suino',0.15,0.24),
('03.02.01.022','GRANEL - LOMBO SUINO ASSADO - FATIADO - PF 900G','Suínos','suino',0.13,0.4),
('03.02.01.025','BOLSA - COSTILLA DE CERDO','Suínos','suino',0.2818,0.4),
('03.02.01.026','GRANEL - LOMBO SUINO ASSADO FATIADO','Suínos','suino',0.2582,0.4),
('03.02.01.027','GRANEL - PERNIL SUINO ASSADO FATIADO','Suínos','suino',0.3276,0.4),
('03.02.01.028','GRANEL - SOBREPALETA SUINA ASSADA FATIADA','Suínos','suino',0.2568,0.24),
('03.02.01.029','FS - COSTELA SUINA ASSADA','Suínos','suino',0.23,0.2),
('03.02.01.030','NT - PERNIL SUÍNO ASSADO','Suínos','suino',0.217,0.3),
('03.02.01.031','NT - LOMBO SUÍNO ASSADO','Suínos','suino',0.13,0.4),
('03.02.01.033','FS - SOBREPALETA SUINA ASSADA','Suínos','suino',null,null),
('03.02.01.034','FS - PERNIL SUINO ASSADO','Suínos','suino',null,null),
('03.02.01.035','FS - LOMBO SUINO ASSADO','Suínos','suino',null,null),
('03.02.02.002','SKIN - COSTELA SUINA ASSADA - PF 500G','Suínos','suino',0.2,0.24),
('03.02.02.003','SKIN - LOMBO SUINO ASSADO PF - 150 g','Suínos','suino',0.13,0.4),
('03.02.02.004','SKIN - LOMBO SUINO ASSADO PF - 300G','Suínos','suino',0.13,0.4),
('03.02.02.005','SKIN MGO - LOMBO SUINO ASSADO PF','Suínos','suino',0.13,0.4),
('03.02.03.003','BANDEJA - LINGUICA ASSADA - 225G - DON JAIME','Suínos','suino',null,null),
('03.02.03.004','BANDEJA - COSTELINHA ASSADA - PF 150G - DON JAIME','Suínos','suino',null,null),
('03.03.01.001','GRANEL - TESTE BOVINO','Bovinos','bovino',null,null),
('03.03.01.002','GRANEL - MAMINHA BOVINA TEMPERADA E ASSADA','Bovinos','bovino',0.2818,0.4),
('03.03.01.003','GRANEL - CUPIM BOVINO TEMPERADO E ASSADO','Bovinos','bovino',0.2582,0.4),
('03.03.01.004','GRANEL - LAGARTO BOVINO TEMPERADO E ASSADO','Bovinos','bovino',0.3276,0.4),
('03.03.01.005','GRANEL - COSTELA BOVINA TEMPERADA E ASSADA','Bovinos','bovino',0.3276,0.4),
('03.03.01.008','GRANEL - LAGARTO BOVINO FATIADO TEMPERADO E ASSADO','Bovinos','bovino',0.3276,0.4),
('03.03.01.010','BOLSA - LAGARTO BOVINO ASSADO - DON JAIME','Bovinos','bovino',0.3276,0.4),
('03.03.01.011','BOLSA - MAMINHA BOVINA ASSADA - DON JAIME','Bovinos','bovino',0.2818,0.4),
('03.03.01.012','BOLSA - CUPIM BOVINO ASSADO - DON JAIME','Bovinos','bovino',0.2582,0.4),
('03.03.01.014','GRANEL - CUPIM BOVINO TEMP ASSADO FATIADO','Bovinos','bovino',0.2582,0.4),
('03.03.01.015','GRANEL - MAMINHA BOVINA TEMP. ASSADA FATIADA','Bovinos','bovino',0.3276,0.4),
('03.03.01.016','FS - CUPIM BOVINO ASSADO','Bovinos','bovino',0.2582,0.4),
('03.03.01.017','NT - MAMINHA BOVINA ASSADA','Bovinos','bovino',0.2818,0.4),
('03.03.01.019','LAGARTO BOVINO FATIADO - PONTAS DO LAGARTO FATIADO','Bovinos','bovino',0.3276,0.4),
('03.03.01.020','FS - MAMINHA BOVINA TEMPERADA E ASSADA','Bovinos','bovino',null,null),
('03.03.01.021','FS - LAGARTO BOVINO TEMPERADO E ASSADO','Bovinos','bovino',null,null),
('09.01.01.025','MP – LAGARTO BOVINO TEMPERADO, ASSADO E RESFRIADO','Bovinos','bovino',0.3276,0.4),
('09.01.01.030','MP - MAMINHA BOVINA ASSADA','Bovinos','bovino',0.2818,0.4)
on conflict (sku) do update set nome=excluded.nome, grupo=excluded.grupo, material=excluded.material, t=excluded.t, i=excluded.i, atualizado_em=now();

create or replace function public.pcp_mp_situacao()
  returns table (material text, nome text, necessario numeric, saldo numeric)
  language sql stable security definer set search_path = public
as $$
  with perd as (select coalesce((select dados from public.pcp_estado where chave = 'perdas' and deleted_at is null), '{}'::jsonb) j),
  ops as (
    select r.material,
           greatest(0, coalesce(public.pcp_num(o.dados->>'qtd'), 0) - coalesce(public.pcp_num(o.dados->>'pr'), 0))
             / nullif(1 - coalesce(public.pcp_num(o.dados->>'t'), public.pcp_num(perd.j->(o.dados->>'sku')->>'t'), r.t), 0) as mp,
           coalesce(public.pcp_num(o.dados->>'i'), public.pcp_num(perd.j->(o.dados->>'sku')->>'i'), r.i, 0) as inj,
           coalesce(public.pcp_num(o.dados->>'t'), public.pcp_num(perd.j->(o.dados->>'sku')->>'t'), r.t) as t
      from public.ordens_producao o
      join public.pcp_produtos_ref r on r.sku = o.dados->>'sku'
      cross join perd
     where o.deleted_at is null and coalesce(o.dados->>'st', '') <> 'Concluída'),
  nec as (
    select material, sum(mp) n from ops where t is not null and mp is not null group by 1
    union all
    select 'temp', sum(mp * inj * 0.072) from ops where t is not null and mp is not null),
  real as (select exists (select 1 from public.estoque_movimentos where deleted_at is null) r),
  man as (select coalesce((select dados from public.pcp_estado where chave = 'mat' and deleted_at is null), '{}'::jsonb) j)
  select m.id, m.nome, coalesce((select sum(n) from nec where nec.material = m.id), 0),
         case when (select r from real)
              then coalesce((select sum(l.saldo) from public.estoque_lotes l where l.material = m.id and l.deleted_at is null), 0)
              else coalesce(public.pcp_num((select j from man)->>m.id), 0) end
    from public.pcp_materiais m
   where m.ativo and m.id in ('ave','peru','suino','bovino','temp')
   order by m.ordem
$$;

-- ---------------------------------------------------------------------
-- 8) Chamar a Edge Function que manda e-mail/WhatsApp (só se houver algo pendente)
--    O código de acesso fica no Vault (gerado aqui, aleatório) e nunca no repositório.
-- ---------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from vault.secrets where name = 'pcp_avisos_token') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'pcp_avisos_token', 'PCP: chamada do banco para a Edge Function pcp-avisos');
  end if;
end $$;

create or replace function public.pcp_aviso_token() returns text
  language sql stable security definer set search_path = public as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'pcp_avisos_token' $$;

create or replace function public.pcp_avisos_chamar() returns void
  language plpgsql security definer set search_path = public
as $$
begin
  if not exists (select 1 from public.alerta_envios where status = 'pendente' and canal in ('email','whatsapp')) then return; end if;
  perform net.http_post(
    url := 'https://hguergtcflbezdidvwyl.supabase.co/functions/v1/pcp-avisos',
    body := jsonb_build_object('acao', 'enviar'),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-pcp-token', public.pcp_aviso_token()),
    timeout_milliseconds := 30000);
exception when others then
  raise warning 'pcp_avisos_chamar: %', sqlerrm;   -- falha na chamada não pode travar o chamado nem a rotina
end $$;

-- A Edge Function (com a chave de serviço, que só existe dentro do Supabase) usa estas duas:
create or replace function public.pcp_avisos_pendentes(p_limite int default 50)
  returns table (envio_id bigint, canal text, endereco text, nome text, tipo text, titulo text, texto text, link text, tentativas int)
  language sql security definer set search_path = public
as $$
  select e.id, e.canal, e.endereco, coalesce(nullif(btrim(p.nome_completo), ''), p.usuario), v.tipo, v.titulo, v.texto, v.link, e.tentativas
    from public.alerta_envios e join public.alerta_eventos v on v.id = e.evento_id
    left join public.profiles p on p.id = e.user_id
   where e.status = 'pendente' and e.canal in ('email','whatsapp') and e.criado_em > now() - interval '1 day'
   order by e.id limit greatest(1, least(p_limite, 200)) $$;

create or replace function public.pcp_avisos_marcar(p_id bigint, p_status text, p_erro text default null)
  returns void language sql security definer set search_path = public
as $$
  update public.alerta_envios
     set status = case when p_status = 'erro' and tentativas + 1 < 5 then 'pendente' else p_status end,
         tentativas = tentativas + 1, erro = left(p_erro, 500),
         enviado_em = case when p_status = 'enviado' then now() else enviado_em end
   where id = p_id $$;

-- envio pendente há mais de 1 dia (ex.: e-mail ainda não configurado) para de esperar
create or replace function public.pcp_avisos_expirar() returns void
  language sql security definer set search_path = public as $$
  update public.alerta_envios set status = 'sem_canal', erro = coalesce(erro, 'não enviado em 24 h')
   where status = 'pendente' and criado_em <= now() - interval '1 day' $$;

-- ---------------------------------------------------------------------
-- 9) A rotina que roda a cada minuto e gera os avisos
-- ---------------------------------------------------------------------
create or replace function public.pcp_alertas_gerar() returns int
  language plpgsql security definer set search_path = public
as $$
declare hoje date := public.pcp_hoje(); agora timestamp := now() at time zone 'America/Sao_Paulo';
        lim numeric; r record; n int := 0; txt text; t2 text; esper numeric; ev bigint;
begin
  -- a) parada aberta (não planejada) há mais que o limite
  select limite into lim from public.alerta_regras where tipo = 'parada_longa' and ativo;
  if lim is not null then
    for r in select p.id, p.dados->>'s' s, p.dados->>'mot' mot, (p.dados->>'ini')::timestamptz ini, p.dados->>'op' op
               from public.paradas p
              where p.deleted_at is null and p.dados->>'aberta' = 'true' and coalesce(p.dados->>'plan', 'false') <> 'true'
                and (p.dados->>'ini')::timestamptz <= now() - make_interval(mins => lim::int)
                and (p.dados->>'ini')::timestamptz > now() - interval '24 hours' loop
      ev := public.pcp_alerta_emitir('parada_longa', 'parada:' || r.id,
        r.s || ' parado há ' || round(extract(epoch from now() - r.ini) / 60) || ' min: ' || coalesce(r.mot, 'sem motivo'),
        'Parada aberta em ' || r.s || ' desde ' || to_char(r.ini at time zone 'America/Sao_Paulo', 'HH24:MI') ||
        ' (motivo: ' || coalesce(r.mot, '?') || ')' || coalesce(', OP ' || r.op, '') || '. Encerre a parada no Apontamento quando a linha voltar.',
        'apontamento', jsonb_build_object('parada', r.id));
      if ev is not null then n := n + 1; end if;
    end loop;
  end if;

  -- b) MP abaixo do necessário (uma vez por dia por material)
  if exists (select 1 from public.alerta_regras where tipo = 'mp_falta' and ativo) then
    for r in select * from public.pcp_mp_situacao() where saldo < necessario - 0.5 loop
      ev := public.pcp_alerta_emitir('mp_falta', 'mp:' || r.material || ':' || hoje,
        'Falta de ' || r.nome || ': faltam ' || public.pcp_fmt(r.necessario - r.saldo) || ' kg',
        'Saldo ' || public.pcp_fmt(r.saldo) || ' kg, necessário ' || public.pcp_fmt(r.necessario) || ' kg para as OPs abertas. Veja Matéria-prima (MRP) e Pedidos de compra.',
        'materiais', jsonb_build_object('material', r.material));
      if ev is not null then n := n + 1; end if;
    end loop;
  end if;

  -- c) pedido de compra vencido e não recebido por completo
  if exists (select 1 from public.alerta_regras where tipo = 'pedido_vencido' and ativo) then
    for r in select pc.id, pc.dados->>'num' num, pc.dados->>'forn' forn, pc.dados->>'prev' prev,
                    (select coalesce(sum(public.pcp_num(it->>'q')), 0) from jsonb_array_elements(coalesce(pc.dados->'itens', '[]')) it) ped,
                    (select coalesce(sum(rc.qtd), 0) from public.recebimentos rc where rc.pedido_id = pc.id and rc.deleted_at is null) rec
               from public.pedidos_compra pc
              where pc.deleted_at is null and coalesce(pc.dados->>'fech', '0') not in ('1', 'true')
                and coalesce(pc.dados->>'ex', '0') not in ('1', 'true')
                and pc.dados->>'prev' ~ '^\d{4}-\d\d-\d\d$' and (pc.dados->>'prev')::date < hoje
                and (pc.dados->>'prev')::date >= hoje - 60 loop
      continue when r.rec >= r.ped - 0.001;
      ev := public.pcp_alerta_emitir('pedido_vencido', 'ped:' || r.id || ':' || r.prev,
        'Pedido ' || coalesce(r.num, 's/ nº') || ' atrasado: ' || coalesce(r.forn, 'fornecedor'),
        'Entrega prevista para ' || to_char(r.prev::date, 'DD/MM') || '. Recebido ' || public.pcp_fmt(r.rec) || ' de ' || public.pcp_fmt(r.ped) ||
        '. Falta ' || public.pcp_fmt(r.ped - r.rec) || '. Cobre o fornecedor ou ajuste o plano.',
        'pedidos', jsonb_build_object('pedido', r.id));
      if ev is not null then n := n + 1; end if;
    end loop;
  end if;

  -- d) OP abaixo do planejado no fim de cada turno (até 20 min depois do fim)
  select limite into lim from public.alerta_regras where tipo = 'op_baixa' and ativo;
  if lim is not null and public.pcp_dia_producao(hoje) then
    for r in select t.setor, t.turno, t.fim,
                    (select count(*) from public.pcp_turnos x where x.setor = t.setor and x.ativo and x.fim > x.inicio and x.fim <= t.fim)::numeric
                      / nullif((select count(*) from public.pcp_turnos x where x.setor = t.setor and x.ativo), 0) frac
               from public.pcp_turnos t
              where t.ativo and t.fim > t.inicio
                and agora >= hoje + t.fim and agora < hoje + t.fim + interval '20 minutes' loop
      for txt, t2, esper in
        select o.id, public.pcp_fmt(public.pcp_num(o.dados->>'pr')) || ' de ' || public.pcp_fmt(public.pcp_num(o.dados->>'qtd') * r.frac) || ' kg esperados ('
                 || round(100 * coalesce(public.pcp_num(o.dados->>'pr'), 0) / nullif(public.pcp_num(o.dados->>'qtd') * r.frac, 0)) || '%)',
               public.pcp_num(o.dados->>'qtd') * r.frac
          from public.ordens_producao o
         where o.deleted_at is null and o.dados->>'s' = r.setor and o.dados->>'dt' = hoje::text
           and coalesce(o.dados->>'st', '') <> 'Concluída' and coalesce(public.pcp_num(o.dados->>'qtd'), 0) > 0
           and coalesce(public.pcp_num(o.dados->>'pr'), 0) < lim / 100 * public.pcp_num(o.dados->>'qtd') * r.frac loop
        ev := public.pcp_alerta_emitir('op_baixa', 'op:' || txt || ':' || hoje || ':t' || r.turno,
          txt || ' abaixo do planejado no fim do ' || r.turno || 'º turno (' || r.setor || ')',
          'Produzido ' || t2 || ' até ' || to_char(r.fim, 'HH24:MI') || '. Limite do aviso: ' || lim || '%.',
          'apontamento', jsonb_build_object('op', txt));
        if ev is not null then n := n + 1; end if;
      end loop;
    end loop;
  end if;

  -- e) chamado com prazo vencido
  for r in select c.* from public.chamados c
            where c.deleted_at is null and c.situacao in ('aberto','andamento') and c.prazo < now() and c.prazo > now() - interval '30 days' loop
    ev := public.pcp_alerta_emitir('chamado_atrasado', 'chp:' || r.id || ':' || extract(epoch from r.prazo)::bigint,
      'Chamado ' || r.id || ' passou do prazo: ' || r.titulo,
      'Prazo era ' || to_char(r.prazo at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI') || '. Área: ' || public.pcp_area_nome(r.destino) ||
      '. Responsável: ' || coalesce((select coalesce(nullif(btrim(nome_completo), ''), usuario) from public.profiles where id = r.responsavel), '?') || '.',
      'areas', jsonb_build_object('chamado', r.id),
      (select setores from public.alerta_regras where tipo = 'chamado_atrasado') || array[r.destino], array[r.responsavel]);
    if ev is not null then n := n + 1; end if;
  end loop;

  -- f) resumo do dia (na hora da regra, até 3 h depois, só em dia com produção)
  select limite into lim from public.alerta_regras where tipo = 'resumo_diario' and ativo;
  if lim is not null and public.pcp_dia_producao(hoje) and extract(hour from agora) >= lim and extract(hour from agora) < lim + 3
     and not exists (select 1 from public.alerta_eventos where chave = 'resumo:' || hoje) then
    ev := public.pcp_alerta_emitir('resumo_diario', 'resumo:' || hoje,
      'Resumo do PCP · ' || to_char(hoje, 'DD/MM/YYYY'), public.pcp_resumo_texto(hoje), 'painel', jsonb_build_object('dia', hoje));
    if ev is not null then n := n + 1; end if;
  end if;

  perform public.pcp_avisos_expirar();
  perform public.pcp_avisos_chamar();
  return n;
end $$;

create or replace function public.pcp_resumo_texto(d date) returns text
  language plpgsql stable security definer set search_path = public
as $$
declare s text := ''; x text; k int;
begin
  -- plano do dia
  select count(*), string_agg(st || ' ' || public.pcp_fmt(kg) || ' kg', ' · ' order by st) into k, x
    from (select o.dados->>'s' st, sum(public.pcp_num(o.dados->>'qtd')) kg, count(*) c
            from public.ordens_producao o where o.deleted_at is null and o.dados->>'dt' = d::text group by 1) a;
  s := s || 'PLANO DE HOJE: ' || coalesce((select count(*) from public.ordens_producao o where o.deleted_at is null and o.dados->>'dt' = d::text), 0)
       || ' OP(s)' || coalesce(': ' || x, '') || E'\n';
  -- OPs atrasadas (dia passado e não concluídas)
  select count(*), string_agg(id || ' (' || st || ', ' || to_char(dt::date, 'DD/MM') || ', falta ' || public.pcp_fmt(falta) || ' kg)', '; ' order by dt, id) into k, x
    from (select o.id, o.dados->>'s' st, o.dados->>'dt' dt,
                 greatest(0, coalesce(public.pcp_num(o.dados->>'qtd'), 0) - coalesce(public.pcp_num(o.dados->>'pr'), 0)) falta
            from public.ordens_producao o
           where o.deleted_at is null and coalesce(o.dados->>'st', '') <> 'Concluída'
             and o.dados->>'dt' ~ '^\d{4}-\d\d-\d\d$' and (o.dados->>'dt')::date < d
           order by o.dados->>'dt' limit 15) a;
  s := s || 'OPs ATRASADAS: ' || case when k > 0 then k || ' · ' || x else 'nenhuma' end || E'\n';
  -- faltas de MP
  select string_agg(nome || ' falta ' || public.pcp_fmt(necessario - saldo) || ' kg', '; ') into x
    from public.pcp_mp_situacao() where saldo < necessario - 0.5;
  s := s || 'FALTAS DE MP: ' || coalesce(x, 'nenhuma') || E'\n';
  -- entregas de fornecedor previstas para hoje
  select string_agg(coalesce(pc.dados->>'num', 's/ nº') || ' ' || coalesce(pc.dados->>'forn', ''), '; ') into x
    from public.pedidos_compra pc
   where pc.deleted_at is null and pc.dados->>'prev' = d::text and coalesce(pc.dados->>'fech', '0') not in ('1','true')
     and coalesce(pc.dados->>'ex', '0') not in ('1','true');
  s := s || 'ENTREGAS PREVISTAS HOJE: ' || coalesce(x, 'nenhuma') || E'\n';
  -- lotes vencendo ou vencidos com saldo
  select string_agg(m.nome || ' lote ' || l.lote_forn || ' (' || public.pcp_fmt(l.saldo) || ' kg, vence ' || to_char(l.validade, 'DD/MM') || ')', '; ' order by l.validade) into x
    from public.estoque_lotes l join public.pcp_materiais m on m.id = l.material
   where l.deleted_at is null and l.saldo > 0 and l.validade is not null and l.validade <= d + m.dias_aviso;
  s := s || 'LOTES VENCENDO: ' || coalesce(x, 'nenhum') || E'\n';
  -- chamados
  select count(*) filter (where situacao in ('aberto','andamento')), count(*) filter (where situacao in ('aberto','andamento') and prazo < now())
    into k, x from public.chamados where deleted_at is null;
  s := s || 'CHAMADOS ABERTOS: ' || k || coalesce(' (' || nullif(x, '0') || ' atrasado(s))', '');
  return s;
end $$;

-- ---------------------------------------------------------------------
-- 10) Permissões das funções
-- ---------------------------------------------------------------------
revoke all on function public.pcp_alerta_emitir(text, text, text, text, text, jsonb, text[], uuid[], uuid),
  public.pcp_alertas_gerar(), public.pcp_resumo_texto(date), public.pcp_avisos_chamar(), public.pcp_aviso_token(),
  public.pcp_avisos_pendentes(int), public.pcp_avisos_marcar(bigint, text, text), public.pcp_avisos_expirar(),
  public.pcp_mp_situacao(), public.pcp_dia_producao(date)
  from public, anon, authenticated;
grant execute on function public.pcp_aviso_token(), public.pcp_avisos_pendentes(int), public.pcp_avisos_marcar(bigint, text, text)
  to service_role;
grant execute on function public.pcp_mp_situacao(), public.pcp_dia_producao(date) to authenticated;

revoke all on function public.pcp_aviso_contato(text, text, uuid), public.pcp_aviso_pref(text, text, boolean),
  public.pcp_aviso_lido(bigint[]), public.pcp_aviso_regra(text, boolean, numeric, text[], text[]), public.pcp_aviso_teste(),
  public.pcp_chamado_abrir(text, text, text, text, text, uuid, timestamptz, text),
  public.pcp_chamado_acao(text, text, text, uuid, timestamptz), public.pcp_pessoas(), public.pcp_pode_chamado(),
  public.pcp_meu_nome() from public, anon;
grant execute on function public.pcp_aviso_contato(text, text, uuid), public.pcp_aviso_pref(text, text, boolean),
  public.pcp_aviso_lido(bigint[]), public.pcp_aviso_regra(text, boolean, numeric, text[], text[]), public.pcp_aviso_teste(),
  public.pcp_chamado_abrir(text, text, text, text, text, uuid, timestamptz, text),
  public.pcp_chamado_acao(text, text, text, uuid, timestamptz), public.pcp_pessoas(), public.pcp_pode_chamado(),
  public.pcp_meu_nome() to authenticated;

-- ---------------------------------------------------------------------
-- 11) Agenda: a cada minuto
-- ---------------------------------------------------------------------
do $$ begin
  if not exists (select 1 from cron.job where jobname = 'pcp-avisos') then
    perform cron.schedule('pcp-avisos', '* * * * *', 'select public.pcp_alertas_gerar()');
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 12) Cópia diária e restauração com as tabelas novas
-- ---------------------------------------------------------------------
create or replace function public.pcp_backup_tabelas() returns text[]
  language sql immutable as $$
  select array['pcp_estado','ordens_producao','apontamentos','paradas','recados','diario_producao',
               'pedidos_compra','recebimentos','pcp_calendario','pcp_capacidade','pcp_motivos','pcp_turnos',
               'pcp_materiais','estoque_lotes','estoque_movimentos','profiles','pcp_versao',
               'chamados','chamado_eventos','alerta_regras','alerta_contatos','alerta_prefs'] $$;

do $$ declare f text := pg_get_functiondef('public.pcp_restaurar(date, text[])'::regprocedure); begin
  if position('chamado_eventos' in f) = 0 then
    if position('''estoque_lotes'',''estoque_movimentos''] loop' in f) = 0 then
      raise exception 'pcp_restaurar mudou: atualize este trecho do script';
    end if;
    execute replace(f, '''estoque_lotes'',''estoque_movimentos''] loop',
                       '''estoque_lotes'',''estoque_movimentos'',''chamados'',''chamado_eventos'',''alerta_regras'',''alerta_contatos'',''alerta_prefs''] loop');
  end if;
end $$;
-- a numeração dos chamados continua depois da restauração
do $$ begin
  perform setval('public.chamados_numero_seq', greatest(1, coalesce((select max(substr(id, 4)::bigint) from public.chamados), 0)),
                 exists (select 1 from public.chamados));
end $$;

-- ---------------------------------------------------------------------
-- 13) Recado do mural para uma área também avisa a área (11/12, pedido do Well)
--     Só recados escritos à mão ("[de Área] ..."); registros automáticos do sistema não avisam.
-- ---------------------------------------------------------------------
insert into public.alerta_regras (tipo, nome, descricao, limite, setores, canais, ordem) values
 ('recado_novo', 'Recado do mural para a minha área', 'Recado escrito no mural de Integração entre áreas para a sua área.', null, '{}', '{sistema,email}', 7)
on conflict (tipo) do nothing;

create or replace function public.pcp_recado_aviso() returns trigger
  language plpgsql security definer set search_path = public
as $$
declare s text; quem text;
begin
  if public.pcp_flag('excluindo') or new.deleted_at is not null or coalesce(new.texto, '') not like '[de %' then return new; end if;
  s := case new.area when 'PCP' then 'pcp' when 'Produção' then 'producao' when 'Manutenção' then 'manutencao' when 'Qualidade' then 'qualidade'
         when 'Compras' then 'compras' when 'Comercial' then 'comercial' when 'Logística' then 'logistica' when 'Almoxarifado' then 'almoxarifado' end;
  if s is null then return new; end if;
  select coalesce(nullif(btrim(nome_completo), ''), usuario) into quem from public.profiles where id = new.criado_por;
  perform public.pcp_alerta_emitir('recado_novo', 'rec:' || new.id,
    'Recado para ' || new.area || coalesce(' de ' || quem, ''),
    regexp_replace(new.texto, '^\[de [^\]]*\]\s*', ''), 'areas', jsonb_build_object('recado', new.id),
    array[s], '{}', new.criado_por);
  perform public.pcp_avisos_chamar();
  return new;
exception when others then
  raise warning 'pcp_recado_aviso: %', sqlerrm;   -- aviso nunca impede o recado de ser salvo
  return new;
end $$;
revoke all on function public.pcp_recado_aviso() from public, anon, authenticated;
create or replace trigger aviso after insert on public.recados for each row execute function public.pcp_recado_aviso();

-- 14) Boas-vindas: o admin cadastra o e-mail junto com o usuário e a pessoa recebe um e-mail (SEM a senha)
--     (11/12, pedido do Well; migração alertas_parte7_boas_vindas). Todo e-mail termina com
--     "Atenciosamente, Equipe PCP Don Jaime" (feito na Edge Function pcp-avisos).
insert into public.alerta_regras (tipo, nome, descricao, limite, setores, canais, ativo, ordem)
values ('boas_vindas', 'Boas-vindas ao novo usuário', 'E-mail para a pessoa quando o administrador cria o usuário dela (sem senha).', null, '{}', '{sistema,email}', true, 10)
on conflict (tipo) do nothing;

create or replace function public.pcp_aviso_boas_vindas(p_login text, p_email text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.profiles; e text := nullif(lower(btrim(coalesce(p_email, ''))), ''); ev bigint;
begin
  if not public.pcp_eh_admin() then perform public.pcp_negar('Só o administrador cadastra usuários'); end if;
  select * into p from public.profiles where usuario = lower(btrim(p_login));
  if p.id is null then perform public.pcp_negar('Usuário não encontrado'); end if;
  if e is null then return jsonb_build_object('enviado', false); end if;
  if e !~* '^[^@\s<>"'']+@[^@\s<>"'']+\.[a-z]{2,}$' then perform public.pcp_negar('E-mail inválido'); end if;
  insert into public.alerta_contatos (user_id, email, atualizado_em, atualizado_por) values (p.id, e, now(), auth.uid())
  on conflict (user_id) do update set email = excluded.email, atualizado_em = now(), atualizado_por = auth.uid();
  ev := public.pcp_alerta_emitir('boas_vindas', 'bv:' || p.id || ':' || extract(epoch from clock_timestamp())::bigint,
    'Seu acesso ao sistema PCP Don Jaime',
    'Seu acesso ao sistema de PCP da Don Jaime foi criado.' || E'\n' ||
    'USUÁRIO: ' || p.usuario || E'\n' ||
    'SETOR: ' || public.pcp_area_nome(p.setor) || E'\n' ||
    'A senha é passada pelo administrador. Por segurança, ela não vai por e-mail. Pelo sistema você vai receber os avisos, recados e chamados da sua área.',
    'painel', jsonb_build_object('usuario', p.usuario), '{}', array[p.id]);
  perform public.pcp_avisos_chamar();
  return jsonb_build_object('enviado', ev is not null);
end $$;
revoke all on function public.pcp_aviso_boas_vindas(text, text) from public, anon;
grant execute on function public.pcp_aviso_boas_vindas(text, text) to authenticated;
