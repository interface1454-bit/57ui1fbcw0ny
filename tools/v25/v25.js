<script>
/* v2.5 · Plano sugerido pela carteira de pedidos (Projeto 6)
   - Tela Carteira de pedidos: pedidos de clientes lançados à mão ou importados de planilha (colar do Excel ou arquivo CSV)
   - Plano sugerido: necessidade = pedidos + previsão + estoque de segurança − estoque de acabado − OPs abertas,
     produzindo o mais perto possível da entrega sem passar da capacidade de cada setor; o PCP aprova, ajusta ou recusa
   - Simulação "e se": encaixar um pedido urgente e ver quais OPs planejadas mudam de dia
   - Exportar para o i9: arquivo CSV das OPs com colunas, separador e datas ajustáveis na tela
   - Parâmetros: estoque de acabado, estoque de segurança, lote mínimo, múltiplo e histórico de vendas para a previsão
   Tabelas: carteira_pedidos, vendas_semanais, plano_produtos, plano_config, plano_sugestoes, i9_exportacoes
   (supabase/schema_carteira.sql). */
(()=>{
let CART=[],VEND=[],PPROD={},CFG=null,SUGD=[],EXP=[],canal25=null;
const W={aba:'',filtro:'abertos',q:'',imp:null,impTxt:'',vimp:null,vimpTxt:'',sel:{},ed:{},sim:null,simR:null,expSel:{},expSo:true,lay:false,novo:false,pq:'',verRec:false};
const CFG0={horizonte_sem:4,antecedencia:1,usar_previsao:true,ajuste_prev_pct:0,i9_layout:{sep:';',dec:',',data:'dd/mm/aaaa',cab:true,colunas:[
 {campo:'op',titulo:'OP'},{campo:'sku',titulo:'Codigo produto'},{campo:'produto',titulo:'Descricao'},{campo:'kg',titulo:'Quantidade (kg)'},
 {campo:'mp',titulo:'Quantidade MP (kg)'},{campo:'dia',titulo:'Data producao'},{campo:'setor',titulo:'Setor'},{campo:'pedidos',titulo:'Pedidos'}]}};
const CAMPOS=[['op','Número da OP'],['sku','Código do produto'],['produto','Descrição do produto'],['kg','Quantidade de acabado (kg)'],['mp','Quantidade de MP (kg)'],
 ['dia','Data de produção'],['setor','Setor'],['status','Situação da OP'],['pedidos','Pedidos de clientes'],['clientes','Clientes'],['entrega','Primeira entrega']];
const cfg=()=>CFG||CFG0;
const perf=()=>window.AuthGuard&&AuthGuard.perfil?AuthGuard.perfil():null;
const setor=()=>window.AuthGuard&&AuthGuard.setor?AuthGuard.setor():null;
/* espelho de public.pcp_pode_plano (só mostra/esconde botões; quem decide é o banco) */
const REGP={carteira:[['pcp','comercial'],['carteira']],parametros:[['pcp'],['carteira','plano']],decidir:[['pcp'],['carteira','plano']],exportar:[['pcp'],['carteira','plano','ordens']]};
const podeP=a=>{const s=setor();if(s==='admin')return true;const r=REGP[a],p=perf();return !!(r&&p&&r[0].includes(s)&&(p.telas||[]).some(t=>r[1].includes(t)))};
const semPerm=a=>{toast('Sem permissão: o setor '+(window.AuthGuard?AuthGuard.area():'')+' não pode '+({carteira:'lançar pedidos de clientes',parametros:'mudar os parâmetros do plano',decidir:'aprovar o plano sugerido',exportar:'exportar OPs para o i9'}[a])+'.');return false};
const val=id=>{const e=document.getElementById(id);return e?String(e.value).trim():''};
const kg0=v=>fmt(+v||0)+' kg';
const dBR=t=>t?t.slice(8,10)+'/'+t.slice(5,7)+'/'+t.slice(0,4):'—';
const nomeP=sku=>P[sku]?P[sku].n:sku;
const curto=sku=>P[sku]?nm({sku}):sku;
const erro=(e,k)=>{if(AuthGuard.sessaoExpirada&&AuthGuard.sessaoExpirada(e)){toast(AuthGuard.msgErro(e,k));setTimeout(sair,1500);return}
 toast(e&&e.code==='42501'&&e.message&&!/row-level|permission denied/i.test(e.message)?e.message:(AuthGuard.msgErro?AuthGuard.msgErro(e,k):'Não foi possível salvar'))};
let OCUP=false;const umaVez=async f=>{if(OCUP)return;OCUP=true;try{await f()}finally{OCUP=false}};
const cart25=x=>({...limpa(x),kg:+x.kg||0,item:+x.item||1,op_ids:Array.isArray(x.op_ids)?x.op_ids.map(limpa):[],seq:+x.seq||0});
const pp25=x=>({sku:x.sku,estoque_kg:+x.estoque_kg||0,estoque_em:x.estoque_em||null,seguranca_kg:+x.seguranca_kg||0,lote_min_kg:+x.lote_min_kg||0,multiplo_kg:+x.multiplo_kg||10});
const pp=sku=>PPROD[sku]||{sku,estoque_kg:0,estoque_em:null,seguranca_kg:0,lote_min_kg:0,multiplo_kg:10};

/* ---------- banco ---------- */
async function carrega25(){if(!sb)return;const ini=addD(hoje(),-560);
 const r=await Promise.all([
  tudo(()=>sb.from('carteira_pedidos').select('id,numero,item,cliente,sku,kg,entrega,situacao,urgente,origem,op_ids,obs,seq,criado_em').order('seq',{ascending:true})).catch(e=>({erro:e})),
  tudo(()=>sb.from('vendas_semanais').select('sku,semana,kg').gte('semana',ini).order('semana',{ascending:true})).catch(e=>({erro:e})),
  sb.from('plano_produtos').select('sku,estoque_kg,estoque_em,seguranca_kg,lote_min_kg,multiplo_kg'),
  sb.from('plano_config').select('horizonte_sem,antecedencia,usar_previsao,ajuste_prev_pct,i9_layout').eq('id',1).maybeSingle(),
  sb.from('plano_sugestoes').select('id,sku,setor,dia_sugerido,kg_sugerido,status,dia_aprovado,kg_aprovado,op_id,motivo,criado_em').gte('criado_em',addD(hoje(),-60)).order('criado_em',{ascending:true}),
  sb.from('i9_exportacoes').select('id,ops,linhas,arquivo,criado_em,criado_por').order('criado_em',{ascending:false}).limit(300)]);
 if(Array.isArray(r[0]))CART=r[0].map(cart25);else console.warn('carteira',r[0].erro);
 if(Array.isArray(r[1]))VEND=r[1].map(x=>({sku:x.sku,semana:x.semana,kg:+x.kg||0}));else console.warn('vendas',r[1].erro);
 if(Array.isArray(r[2].data)){PPROD={};r[2].data.forEach(x=>PPROD[x.sku]=pp25(x))}
 if(r[3].data){const c=r[3].data;CFG={horizonte_sem:+c.horizonte_sem||4,antecedencia:c.antecedencia==null?1:+c.antecedencia,usar_previsao:c.usar_previsao!==false,ajuste_prev_pct:+c.ajuste_prev_pct||0,
  i9_layout:c.i9_layout&&Array.isArray(c.i9_layout.colunas)&&c.i9_layout.colunas.length?limpa(c.i9_layout):CFG0.i9_layout}}
 if(Array.isArray(r[4].data))SUGD=r[4].data.map(x=>({...limpa(x),kg_sugerido:+x.kg_sugerido||0,kg_aprovado:x.kg_aprovado==null?null:+x.kg_aprovado}));
 if(Array.isArray(r[5].data))EXP=limpa(r[5].data)}
const c0=window.nuvemCarrega;window.nuvemCarrega=async function(){const x=await c0.apply(this,arguments);try{await carrega25()}catch(e){console.warn('2.5',e)}return x};
const o0=window.nuvemOuve;window.nuvemOuve=function(){const x=o0.apply(this,arguments);try{
 const ao=(c,t,f)=>c.on('postgres_changes',{event:'*',schema:'public',table:t},ev=>{try{if(ev.new&&Object.keys(ev.new).length){f(ev.new);nuvemRedesenha()}}catch(e){console.error(e)}});
 let c=sb.channel('pcp25');
 c=ao(c,'carteira_pedidos',r=>{const i=CART.findIndex(p=>p.id===r.id);if(r.deleted_at){if(i>=0)CART.splice(i,1);return}const v=cart25(r);if(i>=0)CART[i]=v;else CART.push(v)});
 c=ao(c,'plano_produtos',r=>{PPROD[r.sku]=pp25(r)});
 c=ao(c,'plano_config',r=>{CFG={horizonte_sem:+r.horizonte_sem||4,antecedencia:+r.antecedencia,usar_previsao:r.usar_previsao!==false,ajuste_prev_pct:+r.ajuste_prev_pct||0,i9_layout:r.i9_layout&&Array.isArray(r.i9_layout.colunas)?limpa(r.i9_layout):cfg().i9_layout}});
 c=ao(c,'plano_sugestoes',r=>{if(!SUGD.some(s=>s.id===r.id))SUGD.push({...limpa(r),kg_sugerido:+r.kg_sugerido||0,kg_aprovado:r.kg_aprovado==null?null:+r.kg_aprovado})});
 c=ao(c,'i9_exportacoes',r=>{if(!EXP.some(e=>e.id===r.id))EXP.unshift(limpa(r))});
 canal25=c.subscribe()}catch(e){console.warn('2.5 ao vivo',e)}return x};
const depois=async msg=>{try{await carrega25()}catch(e){console.warn(e)}if(msg)toast(msg);render()};

/* ---------- motor do plano ---------- */
/* último dia de produção que ainda entrega no dia e (antecedência = dias de produção entre produzir e entregar) */
function ultimoDia(e,ant){let t=e,n=0;if(ant<=0){for(let i=0;i<30;i++){if(diaProd(t))return t;t=addD(t,-1)}return addD(e,-1)}
 for(let i=0;i<60;i++){t=addD(t,-1);if(diaProd(t)){n++;if(n>=ant)return t}}return addD(e,-ant)}
const prox=t=>{let x=addD(t,1);for(let i=0;i<30&&!diaProd(x);i++)x=addD(x,1);return x};
const t0=()=>prox(hoje());                                       /* SUPOSIÇÃO: o plano sugerido começa no próximo dia de produção */
const fimH=()=>addD(segDe(hoje()),7*cfg().horizonte_sem-1);
const diasH=()=>{const r=[];for(let t=t0(),e=fimH();t<=e;t=addD(t,1))if(diaProd(t))r.push(t);return r};
/* previsão: média das vendas da mesma semana do ano anterior e das vizinhas (±1), com o ajuste % do PCP */
function previsao(sku,w){const b=addD(w,-364),v=[-7,0,7].map(d=>{const s=addD(b,d),x=VEND.find(y=>y.sku===sku&&y.semana===s);return x?x.kg:null}).filter(x=>x!=null);
 if(!v.length)return null;return v.reduce((a,b)=>a+b,0)/v.length*(1+(+cfg().ajuste_prev_pct||0)/100)}
const temHist=sku=>VEND.some(v=>v.sku===sku);
const abertos=()=>CART.filter(p=>p.situacao==='aberto');
const opsDe=pid=>{const p=CART.find(x=>x.id===pid);return p?p.op_ids.filter(id=>OPs.some(o=>o.id===id)):[]};
const arred=(k,par)=>{const m=Math.max(1,+par.multiplo_kg||10);return Math.max(+par.lote_min_kg||0,Math.ceil(k/m-1e-9)*m)};
/* carga já programada por setor e dia (OPs existentes) */
function cargaBase(){const L={};OPs.forEach(o=>{if(!o.dt||o.st==='Concluída')return;const k=o.s+'|'+o.dt;L[k]=(L[k]||0)+Math.max(0,o.qtd-(o.st==='Em produção'?o.pr:0))});return L}
/* necessidades líquidas por produto, em ordem de data */
function necessidades(extra){const C=cfg(),ant=+C.antecedencia||0,fim=fimH(),hj=hoje(),out=[];
 const peds=abertos().filter(p=>P[p.sku]&&p.entrega<=fim).concat(extra?[extra]:[]);
 const skus=new Set(peds.map(p=>p.sku));Object.values(PPROD).forEach(x=>{if(x.seguranca_kg>0&&P[x.sku])skus.add(x.sku)});
 /* previsão a partir da próxima semana; vence na quarta (a venda se espalha pela semana) */
 const semanas=[];for(let w=addD(segDe(hj),7);w<=fim;w=addD(w,7))semanas.push(w);
 if(C.usar_previsao)new Set(VEND.map(v=>v.sku)).forEach(s=>{if(P[s]&&!P[s].ina)skus.add(s)});
 skus.forEach(sku=>{const par=pp(sku),ev=[];
  peds.filter(p=>p.sku===sku).forEach(p=>ev.push({due:p.entrega<t0()?t0():p.entrega,kg:p.kg,tipo:'pedido',ped:p,urg:!!p.urgente}));
  if(C.usar_previsao)semanas.forEach(w=>{const f=previsao(sku,w);if(f==null)return;const pw=peds.filter(p=>p.sku===sku&&p.entrega>=w&&p.entrega<=addD(w,6)).reduce((a,p)=>a+p.kg,0),x=f-pw;
   if(x>=1)ev.push({due:addD(w,2),kg:x,tipo:'previsao',sem:w,prev:f})});
  ev.sort((a,b)=>a.due<b.due?-1:a.due>b.due?1:(b.urg-a.urg));
  if(par.seguranca_kg>0)ev.push({due:ev.length?ev[0].due:fim,kg:par.seguranca_kg,tipo:'seguranca'});
  if(!ev.length)return;ev.sort((a,b)=>a.due<b.due?-1:a.due>b.due?1:(b.urg-a.urg)||(a.tipo==='seguranca')-(b.tipo==='seguranca'));
  const opsA=OPs.filter(o=>o.sku===sku&&o.st!=='Concluída').map(o=>({dt:o.dt,kg:Math.max(0,o.qtd-o.pr)}));
  let dem=0,sug=0,pend=[];
  ev.forEach(e=>{dem+=e.kg;pend.push(e);const lim=ultimoDia(e.due,ant);
   const sup=par.estoque_kg+opsA.filter(o=>o.dt<=lim).reduce((a,o)=>a+o.kg,0)+sug,falta=dem-sup;
   if(falta>0.5){const kg=arred(falta,par);sug+=kg;
    out.push({sku,s:P[sku].g,due:e.due,lim,kg,falta,urg:pend.some(x=>x.urg),ev:pend.slice(),
     motivo:{pedidos:pend.filter(x=>x.tipo==='pedido').reduce((a,x)=>a+x.kg,0),previsao:pend.filter(x=>x.tipo==='previsao').reduce((a,x)=>a+x.kg,0),
      seguranca:pend.filter(x=>x.tipo==='seguranca').reduce((a,x)=>a+x.kg,0),estoque:par.estoque_kg,ops:opsA.filter(o=>o.dt<=lim).reduce((a,o)=>a+o.kg,0)}});pend=[]}});
 });
 out.sort((a,b)=>a.due<b.due?-1:a.due>b.due?1:(b.urg-a.urg)||(a.lim<b.lim?-1:1));return out}
/* coloca cada necessidade no dia mais perto da entrega que ainda tem capacidade; o que não cabe vai antes, e só depois atrasa */
function encaixa(nec,L){const D=diasH(),res=[];
 nec.forEach(n=>{const cap=capDia(n.s),livre=t=>cap>0?Math.max(0,cap-(L[n.s+'|'+t]||0)):Infinity;let resto=n.kg;const parts=[];
  const antes=D.filter(t=>t<=n.lim).reverse(),depois=D.filter(t=>t>n.lim);
  const inteiro=antes.find(t=>livre(t)>=resto);
  if(inteiro){parts.push([inteiro,resto]);resto=0}
  else for(const t of antes){if(resto<=0)break;const l=livre(t);if(l<50)continue;const q=Math.min(l,resto);parts.push([t,q]);resto-=q}
  let atraso=false,acima=false;
  if(resto>0)for(const t of depois){if(resto<=0)break;const l=livre(t);if(l<50)continue;const q=Math.min(l,resto);parts.push([t,q]);resto-=q;atraso=true}
  if(resto>0){const t=antes[0]||D[D.length-1]||t0();parts.push([t,resto]);acima=true;resto=0}
  parts.forEach(([t,q])=>{L[n.s+'|'+t]=(L[n.s+'|'+t]||0)+q;
   res.push({id:n.sku+'|'+t+'|'+n.due,sku:n.sku,s:n.s,dia:t,kg:Math.round(q),due:n.due,lim:n.lim,atraso:t>n.lim,acima:acima&&t===parts[parts.length-1][0],urg:n.urg,
    peds:n.ev.filter(e=>e.tipo==='pedido'&&!e.ped.sim).map(e=>e.ped.id),ev:n.ev,motivo:n.motivo,parte:parts.length>1})})});
 return res}
const recusadas=()=>{const lim=addD(hoje(),-7);return new Set(SUGD.filter(s=>s.status==='recusada'&&s.criado_em.slice(0,10)>=lim&&s.motivo&&s.motivo.chave).map(s=>s.motivo.chave))};
function planoSugerido(){const L=cargaBase(),R=recusadas(),todas=encaixa(necessidades(),L);
 return {sug:todas.filter(s=>!R.has(s.id)),rec:todas.filter(s=>R.has(s.id)),L}}

/* simulação: pedido urgente; se o dia não tem capacidade, empurra OPs planejadas do mesmo setor para o próximo dia com folga */
function simular(q){const ant=+cfg().antecedencia||0,p=P[q.sku],s=p.g,cap=capDia(s),D=diasH(),L=cargaBase();
 const due=q.ent<t0()?t0():q.ent,lim=ultimoDia(due,ant),antes=D.filter(t=>t<=lim).reverse(),livre=t=>cap>0?cap-(L[s+'|'+t]||0):Infinity;
 const venc=o=>{const ps=CART.filter(c=>c.situacao==='aberto'&&c.op_ids.includes(o.id));if(!ps.length)return null;return ps.map(c=>c.entrega).sort()[0]};
 let dia=antes.find(t=>livre(t)>=q.kg),mov=[],acima=false,atrasoU=false;
 if(!dia){dia=antes[0];if(!dia){dia=D.find(t=>livre(t)>=q.kg)||D[0]||t0();atrasoU=true}
  if(livre(dia)<q.kg){let precisa=q.kg-Math.max(0,livre(dia));
   const mv=OPs.filter(o=>o.s===s&&o.dt===dia&&o.st==='Planejada').map(o=>({o,v:venc(o)})).sort((a,b)=>(a.v||'9999')>(b.v||'9999')?-1:(a.v||'9999')<(b.v||'9999')?1:b.o.qtd-a.o.qtd);
   for(const {o,v} of mv){if(precisa<=0)break;const dest=D.find(t=>t>dia&&livre(t)>=o.qtd);if(!dest)continue;
    L[s+'|'+dia]-=o.qtd;L[s+'|'+dest]=(L[s+'|'+dest]||0)+o.qtd;precisa-=o.qtd;
    const lv=v?ultimoDia(v,ant):null;mov.push({id:o.id,sku:o.sku,kg:o.qtd,de:dia,para:dest,venc:v,atrasa:!!(lv&&dest>lv)})}
   if(precisa>0)acima=true}}
 L[s+'|'+dia]=(L[s+'|'+dia]||0)+q.kg;
 return {q,s,dia,due,lim,mov,acima,atraso:atrasoU||dia>lim,cap,carga:L[s+'|'+dia]}}

/* ---------- leitura de planilha (colar do Excel ou CSV) ---------- */
const normH=t=>String(t||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
function linhasDe(txt){txt=String(txt||'').replace(/^﻿/,'').replace(/\r\n?/g,'\n');const prim=txt.split('\n').find(l=>l.trim())||'';
 const sep=['\t',';',','].map(c=>[c,prim.split(c).length]).sort((a,b)=>b[1]-a[1])[0][0];const out=[];let row=[],cel='',aspas=false;
 for(let i=0;i<txt.length;i++){const ch=txt[i];
  if(aspas){if(ch==='"'){if(txt[i+1]==='"'){cel+='"';i++}else aspas=false}else cel+=ch;continue}
  if(ch==='"'&&cel==='')aspas=true;else if(ch===sep){row.push(cel);cel=''}else if(ch==='\n'){row.push(cel);out.push(row);row=[];cel=''}else cel+=ch}
 if(cel!==''||row.length){row.push(cel);out.push(row)}return out.filter(r=>r.some(c=>String(c).trim()))}
const DIG={};const digSku=()=>{if(!Object.keys(DIG).length)Object.keys(P).forEach(k=>DIG[k.replace(/\D/g,'')]=k);return DIG};
function acharSku(cod,desc){cod=String(cod||'').trim();if(P[cod])return cod;const d=cod.replace(/\D/g,'');if(d&&digSku()[d])return DIG[d];
 if(d&&d.length<11){const z=Object.keys(DIG).filter(k=>k.endsWith(d)&&k.length-d.length<=2);if(z.length===1)return DIG[z[0]]}
 const n=normH(desc);if(n){const f=Object.values(P).filter(p=>normH(p.n)===n);if(f.length===1)return f[0].c}return null}
function dataDe(v){v=String(v||'').trim();let m;
 if((m=/^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v)))return m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0');
 if((m=/^(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{2,4})$/.exec(v))){const y=m[3].length===2?'20'+m[3]:m[3];return y+'-'+m[2].padStart(2,'0')+'-'+m[1].padStart(2,'0')}
 if(/^\d{5}(\.\d+)?$/.test(v)){const n=Math.floor(+v);if(n>30000&&n<80000){const d=new Date(Date.UTC(1899,11,30)+n*864e5);return d.toISOString().slice(0,10)}}
 return null}
const okData=t=>!!t&&!isNaN(Date.parse(t+'T12:00:00'))&&dIso(t).getDate()===+t.slice(8,10);
const COLS={
 carteira:[['numero',/^(n |no |num|numero|pedido|nr|nro|doc|documento|ped)/],['item',/^(item|seq|linha)\b/],['cliente',/(cliente|razao|destinat|comprador)/],
  ['sku',/(codigo|^cod\b|^cod |sku|referencia|^ref\b|cod produto|produto cod)/],['desc',/(descricao|^produto$|^produto |^item desc|mercadoria)/],
  ['kg',/(kg|quant|qtd|qtde|peso|volume)/],['entrega',/(entrega|^data|prazo|previs|embarque|faturamento)/],['obs',/(obs|observ)/]],
 vendas:[['sku',/(codigo|^cod\b|^cod |sku|referencia|^ref\b|cod produto)/],['desc',/(descricao|^produto$|^produto )/],['semana',/(semana|data|emissao|faturamento|dia|mes)/],['kg',/(kg|quant|qtd|qtde|peso|volume|vendido)/]]};
function mapear(cab,tipo){const m={},h=cab.map(normH);COLS[tipo].forEach(([k,re])=>{const i=h.findIndex((x,j)=>re.test(x)&&!Object.values(m).includes(j));if(i>=0)m[k]=i});return m}
function lerCarteira(txt){const L=linhasDe(txt);if(L.length<2)return {erro:'Cole a planilha com a linha de títulos e pelo menos um pedido.'};
 const m=mapear(L[0],'carteira'),falta=['numero','kg','entrega'].filter(k=>m[k]==null).concat(m.sku==null&&m.desc==null?['sku']:[]);
 if(falta.length)return {erro:'Não achei a(s) coluna(s): '+falta.map(k=>({numero:'número do pedido',kg:'quantidade (kg)',entrega:'data de entrega',sku:'código do produto'}[k])).join(', ')+'. Confira os títulos da primeira linha.'};
 const it={},ok=[],ruins=[];
 L.slice(1).forEach((r,i)=>{const g=k=>m[k]==null?'':String(r[m[k]]==null?'':r[m[k]]).trim(),num=g('numero'),sku=acharSku(g('sku'),g('desc')),kg=nBR(g('kg')),ent=dataDe(g('entrega'));
  const e=!num?'sem número do pedido':!sku?'produto não encontrado ('+(g('sku')||g('desc')||'vazio')+')':!(kg>0)?'quantidade inválida':!ent||!okData(ent)?'data de entrega inválida':null;
  if(e){ruins.push({n:i+2,e});return}
  const ch=num.toLowerCase()+'|'+sku;let item=m.item!=null?parseInt(g('item'))||0:0;if(!item){it[ch]=(it[ch]||0)+1;item=it[ch]}
  ok.push({numero:num.slice(0,40),item,cliente:g('cliente').slice(0,120)||null,sku,kg:Math.round(kg*1000)/1000,entrega:ent,obs:g('obs').slice(0,300)||null})});
 return {ok,ruins,m}}
function lerVendas(txt){const L=linhasDe(txt);if(L.length<2)return {erro:'Cole a planilha com a linha de títulos e pelo menos uma venda.'};
 const m=mapear(L[0],'vendas'),falta=['semana','kg'].filter(k=>m[k]==null).concat(m.sku==null&&m.desc==null?['sku']:[]);
 if(falta.length)return {erro:'Não achei a(s) coluna(s): '+falta.map(k=>({semana:'data ou semana',kg:'quantidade (kg)',sku:'código do produto'}[k])).join(', ')+'.'};
 const ag={},ruins=[];let n=0;
 L.slice(1).forEach((r,i)=>{const g=k=>m[k]==null?'':String(r[m[k]]==null?'':r[m[k]]).trim(),sku=acharSku(g('sku'),g('desc')),kg=nBR(g('kg')),d=dataDe(g('semana'));
  const e=!sku?'produto não encontrado ('+(g('sku')||g('desc')||'vazio')+')':!(kg>=0)||g('kg')===''?'quantidade inválida':!d||!okData(d)?'data inválida':null;
  if(e){ruins.push({n:i+2,e});return}n++;const w=segDe(d),k=sku+'|'+w;ag[k]=(ag[k]||0)+kg});
 return {ok:Object.entries(ag).map(([k,kg])=>{const [sku,semana]=k.split('|');return {sku,semana,kg:Math.round(kg*1000)/1000}}),ruins,linhas:n}}

/* ---------- ações ---------- */
window.c25Aba=a=>{W.aba=a;render()};
window.c25Set=(k,v)=>{W[k]=v;render()};
window.c25Imp=()=>{const t=document.getElementById('c25it');W.impTxt=t?t.value:'';const r=lerCarteira(W.impTxt);if(r.erro){W.imp=null;toast(r.erro)}else W.imp=r;render()};
window.c25Arq=(inp,tipo)=>{const f=inp.files[0];if(!f)return;if(f.size>5*1024*1024)return toast('Arquivo grande demais (máximo 5 MB)');
 if(/\.xlsx?$/i.test(f.name))return toast('Abra a planilha no Excel e use Salvar como → CSV, ou copie as linhas e cole aqui');
 const r=new FileReader();r.onload=()=>{let t=String(r.result);if(/�/.test(t)){const r2=new FileReader();r2.onload=()=>{fim(String(r2.result))};r2.readAsText(f,'windows-1252');return}fim(t)};
 const fim=t=>{if(tipo==='v'){W.vimpTxt=t;const x=lerVendas(t);if(x.erro){W.vimp=null;toast(x.erro)}else W.vimp=x}else{W.impTxt=t;const x=lerCarteira(t);if(x.erro){W.imp=null;toast(x.erro)}else W.imp=x}render()};
 r.readAsText(f,'utf-8')};
window.c25ImpGravar=()=>umaVez(async()=>{if(!podeP('carteira'))return semPerm('carteira');const x=W.imp;if(!x||!x.ok.length)return toast('Nada para gravar');
 toast('Gravando '+x.ok.length+' linha(s)…');const lote='imp-'+new Date().toISOString().slice(0,16);let tot={novos:0,atualizados:0,iguais:0};
 for(let i=0;i<x.ok.length;i+=2000){const {data,error}=await sb.rpc('pcp_carteira_importar',{p_itens:x.ok.slice(i,i+2000),p_origem:'planilha',p_lote:lote});if(error)return erro(error,'cart');
  ['novos','atualizados','iguais'].forEach(k=>tot[k]+=+(data&&data[k])||0)}
 W.imp=null;W.impTxt='';feed.unshift({a:'Comercial',t:`Carteira importada: ${tot.novos} pedido(s) novo(s), ${tot.atualizados} atualizado(s).`,h:now()});
 await depois(`Carteira importada: ${tot.novos} novo(s), ${tot.atualizados} atualizado(s), ${tot.iguais} sem mudança`)});
window.c25Novo=()=>umaVez(async()=>{if(!podeP('carteira'))return semPerm('carteira');
 const num=limpa(val('c25n')),cli=limpa(val('c25c')),sku=val('c25s'),kg=nBR(val('c25k')),ent=val('c25e'),urg=!!(document.getElementById('c25u')||{}).checked;
 if(!num)return toast('Informe o número do pedido');if(!P[sku])return toast('Escolha o produto');if(!(kg>0))return toast('Informe a quantidade em kg');if(!okData(ent))return toast('Escolha a data de entrega');
 const item=CART.filter(p=>p.numero.toLowerCase()===num.toLowerCase()&&p.sku===sku).reduce((a,p)=>Math.max(a,p.item),0)+1;
 const {error}=await sb.from('carteira_pedidos').insert({id:(num.toLowerCase()+'|'+sku+'|'+item).slice(0,80),numero:num.slice(0,40),item,cliente:cli.slice(0,120)||null,sku,kg,entrega:ent,urgente:urg,origem:'manual'});
 if(error)return erro(error,'cart');W.novo=false;await depois('Pedido '+num+' lançado')});
window.c25Sit=(id,s)=>umaVez(async()=>{if(!podeP('carteira'))return semPerm('carteira');const p=CART.find(x=>x.id===id);if(!p)return;
 const {data,error}=await sb.from('carteira_pedidos').update({situacao:s}).eq('id',id).select('id');if(error)return erro(error,'cart');if(!data||!data.length)return semPerm('carteira');
 await depois('Pedido '+p.numero+' '+({aberto:'reaberto',atendido:'marcado como atendido',cancelado:'cancelado'}[s]))});
window.c25Urg=id=>umaVez(async()=>{if(!podeP('carteira'))return semPerm('carteira');const p=CART.find(x=>x.id===id);if(!p)return;
 const {error}=await sb.from('carteira_pedidos').update({urgente:!p.urgente}).eq('id',id);if(error)return erro(error,'cart');await depois()});
window.c25Cfg=(k,v)=>umaVez(async()=>{if(!podeP('parametros'))return semPerm('parametros');const c={...cfg()};
 if(k==='horizonte_sem'){v=Math.round(+v);if(!(v>=1&&v<=8))return toast('Horizonte de 1 a 8 semanas')}
 if(k==='antecedencia'){v=Math.round(+v);if(!(v>=0&&v<=10))return toast('Antecedência de 0 a 10 dias')}
 if(k==='ajuste_prev_pct'){v=nBR(v);if(!(v>=-90&&v<=300))return toast('Ajuste da previsão de −90% a 300%')}
 if(k==='usar_previsao')v=!!v;
 const {data,error}=await sb.from('plano_config').update({[k]:v}).eq('id',1).select('id');if(error)return erro(error,'cfg');if(!data||!data.length)return semPerm('parametros');
 c[k]=v;CFG=c;W.sel={};toast('Parâmetro do plano salvo');render()});
/* aprovar: cria as OPs (mesmas regras do Plano semanal) e registra a decisão; recusar só registra */
window.c25Aprovar=()=>umaVez(async()=>{if(!podeP('decidir')||!AuthGuard.podeGravar('ops',['pcp']))return semPerm('decidir');
 const {sug}=planoSugerido(),esc_=sug.filter(s=>W.sel[s.id]);if(!esc_.length)return toast('Marque as sugestões que quer aprovar');
 const reg=[],novas=[];
 for(const s of esc_){const e=W.ed[s.id]||{},kg=e.kg!=null?e.kg:s.kg,dia=e.dia||s.dia;if(!(kg>0))return toast('Quantidade inválida em '+curto(s.sku));if(!diaProd(dia))return toast('Escolha um dia com produção para '+curto(s.sku))}
 for(const s of esc_){const e=W.ed[s.id]||{},kg=Math.round(e.kg!=null?e.kg:s.kg),dia=e.dia||s.dia,id=novaOP(s.sku,kg,dia),o=OPs.find(x=>x.id===id);
  o.sug=1;const nums=[...new Set(s.peds.map(pid=>(CART.find(c=>c.id===pid)||{}).numero).filter(Boolean))];if(nums.length)o.ped=nums.join(', ').slice(0,200);
  novas.push(id);const aj=kg!==s.kg||dia!==s.dia;
  reg.push({id:uid(),rodada:hoje(),sku:s.sku,setor:s.s,dia_sugerido:s.dia,kg_sugerido:s.kg,status:aj?'ajustada':'aceita',dia_aprovado:dia,kg_aprovado:kg,op_id:id,pedidos:s.peds,
   motivo:{chave:s.id,entrega:s.due,...s.motivo}})}
 feed.unshift({a:'PCP',t:`Plano sugerido: ${novas.length} OP(s) aprovada(s) (${novas.join(', ')}).`,h:now()});
 W.sel={};W.ed={};render();
 await new Promise(r=>setTimeout(r,900));
 const {error}=await sb.rpc('pcp_sugestao_decidir',{p_itens:reg});if(error){console.warn(error);toast('As OPs foram criadas, mas o registro da aprovação falhou: '+(error.message||''));return}
 await depois(`${novas.length} OP(s) criada(s) no plano: ${novas.join(', ')}`)});
window.c25Recusar=()=>umaVez(async()=>{if(!podeP('decidir'))return semPerm('decidir');const {sug}=planoSugerido(),esc_=sug.filter(s=>W.sel[s.id]);if(!esc_.length)return toast('Marque as sugestões que quer recusar');
 const reg=esc_.map(s=>({id:uid(),rodada:hoje(),sku:s.sku,setor:s.s,dia_sugerido:s.dia,kg_sugerido:s.kg,status:'recusada',motivo:{chave:s.id,entrega:s.due,...s.motivo}}));
 const {error}=await sb.rpc('pcp_sugestao_decidir',{p_itens:reg});if(error)return erro(error,'sug');W.sel={};await depois(`${reg.length} sugestão(ões) recusada(s); voltam em 7 dias se a necessidade continuar`)});
window.c25Sel=(id,v)=>{W.sel[id]=v;const b=document.getElementById('c25ns');if(b)b.textContent=Object.values(W.sel).filter(Boolean).length};
window.c25SelT=v=>{const {sug}=planoSugerido();W.sel={};if(v)sug.forEach(s=>W.sel[s.id]=true);render()};
window.c25Ed=(id,k,v)=>{const e=W.ed[id]=W.ed[id]||{};if(k==='kg'){const n=nBR(v);if(n>0)e.kg=n;else delete e.kg}else e[k]=v;W.sel[id]=true;render()};
window.c25Sim=()=>{const sku=val('c25ss'),kg=nBR(val('c25sk')),ent=val('c25se');if(!P[sku])return toast('Escolha o produto');if(!(kg>0))return toast('Informe a quantidade em kg');if(!okData(ent))return toast('Escolha a data de entrega');
 W.sim={sku,kg,ent,cli:limpa(val('c25sc')),num:limpa(val('c25sn'))};W.simR=simular(W.sim);render()};
window.c25SimAplicar=()=>umaVez(async()=>{const r=W.simR;if(!r)return;if(!AuthGuard.podeGravar('ops',['pcp'])||!podeP('decidir'))return semPerm('decidir');
 for(const m of r.mov){const o=OPs.find(x=>x.id===m.id);if(o&&o.st==='Planejada'&&o.dt===m.de){o.dt=m.para;o.d=dCompat(m.para)}}
 const id=novaOP(r.q.sku,Math.round(r.q.kg),r.dia),o=OPs.find(x=>x.id===id);o.sug=1;o.urg=1;if(r.q.num)o.ped=r.q.num.slice(0,40);
 feed.unshift({a:'PCP',t:`Pedido urgente encaixado: ${id} em ${rotDia(r.dia)} (${fmt(r.q.kg)} kg de ${nomeP(r.q.sku)})${r.mov.length?'; '+r.mov.map(m=>m.id+' → '+rotDia(m.para)).join(', '):''}.`,h:now()});
 W.simR=null;W.sim=null;render();
 if(r.q.num&&podeP('carteira')){await new Promise(x=>setTimeout(x,900));const num=r.q.num.slice(0,40),item=CART.filter(p=>p.numero.toLowerCase()===num.toLowerCase()&&p.sku===r.q.sku).reduce((a,p)=>Math.max(a,p.item),0)+1;
  const {error}=await sb.from('carteira_pedidos').insert({id:(num.toLowerCase()+'|'+r.q.sku+'|'+item).slice(0,80),numero:num,item,cliente:r.q.cli||null,sku:r.q.sku,kg:r.q.kg,entrega:r.q.ent,urgente:true,origem:'simulacao',op_ids:[id]});
  if(error)console.warn(error)}
 await depois(`${id} criada em ${rotDia(r.dia)}${r.mov.length?' e '+r.mov.length+' OP(s) mudaram de dia':''}`)});
/* exportação para o i9 */
const exportadas=()=>{const m={};EXP.forEach(e=>(e.ops||[]).forEach(o=>{if(!m[o])m[o]=e.criado_em}));return m};
const opsExp=()=>OPs.filter(o=>o.st!=='Concluída'&&o.dt>=addD(hoje(),-7)).sort((a,b)=>a.dt<b.dt?-1:a.dt>b.dt?1:a.id<b.id?-1:1);
function celula(o,campo,L){const dec=L.dec||',',num=v=>{const s=(Math.round((+v||0)*1000)/1000).toString();return dec===','?s.replace('.',','):s};
 const data=t=>!t?'':L.data==='aaaa-mm-dd'?t:L.data==='dd/mm/aa'?t.slice(8,10)+'/'+t.slice(5,7)+'/'+t.slice(2,4):dBR(t);
 const ps=CART.filter(c=>c.op_ids.includes(o.id));
 switch(campo){case 'op':return o.id;case 'sku':return o.sku;case 'produto':return nomeP(o.sku);case 'kg':return num(o.qtd);case 'mp':{const m=mpOP(o);return m==null?'':num(Math.round(m))}
  case 'dia':return data(o.dt);case 'setor':return o.s;case 'status':return o.st;
  case 'pedidos':return ps.length?[...new Set(ps.map(c=>c.numero))].join(' '):(o.ped||'');case 'clientes':return [...new Set(ps.map(c=>c.cliente).filter(Boolean))].join(' / ');
  case 'entrega':return data(ps.map(c=>c.entrega).sort()[0]||'');default:return ''}}
function csvI9(ops){const L=cfg().i9_layout,sep=L.sep==='tab'?'\t':(L.sep||';'),cols=(L.colunas||[]).filter(c=>c&&c.campo);
 const q=v=>{v=String(v==null?'':v);if(/^[=+\-@]/.test(v)&&!/^-?\d/.test(v))v="'"+v;return v.includes(sep)||/["\n\r]/.test(v)?'"'+v.replace(/"/g,'""')+'"':v};
 const L2=[];if(L.cab!==false)L2.push(cols.map(c=>q(c.titulo||c.campo)).join(sep));ops.forEach(o=>L2.push(cols.map(c=>q(celula(o,c.campo,L))).join(sep)));return '﻿'+L2.join('\r\n')+'\r\n'}
window.c25ExpSel=(id,v)=>{W.expSel[id]=v;const b=document.getElementById('c25ne');if(b)b.textContent=Object.values(W.expSel).filter(Boolean).length};
window.c25ExpTodas=v=>{const ex=exportadas();W.expSel={};if(v)opsExp().filter(o=>!W.expSo||!ex[o.id]).forEach(o=>W.expSel[o.id]=true);render()};
window.c25Exportar=()=>umaVez(async()=>{if(!podeP('exportar'))return semPerm('exportar');const ops=opsExp().filter(o=>W.expSel[o.id]);if(!ops.length)return toast('Marque as OPs que vão para o i9');
 const nao=ops.filter(o=>!BASE['op:'+o.id]);if(nao.length)return toast('Espere salvar no banco: '+nao.map(o=>o.id).join(', ')+' ainda não foi gravada');
 const txt=csvI9(ops),nome='ops-i9-'+hoje()+'-'+new Date().toTimeString().slice(0,5).replace(':','h')+'.csv';
 const {error}=await sb.rpc('pcp_i9_exportar',{p_id:uid(),p_ops:ops.map(o=>o.id),p_linhas:ops.length,p_arquivo:nome,p_layout:cfg().i9_layout});if(error)return erro(error,'i9');
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([txt],{type:'text/csv;charset=utf-8'}));a.download=nome;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500);
 W.expSel={};await depois(ops.length+' OP(s) no arquivo '+nome)});
let LAY=null;const layAtual=()=>LAY||JSON.parse(JSON.stringify(cfg().i9_layout));
window.c25Lay=(k,v)=>{const L=layAtual();L[k]=k==='cab'?!!v:v;LAY=L;render()};
window.c25Col=(i,acao,v)=>{const L=layAtual(),c=L.colunas;if(acao==='sobe'&&i>0)[c[i-1],c[i]]=[c[i],c[i-1]];else if(acao==='desce'&&i<c.length-1)[c[i+1],c[i]]=[c[i],c[i+1]];
 else if(acao==='tira')c.splice(i,1);else if(acao==='titulo')c[i].titulo=limpa(String(v)).slice(0,40);else if(acao==='campo')c[i].campo=v;else if(acao==='nova')c.push({campo:v||'op',titulo:(CAMPOS.find(x=>x[0]===v)||['',''])[1]});LAY=L;render()};
window.c25LaySalvar=()=>umaVez(async()=>{if(!podeP('parametros'))return semPerm('parametros');const L=layAtual();if(!L.colunas.length)return toast('Escolha pelo menos uma coluna');
 const {data,error}=await sb.from('plano_config').update({i9_layout:L}).eq('id',1).select('id');if(error)return erro(error,'cfg');if(!data||!data.length)return semPerm('parametros');
 CFG={...cfg(),i9_layout:L};LAY=null;toast('Layout do i9 salvo');render()});
window.c25LayVolta=()=>{LAY=null;render()};
/* parâmetros por produto */
window.c25PP=(sku)=>umaVez(async()=>{if(!podeP('parametros'))return semPerm('parametros');const g=k=>nBR(val('c25p_'+k+'_'+sku.replace(/\W/g,'')));
 const v={sku,estoque_kg:g('e'),seguranca_kg:g('s'),lote_min_kg:g('l'),multiplo_kg:g('m')||10,estoque_em:hoje()};
 if([v.estoque_kg,v.seguranca_kg,v.lote_min_kg].some(x=>!(x>=0))||!(v.multiplo_kg>0))return toast('Valor inválido');
 const ja=!!PPROD[sku],{error}=ja?await sb.from('plano_produtos').update(v).eq('sku',sku):await sb.from('plano_produtos').insert(v);if(error)return erro(error,'pp');
 PPROD[sku]=pp25(v);toast('Parâmetros de '+curto(sku)+' salvos');render()});
window.c25PPadd=()=>{const s=val('c25pa');if(!P[s])return toast('Escolha o produto');if(!PPROD[s])PPROD[s]=pp25({sku:s,multiplo_kg:10});W.pq='';render()};
window.c25VImp=()=>{const t=document.getElementById('c25vt');W.vimpTxt=t?t.value:'';const r=lerVendas(W.vimpTxt);if(r.erro){W.vimp=null;toast(r.erro)}else W.vimp=r;render()};
window.c25VGravar=()=>umaVez(async()=>{if(!podeP('parametros'))return semPerm('parametros');const x=W.vimp;if(!x||!x.ok.length)return toast('Nada para gravar');
 for(let i=0;i<x.ok.length;i+=5000){const {error}=await sb.rpc('pcp_vendas_importar',{p_itens:x.ok.slice(i,i+5000),p_origem:'planilha '+hoje()});if(error)return erro(error,'vendas')}
 W.vimp=null;W.vimpTxt='';await depois(`Histórico gravado: ${x.ok.length} semana(s) de produto`)});

/* ---------- telas ---------- */
const aba=(k,t,n)=>`<button type="button" role="tab" aria-selected="${W.aba===k}" onclick="c25Aba('${k}')">${t}${n?` <span class="c25cnt">${n}</span>`:''}</button>`;
const cob=p=>{const ops=opsDe(p.id);if(ops.length)return `<span class="tag tg-ok">${ops.map(esc).join(', ')}</span>`;return ''};
function telaCarteira(){const hj=hoje(),A=abertos(),atr=A.filter(p=>p.entrega<hj),sem=A.filter(p=>!opsDe(p.id).length),k=A.reduce((a,p)=>a+p.kg,0),pc=podeP('carteira');
 const f=W.filtro,q=normH(W.q);let L=CART.filter(p=>f==='todos'?true:f==='abertos'?p.situacao==='aberto':f==='sem'?p.situacao==='aberto'&&!opsDe(p.id).length:f==='atrasados'?p.situacao==='aberto'&&p.entrega<hj:true);
 if(q)L=L.filter(p=>normH(p.numero+' '+(p.cliente||'')+' '+p.sku+' '+nomeP(p.sku)).includes(q));L=L.slice().sort((a,b)=>a.entrega<b.entrega?-1:a.entrega>b.entrega?1:a.seq-b.seq);
 const {sug,rec}=planoSugerido(),prevDe=p=>{const s=sug.find(x=>x.peds.includes(p.id));if(s)return `<span class="tag ${s.atraso||s.acima?'tg-at':'tg-bl'}" title="Ainda não aprovado">sugerido ${rotDia(s.dia)}${s.atraso?' (atrasa)':''}</span>`;
  if(rec.some(x=>x.peds.includes(p.id)))return '<span class="tag tg-wa">sugestão recusada</span>';return p.entrega<=fimH()?'<span class="tag tg-ok" title="O estoque e as OPs já programadas cobrem este pedido">coberto</span>':''};
 const imp=W.imp?`<div class="card c25imp"><h3>Conferir antes de gravar</h3><p>${W.imp.ok.length} pedido(s) prontos${W.imp.ruins.length?`, <b class="bad">${W.imp.ruins.length} linha(s) com problema</b> (ficam de fora)`:''}.</p>
  ${W.imp.ruins.length?`<ul class="c25ru">${W.imp.ruins.slice(0,8).map(r=>`<li>Linha ${r.n}: ${esc(r.e)}</li>`).join('')}${W.imp.ruins.length>8?`<li>… e mais ${W.imp.ruins.length-8}</li>`:''}</ul>`:''}
  <div class="sc"><table><tr><th>Pedido</th><th>Cliente</th><th>Produto</th><th>kg</th><th>Entrega</th><th></th></tr>${W.imp.ok.slice(0,30).map(r=>{const j=CART.find(c=>c.numero.toLowerCase()===r.numero.toLowerCase()&&c.sku===r.sku&&c.item===r.item);
   return `<tr><td>${esc(r.numero)}${r.item>1?' · '+r.item:''}</td><td>${esc(r.cliente||'—')}</td><td>${esc(curto(r.sku))}</td><td>${fmt(r.kg)}</td><td>${dBR(r.entrega)}</td><td>${j?(j.kg===r.kg&&j.entrega===r.entrega?'<span class="sub">igual</span>':'<span class="tag tg-wa">atualiza</span>'):'<span class="tag tg-ok">novo</span>'}</td></tr>`}).join('')}</table></div>
  ${W.imp.ok.length>30?`<p class="sub">… e mais ${W.imp.ok.length-30} linha(s).</p>`:''}
  <div class="row" style="margin-top:8px"><button onclick="c25ImpGravar()" ${W.imp.ok.length?'':'disabled'}>Gravar ${W.imp.ok.length} pedido(s)</button><button class="ghost" onclick="c25Set('imp',null)">Cancelar</button></div></div>`:'';
 return `<div class="grid k4 c25k"><div class="card kpi"><span>Pedidos abertos</span><b>${A.length}</b><i>${kg0(k)}</i></div>
 <div class="card kpi"><span>Sem OP</span><b class="${sem.length?'bad':'good'}">${sem.length}</b><i>${kg0(sem.reduce((a,p)=>a+p.kg,0))}</i></div>
 <div class="card kpi"><span>Entrega vencida</span><b class="${atr.length?'bad':'good'}">${atr.length}</b><i>marque como atendido o que já saiu</i></div>
 <div class="card kpi"><span>Próxima entrega</span><b>${A.length?rotDia(A.map(p=>p.entrega).sort().find(t=>t>=hj)||A[0].entrega):'—'}</b><i>&nbsp;</i></div></div>
 ${pc?`<div class="row c25acts"><button onclick="c25Set('novo',${!W.novo})">${W.novo?'Fechar':'+ Lançar pedido'}</button>
  <details class="c25det" ${W.impTxt&&!W.imp?'open':''}><summary class="ghost">Importar planilha</summary><div class="card">
  <textarea id="c25it" rows="5" placeholder="Cole aqui as linhas do Excel, com a linha de títulos:&#10;Pedido · Cliente · Código do produto · Kg · Data de entrega">${esc(W.impTxt)}</textarea>
  <div class="row" style="margin-top:6px"><button onclick="c25Imp()">Conferir</button><label class="ghost c25file">Escolher arquivo CSV<input type="file" accept=".csv,.txt,text/csv,text/plain" onchange="c25Arq(this,'c')"></label></div></div></details></div>`:''}
 ${W.novo&&pc?`<div class="card c25novo"><div class="row"><label>Pedido<input id="c25n" maxlength="40" placeholder="nº do pedido"></label><label>Cliente<input id="c25c" maxlength="120"></label>
  <label style="flex:2 1 260px">Produto<select id="c25s"><option value="">Escolha…</option>${opt(Object.values(P).filter(p=>!p.ina).map(p=>[p.c,p.c+' · '+p.n]))}</select></label>
  <label>Quantidade (kg)<input id="c25k" inputmode="decimal" style="width:110px"></label><label>Entrega<input id="c25e" type="date" min="${addD(hj,-30)}" value="${addD(hj,7)}"></label>
  <label class="c25ck"><input type="checkbox" id="c25u"> Urgente</label><button onclick="c25Novo()">Lançar</button></div></div>`:''}
 ${imp}
 <div class="row noprint" style="margin:8px 0"><div class="c25chips">${[['abertos','Abertos'],['sem','Sem OP'],['atrasados','Vencidos'],['todos','Todos']].map(([k,t])=>`<button class="${f===k?'':'ghost'}" onclick="c25Set('filtro','${k}')">${t}</button>`).join('')}</div>
  <input type="search" placeholder="Buscar pedido, cliente ou produto" value="${esc(W.q)}" oninput="W25q(this.value)" style="flex:1 1 220px"></div>
 <div class="card sc">${L.length?`<table class="c25t"><tr><th>Entrega</th><th>Pedido</th><th>Cliente</th><th>Produto</th><th>kg</th><th>Situação</th><th>OP</th>${pc?'<th class="noprint"></th>':''}</tr>
  ${L.map(p=>`<tr class="${p.situacao!=='aberto'?'c25off':''}"><td class="${p.situacao==='aberto'&&p.entrega<hj?'bad':''}">${rotDia(p.entrega)}${p.urgente?' <span class="tag tg-at">urgente</span>':''}</td><td>${esc(p.numero)}${p.item>1?' · '+p.item:''}</td><td>${esc(p.cliente||'—')}</td>
   <td>${imgC(P[p.sku]||{g:'Aves',n:''})} ${esc(curto(p.sku))}<br><small class="sub">${esc(p.sku)}</small></td><td>${fmt(p.kg)}</td>
   <td>${{aberto:'<span class="tag tg-wa">aberto</span>',atendido:'<span class="tag tg-ok">atendido</span>',cancelado:'<span class="tag">cancelado</span>'}[p.situacao]}</td>
   <td>${cob(p)||(p.situacao==='aberto'?prevDe(p)||'<span class="sub">—</span>':'')}</td>
   ${pc?`<td class="noprint c25btn">${p.situacao==='aberto'?`<button class="ghost" onclick="c25Sit('${esc(p.id)}','atendido')">Atendido</button><button class="ghost" onclick="c25Urg('${esc(p.id)}')">${p.urgente?'Não urgente':'Urgente'}</button><button class="ghost" onclick="c25Sit('${esc(p.id)}','cancelado')">Cancelar</button>`:`<button class="ghost" onclick="c25Sit('${esc(p.id)}','aberto')">Reabrir</button>`}</td>`:''}</tr>`).join('')}</table>`
  :`<p class="sub">${CART.length?'Nenhum pedido neste filtro.':'Nenhum pedido de cliente ainda. '+(pc?'Use “+ Lançar pedido” ou “Importar planilha”.':'O Comercial ou o PCP lançam os pedidos aqui.')}</p>`}</div>`}
window.W25q=v=>{W.q=v;clearTimeout(window.W25q.t);window.W25q.t=setTimeout(()=>{const a=document.activeElement,pos=a&&a.selectionStart;render();const e=document.querySelector('.c25k~.row input[type=search],input[type=search][oninput^="W25q"]');if(e){e.focus();try{e.setSelectionRange(pos,pos)}catch(x){}}},250)};
function explica(s){const m=s.motivo,p=[];if(m.pedidos)p.push(fmt(m.pedidos)+' kg em pedidos');if(m.previsao)p.push(fmt(m.previsao)+' kg de previsão');if(m.seguranca)p.push(fmt(m.seguranca)+' kg de segurança');
 const tem=[];if(m.estoque)tem.push(fmt(m.estoque)+' kg em estoque');if(m.ops)tem.push(fmt(m.ops)+' kg em OPs abertas');
 return 'Precisa '+p.join(' + ')+(tem.length?' − já tem '+tem.join(' e '):'')}
function telaPlano(){const C=cfg(),pd=podeP('decidir'),pa=podeP('parametros'),{sug,rec,L}=planoSugerido(),D=diasH(),nsel=Object.values(W.sel).filter(Boolean).length;
 const peds=abertos().filter(p=>p.entrega<=fimH()),cob=peds.filter(p=>!sug.some(s=>s.peds.includes(p.id)&&(s.atraso||s.acima))&&!rec.some(s=>s.peds.includes(p.id))).length;
 const atr=sug.filter(s=>s.atraso),ac=sug.filter(s=>s.acima),semH=[...new Set(sug.map(s=>s.sku))].filter(k=>!temHist(k)).length;
 const lim=addD(hoje(),-14),dec=SUGD.filter(s=>s.criado_em.slice(0,10)>=lim),na=dec.filter(s=>s.status==='aceita').length,nj=dec.filter(s=>s.status==='ajustada').length,nr=dec.filter(s=>s.status==='recusada').length;
 const par=`<div class="card c25par"><div class="row">
  <label>Horizonte<select ${pa?'':'disabled'} onchange="c25Cfg('horizonte_sem',this.value)">${opt([1,2,3,4,5,6,8].map(n=>[String(n),n+(n>1?' semanas':' semana')]),String(C.horizonte_sem))}</select></label>
  <label>Produzir antes da entrega<select ${pa?'':'disabled'} onchange="c25Cfg('antecedencia',this.value)">${opt([0,1,2,3,5].map(n=>[String(n),n===0?'no próprio dia':n+(n>1?' dias úteis':' dia útil')]),String(C.antecedencia))}</select></label>
  <label class="c25ck"><input type="checkbox" ${C.usar_previsao?'checked':''} ${pa?'':'disabled'} onchange="c25Cfg('usar_previsao',this.checked)"> Usar previsão de vendas</label>
  <label>Ajuste da previsão (%)<input ${pa?'':'disabled'} value="${String(C.ajuste_prev_pct).replace('.',',')}" style="width:80px" onchange="c25Cfg('ajuste_prev_pct',this.value)"></label></div></div>`;
 const resumo=`<div class="grid k4 c25k"><div class="card kpi"><span>OPs sugeridas</span><b>${sug.length}</b><i>${kg0(sug.reduce((a,s)=>a+s.kg,0))} de acabado</i></div>
  <div class="card kpi"><span>Pedidos cobertos</span><b class="${cob<peds.length?'bad':'good'}">${peds.length?Math.round(cob/peds.length*100)+'%':'—'}</b><i>${cob} de ${peds.length} até ${rotDia(fimH())}</i></div>
  <div class="card kpi"><span>Atrasam ou não cabem</span><b class="${atr.length+ac.length?'bad':'good'}">${atr.length+ac.length}</b><i>${ac.length?ac.length+' acima da capacidade':'dentro da capacidade'}</i></div>
  <div class="card kpi"><span>Aceitas sem ajuste (14 dias)</span><b>${dec.length?Math.round(na/dec.length*100)+'%':'—'}</b><i>${na} aceitas · ${nj} ajustadas · ${nr} recusadas</i></div></div>`;
 const porDia={};sug.forEach(s=>(porDia[s.dia]=porDia[s.dia]||[]).push(s));
 const linha=s=>{const e=W.ed[s.id]||{},kg=e.kg!=null?e.kg:s.kg,dia=e.dia||s.dia,cap=capDia(s.s),k=(L[s.s+'|'+dia]||0)-(dia!==s.dia?0:0),mp=P[s.sku].t==null?null:kg/(1-P[s.sku].t);
  const peds=[...new Set(s.peds.map(id=>CART.find(c=>c.id===id)).filter(Boolean))],ped=peds.map(c=>esc(c.numero)+(c.cliente?' ('+esc(c.cliente)+')':'')).join(', ');
  return `<tr class="${s.atraso||s.acima?'c25warn':''}">${pd?`<td><input type="checkbox" aria-label="Selecionar" ${W.sel[s.id]?'checked':''} onchange="c25Sel('${esc(s.id)}',this.checked)"></td>`:''}
  <td>${pd?`<select onchange="c25Ed('${esc(s.id)}','dia',this.value)">${D.map(t=>`<option value="${t}" ${t===dia?'selected':''}>${rotDia(t)}</option>`).join('')}</select>`:rotDia(dia)}${dia!==s.dia?`<br><small class="sub">sugerido ${rotDia(s.dia)}</small>`:''}</td>
  <td>${imgC(P[s.sku])} <b>${esc(curto(s.sku))}</b><br><small class="sub">${esc(s.sku)} · ${EMO[s.s]||''} ${esc(s.s)}</small></td>
  <td>${pd?`<input inputmode="decimal" value="${fmt(kg)}" style="width:90px" onchange="c25Ed('${esc(s.id)}','kg',this.value)">`:fmt(kg)}${kg!==s.kg?`<br><small class="sub">sugerido ${fmt(s.kg)}</small>`:''}${mp?`<br><small class="sub">MP ${fmt(mp)} kg</small>`:''}</td>
  <td>Entrega ${rotDia(s.due)}${s.urg?' <span class="tag tg-at">urgente</span>':''}${ped?'<br><small>'+ped+'</small>':''}<br><small class="sub">${esc(explica(s))}</small>
   ${s.atraso?`<br><span class="tag tg-at">atrasa: sem capacidade até ${rotDia(s.lim)}</span>`:''}${s.acima?'<br><span class="tag tg-at">não cabe na capacidade do horizonte</span>':''}${s.parte?' <span class="tag">dividida</span>':''}</td>
  <td>${cap>0?`<div class="c25oc ${ocCor(k/cap)}" title="${esc(s.s)} em ${rotDia(dia)}: ${fmt(k)} de ${fmt(cap)} kg"><i style="width:${Math.min(100,k/cap*100)}%"></i><span>${pct(k/cap)}</span></div>`:'<small class="sub">sem capacidade cadastrada</small>'}</td></tr>`};
 const tab=sug.length?`<div class="card sc"><table class="c25t c25pl${pd?'':' semck'}"><tr>${pd?`<th><input type="checkbox" aria-label="Selecionar todas" ${nsel&&nsel===sug.length?'checked':''} onchange="c25SelT(this.checked)"></th>`:''}<th>Dia</th><th>Produto</th><th>kg acabado</th><th>Para quê</th><th>Ocupação do setor no dia</th></tr>
  ${Object.keys(porDia).sort().map(t=>porDia[t].map(linha).join('')).join('')}</table></div>`
  :`<div class="card"><p class="sub">${CART.length||VEND.length?'Nenhuma sugestão: os pedidos abertos e a previsão do horizonte já estão cobertos pelo estoque e pelas OPs programadas.':'Nenhum pedido de cliente nem histórico de vendas ainda. Lance ou importe a carteira na aba Pedidos de clientes.'}</p></div>`;
 return `${par}${resumo}
 ${semH&&C.usar_previsao&&VEND.length?`<div class="alert">${semH} produto(s) sugerido(s) sem histórico de vendas: para eles só os pedidos contam (histórico em Parâmetros).</div>`:''}
 ${pd&&sug.length?`<div class="row c25acts"><button onclick="c25Aprovar()">Aprovar e criar OPs (<span id="c25ns">${nsel}</span>)</button><button class="ghost" onclick="c25Recusar()">Recusar marcadas</button><span class="sub">Dá para mudar o dia e a quantidade antes de aprovar. As OPs entram como Planejada no Plano semanal.</span></div>`:''}
 ${tab}
 ${rec.length?`<details class="card c25det2" ${W.verRec?'open':''} ontoggle="W25rec(this.open)"><summary>${rec.length} sugestão(ões) recusada(s) nos últimos 7 dias</summary><ul>${rec.map(s=>`<li>${rotDia(s.dia)} · ${esc(curto(s.sku))} · ${fmt(s.kg)} kg para ${rotDia(s.due)}</li>`).join('')}</ul></details>`:''}
 <details class="card c25det2"><summary>Como a sugestão é feita</summary><p>Para cada produto, soma os pedidos abertos, a previsão (mesmas semanas do ano anterior, só o que passa dos pedidos da semana) e o estoque de segurança; desconta o estoque de acabado e as OPs ainda não concluídas. O que falta vira OP no dia de produção mais perto da entrega${C.antecedencia?' ('+C.antecedencia+' dia(s) útil(eis) antes)':''} que ainda tem capacidade; se não couber, vai para dias antes e, só por último, atrasa.</p></details>`}
window.W25rec=v=>{W.verRec=v};
function telaSim(){const S=W.sim||{},r=W.simR,pd=podeP('decidir');
 const res=r?`<div class="card c25simr"><h3>Resultado</h3>
  <p>${esc(nomeP(r.q.sku))}: <b>${fmt(r.q.kg)} kg</b> para ${dBR(r.q.ent)} entram em <b>${rotDia(r.dia)}</b> no setor ${esc(r.s)}${r.cap>0?` (o dia fica com ${pct(r.carga/r.cap)} da capacidade)`:''}.</p>
  ${r.atraso?`<div class="alert r">Não dá para produzir até ${rotDia(r.lim)}: o pedido atrasa.</div>`:''}${r.acima?'<div class="alert r">Mesmo movendo as OPs planejadas, o dia passa da capacidade.</div>':''}
  ${r.mov.length?`<h3>OPs que mudam de dia</h3><div class="sc"><table><tr><th>OP</th><th>Produto</th><th>kg</th><th>De</th><th>Para</th><th></th></tr>${r.mov.map(m=>`<tr><td>${esc(m.id)}</td><td>${esc(curto(m.sku))}</td><td>${fmt(m.kg)}</td><td>${rotDia(m.de)}</td><td><b>${rotDia(m.para)}</b></td><td>${m.atrasa?`<span class="tag tg-at">atrasa a entrega de ${rotDia(m.venc)}</span>`:m.venc?`<span class="tag tg-ok">ainda entrega em ${rotDia(m.venc)}</span>`:''}</td></tr>`).join('')}</table></div>`
   :'<p class="good">Nenhuma OP precisa mudar de dia.</p>'}
  ${pd?`<div class="row" style="margin-top:8px"><button onclick="c25SimAplicar()">Aplicar: criar a OP${r.mov.length?' e mover '+r.mov.length+' OP(s)':''}</button><button class="ghost" onclick="c25Set('simR',null)">Descartar</button></div><p class="sub">Só OPs Planejadas mudam de dia. Com número de pedido, o pedido urgente também entra na carteira.</p>`:''}</div>`:'';
 return `<div class="card"><p class="sub">Encaixe um pedido urgente e veja, antes de mexer no plano, em que dia ele entra e quais OPs planejadas precisam mudar de dia.</p>
 <div class="row"><label style="flex:2 1 260px">Produto<select id="c25ss"><option value="">Escolha…</option>${opt(Object.values(P).filter(p=>!p.ina).map(p=>[p.c,p.c+' · '+p.n]),S.sku)}</select></label>
 <label>Quantidade (kg)<input id="c25sk" inputmode="decimal" style="width:110px" value="${S.kg?fmt(S.kg):''}"></label><label>Entrega<input id="c25se" type="date" value="${S.ent||addD(hoje(),3)}"></label>
 <label>Pedido (opcional)<input id="c25sn" maxlength="40" value="${esc(S.num||'')}"></label><label>Cliente (opcional)<input id="c25sc" maxlength="120" value="${esc(S.cli||'')}"></label>
 <button onclick="c25Sim()">Simular</button></div></div>${res}`}
function telaI9(){const pe=podeP('exportar'),pa=podeP('parametros'),ex=exportadas(),L=W.expSo?opsExp().filter(o=>!ex[o.id]||W.expSel[o.id]):opsExp(),nsel=Object.values(W.expSel).filter(Boolean).length,Y=layAtual(),mud=!!LAY;
 const prev=opsExp().filter(o=>W.expSel[o.id]).slice(0,3),amostra=csvI9(prev.length?prev:opsExp().slice(0,2)).replace(/^﻿/,'');
 return `<div class="card"><p class="sub">Escolha as OPs e baixe o arquivo para importar no i9, sem digitar de novo. As colunas, o separador e o formato da data se ajustam abaixo ao modelo de importação do i9.</p>
 <div class="row"><label class="c25ck"><input type="checkbox" ${W.expSo?'checked':''} onchange="c25Set('expSo',this.checked)"> Só as que ainda não foram exportadas</label>
 ${pe?`<button onclick="c25Exportar()">Baixar arquivo para o i9 (<span id="c25ne">${nsel}</span>)</button>`:''}</div></div>
 <div class="card sc">${L.length?`<table class="c25t"><tr>${pe?`<th><input type="checkbox" aria-label="Marcar todas" onchange="c25ExpTodas(this.checked)"></th>`:''}<th>OP</th><th>Dia</th><th>Produto</th><th>kg</th><th>Situação</th><th>Pedidos</th><th>i9</th></tr>
  ${L.map(o=>`<tr>${pe?`<td><input type="checkbox" ${W.expSel[o.id]?'checked':''} onchange="c25ExpSel('${esc(o.id)}',this.checked)"></td>`:''}<td>${esc(o.id)}${o.sug?' <span class="tag tg-bl" title="Veio do plano sugerido">sugerida</span>':''}</td><td>${rotDia(o.dt)}</td><td>${esc(nm(o))}</td><td>${fmt(o.qtd)}</td><td>${chip(o.st)}</td>
  <td>${esc(celula(o,'pedidos',Y))||'—'}</td><td>${ex[o.id]?`<span class="tag tg-ok">exportada ${dBR(ex[o.id].slice(0,10)).slice(0,5)}</span>`:'<span class="sub">—</span>'}</td></tr>`).join('')}</table>`:'<p class="sub">Nenhuma OP aberta para exportar.</p>'}</div>
 <details class="card c25det2" ${W.lay?'open':''} ontoggle="W25lay(this.open)"><summary><b>Layout do arquivo do i9</b> <span class="sub">(${(Y.colunas||[]).length} colunas, separador “${Y.sep==='tab'?'tabulação':esc(Y.sep)}”)</span></summary>
  <div class="alert">Formato provisório: falta o modelo de importação do i9. Com um arquivo modelo do suporte do i9, ajuste colunas, separador e data aqui.</div>
  <div class="row"><label>Separador<select ${pa?'':'disabled'} onchange="c25Lay('sep',this.value)">${opt([[';','ponto e vírgula ;'],[',','vírgula ,'],['tab','tabulação'],['|','barra |']],Y.sep)}</select></label>
  <label>Decimal<select ${pa?'':'disabled'} onchange="c25Lay('dec',this.value)">${opt([[',','vírgula (1234,5)'],['.','ponto (1234.5)']],Y.dec)}</select></label>
  <label>Data<select ${pa?'':'disabled'} onchange="c25Lay('data',this.value)">${opt([['dd/mm/aaaa','31/12/2026'],['dd/mm/aa','31/12/26'],['aaaa-mm-dd','2026-12-31']],Y.data)}</select></label>
  <label class="c25ck"><input type="checkbox" ${Y.cab!==false?'checked':''} ${pa?'':'disabled'} onchange="c25Lay('cab',this.checked)"> Primeira linha com títulos</label></div>
  <div class="sc"><table class="c25t"><tr><th>#</th><th>Informação</th><th>Título no arquivo</th>${pa?'<th></th>':''}</tr>${(Y.colunas||[]).map((c,i)=>`<tr><td>${i+1}</td>
   <td>${pa?`<select onchange="c25Col(${i},'campo',this.value)">${opt(CAMPOS,c.campo)}</select>`:esc((CAMPOS.find(x=>x[0]===c.campo)||['',c.campo])[1])}</td>
   <td>${pa?`<input value="${esc(c.titulo||'')}" maxlength="40" onchange="c25Col(${i},'titulo',this.value)">`:esc(c.titulo||'')}</td>
   ${pa?`<td class="c25btn"><button class="ghost" onclick="c25Col(${i},'sobe')" title="Subir">▲</button><button class="ghost" onclick="c25Col(${i},'desce')" title="Descer">▼</button><button class="ghost" onclick="c25Col(${i},'tira')" title="Tirar">✕</button></td>`:''}</tr>`).join('')}</table></div>
  ${pa?`<div class="row" style="margin-top:6px"><select id="c25nc">${opt(CAMPOS)}</select><button class="ghost" onclick="c25Col(0,'nova',document.getElementById('c25nc').value)">+ Coluna</button>
   ${mud?`<button onclick="c25LaySalvar()">Salvar layout</button><button class="ghost" onclick="c25LayVolta()">Desfazer</button>`:''}</div>`:''}
  <p style="margin-top:8px"><b>Prévia do arquivo</b></p><pre class="c25pre">${esc(amostra)}</pre></details>
 ${EXP.length?`<details class="card c25det2"><summary>Últimas exportações</summary><ul>${EXP.slice(0,15).map(e=>`<li>${dBR(String(e.criado_em).slice(0,10))} ${String(e.criado_em).slice(11,16)} · ${esc(e.arquivo||'')} · ${(e.ops||[]).map(esc).join(', ')}</li>`).join('')}</ul></details>`:''}`}
window.W25lay=v=>{W.lay=v};
function telaPar(){const pa=podeP('parametros'),hj=hoje(),H=cfg().horizonte_sem,sem=[];for(let w=addD(segDe(hj),7),i=0;i<H&&i<6;i++,w=addD(w,7))sem.push(w);
 const skus=[...new Set([...Object.keys(PPROD),...abertos().map(p=>p.sku),...VEND.map(v=>v.sku)])].filter(k=>P[k]).sort();
 const q=normH(W.pq),L=q?skus.filter(k=>normH(k+' '+nomeP(k)).includes(q)):skus,id=k=>k.replace(/\W/g,'');
 const vimp=W.vimp?`<div class="card c25imp"><p>${W.vimp.ok.length} semana(s) de produto a partir de ${W.vimp.linhas} linha(s)${W.vimp.ruins.length?`, <b class="bad">${W.vimp.ruins.length} linha(s) com problema</b>`:''}.</p>
  ${W.vimp.ruins.length?`<ul class="c25ru">${W.vimp.ruins.slice(0,6).map(r=>`<li>Linha ${r.n}: ${esc(r.e)}</li>`).join('')}</ul>`:''}
  <div class="row"><button onclick="c25VGravar()" ${W.vimp.ok.length?'':'disabled'}>Gravar histórico</button><button class="ghost" onclick="c25Set('vimp',null)">Cancelar</button></div></div>`:'';
 return `<div class="card"><p class="sub">Estoque de acabado (contado), estoque de segurança, lote mínimo e múltiplo de produção de cada produto. A previsão usa as mesmas semanas do ano anterior.</p>
 <div class="row">${pa?`<label style="flex:2 1 280px">Incluir produto<select id="c25pa"><option value="">Escolha…</option>${opt(Object.values(P).filter(p=>!p.ina&&!skus.includes(p.c)).map(p=>[p.c,p.c+' · '+p.n]))}</select></label><button class="ghost" onclick="c25PPadd()">Incluir</button>`:''}
 <input type="search" placeholder="Buscar produto" value="${esc(W.pq)}" onchange="c25Set('pq',this.value)" style="flex:1 1 200px"></div></div>
 <div class="card sc">${L.length?`<table class="c25t"><tr><th>Produto</th><th>Estoque acabado (kg)</th><th>Segurança (kg)</th><th>Lote mínimo (kg)</th><th>Múltiplo (kg)</th>${sem.map(w=>`<th>Prev. ${dBR(w).slice(0,5)}</th>`).join('')}${pa?'<th></th>':''}</tr>
  ${L.map(k=>{const x=pp(k),inp=(c,v)=>pa?`<input id="c25p_${c}_${id(k)}" inputmode="decimal" value="${fmt(v)}" style="width:86px">`:fmt(v);
   return `<tr><td><b>${esc(curto(k))}</b><br><small class="sub">${esc(k)}${x.estoque_em?' · contado '+dBR(x.estoque_em).slice(0,5):''}</small></td><td>${inp('e',x.estoque_kg)}</td><td>${inp('s',x.seguranca_kg)}</td><td>${inp('l',x.lote_min_kg)}</td><td>${inp('m',x.multiplo_kg)}</td>
   ${sem.map(w=>{const f=previsao(k,w);return `<td>${f==null?'<span class="sub">—</span>':fmt(f)}</td>`}).join('')}${pa?`<td><button class="ghost" onclick="c25PP('${esc(k)}')">Salvar</button></td>`:''}</tr>`}).join('')}</table>`:'<p class="sub">Nenhum produto ainda. Os produtos aparecem aqui quando entram na carteira, no histórico ou são incluídos acima.</p>'}</div>
 ${pa?`<details class="card c25det2" ${W.vimpTxt&&!W.vimp?'open':''}><summary><b>Importar histórico de vendas</b> <span class="sub">(${new Set(VEND.map(v=>v.sku)).size} produto(s), ${VEND.length} semana(s) guardadas)</span></summary>
  
  <textarea id="c25vt" rows="4" placeholder="Cole aqui as linhas do Excel, com a linha de títulos:&#10;Código do produto · Data · Kg (por nota ou por dia; soma por semana)">${esc(W.vimpTxt)}</textarea>
  <div class="row" style="margin-top:6px"><button onclick="c25VImp()">Conferir</button><label class="ghost c25file">Escolher arquivo CSV<input type="file" accept=".csv,.txt,text/csv,text/plain" onchange="c25Arq(this,'v')"></label></div></details>${vimp}`:''}`}
V.carteira=()=>{if(!W.aba)W.aba=podeP('decidir')?'plano':'pedidos';const A=abertos(),sem=A.filter(p=>!opsDe(p.id).length).length;
 const t={pedidos:telaCarteira,plano:telaPlano,sim:telaSim,i9:telaI9,par:telaPar}[W.aba]||telaCarteira;
 return `<h2>Carteira de pedidos e plano sugerido</h2><p class="sub">Pedidos de clientes viram sugestão de OPs, respeitando estoque, capacidade e data de entrega. O PCP revisa e aprova.</p>
 <div class="e23tabs c25tabs" role="tablist">${aba('pedidos','Pedidos de clientes',sem||'')}${aba('plano','Plano sugerido')}${aba('sim','Simulação “e se”')}${aba('i9','Exportar para o i9')}${aba('par','Parâmetros')}</div>${t()}`};
/* Plano semanal: lembrete da carteira */
const pl0=V.plano;V.plano=function(){let h=pl0.apply(this,arguments);try{if(!podeVer('carteira'))return h;const A=abertos().filter(p=>p.entrega<=fimH()),sem=A.filter(p=>!opsDe(p.id).length);if(!A.length)return h;
 const box=`<div class="card c25lem noprint"><b>Carteira:</b> ${A.length} pedido(s) de clientes até ${rotDia(fimH())}${sem.length?`, <b class="bad">${sem.length} sem OP</b>`:', todos com OP'}. <a href="#carteira" onclick="W25ir()">Ver plano sugerido</a></div>`;
 const i=h.indexOf('</p>');return i>0?h.slice(0,i+4)+box+h.slice(i+4):box+h}catch(e){console.warn('2.5 plano',e);return h}};
window.W25ir=()=>{W.aba=podeP('decidir')?'plano':'pedidos'};
/* exposto para testes */
window.PCP25={necessidades,encaixa,planoSugerido,simular,lerCarteira,lerVendas,csvI9,ultimoDia,previsao,dados:()=>({CART,VEND,PPROD,CFG,SUGD,EXP}),W};
})();
</script>
