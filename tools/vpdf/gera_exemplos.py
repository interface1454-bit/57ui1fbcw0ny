#!/usr/bin/env python3
"""Gera PDFs de pedido de compra com layouts diferentes (fictícios) para testar o leitor. uso: gera_exemplos.py <pasta>"""
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
import sys
out=sys.argv[1]; import os; os.makedirs(out, exist_ok=True)
def pdf(nome, linhas):
    c=canvas.Canvas(f'{out}/{nome}.pdf',pagesize=A4); y=800
    for l in linhas:
        if l is None: y-=14; continue
        for x,t,*sz in l:
            c.setFont('Helvetica',sz[0] if sz else 9); c.drawString(x,y,t)
        y-=14
    c.save()
# 1: layout clássico, vários itens, colunas Qtde/Vl.Unit/Vl.Total, data por extenso
pdf('s1_frigosul',[
 [(40,'FRIGOSUL ALIMENTOS LTDA',12)],[(40,'CNPJ: 11.222.333/0001-81')],None,
 [(40,'ORDEM DE COMPRA Nº OC-4521'),(380,'Emissão: 05/12/2026')],
 [(40,'Comprador: João Silva'),(380,'Entrega: 15 de dezembro de 2026')],None,
 [(40,'Fornecedor: FRIGOSUL ALIMENTOS LTDA')],None,
 [(40,'Item'),(70,'Código'),(130,'Descrição'),(330,'UN'),(360,'Qtde'),(420,'Vl. Unit.'),(490,'Vl. Total')],
 [(40,'1'),(70,'4410'),(130,'PEITO DE FRANGO CONGELADO'),(330,'KG'),(360,'1.250,500'),(420,'15,90'),(490,'19.882,95')],
 [(40,'2'),(70,'4411'),(130,'COXA E SOBRECOXA'),(330,'KG'),(360,'2.000,000'),(420,'9,45'),(490,'18.900,00')],
 None,[(380,'Valor total do pedido: R$ 38.782,95')]])
# 2: preço antes da quantidade, números estilo EUA, sem coluna total por linha
pdf('s2_import',[
 [(40,'PURCHASE ORDER / PEDIDO DE COMPRA',12)],[(40,'PO Nº: 77812'),(380,'Data: 2026-12-03')],
 [(40,'Supplier / Fornecedor:'),(160,'ACME SPICES INC')],[(40,'Buyer: Maria Souza')],
 [(40,'Delivery date / Data de entrega: 20/12/2026')],None,
 [(40,'Description'),(250,'Unit Price'),(340,'Qty'),(400,'Unit'),(460,'Amount')],
 [(40,'BLACK PEPPER GROUND'),(250,'12.50'),(340,'1,000.00'),(400,'KG'),(460,'12,500.00')],
 None,[(380,'TOTAL: 12,500.00')]])
# 3: só quantidade e preço na linha, total no rodapé; quantidade 1.500 (milhar)
pdf('s3_sotot',[
 [(40,'PEDIDO DE COMPRA 3321',12),(400,'Data do pedido: 08/12/2026')],
 [(40,'FORNECEDOR'),],[(40,'Razão Social: TEMPEROS BOM GOSTO LTDA')],[(40,'CNPJ: 04.252.011/0001-10')],
 [(40,'Solicitante: Carlos')],[(40,'Prazo de entrega: 10 dias')],None,
 [(40,'Produto'),(250,'Und'),(300,'Quantidade'),(400,'Preço Unitário')],
 [(40,'SAL REFINADO 25KG'),(250,'SC'),(300,'1.500'),(400,'R$ 2,10')],
 None,[(300,'Total Geral R$ 3.150,00')]])
