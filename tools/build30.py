#!/usr/bin/env python3
"""Gera a versão 3.0 (organização, fluidez, área do admin, suporte e leitor que aprende) a partir do index.html da 2.6.
uso: build30.py <index_2.6.html> <saida.html> teste|oficial|pasta  (pasta = oficial para versoes/3.0)
Banco: supabase/v30_presenca_suporte_leitor.sql (já aplicado em 11/12/2026)."""
import sys, os
aqui = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'v30')
def troca(s, velho, novo, n=1):
    c = s.count(velho)
    if c != n: sys.exit(f'esperava {n} ocorrência(s), achei {c}: {velho[:80]!r}')
    return s.replace(velho, novo)
src, out, modo = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(src, encoding='utf-8').read()
ler = lambda n: open(os.path.join(aqui, n), encoding='utf-8').read()
s = troca(s, '</style>\n</head>', ler('v30.css') + '</style>\n</head>')
s = troca(s, '</script>\n</body>', '</script>\n<script>\n' + ler('v30.js') + '</script>\n</body>')
# boas-vindas depois do login: 3 s (antes 1,5 s + carregamento ≈ 2 s)
s = troca(s, 'login?1500-(Date.now()-t0)', 'login?3000-(Date.now()-t0)')
# conexão com o banco começa antes do script (mais rápido para abrir)
s = troca(s, '<meta http-equiv="Content-Security-Policy"', '<link rel="preconnect" href="https://hguergtcflbezdidvwyl.supabase.co" crossorigin>\n<meta http-equiv="Content-Security-Policy"')
s = troca(s, '<meta http-equiv="Content-Security-Policy"', '<meta name="referrer" content="no-referrer">\n<meta http-equiv="Content-Security-Policy"')
s = s.replace('<img alt="', '<img decoding="async" alt="')
if modo == 'teste':
    s = troca(s, '<small>PCP · Palacios Brasil</small>', '<small>PCP · <span style="background:#ffc21a;color:#5a3a00;padding:0 6px;border-radius:5px;font-weight:700">teste 3.0</span></small>')
if modo in ('teste', 'pasta'):
    s = s.replace('src="vendor/', 'src="../../vendor/').replace("'vendor/", "'../../vendor/").replace('url(img/login/', 'url(../../img/login/')
if modo == 'teste':
    s = troca(s, 'const VER_TESTE=false;', 'const VER_TESTE=true;')
open(out, 'w', encoding='utf-8').write(s)
