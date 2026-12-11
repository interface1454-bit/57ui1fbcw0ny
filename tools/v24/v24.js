<script>
/* v2.4 · Alertas automáticos e chamados entre áreas (Projeto 5)
   - Integração entre áreas vira chamados: área que atende, responsável, prazo, prioridade, situação
     (aberto, em andamento, resolvido, cancelado), comentários, histórico e tempo médio de resposta por área
   - Sino da barra de cima: avisos do sistema para a pessoa (gerados pelo banco a cada minuto)
   - Tela Avisos (todos os usuários): e-mail/WhatsApp, o que cada um recebe e por qual canal, teste;
     admin e PCP ajustam as regras (limites, setores) e veem a situação dos envios
   Tabelas: chamados, chamado_eventos, alerta_regras, alerta_contatos, alerta_prefs, alerta_eventos,
   alerta_envios, alerta_config (supabase/schema_alertas.sql). Envio: Edge Function pcp-avisos. */
(()=>{
const AREAS=[['pcp','PCP'],['producao','Produção'],['manutencao','Manutenção'],['qualidade','Qualidade'],['compras','Compras'],['comercial','Comercial'],['logistica','Logística'],['almoxarifado','Almoxarifado']];
const AN=k=>k==='admin'?'Administração':((AREAS.find(a=>a[0]===k)||[k,k||'—'])[1]);
const SIT={aberto:['Aberto','tg-wa'],andamento:['Em andamento','tg-bl'],resolvido:['Resolvido','tg-ok'],cancelado:['Cancelado','']};
const PRI={urgente:['Urgente','tg-at',4],normal:['Normal','',24],baixa:['Baixa','',72]};
const CANAIS=[['sistema','Sistema'],['email','E-mail'],['whatsapp','WhatsApp']];
const EVN={abriu:'abriu',assumiu:'assumiu',andamento:'começou a atender',resolveu:'resolveu',reabriu:'reabriu',cancelou:'cancelou',responsavel:'passou para',prazo:'mudou o prazo para',comentario:'comentou'};
let CH=[],CEV=[],PES=[],REG=[],CON=null,CONS=[],PREF=[],ENV=[],EVT={},CFG=null,FILA=[],canal24=null,PRONTO=false;
const C={f:'abertos',area:'',ab:'',q:'',novo:false};
const perf=()=>window.AuthGuard&&AuthGuard.perfil?AuthGuard.perfil():null;
const setor=()=>window.AuthGuard&&AuthGuard.setor?AuthGuard.setor():null;
const euId=()=>(perf()||{}).id||null;
const gestor=()=>['admin','pcp'].includes(setor());
const pessoa=id=>PES.find(p=>p.id===id);
const nomeP=id=>{const p=pessoa(id);return p?p.nome:'—'};
const val=id=>{const e=document.getElementById(id);return e?String(e.value).trim():''};
const dh=t=>{if(!t)return '—';const d=new Date(t);return d.toLocaleDateString('pt-BR',{day:'2-digit',month:'2-digit'})+' '+d.toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})};
const dur=ms=>{if(ms==null||!isFinite(ms))return '—';const m=Math.round(ms/6e4);if(m<60)return m+' min';const h=m/60;if(h<48)return (Math.round(h*10)/10).toString().replace('.',',')+' h';return (Math.round(h/24*10)/10).toString().replace('.',',')+' dias'};
const ha=t=>{const m=Math.round((Date.now()-Date.parse(t))/6e4);if(m<1)return 'agora';if(m<60)return 'há '+m+' min';const h=Math.round(m/60);if(h<24)return 'há '+h+' h';return dh(t)};
const atrasado=c=>['aberto','andamento'].includes(c.situacao)&&Date.parse(c.prazo)<Date.now();
const cuida=c=>{const s=setor();return s==='admin'||s==='pcp'||s===c.destino||euId()===c.responsavel};
const local=d=>{const z=n=>String(n).padStart(2,'0');return d.getFullYear()+'-'+z(d.getMonth()+1)+'-'+z(d.getDate())+'T'+z(d.getHours())+':'+z(d.getMinutes())};
const naoLidos=()=>ENV.filter(e=>e.canal==='sistema'&&!e.lido_em);
const erro=(e,k)=>{if(AuthGuard.sessaoExpirada&&AuthGuard.sessaoExpirada(e)){toast(AuthGuard.msgErro(e,k));setTimeout(sair,1500);return}
 toast(e&&e.code==='42501'&&e.message&&!/row-level|permission denied/i.test(e.message)?e.message:(AuthGuard.msgErro?AuthGuard.msgErro(e,k):'Não foi possível salvar'))};
let OCUP=false;const umaVez=async f=>{if(OCUP)return;OCUP=true;try{await f()}finally{OCUP=false}};

/* ---------- banco ---------- */
async function carregaAvisos(){const id=euId();if(!sb||!id)return;
 const {data:e}=await sb.from('alerta_envios').select('id,evento_id,user_id,canal,status,erro,criado_em,enviado_em,lido_em').eq('user_id',id).eq('canal','sistema').order('id',{ascending:false}).limit(60);
 ENV=Array.isArray(e)?e:[];await eventos(ENV.map(x=>x.evento_id))}
