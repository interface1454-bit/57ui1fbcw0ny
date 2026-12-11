# Banco de dados (Supabase) do sistema PCP

Desde a versão 1.6 o sistema só abre com login no banco (não existe mais login de demonstração).
A URL do projeto e a chave pública ficam em `auth_guard.js`.

## Passo a passo (uma vez só)

1. Em https://supabase.com crie um projeto (região: São Paulo).
2. **SQL Editor → New query**: cole o conteúdo de `schema.sql` e clique em **Run**.
3. **Authentication → Sign In / Providers**: desligue **Allow new users to sign up**
   (só o administrador cria usuários).
4. Crie o primeiro usuário (login por usuário, sem e-mail) no SQL Editor:

   ```sql
   select public.pcp_login_salvar('seu_usuario', 'sua_senha', 'pcp', 'Seu nome');
   ```

   Os demais usuários podem ser criados pela aba **Admin** do site (pede a senha de administrador).
   Áreas: `pcp`, `comercial`, `compras`, `qualidade`, `manutencao`, `producao`.
5. **Project Settings → API**: copie a **Project URL** e a chave **anon public**
   e coloque em `auth_guard.js` (desde a 1.6; a URL deste projeto já está lá).
   Nunca coloque a chave `service_role` no site.

6. Senha da aba **Admin** (apagar dados de teste): no SQL Editor rode, trocando a senha:

   ```sql
   insert into public.pcp_admin (id, senha_hash)
     values (1, extensions.crypt('SUA_SENHA', extensions.gen_salt('bf')))
     on conflict (id) do update set senha_hash = excluded.senha_hash;
   ```

   A senha fica só no banco, criptografada. Não grave a senha em nenhum arquivo do site.

## Segurança (desde a versão 1.6)

Rode **depois** do `schema.sql` o arquivo `schema_seguranca.sql` (já aplicado neste projeto em 11/12/2026). Ele faz:

- **Login real** pelo Supabase Auth, sem nenhum usuário ou senha no código do site. O login continua por usuário
  (sem e-mail): `joao` vira o e-mail interno `joao@pcp.donjaime.app`. A sessão fica só na aba do navegador.
- **Perfis por setor** na tabela `profiles` (`admin`, `pcp`, `comercial`, `compras`, `qualidade`, `manutencao`, `producao`,
  com `ativo`). A antiga `pcp_usuarios` virou backup (`backup_20261211_pcp_usuarios`) e uma visão com o mesmo nome
  mantém as versões 1.4 e 1.5 funcionando. Usuário novo criado fora do sistema entra como `producao` e **inativo**.
- **RLS em todas as tabelas** e nenhum acesso para quem não fez login (única exceção: `pcp_versao`, que só tem o número da versão).
- **Quem grava o quê** (função `pcp_pode_gravar` + gatilho `pcp_estado_regras`):

  | Bloco | Quem altera |
  |---|---|
  | `ops` (OPs, plano, cálculo) | admin, PCP; Produção só lança produzido/refugo/status, sem criar, excluir ou diminuir |
  | `paradas`, `log` | admin, PCP, Produção, Manutenção (só incluir) |
  | `feed` (recados) | todos (só incluir) |
  | `frm` (formulário) | admin, PCP, Produção, Qualidade |
  | `sig` (assinaturas) | `prod`: Produção/PCP · `qual` (aprovação/bloqueio do lote): só Qualidade · ninguém troca nem retira |
  | `mat` (estoque MP) | admin, PCP, Compras |
  | `perdas` (% perda) | admin, PCP |
  | `ped:*` (pedidos) | admin, PCP, Compras · leitura também para Qualidade; os demais setores nem leem |
  | `foto:*` + bucket `fotos-produtos` | admin, PCP, Qualidade |
  | calendário / capacidade | admin / admin ou PCP com a tela Plano |

- **Exclusão lógica**: nada é removido de verdade. Excluir um pedido ou foto (função `pcp_excluir`) ou "apagar dados
  de teste" no Admin move a linha para `lixeira:<data>:<chave>` com `deleted_at` e `deleted_by`.
- **Autoria carimbada no servidor**: `criado_por` e `atualizado_por` (= created_by/updated_by) vêm de `auth.uid()`,
  ignorando o que o navegador mandar.
- **Trilha de auditoria** `audit_logs`: cada inclusão/alteração em `pcp_estado`, `profiles`, calendário, capacidade e versão
  grava quem, quando (UTC), antes e depois (PDF e imagem ficam de fora, só um marcador). Leitura só para admin e Qualidade.
  Ninguém altera nem apaga (gatilho bloqueia UPDATE, DELETE e TRUNCATE).
- **Storage** `fotos-produtos`: privado, só JPEG/PNG/WEBP até 2 MB; ler = usuários ativos; enviar = admin, PCP, Qualidade.
- **Backup** antes da mudança: `backup_20261211_pcp_estado` e `backup_20261211_pcp_usuarios`.

