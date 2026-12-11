// Teste da 1.9 com um Supabase simulado (o host real é bloqueado daqui).
// Dois navegadores (Sabrina/PCP e Admin) usando o mesmo "banco" em memória.
const { chromium } = require('playwright');
const BASE_URL = 'http://127.0.0.1:8765/versoes/1.9/index.html';
const SB = 'https://hguergtcflbezdidvwyl.supabase.co';
const J = JSON.stringify, cl = o => o == null ? o : JSON.parse(J(o));
const ehObj = o => o !== null && typeof o === 'object' && !Array.isArray(o);
function mesclar(b, m, a, cam = '', conf = []) {
  if (J(m) === J(b)) return a; if (J(a) === J(b) || J(a) === J(m)) return m;
  if (ehObj(b) && ehObj(m) && ehObj(a)) { const r = { ...a }; new Set([...Object.keys(b), ...Object.keys(m), ...Object.keys(a)]).forEach(k => { const v = mesclar(b[k], m[k], a[k], cam ? cam + '.' + k : k, conf); if (v === undefined) delete r[k]; else r[k] = v }); return r }
  conf.push(cam || '(registro)'); return m;
}
const USERS = {
  sabrina: { id: 'u-sab', usuario: 'sabrina', nome_completo: 'Sabrina', setor: 'pcp', ativo: true, telas: ['painel', 'plano', 'formulario', 'calculo', 'ordens', 'produtos', 'apontamento', 'materiais', 'pedidos', 'areas'] },
  admin: { id: 'u-adm', usuario: 'admin', nome_completo: 'Admin', setor: 'admin', ativo: true, telas: [] },
  operador: { id: 'u-op', usuario: 'operador', nome_completo: 'Operador', setor: 'producao', ativo: true, telas: ['painel', 'apontamento'] },
};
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
  pcp_calendario: [], pcp_capacidade: [], pcp_versao: [{ id: 1, versao: 'auto' }],
};
Object.values(DB).forEach(t => t.forEach(r => { r.seq = seq++; r.criado_em = now() }));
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
function rpc(fn, a, u) {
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
    row.dados = v; return [200, { id: nid, dados: v, conflitos: conf, renumerada: false }];
  }
  if (fn === 'pcp_apontar') {
    if (!['admin', 'pcp', 'producao'].includes(u.setor) || (u.setor !== 'admin' && !u.telas.includes('apontamento'))) return [403, { code: '42501', message: 'Seu setor ou suas telas liberadas não permitem apontar produção' }];
    const row = DB.ordens_producao.find(r => r.id === a.p_op); const d = row.dados; d.pr += a.p_kg; d.rf += a.p_refugo; d.st = d.pr >= d.qtd ? 'Concluída' : 'Em produção';
    HIST.push([u.nome_completo, a.p_op, 'apontamento', a.p_kg]); return [200, d];
  }
  if (fn === 'pcp_estado_mesclar') { const row = DB.pcp_estado.find(r => r.chave === a.p_chave); const conf = []; row.dados = mesclar(a.base, a.novo, row.dados, '', conf); return [200, { dados: row.dados, conflitos: conf }] }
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
    if (req.method() === 'POST') { let b = JSON.parse(req.postData()); b = Array.isArray(b) ? b : [b]; LOG.push([u && u.usuario, 'insert', t, b]); b.forEach(r => { const i = DB[t].findIndex(x => (x.id || x.chave) === (r.id || r.chave)); if (i >= 0) Object.assign(DB[t][i], r); else DB[t].push({ ...r, seq: seq++ }) }); return res(201, b) }
    if (req.method() === 'PATCH') return res(200, []);
  }
  if (p.startsWith('/storage/')) return res(200, []);
  return res(404, {});
}
async function entra(browser, u) {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.route(SB + '/**', rota);
  await ctx.routeWebSocket(/supabase\.co/, ws => { });
  const pg = await ctx.newPage(); const erros = [];
  pg.on('pageerror', e => erros.push(e.message)); pg.on('console', m => { if (m.type() === 'error') erros.push(m.text()) });
  await pg.goto(BASE_URL); await pg.fill('#lu', u); await pg.fill('#ls', 'senha123'); await pg.keyboard.press('Enter');
  await pg.waitForFunction(() => { try { return !!me } catch (e) { return false } }, null, { timeout: 15000 }).catch(async e => { console.log('login falhou', erros, await pg.textContent('#le').catch(()=>'')); throw e }); await pg.waitForTimeout(800);
  return { pg, erros };
}
const ok = (c, m) => { console.log((c ? '✅ ' : '❌ ') + m); if (!c) process.exitCode = 1 };
(async () => {
  const browser = await chromium.launch();
  const A = await entra(browser, 'sabrina'), B = await entra(browser, 'admin');
  ok(await A.pg.evaluate(() => OPs.length) === 2, 'Sabrina carregou 2 OPs das tabelas novas');
  ok(await A.pg.evaluate(() => PED[0].rec.length === 1 && PED[0].rec[0].id === 'r1'), 'pedido com recebimento carregado');
  ok(await A.pg.evaluate(() => feed[0].t === 'recado antigo'), 'recados carregados');
  // dois usuários editando a mesma OP ao mesmo tempo, campos diferentes
  await A.pg.evaluate(() => { OPs.find(o => o.id === 'OP-2301').qtd = 9000; nuvemSing() });
  await B.pg.evaluate(() => { OPs.find(o => o.id === 'OP-2301').st = 'Liberada'; nuvemSing() });
  await A.pg.waitForTimeout(1500);
  const d = DB.ordens_producao.find(r => r.id === 'OP-2301').dados;
  ok(d.qtd === 9000 && d.st === 'Liberada', `as duas mudanças ficaram no banco (qtd ${d.qtd}, status ${d.st})`);
  const envs = LOG.filter(l => l[2] === 'pcp_salvar');
  ok(envs.length === 2 && envs.every(e => e[3].base && e[3].base.qtd === 8922), 'cada tela mandou só a OP alterada, com a base que tinha visto');
  // recarrega B a partir do banco para pegar a mudança da A (o "ao vivo" não roda aqui)
  await B.pg.evaluate(() => nuvemRecarrega()); await B.pg.waitForTimeout(500);
  ok(await B.pg.evaluate(() => OPs.find(o => o.id === 'OP-2301').qtd) === 9000, 'admin vê a mudança da Sabrina depois de recarregar');
  // apontamento soma no servidor
  await A.pg.evaluate(() => { location.hash = 'apontamento' }); await A.pg.waitForTimeout(400);
  await A.pg.selectOption('#aO', 'OP-2302'); await A.pg.fill('#aP', '100'); await A.pg.fill('#aR', '2');
  await A.pg.evaluate(() => apont()); await A.pg.waitForTimeout(400);
  await A.pg.fill('#aP', '50'); await A.pg.fill('#aR', '1'); await A.pg.evaluate(() => apont()); await A.pg.waitForTimeout(1200);
  const d2 = DB.ordens_producao.find(r => r.id === 'OP-2302').dados;
  ok(d2.pr === 150 && d2.rf === 3, `apontamentos somaram no servidor (pr ${d2.pr}, refugo ${d2.rf})`);
  ok(!LOG.some(l => l[2] === 'pcp_salvar' && l[3].p_id === 'OP-2302'), 'apontamento não regravou a OP inteira');
  ok(DB.diario_producao.length === 2, `linhas do diário gravadas (${DB.diario_producao.length})`);
  // parada e recado novos
  await A.pg.evaluate(() => { paradas.push(migraDia({ s: 'Aves', min: 10, mot: 'Troca de produto', dt: hoje() })); feed.unshift({ a: 'Compras', t: 'recado novo', h: now() }); render() });
  await A.pg.waitForTimeout(1200);
  ok(DB.paradas.length === 1 && DB.paradas[0].dados.id === DB.paradas[0].id, 'parada gravada como linha própria');
  ok(DB.recados.some(r => r.texto === 'recado novo'), 'recado gravado como linha própria');
  // recebimento novo e removido
  await A.pg.evaluate(() => { PED[0].rec.push({ d: '2026-12-08', i: 0, q: 200, p: 10.5, nf: '2' }); salvarPed() }); await A.pg.waitForTimeout(1200);
  ok(DB.recebimentos.filter(r => !r.deleted_at).length === 2, 'recebimento novo gravado');
  await A.pg.evaluate(() => { tirarRec('p1', 0) }); await A.pg.waitForTimeout(1200);
  ok(DB.recebimentos.find(r => r.id === 'r1').deleted_at, 'recebimento apagado foi para a lixeira');
  // formulário (bloco em pcp_estado) junta campo a campo
  await A.pg.evaluate(() => { frm.rec.mix = 10; nuvemSing() }); await A.pg.waitForTimeout(1000);
  ok(DB.pcp_estado.find(r => r.chave === 'frm').dados.rec.mix === 10, 'formulário salvo pelo pcp_estado_mesclar');
  // produção não consegue editar OP
  const C = await entra(browser, 'operador');
  await C.pg.evaluate(() => { OPs[0].qtd = 1; nuvemSing() }); await C.pg.waitForTimeout(1000);
  ok(!LOG.some(l => l[0] === 'operador' && l[2] === 'pcp_salvar'), 'operador da produção não tenta gravar OP');
  // histórico
  await A.pg.evaluate(() => { location.hash = 'ordens' }); await A.pg.waitForTimeout(500);
  await A.pg.click('button[onclick="histOP(\'OP-2301\')"]'); await A.pg.waitForSelector('.hist table');
  const ht = await A.pg.textContent('.hist');
  ok(/Sabrina/.test(ht) && /Admin/.test(ht) && /Acabado/.test(ht) && /Status/.test(ht), 'histórico da OP mostra quem mudou cada campo');
  await A.pg.screenshot({ path: '/home/user/testes/hist.png' });
  await A.pg.click('.hist-x');
  // admin: cópias de segurança e TELAS sem "Alt+1"
  await B.pg.evaluate(() => { location.hash = 'admin' }); await B.pg.waitForTimeout(1500);
  const at = await B.pg.textContent('#main');
  ok(/Cópias de segurança/.test(at) && /Fazer cópia agora/.test(at), 'aba Admin mostra as cópias de segurança');
  ok(!/Alt\+\d/.test(await B.pg.evaluate(() => TELAS().map(t => t[1]).join(','))), 'nomes das telas sem "Alt+1"');
  await B.pg.screenshot({ path: '/home/user/testes/admin.png', fullPage: false });
  const bk = await B.pg.$('text=Cópias de segurança'); if (bk) await bk.scrollIntoViewIfNeeded(); await B.pg.screenshot({ path: '/home/user/testes/admin-bk.png' });
  const erros = [...A.erros, ...B.erros, ...C.erros].filter(e => !/WebSocket|realtime|websocket|ERR_|Failed to load resource/i.test(e));
  ok(!erros.length, 'sem erros no console' + (erros.length ? ': ' + erros.slice(0, 5).join(' | ') : ''));
  await browser.close();
})();
