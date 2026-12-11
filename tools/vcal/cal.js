<script>
/* ===== CAL 2.5: calendário de programação redesenhado =====
   Grade separada por semana (sem rolagem para o lado), hoje em destaque, barras de ocupação coloridas,
   cartões de OP legíveis, feriado/sem produção diferenciado, navegação Semana / 4 semanas / Mês,
   e clique no dia para programar a OP nele. Só muda o desenho; dados e salvamento são os mesmos. */
(function(){
const CZ={m:'sem',a:hoje(),sku:null,q:2000,dt:null};
const SCOR={Aves:'#e8a317','Suínos':'#e0607e',Bovinos:'#8d5a3b'};
const STC={'Planejada':'pl','Liberada':'li','Em produção':'em','Concluída':'co'};
const MC=i=>MESES[i].slice(0,3);
const fimMes=ym=>iso(new Date(+ym.slice(0,4),+ym.slice(5,7),0));
const dmx=t=>+t.slice(8)+(t.slice(8)==='01'?'º':'');
function semIso(t){const d=dIso(t);d.setDate(d.getDate()+3-((d.getDay()+6)%7));const y=new Date(d.getFullYear(),0,4);return 1+Math.round(((d-y)/864e5-3+((y.getDay()+6)%7))/7)}
function intervalo(){if(CZ.m==='mes'){const ym=CZ.a.slice(0,7);return [ym+'-01',fimMes(ym)]}const a=segDe(CZ.a);return [a,addD(a,CZ.m==='4s'?27:6)]}
function sync(){PMES=CZ.a.slice(0,7);PW=CZ.m==='mes'?'mes':CZ.m==='4s'?'prox':segDe(CZ.a)}
window.diasPlano=function(){const [a,b]=intervalo();return diasEntre(a,b)};
window.czModo=function(m){if(m==='mes'&&CZ.m!=='mes'){/* mantém o mês que estava na tela */}
 else if(m!=='mes'&&CZ.m==='mes'){const h=hoje();CZ.a=h.slice(0,7)===CZ.a.slice(0,7)?h:CZ.a.slice(0,7)+'-01'}
 CZ.m=m;sync();render()};
window.czNav=function(n){if(n===0)CZ.a=hoje();else if(CZ.m==='mes'){const y=+CZ.a.slice(0,4),m=+CZ.a.slice(5,7);CZ.a=iso(new Date(y,m-1+n,1))}else CZ.a=addD(segDe(CZ.a),n*(CZ.m==='4s'?28:7));sync();render()};
/* compatibilidade com os botões antigos */
window.verPW=function(v){if(v==='mes')CZ.m='mes';else if(v==='prox'){CZ.m='4s';CZ.a=hoje()}else{CZ.m='sem';CZ.a=v}sync();render()};
window.mesNav=function(n){if(n===0)return czNav(0);CZ.m='mes';czNav(n)};

function rotPer(){const [a,b]=intervalo(),h=hoje();
 if(CZ.m==='mes'){const t=MESES[+a.slice(5,7)-1];return {t:t[0].toUpperCase()+t.slice(1)+' de '+a.slice(0,4),s:diasEntre(a,b).filter(diaProd).length+' dias com produção',ag:h.slice(0,7)===a.slice(0,7)}}
 const f=CZ.m==='sem'?addD(a,4):addD(a,25),ma=+a.slice(5,7)-1,mf=+f.slice(5,7)-1;
 const t=ma===mf?`${dmx(a)} a ${dmx(f)} de ${MESES[mf]}`:`${dmx(a)} de ${MESES[ma]} a ${dmx(f)} de ${MESES[mf]}`;
 return {t:t+' de '+f.slice(0,4),s:CZ.m==='sem'?'Semana '+semIso(a):'Semanas '+semIso(a)+' a '+semIso(addD(a,21)),ag:h>=a&&h<=b}}

/* ---------- grade ---------- */
function celula(s,t,h,lg){
 const bl=!diaProd(t),c=capDia(s),k=kgDia(s,t),f=c>0?k/c:(k>0?2:0),cor=ocCor(f),ops=OPs.filter(o=>o.s===s&&o.dt===t),sel=CZ.dt===t&&CZ.sku&&P[CZ.sku]&&P[CZ.sku].g===s;
 const cls=['cz-c'];if(t===h)cls.push('hj');if(t<h)cls.push('pass');if(ops.length)cls.push('has');if(sel)cls.push('sel');
 if(bl&&!ops.length){const n=(CAL[t]||{}).nome||TIPOS[tipoDia(t)]||'Sem produção';cls.push('fer');return `<div class="${cls.join(' ')}" title="${esc(n)}: sem produção"><span>${esc(n)}</span></div>`}
 if(bl||(c>0&&k>c)||(c<=0&&k>0))cls.push('over');
 const cards=ops.map(o=>{const st=STC[o.st]||'pl';return `<div class="cz-op st-${st}" data-op="${esc(o.id)}" onclick="event.stopPropagation()" title="${esc(o.id)} · ${esc(P[o.sku]?P[o.sku].n:o.sku)}\n${fmt(o.qtd)} kg de acabado · ${esc(o.st)}${o.pr?'\nProduzido: '+fmt(o.pr)+' kg':''}"><div class="l1"><b>${esc(o.id)}</b><i>${fmt(o.qtd)} kg</i></div><em>${esc(nm(o))}</em>${lg?'':`<span class="st">${esc(o.st)}</span>`}</div>`}).join('');
 const oc=bl?`<div class="cz-oc r"><b>OP em dia sem produção</b></div>`
  :c>0?`<div class="cz-oc ${k?cor:'z'}" title="${esc(s)} · ${rotDia(t)}: ${fmt(k)} de ${fmt(c)} kg (${pct(f)})"><b>${k?Math.round(f*100)+'%':'livre'}</b><div class="cz-ocb"><i style="width:${Math.min(100,f*100)}%"></i></div>${lg?'':`<span>${k?fmt(k)+' / ':''}${fmt(c)} kg</span>`}</div>`
  :`<div class="cz-oc ${k?'r':'z'}"><b>${k?fmt(k)+' kg':''}</b><span>sem capacidade cadastrada</span></div>`;
 return `<div class="${cls.join(' ')}" data-s="${esc(s)}" data-t="${t}" onclick="czDia('${esc(s)}','${t}')">${cards}${bl?'':'<div class="cz-add">+ programar</div>'}${oc}</div>`}

window.planoGrade=function(IX){if(!IX.length)return '<p class="sub">Nenhum dia neste período.</p>';
 const h=hoje(),[ra,rb]=intervalo(),wks=[...new Set(IX.map(segDe))],sab=IX.some(t=>dIso(t).getDay()===6),dom=IX.some(t=>dIso(t).getDay()===0);
 const offs=[0,1,2,3,4].concat(sab||dom?[5]:[],dom?[6]:[]),lg=wks.length>1,cols=`var(--czl,132px) repeat(${offs.length},minmax(0,1fr))`;
 return wks.map(w=>{const ds=offs.map(o=>addD(w,o)),dent=t=>t>=ra&&t<=rb&&IX.includes(t);
  const hd=`<div class="cz-wn">${lg?'Semana '+semIso(w):''}</div>`+ds.map(t=>{if(!dent(t))return `<div class="cz-h fora"><span class="d">${DSEM[dIso(t).getDay()]}</span><span class="n">${t.slice(8)}</span><span class="m">${MC(+t.slice(5,7)-1)}</span></div>`;
   const k=tipoDia(t),c=CAL[t]||{},tag=k==='feriado'||k==='parada'?`<span class="cz-tag">${esc(c.nome||TIPOS[k])}</span>`:k==='extra'?`<span class="cz-tag ext">${esc(c.nome||'dia extra')}</span>`:t===h?'<span class="cz-tag">hoje</span>':'';
   return `<div class="cz-h${t===h?' hj':''}${t<h?' pass':''}"><span class="d">${DSEM[dIso(t).getDay()]}</span><span class="n">${t.slice(8)}</span><span class="m">${MC(+t.slice(5,7)-1)}</span>${tag}</div>`}).join('');
  const rows=SET.map(s=>{const pd=ds.filter(t=>dent(t)&&diaProd(t)),cp=capDia(s),tot=pd.reduce((a,t)=>a+kgDia(s,t),0),m=cp>0&&pd.length?tot/(cp*pd.length):0;
   const lab=`<div class="cz-s" style="--sc:${SCOR[s]||'#999'}"><span class="t">${EMO[s]||''} ${esc(s)}</span><small>${fmt(cp)} kg/dia</small><small>semana: <b class="oc-t ${tot?ocCor(m):''}">${pct(m)}</b></small></div>`;
   return lab+ds.map(t=>dent(t)?celula(s,t,h,lg):'<div class="cz-c fora"></div>').join('')}).join('');
  return `<div class="cz-wkw"><div class="cz-wk" style="grid-template-columns:${cols}">${hd}${rows}</div></div>`}).join('')};

/* ---------- tela ---------- */
const diasOk=()=>diasProg();
function optDiasCZ(){const ds=diasOk(),d0=CZ.dt&&ds.includes(CZ.dt)?CZ.dt:diaPadrao();CZ.dt=d0;return ds.map(t=>`<option value="${t}" ${t===d0?'selected':''}>${rotDia(t)}${t===hoje()?' (hoje)':''}${CAL[t]&&CAL[t].tipo==='extra'?' · extra':''}</option>`).join('')}
V.plano=()=>{const L=calcList();if(!CZ.sku||!P[CZ.sku]||!L.some(p=>p.c===CZ.sku))CZ.sku=L[0]&&L[0].c;const r=rotPer(),M=[['sem','Semana'],['4s','4 semanas'],['mes','Mês']];
 return `<h2>Plano de produção</h2><p class="sub">Clique num dia da grade para programar uma OP nele. Quantidades em kg de produto acabado.</p>
<div class="card cz-f noprint" id="czF"><div class="cz-ft"><span class="cz-ic">+</span><b>Programar nova OP</b><span class="sub">escolha o produto, a quantidade e o dia</span></div>
<div class="cz-fr"><label class="w">Produto<select id="pS" onchange="prevPlano()">${opt(L.map(p=>[p.c,p.c+' · '+p.n]),CZ.sku)}</select></label>
<label>Lançar por<span class="cz-seg"><button type="button" class="${PM==='mp'?'on':''}" onclick="czPM('mp')" title="Quantidade de matéria-prima que entra">Matéria-prima</button><button type="button" class="${PM==='pa'?'on':''}" onclick="czPM('pa')" title="Quantidade de produto acabado que sai">Acabado</button></span></label>
<label><span id="pQl">${PM==='mp'?'MP (kg)':'Acabado (kg)'}</span><input id="pQ" type="number" min="0" step="10" value="${+CZ.q||0}" oninput="prevPlano()" onkeydown="if(event.key==='Enter')addOP()"></label>
<label>Dia<select id="pD" onchange="prevPlano()">${optDiasCZ()}</select></label>
<button class="cz-go" onclick="addOP()">Programar OP</button></div><div id="pPrev" class="cz-pv"></div></div>
<div class="cz-tb noprint"><div class="cz-nav"><button class="ghost cz-ar" onclick="czNav(-1)" title="Período anterior" aria-label="Período anterior">‹</button><button class="ghost" onclick="czNav(0)">Hoje</button><button class="ghost cz-ar" onclick="czNav(1)" title="Próximo período" aria-label="Próximo período">›</button></div>
<div class="cz-per"><b>${esc(r.t)}</b><small>${esc(r.s)}${r.ag?'<span class="cz-ag">agora</span>':''}</small></div>
<span class="cz-seg">${M.map(([k,t])=>`<button type="button" class="${CZ.m===k?'on':''}" onclick="czModo('${k}')">${t}</button>`).join('')}</span></div>
<div class="card cz-card ${CZ.m==='sem'?'cz-1':'cz-n'}">${planoGrade(diasPlano())}</div>
<div class="cz-lg noprint"><span><b>Ocupação do dia:</b></span><span><i class="q cz-g"></i>até 85%</span><span><i class="q cz-y"></i>85% a 100%</span><span><i class="q cz-r"></i>acima da capacidade</span>
<span style="margin-left:10px"><b>OP:</b></span><span><i class="b" style="background:#8a8380"></i>Planejada</span><span><i class="b" style="background:#c98700"></i>Liberada</span><span><i class="b" style="background:#2459a6"></i>Em produção</span><span><i class="b" style="background:#1d7a46"></i>Concluída</span>
<span style="margin-left:10px"><i class="t"></i>hoje</span><span><i class="h"></i>sem produção (feriados na aba Admin)</span></div>
${capPainel()}`};

window.czPM=function(m){PM=m;document.querySelectorAll('#czF .cz-seg button').forEach((b,i)=>b.classList.toggle('on',(i===0)===(m==='mp')));const l=$('#pQl');if(l)l.textContent=m==='mp'?'MP (kg)':'Acabado (kg)';prevPlano()};

/* prévia: MP − perda = acabado, e como fica a ocupação do dia */
window.prevPlano=function(){const e=$('#pPrev'),s=$('#pS');if(!e||!s)return;const p=P[s.value];if(!p)return;const q=+$('#pQ').value||0,t=p.t,mp=PM==='mp'?q:q/(1-t),pa=PM==='mp'?q*(1-t):q;
 const dd=$('#pD')&&$('#pD').value,cp=capDia(p.g),k0=dd?kgDia(p.g,dd):0,kk=k0+pa,f=cp>0?kk/cp:0,cor=ocCor(f);
 CZ.sku=p.c;CZ.q=q;CZ.dt=dd||CZ.dt;
 e.innerHTML=`<span class="cz-pill">MP <b>${fmt(mp)} kg</b></span><span class="cz-op-s">−</span><span class="cz-pill p">perda ${pct(t)} <b>${fmt(mp-pa)} kg</b></span><span class="cz-op-s">=</span><span class="cz-pill a">acabado <b>${fmt(pa)} kg</b></span>
 ${dd&&cp>0?`<span class="cz-cap ${cor}" title="desconto ${pct(p.d||0)} · injeção ${pct(p.i||0)}">${EMO[p.g]||''} ${esc(p.g)} em ${rotDia(dd)}: <span class="cz-ocb"><i style="width:${Math.min(100,f*100)}%"></i></span><b>${pct(f)}</b> ${fmt(kk)} de ${fmt(cp)} kg${f>1?' · passa da capacidade':''}</span>`:''}`;
 document.querySelectorAll('.cz-c.sel').forEach(x=>x.classList.remove('sel'));
 if(dd)document.querySelectorAll(`.cz-c[data-t="${dd}"]`).forEach(x=>{if(x.dataset.s===p.g)x.classList.add('sel')})};

/* clique no dia: prepara o formulário com aquele setor e dia */
window.czDia=function(s,t){if(!diaProd(t))return toast('Esse dia não tem produção');if(!diasOk().includes(t))return toast('Dá para programar da segunda desta semana até 8 semanas à frente');
 const sS=$('#pS'),sD=$('#pD');if(!sS||!sD)return;
 if(!P[sS.value]||P[sS.value].g!==s){const p=calcList().find(x=>x.g===s);if(p)sS.value=p.c}
 sD.value=t;CZ.dt=t;prevPlano();const f=$('#czF');f.scrollIntoView({behavior:'smooth',block:'nearest'});f.classList.remove('cz-flash');void f.offsetWidth;f.classList.add('cz-flash');
 const q=$('#pQ');setTimeout(()=>{q.focus();q.select()},250)};

/* depois de programar: mostra o período do dia escolhido e destaca a OP nova */
const add0=window.addOP;
window.addOP=function(){const dt=$('#pD')&&$('#pD').value,n0=OPs.length;if(dt&&!diasPlano().includes(dt)){CZ.a=dt;if(CZ.m==='mes')CZ.a=dt;sync()}
 add0.apply(this,arguments);if(OPs.length>n0){const id=OPs[OPs.length-1].id,el=document.querySelector(`.cz-op[data-op="${id}"]`);if(el){el.classList.add('novo');el.scrollIntoView({behavior:'smooth',block:'nearest'})}}};
sync();
})();
</script>
