/* v3.0 · Organização, fluidez e área do administrador
   - Menu lateral em grupos (registro MENU30: para criar telas novas basta registrar aqui)
   - Tabelas com busca rápida, ordenação por coluna e cabeçalho fixo
   - Quem está online (só admin) · Suporte: sugestões e melhorias dos usuários
   - Laboratório de módulos futuros com briefing (só admin)
   - Leitor de PDF aprende com cada fornecedor e avisa pedido repetido */
(()=>{
const $$=(s,r)=>[...(r||document).querySelectorAll(s)];
const E=s=>(typeof esc==='function'?esc(s):String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';'));
const T30=window.T30={tempo:0};

/* ---------- 1. Menu em grupos ---------- */
/* Para uma tela nova no futuro: V.minha=()=>`...`; um <a data-v="minha"> no menu; e o id no grupo certo abaixo. */
const MENU30=window.MENU30=[
 ['Visão geral',['painel','avisos','relatorios']],
 ['Planejamento',['plano','carteira','calculo','ordens']],
 ['Produção',['apontamento','formulario','produtos','fotos']],
 ['Suprimentos',['materiais','estoque','pedidos']],
 ['Áreas',['areas']],
 ['Gestão',['admin']]];
const GRUPO30=window.GRUPO30={};MENU30.forEach(([g,ids])=>ids.forEach(i=>GRUPO30[i]=g));
function menuGrupos(){const as=document.querySelector('aside');if(!as||as.dataset.g30)return;as.dataset.g30='1';
 const links={};$$('a[data-v]',as).forEach(a=>links[a.dataset.v]=a);const usados=new Set();
 let ancora=$$('a[data-v]',as)[0];if(!ancora)return;const box=document.createElement('nav');box.className='m30';ancora.before(box);
 MENU30.forEach(([g,ids])=>{const h=document.createElement('div');h.className='m30g';h.textContent=g;h.dataset.g=g;box.appendChild(h);
  ids.forEach(i=>{if(links[i]){box.appendChild(links[i]);usados.add(i)}})});
 Object.keys(links).forEach(i=>{if(!usados.has(i))box.appendChild(links[i])})}
function menuMostra(){$$('aside .m30g').forEach(h=>{let n=h.nextElementSibling,vis=false;
 while(n&&!n.classList.contains('m30g')){if(n.style.display!=='none')vis=true;n=n.nextElementSibling}h.style.display=vis?'':'none'})}

/* ---------- 2. Tabelas: busca, ordenação, cabeçalho fixo ---------- */
const FIL30={};
function numBR(t){t=(t||'').replace(/[R$%\s]/g,'');let m=/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/.exec(t);
 if(m){const y=m[3]?(m[3].length===2?2000+ +m[3]:+m[3]):2000;return y*1e4+ +m[2]*100+ +m[1]}
 if(/^-?[\d.]+(,\d+)?$/.test(t))return parseFloat(t.replace(/\./g,'').replace(',','.'));
 if(/^-?\d+(\.\d+)?$/.test(t))return parseFloat(t);return null}
function tabelas(){const main=document.getElementById('main');if(!main)return;const v=(document.querySelector('aside a.on')||{dataset:{}}).dataset.v||'';
 $$('table',main).forEach((tb,ti)=>{if(tb.dataset.t30||tb.closest('.fs-t,.t30no,#e24sino')||tb.classList.contains('fs-t'))return;
  const rows=[...tb.rows];if(rows.length<5)return;const h=rows[0];if(!h||!h.cells.length||![...h.cells].every(c=>c.tagName==='TH'))return;
  const corpo=rows.slice(1);if(corpo.some(r=>[...r.cells].some(c=>c.rowSpan>1||c.tagName==='TH'))||corpo.some(r=>r.cells.length!==h.cells.length&&r.cells.length>1))return;
  tb.dataset.t30='1';tb.classList.add('t30');
  [...h.cells].forEach((th,ci)=>{if(!th.textContent.trim())return;th.classList.add('t30s');th.tabIndex=0;th.title='Clique para ordenar';
   const ord=()=>{const d=th.dataset.o==='a'?'d':'a';[...h.cells].forEach(c=>delete c.dataset.o);th.dataset.o=d;
    const rs=[...tb.rows].slice(1),k=r=>(r.cells[ci]||{}).textContent||'';
    rs.sort((a,b)=>{const x=k(a).trim(),y=k(b).trim(),nx=numBR(x),ny=numBR(y);let c=(nx!=null&&ny!=null)?nx-ny:x.localeCompare(y,'pt-BR',{numeric:true});return d==='a'?c:-c});
    const p=rs[0]&&rs[0].parentNode;rs.forEach(r=>p.appendChild(r))};
   th.addEventListener('click',ord);th.addEventListener('keydown',e=>{if(e.key==='Enter')ord()})});
  if(corpo.length>=8){const k=v+':'+ti,box=document.createElement('div');box.className='t30f';
   box.innerHTML=`<input type="search" placeholder="Filtrar esta tabela…" aria-label="Filtrar tabela"><span></span>`;
   const inp=box.firstChild,cont=box.lastChild,wrap=tb.closest('.sc')||tb;wrap.before(box);
   const aplica=()=>{const q=inp.value.trim().toLowerCase();FIL30[k]=inp.value;let n=0;[...tb.rows].slice(1).forEach(r=>{const ok=!q||r.textContent.toLowerCase().includes(q);r.style.display=ok?'':'none';if(ok)n++});
    cont.textContent=q?n+' de '+(tb.rows.length-1):''};
   inp.addEventListener('input',aplica);if(FIL30[k]){inp.value=FIL30[k];aplica()}}
  if(corpo.length>25){const w=tb.closest('.sc');if(w)w.classList.add('t30long')}})}

/* ---------- 3. Presença: quem está online ---------- */
let P30t=null,P30tela='';
function telaAtual(){return (document.querySelector('aside a.on')||{dataset:{}}).dataset.v||''}
function ping(on){try{if(typeof sb==='undefined'||!sb||!me)return;sb.rpc('pcp_presenca_ping',{p_tela:telaAtual()||null,p_online:on!==false,p_disp:innerWidth<=760?'celular':'computador'}).then(()=>{},()=>{})}catch(e){}}
function presencaLiga(){if(P30t)return;ping(true);P30t=setInterval(()=>{if(document.visibilityState==='visible')ping(true)},45000)}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&me)ping(true)});
addEventListener('pagehide',()=>ping(false));
if(typeof sair==='function'){const s0=sair;window.sair=function(){ping(false);clearInterval(P30t);P30t=null;ONL=null;SUG=null;MOD30=null;MOLDES=null;const m=document.getElementById('m30');if(m)m.remove();return s0.apply(this,arguments)}}
let ONL=null,ONLt=null;
const TEMPO=d=>{const s=Math.max(0,(Date.now()-Date.parse(d))/1000);return s<60?'agora':s<3600?Math.round(s/60)+' min':s<86400?Math.round(s/3600)+' h':Math.round(s/86400)+' d'};
const NOMETELA=k=>{const a=document.querySelector(`aside a[data-v="${k}"]`);return a?(a.dataset.t||a.textContent.trim()):(k||'—')};
async function onlineCarrega(){if(!sb)return;const {data,error}=await sb.rpc('pcp_presenca_lista');ONL=error?{erro:error.message||String(error)}:data||[];const c=document.getElementById('p30on');if(c)c.innerHTML=onlineHTML()}
function onlineHTML(){if(!ONL)return '<p class="sub">Carregando…</p>';if(ONL.erro)return `<p class="sub">Não foi possível ler: ${E(ONL.erro)}</p>`;
 const on=ONL.filter(x=>x.online),off=ONL.filter(x=>!x.online).slice(0,8);
 const li=x=>`<li class="${x.online?'on':''}"><i></i><b>${E(x.nome||x.usuario)}</b><small>${E(((typeof USERS!=='undefined'&&USERS[x.setor])||{}).area||x.setor||'')}${x.online?' · em '+E(NOMETELA(x.tela))+' · '+E(x.dispositivo||''):' · visto há '+TEMPO(x.visto_em)}</small>${x.online?`<em>há ${TEMPO(x.entrou_em)}</em>`:''}</li>`;
 return `<div class="p30h"><b class="p30n">${on.length}</b> ${on.length===1?'pessoa online':'pessoas online'} agora</div><ul class="p30l">${on.map(li).join('')||'<li class="sub">Ninguém além de você.</li>'}</ul>${off.length?`<details><summary>Últimos acessos</summary><ul class="p30l">${off.map(li).join('')}</ul></details>`:''}`}