# 4: tudo grudado (colunas coladas), como o pedido da Londres
pdf('s4_grudado',[
 [(40,'PEDIDO DE COMPRA 012700',12),(420,'11/12/2026')],[(40,'Contato: ANA'),],
 [(400,'Dt. Entrega: 18/12/2026')],[(250,'FORNECEDOR')],
 [(40,'000999   FRIGO NORTE')],[(40,'Razão Social: FRIGO NORTE ALIMENTOS LTDA')],[(40,'C.G.C: 06.990.590/0001-23')],
 [(40,'FATURAR PARA')],[(40,'Razão Social: PALACIOS BRASIL COMERCIALIZACAO DE ALIMENTOS LTDA')],None,
 [(40,'QTDEUN   DESCRIÇÃO DO PRODUTO                PR. UN        VALOR ICMS%')],
 [(40,'4.500,00KG 02.05.01.010--PATINHO BOVINO RESFRIADO32,50        146.250,00  12,00')],
 None,[(40,'NOTAS / INSTRUÇÕES ESPECIAIS')],[(380,'Total Produtos R$ 146.250,00')]])
# 5: vários itens com R$ em cada célula e linha de descrição quebrada
pdf('s5_rs',[
 [(40,'Pedido nº 2026/0458'),(380,'Data de Emissão 09/12/2026')],
 [(40,'Fornecedor'),(160,'EMBALAGENS PAULISTA S/A'),(380,'CNPJ 61.186.888/0001-93')],[(40,'Comprador(a): Fernanda Lima')],
 [(40,'Data prevista de entrega: 22/12/2026')],None,
 [(40,'Cód.'),(80,'Descrição do material'),(300,'U.M.'),(340,'Quant.'),(400,'Preço'),(470,'Total')],
 [(40,'881'),(80,'BANDEJA ISOPOR B4'),(300,'CX'),(340,'120'),(400,'R$ 85,00'),(470,'R$ 10.200,00')],
 [(40,'882'),(80,'FILME PVC 40CM'),(300,'UN'),(340,'60'),(400,'R$ 42,30'),(470,'R$ 2.538,00')],
 None,[(380,'Subtotal R$ 12.738,00')]])
pdf('s6_sempreco',[
 [(40,'PEDIDO DE COMPRA 012800',12)],[(250,'FORNECEDOR')],[(40,'Razão Social: CARNES VALE LTDA')],[(40,'CNPJ: 11.444.777/0001-61')],
 [(40,'Dt. Entrega: 30/12/2026')],None,
 [(40,'QTDE   UN   DESCRIÇÃO DO PRODUTO                     PR. UN        VALOR')],
 [(40,'9.000,00   KG   ACEM BOVINO RESFRIADO                                    333.000,00')],
 None,[(40,'NOTAS / INSTRUÇÕES')],[(40,'PREÇO: R$ 37,00')],[(40,'VOLUME: 9.000 KG')],[(380,'Total Produtos R$ 333.000,00')]])
# 8: duas páginas, cabeçalho repetido, preço com 4 casas
from reportlab.pdfgen import canvas as C2
c=C2.Canvas(out+'/s8_duaspag.pdf',pagesize=A4)
def pag(c,lin):
    y=800
    for l in lin:
        if l is None: y-=14; continue
        for x,t in l: c.setFont('Helvetica',9); c.drawString(x,y,t)
        y-=14
    c.showPage()
H=[(40,'Item'),(80,'Descrição'),(300,'Unid.'),(340,'Qtd.'),(400,'Vlr. Unit.'),(480,'Vlr. Total')]
pag(c,[[(40,'Pedido de Compra Nº 5590'),(380,'Emissão: 01/12/2026')],[(40,'Fornecedor: QUIMICA SUL LTDA'),(380,'CNPJ: 33.000.167/0001-01')],[(40,'Comprador: Pedro')],[(40,'Data de entrega: 12/12/2026')],None,H,
 [(40,'1'),(80,'FOSFATO DE SODIO'),(300,'KG'),(340,'500,000'),(400,'0,4550'),(480,'227,50')],
 [(40,'2'),(80,'ERITORBATO'),(300,'KG'),(340,'25,000'),(400,'38,2000'),(480,'955,00')]])
pag(c,[[(40,'Pedido de Compra Nº 5590 - continuação')],None,H,
 [(40,'3'),(80,'CARRAGENA'),(300,'KG'),(340,'100,000'),(400,'61,9000'),(480,'6.190,00')],None,[(380,'Valor Total: 7.372,50')]])
c.save()
