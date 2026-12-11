#!/usr/bin/env python3
"""Aplica o redesenho do calendário de programação (CAL 2.5) sobre um index.html (2.4 ou mais novo).
uso: buildcal.py <index_base.html> <saida.html> teste|oficial|pasta
Só acrescenta um bloco de CSS (tools/vcal/cal.css) e um de JS (tools/vcal/cal.js) no fim; não muda dados nem salvamento."""
import sys, os
aqui = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'vcal')
def troca(s, velho, novo, n=1):
    c = s.count(velho)
    if c != n: sys.exit(f'esperava {n} ocorrência(s), achei {c}: {velho[:80]!r}')
    return s.replace(velho, novo)
src, out, modo = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(src, encoding='utf-8').read()
if 'CAL 2.5' in s: sys.exit('o calendário novo já está aplicado nesse arquivo')
css = open(os.path.join(aqui, 'cal.css'), encoding='utf-8').read()
js = open(os.path.join(aqui, 'cal.js'), encoding='utf-8').read()
s = troca(s, '</style>\n</head>', css + '</style>\n</head>')
# o calendário precisa entrar ANTES de blocos que embrulham V.plano (ex.: cartão da carteira da 2.5)
m = s.find('/* v2.5 · Plano sugerido')
if m >= 0:
    i = s.rfind('<script>', 0, m)
    s = s[:i] + js + s[i:]
else:
    s = troca(s, '</script>\n</body>', '</script>\n' + js + '</body>')
if modo == 'teste':
    s = troca(s, '<small>PCP · Palacios Brasil</small>', '<small>PCP · <span style="background:#ffc21a;color:#5a3a00;padding:0 6px;border-radius:5px;font-weight:700">teste calendário</span></small>')
if modo in ('teste', 'pasta'):
    s = s.replace('src="vendor/', 'src="../../vendor/').replace("'vendor/", "'../../vendor/").replace('url(img/login/', 'url(../../img/login/')
if modo == 'teste':
    s = troca(s, 'const VER_TESTE=false;', 'const VER_TESTE=true;')
open(out, 'w', encoding='utf-8').write(s)
