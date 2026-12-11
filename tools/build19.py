#!/usr/bin/env python3
"""Gera a versão 1.9 (Projeto 2: dados seguros) a partir do index.html da 1.8.
uso: build19.py <index_1.8.html> <saida.html> teste|oficial"""
import sys, re

src, out, modo = sys.argv[1], sys.argv[2], sys.argv[3]
s = open(src, encoding='utf-8').read()

def troca(velho, novo, n=1):
    global s
    c = s.count(velho)
    if c != n:
        sys.exit(f'esperava {n} ocorrência(s), achei {c}: {velho[:90]!r}')
    s = s.replace(velho, novo)

# ---------------------------------------------------------------- camada de dados
ini = s.index('/* dados "únicos" (uma linha cada) */')
fim = s.index('async function nuvemPerfil')
NOVO = r'''/* ===== v1.9 · Dados seguros (Projeto 2) =====
   Cada OP, parada, recado, linha do diário, pedido e recebimento é uma linha própria no banco.
   Salvar manda só o registro que mudou, junto com a versão que o usuário tinha visto (base);
   o servidor junta campo a campo (pcp_salvar / pcp_estado_mesclar), então dois usuários
   mexendo ao mesmo tempo não apagam o trabalho um do outro. Apontamento soma no servidor (pcp_apontar). */
const J=JSON.stringify,cl=o=>o==null?o:JSON.parse(J(o));
const ehObj=o=>o!==null&&typeof o==='object'&&!Array.isArray(o);
function mesclar(b,m,a){/* igual a pcp_mesclar no banco: base, meu, atual */
 if(J(m)===J(b))return a;if(J(a)===J(b)||J(a)===J(m))return m;
 if(ehObj(b)&&ehObj(m)&&ehObj(a)){const r={...a};new Set([...Object.keys(b),...Object.keys(m),...Object.keys(a)]).forEach(k=>{const v=mesclar(b[k],m[k],a[k]);if(v===undefined)delete r[k];else r[k]=v});return r}
 return m}
const uid=()=>(crypto.randomUUID?crypto.randomUUID():Date.now().toString(36)+Math.random().toString(36).slice(2));
/* blocos que continuam em pcp_estado (um registro cada) */
const EST={
 frm:[()=>frm,v=>{frm=v}],
 sig:[()=>sig,v=>{sig=v||{}}],
 perdas:[()=>PERD,v=>{PERD=v||{};aplicaPerd();salvarPerd()}],
 mat:[()=>Object.fromEntries(Object.entries(M).map(([k,m])=>[k,m.est])),v=>{Object.entries(v||{}).forEach(([k,e])=>{if(M[k])M[k].est=e})}]};
const BASE={};/* última versão vinda do banco: 'op:<id>', 'ped:<id>', 'est:<bloco>' → texto JSON */
const RECV={};/* ids dos recebimentos já gravados, por pedido */
const MEUS=new Set();/* linhas do diário gravadas por esta tela (para não repetir quando o aviso ao vivo chega) */
let LOGN=0;/* quantas linhas do diário (log) já estão no banco; as novas ficam no começo da lista */
const baseDe=k=>BASE[k]?JSON.parse(BASE[k]):null;
const pedSem=p=>{const c=cl(limpa(p));delete c.rec;return c};
function chegouOP(d,snap){d=limpa(d);const k='op:'+d.id,i=OPs.findIndex(o=>o.id===d.id),b=snap!==undefined?snap:baseDe(k);
 let v=cl(d);if(i>=0&&b)v=mesclar(b,cl(OPs[i]),d);BASE[k]=J(d);v=migraDia(v);if(i>=0)OPs[i]=v;else OPs.push(v)}
function saiuOP(id){const i=OPs.findIndex(o=>o.id===id);if(i>=0)OPs.splice(i,1);delete BASE['op:'+id]}
function chegouPED(d,snap){d=limpa(d);delete d.rec;const k='ped:'+d.id,i=PED.findIndex(p=>String(p.id)===String(d.id)),b=snap!==undefined?snap:baseDe(k);
 let v=cl(d);if(i>=0&&b)v=mesclar(b,pedSem(PED[i]),d);BASE[k]=J(d);v.rec=i>=0?PED[i].rec:[];if(i>=0)PED[i]=v;else PED.unshift(v)}
function saiuPED(id){const i=PED.findIndex(p=>String(p.id)===String(id));if(i>=0)PED.splice(i,1);delete BASE['ped:'+id];delete RECV[id]}
function chegouEST(k,d,snap){d=limpa(d);const b=snap!==undefined?snap:baseDe('est:'+k),loc=cl(limpa(EST[k][0]()));
 const v=b?mesclar(b,loc,d):d;BASE['est:'+k]=J(d);EST[k][1](cl(v))}
const recDe=x=>({id:x.id,d:x.data,i:+x.item||0,q:+x.qtd,p:x.preco==null?null:+x.preco,nf:limpa(x.nf||'')});
function chegouREC(x){const p=PED.find(p=>String(p.id)===String(x.pedido_id));if(!p)return;p.rec=p.rec||[];
 const j=p.rec.findIndex(r=>r.id===x.id);if(x.deleted_at){if(j>=0)p.rec.splice(j,1);RECV[p.id]&&RECV[p.id].delete(x.id);return}
 if(j<0){p.rec.push(recDe(x));p.rec.sort((a,b)=>a.d<b.d?-1:1)}(RECV[p.id]=RECV[p.id]||new Set()).add(x.id)}
/* fotos continuam uma linha por foto em pcp_estado (foto:<id>) */
const colAtual=()=>{const o={};Object.keys(FOTOS).forEach(k=>o['foto:'+k]=JSON.stringify(limpa(fotoDado(k))));return o};
const ultDe=(k,d)=>JSON.stringify(k.startsWith('foto:')?limpa(fotoDado(k.slice(5))):d);
function nuvemTxt(){return nuvemEst==='err'?'⚠️ Não salvou no banco':nuvemEst==='salv'?'☁️ Salvando…':'☁️ Dados salvos no banco'}
function nuvemMarca(e){nuvemEst=e;const n=$('#nst');if(n)n.textContent=nuvemTxt()}
/* chamado depois de cada tela desenhada e quando pedidos/fotos são salvos */
function nuvemSing(){if(!NUVEM||!nuvemOk)return;clearTimeout(nuvemT);nuvemT=setTimeout(nuvemSalva,500)}
function nuvemCol(){if(!NUVEM||!nuvemOk)return;fotosSalva();nuvemSing()}
let salvando=false,deNovo=false;
async function nuvemSalva(){
 if(!NUVEM||!nuvemOk)return;if(salvando){deNovo=true;return}salvando=true;deNovo=false;
 const falhas=[],conf=[];let mudou=false;const ok=e=>{if(e)throw e};
 const tenta=async(bloco,f)=>{try{await f()}catch(e){falhas.push([bloco,e])}};
 nuvemMarca('salv');
 try{
  /* 1) ordens de produção (só PCP/admin editam; a produção aponta pelo pcp_apontar) */
  if(AuthGuard.podeGravar('ops',['pcp']))for(const o of OPs.slice()){const k='op:'+o.id,env=limpa(cl(o));if(BASE[k]===J(env))continue;
   await tenta('ops',async()=>{const {data,error}=await sb.rpc('pcp_salvar',{tabela:'ordens_producao',p_id:o.id,base:baseDe(k),novo:env});ok(error);
    if(data.renumerada){const ant=o.id;o.id=data.id;toast(`O número ${ant} já tinha sido usado por outro usuário: esta OP virou ${data.id}`)}
    if((data.conflitos||[]).length)conf.push(o.id+' ('+data.conflitos.join(', ')+')');chegouOP(data.dados,env);mudou=true})}
  /* 2) pedidos de compra (sem os recebimentos) */
  if(AuthGuard.podeGravar('ped')){
   for(const p of PED.slice()){const k='ped:'+p.id,env=pedSem(p);if(BASE[k]===J(env))continue;
    await tenta('ped:'+p.id,async()=>{const {data,error}=await sb.rpc('pcp_salvar',{tabela:'pedidos_compra',p_id:String(p.id),base:baseDe(k),novo:env});ok(error);
     if((data.conflitos||[]).length)conf.push('pedido '+(p.num||p.id)+' ('+data.conflitos.join(', ')+')');chegouPED(data.dados,env);mudou=true})}
   for(const k of Object.keys(BASE).filter(k=>k.startsWith('ped:'))){const id=k.slice(4);if(PED.some(p=>String(p.id)===id))continue;
    await tenta(k,async()=>{const {error}=await sb.rpc('pcp_excluir_registro',{tabela:'pedidos_compra',p_id:id});ok(error);delete BASE[k];delete RECV[id]})}
   /* recebimentos: novos entram, apagados vão para a lixeira */
   for(const p of PED){if(!BASE['ped:'+p.id])continue;const kn=RECV[p.id]=RECV[p.id]||new Set(),ids=new Set();
    for(const r of (p.rec||[])){if(r.id){ids.add(r.id);continue}const id=uid();
     await tenta('ped:'+p.id,async()=>{const {error}=await sb.from('recebimentos').insert({id,pedido_id:String(p.id),item:+r.i||0,data:r.d,qtd:+r.q,preco:r.p==null?null:+r.p,nf:r.nf||null});ok(error);r.id=id;kn.add(id);ids.add(id)})}
    for(const id of [...kn])if(!ids.has(id))await tenta('ped:'+p.id,async()=>{const {error}=await sb.rpc('pcp_excluir_registro',{tabela:'recebimentos',p_id:id});ok(error);kn.delete(id)})}}
  /* 3) paradas, recados e diário: só incluir */
  const np=paradas.filter(x=>!x.id);if(np.length&&AuthGuard.podeGravar('paradas')){const ids=np.map(()=>uid());
   await tenta('paradas',async()=>{const {error}=await sb.from('paradas').insert(np.map((x,i)=>({id:ids[i],dados:{...limpa(x),id:ids[i]}})));ok(error);np.forEach((x,i)=>x.id=ids[i])})}
  const nf=feed.filter(x=>!x.id).reverse();if(nf.length){const ids=nf.map(()=>uid());
   await tenta('feed',async()=>{const {error}=await sb.from('recados').insert(nf.map((x,i)=>({id:ids[i],area:String(x.a||'—').slice(0,60),texto:String(x.t||'').slice(0,2000)||'—',hora:String(x.h||'').slice(0,10)})));ok(error);nf.forEach((x,i)=>x.id=ids[i])})}
  const nl=log.length-LOGN;if(nl>0&&AuthGuard.podeGravar('log')){const novas=log.slice(0,nl).reverse(),ids=novas.map(()=>uid());
   await tenta('log',async()=>{ids.forEach(i=>MEUS.add(i));const {error}=await sb.from('diario_producao').insert(novas.map((t,i)=>({id:ids[i],texto:String(t).slice(0,1000)})));ok(error);LOGN+=nl})}
  /* 4) blocos de configuração (formulário, assinaturas, perdas, estoque) */
  for(const k of Object.keys(EST)){if(!AuthGuard.podeGravar(k))continue;const env=cl(limpa(EST[k][0]()));if(BASE['est:'+k]===J(env))continue;
   await tenta(k,async()=>{const {data,error}=await sb.rpc('pcp_estado_mesclar',{p_chave:k,base:baseDe('est:'+k),novo:env});ok(error);
    if((data.conflitos||[]).length)conf.push(AuthGuard.nomeBloco(k)+' ('+data.conflitos.join(', ')+')');chegouEST(k,data.dados,env);mudou=true})}
 }finally{salvando=false}
 if(conf.length)toast('Outro usuário mudou o mesmo campo ao mesmo tempo: '+conf.join('; ')+'. Ficou o seu valor; o histórico guarda os dois.');
 if(falhas.length){console.error('Falha ao salvar',falhas);nuvemMarca('err');const [k,e]=falhas[0];
  if(AuthGuard.sessaoExpirada(e)){toast(AuthGuard.msgErro(e,k));setTimeout(sair,1500);return}
  toast(AuthGuard.msgErro(e,k));
  if(falhas.some(([,e])=>AuthGuard.ehErroPermissao(e)))await nuvemRecarrega();
  return}
 nuvemMarca('');if(mudou)nuvemRedesenha();if(deNovo)nuvemSalva()}
/* fotos: como na 1.6/1.8 (uma linha por foto) */
async function fotosSalva(){const a=colAtual(),rows=[],del=[];
 Object.entries(a).forEach(([k,t])=>{if(ULT[k]!==t&&AuthGuard.podeGravar(k)){ULT[k]=t;rows.push({chave:k,dados:JSON.parse(t)})}});
 Object.keys(ULT).filter(k=>/^foto:/.test(k)&&!(k in a)&&AuthGuard.podeGravar(k)).forEach(k=>{delete ULT[k];del.push(k)});
 if(!rows.length&&!del.length)return;const falhas=[];
 for(const r of rows){const {error}=await sb.from('pcp_estado').upsert(r);if(error)falhas.push([r.chave,error])}
 if(del.length){const {error}=await sb.rpc('pcp_excluir',{chaves:del});if(error)del.forEach(k=>falhas.push([k,error]))}
 if(falhas.length){console.error(falhas);toast(AuthGuard.msgErro(falhas[0][1],falhas[0][0]));falhas.forEach(([k])=>delete ULT[k])}}
/* aplica uma foto vinda do banco */
function nuvemAplica(k,d){
 if(k.startsWith('foto:')){const id=k.slice(5);if(d==null){delete FOTOS[id];delete FOTOP[id];return}
  if(d.p&&/^fotos\/[A-Za-z0-9._-]+\.(jpg|jpeg|png|webp)$/.test(d.p)){FOTOP[id]=d.p;FOTOS[id]=FURL[d.p]||'';if(!FURL[d.p])fotoUrls()}
  else if(/^data:image\/(jpeg|png|webp);base64,/.test(d.u||''))FOTOS[id]=d.u}}
function nuvemRedesenha(){if(!me)return;const a=document.activeElement;
 if(a&&/INPUT|TEXTAREA|SELECT/.test(a.tagName)&&$('#main').contains(a)){nuvemPend=true;return}
 nuvemPend=false;render()}
document.addEventListener('focusout',()=>setTimeout(()=>{if(nuvemPend)nuvemRedesenha()},300));
async function tudo(q){const out=[];for(let de=0;;de+=500){const {data,error}=await q().range(de,de+499);if(error)throw error;out.push(...data);if(data.length<500)break}return out}
async function nuvemCarrega(){
 const [ops,par,rec,dia,peds,recs,est,fts]=await Promise.all([
  tudo(()=>sb.from('ordens_producao').select('id,dados').order('seq',{ascending:true})),
  tudo(()=>sb.from('paradas').select('id,dados').order('seq',{ascending:true})),
  tudo(()=>sb.from('recados').select('id,area,texto,hora').order('seq',{ascending:false})),
  tudo(()=>sb.from('diario_producao').select('id,texto').order('seq',{ascending:false})),
  tudo(()=>sb.from('pedidos_compra').select('id,dados').order('seq',{ascending:false})),
  tudo(()=>sb.from('recebimentos').select('id,pedido_id,item,data,qtd,preco,nf').order('data',{ascending:true}).order('seq',{ascending:true})),
  tudo(()=>sb.from('pcp_estado').select('chave,dados').in('chave',Object.keys(EST))),
  tudo(()=>sb.from('pcp_estado').select('chave,dados').like('chave','foto:%').order('ordem',{ascending:true}))]);
 Object.keys(BASE).forEach(k=>delete BASE[k]);Object.keys(RECV).forEach(k=>delete RECV[k]);
 OPs=ops.map(r=>{const d=limpa(r.dados);d.id=r.id;BASE['op:'+r.id]=J(d);return migraDia(cl(d))});
 paradas=par.map(r=>migraDia({...limpa(r.dados),id:r.id}));
 feed=rec.map(r=>({id:r.id,a:limpa(r.area),t:limpa(r.texto),h:limpa(r.hora||'')}));
 log=dia.map(r=>limpa(r.texto));LOGN=log.length;
 PED.length=0;peds.forEach(r=>{const d=limpa(r.dados);delete d.rec;d.id=d.id!=null?d.id:r.id;BASE['ped:'+r.id]=J(d);const v=cl(d);
  const rr=recs.filter(x=>x.pedido_id===r.id);v.rec=rr.map(recDe);RECV[r.id]=new Set(rr.map(x=>x.id));PED.push(v)});
 est.forEach(l=>{if(EST[l.chave])chegouEST(l.chave,l.dados,null)});
 Object.keys(FOTOS).forEach(k=>delete FOTOS[k]);fts.forEach(l=>{const d=limpa(l.dados);nuvemAplica(l.chave,d);ULT[l.chave]=ultDe(l.chave,d)});
 try{await calCarrega()}catch(e){console.warn('calendário/capacidade',e)}
 nuvemOk=true;nuvemSing();
}
async function nuvemRecarrega(){try{await nuvemCarrega();nuvemMarca('');render()}catch(e){console.error(e)}}
function nuvemOuve(){
 const ao=(t,f)=>c=>c.on('postgres_changes',{event:'*',schema:'public',table:t},ev=>{try{if(ev.new&&Object.keys(ev.new).length){f(ev.new);nuvemRedesenha()}}catch(e){console.error(e)}});
 let c=sb.channel('pcp19');
 c=ao('ordens_producao',r=>{if(r.deleted_at)saiuOP(r.id);else chegouOP({...r.dados,id:r.id})})(c);
 c=ao('paradas',r=>{const i=paradas.findIndex(x=>x.id===r.id);if(r.deleted_at){if(i>=0)paradas.splice(i,1)}else if(i<0)paradas.push(migraDia({...limpa(r.dados),id:r.id}))})(c);
 c=ao('recados',r=>{const i=feed.findIndex(x=>x.id===r.id);if(r.deleted_at){if(i>=0)feed.splice(i,1);return}if(i>=0)return;
  const j=feed.findIndex(x=>x.id);feed.splice(j<0?feed.length:j,0,{id:r.id,a:limpa(r.area),t:limpa(r.texto),h:limpa(r.hora||'')})})(c);
 c=ao('diario_producao',r=>{if(r.deleted_at||MEUS.has(r.id))return;log.splice(log.length-LOGN,0,limpa(r.texto));LOGN++})(c);
 c=ao('pedidos_compra',r=>{if(r.deleted_at)saiuPED(r.id);else chegouPED({...r.dados,id:r.dados&&r.dados.id!=null?r.dados.id:r.id})})(c);
 c=ao('recebimentos',chegouREC)(c);
 c=ao('pcp_estado',r=>{const k=r.chave;if(!k)return;
  if(EST[k]){if(!r.deleted_at)chegouEST(k,r.dados);return}
  if(k.startsWith('foto:')){const d=r.deleted_at?null:limpa(r.dados);if(d==null){if(!(k in ULT))return;delete ULT[k]}else{const t=JSON.stringify(d);if(ULT[k]===t)return;ULT[k]=t}nuvemAplica(k,d);return}
  if(k.startsWith('lixeira:foto:')){const f=k.replace(/^lixeira:\d+:/,'');if(f in ULT){delete ULT[f];nuvemAplica(f,null)}}})(c);
 c=ao('pcp_calendario',r=>{if(!r.data)return;CAL[r.data]={tipo:r.tipo,nome:limpa(r.nome)}})(c);
 c=ao('pcp_capacidade',r=>{if(!r.setor)return;CAP[r.setor]={kg:+r.kg_turno,t:+r.turnos}})(c);
 nuvemCanal=c.subscribe(st=>{if(st==='CHANNEL_ERROR'||st==='TIMED_OUT')nuvemMarca('err')})}
/* Histórico de uma OP: quem mudou cada campo, quando, de quanto para quanto */
const HCAMPO={qtd:'Acabado (kg)',pr:'Produzido (kg)',rf:'Refugo (kg)',st:'Status',dt:'Dia',s:'Setor',sku:'Produto',mp:'MP (kg)',t:'% perda total',pd:'% perda desossa',i:'% injeção',tm:'Perda ajustada na OP',base:'Base do cálculo',id:'Número'};
function hVal(c,v){if(v==null)return '—';if(c==='sku')return esc(P[v]?P[v].n:v);if(c==='dt')return rotDia(v);if(['t','pd','i'].includes(c)&&typeof v==='number')return pct(v);
 if(typeof v==='number')return fmt(v);if(typeof v==='object')return esc(JSON.stringify(v));return esc(String(v))}
async function histOP(id){const w=document.createElement('div');w.className='hist-bg';
 w.innerHTML=`<div class="hist card" role="dialog" aria-label="Histórico"><button class="ghost hist-x" title="Fechar">✕</button><h3>Histórico da ${esc(id)}</h3><p class="sub">Carregando…</p></div>`;
 const fecha=()=>w.remove();w.addEventListener('click',e=>{if(e.target===w||e.target.classList.contains('hist-x'))fecha()});
 document.addEventListener('keydown',function k(e){if(e.key==='Escape'){fecha();document.removeEventListener('keydown',k)}});document.body.appendChild(w);
 const c=w.querySelector('.hist');const {data,error}=await sb.rpc('pcp_historico',{tabela:'ordens_producao',p_id:id});
 if(error){c.querySelector('.sub').textContent='Não foi possível carregar: '+(error.message||error);return}
 const L=limpa(data||[]),ap=L.filter(l=>l.campo==='apontamento');
 const linhas=L.filter(l=>l.campo!=='d'&&!(['pr','rf','st'].includes(l.campo)&&ap.some(a=>a.quem===l.quem&&Math.abs(new Date(a.em)-new Date(l.em))<5000)));
 const o=x=>x.campo==='apontamento'?`Apontamento: <b>+${fmt(+x.depois.kg)} kg</b>${+x.depois.refugo?' (refugo '+fmt(+x.depois.refugo)+' kg)':''}${x.depois.origem&&x.depois.origem!=='tela'?' <small>· '+esc(x.depois.origem)+'</small>':''}`
  :x.campo==='(criada)'?'OP criada':x.campo==='(excluída)'?'OP excluída':`${esc(HCAMPO[x.campo]||x.campo)}: ${hVal(x.campo,x.antes)} → <b>${hVal(x.campo,x.depois)}</b>`;
 c.innerHTML=`<button class="ghost hist-x" title="Fechar">✕</button><h3>Histórico da ${esc(id)}</h3>${linhas.length?`<table><tr><th>Quando</th><th>Quem</th><th>O que mudou</th></tr>${linhas.map(x=>`<tr><td style="white-space:nowrap">${new Date(x.em).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</td><td>${esc(x.quem)}</td><td>${o(x)}</td></tr>`).join('')}</table>`:'<p class="sub">Nenhuma alteração registrada ainda.</p>'}<p class="sub" style="margin-top:8px">O histórico é gravado pelo banco e não pode ser alterado.</p>`}
/* Cópias de segurança (aba Admin) */
let BK=null;
async function bkCarrega(){const {data,error}=await sb.rpc('pcp_backup_lista');BK=error?{erro:error.message}:limpa(data||[]);if(location.hash.slice(1)==='admin')render()}
function bkPainel(){if(!NUVEM)return '';const cx='<div class="card" style="max-width:900px;margin-bottom:16px">';
 if(BK===null){bkCarrega();return cx+'Carregando cópias de segurança…</div>'}
 if(BK.erro)return cx+'<h3 style="margin-top:0">Cópias de segurança</h3><p class="bad">Não foi possível carregar: '+esc(BK.erro)+'</p></div>';
 return cx+`<h3 style="margin-top:0">Cópias de segurança</h3><p class="sub">O banco faz sozinho uma cópia completa todo dia às 3h (horário de Brasília) e guarda os últimos 30 dias. Baixe uma cópia de vez em quando e guarde fora do sistema (pen drive ou Google Drive).</p>
<div class="sc"><table><tr><th>Cópia</th><th>Feita em</th><th>Registros</th><th>Tamanho</th><th class="noprint"></th></tr>${BK.map(b=>`<tr><td>${+b.slot===99?'Antes da última restauração':dBR(b.dia)}</td><td>${new Date(b.feito_em).toLocaleString('pt-BR')}</td><td>${fmt(+b.linhas)}</td><td>${fmt(+b.tamanho_kb)} KB</td><td class="noprint"><button class="ghost" onclick="bkBaixar(${+b.slot})">Baixar</button></td></tr>`).join('')||'<tr><td colspan="5">Nenhuma cópia ainda.</td></tr>'}</table></div>
<div class="row noprint" style="margin-top:8px"><button onclick="bkAgora()">Fazer cópia agora</button></div>
<details style="margin-top:8px"><summary>Como restaurar uma cópia</summary><ol style="margin:8px 0;padding-left:20px;font-size:14px"><li>Abra o Supabase, menu <b>SQL Editor</b> (no computador, com o tradutor do navegador desligado).</li><li>Cole <code>select public.pcp_restaurar('AAAA-MM-DD');</code> trocando pela data da cópia (ex.: <code>2026-12-20</code>) e clique em <b>Run</b>.</li><li>Para voltar só uma parte: <code>select public.pcp_restaurar('2026-12-20', array['ordens_producao']);</code></li><li>Antes de restaurar, o sistema guarda o estado atual como "Antes da última restauração", então dá para desfazer do mesmo jeito.</li></ol><p class="sub">Por segurança, a restauração não pode ser feita pelo site: só pelo SQL Editor, com o login de dono do Supabase.</p></details></div>`}
async function bkAgora(){toast('Fazendo cópia…');const {error}=await sb.rpc('pcp_backup_agora');if(error)return toast('Não foi possível: '+(error.message||error));toast('Cópia feita');BK=null;render()}
async function bkBaixar(s){const {data,error}=await sb.rpc('pcp_backup_baixar',{p_slot:s});if(error||!data)return toast('Não foi possível baixar: '+((error&&error.message)||'cópia vazia'));
 const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));a.download='pcp-copia-'+(data.dia||'')+'.json';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}
'''
s = s[:ini] + NOVO + s[fim:]

