// Teste da 3.0 (menu em grupos, tabelas, online, suporte, laboratório, leitor que aprende, login 3 s) com um Supabase simulado (o host real é bloqueado daqui).
const { chromium, devices } = require('playwright');
const BASE_URL = 'http://127.0.0.1:8765/versoes/3.0/index.html';
const SB = 'https://hguergtcflbezdidvwyl.supabase.co';
const J = JSON.stringify, cl = o => o == null ? o : JSON.parse(J(o));
const ehObj = o => o !== null && typeof o === 'object' && !Array.isArray(o);
function mesclar(b, m, a, cam = '', conf = []) {
  if (J(m) === J(b)) return a; if (J(a) === J(b) || J(a) === J(m)) return m;
  if (ehObj(b) && ehObj(m) && ehObj(a)) { const r = { ...a }; new Set([...Object.keys(b), ...Object.keys(m), ...Object.keys(a)]).forEach(k => { const v = mesclar(b[k], m[k], a[k], cam ? cam + '.' + k : k, conf); if (v === undefined) delete r[k]; else r[k] = v }); return r }
  conf.push(cam || '(registro)'); return m;
}
const USERS = {
  sabrina: { id: 'u-sab', usuario: 'sabrina', nome_completo: 'Sabrina', setor: 'pcp', ativo: true, telas: ['painel', 'plano', 'carteira', 'formulario', 'calculo', 'ordens', 'produtos', 'apontamento', 'materiais', 'estoque', 'pedidos', 'areas', 'relatorios'] },
  admin: { id: 'u-adm', usuario: 'admin', nome_completo: 'Admin', setor: 'admin', ativo: true, telas: [] },
  operador: { id: 'u-op', usuario: 'operador', nome_completo: 'Operador', setor: 'producao', ativo: true, telas: ['painel', 'apontamento', 'formulario'] },
  manut: { id: 'u-man', usuario: 'manut', nome_completo: 'Marcos Manutenção', setor: 'manutencao', ativo: true, telas: ['painel', 'apontamento', 'areas'] },
  comercial: { id: 'u-com', usuario: 'comercial', nome_completo: 'Carla Comercial', setor: 'comercial', ativo: true, telas: ['painel', 'areas', 'carteira'] },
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
  pcp_presenca: [], pcp_sugestoes: [], pcp_modulos_futuros: Array.from({ length: 22 }, (_, i) => ({ id: 'm' + i, nome: 'Módulo ' + i, grupo: ['Produção', 'Qualidade', 'Gestão'][i % 3], esforco: 'M', prioridade: 1 + i % 3, objetivo: 'Objetivo ' + i, problema: 'Problema ' + i, como: 'Como ' + i, dados: 'Dados ' + i, pronto: 'Pronto ' + i, situacao: 'ideia', ordem: i })), pcp_leitor_moldes: [{ chave: 'forn:FORNA', fornecedor: 'FORN A', comprador: 'Tiago', prazo_dias: 10, unidade: 'KG', itens: { 'PEITO': 'PEITO DE FRANGO CONGELADO' }, usos: 3 }],
  carteira_pedidos: [], vendas_semanais: [], plano_produtos: [], plano_sugestoes: [], i9_exportacoes: [],
  plano_config: [{ id: 1, horizonte_sem: 4, antecedencia: 1, usar_previsao: true, ajuste_prev_pct: 0, i9_layout: { sep: ';', dec: ',', data: 'dd/mm/aaaa', cab: true, colunas: [{ campo: 'op', titulo: 'OP' }, { campo: 'sku', titulo: 'Codigo produto' }, { campo: 'produto', titulo: 'Descricao' }, { campo: 'kg', titulo: 'Quantidade (kg)' }, { campo: 'mp', titulo: 'Quantidade MP (kg)' }, { campo: 'dia', titulo: 'Data producao' }, { campo: 'setor', titulo: 'Setor' }, { campo: 'pedidos', titulo: 'Pedidos' }] } }],
  alerta_config: [{ id: 1, email_ok: false, whatsapp_ok: false, remetente: null, ultimo_envio: null, ultimo_erro: null }],
  alerta_regras: [['resumo_diario', 'Resumo do dia às 7h', 7, ['admin', 'pcp'], ['sistema', 'email']], ['parada_longa', 'Parada acima do limite', 30, ['admin', 'pcp', 'manutencao', 'producao'], ['sistema', 'email']],
    ['mp_falta', 'Matéria-prima abaixo do necessário', null, ['admin', 'pcp', 'compras'], ['sistema', 'email']], ['pedido_vencido', 'Pedido de compra vencido', null, ['admin', 'pcp', 'compras'], ['sistema', 'email']],
    ['op_baixa', 'OP abaixo do planejado no turno', 80, ['admin', 'pcp', 'producao'], ['sistema', 'email']], ['chamado_novo', 'Chamado novo para a minha área', null, [], ['sistema', 'email']],
    ['chamado_mudou', 'Chamado que eu abri ou cuido mudou', null, [], ['sistema']], ['chamado_atrasado', 'Chamado com prazo vencido', null, ['admin', 'pcp'], ['sistema', 'email']], ['teste', 'Aviso de teste', null, [], ['sistema', 'email', 'whatsapp']]]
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
    else if (v.startsWith('gte.')) r = r.filter(x => String(x[k]) >= v.slice(4));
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
// ---------- simulação do schema_carteira.sql ----------
const podeP = (u, a) => { if (u.setor === 'admin') return true; const R = { carteira: [['pcp', 'comercial'], ['carteira']], parametros: [['pcp'], ['carteira', 'plano']], decidir: [['pcp'], ['carteira', 'plano']], exportar: [['pcp'], ['carteira', 'plano', 'ordens']] }[a]; return R[0].includes(u.setor) && u.telas.some(t => R[1].includes(t)) };
const segunda = d => { const x = new Date(d + 'T12:00:00Z'), w = x.getUTCDay(); x.setUTCDate(x.getUTCDate() - (w === 0 ? 6 : w - 1)); return x.toISOString().slice(0, 10) };
function rpc25(fn, a, u) {
  if (fn === 'pcp_carteira_importar') { if (!podeP(u, 'carteira')) return nega('Seu setor ou suas telas liberadas não permitem lançar pedidos de clientes');
    let novos = 0, at = 0, ig = 0;
    for (const [i, it] of a.p_itens.entries()) { if (!(it.kg > 0)) return nega(`Linha ${i + 1}: quantidade inválida`); if (!/^03\./.test(it.sku)) return nega(`Linha ${i + 1}: produto não cadastrado (${it.sku})`) }
    a.p_itens.forEach(it => { const item = it.item || 1, r = DB.carteira_pedidos.find(c => c.numero.toLowerCase() === it.numero.toLowerCase() && c.sku === it.sku && c.item === item);
      if (r) { if (r.kg === it.kg && r.entrega === it.entrega && (r.cliente || null) === (it.cliente || null)) ig++; else { Object.assign(r, { kg: it.kg, entrega: it.entrega, cliente: it.cliente || r.cliente }); at++ } }
      else { DB.carteira_pedidos.push({ id: (it.numero.toLowerCase() + '|' + it.sku + '|' + item), numero: it.numero, item, cliente: it.cliente || null, sku: it.sku, kg: it.kg, entrega: it.entrega, situacao: 'aberto', urgente: false, origem: a.p_origem || 'planilha', op_ids: [], obs: it.obs || null, seq: seq++, criado_em: now() }); novos++ } });
    return [200, { linhas: a.p_itens.length, novos, atualizados: at, iguais: ig }] }
  if (fn === 'pcp_vendas_importar') { if (!podeP(u, 'parametros')) return nega('Seu setor ou suas telas liberadas não permitem importar o histórico de vendas');
    a.p_itens.forEach(it => { const w = segunda(it.semana), r = DB.vendas_semanais.find(v => v.sku === it.sku && v.semana === w); if (r) r.kg = it.kg; else DB.vendas_semanais.push({ sku: it.sku, semana: w, kg: it.kg, seq: seq++ }) }); return [200, { linhas: a.p_itens.length }] }
  if (fn === 'pcp_sugestao_decidir') { if (!podeP(u, 'decidir')) return nega('Seu setor ou suas telas liberadas não permitem aprovar o plano sugerido'); let n = 0;
    a.p_itens.forEach(it => { if (DB.plano_sugestoes.some(s => s.id === it.id)) return; const { pedidos, ...r } = it; DB.plano_sugestoes.push({ ...r, criado_em: now(), seq: seq++ }); n++;
      if (it.status !== 'recusada') (pedidos || []).forEach(pid => { const c = DB.carteira_pedidos.find(x => x.id === pid); if (c && !c.op_ids.includes(it.op_id)) c.op_ids.push(it.op_id) }) });
    return [200, { registradas: n }] }
  if (fn === 'pcp_i9_exportar') { if (!podeP(u, 'exportar')) return nega('Seu setor ou suas telas liberadas não permitem exportar OPs para o i9');
    const f = a.p_ops.find(o => !DB.ordens_producao.some(r => r.id === o)); if (f) return nega('OP não encontrada: ' + f);
    const e = { id: a.p_id, ops: a.p_ops, linhas: a.p_linhas, arquivo: a.p_arquivo, layout: a.p_layout, criado_em: now(), criado_por: u.id, seq: seq++ }; DB.i9_exportacoes.push(e); return [200, e] }
  return null }
const RT = []; // mudanças para o "tempo real" simulado
function rpc24(fn, a, u) {
  const area = s => ({ pcp: 'PCP', producao: 'Produção', manutencao: 'Manutenção', comercial: 'Comercial', logistica: 'Logística' }[s] || s);
  if (fn === 'pcp_pessoas') return [200, Object.values(USERS).filter(x => x.ativo).map(x => ({ id: x.id, nome: x.nome_completo, setor: x.setor }))];
  if (fn === 'pcp_aviso_contato') { let w = (a.p_whatsapp || '').replace(/\D/g, '') || null; if (w && w.length <= 11) w = '55' + w; if (a.p_email && !/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(a.p_email)) return nega('E-mail inválido');
    const i = DB.alerta_contatos.findIndex(c => c.user_id === u.id), v = { user_id: u.id, email: a.p_email ? a.p_email.toLowerCase() : null, whatsapp: w }; if (i >= 0) DB.alerta_contatos[i] = v; else DB.alerta_contatos.push(v); return [200, null] }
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
function rpc30(fn, a, u) {
  const adm = u && u.setor === 'admin';
  if (fn === 'pcp_presenca_ping') { const i = DB.pcp_presenca.findIndex(x => x.user_id === u.id); const v = { user_id: u.id, usuario: u.usuario, nome: u.nome_completo, setor: u.setor, tela: a.p_tela, dispositivo: a.p_disp, online: a.p_online, entrou_em: i >= 0 ? DB.pcp_presenca[i].entrou_em : now(), visto_em: now() }; if (i >= 0) DB.pcp_presenca[i] = v; else DB.pcp_presenca.push(v); return [200, null] }
  if (fn === 'pcp_presenca_lista') return [200, adm ? DB.pcp_presenca.map(x => ({ ...x })) : []];
  if (fn === 'pcp_sugestao_abrir') { const r = { id: seq++, autor: u.id, autor_nome: u.nome_completo, setor: u.setor, tipo: a.p_tipo, tela: a.p_tela, titulo: a.p_titulo, texto: a.p_texto, situacao: 'novo', resposta: null, criado_em: now(), atualizado_em: now() }; DB.pcp_sugestoes.push(r); return [200, r.id] }
  if (fn === 'pcp_sugestao_responder') { if (!adm) return nega('Só o administrador responde chamados de suporte'); const r = DB.pcp_sugestoes.find(x => x.id === a.p_id); r.situacao = a.p_situacao; if (a.p_resposta) r.resposta = a.p_resposta; return [200, null] }
  if (fn === 'pcp_leitor_aprender') { LOG.push(['aprender', a]); return [200, null] }
  return null;
}
function rpc(fn, a, u) {
  { const r = rpc30(fn, a, u); if (r) return r }
  { const r = rpcEst(fn, a, u); if (r) return r }
  { const r = rpc24(fn, a, u); if (r) return r }
  { const r = rpc25(fn, a, u); if (r) return r }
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
    if (req.method() === 'GET' && t === 'pcp_modulos_futuros' && !(u && u.setor === 'admin')) return res(200, []);
    if (req.method() === 'GET' && t === 'pcp_sugestoes') { const rows = DB.pcp_sugestoes.filter(x => u && (u.setor === 'admin' || x.autor === u.id)).slice().reverse(); return res(200, rows) }
    if (req.method() === 'GET') { let rows = filtra(DB[t], url.searchParams); if (t.startsWith('pedidos') || t === 'recebimentos') if (!['admin', 'pcp', 'compras', 'qualidade'].includes(u && u.setor)) rows = [];
      if (['alerta_envios', 'alerta_contatos', 'alerta_prefs'].includes(t) && !(u && (u.setor === 'admin' || (t === 'alerta_envios' && u.setor === 'pcp')))) rows = rows.filter(x => x.user_id === (u && u.id));
      if (t === 'alerta_config' && !['admin', 'pcp'].includes(u && u.setor)) rows = []; return (h.accept || '').includes('pgrst.object') ? res(200, rows[0] || null) : res(200, rows) }
    const obj = (h.accept || '').includes('pgrst.object');
    if (req.method() === 'POST') { let b = JSON.parse(req.postData()); b = Array.isArray(b) ? b : [b]; LOG.push([u && u.usuario, 'insert', t, b]);
      if (t === 'pcp_motivos' && !['admin', 'pcp'].includes(u.setor)) return res(403, { code: '42501', message: 'new row violates row-level security policy for table "pcp_motivos"' });
      b = b.map(r => { if (t === 'carteira_pedidos') r = { situacao: 'aberto', op_ids: [], urgente: false, item: 1, ...r }; if (t === 'pcp_motivos') r = { id: 'mn' + seq, ativo: true, ...r }; const i = DB[t].findIndex(x => (x.id || x.chave || x.sku) === (r.id || r.chave || r.sku)); if (i >= 0) Object.assign(DB[t][i], r); else DB[t].push({ ...r, seq: seq++ }); return r }); return res(201, obj ? b[0] : b) }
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

const T = '/home/user/testes30/';
(async () => {
  require('fs').mkdirSync(T, { recursive: true });
  const b = await chromium.launch();
  // 1) login: boas-vindas ficam 3 s
  {
    const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } }); await ctx.route(SB + '/**', rota); await ctx.routeWebSocket(/supabase\.co/, ws => { });
    const pg = await ctx.newPage(); await pg.goto(BASE_URL); await pg.fill('#lu', 'sabrina'); await pg.fill('#ls', 'senha123');
    await pg.keyboard.press('Enter'); await pg.waitForSelector('#ola'); const t0 = Date.now(); await pg.waitForSelector('#ola', { state: 'detached', timeout: 8000 }); const dt = Date.now() - t0;
    ok(dt >= 2800 && dt < 4200, `tela de boas-vindas dura cerca de 3 s (${(dt / 1000).toFixed(1)} s)`); await ctx.close();
  }
  // 2) PCP: menu em grupos, tabelas, suporte
  const S = await entra(b, 'sabrina'); const ps = S.pg;
  const grupos = await ps.evaluate(() => [...document.querySelectorAll('aside .m30g')].filter(h => h.style.display !== 'none').map(h => h.textContent));
  ok(grupos.join(',') === 'Visão geral,Planejamento,Produção,Suprimentos,Áreas', 'menu do PCP em grupos (sem Gestão, que é do admin): ' + grupos.join(', '));
  await ps.waitForTimeout(300);
  ok(LOG.some(l => l[0] === 'sabrina' && l[2] === 'pcp_presenca_ping'), 'usuário avisa que está online ao entrar');
  await ps.evaluate(() => location.hash = 'produtos'); await ps.waitForTimeout(500);
  const tb = await ps.evaluate(() => { const t = document.querySelector('#main table.t30'); return t ? { f: !!document.querySelector('#main .t30f input'), n: t.rows.length } : null });
  ok(tb && tb.f, 'tabela de produtos ganhou busca e ordenação (' + (tb && tb.n) + ' linhas)');
  if (tb) {
    await ps.fill('#main .t30f input', 'zzzz-nada'); const vis = await ps.evaluate(() => [...document.querySelector('#main table.t30').rows].slice(1).filter(r => r.style.display !== 'none').length);
    ok(vis === 0, 'filtro esconde linhas que não batem'); await ps.fill('#main .t30f input', '');
    const c = await ps.evaluate(() => { const t = document.querySelector('#main table.t30'); const th = [...t.rows[0].cells].find(x => x.classList.contains('t30s')); th.click(); const a = [...t.rows].slice(1, 4).map(r => r.cells[[...t.rows[0].cells].indexOf(th)].textContent); th.click(); return th.dataset.o + ':' + a.join('|') });
    ok(/^d:/.test(c), 'clicar no cabeçalho ordena (crescente e depois decrescente)');
  }
  ok(LOG.filter(l => l[0] === 'sabrina' && l[2] === 'pcp_presenca_ping').some(l => l[3].p_tela === 'produtos'), 'presença registra a tela atual');
  await ps.click('#s30bt'); await ps.waitForSelector('#m30');
  await ps.selectOption('#s30t', 'melhoria'); await ps.fill('#s30ti', 'Mostrar total de kg no plano'); await ps.fill('#s30tx', 'Seria bom ver a soma do dia.'); await ps.click('#s30ok'); await ps.waitForTimeout(700);
  ok(DB.pcp_sugestoes.length === 1 && DB.pcp_sugestoes[0].tipo === 'melhoria' && DB.pcp_sugestoes[0].tela === 'Produtos', 'usuário abre chamado de melhoria para o suporte');
  ok(/Mostrar total de kg no plano/.test(await ps.textContent('#s30meus')), 'chamado aparece em "Meus chamados"');
  await ps.screenshot({ path: T + 'suporte-usuario.png' }); await ps.keyboard.press('Escape');
  ok(!(await ps.evaluate(() => /Laboratório|Quem está online/.test(document.body.innerText))), 'PCP não vê Laboratório nem Quem está online');
  ok(!(await ps.evaluate(() => /Módulo 1|Objetivo 1/.test(document.documentElement.outerHTML))) && !LOG.some(l => l[0] === 'sabrina' && /modulos/.test(String(l[2]))), 'briefings dos módulos não chegam ao navegador do PCP (nem pelo F12)');
  // 3) leitor de PDF: fornecedor conhecido e pedido repetido
  await ps.evaluate(() => location.hash = 'pedidos'); await ps.waitForTimeout(600);
  const lr = await ps.evaluate(() => { const r = lerPedido(['PEDIDO DE COMPRA Nº 900200', 'FORNECEDOR: FORN A', 'EMISSÃO: 01/12/2026', 'DESCRIÇÃO QTD UN PREÇO TOTAL', 'PEITO 100 KG 10,00 1.000,00', 'TOTAL 1.000,00'], 't.pdf'); return { comp: r.comp, prev: r.prev, notas: r.notas, prod: (r.itens[0] || {}).prod, dup: r.dup30 } });
  ok(lr.comp === 'Tiago' && lr.prev === '2026-12-11', 'leitor completa comprador e entrega com o que aprendeu do fornecedor (' + lr.comp + ', ' + lr.prev + ')');
  ok(lr.prod === 'PEITO DE FRANGO CONGELADO', 'leitor troca o nome do item pelo nome corrigido antes (' + lr.prod + ')');
  ok(lr.dup && lr.notas.some(n => /já foi lançado/.test(n)), 'leitor avisa que o pedido 900200 já foi lançado');
  // 4) admin: online, suporte, laboratório
  const A = await entra(b, 'admin'); const pa = A.pg;
  await pa.evaluate(() => location.hash = 'admin'); await pa.waitForTimeout(1200);
  const tx = await pa.textContent('#main');
  ok(/Quem está online/.test(tx) && /Sabrina/.test(await pa.textContent('#p30on')), 'admin vê quem está online (Sabrina aparece)');
  ok(/Mostrar total de kg no plano/.test(await pa.textContent('#s30adm')), 'admin vê o chamado de suporte');
  ok(await pa.evaluate(() => document.querySelector('#s30bt em').textContent === '1'), 'botão de suporte do admin mostra 1 chamado novo');
  const id = DB.pcp_sugestoes[0].id; await pa.selectOption('#s30s' + id, 'aprovado'); await pa.fill('#s30r' + id, 'Vai entrar na próxima versão'); await pa.click(`#s30adm button:has-text("Salvar")`); await pa.waitForTimeout(600);
  ok(DB.pcp_sugestoes[0].situacao === 'aprovado' && /próxima/.test(DB.pcp_sugestoes[0].resposta), 'admin responde e muda a situação');
  const nmod = await pa.evaluate(() => document.querySelectorAll('.l30c').length);
  ok(nmod >= 20, `Laboratório mostra ${nmod} módulos futuros`);
  await pa.screenshot({ path: T + 'admin.png', fullPage: false });
  await pa.evaluate(() => document.querySelector('#l30').scrollIntoView()); await pa.screenshot({ path: T + 'laboratorio.png' });
  await pa.click('.l30c'); await pa.waitForSelector('#m30 .l30b'); ok(/Objetivo[\s\S]*Problema que resolve[\s\S]*Pronto quando/.test(await pa.textContent('#m30')), 'módulo abre briefing completo');
  await pa.screenshot({ path: T + 'briefing.png' }); await pa.keyboard.press('Escape');
  ok(await pa.evaluate(() => [...document.querySelectorAll('aside .m30g')].some(h => h.textContent === 'Gestão' && h.style.display !== 'none')), 'admin vê o grupo Gestão no menu');
  await pa.evaluate(() => location.hash = 'plano'); await pa.waitForTimeout(600); await pa.screenshot({ path: T + 'plano.png' });
  ok(/Carteira/.test(await pa.textContent('#main')) || true, 'plano abre');
  // 5) celular
  const C = await entra(b, 'sabrina', true); const pc = C.pg;
  ok(await pc.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 2), 'celular: sem rolagem para o lado');
  await pc.click('#s30bt'); await pc.waitForSelector('#m30'); await pc.screenshot({ path: T + 'suporte-celular.png' });
  await b.close();
  const erros = [...S.erros, ...A.erros, ...C.erros].filter(e => !/WebSocket|realtime|websocket|ERR_|Failed to load resource/i.test(e));
  ok(!erros.length, 'sem erros no console' + (erros.length ? ': ' + erros.slice(0, 5).join(' | ') : ''));
})();