Ainda vale: a chave anon/publishable no site é normal (sozinha não abre nada) e a `service_role` nunca vai para o site.
Recomendado no painel: **Authentication → Sign In / Providers**: manter **Allow new users to sign up** desligado;
**Authentication → Policies/Passwords**: ligar a proteção contra senhas vazadas.

### Cabeçalhos de segurança

O GitHub Pages não deixa configurar cabeçalhos HTTP. Por isso o site leva a política de conteúdo (CSP) numa tag `<meta>`,
e na raiz há `_headers` (Cloudflare Pages / Netlify) e `vercel.json` (Vercel) com a política completa
(CSP, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, HSTS) para quando o site sair do GitHub Pages.

## Como os dados são guardados

Desde a versão 1.9 (Projeto 2 "dados seguros", script `schema_dados_seguros.sql`), cada registro tem sua linha:

| Tabela | O que guarda |
|---|---|
| `ordens_producao` | uma linha por OP (`dados` = a OP; colunas prontas: sku, setor_producao, dia, status, qtd_kg, produzido_kg, refugo_kg) |
| `apontamentos` | cada apontamento (kg, refugo, quem, quando). A soma vai para a OP no servidor (`pcp_apontar`) |
| `paradas` | uma linha por parada |
| `recados` | mensagens da Integração entre áreas |
| `diario_producao` | linhas do histórico do apontamento |
| `pedidos_compra` / `recebimentos` | um pedido por linha; cada recebimento numa linha própria |

- **Ninguém apaga o trabalho de outro**: a tela manda só o registro que mudou e a versão que tinha visto;
  `pcp_salvar` junta campo a campo. Se dois mudarem o mesmo campo, fica o último e a tela avisa.
- **Regras**: setor **e** telas liberadas na aba Admin (`pcp_pode`, `pcp_pode_gravar`). Gravação só pelas funções
  (`pcp_salvar`, `pcp_apontar`, `pcp_excluir_registro`) ou "só incluir" (paradas, recados, diário, recebimentos).
- **Histórico**: `pcp_historico('ordens_producao', 'OP-2301')` = quem mudou cada campo (botão 🕘 em Ordens de produção).
- **Versões antigas (até 1.8)**: continuam usando `pcp_estado`. Os gatilhos `espelho` e `sincronizar` mantêm
  `pcp_estado` e as tabelas novas iguais, então dá para voltar de versão sem perder nada.
- `pcp_estado` continua com `frm`, `sig`, `mat`, `perdas` (salvos por `pcp_estado_mesclar`) e as fotos (`foto:<id>`).

### Cópia de segurança e restauração

- Todo dia às 3h (Brasília) o `pg_cron` roda `pcp_backup_fazer()`: cópia completa em `backup_diario`, 30 dias em rodízio.
- Na aba Admin: lista das cópias, "Fazer cópia agora" e "Baixar" (arquivo JSON para guardar fora do sistema).
- Restaurar (só no SQL Editor): `select public.pcp_restaurar('2026-12-20');` ou só uma tabela:
  `select public.pcp_restaurar('2026-12-20', array['ordens_producao']);`. Antes, o estado atual vai para a cópia 99
  ("antes da última restauração"). Registros que não existiam na cópia vão para a lixeira (nada é removido).

Até a versão 1.8: tabela `pcp_estado`, uma linha por bloco de dados (`ops`, `paradas`, `feed`, `log`, `frm`, `mat`),
uma por pedido de compra (`ped:<id>`) e uma por foto (`foto:<id>`). Quem salvava por último vencia.

Desde a versão 1.5: tabela `pcp_calendario` (só as exceções: feriado, dia sem produção, sábado/domingo extra; só admin altera;
para tirar uma exceção o tipo vira `normal`) e tabela `pcp_capacidade` (kg de acabado por turno e turnos de cada setor;
admin ou quem tem a tela Plano altera). Cada OP e parada guarda a data em `dt` (AAAA-MM-DD); o campo antigo `d`
(posição na lista de dias úteis a partir de 07/12/2026) continua sendo gravado para a versão 1.4 não quebrar (99 = fora de dezembro).

## Versões do sistema

- A raiz do site (`index.html`) é sempre a versão mais nova.
- Cada versão publicada tem uma cópia em `versoes/<número>/index.html` (com `vendor/` trocado por `../../vendor/`)
  e uma entrada no topo de `versoes.json` (número, data, título, novidades).
- O administrador escolhe a versão em uso em `versoes.html` (tabela `pcp_versao`; `auto` = a mais nova).
- Ao publicar uma versão nova: aumente o número em `versoes.json`, copie a raiz para `versoes/<número>/` e faça push.
- Os dados do banco são os mesmos para todas as versões.

## Apontamento pelo celular e OEE (versão 2.2)

Script `schema_apontamento_oee.sql` (rode depois de `schema_dados_seguros.sql`; pode rodar de novo):

