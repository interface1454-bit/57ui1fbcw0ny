#!/usr/bin/env python3
"""Gera a versão 2.4 (Projeto 5: alertas automáticos e chamados entre áreas) a partir do index.html da 2.3.
uso: build24.py <index_2.3.html> <saida.html> teste|oficial|pasta  (pasta = oficial para versoes/2.4)
O auth_guard.js da 2.4 libera a tela 'avisos' para todo usuário ativo: build24.py --guard <auth_guard 2.3> <saida>."""
import sys, os
aqui = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'v24')
def troca(s, velho, novo, n=1):
    c = s.count(velho)
    if c != n: sys.exit(f'esperava {n} ocorrência(s), achei {c}: {velho[:80]!r}')
    return s.replace(velho, novo)
if sys.argv[1] == '--guard':
    g = open(sys.argv[2], encoding='utf-8').read()
    g = troca(g, "function telaDoSetor(v) { var s = SETORES[setor()]; return !!s && s.telas.indexOf(v) >= 0; }",
              "function telaDoSetor(v) { var s = SETORES[setor()]; return !!s && (v === 'avisos' || s.telas.indexOf(v) >= 0); }")
    g = troca(g, "    if (v === 'admin') return false;\n", "    if (v === 'admin') return false;\n    if (v === 'avisos') return true;   /* cada um cuida dos próprios avisos */\n")
    open(sys.argv[3], 'w', encoding='utf-8').write(g)
    sys.exit(0)
src, out, modo = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(src, encoding='utf-8').read()
css = open(os.path.join(aqui, 'v24.css'), encoding='utf-8').read()
js = open(os.path.join(aqui, 'v24.js'), encoding='utf-8').read()
s = troca(s, '</style>\n</head>', css + '</style>\n</head>')
s = troca(s, '</script>\n</body>', '</script>\n' + js + '</body>')
ico = ('<svg class="v2i" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" '
       'stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"/></svg>')
s = troca(s, '<a href="#areas" data-v="areas">Integração entre áreas</a>\n',
          '<a href="#areas" data-v="areas">Integração entre áreas</a>\n<a href="#avisos" data-v="avisos" data-t="Avisos">' + ico + 'Avisos</a>\n')
# Avisos fica fora da lista de telas que o Admin libera (todo usuário tem)
s = troca(s, "const TELAS=()=>[...document.querySelectorAll('aside a[data-v]')].filter(a=>a.dataset.v!=='admin')",
          "const TELAS=()=>[...document.querySelectorAll('aside a[data-v]')].filter(a=>a.dataset.v!=='admin'&&a.dataset.v!=='avisos')")
if modo == 'teste':
    s = troca(s, '<small>PCP · Palacios Brasil</small>', '<small>PCP · <span style="background:#ffc21a;color:#5a3a00;padding:0 6px;border-radius:5px;font-weight:700">teste 2.4</span></small>')
if modo in ('teste', 'pasta'):
    s = s.replace('src="vendor/', 'src="../../vendor/').replace("'vendor/", "'../../vendor/").replace('url(img/login/', 'url(../../img/login/')
if modo == 'teste':
    s = troca(s, 'const VER_TESTE=false;', 'const VER_TESTE=true;')
open(out, 'w', encoding='utf-8').write(s)