async function eventos(ids){ids=[...new Set(ids)].filter(i=>!(i in EVT));if(!ids.length)return;
 for(let i=0;i<ids.length;i+=100){const {data}=await sb.from('alerta_eventos').select('id,tipo,chave,titulo,texto,link,dados,criado_em').in('id',ids.slice(i,i+100));(data||[]).forEach(v=>EVT[v.id]=limpa(v))}}
async function carregaFila(){if(!gestor()){FILA=[];CFG=null;return}
 const [f,c]=await Promise.all([sb.from('alerta_envios').select('id,evento_id,user_id,canal,endereco,status,erro,tentativas,criado_em,enviado_em').neq('canal','sistema').order('id',{ascending:false}).limit(40),
  sb.from('alerta_config').select('*').eq('id',1).maybeSingle()]);
 FILA=Array.isArray(f.data)?limpa(f.data):[];CFG=c.data?limpa(c.data):null;await eventos(FILA.map(x=>x.evento_id))}
async function carrega24(){if(!sb)return;const id=euId();
 const r=await Promise.all([
  tudo(()=>sb.from('chamados').select('id,origem,destino,titulo,texto,prioridade,situacao,responsavel,prazo,op_id,aberto_em,iniciado_em,resolvido_em,resolucao,criado_por,seq').order('seq',{ascending:true})).catch(e=>({erro:e})),
  tudo(()=>sb.from('chamado_eventos').select('id,chamado_id,tipo,texto,por,por_nome,em').order('id',{ascending:true})).catch(e=>({erro:e})),
  sb.rpc('pcp_pessoas'),sb.from('alerta_regras').select('tipo,nome,descricao,ativo,limite,setores,canais,ordem').order('ordem'),
  id?sb.from('alerta_contatos').select('user_id,email,whatsapp'):Promise.resolve({data:[]}),
  id?sb.from('alerta_prefs').select('tipo,canal,ligado').eq('user_id',id):Promise.resolve({data:[]})]);
 if(Array.isArray(r[0]))CH=limpa(r[0]);else console.warn('chamados',r[0].erro);
 if(Array.isArray(r[1]))CEV=limpa(r[1]);else console.warn('chamado_eventos',r[1].erro);
 if(Array.isArray(r[2].data))PES=limpa(r[2].data);
 if(Array.isArray(r[3].data))REG=limpa(r[3].data);
 CONS=Array.isArray(r[4].data)?limpa(r[4].data):[];CON=CONS.find(c=>c.user_id===id)||null;PREF=Array.isArray(r[5].data)?r[5].data:[];
 try{await carregaAvisos()}catch(e){console.warn('avisos',e)}
 try{await carregaFila()}catch(e){console.warn('fila',e)}
 PRONTO=true}
const c0=window.nuvemCarrega;window.nuvemCarrega=async function(){const x=await c0.apply(this,arguments);try{await carrega24()}catch(e){console.warn('2.4',e)}return x};
const o0=window.nuvemOuve;window.nuvemOuve=function(){const x=o0.apply(this,arguments);try{const id=euId();
 const up=(L,r)=>{const v=limpa(r),i=L.findIndex(y=>y.id===r.id);if(i>=0)L[i]=v;else L.push(v)};
 let c=sb.channel('pcp24');
 c=c.on('postgres_changes',{event:'*',schema:'public',table:'chamados'},ev=>{try{if(ev.new&&ev.new.id){up(CH,ev.new);nuvemRedesenha()}}catch(e){console.error(e)}});
 c=c.on('postgres_changes',{event:'INSERT',schema:'public',table:'chamado_eventos'},ev=>{try{if(ev.new&&ev.new.id){up(CEV,ev.new);nuvemRedesenha()}}catch(e){console.error(e)}});
 if(id)c=c.on('postgres_changes',{event:'*',schema:'public',table:'alerta_envios',filter:'user_id=eq.'+id},async ev=>{try{const r=ev.new;if(!r||!r.id||r.canal!=='sistema')return;
  const novo=!ENV.some(e=>e.id===r.id);up(ENV,r);ENV.sort((a,b)=>b.id-a.id);await eventos([r.evento_id]);
  if(novo&&!r.lido_em){const v=EVT[r.evento_id];if(v)toast('🔔 '+v.titulo)}nuvemRedesenha();pintaSino()}catch(e){console.error(e)}});
 canal24=c.subscribe()}catch(e){console.warn('2.4 ao vivo',e)}return x};
const depois=async msg=>{try{await carrega24()}catch(e){console.warn(e)}if(msg)toast(msg);render()};

/* ---------- sino ---------- */
let SINO=false;
function painelSino(){const L=ENV.filter(e=>e.canal==='sistema').slice(0,25),nl=naoLidos().length;let pa=[];try{pa=v2Alertas().filter(a=>a.c!=='w')}catch(e){}
 return `<div class="e24sh"><b>Avisos</b>${nl?`<button class="ghost" onclick="e24Lidos()">Marcar como lidos</button>`:''}</div>
${L.length?`<ul class="e24sl">${L.map(e=>{const v=EVT[e.evento_id]||{titulo:'Aviso',texto:'',link:''};return `<li class="${e.lido_em?'':'nl'}"><a href="#${esc(v.link||'avisos')}" onclick="e24Abre(${+e.id},'${esc(v.link||'avisos')}',${v.dados&&v.dados.chamado?`'${esc(v.dados.chamado)}'`:'null'})"><b>${esc(v.titulo)}</b><span>${esc(String(v.texto||'').split('\n')[0]).slice(0,160)}</span><small>${ha(e.criado_em)}</small></a></li>`}).join('')}</ul>`:'<p class="e24vz">Nenhum aviso ainda. Quando algo sair do plano, ele aparece aqui.</p>'}
${pa.length?`<div class="e24sp"><b>No painel agora</b>${pa.slice(0,4).map(a=>`<div>${esc(String(a.h||'').replace(/<a [^>]*>.*?<\/a>/g,'').replace(/<[^>]*>/g,'').trim())}</div>`).join('')}</div>`:''}
<a class="e24sv" href="#avisos" onclick="e24Sino(false)">Escolher o que eu recebo</a>`}
function pintaSino(){const em=document.getElementById('v2n');if(!em)return;const n=naoLidos().length;
 if(n){em.textContent=n>99?'99+':n;em.style.display='';em.classList.add('e24n')}else em.classList.remove('e24n');
 const p=document.getElementById('e24sino');if(p&&SINO)p.innerHTML=painelSino()}