function onlinePainel(){if(!ONLt){onlineCarrega();ONLt=setInterval(()=>{if(telaAtual()==='admin'&&document.visibilityState==='visible')onlineCarrega();else{clearInterval(ONLt);ONLt=null}},15000)}
 return `<div class="card c30"><h3>Quem está online <span class="p30v" title="Atualiza a cada 15 segundos">ao vivo</span></h3><div id="p30on">${onlineHTML()}</div></div>`}

/* ---------- 4. Suporte: sugestões e melhorias ---------- */
const SIT={novo:'Novo',analisando:'Em análise',aprovado:'Aprovado',feito:'Feito',recusado:'Recusado'};
const TIPO={sugestao:'Sugestão',melhoria:'Melhoria',problema:'Problema',duvida:'Dúvida'};
let SUG=null,SUGf='abertos';
async function sugCarrega(){if(!sb)return;const {data,error}=await sb.from('pcp_sugestoes').select('*').order('criado_em',{ascending:false}).limit(200);SUG=error?{erro:error.message}:data||[];pintaSup();
 const c=document.getElementById('s30adm');if(c)c.innerHTML=sugAdmHTML();const m=document.getElementById('s30meus');if(m)m.innerHTML=sugMeusHTML()}
function pintaSup(){const b=document.getElementById('s30bt');if(!b)return;const n=nuvemAdmin&&Array.isArray(SUG)?SUG.filter(x=>x.situacao==='novo').length:0;const em=b.querySelector('em');em.textContent=n;em.style.display=n?'':'none'}
function botaoSup(){if(document.getElementById('s30bt'))return;const s=document.getElementById('v2sino');if(!s)return;const b=document.createElement('button');b.className='v2ic';b.id='s30bt';b.type='button';
 b.title='Suporte: sugestões e melhorias';b.setAttribute('aria-label','Suporte: sugestões e melhorias');
 b.innerHTML='<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg><em style="display:none"></em>';
 b.onclick=()=>supAbre();s.before(b);if(nuvemAdmin&&SUG===null)sugCarrega()}
