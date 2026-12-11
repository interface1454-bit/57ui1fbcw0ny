// Teste da 2.2 (apontamento pelo celular e OEE) com um Supabase simulado (o host real é bloqueado daqui).
const { chromium, devices } = require('playwright');
const BASE_URL = 'http://127.0.0.1:8765/versoes/2.2/index.html';
const SB = 'https://hguergtcflbezdidvwyl.supabase.co';
const J = JSON.stringify, cl = o => o == null ? o : JSON.parse(J(o));
const ehObj = o => o !== null && typeof o === 'object' && !Array.isArray(o);
function mesclar(b, m, a, cam = '', conf = []) {
  if (J(m) === J(b)) return a; if (J(a) === J(b) || J(a) === J(m)) return m;
  if (ehObj(b) && ehObj(m) && ehObj(a)) { const r = { ...a }; new Set([...Object.keys(b), ...Object.keys(m), ...Object.keys(a)]).forEach(k => { const v = mesclar(b[k], m[k], a[k], cam ? cam + '.' + k : k, conf); if (v === undefined) delete r[k]; else r[k] = v }); return r }
  conf.push(cam || '(registro)'); return m;
}
const USERS = {
  sabrina: { id: 'u-sab', usuario: 'sabrina', nome_completo: 'Sabrina', setor: 'pcp', ativo: true, telas: ['painel', 'plano', 'formulario', 'calculo', 'ordens', 'produtos', 'apontamento', 'materiais', 'pedidos', 'areas', 'relatorios'] },
  admin: { id: 'u-adm', usuario: 'admin', nome_completo: 'Admin', setor: 'admin', ativo: true, telas: [] },
  operador: { id: 'u-op', usuario: 'operador', nome_completo: 'Operador', setor: 'producao', ativo: true, telas: ['painel', 'apontamento'] },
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

const T = '/home/user/testes22/';
(async () => {
  require('fs').mkdirSync(T, { recursive: true });
  const browser = await chromium.launch();
  const C = await entra(browser, 'operador', true);
  const pg = C.pg;
  await pg.evaluate(() => { location.hash = 'apontamento' }); await pg.waitForTimeout(600);
  ok(await pg.evaluate(() => typeof oeeCalc === 'function' && document.querySelectorAll('.a22op').length === 1), 'tela de apontamento mostra a OP liberada de Aves');
  await pg.screenshot({ path: T + 'apont-celular.png' });
  await pg.fill('#a22kg', '100'); await pg.fill('#a22rf', '5');
  ok(await pg.isVisible('#a22rm'), 'motivo do refugo aparece quando há refugo');
  await pg.click('text=Registrar produção'); await pg.waitForTimeout(400);
  ok(!LOG.some(l => l[2] === 'pcp_apontar_oee'), 'sem motivo do refugo não envia');
  await pg.click('#a22rm button[data-m="Peso fora do padrão"]');
  await pg.waitForTimeout(600); await pg.screenshot({ path: T + 'apont-refugo.png' });
  await pg.click('text=Registrar produção'); await pg.waitForTimeout(800);
  const d = DB.ordens_producao.find(r => r.id === 'OP-2302').dados, ap = DB.apontamentos[0];
  ok(d.pr === 100 && d.rf === 5 && ap && ap.motivo_refugo === 'Peso fora do padrão', `apontamento gravado com motivo (pr ${d.pr}, refugo ${d.rf}, motivo ${ap && ap.motivo_refugo})`);
  await pg.click('.a22tab button:has-text("Parada")'); await pg.waitForTimeout(300);
  ok(!(await pg.$('text=Velho desativado')), 'motivo desativado não aparece');
  await pg.click('text=Iniciar parada'); await pg.waitForTimeout(300);
  ok(!LOG.some(l => l[2] === 'pcp_parada_registrar'), 'sem motivo da parada não envia');
  await pg.click('.a22mg button[data-m="Quebra de equipamento"]'); await pg.click('text=Iniciar parada'); await pg.waitForTimeout(800);
  ok(DB.paradas.length === 1 && DB.paradas[0].dados.aberta, 'parada aberta gravada no banco');
  ok(await pg.isVisible('.a22ab'), 'aviso de parada aberta com cronômetro');
  const c1 = await pg.textContent('.a22cron'); await pg.waitForTimeout(1500); const c2 = await pg.textContent('.a22cron');
  ok(c1 !== c2, `cronômetro anda (${c1} → ${c2})`);
  await pg.waitForTimeout(800); ok(DB.recados.some(r => r.area === 'Manutenção'), 'chamado automático para a Manutenção');
  await pg.screenshot({ path: T + 'parada-aberta.png' });
  await pg.click('text=Encerrar parada'); await pg.waitForTimeout(800);
  ok(!DB.paradas[0].dados.aberta && DB.paradas[0].dados.min >= 1, `parada encerrada (${DB.paradas[0].dados.min} min)`);
  await pg.click('.a22mg button[data-m="Troca de produto"]'); await pg.click('text=Já terminou'); await pg.waitForTimeout(200);
  await pg.click('.a22mg button[data-m="Troca de produto"]');
  await pg.fill('#a22pi', '08:00'); await pg.fill('#a22pf', '08:30'); await pg.click('text=Registrar parada'); await pg.waitForTimeout(800);
  ok(DB.paradas.length === 2 && DB.paradas[1].dados.min === 30 && !DB.paradas[1].dados.aberta, `parada passada com 30 min (${DB.paradas[1] && DB.paradas[1].dados.min})`);
  ok(!(await pg.$('.a22cad')), 'operador não vê os cadastros');
  await pg.screenshot({ path: T + 'apont-hoje.png', fullPage: true });
  // conta do OEE
  const oe = await pg.evaluate(() => {
    let t = addD(hoje(), -1); while (!diaProd(t)) t = addD(t, -1);
    paradas.push(migraDia({ id: 'x1', s: 'Bovinos', dt: t, min: 60, mot: 'Quebra de equipamento', plan: false }), migraDia({ id: 'x2', s: 'Bovinos', dt: t, min: 30, mot: 'Manutenção preventiva programada', plan: true }));
    OPs.push(migraDia({ id: 'OP-9', sku: OPs[0].sku, s: 'Bovinos', dt: t, qtd: 10000, pr: 0, rf: 0, st: 'Em produção' }));
    CAP.Bovinos = { kg: 6000, t: 2 };
    return { t, ...oeeCalc(['Bovinos'], t, t) } });
  // à mão: turnos 960; planejado 960-30=930; operando 930-60=870; capacidade 6000/480=12,5 kg/min → 10.875 kg
  ok(Math.abs(oe.Tp - 930) < .01 && Math.abs(oe.To - 870) < .01 && Math.abs(oe.ideal - 10875) < .01 && oe.P === 0, `OEE sem produção: tempos certos (${oe.Tp}, ${oe.To}, ${oe.ideal})`);
  const oe3 = await pg.evaluate(t => { OPs.find(o => o.id === 'OP-9').pr = 9000; OPs.find(o => o.id === 'OP-9').rf = 200; return oeeCalc(['Bovinos'], t, t) }, oe.t);
  const esp = (870 / 930) * (9200 / 10875) * (9000 / 9200);
  ok(Math.abs(oe3.oee - esp) < 1e-9, `OEE bate com a conta à mão: ${(oe3.oee * 100).toFixed(2)}% (esperado ${(esp * 100).toFixed(2)}%)`);
  await browser.close().catch(() => {});
  // PCP no computador: painel, relatórios e cadastros
  const b2 = await chromium.launch(); const A = await entra(b2, 'sabrina');
  await A.pg.evaluate(() => { M.ave.est = 21000; frm.rec.mix = 9.5; render() }); await A.pg.waitForTimeout(1500);
  { const n0 = LOG.length; await A.pg.evaluate(() => { window.__r = 0; const r = window.render; window.render = function () { window.__r++; return r.apply(this, arguments) } }); await A.pg.waitForTimeout(4000);
    const n = LOG.length - n0, r = await A.pg.evaluate(() => window.__r);
    if (n) console.log(J(LOG.slice(n0, n0 + 2))); ok(n === 0 && r === 0, `tela parada não fica salvando nem redesenhando (${n} chamadas, ${r} redesenhos em 4 s)`) }
  await A.pg.evaluate(() => { location.hash = 'painel' }); await A.pg.waitForTimeout(800);
  const ptxt = await A.pg.textContent('#main');
  ok(!/simplificado/.test(ptxt) && /OEE da semana por componente/.test(ptxt) && /Maiores motivos de parada/.test(ptxt) && /Peso fora do padrão/.test(ptxt), 'painel com OEE real e Pareto');
  await A.pg.screenshot({ path: T + 'painel.png', fullPage: true });
  await A.pg.evaluate(() => { rep = 'oee'; location.hash = 'relatorios' }); await A.pg.waitForTimeout(600);
  ok(/Disponibilidade/.test(await A.pg.textContent('#main')) && /Tempo operando/.test(await A.pg.evaluate(() => window._csv)), 'relatório de OEE por setor e dia');
  await A.pg.screenshot({ path: T + 'rel-oee.png', fullPage: true });
  await A.pg.evaluate(() => { rep = 'pareto'; PRF22('parada'); render() }); await A.pg.waitForTimeout(400);
  ok(await A.pg.$('.p22') !== null && /Quebra de equipamento/.test(await A.pg.evaluate(() => window._csv)), 'relatório de Pareto');
  await A.pg.screenshot({ path: T + 'rel-pareto.png', fullPage: true });
  await A.pg.evaluate(() => { rep = 'par'; render() }); await A.pg.waitForTimeout(300);
  ok(/Início/.test(await A.pg.evaluate(() => window._csv)), 'relatório de paradas com início e fim');
  await A.pg.evaluate(() => { rep = 'prod'; render() }); await A.pg.waitForTimeout(300);
  ok(/Produção por OP/.test(await A.pg.textContent('#main')) && (await A.pg.$$('select option[value="pareto"]')).length === 1, 'relatórios antigos continuam, com as opções novas');
  await A.pg.evaluate(() => { location.hash = 'apontamento' }); await A.pg.waitForTimeout(500);
  ok(!!(await A.pg.$('.a22cad')), 'PCP vê os cadastros de motivos e turnos');
  await A.pg.click('.a22cad summary'); await A.pg.fill('#a22mn', 'Falta de embalagem'); await A.pg.click('text=Incluir'); await A.pg.waitForTimeout(600);
  ok(DB.pcp_motivos.some(m => m.nome === 'Falta de embalagem' && m.tipo === 'parada'), 'PCP incluiu motivo novo');
  await A.pg.check('#a22t_a_0_3'); await A.pg.click('tr:has(#a22t_a_0_3) button'); await A.pg.waitForTimeout(600);
  ok(DB.pcp_turnos.find(t => t.setor === 'Aves' && t.turno === 3).ativo && DB.pcp_capacidade.find(c => c.setor === 'Aves').turnos === 3, 'PCP ativou o 3º turno de Aves (capacidade acompanha)');
  await A.pg.screenshot({ path: T + 'cadastros.png', fullPage: true });
  const erros = [...C.erros, ...A.erros].filter(e => !/WebSocket|realtime|websocket|ERR_|Failed to load resource/i.test(e));
  ok(!erros.length, 'sem erros no console' + (erros.length ? ': ' + erros.slice(0, 5).join(' | ') : ''));
  await b2.close();
})();
