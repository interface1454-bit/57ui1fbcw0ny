# Banco de dados (Supabase) do sistema PCP

Enquanto `SB_URL` e `SB_KEY` estiverem vazios no `index.html`, o sistema funciona como antes:
login de demonstração e dados só no navegador. Com os dois preenchidos, ele passa a usar o banco.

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
   e coloque em `SB_URL` e `SB_KEY` no `index.html` (a URL deste projeto já está lá).
   Nunca coloque a chave `service_role` no site.

6. Senha da aba **Admin** (apagar dados de teste): no SQL Editor rode, trocando a senha:

   ```sql
   insert into public.pcp_admin (id, senha_hash)
     values (1, extensions.crypt('SUA_SENHA', extensions.gen_salt('bf')))
     on conflict (id) do update set senha_hash = excluded.senha_hash;
   ```

   A senha fica só no banco, criptografada. Não grave a senha em nenhum arquivo do site.

## Segurança

- A chave anon fica visível no site, e isso é normal: sozinha ela não abre nada.
- As regras do banco (RLS) só deixam ler e gravar quem entrou com e-mail e senha
  **e** está cadastrado em `pcp_usuarios`.
- Quem não tem login não vê nenhum dado.

## Como os dados são guardados

Tabela `pcp_estado`: uma linha por bloco de dados (`ops`, `paradas`, `feed`, `log`, `frm`, `mat`),
uma por pedido de compra (`ped:<id>`) e uma por foto (`foto:<id>`). Quem salvar por último vence;
as outras telas abertas atualizam sozinhas.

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
