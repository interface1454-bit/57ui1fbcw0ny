// Teste do leitor de pedidos de compra (tools/vpdf/leitor.js) com 7 layouts fictícios + PDFs reais opcionais.
// uso: python3 tools/vpdf/gera_exemplos.py /tmp/ex && node tools/testpdf_leitor.mjs /tmp/ex [pedido_real.pdf ...]
import fs from 'fs'; import path from 'path'; import { fileURLToPath } from 'url';
const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const L = await import(raiz + '/vendor/pdfjs/pdf.min.mjs'); L.GlobalWorkerOptions.workerSrc = raiz + '/vendor/pdfjs/pdf.worker.min.mjs';
const html = fs.readFileSync(raiz + '/index.html', 'utf8').split('\n'), pega = re => html.find(l => re.test(l));
const a = html.findIndex(l => l.startsWith('async function pdfLinhas')), b = html.findIndex(l => l.startsWith('/* ===== Leitor de pedido de compra'));
const code = [/^const norm=/, /^const dBR=/, /^const nBR=/, /^const brl=/, /^const tCase=/].map(pega).join('\n') + '\n' + html.slice(a, b).join('\n').replace('const L=await pdfLib(),', 'const ') + '\n' + fs.readFileSync(raiz + '/tools/vpdf/leitor.js', 'utf8');
const { pdfLinhas, lerPedido } = new Function('L', code + '\nreturn {pdfLinhas,lerPedido};')(L);
const ESP = {
  s1_frigosul: { num: 'OC-4521', emi: '2026-12-05', comp: 'João Silva', prev: '2026-12-15', itens: [[1250.5, 15.9, 'KG'], [2000, 9.45, 'KG']] },
  s2_import: { num: '77812', emi: '2026-12-03', comp: 'Maria Souza', forn: 'ACME SPICES INC', prev: '2026-12-20', itens: [[1000, 12.5, 'KG']] },
  s3_sotot: { num: '3321', forn: 'TEMPEROS BOM GOSTO LTDA', prev: '2026-12-18', itens: [[1500, 2.1, 'SC']] },
  s4_grudado: { num: '012700', comp: 'Ana', forn: 'FRIGO NORTE ALIMENTOS LTDA', prev: '2026-12-18', itens: [[4500, 32.5, 'KG']] },
  s5_rs: { num: '2026/0458', comp: 'Fernanda Lima', forn: 'EMBALAGENS PAULISTA S/A', prev: '2026-12-22', itens: [[120, 85, 'CX'], [60, 42.3, 'UN']] },
  s6_sempreco: { num: '012800', emi: '', forn: 'CARNES VALE LTDA', itens: [[9000, 37, 'KG']] },
  s8_duaspag: { num: '5590', comp: 'Pedro', itens: [[500, 0.455, 'KG'], [25, 38.2, 'KG'], [100, 61.9, 'KG']] },
};
let falhas = 0; const ok = (c, m) => { console.log((c ? '✅ ' : '❌ ') + m); if (!c) falhas++ };
const pasta = process.argv[2], reais = process.argv.slice(3);
for (const [n, e] of Object.entries(ESP)) {
  const r = lerPedido(await pdfLinhas(new Uint8Array(fs.readFileSync(path.join(pasta, n + '.pdf')))), n + '.pdf'), dif = [];
  for (const k of ['num', 'emi', 'comp', 'forn', 'prev']) if (k in e && r[k] !== e[k]) dif.push(`${k}=${r[k]} (esperado ${e[k]})`);
  const it = r.itens.map(x => [x.q, x.p, x.un]); if (JSON.stringify(it) !== JSON.stringify(e.itens)) dif.push('itens=' + JSON.stringify(it));
  if (r.notas.some(t => /não bate/.test(t))) dif.push('soma não bate');
  ok(!dif.length, n + (dif.length ? ': ' + dif.join('; ') : ''));
}
for (const f of reais) { const r = lerPedido(await pdfLinhas(new Uint8Array(fs.readFileSync(f))), path.basename(f));
  const soma = r.itens.reduce((s, x) => s + x.q * x.p, 0); ok(!r.notas.some(t => /não bate/.test(t)) && soma > 0, `${path.basename(f)}: nº ${r.num}, ${r.forn}, ${r.itens.map(x => x.q + ' ' + x.un + ' × ' + x.p).join(' + ')} = ${soma}`) }
process.exitCode = falhas ? 1 : 0;
