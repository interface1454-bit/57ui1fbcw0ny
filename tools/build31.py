#!/usr/bin/env python3
"""Gera a versão 3.1 (tempo real em tudo) a partir do index.html da 3.0 (raiz oficial).
uso: build31.py <index_3.0.html> <saida.html> teste|oficial|pasta  (pasta = oficial para versoes/3.1)
Banco: supabase/v31_tempo_real.sql (aplicado em 11/12/2026)."""
import sys, os
aqui = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'v31')
def troca(s, velho, novo, n=1):
    c = s.count(velho)
    if c != n: sys.exit(f'esperava {n} ocorrência(s), achei {c}: {velho[:80]!r}')
    return s.replace(velho, novo)
src, out, modo = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(src, encoding='utf-8').read()
ler = lambda n: open(os.path.join(aqui, n), encoding='utf-8').read()
s = troca(s, '</style>\n</head>', ler('v31.css') + '</style>\n</head>')
# o código entra dentro do bloco da 3.0 (usa SUG, sugCarrega, onlineCarrega, telaAtual)
s = troca(s, 'menuGrupos();\n})();\n</script>\n</body>', ler('v31.js') + 'menuGrupos();\n})();\n</script>\n</body>')
# plano sugerido: aprovação/ajuste feito por outra pessoa também atualiza (antes só entrava sugestão nova)
s = troca(s, "c=ao(c,'plano_sugestoes',r=>{if(!SUGD.some(s=>s.id===r.id))SUGD.push(",
             "c=ao(c,'plano_sugestoes',r=>{const i31=SUGD.findIndex(s=>s.id===r.id);if(i31>=0){if(r.deleted_at)SUGD.splice(i31,1);else Object.assign(SUGD[i31],limpa(r),{kg_sugerido:+r.kg_sugerido||0,kg_aprovado:r.kg_aprovado==null?null:+r.kg_aprovado});return}if(!r.deleted_at)SUGD.push(")
if modo == 'teste':
    s = troca(s, '<small>PCP · Palacios Brasil</small>', '<small>PCP · <span style="background:#ffc21a;color:#5a3a00;padding:0 6px;border-radius:5px;font-weight:700">teste 3.1</span></small>')
if modo in ('teste', 'pasta'):
    s = s.replace('src="vendor/', 'src="../../vendor/').replace("'vendor/", "'../../vendor/").replace('url(img/login/', 'url(../../img/login/')
if modo == 'teste':
    s = troca(s, 'const VER_TESTE=false;', 'const VER_TESTE=true;')
open(out, 'w', encoding='utf-8').write(s)
