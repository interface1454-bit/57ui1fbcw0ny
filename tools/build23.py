#!/usr/bin/env python3
"""Gera a versão 2.3 (Projeto 4: estoque real e rastreabilidade de lotes) a partir do index.html da 2.2.
uso: build23.py <index_2.2.html> <saida.html> teste|oficial|pasta  (pasta = oficial para versoes/2.3)
O auth_guard.js da 2.3 também ganha a tela 'estoque': gere com build23.py --guard <auth_guard 2.2> <saida>."""
import sys, os
aqui = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'v23')
def troca(s, velho, novo, n=1):
    c = s.count(velho)
    if c != n: sys.exit(f'esperava {n} ocorrência(s), achei {c}: {velho[:80]!r}')
    return s.replace(velho, novo)
if sys.argv[1] == '--guard':
    g = open(sys.argv[2], encoding='utf-8').read()
    g = troca(g, "'apontamento', 'materiais', 'pedidos', 'areas', 'relatorios'];", "'apontamento', 'materiais', 'estoque', 'pedidos', 'areas', 'relatorios'];")
    g = troca(g, "telas: ['painel', 'materiais', 'pedidos', 'areas', 'relatorios'] },", "telas: ['painel', 'materiais', 'estoque', 'pedidos', 'areas', 'relatorios'] },")
    g = troca(g, "telas: ['painel', 'ordens', 'formulario', 'apontamento', 'areas'] }", "telas: ['painel', 'ordens', 'formulario', 'apontamento', 'estoque', 'areas'] }")
    g = troca(g, "ped: ['pcp', 'compras'], foto: ['pcp', 'qualidade']", "ped: ['pcp', 'compras'], foto: ['pcp', 'qualidade'], est: ['pcp', 'compras', 'producao']")
    g = troca(g, "calendario: 'o calendário',", "est: 'o estoque e os lotes', calendario: 'o calendário',")
    open(sys.argv[3], 'w', encoding='utf-8').write(g)
    sys.exit(0)
src, out, modo = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(src, encoding='utf-8').read()
css = open(os.path.join(aqui, 'v23.css'), encoding='utf-8').read()
js = open(os.path.join(aqui, 'v23.js'), encoding='utf-8').read()
s = troca(s, '</style>\n</head>', css + '</style>\n</head>')
s = troca(s, '</script>\n</body>', '</script>\n' + js + '</body>')
ico = ('<svg class="v2i" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
       'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l9-5 9 5v11H3z"/><path d="M7 20v-6h10v6M7 17h10"/></svg>')
s = troca(s, '<a href="#materiais" data-v="materiais">Matéria-prima (MRP)</a>\n',
          '<a href="#materiais" data-v="materiais">Matéria-prima (MRP)</a>\n<a href="#estoque" data-v="estoque" data-t="Estoque e lotes">' + ico + 'Estoque e lotes</a>\n')
s = troca(s, "const ALL=['painel','plano','ordens','formulario','calculo','produtos','fotos','apontamento','materiais',",
          "const ALL=['painel','plano','ordens','formulario','calculo','produtos','fotos','apontamento','materiais','estoque',")
if modo == 'teste':
    s = troca(s, '<small>PCP · Palacios Brasil</small>', '<small>PCP · <span style="background:#ffc21a;color:#5a3a00;padding:0 6px;border-radius:5px;font-weight:700">teste 2.3</span></small>')
if modo in ('teste', 'pasta'):
    s = s.replace('src="vendor/', 'src="../../vendor/').replace("'vendor/", "'../../vendor/").replace('url(img/login/', 'url(../../img/login/')
if modo == 'teste':
    s = troca(s, 'const VER_TESTE=false;', 'const VER_TESTE=true;')
open(out, 'w', encoding='utf-8').write(s)
