-- v3.0 (11/12/2026) · já aplicado no Supabase pelas migrações presenca_3_0, sugestoes_3_0, leitor_moldes_3_0,
-- seguranca_3_0, seguranca_3_0_regras_volta e modulos_futuros_3_0. Guardado aqui como registro (idempotente, sem DROP).
-- Resumo:
--  pcp_presenca          quem está online (cada usuário avisa a cada 45 s pela função pcp_presenca_ping; só o admin lê, via pcp_presenca_lista)
--  pcp_sugestoes         chamados de suporte (pcp_sugestao_abrir para todos; pcp_sugestao_responder só admin; cada um lê só os seus, admin lê todos)
--  pcp_leitor_moldes     o que o leitor de PDF aprendeu de cada fornecedor (pcp_leitor_aprender; lê quem tem a tela Pedidos)
--  pcp_modulos_futuros   briefings dos módulos futuros (só o admin lê; conteúdo carregado pelo SQL Editor, NÃO fica no repositório público)
--  Segurança: anon sem EXECUTE nas funções internas; search_path fixo em 6 funções;
--   vendas_semanais, plano_*, i9_exportacoes só para quem pode ver o plano (pcp_pode_plano('ler'));
--   estoque_lotes/movimentos só para quem tem tela estoque, materiais, formulario, pedidos ou apontamento.
create table if not exists public.pcp_presenca(user_id uuid primary key references auth.users(id) on delete cascade, usuario text, nome text, setor text, tela text, dispositivo text, online boolean not null default true, entrou_em timestamptz not null default now(), visto_em timestamptz not null default now());
alter table public.pcp_presenca enable row level security;
create table if not exists public.pcp_sugestoes(id bigint generated always as identity primary key, autor uuid not null default auth.uid() references auth.users(id), autor_nome text, setor text, tipo text not null default 'sugestao' check (tipo in ('sugestao','melhoria','problema','duvida')), tela text, titulo text not null check (length(titulo) between 3 and 120), texto text check (length(texto) <= 4000), situacao text not null default 'novo' check (situacao in ('novo','analisando','aprovado','feito','recusado')), resposta text check (length(resposta) <= 2000), criado_em timestamptz not null default now(), atualizado_em timestamptz not null default now());
alter table public.pcp_sugestoes enable row level security;
create table if not exists public.pcp_leitor_moldes(chave text primary key check (length(chave) between 3 and 80), fornecedor text, comprador text, prazo_dias int, unidade text, itens jsonb not null default '{}'::jsonb, usos int not null default 0, atualizado_por uuid default auth.uid(), atualizado_em timestamptz not null default now());
alter table public.pcp_leitor_moldes enable row level security;
create table if not exists public.pcp_modulos_futuros(id text primary key, nome text not null, grupo text, esforco text check (esforco in ('P','M','G')), prioridade int check (prioridade between 1 and 3), objetivo text, problema text, como text, dados text, pronto text, situacao text not null default 'ideia', ordem int, atualizado_em timestamptz not null default now());
alter table public.pcp_modulos_futuros enable row level security;
-- políticas e funções: ver as migrações no painel do Supabase (Database > Migrations).
