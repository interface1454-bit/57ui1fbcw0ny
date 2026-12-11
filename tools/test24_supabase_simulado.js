// Teste da 2.4 (alertas e chamados entre áreas) com um Supabase simulado (o host real é bloqueado daqui).
const { chromium, devices } = require('playwright');
const BASE_URL = process.env.URL24 || 'http://127.0.0.1:8765/index.html';
const SB = 'https://hguergtcflbezdidvwyl.supabase.co';
const J = JSON.stringify, cl = o => o == null ? o : JSON.parse(J(o));
const ehObj = o => o !== null && typeof o === 'object' && !Array.isArray(o);
function mesclar(b, m, a, cam = '', conf = []) {
  if (J(m) === J(b)) return a; if (J(a) === J(b) || J(a) === J(m)) return m;
  if (ehObj(b) && ehObj(m) && ehObj(a)) { const r = { ...a }; new Set([...Object.keys(b), ...Object.keys(m), ...Object.keys(a)]).forEach(k => { const v = mesclar(b[k], m[k], a[k], cam ? cam + '.' + k : k, conf); if (v === undefined) delete r[k]; else r[k] = v }); return r }
  conf.push(cam || '(registro)'); return m;
}
const USERS = {
  sabrina: { id: 'u-sab', usuario: 'sabrina', nome_completo: 'Sabrina', setor: 'pcp', ativo: true, telas: ['painel', 'plano', 'formulario', 'calculo', 'ordens', 'produtos', 'apontamento', 'materiais', 'estoque', 'pedidos', 'areas', 'relatorios'] },
  admin: { id: 'u-adm', usuario: 'admin', nome_completo: 'Admin', setor: 'admin', ativo: true, telas: [] },
  operador: { id: 'u-op', usuario: 'operador', nome_completo: 'Operador', setor: 'producao', ativo: true, telas: ['painel', 'apontamento', 'formulario'] },
  manut: { id: 'u-man', usuario: 'manut', nome_completo: 'Marcos Manutenção', setor: 'manutencao', ativo: true, telas: ['painel', 'apontamento', 'areas'] },
  comercial: { id: 'u-com', usuario: 'comercial', nome_completo: 'Carla Comercial', setor: 'comercial', ativo: true, telas: ['painel', 'areas'] },
  qualidade: { id: 'u-qua', usuario: 'qualidade', nome_completo: 'Qualidade', setor: 'qualidade', ativo: true, telas: ['painel', 'estoque'] },
};
// o Postgres (jsonb) devolve as chaves em outra ordem (mais curta primeiro): o simulador faz igual
const JB = o => Array.isArray(o) ? o.map(JB) : o && typeof o === 'object' ? Object.keys(o).sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)).reduce((r, k) => { r[k] = JB(o[k]); return r }, {}) : o;
let seq = 1;
const now = () => new Date().toISOString();
const DB = {
  ordens_producao: [
    { id: 'OP-2301', dados: { d: 5, s: 'Aves', id: 'OP-2301', pr: 0, rf: 0, st: 'Planejada', qtd: 8922, sku: '03.01.01.004', dt: '2026-12-14' } },
    { id: 'OP-2302', dados: { d: 4, s: 'Aves', id: 'OP-2302', pr: 0, rf: 0, st: 'Liberada', qtd: 780, sku: '03.01.01.001', dt: '2026-12-11' } }],
  paradas: [], recados: [{ id: 'RC-1', area: 'PCP', texto: 'recado antigo', hora: '20:18' }], diario_producao: [],
  pedidos_compra: [{ id: 'p1', dados: { id: 'p1', num: '900200', emi: '2026-12-01', comp: 'Tiago', forn: 'FORN A', cnpj: '', cod: '', prev: '2026-12-20', itens: [{ prod: 'PEITO', cp: '', un: 'KG', q: 1000, p: 10 }], fech: 0 } }],
  recebimentos: [{ id: 'r1', pedido_id: 'p1', item: 0, data: '2026-12-05', qtd: 300, preco: 10, nf: '1' }],
  pcp_estado: [{ chave: 'frm', dados: { ops: [], rec: { mix: 9.3, sal: 0, agua: 53.55 } } }, { chave: 'sig', dados: {} }, { chave: 'perdas', dados: {} }, { chave: 'mat', dados: { ave: 20000, peru: 800, temp: 280, suino: 900, bovino: 9000 } }],
  pcp_calendario: [], apontamentos: [],
  pcp_capacidade: [{ setor: 'Aves', kg_turno: 6000, turnos: 2 }, { setor: 'Suínos', kg_turno: 1500, turnos: 2 }, { setor: 'Bovinos', kg_turno: 2500, turnos: 2 }],
  pcp_motivos: [['parada', 'Quebra de equipamento', false, 1], ['parada', 'Troca de produto', false, 2], ['parada', 'Falta de matéria-prima', false, 3], ['parada', 'Manutenção preventiva programada', true, 8], ['refugo', 'Peso fora do padrão', false, 1], ['refugo', 'Queimado ou cor fora do padrão', false, 2], ['refugo', 'Velho desativado', false, 3]].map(([tipo, nome, planejada, ordem], i) => ({ id: 'm' + i, tipo, nome, planejada, ordem, ativo: nome !== 'Velho desativado' })),
  pcp_turnos: ['Aves', 'Suínos', 'Bovinos'].flatMap(s => [[1, '06:00:00', '14:00:00'], [2, '14:00:00', '22:00:00'], [3, '22:00:00', '06:00:00']].map(([turno, inicio, fim]) => ({ setor: s, turno, inicio, fim, pausa_min: 0, ativo: turno < 3 }))),
  pcp_versao: [{ id: 1, versao: 'auto' }],
  pcp_materiais: [['ave', 'MP Aves'], ['peru', 'MP Peru'], ['suino', 'MP Suínos'], ['bovino', 'MP Bovinos'], ['temp', 'Tempero (mix de injeção)'], ['sal', 'Sal refinado']].map(([id, nome], i) => ({ id, nome, un: 'kg', dias_aviso: 7, ativo: true, ordem: i + 1 })),
  estoque_lotes: [], estoque_movimentos: [],
  chamados: [], chamado_eventos: [], alerta_contatos: [], alerta_prefs: [], alerta_eventos: [], alerta_envios: [],
  alerta_config: [{ id: 1, email_ok: false, whatsapp_ok: false, remetente: null, ultimo_envio: null, ultimo_erro: null }],
  alerta_regras: [['resumo_diario', 'Resumo do dia às 7h', 7, ['admin', 'pcp'], ['sistema', 'email']], ['parada_longa', 'Parada acima do limite', 30, ['admin', 'pcp', 'manutencao', 'producao'], ['sistema', 'email']],
    ['mp_falta', 'Matéria-prima abaixo do necessário', null, ['admin', 'pcp', 'compras'], ['sistema', 'email']], ['pedido_vencido', 'Pedido de compra vencido', null, ['admin', 'pcp', 'compras'], ['sistema', 'email']],
    ['op_baixa', 'OP abaixo do planejado no turno', 80, ['admin', 'pcp', 'producao'], ['sistema', 'email']], ['chamado_novo', 'Chamado novo para a minha área', null, [], ['sistema', 'email']],
    ['chamado_mudou', 'Chamado que eu abri ou cuido mudou', null, [], ['sistema']], ['chamado_atrasado', 'Chamado com prazo vencido', null, ['admin', 'pcp'], ['sistema', 'email']], ['teste', 'Aviso de teste', null, [], ['sistema', 'email', 'whatsapp']], ['boas_vindas', 'Boas-vindas ao novo usuário', null, [], ['sistema', 'email']]]
    .map(([tipo, nome, limite, setores, canais], i) => ({ tipo, nome, descricao: 'desc ' + tipo, ativo: true, limite, setores, canais, ordem: i + 1 })),
};
Object.values(DB).forEach(t => t.forEach(r => { r.seq = seq++; r.criado_em = now(); if (r.dados) r.dados = JB(r.dados) }));
const LOG = []; // chamadas recebidas
const HIST = [];
function tokenDe(u) { const p = Buffer.from(J({ sub: USERS[u].id, exp: 4e9, role: 'authenticated', email: u + '@pcp.donjaime.app' })).toString('base64url'); return 'e30.' + p + '.x' }
function userDeToken(h) { const m = /Bearer e30\.([^.]+)\./.exec(h || ''); if (!m) return null; const sub = JSON.parse(Buffer.from(m[1], 'base64url')).sub; return Object.values(USERS).find(u => u.id === sub) }
function filtra(rows, params) {
  let r = rows.filter(x => !x.deleted_at);
  for (const [k, v] of params) {
    if (['select', 'order', 'offset', 'limit'].includes(k)) continue;
    if (v.startsWith('eq.')) r = r.filter(x => String(x[k]) === v.slice(3));
    else if (v.startsWith('neq.')) r = r.filter(x => String(x[k]) !== v.slice(4));
    else if (v.startsWith('in.(')) { const l = v.slice(4, -1).split(',').map(s => s.replace(/^"|"$/g, '')); r = r.filter(x => l.includes(String(x[k]))) }
    else if (v.startsWith('like.')) { const re = new RegExp('^' + v.slice(5).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*') + '$'); r = r.filter(x => re.test(x[k])) }
  }
  const ord = params.get('order'); if (ord) { const cs = ord.split(',').map(c => c.split('.')); r = r.slice().sort((a, b) => { for (const [c, d] of cs) { if (a[c] < b[c]) return d === 'desc' ? 1 : -1; if (a[c] > b[c]) return d === 'desc' ? -1 : 1 } return 0 }) }
  const off = +(params.get('offset') || 0), lim = params.get('limit'); r = r.slice(off, lim ? off + +lim : undefined);
  return r;
}

const hojeSP = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const podeE = (u, a) => { if (u.setor === 'admin') return true; const R = { entrada: [['pcp', 'compras'], ['estoque', 'pedidos']], saida: [['pcp', 'producao'], ['estoque', 'formulario']], estorno: [['pcp', 'producao'], ['estoque', 'formulario']], ajuste: [['pcp', 'compras'], ['estoque']] }[a]; return R[0].includes(u.setor) && u.telas.some(t => R[1].includes(t)) };
const nega = m => [403, { code: '42501', message: m }];
const movi = (o) => { const m = { id: o.id, lote_id: o.lote_id, material: o.material, tipo: o.tipo, qtd: o.qtd, saldo_lote: o.saldo_lote, op_id: o.op_id || null, chave: o.chave || null, motivo: o.motivo || null, data: o.data || hojeSP(), estornado: false, seq: seq++, criado_em: now() }; DB.estoque_movimentos.push(m); return m };
function rpcEst(fn, a, u) {
  if (fn === 'pcp_estoque_entrada') { if (!podeE(u, 'entrada')) return nega('Seu setor ou suas telas liberadas não permitem lançar entrada no estoque');
    let l = DB.estoque_lotes.find(x => x.id === a.p_id); if (l) return [200, l]; if (!a.p_lote_forn) return nega('Informe o lote do fornecedor'); if (!(a.p_qtd > 0)) return nega('Quantidade inválida');
    l = { id: a.p_id, material: a.p_material, lote_forn: a.p_lote_forn, fornecedor: a.p_fornecedor, nf: a.p_nf, pedido_id: a.p_pedido_id, pedido_num: a.p_pedido_num, validade: a.p_validade, temp_chegada: a.p_temp, recebido_em: a.p_data || hojeSP(), qtd_entrada: a.p_qtd, saldo: a.p_qtd, obs: a.p_obs, seq: seq++ };
    DB.estoque_lotes.push(l); movi({ id: a.p_id + ':e', lote_id: l.id, material: l.material, tipo: 'entrada', qtd: l.qtd_entrada, saldo_lote: l.saldo, data: l.recebido_em }); return [200, l] }
  if (fn === 'pcp_estoque_baixar') { if (!podeE(u, 'saida')) return nega('Seu setor ou suas telas liberadas não permitem dar baixa no estoque');
    const ja = DB.estoque_movimentos.filter(m => m.chave === a.p_chave && m.tipo === 'saida' && !m.estornado); if (ja.length) return [200, { ja: true, movimentos: ja }];
    for (const it of a.p_itens) { const L = DB.estoque_lotes.filter(l => l.material === it.material && l.saldo > 0 && (!it.lote || l.id === it.lote)); const tem = L.reduce((s, l) => s + l.saldo, 0); if (tem < it.kg - 1e-9) return nega(`Saldo insuficiente de ${it.material}: tem ${tem} kg, precisa ${it.kg} kg`) }
    for (const it of a.p_itens) { let f = it.kg; DB.estoque_lotes.filter(l => l.material === it.material && l.saldo > 0 && (!it.lote || l.id === it.lote)).sort((x, y) => (x.validade || '9999') < (y.validade || '9999') ? -1 : 1).forEach(l => { if (f <= 0) return; const t = Math.min(l.saldo, f); l.saldo = +(l.saldo - t).toFixed(3); f -= t; movi({ id: a.p_chave + ':' + seq, lote_id: l.id, material: l.material, tipo: 'saida', qtd: -t, saldo_lote: l.saldo, op_id: a.p_op, chave: a.p_chave, motivo: 'Separação da ' + a.p_op }) }) }
    return [200, { ja: false, movimentos: DB.estoque_movimentos.filter(m => m.chave === a.p_chave && m.tipo === 'saida' && !m.estornado) }] }
  if (fn === 'pcp_estoque_estornar') { if (!podeE(u, 'estorno')) return nega('Seu setor ou suas telas liberadas não permitem desfazer a baixa'); let n = 0;
    DB.estoque_movimentos.filter(m => m.chave === a.p_chave && m.tipo === 'saida' && !m.estornado).forEach(m => { const l = DB.estoque_lotes.find(x => x.id === m.lote_id); l.saldo = +(l.saldo - m.qtd).toFixed(3); m.estornado = true; movi({ id: m.id + ':x', lote_id: l.id, material: l.material, tipo: 'estorno', qtd: -m.qtd, saldo_lote: l.saldo, op_id: m.op_id, chave: a.p_chave, motivo: 'Estorno da baixa' }); n++ });
    return n ? [200, { estornados: n }] : nega('Não há baixa para desfazer') }
  if (fn === 'pcp_estoque_ajustar') { if (!podeE(u, 'ajuste')) return nega('Seu setor ou suas telas liberadas não permitem ajustar o estoque'); const l = DB.estoque_lotes.find(x => x.id === a.p_lote);
    const m = movi({ id: a.p_id, lote_id: l.id, material: l.material, tipo: 'ajuste', qtd: +(a.p_contado - l.saldo).toFixed(3), saldo_lote: a.p_contado, motivo: a.p_motivo }); l.saldo = a.p_contado; return [200, m] }
  return null }

// ---------- simulação do schema_alertas.sql ----------
const nomeU = id => (Object.values(USERS).find(x => x.id === id) || {}).nome_completo;
function emitir(tipo, chave, titulo, texto, link, dados, setores, users, excluir) {
  const r = DB.alerta_regras.find(x => x.tipo === tipo); if (!r || !r.ativo) return null;
  if (DB.alerta_eventos.some(e => e.chave === chave)) return null;
  const ev = { id: seq++, tipo, chave, titulo, texto, link, dados, criado_em: now() }; DB.alerta_eventos.push(ev);
  const S = setores || r.setores;
  Object.values(USERS).filter(p => p.ativo && p.id !== excluir && (S.includes(p.setor) || (users || []).includes(p.id) || (setores && p.setor === 'pcp' && setores.some(a => !Object.values(USERS).some(q => q.setor === a))))).forEach(p => {
    const k = DB.alerta_contatos.find(c => c.user_id === p.id) || {};
    ['sistema', 'email', 'whatsapp'].forEach(c => { const f = DB.alerta_prefs.find(x => x.user_id === p.id && x.tipo === tipo && x.canal === c); const lig = f ? f.ligado : r.canais.includes(c); if (!lig) return;
      const end = c === 'email' ? k.email : c === 'whatsapp' ? k.whatsapp : null; if (c !== 'sistema' && !end) return;
      const e = { id: seq++, evento_id: ev.id, user_id: p.id, canal: c, endereco: end, status: c === 'sistema' ? 'enviado' : 'pendente', tentativas: 0, criado_em: now(), lido_em: null }; DB.alerta_envios.push(e); RT.push(['alerta_envios', e]) }) });
  return ev.id;
}
const RT = []; // mudanças para o "tempo real" simulado
function rpc24(fn, a, u) {
  const area = s => ({ pcp: 'PCP', producao: 'Produção', manutencao: 'Manutenção', comercial: 'Comercial', logistica: 'Logística' }[s] || s);
  if (fn === 'pcp_pessoas') return [200, Object.values(USERS).filter(x => x.ativo).map(x => ({ id: x.id, nome: x.nome_completo, setor: x.setor }))];
  if (fn === 'pcp_aviso_contato') { let w = (a.p_whatsapp || '').replace(/\D/g, '') || null; if (w && w.length <= 11) w = '55' + w; if (a.p_email && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(a.p_email)) return nega('E-mail inválido');
    const alvo = a.p_user || u.id; if (alvo !== u.id && u.setor !== 'admin') return nega('Só o administrador muda o contato de outra pessoa'); const i = DB.alerta_contatos.findIndex(c => c.user_id === alvo), v = { user_id: alvo, email: a.p_email ? a.p_email.toLowerCase() : null, whatsapp: w }; if (i >= 0) DB.alerta_contatos[i] = v; else DB.alerta_contatos.push(v); return [200, null] }
  if (fn === 'pcp_aviso_pref') { const i = DB.alerta_prefs.findIndex(x => x.user_id === u.id && x.tipo === a.p_tipo && x.canal === a.p_canal), v = { user_id: u.id, tipo: a.p_tipo, canal: a.p_canal, ligado: a.p_ligado }; if (i >= 0) DB.alerta_prefs[i] = v; else DB.alerta_prefs.push(v); return [200, null] }
  if (fn === 'pcp_aviso_lido') { let n = 0; DB.alerta_envios.filter(e => e.user_id === u.id && e.canal === 'sistema' && !e.lido_em && (!a.p_ids || a.p_ids.includes(e.id))).forEach(e => { e.lido_em = now(); n++ }); return [200, n] }
  if (fn === 'pcp_aviso_regra') { if (!['admin', 'pcp'].includes(u.setor)) return nega('Só administrador ou PCP mudam as regras de aviso'); const r = DB.alerta_regras.find(x => x.tipo === a.p_tipo);
    r.ativo = a.p_ativo; if (a.p_limite != null) r.limite = a.p_limite; if (a.p_setores) r.setores = a.p_setores; if (a.p_canais) r.canais = a.p_canais; return [200, null] }
  if (fn === 'pcp_aviso_teste') { const ev = emitir('teste', 'teste:' + u.id + ':' + seq, 'Teste de aviso do PCP Don Jaime', 'Se você recebeu esta mensagem, os avisos estão funcionando para ' + u.nome_completo + '.', 'avisos', { por: u.id }, [], [u.id]); return [200, ev] }
  if (fn === 'pcp_chamado_abrir') { if (u.setor !== 'admin' && !u.telas.includes('areas')) return nega('Sua tela Integração entre áreas não está liberada');
    const j = a.p_chave && DB.chamados.find(c => c.chave === a.p_chave); if (j) return [200, j];
    if (!a.p_responsavel) return nega('Escolha um responsável ativo'); if (!a.p_prazo) return nega('Informe o prazo');
    const id = 'CH-' + String(DB.chamados.length + 1).padStart(4, '0');
    const c = { id, chave: a.p_chave, origem: u.setor, destino: a.p_destino, titulo: a.p_titulo, texto: a.p_texto, prioridade: a.p_prioridade, situacao: 'aberto', responsavel: a.p_responsavel, prazo: a.p_prazo, op_id: a.p_op, aberto_em: now(), iniciado_em: null, resolvido_em: null, resolucao: null, criado_por: u.id, seq: seq++ };
    DB.chamados.push(c); DB.chamado_eventos.push({ id: seq++, chamado_id: id, tipo: 'abriu', texto: c.titulo, por: u.id, por_nome: u.nome_completo, em: now() });
    emitir('chamado_novo', 'ch:' + id, (c.prioridade === 'urgente' ? 'URGENTE · ' : '') + 'Chamado ' + id + ' para ' + area(c.destino) + ': ' + c.titulo, u.nome_completo + ' abriu um chamado.', 'areas', { chamado: id }, [c.destino], [c.responsavel], u.id);
    return [200, c] }
  if (fn === 'pcp_chamado_acao') { const c = DB.chamados.find(x => x.id === a.p_id); if (!c) return nega('Chamado não encontrado');
    const cuida = ['admin', 'pcp'].includes(u.setor) || u.setor === c.destino || u.id === c.responsavel, t = (a.p_texto || '').trim(), ac = a.p_acao; let msg = '';
    if (['assumir', 'andamento', 'resolver', 'responsavel', 'prazo'].includes(ac) && !cuida) return nega('Só a área que atende, o responsável ou o PCP mexem neste chamado');
    if (['reabrir', 'cancelar'].includes(ac) && !(cuida || u.id === c.criado_por)) return nega('Só quem abriu, a área que atende ou o PCP');
    if (ac === 'comentario') { if (!t) return nega('Escreva o comentário'); msg = 'comentou: ' + t }
    else if (ac === 'assumir') { c.responsavel = u.id; c.situacao = 'andamento'; c.iniciado_em = c.iniciado_em || now(); msg = 'assumiu' }
    else if (ac === 'andamento') { c.situacao = 'andamento'; c.iniciado_em = c.iniciado_em || now(); msg = 'começou' }
    else if (ac === 'resolver') { if (!t) return nega('Conte o que foi feito para resolver'); c.situacao = 'resolvido'; c.resolvido_em = now(); c.iniciado_em = c.iniciado_em || now(); c.resolucao = t; msg = 'resolveu' }
    else if (ac === 'responsavel') { c.responsavel = a.p_responsavel; msg = 'passou' }
    else if (ac === 'prazo') { c.prazo = a.p_prazo; msg = 'prazo' }
    else if (ac === 'reabrir') { c.situacao = 'aberto'; c.resolvido_em = null; msg = 'reabriu' }
    else if (ac === 'cancelar') { if (!t) return nega('Diga por que está cancelando'); c.situacao = 'cancelado'; c.resolvido_em = now(); c.resolucao = t; msg = 'cancelou' }
    DB.chamado_eventos.push({ id: seq++, chamado_id: c.id, tipo: { assumir: 'assumiu', resolver: 'resolveu', reabrir: 'reabriu', cancelar: 'cancelou' }[ac] || ac, texto: t || (ac === 'responsavel' ? nomeU(a.p_responsavel) : null), por: u.id, por_nome: u.nome_completo, em: now() });
    emitir('chamado_mudou', 'chm:' + c.id + ':' + seq, 'Chamado ' + c.id + ': ' + c.titulo, u.nome_completo + ' ' + msg, 'areas', { chamado: c.id }, [], [c.criado_por, c.responsavel], u.id);
    return [200, c] }
  return null }
function rpc(fn, a, u) {
  { const r = rpcEst(fn, a, u); if (r) return r }
  { const r = rpc24(fn, a, u); if (r) return r }
  if (fn === 'pcp_salvar') {
    const t = DB[a.tabela]; if (a.tabela === 'ordens_producao' && !(u.setor === 'admin' || u.setor === 'pcp')) return [403, { code: '42501', message: 'Seu setor ou suas telas liberadas não permitem alterar ordens de produção' }];
    let row = t.find(r => r.id === a.p_id); let nid = a.p_id, ren = false;
    if (!row || a.base == null) {
      if (row) { nid = 'OP-' + (Math.max(...t.map(r => +r.id.replace(/\D/g, ''))) + 1); ren = true }
      const d = { ...a.novo }; if (a.tabela === 'ordens_producao') d.id = nid; t.push({ id: nid, dados: d, seq: seq++ }); HIST.push([u.nome_completo, nid, '(criada)']);
      return [200, { id: nid, dados: d, conflitos: [], renumerada: ren }];
    }
    const conf = []; const v = mesclar(a.base, a.novo, row.dados, '', conf);
    Object.keys(v).forEach(k => { if (J(v[k]) !== J(row.dados[k])) HIST.push([u.nome_completo, nid, k, row.dados[k], v[k]]) });
    row.dados = JB(v); return [200, { id: nid, dados: row.dados, conflitos: conf, renumerada: false }];
  }
  if (fn === 'pcp_apontar') {
    if (!['admin', 'pcp', 'producao'].includes(u.setor) || (u.setor !== 'admin' && !u.telas.includes('apontamento'))) return [403, { code: '42501', message: 'Seu setor ou suas telas liberadas não permitem apontar produção' }];
    const row = DB.ordens_producao.find(r => r.id === a.p_op); const d = row.dados; d.pr += a.p_kg; d.rf += a.p_refugo; d.st = d.pr >= d.qtd ? 'Concluída' : 'Em produção';
    HIST.push([u.nome_completo, a.p_op, 'apontamento', a.p_kg]); return [200, d];
  }
  if (fn === 'pcp_apontar_oee') {
    if (a.p_refugo > 0 && !a.p_motivo) return [400, { code: '42501', message: 'Escolha o motivo do refugo' }];
    const [st, d] = rpc('pcp_apontar', a, u); if (st !== 200) return [st, d];
    DB.apontamentos.push({ id: a.p_id, op_id: a.p_op, kg: a.p_kg, refugo: a.p_refugo, motivo_refugo: a.p_refugo > 0 ? a.p_motivo : null, setor: d.s, turno: 2, criado_em: now(), seq: seq++ });
    return [200, d];
  }
  if (fn === 'pcp_parada_registrar') {
    if (!['admin', 'pcp', 'producao', 'manutencao'].includes(u.setor)) return [403, { code: '42501', message: 'Seu setor ou suas telas liberadas não permitem lançar paradas' }];
    const m = DB.pcp_motivos.find(x => x.tipo === 'parada' && x.nome === a.p_motivo && x.ativo); if (!m) return [400, { code: '42501', message: 'Motivo de parada não cadastrado' }];
    if (!a.p_fim && DB.paradas.some(p => p.dados.s === a.p_setor && p.dados.aberta)) return [400, { code: '42501', message: 'Já existe uma parada aberta em ' + a.p_setor + '. Encerre essa antes de abrir outra.' }];
    const ini = a.p_ini || now(), fim = a.p_fim || null, dt = new Date(ini).toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
    const d = { s: a.p_setor, mot: a.p_motivo, min: fim ? Math.max(1, Math.round((Date.parse(fim) - Date.parse(ini)) / 60000)) : 0, dt, ini, aberta: !fim, plan: m.planejada, id: a.p_id };
    if (fim) d.fim = fim; if (a.p_op) d.op = a.p_op; DB.paradas.push({ id: a.p_id, dados: d, seq: seq++ }); return [200, d];
  }
  if (fn === 'pcp_parada_encerrar') {
    const r = DB.paradas.find(p => p.id === a.p_id); const d = r.dados; if (!d.aberta) return [200, d];
    const fim = new Date(Date.now() + 61000).toISOString(); Object.assign(d, { fim, aberta: false, min: Math.max(1, Math.round((Date.parse(fim) - Date.parse(d.ini)) / 60000)) }); return [200, d];
  }
  if (fn === 'pcp_estado_mesclar') { const row = DB.pcp_estado.find(r => r.chave === a.p_chave); const conf = []; row.dados = JB(mesclar(a.base, a.novo, row.dados, '', conf)); return [200, { dados: row.dados, conflitos: conf }] }
  if (fn === 'pcp_excluir_registro') { const r = DB[a.tabela].find(r => r.id === a.p_id); if (r) r.deleted_at = now(); return [200, true] }
  if (fn === 'pcp_historico') return [200, HIST.filter(h => h[1] === a.p_id).map(h => ({ em: now(), quem: h[0], campo: h[2], antes: h[2] === 'apontamento' ? null : h[3] ?? null, depois: h[2] === 'apontamento' ? { kg: h[3], refugo: 0, origem: 'tela' } : h[4] ?? null })).reverse()];
  if (fn === 'pcp_backup_lista') return [200, [{ slot: 14, dia: '2026-12-10', feito_em: now(), linhas: 31, tamanho_kb: 12 }]];
  if (fn === 'pcp_backup_agora') return [200, 31];
  if (fn === 'pcp_backup_baixar') return [200, { sistema: 'PCP Don Jaime', dia: '2026-12-10', tabelas: { ordens_producao: DB.ordens_producao } }];
  if (fn === 'pcp_criar_usuario') { if (u.setor !== 'admin') return nega('Só o administrador cadastra usuários'); if (a.senha_admin !== 'adm12345') return nega('Senha de administrador incorreta'); USERS[a.login] = { id: 'u-' + a.login, usuario: a.login, nome_completo: a.nome || a.login, setor: a.area, ativo: true, telas: [] }; LOG.push([u.usuario, 'criar', a]); return [200, null] }
  if (fn === 'pcp_aviso_boas_vindas') { if (u.setor !== 'admin') return nega('Só o administrador cadastra usuários'); const p = USERS[a.p_login]; if (!p) return nega('Usuário não encontrado'); if (!a.p_email) return [200, { enviado: false }];
    DB.alerta_contatos.push({ user_id: p.id, email: a.p_email, whatsapp: null }); const ev = emitir('boas_vindas', 'bv:' + p.id, 'Seu acesso ao sistema PCP Don Jaime', 'USUÁRIO: ' + p.usuario, 'painel', {}, [], [p.id]); return [200, { enviado: !!ev }] }
  if (fn === 'pcp_listar_perfis') return [200, Object.values(USERS)];
  return [200, null];
}
async function rota(route) {
  const req = route.request(), url = new URL(req.url()), p = url.pathname, h = req.headers();
  const res = (st, body) => route.fulfill({ status: st, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-range': '0-0/*' }, body: J(body) });
  if (req.method() === 'OPTIONS') return res(200, {});
  if (p === '/auth/v1/token') { const b = JSON.parse(req.postData()); const u = b.email.split('@')[0]; if (!USERS[u] || b.password !== 'senha123') return res(400, { error: 'invalid_grant', error_description: 'Invalid login credentials', msg: 'Invalid login credentials' }); return res(200, { access_token: tokenDe(u), token_type: 'bearer', expires_in: 3600, expires_at: 4e9, refresh_token: 'r', user: { id: USERS[u].id, email: u + '@pcp.donjaime.app', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} } }) }
  const u = userDeToken(h.authorization);
  if (p === '/auth/v1/user') return u ? res(200, { id: u.id, email: u.usuario + '@pcp.donjaime.app', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {} }) : res(401, { msg: 'no' });
  if (p === '/auth/v1/logout') return res(204, {});
  if (p.startsWith('/rest/v1/rpc/')) { const fn = p.split('/').pop(); const a = JSON.parse(req.postData() || '{}'); LOG.push([u && u.usuario, 'rpc', fn, a]); const [st, b] = rpc(fn, a, u); return res(st, b) }
  if (p.startsWith('/rest/v1/')) {
    const t = p.split('/').pop();
    if (t === 'profiles') { const r = Object.values(USERS).filter(x => x.id === url.searchParams.get('id').slice(3)); return (h.accept || '').includes('pgrst.object') ? res(200, r[0] || null) : res(200, r) }
    if (!DB[t]) return res(200, []);
    if (req.method() === 'GET') { let rows = filtra(DB[t], url.searchParams); if (t.startsWith('pedidos') || t === 'recebimentos') if (!['admin', 'pcp', 'compras', 'qualidade'].includes(u && u.setor)) rows = [];
      if (['alerta_envios', 'alerta_contatos', 'alerta_prefs'].includes(t) && !(u && (u.setor === 'admin' || (t === 'alerta_envios' && u.setor === 'pcp')))) rows = rows.filter(x => x.user_id === (u && u.id));
      if (t === 'alerta_config' && !['admin', 'pcp'].includes(u && u.setor)) rows = []; return (h.accept || '').includes('pgrst.object') ? res(200, rows[0] || null) : res(200, rows) }
    const obj = (h.accept || '').includes('pgrst.object');
    if (req.method() === 'POST') { let b = JSON.parse(req.postData()); b = Array.isArray(b) ? b : [b]; LOG.push([u && u.usuario, 'insert', t, b]);
      if (t === 'pcp_motivos' && !['admin', 'pcp'].includes(u.setor)) return res(403, { code: '42501', message: 'new row violates row-level security policy for table "pcp_motivos"' });
      b = b.map(r => { if (t === 'pcp_motivos') r = { id: 'mn' + seq, ativo: true, ...r }; const i = DB[t].findIndex(x => (x.id || x.chave) === (r.id || r.chave)); if (i >= 0) Object.assign(DB[t][i], r); else DB[t].push({ ...r, seq: seq++ }); return r }); return res(201, obj ? b[0] : b) }
    if (req.method() === 'PATCH') { const b = JSON.parse(req.postData()); LOG.push([u && u.usuario, 'update', t, b, url.search]);
      if (['pcp_motivos', 'pcp_turnos'].includes(t) && !['admin', 'pcp'].includes(u.setor)) return obj ? res(406, { code: 'PGRST116', message: 'no rows' }) : res(200, []);
      const rows = filtra(DB[t], url.searchParams); rows.forEach(r => Object.assign(r, b));
      if (t === 'pcp_turnos') DB.pcp_capacidade.forEach(c => c.turnos = DB.pcp_turnos.filter(x => x.setor === c.setor && x.ativo).length);
      return res(200, obj ? rows[0] : rows) }
  }
  if (p.startsWith('/functions/v1/pcp-avisos')) { LOG.push([u && u.usuario, 'func', JSON.parse(req.postData() || '{}')]); if (!u || !['admin', 'pcp'].includes(u.setor)) return res(401, { erro: 'sem permissão' }); return res(200, { lidos: 0, enviados: 0, falhas: 0 }) }
  if (p.startsWith('/storage/')) return res(200, []);
  return res(404, {});
}
async function entra(browser, u, cel) {
  const ctx = await browser.newContext(cel ? { ...devices['iPhone 13'], timezoneId: 'America/Sao_Paulo', locale: 'pt-BR' } : { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, timezoneId: 'America/Sao_Paulo', locale: 'pt-BR' });
  await ctx.route(SB + '/**', rota);
  await ctx.routeWebSocket(/supabase\.co/, ws => { });
  const pg = await ctx.newPage(); const erros = [];
  pg.on('pageerror', e => erros.push(e.message)); pg.on('console', m => { if (m.type() === 'error') erros.push(m.text()) });
  await pg.goto(BASE_URL); await pg.fill('#lu', u); await pg.fill('#ls', 'senha123'); await pg.keyboard.press('Enter');
  await pg.waitForFunction(() => { try { return !!me } catch (e) { return false } }, null, { timeout: 15000 }).catch(async e => { console.log('login falhou', erros, await pg.textContent('#le').catch(()=>'')); throw e }); await pg.waitForTimeout(800);
  return { pg, erros };
}
const ok = (c, m) => { console.log((c ? '✅ ' : '❌ ') + m); if (!c) process.exitCode = 1 };

const T = '/home/user/testes24/';
(async () => {
  require('fs').mkdirSync(T, { recursive: true });
  // 1) Comercial abre um chamado urgente para a Manutenção
  const b1 = await chromium.launch(); const A = await entra(b1, 'comercial'); const pg = A.pg;
  ok(await pg.evaluate(() => !!document.querySelector('aside a[data-v="avisos"] svg') && getComputedStyle(document.querySelector('aside a[data-v="avisos"]')).display !== 'none'), 'menu tem Avisos com ícone, visível para o Comercial');
  ok(await pg.evaluate(() => !TELAS().some(t => t[0] === 'avisos')), 'Avisos fica fora da lista de telas do Admin');
  await pg.evaluate(() => { location.hash = 'areas' }); await pg.waitForTimeout(500);
  ok(/Nenhum chamado ainda/.test(await pg.textContent('#main')), 'tela de chamados vazia explica o que fazer');
  await pg.click('text=+ Novo chamado'); await pg.waitForTimeout(200);
  await pg.fill('#e24t', 'Forno 2 sem temperatura'); await pg.fill('#e24x', 'Não passa de 120 °C');
  await pg.selectOption('#e24a', 'manutencao'); await pg.waitForTimeout(200);
  ok(await pg.inputValue('#e24t') === 'Forno 2 sem temperatura', 'trocar a área não apaga o que foi digitado');
  ok(await pg.evaluate(() => [...document.querySelectorAll('#e24r optgroup')[0].querySelectorAll('option')].map(o => o.textContent).join() === 'Marcos Manutenção · Manutenção'), 'responsável sugere quem é da área escolhida');
  await pg.selectOption('#e24p', 'urgente'); await pg.waitForTimeout(200);
  const hz = await pg.evaluate(() => (new Date(document.getElementById('e24z').value) - Date.now()) / 36e5);
  ok(hz > 3.9 && hz < 4.1, `prioridade urgente sugere prazo de 4 h (${hz.toFixed(2)} h)`);
  await pg.screenshot({ path: T + 'novo-chamado.png', fullPage: true });
  await pg.click('text=Abrir chamado'); await pg.waitForTimeout(800);
  const ch = DB.chamados[0];
  ok(ch && ch.destino === 'manutencao' && ch.responsavel === 'u-man' && ch.prioridade === 'urgente' && ch.texto === 'Não passa de 120 °C', `chamado gravado (${ch && ch.id})`);
  ok(DB.alerta_envios.some(e => e.user_id === 'u-man' && e.canal === 'sistema'), 'responsável recebe aviso no sino');
  const t1 = await pg.textContent('#main');
  ok(/CH-0001/.test(t1) && /Urgente/.test(t1) && /Marcos Manutenção/.test(t1), 'chamado aparece na lista com prioridade e responsável');
  ok(!(await pg.$('#ch_CH-0001 button:has-text("Resolver")')), 'quem abriu não tem botão Resolver');
  ok(!!(await pg.$('#ch_CH-0001 .e24hd[aria-expanded="true"]')), 'chamado recém-aberto fica expandido');
  await pg.fill('#e24c_CH-0001', 'É urgente, OP parada'); await pg.click('#ch_CH-0001 button:has-text("Comentar")'); await pg.waitForTimeout(600);
  ok(DB.chamado_eventos.some(e => e.tipo === 'comentario' && e.texto === 'É urgente, OP parada'), 'comentário gravado no histórico');
  await pg.screenshot({ path: T + 'chamados.png', fullPage: true });
  // Avisos do Comercial
  await pg.evaluate(() => { location.hash = 'avisos' }); await pg.waitForTimeout(500);
  ok(/Meus contatos/.test(await pg.textContent('#main')) && !/Regras dos avisos/.test(await pg.textContent('#main')), 'Comercial vê os próprios avisos, sem as regras');
  await pg.fill('#e24em', 'Carla@Empresa.com.br'); await pg.fill('#e24wa', '(11) 98888-7777'); await pg.click('text=Salvar contatos'); await pg.waitForTimeout(500);
  const k = DB.alerta_contatos.find(c => c.user_id === 'u-com');
  ok(k && k.email === 'carla@empresa.com.br' && k.whatsapp === '5511988887777', 'contatos salvos (e-mail e WhatsApp com 55)');
  ok(await pg.evaluate(() => [...document.querySelectorAll('.e24pf tr')].find(r => /Parada acima/.test(r.textContent)).querySelector('input').disabled), 'aviso que não é do setor fica desabilitado');
  await pg.evaluate(() => { const r = [...document.querySelectorAll('.e24pf tr')].find(r => /Chamado que eu abri/.test(r.textContent)); r.querySelectorAll('input')[1].click() }); await pg.waitForTimeout(500);
  ok(DB.alerta_prefs.some(p => p.user_id === 'u-com' && p.tipo === 'chamado_mudou' && p.canal === 'email' && p.ligado), 'preferência de canal salva');
  await pg.click('text=Enviar teste para mim'); await pg.waitForTimeout(700);
  ok(DB.alerta_envios.some(e => e.user_id === 'u-com' && e.canal === 'email' && DB.alerta_eventos.find(v => v.id === e.evento_id).tipo === 'teste'), 'teste gera aviso no sino e no e-mail');
  ok(await pg.evaluate(() => document.getElementById('v2n').style.display !== 'none' && /e24n/.test(document.getElementById('v2n').className)), 'sino mostra número de não lidos');
  await pg.screenshot({ path: T + 'avisos-comercial.png', fullPage: true });
  await b1.close();
  // 2) Manutenção no celular: sino, assumir e resolver
  const b2 = await chromium.launch(); const B = await entra(b2, 'manut', true); const pm = B.pg;
  ok(await pm.evaluate(() => document.getElementById('v2n').textContent) === '2', 'sino do responsável mostra 2 não lidos (chamado novo e comentário)');
  await pm.click('#v2sino'); await pm.waitForTimeout(300);
  ok(/URGENTE · Chamado CH-0001/.test(await pm.textContent('#e24sino')), 'painel do sino lista o chamado');
  await pm.screenshot({ path: T + 'sino-celular.png' });
  await pm.click('#e24sino li:last-child a'); await pm.waitForTimeout(700);
  ok(await pm.evaluate(() => location.hash) === '#areas' && !!(await pm.$('#ch_CH-0001 .e24bd')), 'clicar no aviso abre o chamado');
  ok(DB.alerta_envios.filter(e => e.user_id === 'u-man' && e.lido_em).length === 1, 'aviso clicado fica lido');
  ok(!(await pm.$('#ch_CH-0001 button:has-text("Assumir")')), 'quem já é o responsável não vê Assumir');
  await pm.click('#ch_CH-0001 button:has-text("Começar a atender")'); await pm.waitForTimeout(600);
  ok(DB.chamados[0].situacao === 'andamento' && DB.chamados[0].iniciado_em, 'Manutenção começou a atender (em andamento)');
  await pm.click('#ch_CH-0001 .e24hd[aria-expanded="false"]').catch(() => {}); await pm.waitForTimeout(200);
  await pm.click('#ch_CH-0001 button:has-text("Resolver")'); await pm.waitForTimeout(300);
  ok(DB.chamados[0].situacao === 'andamento', 'resolver sem escrever a solução não fecha');
  await pm.fill('#e24c_CH-0001', 'Trocado o termopar'); await pm.click('#ch_CH-0001 button:has-text("Resolver")'); await pm.waitForTimeout(600);
  ok(DB.chamados[0].situacao === 'resolvido' && DB.chamados[0].resolucao === 'Trocado o termopar', 'chamado resolvido com a solução');
  await pm.click('.e23tabs button:has-text("Encerrados")'); await pm.waitForTimeout(300);
  const tm = await pm.textContent('#main');
  ok(/Tempo de resposta por área/.test(tm) && /Manutenção/.test(tm), 'tempo médio de resposta por área aparece');
  await pm.screenshot({ path: T + 'chamados-celular.png', fullPage: true });
  await b2.close();
  // 3) PCP ajusta a regra e vê a fila de envio
  const b3 = await chromium.launch(); const S = await entra(b3, 'sabrina'); const ps = S.pg;
  await ps.evaluate(() => { location.hash = 'avisos' }); await ps.waitForTimeout(600);
  const ta = await ps.textContent('#main');
  ok(/Regras dos avisos/.test(ta) && /Envio por e-mail e WhatsApp/.test(ta) && /ainda não foi configurado/.test(ta), 'PCP vê regras e situação do envio (e-mail ainda não configurado)');
  ok(/carla@empresa\.com\.br/.test(ta), 'fila mostra o e-mail pendente');
  await ps.fill('#rg_l_parada_longa', '20'); await ps.click('.e24rg tr:has(#rg_l_parada_longa) button'); await ps.waitForTimeout(500);
  ok(DB.alerta_regras.find(r => r.tipo === 'parada_longa').limite === 20, 'PCP mudou o limite da parada para 20 min');
  await ps.click('text=Ver situação'); await ps.waitForTimeout(500);
  ok(LOG.some(l => l[1] === 'func' && l[2].acao === 'status'), 'botão Ver situação chama a função de envio');
  await ps.screenshot({ path: T + 'avisos-pcp.png', fullPage: true });
  { const n0 = LOG.length; await ps.evaluate(() => { window.__r = 0; const r = window.render; window.render = function () { window.__r++; return r.apply(this, arguments) } }); await ps.waitForTimeout(4000);
    const n = LOG.length - n0, r = await ps.evaluate(() => window.__r); ok(n === 0 && r === 0, `tela parada não fica salvando nem redesenhando (${n} chamadas, ${r} redesenhos em 4 s)`) }
  ok(!(await ps.$('text=Contatos da equipe')), 'PCP não vê os contatos da equipe');
  await b3.close();
  var b4 = await chromium.launch(); var D = await entra(b4, 'admin'); const pa = D.pg;
  await pa.evaluate(() => { location.hash = 'avisos' }); await pa.waitForTimeout(600);
  ok(/Contatos da equipe/.test(await pa.textContent('#main')), 'admin vê os contatos da equipe');
  await pa.fill('#ce_u-sab', 'sabrina@empresa.com.br'); await pa.click('tr:has(#ce_u-sab) button'); await pa.waitForTimeout(500);
  ok((DB.alerta_contatos.find(c => c.user_id === 'u-sab') || {}).email === 'sabrina@empresa.com.br', 'admin cadastra o e-mail de outra pessoa');
  await pa.screenshot({ path: T + 'avisos-admin.png', fullPage: true });
  await pa.evaluate(() => { location.hash = 'admin' }); await pa.waitForTimeout(900);
  ok(!!(await pa.$('#nuE')), 'cadastro de usuário tem campo de e-mail');
  await pa.fill('#nuU', 'joana'); await pa.fill('#nuN', 'Joana Qualidade'); await pa.fill('#nuE', 'joana@'); await pa.fill('#nuS', 'segredo123'); await pa.fill('#nuAdm', 'adm12345');
  await pa.click('button:has-text("Salvar usuário")'); await pa.waitForTimeout(500);
  ok(/E-mail inválido/.test(await pa.textContent('#nuM')) && !USERS.joana, 'e-mail errado não deixa salvar');
  await pa.fill('#nuE', 'Joana@Empresa.com.br'); await pa.click('button:has-text("Salvar usuário")'); await pa.waitForTimeout(1200);
  const bv = DB.alerta_eventos.find(v => v.tipo === 'boas_vindas');
  ok(USERS.joana && (DB.alerta_contatos.find(c => c.user_id === 'u-joana') || {}).email === 'joana@empresa.com.br' && bv && !/segredo123/.test(JSON.stringify(bv)), 'usuário criado, e-mail guardado e boas-vindas emitidas sem a senha');
  ok(/boas-vindas a caminho de joana@empresa\.com\.br/.test(await pa.textContent('#nuM')), 'tela confirma o envio das boas-vindas (mesmo depois de recarregar a lista)');
  await pa.screenshot({ path: T + 'admin-cadastro-email.png', fullPage: true });
  await b4.close();
  const erros = [...A.erros, ...B.erros, ...S.erros, ...D.erros].filter(e => !/WebSocket|realtime|websocket|ERR_|Failed to load resource/i.test(e));
  ok(!erros.length, 'sem erros no console' + (erros.length ? ': ' + erros.slice(0, 5).join(' | ') : ''));
})();
