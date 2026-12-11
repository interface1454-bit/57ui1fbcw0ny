<script>
/* v2.2 · Apontamento pelo celular e OEE real (Projeto 3)
   - Apontamento: escolher setor, OP, kg e refugo com motivo; iniciar e encerrar parada (hora do servidor)
   - Motivos de parada/refugo e turnos por setor cadastráveis pelo PCP (tabelas pcp_motivos e pcp_turnos)
   - OEE = disponibilidade × desempenho × qualidade, com turnos reais e a capacidade do Plano semanal
   - Pareto das paradas e do refugo por setor, semana e motivo (Painel e Relatórios) */
(()=>{
let MOT=null,TUR=null,APT=[],canal22=null;
const AP={s:(()=>{try{return localStorage.getItem('pcpapset')||'Aves'}catch(e){return 'Aves'}})(),aba:'prod',op:'',mot:'',rm:'',passada:false,cad:false};
const PRF={s:'',a:null,tipo:'parada'};
const MOT0={parada:['Quebra de equipamento','Troca de produto','Falta de matéria-prima','Limpeza / higienização','Aguardando Qualidade'],refugo:['Outros']};
const motivos=(tipo,todos)=>MOT?MOT.filter(m=>m.tipo===tipo&&(todos||m.ativo)).sort((a,b)=>a.ordem-b.ordem||a.nome.localeCompare(b.nome)):MOT0[tipo].map((n,i)=>({id:'x'+i,tipo,nome:n,planejada:false,ativo:true,ordem:i}));
const setor=()=>window.AuthGuard&&AuthGuard.setor?AuthGuard.setor():null;
const podeCad=()=>setor()==='admin'||setor()==='pcp';
const hm=iso=>{try{return new Date(iso).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'})}catch(e){return '—'}};
const diaDe=s=>{const d=new Date(s);return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const minDe=(p)=>p.aberta&&p.ini?Math.max(0,Math.round((Date.now()-Date.parse(p.ini))/60000)):(+p.min||0);
const relogio=ms=>{const t=Math.max(0,Math.floor(ms/1000)),h=Math.floor(t/3600),m=Math.floor(t%3600/60),s=t%60;return (h?h+'h ':'')+String(m).padStart(2,'0')+'min '+String(s).padStart(2,'0')+'s'};
const aberta=s=>paradas.find(p=>p.s===s&&p.aberta);
const opsDe=s=>OPs.filter(o=>o.s===s&&(o.st==='Em produção'||o.st==='Liberada')).sort((a,b)=>(a.st==='Em produção'?0:1)-(b.st==='Em produção'?0:1)||a.dt.localeCompare(b.dt));
const ap22=x=>({id:x.id,op:x.op_id,kg:+x.kg||0,rf:+x.refugo||0,mot:x.motivo_refugo?limpa(x.motivo_refugo):'',s:x.setor?limpa(x.setor):'',turno:x.turno,em:x.criado_em,del:!!x.deleted_at});
const setorAp=a=>a.s||((OPs.find(o=>o.id===a.op)||{}).s)||'';

/* ---------- turnos ---------- */
const hmMin=t=>{const [h,m]=String(t||'0:0').split(':');return (+h||0)*60+(+m||0)};
const durT=t=>{const a=hmMin(t.inicio),b=hmMin(t.fim),d=b>a?b-a:b-a+1440;return Math.max(0,d-(+t.pausa_min||0))};
function turnosDe(s){const L=(TUR||[]).filter(t=>t.setor===s&&t.ativo).sort((a,b)=>a.turno-b.turno);if(L.length||TUR)return L;
 const n=+(CAP[s]||{}).t||0;return Array.from({length:n},(_,i)=>({setor:s,turno:i+1,inicio:['06:00','14:00','22:00'][i],fim:['14:00','22:00','06:00'][i],pausa_min:0,ativo:true}))}
function turnoAgora(s){const n=new Date(),m=n.getHours()*60+n.getMinutes();return turnosDe(s).find(t=>{const a=hmMin(t.inicio),b=hmMin(t.fim);return a<b?m>=a&&m<b:m>=a||m<b})}
/* minutos de turno do setor no dia (hoje: só o que já passou) */
function minTurnos(s,t){const h=hoje();if(t>h)return 0;let tot=0;
 turnosDe(s).forEach(x=>{const d=durT(x);if(t<h){tot+=d;return}const [y,mo,dd]=t.split('-').map(Number),ini=new Date(y,mo-1,dd,Math.floor(hmMin(x.inicio)/60),hmMin(x.inicio)%60);
  tot+=Math.max(0,Math.min(d,(Date.now()-ini.getTime())/60000))});return tot}
const kgMin=s=>{const L=turnosDe(s),m=L.length?L.reduce((a,t)=>a+durT(t),0)/L.length:480;return m>0?(+(CAP[s]||{}).kg||0)/m:0};

/* ---------- OEE ---------- */
function prodDia(s,t){let boa=0,ref=0;APT.forEach(a=>{if(!a.del&&setorAp(a)===s&&diaDe(a.em)===t){boa+=a.kg;ref+=a.rf}});
 OPs.forEach(o=>{if(o.s===s&&o.dt===t&&(o.pr>0||o.rf>0)&&!APT.some(a=>a.op===o.id)){boa+=+o.pr||0;ref+=+o.rf||0}});return {boa,ref}}
function oeeCalc(setores,a,b){const R={Tp:0,To:0,Td:0,pl:0,boa:0,ref:0,ideal:0,dias:[]};
 setores.forEach(s=>{for(let t=a;t<=b;t=addD(t,1)){const mt=minTurnos(s,t);if(mt<=0)continue;
  const pa=paradas.filter(p=>p.s===s&&p.dt===t),pl=pa.filter(p=>p.plan).reduce((x,p)=>x+minDe(p),0),np=pa.filter(p=>!p.plan).reduce((x,p)=>x+minDe(p),0),pr=prodDia(s,t);
  const usado=pa.length||pr.boa+pr.ref>0||OPs.some(o=>o.s===s&&o.dt===t);if(!usado||!diaProd(t)&&pr.boa+pr.ref===0)continue;
  const Tp=Math.max(0,mt-pl),Td=Math.min(np,Tp),To=Tp-Td,id=kgMin(s)*To,tot=pr.boa+pr.ref;
  R.dias.push({s,t,mt,pl,Tp,Td,To,boa:pr.boa,ref:pr.ref,ideal:id,D:Tp?To/Tp:0,P:id?Math.min(1,tot/id):0,Q:tot?pr.boa/tot:1});
  R.Tp+=Tp;R.Td+=Td;R.To+=To;R.pl+=pl;R.boa+=pr.boa;R.ref+=pr.ref;R.ideal+=id}});
 const tot=R.boa+R.ref;R.D=R.Tp?R.To/R.Tp:0;R.Pr=R.ideal?tot/R.ideal:0;R.P=Math.min(1,R.Pr);R.Q=tot?R.boa/tot:1;R.oee=R.D*R.P*R.Q;R.acima=R.Pr>1.05;
 R.dias.forEach(d=>d.oee=d.D*d.P*d.Q);return R}
window.oeeCalc=oeeCalc;
const k0=window.kpis;window.kpis=function(){const k=k0.apply(this,arguments);try{const W=semAtual(),o=oeeCalc(SET,W.a,W.b);k.oee=o.oee;k.oeeX=o;
 k.par=paradas.filter(p=>p.dt>=W.a&&p.dt<=W.b).reduce((s,p)=>s+minDe(p),0)}catch(e){console.warn('oee',e)}return k};

/* ---------- Pareto ---------- */
function paretoDados(tipo,s,a,b){const g={};
 if(tipo==='parada')paradas.forEach(p=>{if(p.dt>=a&&p.dt<=b&&(!s||p.s===s)){const k=p.mot||'Sem motivo';g[k]=(g[k]||0)+minDe(p)}});
 else{APT.forEach(x=>{if(!x.del&&x.rf>0){const d=diaDe(x.em),st=setorAp(x);if(d>=a&&d<=b&&(!s||st===s)){const k=x.mot||'Sem motivo';g[k]=(g[k]||0)+x.rf}}});
  OPs.forEach(o=>{if(o.rf>0&&o.dt>=a&&o.dt<=b&&(!s||o.s===s)&&!APT.some(x=>x.op===o.id)){const k='Sem motivo';g[k]=(g[k]||0)+(+o.rf||0)}})}
 const L=Object.entries(g).filter(x=>x[1]>0).sort((x,y)=>y[1]-x[1]),tot=L.reduce((x,y)=>x+y[1],0);let ac=0;
 return L.map(([m,v])=>{ac+=v;return {m,v,p:tot?v/tot:0,ac:tot?ac/tot:0}})}
function paretoSvg(L,un,max){L=L.slice(0,max||8);if(!L.length)return '<p class="p22vz">Nenhum registro no período.</p>';const mx=L[0].v;
 return `<div class="p22" role="img" aria-label="Pareto por motivo">${L.map((x,i)=>`<div class="p22i" title="${esc(x.m)}: ${fmt(x.v)} ${un} · ${pct(x.p)} do total · acumulado ${pct(x.ac)}"><span class="p22l">${esc(x.m)}</span><span class="p22t"><i style="width:${Math.max(1,100*x.v/mx).toFixed(1)}%;background:${i<3?'var(--red)':'#d9a3a1'}"></i></span><span class="p22v"><b>${fmt(x.v)} ${un}</b> ${pct(x.p)} <small>acum. ${pct(x.ac)}</small></span></div>`).join('')}</div>`}

/* ---------- banco ---------- */
async function carrega22(){if(!sb)return;
 const r=await Promise.all([sb.from('pcp_motivos').select('id,tipo,nome,planejada,ativo,ordem'),sb.from('pcp_turnos').select('setor,turno,inicio,fim,pausa_min,ativo'),
  tudo(()=>sb.from('apontamentos').select('id,op_id,kg,refugo,motivo_refugo,setor,turno,criado_em').order('seq',{ascending:true})).catch(e=>({erro:e}))]);
 if(!r[0].error&&r[0].data)MOT=limpa(r[0].data);else console.warn('motivos',r[0].error);
 if(!r[1].error&&r[1].data)TUR=r[1].data.map(t=>({...limpa(t),inicio:String(t.inicio).slice(0,5),fim:String(t.fim).slice(0,5)}));else console.warn('turnos',r[1].error);
 if(Array.isArray(r[2]))APT=r[2].map(ap22);else console.warn('apontamentos',r[2].erro)}
const c0=window.nuvemCarrega;window.nuvemCarrega=async function(){const x=await c0.apply(this,arguments);try{await carrega22()}catch(e){console.warn('2.2',e)}return x};
const o0=window.nuvemOuve;window.nuvemOuve=function(){const x=o0.apply(this,arguments);try{
 const ao=(c,t,f)=>c.on('postgres_changes',{event:'*',schema:'public',table:t},ev=>{try{if(ev.new&&Object.keys(ev.new).length){f(ev.new);nuvemRedesenha()}}catch(e){console.error(e)}});
 let c=sb.channel('pcp22');
 c=ao(c,'apontamentos',r=>{const v=ap22(r),i=APT.findIndex(a=>a.id===r.id);if(i>=0)APT[i]=v;else APT.push(v)});
 c=ao(c,'paradas',r=>{const i=paradas.findIndex(p=>p.id===r.id);if(i<0||r.deleted_at)return;paradas[i]=migraDia({...limpa(r.dados),id:r.id})});
 c=ao(c,'pcp_motivos',r=>{if(!MOT)MOT=[];const v=limpa(r),i=MOT.findIndex(m=>m.id===r.id);if(i>=0)MOT[i]=v;else MOT.push(v)});
 c=ao(c,'pcp_turnos',r=>{if(!TUR)TUR=[];const v={...limpa(r),inicio:String(r.inicio).slice(0,5),fim:String(r.fim).slice(0,5)},i=TUR.findIndex(t=>t.setor===r.setor&&t.turno===r.turno);if(i>=0)TUR[i]=v;else TUR.push(v)});
 canal22=c.subscribe()}catch(e){console.warn('2.2 ao vivo',e)}return x};
const erro=(e,k)=>{if(AuthGuard.sessaoExpirada(e)){toast(AuthGuard.msgErro(e,k));setTimeout(sair,1500);return}
 toast(e&&e.code==='42501'&&e.message&&!/row-level|permission denied/i.test(e.message)?e.message:AuthGuard.msgErro(e,k))};
let OCUP=false;const umaVez=async f=>{if(OCUP)return;OCUP=true;try{await f()}finally{OCUP=false}};
const pegaParada=d=>{d=migraDia({...limpa(d)});const i=paradas.findIndex(p=>p.id===d.id);if(i>=0)paradas[i]=d;else paradas.push(d);return d};

/* ---------- ações ---------- */
window.ap22Set=s=>{AP.s=s;AP.op='';AP.mot='';try{localStorage.setItem('pcpapset',s)}catch(e){}render()};
window.ap22Aba=a=>{AP.aba=a;render()};
window.ap22Op=id=>{AP.op=id;document.querySelectorAll('.a22op').forEach(b=>b.setAttribute('aria-pressed',b.dataset.id===id?'true':'false'))};
window.ap22Mot=(k,m,el)=>{AP[k]=m;el.parentNode.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b===el?'true':'false'))};
window.ap22Ref=v=>{const w=document.getElementById('a22rm');if(w)w.style.display=(+String(v).replace(',','.')||0)>0?'':'none'};
const num=id=>{const e=document.getElementById(id);return e?+String(e.value).replace(',','.')||0:0};
window.ap22Prod=()=>umaVez(async()=>{if(!pode('ops',['pcp','producao']))return;const id=AP.op||(opsDe(AP.s)[0]||{}).id,kg=num('a22kg'),rf=num('a22rf');
 if(!id)return toast('Escolha a OP');if(kg<=0)return toast('Informe os kg produzidos');if(rf<0)return toast('Refugo inválido');if(rf>0&&!AP.rm)return toast('Escolha o motivo do refugo');
 const pid=uid(),{data,error}=await sb.rpc('pcp_apontar_oee',{p_op:id,p_kg:kg,p_refugo:rf,p_motivo:rf>0?AP.rm:null,p_id:pid});if(error)return erro(error,'ops');
 chegouOP(data);if(!APT.some(a=>a.id===pid))APT.push({id:pid,op:id,kg,rf,mot:rf>0?AP.rm:'',s:AP.s,em:new Date().toISOString()});
 const o=OPs.find(x=>x.id===id);if(o&&o.st==='Concluída')feed.unshift({a:'Logística',t:`${o.id} concluída: ${fmt(o.pr)} kg de ${P[o.sku]?P[o.sku].n:o.sku} disponíveis para expedição.`,h:now()});
 log.unshift(`${now()} · ${id} · +${fmt(kg)} kg (refugo ${fmt(rf)} kg${rf>0?' · '+AP.rm:''})`);AP.rm='';toast('Produção registrada');render()});
const avisos=(s,m)=>{if(/quebra/i.test(m))feed.unshift({a:'Manutenção',t:`Chamado automático: ${s} parado por quebra de equipamento.`,h:now()});if(/mat[ée]ria-prima/i.test(m))feed.unshift({a:'Compras',t:`${s} parado por falta de matéria-prima. Urgência.`,h:now()})};
window.ap22Parar=()=>umaVez(async()=>{if(!pode('paradas'))return;if(!AP.mot)return toast('Escolha o motivo da parada');const op=(document.getElementById('a22pop')||{}).value||null;
 let ini=null,fim=null;if(AP.passada){const d=(document.getElementById('a22pd')||{}).value||hoje(),hi=(document.getElementById('a22pi')||{}).value,hf=(document.getElementById('a22pf')||{}).value;
  if(!hi||!hf)return toast('Informe a hora de início e de fim');const a=new Date(d+'T'+hi),b=new Date(d+'T'+hf);if(b<=a)b.setDate(b.getDate()+1);ini=a.toISOString();fim=b.toISOString()}
 const {data,error}=await sb.rpc('pcp_parada_registrar',{p_id:uid(),p_setor:AP.s,p_motivo:AP.mot,p_op:op,p_ini:ini,p_fim:fim});if(error)return erro(error,'paradas');
 const p=pegaParada(data);log.unshift(`${now()} · ${p.s} ${fim?'parado '+fmt(p.min)+' min':'parou'} · ${p.mot}`);if(!fim)avisos(p.s,p.mot);AP.mot='';AP.passada=false;
 toast(fim?'Parada registrada':'Parada iniciada');render()});
window.ap22Fim=id=>umaVez(async()=>{if(!pode('paradas'))return;const {data,error}=await sb.rpc('pcp_parada_encerrar',{p_id:id});if(error)return erro(error,'paradas');
 const p=pegaParada(data);log.unshift(`${now()} · ${p.s} voltou · ${fmt(p.min)} min · ${p.mot}`);toast(`Parada encerrada: ${fmt(p.min)} min`);render()});
window.ap22Passada=v=>{AP.passada=v;render()};

/* cadastros (PCP/admin) */
window.ap22Cad=v=>{AP.cad=v};
window.ap22MotSalva=(id,campo,v)=>umaVez(async()=>{const {error}=await sb.from('pcp_motivos').update({[campo]:v}).eq('id',id).select('id').single();if(error)return erro(error,'ops');
 const m=MOT.find(x=>x.id===id);if(m)m[campo]=v;toast('Motivo salvo');render()});
window.ap22MotNovo=()=>umaVez(async()=>{const t=document.getElementById('a22mt').value,n=limpa(document.getElementById('a22mn').value.trim()),pl=document.getElementById('a22mp').checked;
 if(!n)return toast('Escreva o nome do motivo');if(motivos(t,true).some(m=>m.nome.toLowerCase()===n.toLowerCase()))return toast('Esse motivo já existe (ative-o na lista)');
 const ord=Math.max(0,...motivos(t,true).map(m=>m.ordem))+1,{data,error}=await sb.from('pcp_motivos').insert({tipo:t,nome:n.slice(0,60),planejada:t==='parada'&&pl,ordem:ord}).select('id,tipo,nome,planejada,ativo,ordem').single();
 if(error)return erro(error,'ops');(MOT=MOT||[]).push(limpa(data));toast('Motivo incluído');render()});
window.ap22TurSalva=(s,n)=>umaVez(async()=>{const g=k=>document.getElementById(`a22t_${k}_${SET.indexOf(s)}_${n}`),ini=g('i').value,fim=g('f').value,pa=+g('p').value||0,at=g('a').checked;
 if(!ini||!fim||ini===fim)return toast('Horário inválido');const {error}=await sb.from('pcp_turnos').update({inicio:ini,fim,pausa_min:pa,ativo:at}).eq('setor',s).eq('turno',n).select('setor').single();
 if(error)return erro(error,'ops');const t=TUR.find(x=>x.setor===s&&x.turno===n);if(t)Object.assign(t,{inicio:ini,fim,pausa_min:pa,ativo:at});
 if(CAP[s])CAP[s].t=TUR.filter(x=>x.setor===s&&x.ativo).length;toast(`Turno ${n} de ${s} salvo`);render()});

/* ---------- tela de apontamento ---------- */
function cadastros(){if(!podeCad()||!TUR||!MOT)return '';
 const lm=t=>motivos(t,true).map(m=>`<tr class="${m.ativo?'':'a22off'}"><td>${esc(m.nome)}</td>${t==='parada'?`<td><label class="a22ck"><input type="checkbox" ${m.planejada?'checked':''} onchange="ap22MotSalva('${esc(m.id)}','planejada',this.checked)"> planejada</label></td>`:''}<td><label class="a22ck"><input type="checkbox" ${m.ativo?'checked':''} onchange="ap22MotSalva('${esc(m.id)}','ativo',this.checked)"> ativo</label></td></tr>`).join('');
 const lt=SET.map((s,i)=>[1,2,3].map(n=>{const t=TUR.find(x=>x.setor===s&&x.turno===n)||{inicio:'',fim:'',pausa_min:0,ativo:false};
  return `<tr><td>${n===1?`<b>${EMO[s]} ${s}</b>`:''}</td><td>${n}º</td><td><input type="time" id="a22t_i_${i}_${n}" value="${esc(t.inicio)}"></td><td><input type="time" id="a22t_f_${i}_${n}" value="${esc(t.fim)}"></td><td><input type="number" min="0" max="240" step="5" id="a22t_p_${i}_${n}" value="${+t.pausa_min||0}" style="width:70px"></td><td><input type="checkbox" id="a22t_a_${i}_${n}" ${t.ativo?'checked':''}></td><td>${t.ativo?fmt(durT(t))+' min':'—'}</td><td><button class="ghost" onclick="ap22TurSalva('${s}',${n})">Salvar</button></td></tr>`}).join('')).join('');
 return `<details class="card a22cad noprint" ${AP.cad?'open':''} ontoggle="ap22Cad(this.open)"><summary><b>Cadastros: motivos e turnos</b></summary>
<div class="grid c2" style="margin-top:10px"><div><h3>Motivos de parada</h3><div class="sc"><table>${lm('parada')}</table></div><h3 style="margin-top:12px">Motivos de refugo</h3><div class="sc"><table>${lm('refugo')}</table></div>
<div class="row" style="margin-top:10px"><label>Tipo<select id="a22mt"><option value="parada">Parada</option><option value="refugo">Refugo</option></select></label><label>Novo motivo<input id="a22mn" maxlength="60"></label><label class="a22ck"><input type="checkbox" id="a22mp"> planejada</label><button onclick="ap22MotNovo()">Incluir</button></div></div>
<div><h3>Turnos por setor</h3><div class="sc"><table><tr><th>Setor</th><th>Turno</th><th>Início</th><th>Fim</th><th>Pausa (min)</th><th>Ativo</th><th>Tempo</th><th></th></tr>${lt}</table></div></div></div></details>`}

V.apontamento=()=>{if(!SET.includes(AP.s))AP.s=SET[0];const s=AP.s,ab=aberta(s),ops=opsDe(s),tu=turnoAgora(s),h=hoje();
 if(AP.op&&!ops.some(o=>o.id===AP.op))AP.op='';const opSel=AP.op||(ops[0]||{}).id||'';
 const chips=SET.map(x=>`<button type="button" class="a22s" aria-pressed="${x===s}" onclick="ap22Set('${x}')">${EMO[x]} ${x}${aberta(x)?'<i class="a22dot" title="Parada aberta"></i>':''}</button>`).join('');
 const ban=ab?`<div class="a22ab"><div><small>${esc(s)} parado</small><b class="a22cron" data-ini="${esc(ab.ini)}">${relogio(Date.now()-Date.parse(ab.ini))}</b><span>${esc(ab.mot)} · desde ${hm(ab.ini)}${ab.op?' · '+esc(ab.op):''}</span></div><button type="button" class="a22big a22ok" onclick="ap22Fim('${esc(ab.id)}')">Encerrar parada</button></div>`:'';
 const opsH=ops.length?ops.map(o=>{const f=o.qtd?Math.min(1,o.pr/o.qtd):0;return `<button type="button" class="a22op" data-id="${esc(o.id)}" aria-pressed="${o.id===opSel}" onclick="ap22Op('${esc(o.id)}')"><b>${esc(o.id)}</b><span>${esc(nm(o))}</span><div class="meter"><i style="width:${(f*100).toFixed(0)}%"></i></div><small>${fmt(o.pr)} de ${fmt(o.qtd)} kg · ${esc(o.st)}</small></button>`}).join(''):'<p class="a22vz">Nenhuma OP liberada ou em produção neste setor.</p>';
 const mr=motivos('refugo'),mp=motivos('parada');
 const prod=`<div class="card a22c"><div class="a22ops">${opsH}</div>
<div class="a22in"><label>Produzido (kg)<input id="a22kg" type="number" inputmode="decimal" min="0" step="any" placeholder="0"></label><label>Refugo (kg)<input id="a22rf" type="number" inputmode="decimal" min="0" step="any" placeholder="0" oninput="ap22Ref(this.value)"></label></div>
<div id="a22rm" style="display:none"><div class="a22t">Motivo do refugo</div><div class="a22mg">${mr.map(m=>`<button type="button" aria-pressed="${AP.rm===m.nome}" onclick="ap22Mot('rm',this.dataset.m,this)" data-m="${esc(m.nome)}">${esc(m.nome)}</button>`).join('')}</div></div>
<button type="button" class="a22big" onclick="ap22Prod()" ${ops.length?'':'disabled'}>Registrar produção</button></div>`;
 const par=ab?`<div class="card a22c"><p class="a22vz">Encerre a parada aberta para lançar outra.</p></div>`:`<div class="card a22c"><div class="a22t">Motivo da parada</div><div class="a22mg">${mp.map(m=>`<button type="button" aria-pressed="${AP.mot===m.nome}" onclick="ap22Mot('mot',this.dataset.m,this)" data-m="${esc(m.nome)}">${esc(m.nome)}${m.planejada?' <small>(planejada)</small>':''}</button>`).join('')}</div>
<div class="a22in"><label>OP (opcional)<select id="a22pop"><option value="">—</option>${ops.map(o=>`<option value="${esc(o.id)}" ${o.id===opSel?'selected':''}>${esc(o.id)} · ${esc(nm(o))}</option>`).join('')}</select></label></div>
<div class="a22sw"><button type="button" aria-pressed="${!AP.passada}" onclick="ap22Passada(false)">Começa agora</button><button type="button" aria-pressed="${AP.passada}" onclick="ap22Passada(true)">Já terminou</button></div>
${AP.passada?`<div class="a22in"><label>Dia<input id="a22pd" type="date" value="${h}" max="${h}"></label><label>Início<input id="a22pi" type="time"></label><label>Fim<input id="a22pf" type="time"></label></div>`:''}
<button type="button" class="a22big a22red" onclick="ap22Parar()">${AP.passada?'Registrar parada':'Iniciar parada'}</button></div>`;
 const hj=[...APT.filter(a=>!a.del&&setorAp(a)===s&&diaDe(a.em)===h).map(a=>({t:Date.parse(a.em),h:`<b>${hm(a.em)}</b> ${esc(a.op)} · +${fmt(a.kg)} kg${a.rf?` · refugo ${fmt(a.rf)} kg${a.mot?' ('+esc(a.mot)+')':''}`:''}`})),
  ...paradas.filter(p=>p.s===s&&p.dt===h).map(p=>({t:p.ini?Date.parse(p.ini):0,h:`<b>${p.ini?hm(p.ini):'—'}</b> Parada · ${esc(p.mot)} · ${p.aberta?'<span class="bad">em andamento</span>':fmt(minDe(p))+' min'+(p.fim?' (até '+hm(p.fim)+')':'')}`}))].sort((a,b)=>b.t-a.t);
 const o=oeeCalc([s],h,h);
 return `<h2>Apontamento</h2><p class="sub">${rotDia(h)} · ${esc(s)}${tu?' · '+tu.turno+'º turno':' · fora de turno'}</p>
<div class="a22"><div class="a22ss">${chips}</div>${ban}
<div class="a22sw a22tab"><button type="button" aria-pressed="${AP.aba==='prod'}" onclick="ap22Aba('prod')">Produção</button><button type="button" aria-pressed="${AP.aba==='parada'}" onclick="ap22Aba('parada')">Parada${ab?' <i class="a22dot"></i>':''}</button></div>
${AP.aba==='prod'?prod:par}
<div class="card a22c"><h3>Hoje em ${esc(s)} <span class="a22oee" title="Disponibilidade ${pct(o.D)} × Desempenho ${pct(o.P)} × Qualidade ${pct(o.Q)}">OEE ${o.Tp?pct(o.oee):'—'}</span></h3><ul class="feed">${hj.map(x=>`<li>${x.h}</li>`).join('')||'<li style="color:var(--mut)">Nenhum registro hoje.</li>'}</ul></div></div>
${cadastros()}`};

/* cronômetro da parada aberta, sem redesenhar a tela */
setInterval(()=>{document.querySelectorAll('.a22cron').forEach(e=>{const i=Date.parse(e.dataset.ini);if(i)e.textContent=relogio(Date.now()-i)})},1000);

/* ---------- Painel: OEE detalhado e Pareto da semana ---------- */
const pn0=V.painel;V.painel=function(){let h=pn0.apply(this,arguments);try{const W=semAtual(),o=oeeCalc(SET,W.a,W.b),pp=paretoDados('parada','',W.a,W.b),pr=paretoDados('refugo','',W.a,W.b);
 const comp=`<div class="v2c p22c"><h3>OEE da semana por componente</h3><div class="p22k">${[['Disponibilidade',o.D],['Desempenho',o.P],['Qualidade',o.Q],['OEE',o.oee]].map(([t,v])=>`<div><small>${t}</small><b>${o.Tp?pct(v):'—'}</b></div>`).join('')}</div>${o.acima?'<p class="p22vz">Produção acima da capacidade cadastrada: confira kg por turno no Plano semanal.</p>':''}<a href="#relatorios" onclick="rep='oee'">Ver por setor e dia ›</a></div>`;
 const par=`<div class="v2c p22c"><h3>Maiores motivos de parada (min)</h3>${paretoSvg(pp,'min',5)}<a href="#relatorios" onclick="rep='pareto';PRF22('parada')">Ver Pareto ›</a></div><div class="v2c p22c"><h3>Refugo por motivo (kg)</h3>${paretoSvg(pr,'kg',5)}<a href="#relatorios" onclick="rep='pareto';PRF22('refugo')">Ver Pareto ›</a></div>`;
 const k='<div class="v2c v2st">';if(h.includes(k))h=h.replace(k,`<div class="p22r">${comp}${par}</div>${k}`);else h+=`<div class="p22r">${comp}${par}</div>`}catch(e){console.warn('painel 2.2',e)}return h};
window.PRF22=t=>{PRF.tipo=t};

/* ---------- Relatórios: paradas com início e fim, OEE e Pareto ---------- */
const rl0=V.relatorios,NOVOS=[['oee','OEE por setor e dia'],['pareto','Pareto de paradas e refugo']];
const semanas=()=>{const a=segDe(hoje());return Array.from({length:10},(_,i)=>{const s=addD(a,-7*i);return [s,dmA(s).slice(0,5)+' a '+dmA(addD(s,6)).slice(0,5)]})};
window.PRFset=(k,v)=>{PRF[k]=v;render()};
V.relatorios=function(){if(!['par','oee','pareto'].includes(rep)){const h=rl0.apply(this,arguments);return h.replace(/(<option value="otif"[^>]*>[^<]*<\/option>)/,'$1'+NOVOS.map(([v,t])=>`<option value="${v}">${t}</option>`).join(''))}
 const a=PRF.a||segDe(hoje()),b=addD(a,6),ss=PRF.s?[PRF.s]:SET;let tit,cab,lin,ext='';
 if(rep==='par'){tit='Paradas';cab=['Dia','Setor','Turno','Início','Fim','Minutos','Motivo','Planejada','OP'];
  lin=paradas.filter(p=>p.dt>=a&&p.dt<=b&&ss.includes(p.s)).sort((x,y)=>(x.dt+(x.ini||'')).localeCompare(y.dt+(y.ini||''))).map(p=>[rotDia(p.dt),p.s,p.turno?p.turno+'º':'—',p.ini?hm(p.ini):'—',p.aberta?'em andamento':p.fim?hm(p.fim):'—',minDe(p),p.mot,p.plan?'sim':'não',p.op||'—'])}
 else if(rep==='oee'){const o=oeeCalc(ss,a,b),L=[];tit='OEE por setor e dia';cab=['Dia','Setor','Turnos (min)','Paradas planejadas (min)','Tempo planejado (min)','Paradas (min)','Tempo operando (min)','Produzido (kg)','Refugo (kg)','Capacidade no tempo operando (kg)','Disponibilidade','Desempenho','Qualidade','OEE'];
  o.dias.forEach(d=>L.push([rotDia(d.t),d.s,Math.round(d.mt),Math.round(d.pl),Math.round(d.Tp),Math.round(d.Td),Math.round(d.To),d.boa,d.ref,Math.round(d.ideal),pct(d.D),pct(d.P),pct(d.Q),pct(d.oee)]));
  ss.forEach(s=>{const x=oeeCalc([s],a,b);if(x.dias.length)L.push(['Semana',s,'',Math.round(x.pl),Math.round(x.Tp),Math.round(x.Td),Math.round(x.To),x.boa,x.ref,Math.round(x.ideal),pct(x.D),pct(x.P),pct(x.Q),pct(x.oee)])});
  if(ss.length>1&&o.dias.length)L.push(['Semana','Todos','',Math.round(o.pl),Math.round(o.Tp),Math.round(o.Td),Math.round(o.To),o.boa,o.ref,Math.round(o.ideal),pct(o.D),pct(o.P),pct(o.Q),pct(o.oee)]);lin=L;
  ext=`<div class="p22k" style="margin-bottom:10px">${[['Disponibilidade',o.D],['Desempenho',o.P],['Qualidade',o.Q],['OEE',o.oee]].map(([t,v])=>`<div><small>${t}</small><b>${o.Tp?pct(v):'—'}</b></div>`).join('')}</div>${o.acima?'<p class="p22vz">Produção acima da capacidade cadastrada: confira kg por turno no Plano semanal.</p>':''}`}
 else{const t=PRF.tipo==='refugo'?'refugo':'parada',un=t==='parada'?'min':'kg',L=paretoDados(t,PRF.s,a,b);tit='Pareto de '+(t==='parada'?'paradas (minutos)':'refugo (kg)');cab=['Motivo',t==='parada'?'Minutos':'Refugo (kg)','% do total','% acumulado'];
  lin=L.map(x=>[x.m,x.v,pct(x.p),pct(x.ac)]);ext=`<div class="a22sw" style="max-width:360px;margin-bottom:10px"><button type="button" aria-pressed="${t==='parada'}" onclick="PRFset('tipo','parada')">Paradas</button><button type="button" aria-pressed="${t==='refugo'}" onclick="PRFset('tipo','refugo')">Refugo</button></div>${paretoSvg(L,un,10)}`}
 window._csv=[cab,...lin].map(l=>l.join(';')).join('\n');
 const ops=[['prod','Produção por OP'],['par','Paradas'],['mp','Necessidade de MP'],['otif','OTIF por fornecedor'],...NOVOS];
 return `<h2>Relatórios</h2><p class="sub">Semana ${dmA(a).slice(0,5)} a ${dmA(b).slice(0,5)}</p><div class="row noprint"><label>Relatório<select onchange="rep=this.value;render()">${opt(ops,rep)}</select></label><label>Setor<select onchange="PRFset('s',this.value)">${opt([['','Todos'],...SET.map(x=>[x,x])],PRF.s)}</select></label><label>Semana<select onchange="PRFset('a',this.value)">${opt(semanas(),a)}</select></label><button class="ghost" onclick="copiar()">Copiar como CSV</button><button class="ghost" onclick="window.print()">Imprimir / PDF</button></div>
<div class="card"><h3>${tit}${PRF.s?' · '+esc(PRF.s):''}</h3>${ext}<div class="sc"><table><tr>${cab.map(x=>`<th>${x}</th>`).join('')}</tr>${lin.map(l=>`<tr>${l.map(c=>`<td>${typeof c==='number'?fmt(c):esc(c)}</td>`).join('')}</tr>`).join('')||`<tr><td colspan="${cab.length}">Nenhum registro no período.</td></tr>`}</table></div></div>`};
})();
</script>