window.e24Sino=ab=>{SINO=ab==null?!SINO:ab;let p=document.getElementById('e24sino');
 if(!SINO){if(p)p.remove();return}
 if(!p){p=document.createElement('div');p.id='e24sino';p.setAttribute('role','dialog');p.setAttribute('aria-label','Avisos');document.body.appendChild(p)}
 p.innerHTML=painelSino()};
window.e24Lidos=async ids=>{const {error}=await sb.rpc('pcp_aviso_lido',{p_ids:ids||null});if(error)return erro(error);
 ENV.forEach(e=>{if(!ids||ids.includes(e.id))e.lido_em=e.lido_em||new Date().toISOString()});pintaSino()};
window.e24Abre=(id,link,ch)=>{e24Sino(false);if(ch){C.ab=ch;C.f='todos';C.area=''}e24Lidos([id])};
function ligaSino(){const b=document.getElementById('v2sino');if(!b||b.dataset.e24)return;b.dataset.e24='1';b.removeAttribute('onclick');b.setAttribute('aria-haspopup','dialog');
 b.addEventListener('click',e=>{e.stopPropagation();e24Sino()});
 document.addEventListener('click',e=>{if(SINO&&!e.target.closest('#e24sino,#v2sino'))e24Sino(false)});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&SINO)e24Sino(false)})}
const r0=window.render;window.render=function(){const r=r0.apply(this,arguments);try{ligaSino();pintaSino()}catch(e){console.warn('2.4 sino',e)}return r};

/* ---------- chamados ---------- */
function medias(){const out={};AREAS.forEach(([k])=>out[k]={r:[],s:[],ab:0,at:0});const lim=Date.now()-90*864e5;
 CH.forEach(c=>{const o=out[c.destino];if(!o)return;if(['aberto','andamento'].includes(c.situacao)){o.ab++;if(atrasado(c))o.at++}
  if(Date.parse(c.aberto_em)<lim)return;if(c.iniciado_em)o.r.push(Date.parse(c.iniciado_em)-Date.parse(c.aberto_em));
  if(c.situacao==='resolvido'&&c.resolvido_em)o.s.push(Date.parse(c.resolvido_em)-Date.parse(c.aberto_em))});
 const m=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
 return AREAS.map(([k,n])=>({k,n,ab:out[k].ab,at:out[k].at,r:m(out[k].r),s:m(out[k].s),nr:out[k].s.length})).filter(x=>x.ab||x.nr||x.r!=null)}
function filtrados(){const eu=euId(),s=setor(),q=C.q.toLowerCase();
 return CH.filter(c=>{if(C.area&&c.destino!==C.area)return false;
  if(C.f==='abertos'&&!['aberto','andamento'].includes(c.situacao))return false;
  if(C.f==='meus'&&!(c.responsavel===eu||c.criado_por===eu))return false;
  if(C.f==='area'&&c.destino!==s)return false;
  if(C.f==='encerrados'&&['aberto','andamento'].includes(c.situacao))return false;
  if(q&&!(c.id+' '+c.titulo+' '+(c.texto||'')+' '+nomeP(c.responsavel)).toLowerCase().includes(q))return false;return true})
 .sort((a,b)=>{const A=['aberto','andamento'].includes(a.situacao),B=['aberto','andamento'].includes(b.situacao);if(A!==B)return A?-1:1;
  if(A){const pa=a.prioridade==='urgente'?0:1,pb=b.prioridade==='urgente'?0:1;if(pa!==pb)return pa-pb;return Date.parse(a.prazo)-Date.parse(b.prazo)}return b.seq-a.seq})}
function opcoesResp(area,sel){const L=PES.filter(p=>p.setor===area),G=L.length?L:PES.filter(p=>['pcp','admin'].includes(p.setor)),R=PES.filter(p=>!G.includes(p));
 const o=p=>`<option value="${esc(p.id)}" ${p.id===sel?'selected':''}>${esc(p.nome)} · ${esc(AN(p.setor))}</option>`;
 return (G.length?`<optgroup label="${L.length?esc(AN(area)):'Ninguém cadastrado em '+esc(AN(area))+': PCP'}">${G.map(o).join('')}</optgroup>`:'')+(R.length?`<optgroup label="Outras áreas">${R.map(o).join('')}</optgroup>`:'')}
