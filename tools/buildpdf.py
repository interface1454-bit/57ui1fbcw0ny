#!/usr/bin/env python3
"""Troca o leitor de PDF de pedidos de compra pelo de tools/vpdf/leitor.js (leitor para qualquer layout + até 10 PDFs de uma vez).
uso: buildpdf.py <index.html de origem> <saida.html> teste|oficial|pasta
Funciona sobre qualquer versão que tenha o bloco "/* ===== Leitor de pedido de compra" ... "const fileURL=",
então pode ser aplicado por cima da 2.4 ou de uma versão mais nova (2.5, calendário etc.)."""
import sys, os
aqui = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'vpdf')
def troca(s, velho, novo, n=1):
    c = s.count(velho)
    if c != n: sys.exit(f'esperava {n} ocorrência(s), achei {c}: {velho[:80]!r}')
    return s.replace(velho, novo)
src, out, modo = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(src, encoding='utf-8').read()
novo = open(os.path.join(aqui, 'leitor.js'), encoding='utf-8').read()
a = s.index('/* ===== Leitor de pedido de compra'); b = s.index('const fileURL=')
if s.count('/* ===== Leitor de pedido de compra') != 1 or b < a: sys.exit('bloco do leitor não encontrado')
s = s[:a] + novo + s[b:]
# vários PDFs de uma vez (até 10), com fila de conferência
lote = open(os.path.join(aqui, 'lote.js'), encoding='utf-8').read()
s = troca(s, '</script>\n</body>', '</script>\n' + lote + '</body>')
s = troca(s, """lerPDF(event.dataTransfer.files[0])"><input type="file" accept="application/pdf,.pdf" onchange="lerPDF(this.files[0]);this.value=''">""",
          """lerPDFs(event.dataTransfer.files)"><input type="file" accept="application/pdf,.pdf" multiple onchange="lerPDFs(this.files);this.value=''">""")
s = troca(s, '<b>Anexar PDF do pedido de compra</b>Clique para escolher ou arraste o arquivo aqui.',
          '<b>Anexar PDFs dos pedidos de compra</b>Escolha ou arraste até 10 PDFs de uma vez; cada um entra na fila para você conferir e lançar.')
s = troca(s, "e lance o pedido</h3>\n${r.aviso?", "e lance o pedido</h3>\n${rasFila()}${r.aviso?")
s = troca(s, "<button class=\"ghost\" onclick=\"RAS=null;render()\">Cancelar</button>", "<button class=\"ghost\" onclick=\"rasCancelar()\">${FILA.length?'Descartar este':'Cancelar'}</button>")
s = troca(s, "function novoPed(){if(!pode('ped'))return;RAS=lerPedido([]);", "function novoPed(){if(!pode('ped'))return;if(RAS&&RAS.pdfN&&FILA.length<MAXPDF)FILA.unshift(RAS);RAS=lerPedido([]);")
s = troca(s, "RAS=null;toast('Pedido lançado');render()}", "RAS=FILA.shift()||null;toast('Pedido lançado'+(RAS?' · próximo: '+(RAS.pdfN||''):''));render()}")
if modo == 'teste':
    s = troca(s, '<small>PCP · Palacios Brasil</small>', '<small>PCP · <span style="background:#ffc21a;color:#5a3a00;padding:0 6px;border-radius:5px;font-weight:700">teste leitor PDF</span></small>')
if modo in ('teste', 'pasta'):
    s = s.replace('src="vendor/', 'src="../../vendor/').replace("'vendor/", "'../../vendor/").replace('url(img/login/', 'url(../../img/login/')
if modo == 'teste':
    s = troca(s, 'const VER_TESTE=false;', 'const VER_TESTE=true;')
open(out, 'w', encoding='utf-8').write(s)
