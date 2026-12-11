<script>
/* v2.3 · Estoque real e rastreabilidade de lotes (Projeto 4)
   - Tela Estoque e lotes: saldo por material e por lote, entrada, inventário, movimentos, rastreabilidade e cadastro
   - Recebimento do pedido de compra dá entrada no estoque com lote do fornecedor, validade e temperatura de chegada
   - Formulário de separação dá baixa na MP e nos condimentos da OP, usando primeiro o lote que vence primeiro
   - MRP e alertas usam o saldo real (enquanto não houver nenhum lançamento, ficam os números digitados)
   Tabelas: pcp_materiais, estoque_lotes, estoque_movimentos (supabase/schema_estoque.sql). */
(()=>{
let MAT=null,LOT=[],MOV=[],canal23=null;
const E={aba:'saldo',mat:'',busca:'',inv:'',movMat:'',fMat:''};
const MAN=Object.fromEntries(Object.entries(M).map(([k,m])=>[k,m.est]));   /* estoque digitado (antes do estoque real) */
const COND_MAT={mix:'temp',sal:'sal'};                                       /* condimentos do formulário que têm estoque */
const n3=v=>(+v||0).toLocaleString('pt-BR',{maximumFractionDigits:3});
const kgs=v=>(+v||0).toLocaleString('pt-BR',{maximumFractionDigits:2})+' kg';
const perf=()=>window.AuthGuard&&AuthGuard.perfil?AuthGuard.perfil():null;
const setor=()=>window.AuthGuard&&AuthGuard.setor?AuthGuard.setor():null;
const REG={entrada:[['pcp','compras'],['estoque','pedidos']],saida:[['pcp','producao'],['estoque','formulario']],estorno:[['pcp','producao'],['estoque','formulario']],
 ajuste:[['pcp','compras'],['estoque']],cadastro:[['pcp','compras'],['estoque']]};
/* espelho de public.pcp_pode_estoque (só para mostrar ou esconder botões; o banco decide) */
const podeE=a=>{const s=setor();if(s==='admin')return true;const r=REG[a],p=perf();return !!(r&&p&&r[0].includes(s)&&(p.telas||[]).some(t=>r[1].includes(t)))};
const semPerm=a=>{toast('Sem permissão: o setor '+(window.AuthGuard?AuthGuard.area():'')+' não pode '+({entrada:'lançar entrada no estoque',saida:'dar baixa no estoque',estorno:'desfazer a baixa',ajuste:'ajustar o estoque',cadastro:'cadastrar materiais'}[a])+'.');return false};
const ativoReal=()=>MOV.length>0;
const matNome=k=>{const m=(MAT||[]).find(x=>x.id===k);return m?m.nome:(M[k]?M[k].n:k)};
const mats=todos=>(MAT||Object.keys(M).map((k,i)=>({id:k,nome:M[k].n,dias_aviso:7,ativo:true,ordem:i}))).filter(m=>todos||m.ativo).sort((a,b)=>a.ordem-b.ordem||a.nome.localeCompare(b.nome));
const diasAte=d=>d?Math.round((Date.parse(d+'T12:00:00')-Date.parse(hojeISO()+'T12:00:00'))/864e5):null;
const avisoDe=m=>{const x=(MAT||[]).find(y=>y.id===m);return x?+x.dias_aviso:7};
const stVal=l=>{const d=diasAte(l.validade);if(d==null)return {c:'',t:'sem validade'};if(d<0)return {c:'bad',t:'vencido há '+(-d)+(d===-1?' dia':' dias'),v:1};if(d<=avisoDe(l.material))return {c:'e23wa',t:d===0?'vence hoje':'vence em '+d+(d===1?' dia':' dias'),p:1};return {c:'good',t:'vence em '+d+' dias'}};
const fefo=(a,b)=>(a.validade||'9999')<(b.validade||'9999')?-1:(a.validade||'9999')>(b.validade||'9999')?1:a.recebido_em<b.recebido_em?-1:a.recebido_em>b.recebido_em?1:a.seq-b.seq;
const lotesDe=k=>LOT.filter(l=>l.material===k&&l.saldo>0).sort(fefo);
const saldoMat=k=>LOT.filter(l=>l.material===k).reduce((s,l)=>s+l.saldo,0);
const lotePorId=id=>LOT.find(l=>l.id===id);
const baixaDe=op=>MOV.filter(m=>m.chave==='sep:'+op&&m.tipo==='saida'&&!m.estornado);
const num=id=>{const e=document.getElementById(id);return e?nBR(e.value):0};
const val=id=>{const e=document.getElementById(id);return e?String(e.value).trim():''};
const lt23=x=>({...limpa(x),saldo:+x.saldo||0,qtd_entrada:+x.qtd_entrada||0,temp_chegada:x.temp_chegada==null?null:+x.temp_chegada,seq:+x.seq||0});
const mv23=x=>({...limpa(x),qtd:+x.qtd||0,saldo_lote:x.saldo_lote==null?null:+x.saldo_lote,seq:+x.seq||0});

/* MRP: com estoque real, M[k].est = saldo dos lotes; antes do primeiro lançamento, vale o número digitado */
function aplicaM(){const r=ativoReal();Object.keys(M).forEach(k=>{M[k].est=r?saldoMat(k):(+MAN[k]||0)})}
EST.mat=[()=>MAN,v=>{Object.entries(v||{}).forEach(([k,e])=>{if(k in M)MAN[k]=e});aplicaM()}];

/* palpite do material pelo nome do produto do pedido de compra */
function palpite(t){t=String(t||'').toUpperCase().normalize('NFD').replace(/[̀-ͯ]/g,'');
 if(/PERU/.test(t))return 'peru';
 if(/TEMPERO|MIX|CONDIMENT/.test(t))return 'temp';
 if(/\bSAL\b/.test(t))return 'sal';
 if(/SUIN|PORC|PERNIL|LOMBO|BARRIGA|PANCETA|BACON|PALETA/.test(t))return 'suino';
 if(/BOVIN|BOI|CUPIM|MAMINHA|LAGARTO|PICANHA|FRALDINHA|ACEM|ALCATRA|PEITO BOV|COSTELA BOV|CONTRAFILE|PATINHO|CHULETA/.test(t))return 'bovino';
 if(/FRANGO|AVE|GALINHA|COXA|SOBRECOXA|ASA|PEITO|FILE DE PEITO|CHESTER/.test(t))return 'ave';
 return ''}

/* ---------- banco ---------- */
async function carrega23(){if(!sb)return;
 const r=await Promise.all([sb.from('pcp_materiais').select('id,nome,un,dias_aviso,ativo,ordem'),
  tudo(()=>sb.from('estoque_lotes').select('id,material,lote_forn,fornecedor,nf,pedido_id,pedido_num,validade,temp_chegada,recebido_em,qtd_entrada,saldo,obs,seq').order('seq',{ascending:true})).catch(e=>({erro:e})),
  tudo(()=>sb.from('estoque_movimentos').select('id,lote_id,material,tipo,qtd,saldo_lote,op_id,chave,motivo,data,estornado,seq,criado_em').order('seq',{ascending:true})).catch(e=>({erro:e}))]);
 if(!r[0].error&&r[0].data)MAT=limpa(r[0].data);else console.warn('materiais',r[0].error);
 if(Array.isArray(r[1]))LOT=r[1].map(lt23);else console.warn('lotes',r[1].erro);
 if(Array.isArray(r[2]))MOV=r[2].map(mv23);else console.warn('movimentos',r[2].erro);
 aplicaM()}
const c0=window.nuvemCarrega;window.nuvemCarrega=async function(){const x=await c0.apply(this,arguments);try{await carrega23()}catch(e){console.warn('2.3',e)}return x};
const o0=window.nuvemOuve;window.nuvemOuve=function(){const x=o0.apply(this,arguments);try{
 const ao=(c,t,f)=>c.on('postgres_changes',{event:'*',schema:'public',table:t},ev=>{try{if(ev.new&&Object.keys(ev.new).length){f(ev.new);aplicaM();nuvemRedesenha()}}catch(e){console.error(e)}});
 let c=sb.channel('pcp23');
 c=ao(c,'pcp_materiais',r=>{if(!MAT)MAT=[];const v=limpa(r),i=MAT.findIndex(m=>m.id===r.id);if(i>=0)MAT[i]=v;else MAT.push(v)});
 c=ao(c,'estoque_lotes',r=>{const i=LOT.findIndex(l=>l.id===r.id);if(r.deleted_at){if(i>=0)LOT.splice(i,1);return}const v=lt23(r);if(i>=0)LOT[i]=v;else LOT.push(v)});
 c=ao(c,'estoque_movimentos',r=>{const i=MOV.findIndex(m=>m.id===r.id);if(r.deleted_at){if(i>=0)MOV.splice(i,1);return}const v=mv23(r);if(i>=0)MOV[i]=v;else{MOV.push(v);MOV.sort((a,b)=>a.seq-b.seq)}});
 canal23=c.subscribe()}catch(e){console.warn('2.3 ao vivo',e)}return x};
const erro=(e,k)=>{if(AuthGuard.sessaoExpirada(e)){toast(AuthGuard.msgErro(e,k));setTimeout(sair,1500);return}
 toast(e&&e.code==='42501'&&e.message&&!/row-level|permission denied/i.test(e.message)?e.message:AuthGuard.msgErro(e,k))};
let OCUP=false;const umaVez=async f=>{if(OCUP)return;OCUP=true;try{await f()}finally{OCUP=false}};
const depois=async msg=>{try{await carrega23()}catch(e){console.warn(e)}if(msg)toast(msg);render()};

/* ---------- ações ---------- */
async function entrada(o){const {data,error}=await sb.rpc('pcp_estoque_entrada',{p_id:o.id||uid(),p_material:o.mat,p_qtd:o.kg,p_lote_forn:o.lote,p_validade:o.val||null,
  p_temp:o.temp==null||o.temp===''?null:+o.temp,p_fornecedor:o.forn||null,p_nf:o.nf||null,p_data:o.data||null,p_pedido_id:o.ped||null,p_pedido_num:o.pnum||null,p_obs:o.obs||null});
 return {data,error}}
window.e23Aba=a=>{E.aba=a;render()};
window.e23Set=(k,v)=>{E[k]=v;render()};
window.e23Entrada=()=>umaVez(async()=>{if(!podeE('entrada'))return semPerm('entrada');
 const o={mat:val('e23m'),kg:num('e23k'),lote:val('e23l'),val:val('e23v'),temp:val('e23t').replace(',','.'),forn:val('e23f'),nf:val('e23n'),data:val('e23d'),obs:val('e23o')};
 if(!o.mat)return toast('Escolha o material');if(!(o.kg>0))return toast('Informe a quantidade em kg');if(!o.lote)return toast('Informe o lote do fornecedor');
 if(!o.val&&!confirm23v())return;
 const {error}=await entrada(o);if(error)return erro(error,'est');
 feed.unshift({a:'Almoxarifado',t:`Entrada no estoque: ${kgs(o.kg)} de ${matNome(o.mat)}, lote ${o.lote}${o.forn?' ('+o.forn+')':''}${o.val?', validade '+dBR(o.val):''}.`,h:now()});
 E.fMat=o.mat;await depois('Entrada lançada no estoque')});
let AVV=0;const confirm23v=()=>{if(Date.now()-AVV<6000)return true;AVV=Date.now();toast('Lote sem data de validade. Clique de novo para lançar assim mesmo.');return false};
window.e23Ajuste=lid=>umaVez(async()=>{if(!podeE('ajuste'))return semPerm('ajuste');const l=lotePorId(lid);if(!l)return;
 const c=document.getElementById('e23c_'+lid),m=val('e23mt_'+lid);if(!c||String(c.value).trim()==='')return toast('Informe a quantidade contada');const q=nBR(c.value);
 if(q<0)return toast('Quantidade contada inválida');if(!m)return toast('Escolha o motivo do ajuste');
 const {data,error}=await sb.rpc('pcp_estoque_ajustar',{p_id:uid(),p_lote:lid,p_contado:q,p_motivo:m});if(error)return erro(error,'est');
 const d=+data.qtd||0;await depois(d?`Ajuste lançado: ${d>0?'+':''}${kgs(d)} no lote ${l.lote_forn}`:'Contagem conferida: sem diferença')});
window.e23Baixar=op=>umaVez(async()=>{if(!podeE('saida'))return semPerm('saida');const it=itensSep(op);if(!it.length)return toast('Nada para baixar nesta OP');
 const env=it.map(x=>({material:x.mat,kg:+x.kg.toFixed(3),lote:val(`e23bl_${op}_${x.mat}`)||null}));
 const {data,error}=await sb.rpc('pcp_estoque_baixar',{p_chave:'sep:'+op,p_op:op,p_itens:env});if(error)return erro(error,'est');
 if(!data.ja)feed.unshift({a:'Almoxarifado',t:`Baixa da separação da ${op}: ${env.map(x=>kgs(x.kg)+' de '+matNome(x.material)).join('; ')}.`,h:now()});
 await depois(data.ja?'Esta separação já tinha baixa no estoque':'Baixa feita no estoque')});
let EST0=null;window.e23Estornar=op=>umaVez(async()=>{if(!podeE('estorno'))return semPerm('estorno');
 if(EST0!==op){EST0=op;setTimeout(()=>{EST0=null},5000);return toast('Clique de novo em Desfazer baixa para confirmar')}EST0=null;
 const {error}=await sb.rpc('pcp_estoque_estornar',{p_chave:'sep:'+op,p_motivo:'desfeito na tela'});if(error)return erro(error,'est');
 feed.unshift({a:'Almoxarifado',t:`Baixa da separação da ${op} desfeita: a matéria-prima voltou para os mesmos lotes.`,h:now()});await depois('Baixa desfeita')});
window.e23MatSalva=(id,campo,v)=>umaVez(async()=>{if(!podeE('cadastro'))return semPerm('cadastro');
 const {error}=await sb.from('pcp_materiais').update({[campo]:v}).eq('id',id).select('id').single();if(error)return erro(error,'est');await depois('Material atualizado')});
window.e23MatNovo=()=>umaVez(async()=>{if(!podeE('cadastro'))return semPerm('cadastro');const n=limpa(val('e23mn'));if(!n)return toast('Informe o nome do material');
 let id=n.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,'_').replace(/^_|_$/g,'').slice(0,20)||'mat';
 if((MAT||[]).some(m=>m.id===id))id=(id.slice(0,16)+'_'+Math.random().toString(36).slice(2,5));
 const {error}=await sb.from('pcp_materiais').insert({id,nome:n.slice(0,60),dias_aviso:Math.max(0,Math.min(365,num('e23md')||7)),ordem:(MAT||[]).length+1});if(error)return erro(error,'est');await depois('Material cadastrado')});
window.e23Csv=()=>{const L=[['Material','Lote do fornecedor','Fornecedor','NF','Recebido em','Validade','Situação','Entrada (kg)','Saldo (kg)']];
 mats(true).forEach(m=>LOT.filter(l=>l.material===m.id&&l.saldo>0).sort(fefo).forEach(l=>L.push([m.nome,l.lote_forn,l.fornecedor||'',l.nf||'',dBR(l.recebido_em),l.validade?dBR(l.validade):'',stVal(l).t,n3(l.qtd_entrada),n3(l.saldo)])));
 const t=L.map(r=>r.map(c=>/[;"\n]/.test(String(c))?'"'+String(c).replace(/"/g,'""')+'"':c).join(';')).join('\n'),a=document.createElement('a');
 a.href=URL.createObjectURL(new Blob(['﻿'+t],{type:'text/csv;charset=utf-8'}));a.download='estoque-'+hojeISO()+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)};

/* ---------- separação: o que sai do estoque para cada OP do formulário ---------- */
function itensSep(op){const o=OPs.find(x=>x.id===op);if(!o)return [];const p=P[o.sku],mp=mpOP(o);if(mp==null)return [];
 const injKg=mp*(1-dOP(o))*iOP(o),it=[{mat:mk(p),kg:mp}];
 COND.forEach(c=>{const k=COND_MAT[c[2]];if(!k)return;const kg=Math.round(injKg*(+frm.rec[c[2]]||0))/100;if(kg>0){const j=it.find(x=>x.mat===k);if(j)j.kg+=kg;else it.push({mat:k,kg})}});
 return it.filter(x=>x.kg>0)}
function planoFefo(k,kg){const out=[];let f=kg;for(const l of lotesDe(k)){if(f<=0.0005)break;const t=Math.min(l.saldo,f);out.push({l,t});f-=t}return {out,falta:Math.max(0,f)}}
function cartaoSep(op){const o=OPs.find(x=>x.id===op);if(!o)return '';const b=baixaDe(op);
 if(b.length){const g={};b.forEach(m=>{(g[m.lote_id]=g[m.lote_id]||{m,kg:0}).kg+=-m.qtd});
  return `<div class="card e23sep ok"><div class="e23h"><b>${esc(op)} · ${esc(P[o.sku].n)}</b><span class="tag tg-ok">baixado no estoque</span></div>
<table class="mini">${Object.values(g).map(x=>{const l=lotePorId(x.m.lote_id)||{};return `<tr><td>${esc(matNome(x.m.material))}</td><td>lote <b>${esc(l.lote_forn||'—')}</b>${l.validade?' · val. '+dBR(l.validade):''}</td><td style="text-align:right"><b>${kgs(x.kg)}</b></td></tr>`}).join('')}</table>
<small style="color:var(--mut)">Baixa em ${dBR(b[0].data)}</small>${podeE('estorno')?` <button class="ghost" onclick="e23Estornar('${esc(op)}')">Desfazer baixa</button>`:''}</div>`}
 const it=itensSep(op);if(!it.length)return '';let ok=true;
 const rows=it.map(x=>{const L=lotesDe(x.mat),pl=planoFefo(x.mat,x.kg);if(pl.falta>0.0005)ok=false;
  const sug=pl.out.map(y=>`${esc(y.l.lote_forn)} (${kgs(y.t)}${y.l.validade?', val. '+dBR(y.l.validade):''})`).join(' + ');
  return `<tr><td>${esc(matNome(x.mat))}</td><td style="text-align:right;white-space:nowrap"><b>${kgs(x.kg)}</b></td>
<td><select id="e23bl_${esc(op)}_${esc(x.mat)}" aria-label="Lote de ${esc(matNome(x.mat))}"><option value="">Vence primeiro: ${sug||'sem saldo'}</option>${L.map(l=>`<option value="${esc(l.id)}" ${l.saldo+0.0005<x.kg?'disabled':''}>${esc(l.lote_forn)} · ${kgs(l.saldo)}${l.validade?' · val. '+dBR(l.validade):''}</option>`).join('')}</select></td>
<td class="${pl.falta>0.0005?'bad':'good'}" style="white-space:nowrap">${pl.falta>0.0005?'faltam '+kgs(pl.falta):'saldo ok'}</td></tr>`}).join('');
 return `<div class="card e23sep"><div class="e23h"><b>${esc(op)} · ${esc(P[o.sku].n)}</b><span class="tag tg-wa">falta dar baixa</span></div>
<div class="sc"><table class="mini"><tr><th>Material</th><th style="text-align:right">Sai</th><th>Lote</th><th></th></tr>${rows}</table></div>
${ok?'':'<div class="alert r">Falta saldo no estoque. Lance a entrada (ou o inventário) em <a href="#estoque">Estoque e lotes</a> antes da baixa.</div>'}
${podeE('saida')?`<button onclick="e23Baixar('${esc(op)}')" ${ok?'':'disabled'}>Dar baixa no estoque</button>`:''}</div>`}
const fm0=V.formulario;V.formulario=function(){let h=fm0.apply(this,arguments);try{if(!frm||!frm.ops||!frm.ops.length||!/fs-wrap/.test(h))return h;
 const c=frm.ops.map(x=>cartaoSep(x.id)).join('');if(!c)return h;
 return h+`<div class="noprint e23fs"><h3 style="margin:16px 0 8px">Baixa no estoque</h3><div class="grid c2">${c}</div></div>`}catch(e){console.warn('2.3 formulário',e);return h}};
/* assinatura da Produção dá baixa sozinha quando há saldo (com o lote que vence primeiro) */
const as0=window.assinar;window.assinar=function(k){const r=as0.apply(this,arguments);try{if(k==='prod'&&ativoReal()&&podeE('saida')&&frm.ops&&frm.ops[0]&&(sig[frm.ops[0].id]||{}).prod)setTimeout(autoBaixa,50)}catch(e){console.warn(e)}return r};
async function autoBaixa(){const ok=[],nao=[];for(const x of (frm.ops||[])){const op=x.id;if(baixaDe(op).length)continue;const it=itensSep(op);if(!it.length)continue;
 if(it.some(y=>planoFefo(y.mat,y.kg).falta>0.0005)){nao.push(op);continue}
 const {data,error}=await sb.rpc('pcp_estoque_baixar',{p_chave:'sep:'+op,p_op:op,p_itens:it.map(y=>({material:y.mat,kg:+y.kg.toFixed(3)}))});
 if(error){nao.push(op);console.warn(error);continue}if(!data.ja){ok.push(op);feed.unshift({a:'Almoxarifado',t:`Baixa da separação da ${op} feita na assinatura da Produção.`,h:now()})}}
 if(ok.length||nao.length)await depois(ok.length?'Baixa no estoque feita: '+ok.join(', ')+(nao.length?'. Sem saldo para '+nao.join(', '):''):'Sem saldo no estoque para dar baixa em '+nao.join(', '))}

/* ---------- pedidos de compra: recebimento dá entrada no estoque ---------- */
const cp0=window.cartaoPed;window.cartaoPed=function(p){let h=cp0.apply(this,arguments);try{if(!podeE('entrada'))return h;
 const id=esc(p.id),un=(p.itens||[]).map(x=>String(x.un||'').toUpperCase());
 const campos=`<label>Estoque<select id="rm_${id}"><option value="">Automático pelo produto</option>${mats().map(m=>`<option value="${esc(m.id)}">${esc(m.nome)}</option>`).join('')}<option value="-">Não entra no estoque</option></select></label><label>Lote do fornecedor<input id="rl_${id}" style="width:120px"></label><label>Validade<input type="date" id="rv_${id}"></label><label>Temp. chegada (°C)<input id="rt_${id}" inputmode="decimal" style="width:70px"></label>${un.some(u=>u!=='KG')?`<label>Kg no estoque<input id="rk_${id}" inputmode="decimal" style="width:90px" placeholder="kg"></label>`:''}`;
 const b=`<button onclick="receber('${p.id}')">Registrar</button>`;if(h.includes(b))h=h.replace(b,campos+b);return h}catch(e){console.warn('2.3 pedido',e);return h}};
const rc0=window.receber;window.receber=function(id){const p=PED.find(x=>x.id===id);if(!p||!podeE('entrada'))return rc0.apply(this,arguments);
 const i=+(document.getElementById('ri_'+id)?.value||0),it=p.itens[i]||{},sel=val('rm_'+id),mat=sel==='-'?'':(sel||palpite(it.prod)),lote=val('rl_'+id),vv=val('rv_'+id),tt=val('rt_'+id).replace(',','.'),
  q=nBR(val('rq_'+id)),kgE=String(it.un||'').toUpperCase()==='KG'?q:num('rk_'+id),d=val('rd_'+id),nf=val('rn_'+id);
 if(sel!=='-'){if(!mat)return toast('Escolha em qual material do estoque este produto entra (ou "Não entra no estoque")');
  if(!lote)return toast('Informe o lote do fornecedor para dar entrada no estoque');
  if(!(kgE>0)&&q>0)return toast('Informe quantos kg entram no estoque');
  if(tt&&isNaN(+tt))return toast('Temperatura de chegada inválida')}
 const n0=(p.rec||[]).length;const r=rc0.apply(this,arguments);
 if(sel!=='-'&&(p.rec||[]).length>n0){(async()=>{const {error}=await entrada({mat,kg:kgE,lote,val:vv,temp:tt,forn:p.forn,nf,data:d,ped:String(p.id),pnum:p.num||null});
  if(error){erro(error,'est');setTimeout(()=>toast('O recebimento foi registrado, mas a entrada no estoque não. Lance em Estoque e lotes › Entrada.'),2500);return}
  await depois(`Recebimento registrado e ${kgs(kgE)} de ${matNome(mat)} no estoque (lote ${lote})`)})()}
 return r};

/* ---------- MRP com estoque real ---------- */
V.materiais=()=>{const n=need(),r=ativoReal();
 return `<h2>Necessidade de matéria-prima</h2><p class="sub">MP = acabado ÷ (1 − % total) das OPs abertas.${r?' Estoque = saldo dos lotes em Estoque e lotes.':''}</p>
${r?'':`<div class="alert noprint">O estoque real ainda não começou: os números abaixo são os digitados. Lance o inventário inicial (uma entrada por lote) em <a href="#estoque"><b>Estoque e lotes</b></a> e o MRP passa a usar o saldo real.</div>`}
<div class="alert noprint" style="background:var(--bluesoft)">Pedidos de compra, recebimentos parciais e OTIF dos fornecedores ficam em <a href="#pedidos"><b>Pedidos de compra (OTIF)</b></a>.</div>
<div class="card sc"><table><tr><th>Material</th><th>Estoque (kg)</th><th>Necessário</th><th>Saldo</th><th>Vence primeiro</th><th class="noprint"></th></tr>${Object.keys(M).map(k=>{const s=M[k].est-n[k],L=lotesDe(k),v=L.find(l=>l.validade),st=v?stVal(v):null;
 return `<tr><td>${imgM(k)}${esc(M[k].n)}</td><td>${r?`<a href="#estoque" onclick="e23Set('mat','${k}')"><b>${fmt(M[k].est)}</b></a> <small style="color:var(--mut)">${L.length} lote(s)</small>`:`<input type="number" value="${+MAN[k]||0}" style="width:100px" onchange="e23Man('${k}',this.value)">`}</td><td>${fmt(n[k])}</td><td class="${s<0?'bad':'good'}"><b>${fmt(s)}</b></td>
<td>${v?`${esc(v.lote_forn)} · ${dBR(v.validade)} <small class="${st.c}">${st.t}</small>`:'<span style="color:var(--mut)">—</span>'}</td><td class="noprint">${s<0?`<button onclick="comprar('${k}',${Math.ceil(-s)})">Solicitar compra</button>`:'<span class="good">OK</span>'}</td></tr>`}).join('')}</table></div>`};
window.e23Man=(k,v)=>{MAN[k]=+v||0;aplicaM();render()};

/* ---------- tela Estoque e lotes ---------- */
const ABAS=[['saldo','Saldo'],['entrada','Entrada'],['inventario','Inventário'],['rastro','Rastreabilidade'],['mov','Movimentos'],['cad','Materiais']];
function abaSaldo(){const ms=mats(true).filter(m=>m.ativo||saldoMat(m.id)>0),sel=E.mat&&ms.some(m=>m.id===E.mat)?E.mat:'';
 const cards=ms.map(m=>{const L=lotesDe(m.id),s=saldoMat(m.id),venc=L.filter(l=>stVal(l).v).length,pert=L.filter(l=>stVal(l).p).length;
  return `<button type="button" class="e23m" aria-pressed="${sel===m.id}" onclick="e23Set('mat',E23sel('${m.id}'))"><span>${esc(m.nome)}</span><b>${kgs(s)}</b><small>${L.length} lote(s)${venc?` · <i class="bad">${venc} vencido(s)</i>`:''}${pert?` · <i class="e23wa">${pert} perto de vencer</i>`:''}</small></button>`}).join('');
 const L=(sel?LOT.filter(l=>l.material===sel&&l.saldo>0):LOT.filter(l=>l.saldo>0)).sort((a,b)=>a.material===b.material?fefo(a,b):mats(true).findIndex(m=>m.id===a.material)-mats(true).findIndex(m=>m.id===b.material));
 const first={};L.forEach(l=>{if(!(l.material in first))first[l.material]=l.id});
 return `<div class="e23ms">${cards}</div>
<div class="card sc"><div class="e23h"><h3 style="margin:0">${sel?'Lotes de '+esc(matNome(sel)):'Todos os lotes com saldo'}</h3><button class="ghost" onclick="e23Csv()">Baixar planilha (CSV)</button></div>
${L.length?`<table><tr><th>Material</th><th>Lote do fornecedor</th><th>Fornecedor · NF</th><th>Recebido</th><th>Validade</th><th style="text-align:right">Saldo</th><th></th></tr>${L.map(l=>{const st=stVal(l);return `<tr><td>${esc(matNome(l.material))}</td><td><b>${esc(l.lote_forn)}</b>${first[l.material]===l.id?' <span class="tag tg-ok" title="Usar primeiro: é o que vence primeiro">usar primeiro</span>':''}</td><td>${esc(l.fornecedor||'—')}${l.nf?' · NF '+esc(l.nf):''}${l.pedido_num?' · ped. '+esc(l.pedido_num):''}</td><td>${dBR(l.recebido_em)}${l.temp_chegada!=null?` <small style="color:var(--mut)">${String(l.temp_chegada).replace('.',',')} °C</small>`:''}</td><td>${l.validade?dBR(l.validade):'—'} <small class="${st.c}">${st.t}</small></td><td style="text-align:right;white-space:nowrap"><b>${kgs(l.saldo)}</b><br><small style="color:var(--mut)">de ${kgs(l.qtd_entrada)}</small></td><td><a href="javascript:void 0" onclick="e23Rastro('${esc(l.lote_forn)}')">rastrear</a></td></tr>`}).join('')}</table>`:`<p style="color:var(--mut)">${ativoReal()?'Nenhum lote com saldo.':'Nenhum lançamento ainda. Comece pelo inventário inicial: uma entrada para cada lote que está na câmara (aba Entrada).'}</p>`}</div>`}
window.E23sel=k=>E.mat===k?'':k;
window.e23Rastro=q=>{E.aba='rastro';E.busca=q;render()};
function abaEntrada(){if(!podeE('entrada'))return '<div class="card"><p>Seu setor não lança entradas no estoque.</p></div>';const h=hojeISO(),m=E.fMat||'';
 return `<div class="card"><h3>Entrada de matéria-prima</h3><p class="sub" style="margin-top:0">Use para o inventário inicial e para entradas que não vieram de um pedido de compra. Recebimento de pedido entra pela tela Pedidos de compra.</p>
<div class="row e23f"><label>Material<select id="e23m"><option value="">—</option>${mats().map(x=>`<option value="${esc(x.id)}" ${x.id===m?'selected':''}>${esc(x.nome)}</option>`).join('')}</select></label><label>Quantidade (kg)<input id="e23k" inputmode="decimal" style="width:110px"></label><label>Lote do fornecedor<input id="e23l" style="width:140px"></label><label>Validade<input type="date" id="e23v"></label><label>Temp. chegada (°C)<input id="e23t" inputmode="decimal" style="width:80px"></label></div>
<div class="row e23f"><label>Fornecedor<input id="e23f" style="width:220px"></label><label>NF<input id="e23n" style="width:100px"></label><label>Data da entrada<input type="date" id="e23d" value="${h}" max="${h}"></label><label>Observação<input id="e23o" style="width:220px" placeholder="ex.: inventário inicial"></label><button onclick="e23Entrada()">Lançar entrada</button></div></div>`}
const MOTS=['Contagem de inventário','Perda ou avaria','Vencido descartado','Devolução ao fornecedor','Correção de lançamento','Outros'];
function abaInv(){if(!podeE('ajuste'))return '<div class="card"><p>Seu setor não faz ajuste de inventário.</p></div>';const ms=mats(true),sel=E.inv||((ms.find(m=>saldoMat(m.id)>0)||ms[0]||{}).id||'');
 const L=LOT.filter(l=>l.material===sel&&l.saldo>0).sort(fefo);
 return `<div class="card sc"><h3>Inventário: contagem e ajuste</h3><div class="row"><label>Material<select onchange="e23Set('inv',this.value)">${ms.map(m=>`<option value="${esc(m.id)}" ${m.id===sel?'selected':''}>${esc(m.nome)}</option>`).join('')}</select></label></div>
${L.length?`<table><tr><th>Lote</th><th>Validade</th><th style="text-align:right">No sistema</th><th>Contado (kg)</th><th>Motivo</th><th></th></tr>${L.map(l=>`<tr><td><b>${esc(l.lote_forn)}</b><br><small style="color:var(--mut)">${esc(l.fornecedor||'')}</small></td><td>${l.validade?dBR(l.validade):'—'}</td><td style="text-align:right">${kgs(l.saldo)}</td><td><input id="e23c_${esc(l.id)}" inputmode="decimal" style="width:100px" value="${String(+l.saldo.toFixed(3)).replace('.',',')}"></td><td><select id="e23mt_${esc(l.id)}">${MOTS.map(x=>`<option>${x}</option>`).join('')}</select></td><td><button onclick="e23Ajuste('${esc(l.id)}')">Salvar contagem</button></td></tr>`).join('')}</table>`:'<p style="color:var(--mut)">Nenhum lote com saldo deste material.</p>'}
<small style="color:var(--mut)">Achou um lote que não está no sistema? Lance na aba Entrada. Diferença de contagem fica registrada no histórico com o motivo.</small></div>`}
function abaMov(){const sel=E.movMat,L=MOV.filter(m=>!sel||m.material===sel).slice(-300).reverse(),T={entrada:['Entrada','good'],saida:['Saída','bad'],ajuste:['Ajuste',''],estorno:['Estorno','']};
 return `<div class="card sc"><div class="e23h"><h3 style="margin:0">Movimentos</h3><label>Material <select onchange="e23Set('movMat',this.value)"><option value="">Todos</option>${mats(true).map(m=>`<option value="${esc(m.id)}" ${m.id===sel?'selected':''}>${esc(m.nome)}</option>`).join('')}</select></label></div>
${L.length?`<table><tr><th>Data</th><th>Tipo</th><th>Material</th><th>Lote</th><th style="text-align:right">kg</th><th style="text-align:right">Saldo do lote</th><th>OP · motivo</th></tr>${L.map(m=>{const l=lotePorId(m.lote_id)||{},t=T[m.tipo]||[m.tipo,''];return `<tr${m.estornado?' style="opacity:.55"':''}><td>${dBR(m.data)}</td><td>${t[0]}${m.estornado?' <small>(desfeita)</small>':''}</td><td>${esc(matNome(m.material))}</td><td>${esc(l.lote_forn||'—')}</td><td style="text-align:right" class="${m.qtd<0?'bad':m.qtd>0?'good':''}"><b>${m.qtd>0?'+':''}${n3(m.qtd)}</b></td><td style="text-align:right">${m.saldo_lote==null?'—':n3(m.saldo_lote)}</td><td>${m.op_id?esc(m.op_id)+' · ':''}${esc(m.motivo||'')}</td></tr>`}).join('')}</table>`:'<p style="color:var(--mut)">Nenhum movimento.</p>'}</div>`}
function abaCad(){const pc=podeE('cadastro');
 return `<div class="card sc"><h3>Materiais do estoque</h3><table><tr><th>Material</th><th>Aviso de validade (dias antes)</th><th>Ativo</th><th style="text-align:right">Saldo</th></tr>${mats(true).map(m=>`<tr><td>${pc?`<input value="${esc(m.nome)}" style="width:220px" onchange="e23MatSalva('${esc(m.id)}','nome',this.value.trim())">`:esc(m.nome)}</td><td>${pc?`<input type="number" min="0" max="365" value="${m.dias_aviso}" style="width:80px" onchange="e23MatSalva('${esc(m.id)}','dias_aviso',Math.max(0,Math.min(365,+this.value||0)))">`:m.dias_aviso}</td><td>${pc?`<input type="checkbox" ${m.ativo?'checked':''} onchange="e23MatSalva('${esc(m.id)}','ativo',this.checked)">`:(m.ativo?'sim':'não')}</td><td style="text-align:right">${kgs(saldoMat(m.id))}</td></tr>`).join('')}</table>
${pc?`<div class="row" style="margin-top:10px"><label>Novo material<input id="e23mn" style="width:220px" placeholder="ex.: Fécula de mandioca"></label><label>Aviso (dias)<input id="e23md" type="number" value="7" style="width:80px"></label><button onclick="e23MatNovo()">Cadastrar</button></div>`:''}
<small style="color:var(--mut)">Os materiais MP Aves, Peru, Suínos, Bovinos e Tempero são os mesmos do MRP. Material que não é mais usado fica desativado (não é apagado).</small></div>`}

/* rastreabilidade: OP / lote do acabado → lotes de MP; lote do fornecedor → OPs */
function rastro(q){q=String(q||'').trim();if(!q)return '';const Q=q.toUpperCase(),dig=q.replace(/\D/g,'');
 const ops=OPs.filter(o=>o.id.toUpperCase()===Q||(dig&&(nOP(o)===dig||(o.dt&&loteOP(o)===dig)))),lots=LOT.filter(l=>l.lote_forn.toUpperCase().includes(Q)||(l.nf&&l.nf.toUpperCase()===Q));
 let h='';
 ops.forEach(o=>{const b=MOV.filter(m=>m.op_id===o.id&&m.tipo==='saida'&&!m.estornado),g={};b.forEach(m=>{(g[m.lote_id]=g[m.lote_id]||{m,kg:0}).kg+=-m.qtd});
  h+=`<div class="card e23r"><h3>${esc(o.id)} · ${esc(P[o.sku].n)}</h3><p class="sub" style="margin-top:0">Lote do acabado <b>${o.dt?loteOP(o):'—'}</b> · produção ${o.dt?dBR(o.dt):'—'} · ${esc(o.st)} · ${fmt(o.pr)} de ${fmt(o.qtd)} kg</p>
${b.length?`<div class="sc"><table class="mini"><tr><th>Material</th><th>Lote do fornecedor</th><th>Fornecedor</th><th>NF · pedido</th><th>Recebido · temp.</th><th>Validade</th><th style="text-align:right">Usado</th></tr>${Object.values(g).map(x=>{const l=lotePorId(x.m.lote_id)||{};return `<tr><td>${esc(matNome(x.m.material))}</td><td><b>${esc(l.lote_forn||'—')}</b></td><td>${esc(l.fornecedor||'—')}</td><td>${l.nf?'NF '+esc(l.nf):'—'}${l.pedido_num?' · ped. '+esc(l.pedido_num):''}</td><td>${dBR(l.recebido_em)}${l.temp_chegada!=null?' · '+String(l.temp_chegada).replace('.',',')+' °C':''}</td><td>${l.validade?dBR(l.validade):'—'}</td><td style="text-align:right"><b>${kgs(x.kg)}</b></td></tr>`}).join('')}</table></div>`:'<p class="bad">Esta OP ainda não tem baixa de matéria-prima no estoque.</p>'}</div>`});
 lots.forEach(l=>{const b=MOV.filter(m=>m.lote_id===l.id&&m.tipo==='saida'&&!m.estornado),g={};b.forEach(m=>{(g[m.op_id]=g[m.op_id]||{op:m.op_id,kg:0,d:m.data}).kg+=-m.qtd});
  h+=`<div class="card e23r"><h3>Lote ${esc(l.lote_forn)} · ${esc(matNome(l.material))}</h3><p class="sub" style="margin-top:0">${esc(l.fornecedor||'fornecedor não informado')}${l.nf?' · NF '+esc(l.nf):''}${l.pedido_num?' · pedido '+esc(l.pedido_num):''} · recebido ${dBR(l.recebido_em)}${l.temp_chegada!=null?' a '+String(l.temp_chegada).replace('.',',')+' °C':''} · validade ${l.validade?dBR(l.validade):'—'} · entrou ${kgs(l.qtd_entrada)}, saldo <b>${kgs(l.saldo)}</b></p>
${b.length?`<div class="sc"><table class="mini"><tr><th>OP</th><th>Produto</th><th>Lote do acabado</th><th>Produção</th><th>Situação</th><th style="text-align:right">MP usada</th></tr>${Object.values(g).map(x=>{const o=OPs.find(y=>y.id===x.op);return `<tr><td><a href="javascript:void 0" onclick="e23Rastro('${esc(x.op)}')">${esc(x.op)}</a></td><td>${o?esc(P[o.sku].n):'—'}</td><td><b>${o&&o.dt?loteOP(o):'—'}</b></td><td>${o&&o.dt?dBR(o.dt):'—'}</td><td>${o?esc(o.st):'—'}</td><td style="text-align:right"><b>${kgs(x.kg)}</b></td></tr>`}).join('')}</table></div>`:'<p style="color:var(--mut)">Este lote ainda não foi usado em nenhuma OP.</p>'}</div>`});
 return h||`<div class="card"><p>Nada encontrado para <b>${esc(q)}</b>. Procure pelo número da OP (ex.: OP-2693 ou 2693), pelo lote do produto acabado (como sai no formulário) ou pelo lote do fornecedor.</p></div>`}
function abaRastro(){return `<div class="card"><h3>Rastreabilidade</h3><div class="row"><label style="flex:1">OP, lote do produto acabado ou lote do fornecedor<input id="e23q" value="${esc(E.busca)}" style="width:100%;min-width:240px" onkeydown="if(event.key==='Enter')e23Set('busca',this.value)"></label><button onclick="e23Set('busca',document.getElementById('e23q').value)">Buscar</button></div>
<small style="color:var(--mut)">Do acabado para trás: lotes de MP, fornecedor, NF, validade e temperatura. Do lote do fornecedor para frente: em quais OPs e lotes de acabado ele entrou. Os clientes de cada lote dependem dos dados de expedição, que ficam no i9.</small></div>${rastro(E.busca)}`}
V.estoque=()=>{const s=E.aba,al=[];LOT.filter(l=>l.saldo>0).forEach(l=>{const st=stVal(l);if(st.v||st.p)al.push(`<li class="${st.v?'bad':'e23wa'}"><b>${esc(matNome(l.material))}</b> lote ${esc(l.lote_forn)}: ${st.t} (${dBR(l.validade)}), saldo ${kgs(l.saldo)}</li>`)});
 return `<h2>Estoque e lotes</h2><p class="sub">${ativoReal()?'Saldo real de matéria-prima por lote.':'Estoque real ainda não iniciado.'} O sistema oficial da empresa continua sendo o i9.</p>
${al.length?`<div class="alert"><b>Validade</b><ul class="e23al">${al.join('')}</ul></div>`:''}
<div class="e23tabs" role="tablist">${ABAS.map(([k,t])=>`<button type="button" role="tab" aria-selected="${k===s}" onclick="e23Aba('${k}')">${t}</button>`).join('')}</div>
${{saldo:abaSaldo,entrada:abaEntrada,inventario:abaInv,rastro:abaRastro,mov:abaMov,cad:abaCad}[s]()}`};

/* ---------- Painel: lotes vencidos ou perto de vencer ---------- */
const pn0=V.painel;V.painel=function(){let h=pn0.apply(this,arguments);try{const L=LOT.filter(l=>l.saldo>0).map(l=>[l,stVal(l)]).filter(x=>x[1].v||x[1].p).sort((a,b)=>fefo(a[0],b[0]));
 if(L.length)h+=`<div class="card e23pn"><h3>Validade da matéria-prima</h3><ul class="e23al">${L.slice(0,6).map(([l,st])=>`<li class="${st.v?'bad':'e23wa'}"><b>${esc(matNome(l.material))}</b> lote ${esc(l.lote_forn)}: ${st.t}, saldo ${kgs(l.saldo)}</li>`).join('')}</ul><a href="#estoque">Ver estoque e lotes</a></div>`}catch(e){console.warn('2.3 painel',e)}return h};
aplicaM();
})();
</script>