# ---------------------------------------------------------------- apontamento soma no servidor
troca("""function apont(){if(!pode('ops',['pcp','producao']))return;const o=OPs.find(x=>x.id===$('#aO').value),p=+$('#aP').value||0,r=+$('#aR').value||0;if(p<=0)return toast('Informe o produzido');o.pr+=p;o.rf+=r;o.st='Em produção';if(o.pr>=o.qtd){o.st='Concluída';""",
"""let APONT=false;
async function apont(){if(!pode('ops',['pcp','producao']))return;if(APONT)return;const id=$('#aO').value,p=+$('#aP').value||0,r=+$('#aR').value||0;if(p<=0)return toast('Informe o produzido');
APONT=true;let res;try{res=await sb.rpc('pcp_apontar',{p_op:id,p_kg:p,p_refugo:r,p_id:uid()})}finally{APONT=false}
if(res.error){toast(AuthGuard.msgErro(res.error,'ops'));return}chegouOP(res.data);const o=OPs.find(x=>x.id===id);if(o.st==='Concluída'){""")

# ---------------------------------------------------------------- apagar dados de teste (aba Admin)
troca(""" if(ADM.ped){PED.length=0;Object.keys(ULT).filter(k=>k.startsWith('ped:')).forEach(k=>delete ULT[k])}
 if(ADM.prod){OPs=[];paradas=[];feed=[];log=[];['ops','paradas','feed','log'].forEach(k=>delete ULT[k])}""",
""" if(ADM.ped){PED.length=0;Object.keys(BASE).filter(k=>k.startsWith('ped:')).forEach(k=>delete BASE[k]);Object.keys(RECV).forEach(k=>delete RECV[k])}
 if(ADM.prod){OPs=[];paradas=[];feed=[];log=[];LOGN=0;Object.keys(BASE).filter(k=>k.startsWith('op:')||k==='est:sig').forEach(k=>delete BASE[k]);sig={}}""")