- `pcp_motivos`: motivos de parada e de refugo. Quem cadastra: administrador ou PCP com a tela Apontamento ou Plano semanal. Nada é apagado: motivo que não serve mais fica inativo. Parada marcada como *planejada* não conta contra a disponibilidade.
- `pcp_turnos`: turnos de cada setor (início, fim, pausa). O número de turnos ativos fica igual ao de `pcp_capacidade`.
- Paradas com início e fim: `pcp_parada_registrar` (começa agora ou lança uma parada que já terminou) e `pcp_parada_encerrar`. A hora vem do servidor; só uma parada aberta por setor.
- `pcp_apontar_oee`: apontamento com motivo do refugo (soma no servidor, como `pcp_apontar`).
- OEE na tela: disponibilidade = tempo operando ÷ tempo planejado (turnos − paradas planejadas); desempenho = kg (bons + refugo) ÷ (capacidade por minuto × tempo operando); qualidade = bons ÷ (bons + refugo).

## Estoque real e lotes (versão 2.3)
Rode `schema_estoque.sql` depois de `schema_apontamento_oee.sql`. Cria `pcp_materiais`, `estoque_lotes` e `estoque_movimentos`. Só o servidor grava o estoque, pelas funções `pcp_estoque_entrada`, `pcp_estoque_baixar` (usa primeiro o lote que vence primeiro), `pcp_estoque_estornar` e `pcp_estoque_ajustar`. Libere a tela "Estoque e lotes" para cada pessoa na aba Admin.

## Alertas e chamados entre áreas (versão 2.4)
Rode `schema_alertas.sql` depois de `schema_estoque.sql` (já aplicado no Supabase em 11/12/2026, migrações `alertas_2_4_parte1` a `parte5`).

- Chamados: `chamados` e `chamado_eventos`, só por função (`pcp_chamado_abrir`, `pcp_chamado_acao`). Precisa da tela Integração entre áreas. Resolvem: a área que atende, o responsável, o PCP ou o admin. Nada é apagado: chamado errado é cancelado com motivo.
- Avisos: a rotina `pcp_alertas_gerar()` roda a cada minuto (pg_cron `pcp-avisos`) e gera: resumo às 7h (dia com produção), parada não planejada acima do limite, falta de MP, pedido de compra vencido, OP abaixo do planejado no fim do turno e chamado com prazo vencido. Cada pessoa recebe no sino do sistema e, se quiser, por e-mail/WhatsApp (tela Avisos). Admin e PCP ajustam limites e quem recebe.
- Envio: Edge Function `supabase/functions/pcp-avisos` (Gmail SMTP). Segredos ficam só no painel do Supabase (Edge Functions → Secrets): `GMAIL_USUARIO`, `GMAIL_SENHA_APP` (senha de app do Google); WhatsApp oficial só quando houver conta na Meta (`WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID`, `WHATSAPP_TEMPLATE`). O banco chama a função com um código guardado no Vault (`pcp_avisos_token`), nunca no repositório. Envio que não sai em 24 h deixa de esperar.
- Falta de MP no servidor usa `pcp_produtos_ref`, cópia do catálogo do site. Produto novo no catálogo: rode de novo o `insert` do catálogo no script.

## Carteira de pedidos e plano sugerido (versão 2.5)
Rode `schema_carteira.sql` depois de `schema_alertas.sql` (já aplicado no Supabase em 11/12/2026, migração `carteira_plano_2_5`).

- Tabelas: `carteira_pedidos` (pedidos de clientes; nada é apagado, pedido errado é cancelado), `vendas_semanais` (histórico por produto e semana), `plano_produtos` (estoque de acabado, segurança, lote mínimo, múltiplo), `plano_config` (horizonte, antecedência, previsão e layout do arquivo do i9), `plano_sugestoes` (o que o PCP aceitou, ajustou ou recusou) e `i9_exportacoes` (arquivos gerados).
- Quem pode (`pcp_pode_plano`): lançar/importar pedidos = PCP ou Comercial com a tela "Carteira de pedidos"; parâmetros, histórico, aprovar sugestões = PCP com Carteira ou Plano semanal; exportar para o i9 = PCP com Carteira, Plano ou Ordens. Ler a carteira (tem nome de cliente) = PCP, Comercial ou quem tem a tela Carteira/Plano. Libere a tela "Carteira de pedidos" na aba Admin.
- Funções: `pcp_carteira_importar` (mesmo número + produto + item atualiza, não duplica; tudo ou nada), `pcp_vendas_importar` (soma por semana no site; a mesma semana é substituída), `pcp_sugestao_decidir`, `pcp_i9_exportar`.
- Produto da carteira precisa estar em `pcp_produtos_ref`.
- Formato do i9: provisório (CSV com `;`). Quando chegar o modelo de importação do i9, ajuste colunas, separador e data na aba "Exportar para o i9".