function formNovo(){const a=C.na||((AREAS.find(x=>x[0]!==setor())||AREAS[0])[0]),pr=C.np||'normal',pz=local(new Date(Date.now()+PRI[pr][2]*36e5));
 const ops=(typeof OPs!=='undefined'?OPs:[]).filter(o=>o.st!=='Concluída').slice(-60);
 return `<div class="card e24novo"><div class="e23h"><h3 style="margin:0">Novo chamado</h3><button class="ghost" onclick="e24Set('novo',false)">Fechar</button></div>
<div class="e24g"><label>Para a área<select id="e24a" onchange="e24Area(this.value)">${AREAS.map(([k,n])=>`<option value="${k}" ${k===a?'selected':''}>${n}</option>`).join('')}</select></label>
<label>Responsável<select id="e24r">${opcoesResp(a,C.nr)}</select></label>
<label>Prioridade<select id="e24p" onchange="e24Pri(this.value)">${Object.entries(PRI).map(([k,v])=>`<option value="${k}" ${k===pr?'selected':''}>${v[0]} (prazo ${v[2]} h)</option>`).join('')}</select></label>
<label>Prazo<input type="datetime-local" id="e24z" value="${pz}" min="${local(new Date())}"></label></div>
<label class="e24w">Assunto<input id="e24t" maxlength="120" placeholder="Ex.: Forno 2 não passa de 120 °C"></label>
<label class="e24w">Detalhes<textarea id="e24x" rows="3" maxlength="2000" placeholder="O que está acontecendo e o que precisa"></textarea></label>
<div class="row"><label>OP ligada (opcional)<select id="e24o"><option value="">—</option>${ops.map(o=>`<option value="${esc(o.id)}">${esc(o.id)} · ${esc((P[o.sku]||{n:o.sku}).n).slice(0,40)}</option>`).join('')}</select></label><button onclick="e24Abrir()">Abrir chamado</button></div></div>`}
function linhaTempo(c){const L=CEV.filter(e=>e.chamado_id===c.id);
 return `<ul class="e24tl">${L.map(e=>`<li><b>${esc(e.por_nome||'Sistema')}</b> ${EVN[e.tipo]||esc(e.tipo)}${e.tipo==='abriu'?'':e.texto?(e.tipo==='responsavel'||e.tipo==='prazo'?' '+esc(e.texto):': '+esc(e.texto)):''} <small>${dh(e.em)}</small></li>`).join('')}</ul>`}