function modal(html,cls){let m=document.getElementById('m30');if(m)m.remove();m=document.createElement('div');m.id='m30';m.className=cls||'';
 m.innerHTML=`<div class="m30c" role="dialog" aria-modal="true"><button class="m30x" type="button" aria-label="Fechar">✕</button>${html}</div>`;document.body.appendChild(m);
 const f=()=>m.remove();m.querySelector('.m30x').onclick=f;m.addEventListener('click',e=>{if(e.target===m)f()});
 const k=e=>{if(e.key==='Escape'){f();removeEventListener('keydown',k)}};addEventListener('keydown',k);return m}
window.supAbre=()=>{const m=modal(`<h3>Falar com o suporte</h3><p class="sub">Mande uma sugestão, melhoria, problema ou dúvida. O administrador recebe e responde aqui.</p>
 <div class="s30fm"><label>Tipo<select id="s30t">${Object.entries(TIPO).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></label>
 <label>Tela<input id="s30tela" value="${E(NOMETELA(telaAtual()))}" maxlength="40"></label>
 <label class="w">Assunto<input id="s30ti" maxlength="120" placeholder="Ex.: mostrar o total de kg no plano"></label>
 <label class="w">Detalhes<textarea id="s30tx" rows="4" maxlength="4000" placeholder="Conte o que acontece e como poderia ficar melhor"></textarea></label></div>
 <div class="s30ac"><button type="button" class="btn" id="s30ok">Enviar</button><span id="s30msg" class="sub"></span></div>
 <h4>Meus chamados</h4><div id="s30meus">${sugMeusHTML()}</div>`);
 m.querySelector('#s30ti').focus();m.querySelector('#s30ok').onclick=supEnvia;if(SUG===null)sugCarrega()};
async function supEnvia(){const ti=$('#s30ti').value.trim(),msg=$('#s30msg');if(ti.length<3){msg.textContent='Escreva um assunto.';return}
 const b=$('#s30ok');b.disabled=true;msg.textContent='Enviando…';
 const {error}=await sb.rpc('pcp_sugestao_abrir',{p_tipo:$('#s30t').value,p_titulo:ti,p_texto:$('#s30tx').value.trim(),p_tela:$('#s30tela').value.trim()});
 b.disabled=false;if(error){msg.textContent='Não foi possível enviar: '+(error.message||error);return}
 $('#s30ti').value='';$('#s30tx').value='';msg.textContent='';toast('Chamado enviado ao suporte. Obrigado!');sugCarrega()}
