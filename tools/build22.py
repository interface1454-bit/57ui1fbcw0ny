#!/usr/bin/env python3
"""Gera a versão 2.2 (Projeto 3: apontamento pelo celular e OEE real) a partir do index.html da 2.1.
uso: build22.py <index_2.1.html> <saida.html> teste|oficial"""
import sys, os
src, out, modo = sys.argv[1], sys.argv[2], sys.argv[3]
aqui = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'v22')
s = open(src, encoding='utf-8').read()
def troca(velho, novo, n=1):
    global s
    c = s.count(velho)
    if c != n: sys.exit(f'esperava {n} ocorrência(s), achei {c}: {velho[:80]!r}')
    s = s.replace(velho, novo)
css = open(os.path.join(aqui, 'v22.css'), encoding='utf-8').read()
js = open(os.path.join(aqui, 'v22.js'), encoding='utf-8').read()
troca('</style>\n</head>', css + '</style>\n</head>')
troca('</script>\n</body>', '</script>\n' + js + '</body>')
troca("OEE (simplificado)", "OEE", 2)
if modo == 'teste':
    troca('<small>PCP · Palacios Brasil</small>', '<small>PCP · <span style="background:#ffc21a;color:#5a3a00;padding:0 6px;border-radius:5px;font-weight:700">teste 2.2</span></small>')
    s = s.replace('src="vendor/', 'src="../../vendor/').replace("'vendor/", "'../../vendor/").replace('url(img/login/', 'url(../../img/login/')
    troca('const VER_TESTE=false;', 'const VER_TESTE=true;')
open(out, 'w', encoding='utf-8').write(s)