function acoes(c){const id=esc(c.id),ab=['aberto','andamento'].includes(c.situacao),pode=cuida(c),dono=c.criado_por===euId(),b=[];
 if(ab&&pode&&c.responsavel!==euId())b.push(`<button onclick="e24Acao('${id}','assumir')">Assumir</button>`);
 if(ab&&pode&&c.situacao==='aberto')b.push(`<button class="ghost" onclick="e24Acao('${id}','andamento')">Começar a atender</button>`);
 return `<div class="e24ac">${b.join('')}
<label class="e24w">Comentário ou solução<textarea id="e24c_${id}" rows="2" maxlength="2000" placeholder="${ab?'Escreva o que foi feito ou o que falta':'Motivo para reabrir (opcional)'}"></textarea></label>
<div class="row"><button class="ghost" onclick="e24Acao('${id}','comentario')">Comentar</button>${ab&&pode?`<button onclick="e24Acao('${id}','resolver')">Resolver</button>`:''}${ab&&(pode||dono)?`<button class="ghost" onclick="e24Acao('${id}','cancelar')">Cancelar chamado</button>`:''}${!ab&&(pode||dono)?`<button onclick="e24Acao('${id}','reabrir')">Reabrir</button>`:''}</div>
${pode?`<div class="row"><label>Responsável<select id="e24rr_${id}">${opcoesResp(c.destino,c.responsavel)}</select></label><button class="ghost" onclick="e24Acao('${id}','responsavel')">Trocar</button>
<label>Prazo<input type="datetime-local" id="e24zz_${id}" value="${local(new Date(c.prazo))}"></label><button class="ghost" onclick="e24Acao('${id}','prazo')">Mudar prazo</button></div>`:''}</div>`}
function cartao(c){const s=SIT[c.situacao]||[c.situacao,''],at=atrasado(c),ab=C.ab===c.id,pr=PRI[c.prioridade]||PRI.normal;
 return `<div class="card e24ch ${at?'at':''} ${c.situacao}" id="ch_${esc(c.id)}"><button type="button" class="e24hd" aria-expanded="${ab}" onclick="e24Set('ab','${ab?'':esc(c.id)}')">
<span class="e24id">${esc(c.id)}</span><span class="tag ${s[1]}">${s[0]}</span>${c.prioridade!=='normal'?`<span class="tag ${pr[1]}">${pr[0]}</span>`:''}${at?'<span class="tag tg-at">atrasado</span>':''}
<b class="e24tt">${esc(c.titulo)}</b><small>${esc(AN(c.origem))} → <b>${esc(AN(c.destino))}</b> · ${esc(nomeP(c.responsavel))} · prazo ${dh(c.prazo)}${c.op_id?' · '+esc(c.op_id):''}</small></button>
${ab?`<div class="e24bd">${c.texto?`<p class="e24tx">${esc(c.texto)}</p>`:''}${c.resolucao?`<p class="e24tx"><b>${c.situacao==='cancelado'?'Motivo':'Solução'}:</b> ${esc(c.resolucao)}</p>`:''}
<small style="color:var(--mut)">Aberto ${dh(c.aberto_em)}${c.iniciado_em?' · 1ª resposta em '+dur(Date.parse(c.iniciado_em)-Date.parse(c.aberto_em)):''}${c.resolvido_em&&c.situacao==='resolvido'?' · resolvido em '+dur(Date.parse(c.resolvido_em)-Date.parse(c.aberto_em)):''}</small>
${linhaTempo(c)}${acoes(c)}</div>`:''}</div>`}
V.areas=()=>{const L=filtrados(),ab=CH.filter(c=>['aberto','andamento'].includes(c.situacao)),at=ab.filter(atrasado),M=medias(),s=setor(),eu=euId();
 const meus=ab.filter(c=>c.responsavel===eu).length;
 const F=[['abertos','Abertos ('+ab.length+')'],['meus','Meus'+(meus?' ('+meus+')':'')],...(AREAS.some(a=>a[0]===s)?[['area','Da minha área']]:[]),['encerrados','Encerrados'],['todos','Todos']];
 return `<h2>Integração entre áreas</h2><p class="sub">Chamados entre áreas com responsável, prazo e situação.</p>
<div class="e24k"><div><b>${ab.length}</b><span>abertos</span></div><div class="${at.length?'bad':''}"><b>${at.length}</b><span>atrasados</span></div><div><b>${meus}</b><span>comigo</span></div>
<div><b>${CH.filter(c=>c.situacao==='resolvido'&&Date.parse(c.resolvido_em)>Date.now()-30*864e5).length}</b><span>resolvidos em 30 dias</span></div></div>
${C.novo?formNovo():`<div class="row noprint" style="margin:0 0 12px"><button onclick="e24Set('novo',true)">+ Novo chamado</button></div>`}
<div class="e23tabs" role="tablist">${F.map(([k,t])=>`<button type="button" role="tab" aria-selected="${C.f===k}" onclick="e24Set('f','${k}')">${t}</button>`).join('')}</div>
<div class="row e24fl"><label>Área<select onchange="e24Set('area',this.value)"><option value="">Todas</option>${AREAS.map(([k,n])=>`<option value="${k}" ${k===C.area?'selected':''}>${n}</option>`).join('')}</select></label>
<label style="flex:1">Buscar<input value="${esc(C.q)}" placeholder="número, assunto ou responsável" onkeydown="if(event.key==='Enter')e24Set('q',this.value)" onchange="e24Set('q',this.value)"></label></div>
${L.length?L.map(cartao).join(''):`<div class="card"><p class="e24vz">${CH.length?'Nenhum chamado neste filtro.':'Nenhum chamado ainda. Use "+ Novo chamado" para pedir algo a outra área.'}</p></div>`}
${M.length?`<div class="card sc" style="margin-top:12px"><h3>Tempo de resposta por área (90 dias)</h3><table><tr><th>Área</th><th style="text-align:right">Abertos</th><th style="text-align:right">Atrasados</th><th style="text-align:right">1ª resposta (média)</th><th style="text-align:right">Resolução (média)</th><th style="text-align:right">Resolvidos</th></tr>
${M.map(x=>`<tr><td>${esc(x.n)}</td><td style="text-align:right">${x.ab}</td><td style="text-align:right" class="${x.at?'bad':''}">${x.at}</td><td style="text-align:right">${dur(x.r)}</td><td style="text-align:right">${dur(x.s)}</td><td style="text-align:right">${x.nr}</td></tr>`).join('')}</table></div>`:''}
<details class="card e24mu" style="margin-top:12px"><summary><b>Mural de recados</b> <small style="color:var(--mut)">(${feed.length})</small></summary>
<div class="row" style="margin:8px 0"><label>Para a área<select id="fA">${['Comercial','Compras','Qualidade','Manutenção','Logística','Almoxarifado','PCP','Produção'].map(a=>`<option>${a}</option>`).join('')}</select></label><input id="fT" style="flex:1;min-width:200px" placeholder="Recado rápido, sem prazo nem responsável"><button class="ghost" onclick="msg()">Enviar recado</button></div>
<ul class="feed">${feed.slice(0,80).map(f=>`<li><span class="area">${esc(f.a)}</span>${esc(f.t)} <small style="color:var(--mut)">${esc(f.h)}</small></li>`).join('')}</ul></details>`};
window.e24Set=(k,v)=>{C[k]=v;render();if(k==='ab'&&v)setTimeout(()=>{const e=document.getElementById('ch_'+v);if(e&&e.scrollIntoView)e.scrollIntoView({block:'nearest'})},30)};
const guardaForm=()=>{C.nt=val('e24t');C.nx=val('e24x');C.nz=val('e24z');C.no=val('e24o')};
const voltaForm=()=>{const s=(i,v)=>{const e=document.getElementById(i);if(e&&v!=null)e.value=v};s('e24t',C.nt);s('e24x',C.nx);s('e24o',C.no)};
window.e24Area=a=>{guardaForm();C.na=a;C.nr='';render();voltaForm()};
window.e24Pri=p=>{guardaForm();C.np=p;C.nr=val('e24r');render();voltaForm()};
window.e24Abrir=()=>umaVez(async()=>{const a=val('e24a'),r=val('e24r'),p=val('e24p')||'normal',z=val('e24z'),t=val('e24t'),x=val('e24x'),o=val('e24o');
 if(t.length<3)return toast('Escreva o assunto do chamado');if(!r)return toast('Escolha o responsável');if(!z)return toast('Informe o prazo');
 const pz=new Date(z);if(isNaN(pz))return toast('Prazo inválido');if(pz.getTime()<Date.now()-3e5)return toast('O prazo não pode estar no passado');
 const {data,error}=await sb.rpc('pcp_chamado_abrir',{p_chave:C.chave||(C.chave=uid()),p_destino:a,p_titulo:t,p_texto:x||null,p_prioridade:p,p_responsavel:r,p_prazo:pz.toISOString(),p_op:o||null});
 if(error)return erro(error);C.chave=null;C.novo=false;C.na=C.np=C.nr=C.nt=C.nx=C.nz=C.no=null;C.f='abertos';C.ab=data&&data.id||'';
 await depois(`Chamado ${data&&data.id||''} aberto para ${AN(a)}`)});