function sugMeusHTML(){if(SUG===null)return '<p class="sub">Carregando…</p>';if(SUG.erro)return `<p class="sub">${E(SUG.erro)}</p>`;
 const meus=SUG.filter(x=>x.autor===nuvemId);if(!meus.length)return '<p class="sub">Você ainda não abriu chamados.</p>';
 return `<ul class="s30l">${meus.slice(0,20).map(x=>`<li><span class="s30st ${x.situacao}">${SIT[x.situacao]}</span><b>${E(x.titulo)}</b><small>${E(TIPO[x.tipo]||x.tipo)} · ${new Date(x.criado_em).toLocaleDateString('pt-BR')}</small>${x.resposta?`<p class="s30r">Resposta: ${E(x.resposta)}</p>`:''}</li>`).join('')}</ul>`}
function sugAdmHTML(){if(SUG===null)return '<p class="sub">Carregando…</p>';if(SUG.erro)return `<p class="sub">Não foi possível ler: ${E(SUG.erro)}</p>`;
 const ab=x=>['novo','analisando','aprovado'].includes(x.situacao),L=SUG.filter(x=>SUGf==='todos'||(SUGf==='abertos'?ab(x):x.situacao===SUGf));
 const cont=k=>SUG.filter(x=>k==='todos'||(k==='abertos'?ab(x):x.situacao===k)).length;
 return `<div class="s30fx">${['abertos','novo','feito','recusado','todos'].map(k=>`<button type="button" aria-pressed="${SUGf===k}" onclick="SUGf30('${k}')">${k==='abertos'?'Abertos':k==='todos'?'Todos':SIT[k]} <small>${cont(k)}</small></button>`).join('')}</div>
 <ul class="s30l adm">${L.map(x=>`<li><span class="s30st ${x.situacao}">${SIT[x.situacao]}</span><b>${E(x.titulo)}</b><small>${E(TIPO[x.tipo]||x.tipo)} · ${E(x.autor_nome||'')} · ${E(((typeof USERS!=='undefined'&&USERS[x.setor])||{}).area||x.setor||'')} · tela ${E(x.tela||'—')} · ${new Date(x.criado_em).toLocaleString('pt-BR')}</small>${x.texto?`<p>${E(x.texto)}</p>`:''}
 <div class="s30rs"><select id="s30s${x.id}">${Object.entries(SIT).map(([k,v])=>`<option value="${k}"${k===x.situacao?' selected':''}>${v}</option>`).join('')}</select><input id="s30r${x.id}" maxlength="2000" placeholder="Resposta para quem abriu" value="${E(x.resposta||'')}"><button type="button" onclick="SUGr30(${x.id})">Salvar</button></div></li>`).join('')||'<li class="sub">Nada aqui.</li>'}</ul>`}
window.SUGf30=k=>{SUGf=k;const c=document.getElementById('s30adm');if(c)c.innerHTML=sugAdmHTML()};
window.SUGr30=async id=>{const {error}=await sb.rpc('pcp_sugestao_responder',{p_id:id,p_situacao:$('#s30s'+id).value,p_resposta:$('#s30r'+id).value.trim()||null});
 if(error)return toast('Não foi possível salvar: '+(error.message||error));toast('Chamado atualizado');sugCarrega()};
function sugPainel(){if(SUG===null)sugCarrega();return `<div class="card c30"><h3>Suporte: sugestões e melhorias dos usuários</h3><div id="s30adm">${sugAdmHTML()}</div></div>`}

/* ---------- 5. Laboratório de módulos futuros (só admin) ---------- */
const PRI={1:'Alta',2:'Média',3:'Baixa'},ESF={P:'Pequeno (1–2 dias)',M:'Médio (3–5 dias)',G:'Grande (1–2 semanas)'};
let LABg='Todos',MOD30=null;
/* os briefings ficam no banco (pcp_modulos_futuros, só o admin lê): não aparecem no código da página nem no F12 de outros usuários */
async function labCarrega(){if(!sb)return;const {data,error}=await sb.from('pcp_modulos_futuros').select('id,nome,grupo,esforco,prioridade,objetivo,problema,como,dados,pronto,situacao,ordem').order('ordem');
 MOD30=error?{erro:error.message}:(data||[]).map(m=>({id:m.id,n:m.nome,g:m.grupo,e:m.esforco,pr:m.prioridade,obj:m.objetivo,prob:m.problema,como:m.como,dados:m.dados,pronto:m.pronto,sit:m.situacao}));
 const c=document.getElementById('l30');if(c)c.innerHTML=labHTML()}
