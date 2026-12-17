/* ===== Leitor de pedido de compra: rótulos + posição + heurísticas =====
   Cada campo ganha uma confiança: a = achado pelo rótulo, m = deduzido (valor abaixo do rótulo, heurística), b = palpite.
   Campos m/b aparecem destacados para conferência. */
const PROPRIO=/PALACIOS|DON\s*JAIME/,CNPJ_PROPRIO=['19362924'];/* SUPOSIÇÃO: raiz do CNPJ da própria empresa (aparece em "Faturar para") */
const UNI=/^(KG|KGS|KILOS?|UN|UND|UNID|UNIDADES?|CX|CXS|CAIXAS?|PC|PCS|PCT|PCTS|PECAS?|LT|LTS|L|TON|TN|G|GR|SC|FD|DZ|BD|MT|M2|M3|RL|RLS|ROLOS?|RF|FR|FRS|GL|GAL|GALAO|GALOES|BB|BOMBONAS?|KIT|BLD)$/;/* 3.0.3: RL (rolo), RF (refil), FR (frasco), GL (galão), BB (bombona) etc. */
const UNIMAP={RLS:'RL',ROLO:'RL',ROLOS:'RL',FRS:'FR',GAL:'GL',GALAO:'GL',GALOES:'GL',BOMBONA:'BB',BOMBONAS:'BB',KGS:'KG',KILO:'KG',KILOS:'KG',UND:'UN',UNID:'UN',UNIDADE:'UN',UNIDADES:'UN',CXS:'CX',CAIXA:'CX',CAIXAS:'CX',PCS:'PC',PECA:'PC',PECAS:'PC',PCTS:'PCT',LTS:'LT',L:'LT',TN:'TON',GR:'G',MT:'M'};
const uniN=u=>{u=norm(u).replace(/\.$/,'');return UNIMAP[u]||u};
const ehNum=s=>/^(\d{1,3}(\.\d{3})+|\d+)(,\d{1,4})?$/.test(s)||/^\d+\.\d{1,4}$/.test(s)||/^\d{1,3}(,\d{3})+(\.\d{1,4})?$/.test(s);
/* número escrito de qualquer jeito: 9.000,00 (BR), 9,000.00 (EUA), 37.00, 1.500 (milhar BR).
   O último separador que aparece junto com o outro é o decimal. numAlt dá a leitura alternativa quando o texto é ambíguo (1.500 = mil e quinhentos ou um e meio). */
function numX(t){t=String(t).replace(/\s/g,'');const p=t.includes('.'),v=t.includes(',');
 if(p&&v)return t.lastIndexOf(',')>t.lastIndexOf('.')?+t.replace(/\./g,'').replace(',','.'):+t.replace(/,/g,'');
 if(v)return /^\d{1,3}(,\d{3}){2,}$/.test(t)?+t.replace(/,/g,''):+t.replace(',','.');
 if(p)return /^\d{1,3}(\.\d{3})+$/.test(t)?+t.replace(/\./g,''):+t;return +t||0}