# ---------------------------------------------------------------- botão Histórico em cada OP
troca("""${fOK(o)?`<button class="ghost" onclick="abrirForm('${o.id}')">Formulário</button>`:''}</td></tr>`}).join('')}</table></div><p class="sub" style="margin-top:8px">MP = acabado""",
"""${fOK(o)?`<button class="ghost" onclick="abrirForm('${o.id}')">Formulário</button>`:''} <button class="ghost" title="Histórico: quem mudou cada campo" onclick="histOP('${o.id}')">🕘 Histórico</button></td></tr>`}).join('')}</table></div><p class="sub" style="margin-top:8px">MP = acabado""")

# ---------------------------------------------------------------- cópias de segurança na aba Admin
troca("V.admin=()=>`<h2>Administração</h2>${verPainel()}${acPainel()}${audPainel()}",
      "V.admin=()=>`<h2>Administração</h2>${verPainel()}${acPainel()}${bkPainel()}${audPainel()}")

# ---------------------------------------------------------------- bug "PainelAlt+1" (aviso do Bezalel)
troca("function marcaTeclas(){links().forEach((a,i)=>{let s=a.querySelector('.tecla');",
      "function marcaTeclas(){links().forEach((a,i)=>{if(!a.dataset.t){const c=a.cloneNode(true);c.querySelectorAll('.tecla').forEach(x=>x.remove());a.dataset.t=c.textContent.replace(/\\s*🚫\\s*$/,'').trim()}let s=a.querySelector('.tecla');")

# ---------------------------------------------------------------- estilo do histórico
troca("</style>", ".hist-bg{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9999;display:flex;align-items:center;justify-content:center;padding:12px}.hist{max-width:820px;width:100%;max-height:85vh;overflow:auto;position:relative}.hist h3{margin:0 40px 10px 0}.hist-x{position:absolute;right:10px;top:10px}\n</style>", n=s.count("</style>") if s.count("</style>")==1 else 1)

# ---------------------------------------------------------------- versão
if modo == 'teste':
    troca("const VER_TESTE=false;", "const VER_TESTE=true;/* versão de teste: não é levada para a versão em uso */")
    troca("<h1>Don Jaime · PCP</h1><small>Palacios Brasil · protótipo</small>",
          '<h1>Don Jaime · PCP</h1><small>Palacios Brasil · <b style="background:#ffb81c;color:#5a3a00;padding:1px 6px;border-radius:5px">teste 1.9</b></small>')

open(out, 'w', encoding='utf-8').write(s)
print('ok', out, len(s))
