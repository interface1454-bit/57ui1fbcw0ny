# Banco de dados (Supabase) do sistema PCP

Enquanto `SB_URL` e `SB_KEY` estiverem vazios no `index.html`, o sistema funciona como antes:
login de demonstração e dados só no navegador. Com os dois preenchidos, ele passa a usar o banco.

## Passo a passo (uma vez só)

1. Em https://supabase.com crie um projeto (região: São Paulo).
2. **SQL Editor → New query**: cole o conteúdo de `schema.sql` e clique em **Run**.
3. **Authentication → Sign In / Providers**: desligue **Allow new users to sign up**
   (só o administrador cria usuários).
4. **Authentication → Users → Add user → Create new user**: e-mail + senha,
   marque **Auto Confirm User**. Depois, no SQL Editor, libere a pessoa e escolha a área:

   ```sql
   insert into public.pcp_usuarios (id, usuario, nome)
     select id, 'pcp', 'Nome da pessoa' from auth.users where email = 'pessoa@empresa.com.br'
     on conflict (id) do update set usuario = excluded.usuario, nome = excluded.nome;
   ```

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