let CONF=null;window.e24Acao=(id,ac)=>umaVez(async()=>{const t=val('e24c_'+id),c=CH.find(x=>x.id===id);if(!c)return;
 const a={p_id:id,p_acao:ac,p_texto:t||null,p_responsavel:null,p_prazo:null};
 if(ac==='comentario'&&!t)return toast('Escreva o comentário');
 if(ac==='resolver'&&!t)return toast('Conte no campo de comentário o que foi feito para resolver');
 if(ac==='cancelar'){if(!t)return toast('Escreva no campo de comentário por que está cancelando');if(CONF!==id){CONF=id;setTimeout(()=>{CONF=null},5000);return toast('Clique de novo em Cancelar chamado para confirmar')}CONF=null}
 if(ac==='responsavel'){a.p_responsavel=val('e24rr_'+id);if(!a.p_responsavel||a.p_responsavel===c.responsavel)return toast('Escolha outra pessoa');a.p_texto=null}
 if(ac==='prazo'){const z=new Date(val('e24zz_'+id));if(isNaN(z))return toast('Prazo inválido');a.p_prazo=z.toISOString();a.p_texto=null}
 const {error}=await sb.rpc('pcp_chamado_acao',a);if(error)return erro(error);
 await depois({assumir:'Chamado assumido',andamento:'Atendimento começou',resolver:'Chamado resolvido',comentario:'Comentário salvo',cancelar:'Chamado cancelado',reabrir:'Chamado reaberto',responsavel:'Responsável trocado',prazo:'Prazo alterado'}[ac])});

