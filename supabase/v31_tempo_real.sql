-- Versão 3.1: tempo real em tudo. Idempotente, sem DROP.
-- Põe na publicação supabase_realtime as tabelas que ainda faltavam.
-- O Realtime respeita o RLS: cada pessoa só recebe o que já poderia ler
-- (presença e suporte de outros só o admin; vendas só quem pode ver o plano).
do $$
declare t text;
begin
  foreach t in array array['pcp_sugestoes','pcp_presenca','vendas_semanais','alerta_regras','alerta_config','alerta_prefs','alerta_contatos'] loop
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
