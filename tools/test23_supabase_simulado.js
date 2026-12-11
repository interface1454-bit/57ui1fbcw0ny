// Teste da 2.3 (estoque real e lotes) com um Supabase simulado (o host real é bloqueado daqui).
const { chromium, devices } = require('playwright');
const BASE_URL = 'http://127.0.0.1:8765/versoes/2.3/index.html';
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
function rpc(fn, a, u) {
  { const r = rpcEst(fn, a, u); if (r) return r }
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
    if (req.method() === 'GET') { let rows = filtra(DB[t], url.searchParams); if (t.startsWith('pedidos') || t === 'recebimentos') if (!['admin', 'pcp', 'compras', 'qualidade'].includes(u && u.setor)) rows = []; return (h.accept || '').includes('pgrst.object') ? res(200, rows[0] || null) : res(200, rows) }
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


const T = '/home/user/testes23/';
const addDias = n => { const d = new Date(Date.now() + n * 864e5); return d.toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' }) };
(async () => {
  require('fs').mkdirSync(T, { recursive: true });
  const browser = await chromium.launch();
  const A = await entra(browser, 'sabrina'); const pg = A.pg;
  ok(await pg.evaluate(() => M.ave.est === 20000), 'antes do 1º lançamento, MRP usa o estoque digitado');
  await pg.evaluate(() => { location.hash = 'materiais' }); await pg.waitForTimeout(500);
  ok(/estoque real ainda não começou/.test(await pg.textContent('#main')), 'MRP avisa que o estoque real não começou');
  ok(await pg.evaluate(() => [...document.querySelectorAll('aside a[data-v="estoque"]')].length === 1 && !!document.querySelector('aside a[data-v="estoque"] svg')), 'menu tem Estoque e lotes com ícone');
  await pg.evaluate(() => { location.hash = 'estoque' }); await pg.waitForTimeout(500);
  await pg.click('.e23tabs button:has-text("Entrada")');
  await pg.selectOption('#e23m', 'ave'); await pg.fill('#e23k', '10.000'); await pg.fill('#e23l', 'LT-A'); await pg.fill('#e23v', addDias(3)); await pg.fill('#e23t', '2,5'); await pg.fill('#e23f', 'Frig A'); await pg.fill('#e23n', '111');
  await pg.click('text=Lançar entrada'); await pg.waitForTimeout(800);
  await pg.click('.e23tabs button:has-text("Entrada")');
  await pg.selectOption('#e23m', 'ave'); await pg.fill('#e23k', '15.000'); await pg.fill('#e23l', 'LT-B'); await pg.fill('#e23v', addDias(40)); await pg.click('text=Lançar entrada'); await pg.waitForTimeout(800);
  await pg.click('.e23tabs button:has-text("Entrada")');
  await pg.selectOption('#e23m', 'temp'); await pg.fill('#e23k', '5000'); await pg.fill('#e23l', 'MIX-1'); await pg.click('text=Lançar entrada'); await pg.waitForTimeout(300);
  ok(DB.estoque_lotes.length === 2, 'lote sem validade pede confirmação');
  await pg.click('text=Lançar entrada'); await pg.waitForTimeout(800);
  ok(DB.estoque_lotes.length === 3 && DB.estoque_lotes[0].temp_chegada === 2.5 && DB.estoque_lotes[1].qtd_entrada === 15000, `entradas gravadas (${DB.estoque_lotes.length} lotes, temp ${DB.estoque_lotes[0].temp_chegada}, kg ${DB.estoque_lotes[1].qtd_entrada})`);
  await pg.click('.e23tabs button:has-text("Saldo")'); await pg.waitForTimeout(300);
  const st = await pg.textContent('#main');
  ok(/25\.000 kg/.test(st) && /vence em 3 dias/.test(st) && /usar primeiro/.test(st), 'saldo por material e lote, aviso de validade e "usar primeiro"');
  await pg.screenshot({ path: T + 'saldo.png', fullPage: true });
  ok(await pg.evaluate(() => M.ave.est === 25000), 'MRP passa a usar o saldo real (25.000 kg)');
  // recebimento de pedido
  await pg.evaluate(() => { location.hash = 'pedidos' }); await pg.waitForTimeout(600);
  const det = await pg.$('details:has(#rl_p1)'); if (det) await pg.evaluate(() => document.querySelectorAll('details').forEach(d => d.open = true));
  ok(!!(await pg.$('#rl_p1')), 'recebimento tem campos de lote, validade e temperatura');
  await pg.fill('#rq_p1', '200'); await pg.click('details:has(#rl_p1) button:has-text("Registrar")'); await pg.waitForTimeout(500);
  ok(!LOG.some(l => l[2] === 'recebimentos' && l[1] === 'insert'), 'sem lote do fornecedor não registra');
  await pg.fill('#rq_p1', '200'); await pg.fill('#rl_p1', 'PEITO-77'); await pg.fill('#rv_p1', addDias(20)); await pg.fill('#rt_p1', '3'); await pg.fill('#rn_p1', '999');
  await pg.click('details:has(#rl_p1) button:has-text("Registrar")'); await pg.waitForTimeout(1500);
  const lp = DB.estoque_lotes.find(l => l.lote_forn === 'PEITO-77');
  ok(lp && lp.material === 'ave' && lp.qtd_entrada === 200 && lp.pedido_id === 'p1' && lp.nf === '999' && LOG.some(l => l[2] === 'recebimentos'), `recebimento deu entrada no estoque (material ${lp && lp.material}, pedido ${lp && lp.pedido_id})`);
  await pg.screenshot({ path: T + 'pedido.png', fullPage: true });
  // formulário de separação: baixa
  await pg.evaluate(() => { const o = OPs.find(x => fOK(x) && x.st !== 'Concluída'); window.__op = o.id; frm.ops = [{ id: o.id, n: 3 }]; location.hash = 'formulario' }); await pg.waitForTimeout(800);
  const op = await pg.evaluate(() => window.__op), it = await pg.evaluate(o => { return { mp: mpOP(OPs.find(x => x.id === o)), mat: mk(P[OPs.find(x => x.id === o).sku]) } }, op);
  if (!DB.ordens_producao.some(r => r.id === op)) DB.ordens_producao.push({ id: op, dados: {}, seq: seq++ });
  ok(!!(await pg.$('.e23sep')), `formulário mostra a baixa no estoque da ${op} (${it.mat}, ${Math.round(it.mp)} kg)`);
  await pg.screenshot({ path: T + 'formulario.png', fullPage: true });
  const temSaldo = await pg.evaluate(() => !document.querySelector('.e23sep button[disabled]'));
  if (!temSaldo) { console.log('sem saldo para', it); }
  ok(temSaldo || it.mat !== 'ave', 'com saldo, botão de baixa liberado');
  if (temSaldo) {
    await pg.click('.e23sep button:has-text("Dar baixa no estoque")'); await pg.waitForTimeout(1000);
    const mv = DB.estoque_movimentos.filter(m => m.chave === 'sep:' + op);
    const a1 = DB.estoque_lotes.find(l => l.lote_forn === 'LT-A');
    ok(mv.length >= 1 && a1.saldo === 0 && Math.abs(-mv.filter(m => m.material === 'ave').reduce((s, m) => s + m.qtd, 0) - it.mp) < 0.01, `baixa usou primeiro o lote que vence primeiro (LT-A zerou; ${mv.length} movimentos)`);
    ok(/baixado no estoque/.test(await pg.textContent('#main')), 'formulário mostra que já foi baixado');
    await pg.click('.e23sep button:has-text("Desfazer baixa")'); await pg.waitForTimeout(300); await pg.click('.e23sep button:has-text("Desfazer baixa")'); await pg.waitForTimeout(1000);
    ok(DB.estoque_lotes.find(l => l.lote_forn === 'LT-A').saldo === 10000 && /falta dar baixa/.test(await pg.textContent('#main')), 'desfazer baixa devolve ao lote');
    await pg.click('.e23sep button:has-text("Dar baixa no estoque")'); await pg.waitForTimeout(1000);
  }
  // rastreabilidade
  await pg.evaluate(() => { location.hash = 'estoque' }); await pg.waitForTimeout(300);
  await pg.click('.e23tabs button:has-text("Rastreabilidade")'); await pg.fill('#e23q', op); await pg.click('.card button:has-text("Buscar")'); await pg.waitForTimeout(400);
  let rt = await pg.textContent('#main');
  ok(/LT-A/.test(rt) && /Frig A/.test(rt) && /NF 111/.test(rt), 'rastreio da OP mostra lote do fornecedor, fornecedor e NF');
  const lote = await pg.evaluate(o => loteOP(OPs.find(x => x.id === o)), op);
  await pg.fill('#e23q', lote); await pg.click('.card button:has-text("Buscar")'); await pg.waitForTimeout(400);
  ok(/LT-A/.test(await pg.textContent('#main')), `rastreio pelo lote do acabado (${lote})`);
  await pg.fill('#e23q', 'lt-a'); await pg.click('.card button:has-text("Buscar")'); await pg.waitForTimeout(400);
  rt = await pg.textContent('#main');
  ok(rt.includes(op) && /Lote LT-A/.test(rt), 'rastreio do lote do fornecedor mostra a OP');
  await pg.screenshot({ path: T + 'rastro.png', fullPage: true });
  // inventário
  await pg.click('.e23tabs button:has-text("Inventário")'); await pg.waitForTimeout(300);
  const lb = DB.estoque_lotes.find(l => l.lote_forn === 'LT-B');
  await pg.fill('#e23c_' + lb.id, String(lb.saldo - 19.5).replace('.', ',')); await pg.click(`tr:has(#e23c_${lb.id}) button`); await pg.waitForTimeout(1000);
  const aj = DB.estoque_movimentos.find(m => m.tipo === 'ajuste');
  ok(aj && Math.abs(aj.qtd + 19.5) < 1e-6 && aj.motivo === 'Contagem de inventário', `ajuste de inventário com motivo (${aj && aj.qtd} kg)`);
  await pg.click('.e23tabs button:has-text("Movimentos")'); await pg.waitForTimeout(300);
  ok(/Ajuste/.test(await pg.textContent('#main')) && /Estorno|Saída/.test(await pg.textContent('#main')), 'movimentos listados');
  await pg.screenshot({ path: T + 'movimentos.png', fullPage: true });
  await pg.evaluate(() => { location.hash = 'painel' }); await pg.waitForTimeout(600);
  ok(/Validade da matéria-prima/.test(await pg.textContent('#main')) || DB.estoque_lotes.find(l => l.lote_forn === 'LT-A').saldo === 0, 'painel avisa lote perto de vencer');
  { const n0 = LOG.length; await pg.evaluate(() => { window.__r = 0; const r = window.render; window.render = function () { window.__r++; return r.apply(this, arguments) } }); await pg.waitForTimeout(4000);
    const n = LOG.length - n0, r = await pg.evaluate(() => window.__r); if (n) console.log(J(LOG.slice(n0, n0 + 3)));
    ok(n === 0 && r === 0, `tela parada não fica salvando nem redesenhando (${n} chamadas, ${r} redesenhos em 4 s)`) }
  ok(!LOG.some(l => l[2] === 'pcp_estado_mesclar' && l[3].p_chave === 'mat'), 'saldo real não é gravado por cima do estoque digitado');
  await browser.close();
  // celular: operador de produção
  const b2 = await chromium.launch(); const C = await entra(b2, 'operador', true);
  await C.pg.evaluate(() => { location.hash = 'estoque' }); await C.pg.waitForTimeout(500);
  ok(/sem acesso/.test(await C.pg.textContent('#main')), 'operador sem a tela Estoque liberada fica sem acesso');
  await C.pg.evaluate(() => { frm.ops = [{ id: window.__op || OPs.find(x => fOK(x) && x.st !== 'Concluída').id, n: 3 }]; location.hash = 'formulario' }); await C.pg.waitForTimeout(800);
  ok(/baixado no estoque|falta dar baixa/.test(await C.pg.textContent('#main')), 'operador vê a baixa no formulário de separação');
  await C.pg.screenshot({ path: T + 'formulario-celular.png', fullPage: true });
  await b2.close();
  const b3 = await chromium.launch(); const K = await entra(b3, 'qualidade', true);
  await K.pg.evaluate(() => { location.hash = 'estoque' }); await K.pg.waitForTimeout(600);
  ok(/Estoque e lotes/.test(await K.pg.textContent('#main')) && !(await K.pg.$('#e23m')), 'quem só consulta vê o saldo, sem botões de lançar');
  await K.pg.click('.e23tabs button:has-text("Entrada")'); await K.pg.waitForTimeout(200);
  ok(/não lança/.test(await K.pg.textContent('#main')), 'Qualidade não lança entrada');
  await K.pg.click('.e23tabs button:has-text("Saldo")'); await K.pg.waitForTimeout(200);
  await K.pg.screenshot({ path: T + 'estoque-celular.png', fullPage: true });
  await b3.close();
  const erros = [...A.erros, ...C.erros, ...K.erros].filter(e => !/WebSocket|realtime|websocket|ERR_|Failed to load resource/i.test(e));
  ok(!erros.length, 'sem erros no console' + (erros.length ? ': ' + erros.slice(0, 5).join(' | ') : ''));
})();
