/* =====================================================================
   auth_guard.js · PCP Don Jaime (versão 1.6)
   Autenticação, sessão e perfil (setor) do usuário.

   - Login real pelo Supabase Auth. O Well pediu login por USUÁRIO, sem e-mail:
     o usuário "joao" vira o e-mail interno joao@pcp.donjaime.app (nenhum e-mail é enviado).
   - Sem sessão válida (JWT) nenhum dado é carregado nem desenhado.
   - A sessão fica só nesta aba do navegador (sessionStorage): fechou a aba, saiu.
   - Menus e botões por setor aqui são só conveniência. Quem barra de verdade são as
     regras do banco (RLS + gatilhos em supabase/schema_seguranca.sql).
   - Este arquivo só conhece a URL do projeto e a chave PÚBLICA (anon/publishable).
     NUNCA coloque a chave service_role no site.
   ===================================================================== */
(function () {
  'use strict';

  var SUPABASE_URL = 'https://hguergtcflbezdidvwyl.supabase.co';
  var SUPABASE_ANON_KEY = 'sb_publishable_Xr44BusWOypiwM_YJW67kw_0FYsz6zG';
  var DOMINIO_LOGIN = 'pcp.donjaime.app';

  var TODAS = ['painel', 'plano', 'carteira', 'formulario', 'calculo', 'ordens', 'produtos', 'fotos',
               'apontamento', 'materiais', 'estoque', 'pedidos', 'areas', 'relatorios'];

  /* Telas que cada setor pode ter (o admin ainda escolhe quais liberar para cada pessoa). */
  var SETORES = Object.freeze({
    admin:      { area: 'Administração', nome: 'Administrador',        telas: TODAS.concat(['admin']) },
    pcp:        { area: 'PCP',           nome: 'Usuário PCP',          telas: TODAS },
    qualidade:  { area: 'Qualidade',     nome: 'Usuário Qualidade',    telas: TODAS },
    comercial:  { area: 'Comercial',     nome: 'Usuário Comercial',    telas: ['painel', 'plano', 'carteira', 'ordens', 'produtos', 'fotos', 'areas', 'relatorios'] },
    compras:    { area: 'Compras',       nome: 'Usuário Compras',      telas: ['painel', 'materiais', 'estoque', 'pedidos', 'areas', 'relatorios'] },
    manutencao: { area: 'Manutenção',    nome: 'Usuário Manutenção',   telas: ['painel', 'apontamento', 'areas'] },
    producao:   { area: 'Produção',      nome: 'Operador de Produção', telas: ['painel', 'ordens', 'formulario', 'apontamento', 'estoque', 'areas'] }
  });

  /* Espelho de public.pcp_pode_gravar (só para avisar antes de tentar; o banco decide). */
  var GRAVA = {
    ops: ['pcp', 'producao'], paradas: ['pcp', 'producao', 'manutencao'], log: ['pcp', 'producao', 'manutencao'],
    feed: '*', frm: ['pcp', 'producao', 'qualidade'], sig: ['pcp', 'producao', 'qualidade'],
    mat: ['pcp', 'compras'], perdas: ['pcp'], colecoes: '*', ped: ['pcp', 'compras'], foto: ['pcp', 'qualidade'], est: ['pcp', 'compras', 'producao'], cart: ['pcp', 'comercial']
  };
  var NOMES = {
    ops: 'as ordens de produção', paradas: 'as paradas', log: 'o histórico de apontamentos', feed: 'os recados',
    frm: 'o formulário de separação', sig: 'as assinaturas', mat: 'o estoque de matéria-prima',
    perdas: 'a % de perda dos produtos', ped: 'os pedidos de compra', foto: 'as fotos dos produtos',
    est: 'o estoque e os lotes', cart: 'a carteira de pedidos', calendario: 'o calendário', capacidade: 'a capacidade dos setores', usuarios: 'os usuários'
  };

  var sb = null, perfil = null;

  function cliente() {
    if (sb) return sb;
    if (!window.supabase || !window.supabase.createClient) throw new Error('A biblioteca do Supabase não carregou');
    sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storage: window.sessionStorage }
    });
    return sb;
  }

  function loginEmail(u) {
    u = String(u || '').trim().toLowerCase();
    return /^[a-z0-9._-]{2,40}$/.test(u) ? u + '@' + DOMINIO_LOGIN : '';
  }

  async function entrar(usuario, senha) {
    var em = loginEmail(usuario);
    if (!em) return { erro: 'Usuário inválido: use só letras, números, ponto, hífen ou _' };
    if (!senha) return { erro: 'Digite a senha' };
    var r = await cliente().auth.signInWithPassword({ email: em, password: senha });
    if (r.error) {
      return { erro: /invalid/i.test(r.error.message) ? 'Usuário ou senha inválidos'
        : /rate|too many/i.test(r.error.message) ? 'Muitas tentativas. Espere alguns minutos e tente de novo.'
        : 'Não foi possível entrar: ' + r.error.message };
    }
    return { ok: true };
  }

  /* Lê o perfil em public.profiles. Sem sessão, sem perfil ou inativo => null. */
  async function carregarPerfil() {
    var s = await cliente().auth.getSession();
    var sessao = s && s.data && s.data.session;
    if (!sessao) { perfil = null; return null; }
    var r = await cliente().from('profiles')
      .select('id,usuario,nome_completo,setor,ativo,telas').eq('id', sessao.user.id).maybeSingle();
    if (r.error) throw r.error;
    perfil = (r.data && r.data.ativo && SETORES[r.data.setor]) ? Object.freeze(r.data) : null;
    return perfil;
  }

  function limparLocal() {
    ['pcpped', 'pcpfotos', 'pcpperd', 'pcpcal', 'pcpcap'].forEach(function (k) { try { localStorage.removeItem(k); } catch (e) {} });
    try { sessionStorage.removeItem('pcpu'); } catch (e) {}
  }

  /* Sai e recarrega a página: nada do que estava na memória sobra na tela. */
  async function sair() {
    perfil = null;
    try { await cliente().auth.signOut(); } catch (e) {}
    limparLocal();
    location.replace(location.pathname);
  }

  /* Avisa a tela quando a sessão muda (saiu em outra aba, token expirou, etc.). */
  function ouvir(cb) {
    cliente().auth.onAuthStateChange(function (ev, sessao) { setTimeout(function () { cb(ev, sessao); }, 0); });
  }

  function setor() { return perfil ? perfil.setor : null; }
  function area() { var s = SETORES[setor()]; return s ? s.area : '—'; }
  function ehAdmin() { return setor() === 'admin'; }
  function telaDoSetor(v) { var s = SETORES[setor()]; return !!s && (v === 'avisos' || s.telas.indexOf(v) >= 0); }
  function podeTela(v) {
    if (!perfil) return false;
    if (ehAdmin()) return true;
    if (v === 'admin') return false;
    if (v === 'avisos') return true;   /* cada um cuida dos próprios avisos */
    return telaDoSetor(v) && (perfil.telas || []).indexOf(v) >= 0;
  }
  function podeGravar(k, so) {
    var s = setor();
    if (!s) return false;
    if (s === 'admin') return true;
    if (so) return so.indexOf(s) >= 0;
    var g = GRAVA[String(k).split(':')[0]];
    return g === '*' || (Array.isArray(g) && g.indexOf(s) >= 0);
  }
  function nomeBloco(k) { return NOMES[String(k || '').split(':')[0]] || 'estes dados'; }

  /* Erro de permissão do Supabase: 401/403, código 42501 (RLS ou regra do PCP) ou PGRST3xx (JWT). */
  function ehErroPermissao(e) {
    if (!e) return false;
    return e.code === '42501' || e.status === 401 || e.status === 403 || /^PGRST3/.test(e.code || '') ||
      /row-level security|permission denied/i.test(e.message || '');
  }
  function sessaoExpirada(e) {
    return !!e && (e.code === 'PGRST301' || e.code === 'PGRST303' || /jwt expired|invalid jwt/i.test(e.message || ''));
  }
  function msgErro(e, k) {
    if (!e) return '';
    if (sessaoExpirada(e)) return 'Sua sessão expirou. Entre de novo.';
    if (ehErroPermissao(e)) {
      var regra = (e.code === '42501' && e.message && !/row-level security|permission denied/i.test(e.message)) ? ' ' + e.message + '.' : '';
      return 'Sem permissão: o setor ' + area() + ' não pode alterar ' + nomeBloco(k) + '.' + regra + ' A alteração foi desfeita.';
    }
    return 'Não foi possível salvar: ' + (e.message || e);
  }

  window.AuthGuard = Object.freeze({
    SETORES: SETORES, cliente: cliente, loginEmail: loginEmail, entrar: entrar, carregarPerfil: carregarPerfil,
    sair: sair, limparLocal: limparLocal, ouvir: ouvir, perfil: function () { return perfil; },
    setor: setor, area: area, ehAdmin: ehAdmin, telaDoSetor: telaDoSetor, podeTela: podeTela,
    podeGravar: podeGravar, nomeBloco: nomeBloco, ehErroPermissao: ehErroPermissao,
    sessaoExpirada: sessaoExpirada, msgErro: msgErro
  });
})();