function labHTML(){if(MOD30===null){labCarrega();return '<p class="sub">Carregando…</p>'}if(MOD30.erro)return `<p class="sub">Não foi possível ler: ${E(MOD30.erro)}</p>`;const M=MOD30;const gs=['Todos',...new Set(M.map(m=>m.g))];const L=M.filter(m=>LABg==='Todos'||m.g===LABg).sort((a,b)=>a.pr-b.pr);
 return `<div class="s30fx">${gs.map(g=>`<button type="button" aria-pressed="${LABg===g}" onclick="LAB30g('${E(g)}')">${E(g)}</button>`).join('')}</div>
 <div class="l30g">${L.map(m=>`<button type="button" class="l30c pr${m.pr}" onclick="LAB30('${m.id}')"><span class="l30t">${E(m.g)}</span><b>${E(m.n)}</b><small>${E(m.obj)}</small><span class="l30p">Prioridade ${PRI[m.pr]} · esforço ${m.e}</span></button>`).join('')}</div>`}
window.LAB30g=g=>{LABg=g;const c=document.getElementById('l30');if(c)c.innerHTML=labHTML()};
window.LAB30=id=>{const m=(Array.isArray(MOD30)?MOD30:[]).find(x=>x.id===id);if(!m)return;
 modal(`<span class="l30t">${E(m.g)} · módulo futuro</span><h3>${E(m.n)}</h3><dl class="l30b">
 <dt>Objetivo</dt><dd>${E(m.obj)}</dd><dt>Problema que resolve</dt><dd>${E(m.prob)}</dd><dt>Como funcionaria</dt><dd>${E(m.como)}</dd>
 <dt>Dados e banco</dt><dd>${E(m.dados)}</dd><dt>Esforço estimado</dt><dd>${ESF[m.e]}</dd><dt>Prioridade sugerida</dt><dd>${PRI[m.pr]}</dd><dt>Pronto quando</dt><dd>${E(m.pronto)}</dd></dl>
 <p class="sub">Briefing do conselho (Criativo Daniel e Projetos José). Para virar projeto, peça ao Coordenador Moisés.</p>`,'l30m')};
function labPainel(){return `<div class="card c30"><h3>Laboratório: módulos futuros <span class="p30v l30v">só o admin vê</span></h3><p class="sub">Ideias do conselho para as próximas versões. Toque em um módulo para ver o briefing.</p><div id="l30">${labHTML()}</div></div>`}

/* Admin: quem está online, suporte e laboratório entram no topo da tela */
if(V.admin){const a0=V.admin;V.admin=function(){const h=a0.apply(this,arguments);if(!nuvemAdmin)return h;
 const extra=`<div class="g30">${onlinePainel()}${sugPainel()}</div>${labPainel()}`;const i=h.indexOf('</h2>');return i>=0?h.slice(0,i+5)+extra+h.slice(i+5):extra+h}}

