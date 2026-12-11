#!/usr/bin/env python3
"""Gera a versão 2.5 (Projeto 6: plano sugerido pela carteira de pedidos) a partir do index.html da 2.4.
uso: build25.py <index_2.4.html> <saida.html> teste|oficial|pasta  (pasta = oficial para versoes/2.5)
O auth_guard.js da 2.5 ganha a tela 'carteira' (PCP, Qualidade e Comercial): build25.py --guard <auth_guard 2.4> <saida>."""
import sys, os
aqui = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'v25')
def troca(s, velho, novo, n=1):
    c = s.count(velho)
    if c != n: sys.exit(f'esperava {n} ocorrência(s), achei {c}: {velho[:80]!r}')
    return s.replace(velho, novo)
if sys.argv[1] == '--guard':
    g = open(sys.argv[2], encoding='utf-8').read()
    g = troca(g, "var TODAS = ['painel', 'plano', 'formulario',", "var TODAS = ['painel', 'plano', 'carteira', 'formulario',")
    g = troca(g, "telas: ['painel', 'plano', 'ordens', 'produtos', 'fotos', 'areas', 'relatorios'] },", "telas: ['painel', 'plano', 'carteira', 'ordens', 'produtos', 'fotos', 'areas', 'relatorios'] },")
    g = troca(g, "est: ['pcp', 'compras', 'producao']", "est: ['pcp', 'compras', 'producao'], cart: ['pcp', 'comercial']")
    g = troca(g, "est: 'o estoque e os lotes', calendario:", "est: 'o estoque e os lotes', cart: 'a carteira de pedidos', calendario:")
    open(sys.argv[3], 'w', encoding='utf-8').write(g)
    sys.exit(0)
src, out, modo = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(src, encoding='utf-8').read()
css = open(os.path.join(aqui, 'v25.css'), encoding='utf-8').read()
js = open(os.path.join(aqui, 'v25.js'), encoding='utf-8').read()
s = troca(s, '</style>\n</head>', css + '</style>\n</head>')
s = troca(s, '</script>\n</body>', '</script>\n' + js + '</body>')
ico = ('<svg class="v2i" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
       'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 4h6l1 2h3v15H5V6h3z"/><path d="M9 11h6M9 15h6M9 4v2h6V4"/></svg>')
s = troca(s, '<a href="#plano" data-v="plano">Plano semanal</a>\n',
          '<a href="#plano" data-v="plano">Plano semanal</a>\n<a href="#carteira" data-v="carteira" data-t="Carteira de pedidos">' + ico + 'Carteira de pedidos</a>\n')
s = troca(s, "const ALL=['painel','plano','ordens',", "const ALL=['painel','plano','carteira','ordens',")
if modo == 'teste':
    s = troca(s, '<small>PCP · Palacios Brasil</small>', '<small>PCP · <span style="background:#ffc21a;color:#5a3a00;padding:0 6px;border-radius:5px;font-weight:700">teste 2.5</span></small>')
if modo in ('teste', 'pasta'):
    s = s.replace('src="vendor/', 'src="../../vendor/').replace("'vendor/", "'../../vendor/").replace('url(img/login/', 'url(../../img/login/')
if modo == 'teste':
    s = troca(s, 'const VER_TESTE=false;', 'const VER_TESTE=true;')
open(out, 'w', encoding='utf-8').write(s)