/* ---------- tela Avisos ---------- */
const meuSetorNa=r=>['chamado_novo','chamado_mudou','recado_novo','teste'].includes(r.tipo)||(r.setores||[]).includes(setor())||(r.tipo==='chamado_atrasado');
const ligado=(r,c)=>{const p=PREF.find(x=>x.tipo===r.tipo&&x.canal===c);return p?p.ligado:(r.canais||[]).includes(c)};
const LIM={resumo_diario:['Hora','h'],parada_longa:['Minutos','min'],op_baixa:['Abaixo de','%']};
const STE={pendente:['na fila','tg-wa'],enviado:['enviado','tg-ok'],erro:['erro','tg-at'],sem_canal:['não enviado','']};
function cardRegras(){const S=[...AREAS,['admin','Administração']];
 return `<div class="card sc"><h3>Regras dos avisos <small style="color:var(--mut);font-weight:400">(admin e PCP)</small></h3><table class="e24rg"><tr><th>Aviso</th><th>Ligado</th><th>Limite</th><th>Quem recebe</th><th>Canais padrão</th><th></th></tr>
${REG.filter(r=>r.tipo!=='teste'&&r.tipo!=='boas_vindas').map(r=>{const t=esc(r.tipo),l=LIM[r.tipo];return `<tr><td><b>${esc(r.nome)}</b><br><small style="color:var(--mut)">${esc(r.descricao||'')}</small></td>
<td><input type="checkbox" id="rg_a_${t}" ${r.ativo?'checked':''} aria-label="Ligado"></td>
<td>${l?`<label class="e24lim">${l[0]} <input id="rg_l_${t}" type="number" min="0" value="${r.limite==null?'':+r.limite}" style="width:70px"> ${l[1]}</label>`:'—'}</td>
<td>${/^(chamado_(novo|mudou)|recado_novo)$/.test(r.tipo)?'<small>a área do chamado ou do recado e as pessoas envolvidas</small>':`<div class="e24ck">${S.map(([k,n])=>`<label><input type="checkbox" data-rg="${t}" value="${k}" ${(r.setores||[]).includes(k)?'checked':''}> ${n}</label>`).join('')}</div>`}</td>
<td><div class="e24ck">${CANAIS.map(([k,n])=>`<label><input type="checkbox" data-rc="${t}" value="${k}" ${(r.canais||[]).includes(k)?'checked':''}> ${n}</label>`).join('')}</div></td>
<td><button class="ghost" onclick="e24Regra('${t}')">Salvar</button></td></tr>`}).join('')}</table>
<small style="color:var(--mut)">Canais padrão valem para quem não escolheu nada na tabela "O que eu recebo". E-mail e WhatsApp só chegam para quem cadastrou o contato.</small></div>`}
function cardEnvio(){const c=CFG||{};
 return `<div class="card sc"><div class="e23h"><h3 style="margin:0">Envio por e-mail e WhatsApp</h3><div class="row"><button class="ghost" onclick="e24Func('status')">Ver situação</button><button class="ghost" onclick="e24Func('enviar')">Enviar fila agora</button></div></div>
<div class="e24k"><div class="${c.email_ok?'':'bad'}"><b>${c.email_ok?'Ligado':'Desligado'}</b><span>E-mail${c.remetente?' · '+esc(c.remetente):''}</span></div><div><b>${c.whatsapp_ok?'Ligado':'Desligado'}</b><span>WhatsApp</span></div>
<div><b>${c.ultimo_envio?dh(c.ultimo_envio):'—'}</b><span>último envio</span></div></div>
${c.email_ok?'':'<div class="alert">O e-mail ainda não foi configurado: falta guardar GMAIL_USUARIO e GMAIL_SENHA_APP nos segredos das Edge Functions do Supabase. Os avisos continuam chegando no sino.</div>'}
${c.ultimo_erro?`<div class="alert r">Último erro: ${esc(c.ultimo_erro)}</div>`:''}
${FILA.length?`<table><tr><th>Quando</th><th>Para</th><th>Canal</th><th>Aviso</th><th>Situação</th></tr>${FILA.map(f=>{const v=EVT[f.evento_id]||{},s=STE[f.status]||[f.status,''];return `<tr><td>${dh(f.criado_em)}</td><td>${esc(nomeP(f.user_id))}<br><small style="color:var(--mut)">${esc(f.endereco||'')}</small></td><td>${f.canal==='email'?'E-mail':'WhatsApp'}</td><td>${esc(v.titulo||'')}</td><td><span class="tag ${s[1]}">${s[0]}</span>${f.erro?`<br><small style="color:var(--mut)">${esc(f.erro).slice(0,120)}</small>`:''}</td></tr>`}).join('')}</table>`:'<p class="e24vz">Nenhum e-mail ou WhatsApp na fila ainda.</p>'}</div>`}
function cardEquipe(){return `<div class="card sc" style="margin-top:12px"><h3>Contatos da equipe <small style="color:var(--mut);font-weight:400">(admin)</small></h3><table><tr><th>Pessoa</th><th>Setor</th><th>E-mail</th><th>WhatsApp</th><th></th></tr>
${PES.map(p=>{const k=CONS.find(c=>c.user_id===p.id)||{},i=esc(p.id);return `<tr><td>${esc(p.nome)}</td><td>${esc(AN(p.setor))}</td><td><input id="ce_${i}" type="email" value="${esc(k.email||'')}" placeholder="nome@empresa.com.br" style="width:100%;min-width:200px"></td><td><input id="cw_${i}" inputmode="tel" value="${esc(k.whatsapp?String(k.whatsapp).replace(/^55/,''):'')}" placeholder="DDD + número" style="width:140px"></td><td><button class="ghost" onclick="e24ContatoDe('${i}')">Salvar</button></td></tr>`}).join('')}</table></div>`}
window.e24ContatoDe=id=>umaVez(async()=>{const {error}=await sb.rpc('pcp_aviso_contato',{p_email:val('ce_'+id)||null,p_whatsapp:val('cw_'+id)||null,p_user:id});if(error)return erro(error);await depois('Contato de '+nomeP(id)+' salvo')});
V.avisos=()=>{const R=REG.filter(r=>r.tipo!=='teste'&&r.tipo!=='boas_vindas'),c=CON||{},L=ENV.filter(e=>e.canal==='sistema').slice(0,30);
 return `<h2>Avisos</h2><p class="sub">Escolha o que você recebe e por onde.</p>
<div class="grid c2"><div class="card"><h3>Meus contatos</h3><div class="e24g"><label>E-mail<input id="e24em" type="email" value="${esc(c.email||'')}" placeholder="nome@empresa.com.br" autocomplete="email"></label>
<label>WhatsApp<input id="e24wa" inputmode="tel" value="${esc(c.whatsapp?String(c.whatsapp).replace(/^55/,''):'')}" placeholder="DDD + número"></label></div>
<div class="row" style="margin-top:8px"><button onclick="e24Contato()">Salvar contatos</button><button class="ghost" onclick="e24Teste()">Enviar teste para mim</button></div>
<small style="color:var(--mut)">O WhatsApp só começa a funcionar quando a empresa tiver a conta oficial na Meta. Até lá, use o e-mail.</small></div>
<div class="card"><h3>Últimos avisos</h3>${L.length?`<ul class="e24sl">${L.slice(0,8).map(e=>{const v=EVT[e.evento_id]||{};return `<li class="${e.lido_em?'':'nl'}"><a href="#${esc(v.link||'avisos')}"><b>${esc(v.titulo||'Aviso')}</b><small>${dh(e.criado_em)}</small></a></li>`}).join('')}</ul>`:'<p class="e24vz">Nenhum aviso ainda.</p>'}</div></div>
<div class="card sc" style="margin-top:12px"><h3>O que eu recebo</h3><table class="e24pf"><tr><th>Aviso</th>${CANAIS.map(([,n])=>`<th>${n}</th>`).join('')}</tr>
${R.map(r=>{const meu=meuSetorNa(r),t=esc(r.tipo);return `<tr class="${meu?'':'e24off'}"><td><b>${esc(r.nome)}</b>${r.ativo?'':' <span class="tag">desligado</span>'}${meu?'':'<br><small>não é para o seu setor</small>'}</td>${CANAIS.map(([k,n])=>`<td><input type="checkbox" aria-label="${esc(r.nome)}: ${n}" ${ligado(r,k)&&meu?'checked':''} ${meu&&r.ativo?'':'disabled'} onchange="e24Pref('${t}','${k}',this.checked)"></td>`).join('')}</tr>`}).join('')}</table>
<small style="color:var(--mut)">E-mail e WhatsApp só chegam se o contato estiver preenchido acima.</small></div>
${setor()==='admin'?cardEquipe():''}${gestor()?cardRegras()+cardEnvio():''}`};
window.e24Contato=()=>umaVez(async()=>{const {error}=await sb.rpc('pcp_aviso_contato',{p_email:val('e24em')||null,p_whatsapp:val('e24wa')||null,p_user:null});if(error)return erro(error);await depois('Contatos salvos')});
window.e24Pref=(t,c,v)=>umaVez(async()=>{const {error}=await sb.rpc('pcp_aviso_pref',{p_tipo:t,p_canal:c,p_ligado:!!v});if(error){erro(error);return render()}
 const i=PREF.findIndex(x=>x.tipo===t&&x.canal===c);if(i>=0)PREF[i].ligado=!!v;else PREF.push({tipo:t,canal:c,ligado:!!v});toast(v?'Aviso ligado':'Aviso desligado')});