function numAlt(t){t=String(t).replace(/\s/g,'');if(/^\d{1,3}\.\d{3}$/.test(t))return +t;if(/^\d{1,3},\d{3}$/.test(t))return +t.replace(',','');return null}
const MESX={JAN:1,FEV:2,FEB:2,MAR:3,ABR:4,APR:4,MAI:5,MAY:5,JUN:6,JUL:7,AGO:8,AUG:8,SET:9,SEP:9,OUT:10,OCT:10,NOV:11,DEZ:12,DEC:12};
function dataISO(s){s=s||'';let m,d,mo,y;if((m=/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/.exec(s))){y=+m[1];mo=+m[2];d=+m[3]}else if((m=/(\d{1,2})\s*[\/.-]\s*(\d{1,2})\s*[\/.-]\s*(\d{4}|\d{2})(?!\d)/.exec(s))){d=+m[1];mo=+m[2];y=+m[3]}else if((m=/(?<!\d)(\d{1,2})\s*(?:DE\s+|[\/.-]\s*)?([A-Z]{3})[A-Z]*\.?\s*(?:DE\s+|[\/.-]\s*)?(\d{4})(?!\d)/.exec(norm(s)))&&MESX[m[2]]){d=+m[1];mo=MESX[m[2]];y=+m[3]}else return'';if(y<100)y+=2000;if(d<1||d>31||mo<1||mo>12||y<2000||y>2100)return'';return y+'-'+String(mo).padStart(2,'0')+'-'+String(d).padStart(2,'0')}
function cnpjOK(c){const d=String(c).replace(/\D/g,'');if(d.length!==14||/^(\d)\1+$/.test(d))return false;const k=n=>{let s=0,p=n-7;for(let i=0;i<n;i++){s+=+d[i]*p--;if(p<2)p=9}const r=s%11;return r<2?0:11-r};return k(12)===+d[12]&&k(13)===+d[13]}
const fCNPJ=d=>{d=String(d).replace(/\D/g,'');return d.length===14?d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/,'$1.$2.$3/$4-$5'):d};
const addDias=(iso,n)=>{const d=new Date(Date.parse(iso)+n*864e5);return d.toISOString().slice(0,10)};
function lerPedido(ls,nome){ls=ls||[];const PL=ls.P||ls.map(t=>({t,c:null})),NL=ls.map(norm),cf={},notas=[];
const src=k=>NL[k].length===ls[k].length?ls[k]:NL[k];
/* valor na mesma linha, depois do rótulo (se houver ":" aceita espaço grande; sem ":" o valor tem de estar colado) */
const resto=(k,pos,gap)=>{const r=src(k).slice(pos);if(!gap&&!/^[\s.]*[:#]/.test(r)&&/^\s{3,}/.test(r))return'';return r.replace(/^[\s.:\-–#º°ª]*/,'').split(/\s{3,}/)[0].trim()};
/* valor na linha de baixo, na mesma coluna do rótulo */
const abaixo=(k,pos)=>{const out=[];for(let j=k+1;j<=k+2&&j<ls.length;j++){if(!ls[j].trim())continue;const A=PL[k],B=PL[j];
 if(A.c&&B.c&&A.c.length){let lb=A.c[0];A.c.forEach(c=>{if(c.o<=pos)lb=c});let best=null,ov=0;B.c.forEach(c=>{const o=Math.min(lb.x1+8,c.x1)-Math.max(lb.x0-8,c.x0);if(o>ov){ov=o;best=c}});
 if(!best){let dm=1e9;B.c.forEach(c=>{const d=Math.abs(c.x0-lb.x0);if(c.x0>lb.x0-30&&c.x0<lb.x0+140&&d<dm){dm=d;best=c}})}if(best)out.push(best.t)}
 else{const seg=(src(k).slice(0,pos).match(/\s{3,}/g)||[]).length,ps=ls[j].trim().split(/\s{3,}/);if(ps[seg])out.push(ps[seg])}break}return out};
function achar(labels,val,o={}){const res=[];
 NL.forEach((l,k)=>{if(o.de!=null&&(k<o.de||k>=o.ate))return;labels.forEach((re,ri)=>{const g=new RegExp(re.source,'g');let m;while((m=g.exec(l))){if(!m[0])break;if(/\s{3,}/.test(m[0]))continue;if(o.nao&&o.nao.test(l.slice(Math.max(0,m.index-8),m.index)))continue;
  const pos=m.index+m[0].length;let v=val(resto(k,pos,o.gap&&o.gap.test(m[0])));if(v){res.push({v,k,ri,c:'a'});continue}
  if(o.abaixo!==false)for(const s of abaixo(k,m.index)){v=val(s);if(v){res.push({v,k,ri,c:'m'});break}}}})});
 res.sort((a,b)=>a.ri-b.ri||a.k-b.k);return res}
const vData=s=>{const m=/^\W{0,3}(\d.{0,28})/.exec(s);return m?dataISO(m[1]):''};
/* nº do pedido */
const rN=achar([/PEDIDO\s+DE\s+COMPRAS?\s*(?:N[O°º.]*\s*)?/,/ORDEM\s+DE\s+COMPRAS?\s*(?:N[O°º.]*\s*)?/,/N[O°º.]{1,2}\s*(?:DO\s+)?PEDIDO/,/NUMERO\s+(?:DO\s+)?PEDIDO/,/\bPEDIDO\s*(?:N[O°º.]*)?\s*[:#]/,/\bO\.?C\.?\s*(?:N[O°º.]*)?\s*[:#]/,/\bP\.?O\.?\s*(?:N[O°º.]*|NUMBER|#)\s*:?/,/PURCHASE\s+ORDER\s*(?:N[O°º.]*|#)?/,/\bPEDIDO\b/],
 s=>{s=s.replace(/^(?:N[O°º.]*|NUM(?:ERO)?\.?|#)\s*[:.]?\s*/i,'');if(dataISO(s.slice(0,12)))return'';const m=/^((?:[A-Z]{1,3}[-\s]?)?\d[\d.\/-]{2,})/i.exec(s);return m?m[1].replace(/[\s.]+$/,'').replace(/\s/g,''):''});
let num=rN.length?rN[0].v:'';cf.num=rN.length?(rN[0].ri<8?rN[0].c:'m'):'';
if(!num&&nome){const m=/(\d{4,10})/.exec(nome);if(m){num=m[1];cf.num='b';notas.push('nº do pedido tirado do nome do arquivo')}}
/* datas */
const rE=achar([/DATA\s+(?:DE\s+)?EMISSAO/,/DT\.?\s*(?:DE\s+)?EMISSAO/,/EMISSAO/,/EMITIDO\s+EM/,/DATA\s+DO\s+PEDIDO/,/FEITO\s+POR\s+[A-Z ]{2,30}?\s+(?:DIA|EM)\b/,/\bDATA\b(?!\s{1,2}(?:DE\s+)?(?:ENTREGA|PREVISTA))/],vData);
let emi=rE.length?rE[0].v:'';cf.emi=rE.length?rE[0].c:'';
const rP=achar([/DATA\s+(?:DE\s+)?ENTREGA/,/DT\.?\s*(?:DE\s+)?ENTREGA/,/ENTREGA\s+PREVISTA/,/PREVISAO\s+(?:DE\s+)?ENTREGA/,/DATA\s+PREVISTA/,/ENTREGAR\s+(?:EM|ATE|NO\s+DIA)/,/PRAZO\s+(?:DE\s+)?ENTREGA/,/PREVISAO/,/\bENTREGA\b/],vData);
{const kP=new Set(rP.map(x=>x.k)),k=NL.findIndex((l,i)=>dataISO(l)&&!kP.has(i)&&!/ENTREGA|VALIDADE|VENCIMENTO|PREVIS/.test(l)),d0=k>=0?dataISO(NL[k]):'';if(!emi&&d0){emi=d0;cf.emi=k<6&&(!PL[k].pg||PL[k].pg===1)?'m':'b'}else if(emi&&cf.emi==='m'&&d0===emi)cf.emi='a'}
let prev=rP.length?rP[0].v:'';cf.prev=rP.length?(rP[0].ri<7?rP[0].c:'m'):'';
const difs=[...new Set(rP.filter(x=>x.ri<7).map(x=>x.v))];if(difs.length>1){cf.prev='b';notas.push('o PDF tem mais de uma data de entrega ('+difs.map(dBR).join(', ')+'); usei '+dBR(prev))}
if(!prev){const m=/PRAZO\s+(?:DE\s+)?ENTREGA\W{0,5}(\d{1,3})\s*DIAS/.exec(NL.join('\n'));if(m&&emi){prev=addDias(emi,+m[1]);cf.prev='b';notas.push('data de entrega calculada: emissão + '+m[1]+' dias')}}
if(prev&&emi&&prev<emi){cf.prev='b';notas.push('a entrega ('+dBR(prev)+') está antes da emissão ('+dBR(emi)+')')}
/* comprador */
const vNome=s=>{const m=/^([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ.' ]{1,40}?)(?=\s+(?:DIA|EM|NO|DATA|TEL|FONE|E-?MAIL)\b|\s*[:\d(]|\s{2,}|$)/i.exec(s);const v=m?m[1].trim().replace(/\s+(DIA|EM|NO)$/i,''):'';return v.length>1&&!PROPRIO.test(norm(v))&&!/^(ASS|ASSINATURA|DATA)\b/i.test(norm(v))?v:''};
const rC=achar([/FEITO\s+POR/,/\bCOMPRADOR(?:A|\(A\))?(?![A-Z])/,/SOLICITANTE/,/EMITIDO\s+POR/,/ELABORADO\s+POR/,/DIGITADO\s+POR/,/RESPONSAVEL(?:\s+PELA\s+COMPRA)?/,/\bUSUARIO\b/,/AGENTE\s+DE\s+COMPRAS?/,/REQUISITANTE/,/\bBUYER\b/],vNome,{nao:/ASS\.?\s*$|ASSINATURA\s*$/});
let comp=rC.length?rC[0].v:'';cf.comp=rC.length?rC[0].c:'';
/* blocos: fornecedor x dados da própria empresa */
const HD=/\bFORNECEDOR\b|FATURAR|COBRANCA|LOCAL\s+DE\s+ENTREGA|ENDERECO\s+DE\s+ENTREGA|DESTINATARIO|DADOS\s+(?:DA\s+)?EMPRESA|FORMA\s+DE\s+PAG|CONDICAO|DESCRI|NOTAS|OBSERVA/;
const zona=k=>{for(let j=k;j>=0;j--){const m=NL[j].match(HD);if(m)return /FORNECEDOR/.test(m[0])&&!/FORNECEDOR\s*:/.test(NL[j])?'F':/FORNECEDOR/.test(m[0])?'f':'X'}return''};
const iF=NL.findIndex(l=>/\bFORNECEDOR\b/.test(l)&&!/FORNECEDOR\s*:\s*\S/.test(l));let fimF=ls.length;if(iF>=0)for(let j=iF+1;j<ls.length;j++)if(HD.test(NL[j])&&!/FORNECEDOR/.test(NL[j])){fimF=j;break}
const vEmp=s=>{s=s.replace(/\s+(C\.?N\.?P\.?J|C\.?G\.?C|CPF|I\.?E\.?|INSC)\b.*$/i,'').trim();return s.length>1&&/[A-Za-zÀ-ÿ]{2}/.test(s)&&!PROPRIO.test(norm(s))&&!HD.test(norm(s))&&!/^COMPRADOR|^CONTATO|^CNPJ/.test(norm(s))?s:''};
let forn='',cod='',kF=-1;
if(iF>=0){const r=achar([/RAZAO\s+SOCIAL/,/\bNOME\b/,/\bFORNECEDOR\b/],vEmp,{de:iF,ate:fimF,gap:/FORNECEDOR/});if(r.length){forn=r[0].v;cf.forn=r[0].c}
 for(let j=iF+1;j<Math.min(fimF,iF+3);j++){const m=/^\s*(\d{2,8})\s+(.+)/.exec(src(j));if(m&&!/CNPJ|CGC|CEP|TEL/.test(norm(m[2]))){cod=m[1];if(!forn){forn=vEmp(m[2].split(/\s{3,}/)[0]);cf.forn='m'}break}}}
if(!forn){const r=achar([/FORNECEDOR\s*:/,/RAZAO\s+SOCIAL\s*:/,/FORNECEDOR/],vEmp,{abaixo:false});if(r.length){forn=r[0].v;cf.forn=r[0].ri<2?'a':'m';kF=r[0].k}}
if(!forn){const k=NL.findIndex(l=>/\b(LTDA|S\.?\/?A\.?|EIRELI|FRIGORIFICO|ALIMENTOS|INDUSTRIA|COMERCIO)\b/.test(l)&&!PROPRIO.test(l));if(k>=0){forn=vEmp(src(k).trim().split(/\s{3,}/)[0]);cf.forn='b'}}
if(!cod){const r=achar([/COD(?:IGO)?\.?\s*(?:DO\s+)?FORNECEDOR/],s=>(/^(\d{2,8})\b/.exec(s)||[])[1]||'');if(r.length)cod=r[0].v}
/* CNPJ: o do bloco do fornecedor; nunca o da própria empresa */
const cns=[];NL.forEach((l,k)=>{const g=/(\d{2}\.?\d{3}\.?\d{3}\s*\/?\s*\d{4}\s*-?\s*\d{2})(?!\d)/g;let m;while((m=g.exec(l))){const d=m[1].replace(/\D/g,'');if(d.length===14&&!CNPJ_PROPRIO.includes(d.slice(0,8))&&!PROPRIO.test(l))cns.push({d,k,z:zona(k),ok:cnpjOK(d)})}});
const zf=x=>(x.z==='F'||(iF>=0&&x.k>=iF&&x.k<fimF)||(kF>=0&&x.k>=kF&&x.k<=kF+2))?0:x.z==='X'?2:1;cns.sort((a,b)=>zf(a)-zf(b)||(b.ok-a.ok)||a.k-b.k);
let cnpj='';if(cns.length){const c=cns[0];cnpj=fCNPJ(c.d);cf.cnpj=!c.ok?'b':((c.k>=iF&&c.k<fimF&&iF>=0)||(kF>=0&&c.k>=kF&&c.k<=kF+2))?'a':'m';if(!c.ok)notas.push('o CNPJ '+cnpj+' não passou na conferência dos dígitos')}
/* ===== itens =====
   Regra geral, vale para qualquer layout: numa linha de item, quantidade × preço = total da linha.
   Se a linha não fecha, usa o total do PDF; se ainda não fechar, usa o bloco de observações (VOLUME/QUANTIDADE e PREÇO). */
const SOLTA=/^(.*?[A-Za-zÀ-ÿ)\-+\/])((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2,4})$/,SOLTA2=/^((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2,4})([A-Za-zÀ-ÿ(].*)$/;
/* separa número grudado no texto (BOVINO37,00 -> BOVINO 37,00) e na unidade (9.000,00KG -> 9.000,00 KG) */
const tok=l=>{const out=[],g=[],o=l.replace(/R\$\s*/g,' R$ ').split(/\s+/).filter(Boolean);o.forEach((t,gi)=>{let m=/^(\d[\d.,]*)([A-Za-z]{1,5}\.?)$/.exec(t),ps=[t];
 if(m&&UNI.test(uniN(m[2])))ps=[m[1],m[2]];else if((m=SOLTA.exec(t))||(m=SOLTA2.exec(t)))ps=[m[1],m[2]];ps.forEach(p=>{out.push(p);g.push(gi)})});out.g=g;out.o=o;return out};
const RQ=/\bQ(?:T|UANT)|\bQTY\b/,RP=/PRECO|PR\.?\s*UN|V(?:A)?L(?:OR)?\.?\s*UNIT|VLR\.?\s*UN|VALOR\s+UN|P\.?\s*UNIT|UNITARIO|UNIT\s+PRICE/;
let iH=-1,qFirst=true;NL.forEach((l,k)=>{if(iH>=0)return;const h=[RQ,/\bUN\b|\bUND\b|\bUNID|\bU\.?M\.?\b|\bUNIT\b/,/DESCRI|PRODUTO|MATERIAL|\bITEM\b|MERCADORIA/,RP,/TOTAL|VALOR|AMOUNT/].filter(r=>r.test(l)).length;if(h>=3){iH=k;const a=l.search(RQ),b=l.search(RP);if(a>=0&&b>=0)qFirst=a<b}});
const PARA=/^\s*(VALOR\s+)?TOTA|SUBTOTAL|NOTAS|OBSERVA|CONDI[CÇ]/;
let fimT=ls.length;if(iH>=0)for(let j=iH+1;j<ls.length;j++)if(PARA.test(NL[j])){fimT=j;break}
/* total do PDF (antes dos itens, para ajudar a decidir quantidade e preço) */
const rT=achar([/TOTAL\s+(?:DOS\s+)?PRODUTOS/,/TOTAL\s+(?:DAS\s+)?MERCADORIAS/,/TOTAL\s+(?:DOS\s+)?ITENS/,/VALOR\s+TOTAL(?:\s+DO\s+PEDIDO)?/,/TOTAL\s+(?:DO\s+)?PEDIDO/,/TOTAL\s+GERAL/,/TOTAL\s+LIQUIDO/,/\bSUBTOTAL\b/,/^\s*TOTAL\b/],s=>{const t=s.replace(/^R\$\s*/,'').split(/\s+/)[0];return ehNum(t)?numX(t):''},{abaixo:false});
const totPDF=rT.length?rT[0].v:0,perto=(x,y)=>x>0&&y>0&&Math.abs(x-y)<=Math.max(.05,y*.005);
function linhaItem(l,alvo){const ts=tok(l),nm=[];ts.forEach((t,i)=>{if(ehNum(t)){const v=numX(t),a=numAlt(t);nm.push({i,v,a:a!=null&&a!==v?a:null})}});if(nm.length<2)return null;
 const uis=ts.map((t,i)=>UNI.test(uniN(t))?i:-1).filter(i=>i>=0);let ui=uis.length?uis[0]:-1;
 /* sem cabeçalho de tabela, só aceita linha com unidade ou valor com centavos (evita pegar formulários que não são pedido) */
 if(iH<0&&ui<0&&!ts.some(t=>ehNum(t)&&/,\d{2,4}$/.test(t)))return null;
 const vals=x=>x.a!=null?[x.v,x.a]:[x.v];let best=null;
 const testa=(usaAlt,alvoT,arr)=>{const mx=Math.max(...nm.map(x=>x.v));for(const a of nm)for(const b of nm){if(b.i<=a.i)continue;
  for(const av of usaAlt?vals(a):[a.v])for(const bv of usaAlt?vals(b):[b.v]){if(!(av>0&&bv>0))continue;
   if(alvoT){if(!perto(av*bv,alvoT))continue;const s=(av===a.v&&bv===b.v?2:0)-(b.i-a.i>3?1:0);if(!best||s>best.s)best={a:{...a,v:av},b:{...b,v:bv},c:null,s,tv:alvoT}}
   else for(const c of nm){if(c.i===a.i||c.i===b.i)continue;for(const cv of usaAlt?vals(c):[c.v]){if(!(cv>0)||(Math.abs(av*bv-cv)>Math.max(.05,cv*.003)&&!(arr&&(Math.abs(cv/av-bv)<=.0051||Math.abs(cv/bv-av)<=.0051))))continue;
    const s=(c.i>b.i?2:0)+(cv===mx?1:0)-(c.i-b.i>3?1:0)-Math.abs(c.i-b.i)*.01+(av===a.v&&bv===b.v&&cv===c.v?3:0);if(!best||s>best.s)best={a:{...a,v:av},b:{...b,v:bv},c:{...c,v:cv},s}}}}}};
 testa(false);if(!best)testa(true);if(!best)testa(false,null,true);if(!best&&alvo)testa(true,alvo);
 let q,p,t,f='a';
 if(best&&uis.length>1){const i0=Math.min(best.a.i,best.b.i);ui=uis.reduce((m,i)=>Math.abs(i-i0)<Math.abs(m-i0)?i:m)}
 if(best){let[x,y]=[best.a,best.b];/* quem é quantidade? a que encosta na unidade; senão a ordem do cabeçalho */
  const ax=ui>=0?Math.abs(x.i-ui):99,ay=ui>=0?Math.abs(y.i-ui):99;if(ay===1&&ax!==1||(ax!==1&&ay!==1&&!qFirst))[x,y]=[y,x];q=x.v;p=y.v;t=best.c?best.c.v:best.tv;if(!best.c)f='m';var pI=Math.max(x.i,y.i);
  /* preço impresso arredondado: o total da linha manda (60.000 × 0,1389 = 8.334,00) */
  if(best.c&&q>0&&Math.abs(q*p-t)>.005&&Math.abs(t/q-p)<=.0051)p=Math.round(t/q*1e6)/1e6}
 else{if(iH<0)return null;f='b';const[x,y]=qFirst?[nm[0],nm[1]]:[nm[1],nm[0]];q=x.v;p=y.v;var pI=Math.max(x.i,y.i)}
 const usa=new Set(best?[best.a.i,best.b.i].concat(best.c?[best.c.i]:[]):nm.slice(0,2).map(x=>x.i)),lim=best&&best.c?best.c.i:Math.max(...usa);
 const livre=i=>!usa.has(i)&&i!==ui&&!(i>lim),grp=[];ts.forEach((t,i)=>{(grp[ts.g[i]]=grp[ts.g[i]]||[]).push(i)});
 /* descrição: palavras que sobraram; um pedaço como 25KG volta inteiro se nada dele foi usado */
 const dt=[];grp.forEach((ix,gi)=>{if(!ix)return;if(ix.length>1&&ix.every(livre))dt.push(ts.o[gi]);else ix.forEach(i=>{const t=ts[i];if(livre(i)&&(!ehNum(t)||i<pI)&&!/^\d{4}\.\d{2}\.\d{2}$|^\d{8}$|^\d+[.,]?\d*%$/.test(t))dt.push(t)})});
 const lt=dt.join(' ').replace(/(\s*R\$)+\s*$/,'').trim();if(!/[A-Za-zÀ-ÿ]{3}/.test(lt))return null;
 return{q,p,t:t||q*p,un:ui>=0?uniN(ts[ui]):'',desc:lt,f}}
const itens=[];
function montaItem(k,r){let d=r.desc,cp='';const pt=d.split(/\s*--\s*/);if(pt.length>1&&/^\d[\d.]*$/.test(pt[0])){cp=pt.shift()}else{const m=/^(?:\d{1,4}\s+)?(\d{2,}(?:\.\d+)+|\d{5,})\s+(.+)/.exec(d);if(m){cp=m[1];pt.splice(0,pt.length,m[2])}else{const m2=/^\d{1,4}\s+(.+)/.exec(d);if(m2)pt.splice(0,pt.length,m2[1])}}d=pt.join(' - ');
 /* linhas de baixo que continuam a descrição (complemento, padrão, peso, código do fabricante) */
 for(let j=k+1;j<Math.min(ls.length,k+6);j++){const nx=ls[j]||'',nn=norm(nx);if(!nx.trim())break;const ri=linhaItem(nx);if(ri&&ri.f!=='b')break;
  if(PARA.test(nn)||/NOTAS|TOTA|OBSERVA|INSTRU/.test(nn))break;const c=nx.trim().split(/\s{3,}/)[0].trim();if(!c||!/[A-Za-zÀ-ÿ]{2}/.test(c)||c.length>160)break;d+=' '+c}
 d=d.replace(/\s*--\s*/g,' - ').replace(/\s+/g,' ').replace(/^[\s-]+|[\s-]+$/g,'');
 return{prod:d.trim(),cp,un:r.un||'KG',q:r.q,p:r.p,f:r.f,k,cf:{prod:'a',q:r.f,p:r.f,un:r.un?'a':'b'}}}
for(let k=(iH>=0?iH+1:0);k<(iH>=0?fimT:ls.length);k++){if(PARA.test(NL[k])&&iH<0)continue;const r=linhaItem(ls[k]);if(!r)continue;if(r.f==='b'&&itens.some(x=>x.f==='a'))continue;itens.push(montaItem(k,r))}
/* bloco de observações (PRODUTO:, PREÇO:, QUANTIDADE/VOLUME ...): serve de 2ª fonte e de plano B */
const T=NL.join('\n'),gx=re=>{const m=re.exec(T);return m?m[1]:''};
const NN='\\d{1,3}(?:[.,]\\d{3})*(?:[.,]\\d{1,4})?|\\d+(?:[.,]\\d{1,4})?';
const obs=(()=>{const pr=(achar([/\bPRODUTO\s*:/,/DESCRICAO\s*:/,/MATERIAL\s*:/],s=>/[A-Za-z]{3}/.test(s)?s:'',{abaixo:false})[0]||{}).v||'';
 const p=numX(gx(new RegExp(`(?:PRECO|VALOR\\s+UNIT[A-Z]*|VLR\\.?\\s*UNIT[A-Z]*)\\s*(?:UNIT[A-Z]*)?\\s*:?\\s*(?:R\\$)?\\s*(${NN})`))||0);
 const qm=new RegExp(`(?:QUANTIDADE|QTDE?|VOLUME|PESO\\s+TOTAL)[^\\n]*?(?:=\\s*\\+?-?\\s*)?(${NN})\\s*(KG|KGS|UN|UND|CX|PC|PCT|TON|LT)\\b`).exec(T)||new RegExp(`(${NN})\\s*(KG|UN|CX|PC|TON)\\b`).exec(T);
 return{prod:pr,p,q:qm?numX(qm[1]):0,un:qm?uniN(qm[2]):'KG'}})();
if(!itens.length&&(obs.prod||obs.p))itens.push({prod:obs.prod,cp:'',un:obs.un,q:obs.q,p:obs.p,cf:{prod:'m',q:'b',p:'m',un:'b'}});
if(!itens.length)itens.push({prod:'',cp:'',un:'KG',q:0,p:0,cf:{}});
/* confere com o total do PDF e corrige sozinho quando der */
let soma=itens.reduce((s,x)=>s+x.q*x.p,0);
if(totPDF&&soma>0&&!perto(soma,totPDF)&&itens.length===1){const x=itens[0];let ok=false;
 if(x.k!=null){const r=linhaItem(ls[x.k],totPDF);if(r&&perto(r.q*r.p,totPDF)){Object.assign(x,montaItem(x.k,r));x.cf.q=x.cf.p='m';ok=true;notas.push('quantidade e preço conferidos pelo total do PDF ('+brl(totPDF)+')')}}
 if(!ok&&obs.q&&obs.p&&perto(obs.q*obs.p,totPDF)){Object.assign(x,{q:obs.q,p:obs.p});if(obs.un)x.un=obs.un;x.cf.q=x.cf.p='m';ok=true;notas.push('quantidade e preço tirados das observações do pedido, porque fecham com o total do PDF ('+brl(totPDF)+')')}
 if(!ok&&x.p>0&&x.q>0){/* só um dos dois está certo: recalcula o outro pelo total */
  const qc=totPDF/x.p,pc=totPDF/x.q;
  if(obs.p&&perto(obs.p,pc)){x.p=Math.round(pc*10000)/10000;x.cf.p='b';notas.push('preço recalculado pelo total do PDF: confira')}
  else if(obs.q&&perto(obs.q,qc)){x.q=Math.round(qc*1000)/1000;x.cf.q='b';notas.push('quantidade recalculada pelo total do PDF: confira')}}
 soma=itens.reduce((s,x)=>s+x.q*x.p,0)}
if(totPDF&&soma>0){if(perto(soma,totPDF)||Math.abs(totPDF-soma)<=Math.max(.05,totPDF*.01)){itens.forEach(x=>{['q','p'].forEach(k=>{if(x.cf[k]==='b')x.cf[k]='m'})})}else{itens.forEach(x=>{x.cf.q=x.cf.p='b'});notas.push('a soma dos itens ('+brl(soma)+') não bate com o total do PDF ('+brl(totPDF)+'): confira quantidade e preço')}}
/* confirmação extra pelas observações: se batem com a tabela, fica tudo certo */
if(itens.length===1&&obs.q&&obs.p){const x=itens[0];if(perto(x.q,obs.q)&&perto(x.p,obs.p)){x.cf.q=x.cf.p='a'}}
itens.forEach(x=>{delete x.f;delete x.k});
/* sem comprador: o "Contato" do cabeçalho (fora do bloco do fornecedor), depois o comprador do último pedido deste fornecedor */
if(!comp){const r=achar([/\bCONTATO\b/,/\bATENDENTE\b/,/\bAT(?:T|N)\.?\s*:/],vNome,{abaixo:false,nao:/ASS\.?\s*$/}).filter(x=>!(iF>=0&&x.k>=iF&&x.k<fimF)&&!(kF>=0&&x.k>=kF&&x.k<=kF+4)&&zona(x.k)!=='X');
 if(r.length){comp=r[0].v;cf.comp='m'}}
if(!comp&&cnpj&&typeof PED!=='undefined'&&Array.isArray(PED)){const ant=PED.filter(p=>p&&p.comp&&String(p.cnpj||'').replace(/\D/g,'')===cnpj.replace(/\D/g,'')).pop();if(ant){comp=ant.comp;cf.comp='b';notas.push('comprador repetido do último pedido deste fornecedor')}}
if(/^[A-ZÀ-Ú ]+$/.test(comp))comp=tCase(comp);
const r={num,emi,comp,forn,cod,cnpj,prev,itens,cf,notas};
if(ls.join('').trim()&&!forn&&!cnpj&&!/(PEDIDO|ORDEM)\s+DE\s+COMPRAS?|PURCHASE\s+ORDER|\bP\.?O\.?\s*(?:N[O°º.]*|#)/.test(T))r.aviso='Este PDF não parece um pedido de compra (não achei fornecedor, CNPJ nem "pedido de compra"). Confira se anexou o arquivo certo.';r.falt=[['num','nº do pedido'],['comp','comprador'],['forn','fornecedor'],['cnpj','CNPJ'],['prev','data prevista']].filter(([k])=>!r[k]).map(x=>x[1]);if(!itens[0].prod||!itens[0].q||!itens[0].p)r.falt.push('produto/quantidade/preço');
r.rev=[['num','nº do pedido'],['emi','emissão'],['comp','comprador'],['forn','fornecedor'],['cnpj','CNPJ'],['prev','data prevista']].filter(([k])=>r[k]&&cf[k]&&cf[k]!=='a').map(x=>x[1]);
if(itens.some(x=>Object.values(x.cf).some(v=>v&&v!=='a')))r.rev.push('itens');
return r}