/* ---------- 6. Leitor de PDF: aprende com o fornecedor e avisa pedido repetido ---------- */
let MOLDES=null;
async function moldesCarrega(){if(MOLDES||!sb)return MOLDES;const {data}=await sb.from('pcp_leitor_moldes').select('*').limit(500);MOLDES={};(data||[]).forEach(m=>MOLDES[m.chave]=m);return MOLDES}
const chaveF=r=>{const c=String(r.cnpj||'').replace(/\D/g,'');if(c.length===14)return 'cnpj:'+c.slice(0,8);const f=(typeof norm==='function'?norm(r.forn||''):String(r.forn||'').toUpperCase()).replace(/[^A-Z0-9]/g,'');return f.length>=3?'forn:'+f.slice(0,40):''};
const nDesc=d=>(typeof norm==='function'?norm(d||''):String(d||'').toUpperCase()).replace(/\s+/g,' ').trim().slice(0,80);
window.leitor30Aplica=function(r){try{if(!r||!MOLDES)return r;const k=chaveF(r),m=MOLDES[k];r.cf=r.cf||{};r.notas=r.notas||[];
 if(m){let n=0;
  if(!r.comp&&m.comprador){r.comp=m.comprador;r.cf.comp='m';n++}
  if(!r.prev&&r.emi&&m.prazo_dias!=null&&typeof addDias==='function'){r.prev=addDias(r.emi,m.prazo_dias);r.cf.prev='m';n++}
  (r.itens||[]).forEach(it=>{const fix=m.itens&&m.itens[nDesc(it.prod)];if(fix&&fix!==it.prod){it.prod=fix;n++}
   if(!it.un&&m.unidade){it.un=m.unidade}});
  r.notas.unshift('fornecedor conhecido: o leitor já viu '+m.usos+' pedido(s) dele'+(n?' e completou '+n+' campo(s) com o que aprendeu (confira os campos amarelos)':''))}
 const P=(typeof PED!=='undefined'&&Array.isArray(PED))?PED:null;
 if(P&&r.num){const c=String(r.cnpj||'').replace(/\D/g,''),dup=P.find(p=>String(p.num||p.n||'')===String(r.num)&&(!c||String(p.cnpj||'').replace(/\D/g,'')===c));
  if(dup){r.notas.unshift('ATENÇÃO: o pedido nº '+r.num+' deste fornecedor já foi lançado. Confira antes de lançar de novo.');r.dup30=true}}
 r._o30={itens:(r.itens||[]).map(x=>({prod:x.prod}))};
 }catch(e){console.warn('3.0 leitor',e)}return r};
window.leitor30Aprende=function(orig,fin){try{if(!sb||!fin)return;const k=chaveF(fin);if(!k)return;const itens={};
 (fin.itens||[]).forEach((it,i)=>{const o=orig&&orig.itens&&orig.itens[i];const a=nDesc(o&&o.prod),b=String(it.prod||'').trim();if(a&&b&&nDesc(b)!==a)itens[a]=b.slice(0,120)});
 let prazo=null;if(fin.emi&&fin.prev){prazo=Math.round((Date.parse(fin.prev)-Date.parse(fin.emi))/864e5);if(!(prazo>=0&&prazo<=365))prazo=null}
 const u=((fin.itens||[]).find(x=>x.un)||{}).un||null;
 sb.rpc('pcp_leitor_aprender',{p_chave:k,p_fornecedor:fin.forn||null,p_comprador:fin.comp||null,p_prazo:prazo,p_unidade:u,p_itens:itens}).then(({error})=>{if(!error&&MOLDES){MOLDES[k]=Object.assign(MOLDES[k]||{usos:0,itens:{}},{comprador:fin.comp||(MOLDES[k]||{}).comprador,prazo_dias:prazo!=null?prazo:(MOLDES[k]||{}).prazo_dias});MOLDES[k].usos++;Object.assign(MOLDES[k].itens,itens)}},()=>{})}catch(e){console.warn('3.0 aprender',e)}};
if(typeof lancar==='function'){const la0=lancar;window.lancar=function(){const r=typeof RAS!=='undefined'&&RAS,n=Array.isArray(PED)?PED.length:0,o=r&&r._o30;
 const fin=r?{forn:r.forn,cnpj:r.cnpj,comp:r.comp,emi:r.emi,prev:r.prev,itens:(r.itens||[]).map(x=>({prod:x.q>0?x.prod:"",un:x.un}))}:null;
 const out=la0.apply(this,arguments);Promise.resolve(out).then(()=>{if(fin&&o&&Array.isArray(PED)&&PED.length>n)leitor30Aprende(o,fin)});return out}}
if(typeof lerPedido==='function'){const l0=lerPedido;window.lerPedido=function(){const r=l0.apply(this,arguments);return leitor30Aplica(r)}}

/* ---------- 7. Render: aplica tudo depois de cada tela ---------- */
const r0=window.render;window.render=function(){const t0=performance.now();const r=r0.apply(this,arguments);
 try{menuGrupos();menuMostra();if(me){presencaLiga();botaoSup();const t=telaAtual();if(t!==P30tela){P30tela=t;ping(true)}
   const g=GRUPO30[t],s=document.getElementById('v2s');if(s&&g&&!s.textContent)s.textContent=g;
   if(t==='pedidos')moldesCarrega()}tabelas()}catch(e){console.warn('3.0',e)}
 T30.tempo=Math.round(performance.now()-t0);return r};
menuGrupos();
})();