window.e24Teste=()=>umaVez(async()=>{const {error}=await sb.rpc('pcp_aviso_teste');if(error)return erro(error);
 await depois('Teste enviado: veja o sino'+((CON&&CON.email)?' e seu e-mail em 1 minuto':''))});
window.e24Regra=t=>umaVez(async()=>{const q=s=>[...document.querySelectorAll(s)].filter(i=>i.checked).map(i=>i.value),l=document.getElementById('rg_l_'+t),r=REG.find(x=>x.tipo===t);
 const a={p_tipo:t,p_ativo:document.getElementById('rg_a_'+t).checked,p_limite:l&&l.value!==''?+l.value:null,p_setores:/^(chamado_(novo|mudou)|recado_novo)$/.test(t)?null:q(`input[data-rg="${t}"]`),p_canais:q(`input[data-rc="${t}"]`)};
 const {error}=await sb.rpc('pcp_aviso_regra',a);if(error)return erro(error);await depois('Regra salva: '+(r?r.nome:t))});
window.e24Func=ac=>umaVez(async()=>{if(!sb.functions)return toast('Função de envio indisponível');const {data,error}=await sb.functions.invoke('pcp-avisos',{body:{acao:ac}});
 if(error){toast('Não foi possível falar com a função de envio');console.warn(error);return}
 await depois(ac==='status'?'Situação atualizada':`Fila enviada: ${data&&data.enviados||0} enviado(s), ${data&&data.falhas||0} com erro`)});

/* cadastro de usuário (Admin): e-mail da pessoa + e-mail de boas-vindas (sem a senha) */
let NUM24='';const nuMsg=t=>{NUM24=t;const m=document.getElementById('nuM');if(m)m.textContent=t};
if(V.admin){const ad0=V.admin;V.admin=function(){let h=ad0.apply(this,arguments);if(typeof h!=='string'||h.indexOf('id="nuN"')<0||h.indexOf('id="nuE"')>=0)return h;
 if(NUM24)h=h.replace(/(<div id="nuM"[^>]*>)<\/div>/,(x,a)=>a+esc(NUM24)+'</div>');
 return h.replace(/(<label[^>]*>Nome<br><input id="nuN"[^>]*><\/label>)/,'$1\n<label style="display:block;margin:6px 0">E-mail da pessoa <small style="color:var(--mut)">(recebe as boas-vindas; a senha não vai no e-mail)</small><br><input id="nuE" type="email" autocomplete="off" placeholder="nome@empresa.com.br" style="max-width:260px"></label>')}}
const cu0=window.admCriarUsuario;
if(typeof cu0==='function')window.admCriarUsuario=async function(){NUM24='';const ce=document.getElementById('nuE'),e=ce?ce.value.trim().toLowerCase():'',u=(document.getElementById('nuU')||{}).value;
 if(e&&!/^[^@\s<>"']+@[^@\s<>"']+\.[a-z]{2,}$/i.test(e)){const m=document.getElementById('nuM');if(m)m.textContent='E-mail inválido: confira o endereço da pessoa.';return}
 const r=await cu0.apply(this,arguments),m=document.getElementById('nuM');
 if(!e||!m||!/^Pronto/.test(m.textContent))return r;
 const base=m.textContent;nuMsg(base+' Enviando e-mail de boas-vindas…');
 const {data,error}=await sb.rpc('pcp_aviso_boas_vindas',{p_login:String(u||'').trim().toLowerCase(),p_email:e});
 if(error){nuMsg(base+' O e-mail de boas-vindas não saiu: '+error.message);return r}
 nuMsg(base+(data&&data.enviado?` E-mail de boas-vindas a caminho de ${e} (chega em até 1 minuto).`:' E-mail de boas-vindas não enviado.'));
 const ce2=document.getElementById('nuE');if(ce2)ce2.value='';return r};

/* tela Avisos sempre liberada (cada um cuida dos próprios avisos), fora da lista de telas do Admin */
const pv0=window.podeVer;window.podeVer=function(v){return v==='avisos'?!!me:pv0.apply(this,arguments)};
})();
</script>
