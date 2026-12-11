
/* ---------- 8. Versão 3.1: tempo real em tudo (fica dentro do bloco da 3.0) ---------- */
/* - Suporte (lâmpada) e "quem está online" chegam na hora, sem atualizar a página
   - Vendas importadas e configurações de avisos também atualizam sozinhas
   - Quando o celular acorda, a internet volta ou a conexão ao vivo cai e volta, o sistema
     busca de novo tudo o que mudou enquanto estava fora (antes isso se perdia até dar F5)
   - Selo "Ao vivo" no topo: verde = ligado, amarelo = reconectando
   - Nunca redesenha o campo em que a pessoa está digitando: espera ela sair do campo */
const V31={canal:null,caiu:false,escondeu:0,ultima:Date.now(),ress:0,emAndamento:false,pend:false,tR:null,tO:null,tS:null,sugPend:false};
window.V31=V31;
const digitandoEm=el=>{const a=document.activeElement;return !!(el&&a&&el.contains(a)&&/INPUT|TEXTAREA|SELECT/.test(a.tagName))};
/* suporte: atualiza a lista sem apagar a resposta que o admin está escrevendo */
function sugVivo(){const adm=document.getElementById('s30adm');if(digitandoEm(adm)){V31.sugPend=true;return}V31.sugPend=false;sugCarrega()}
document.addEventListener('focusout',()=>setTimeout(()=>{if(V31.sugPend)sugVivo()},350));
function sugEvento(ev){const r=ev.new||{};if(!r.id)return;const ant=Array.isArray(SUG)?SUG.find(x=>x.id===r.id):null;
 if(ev.eventType==='INSERT'&&nuvemAdmin&&r.autor!==nuvemId)toast('💡 Novo chamado no suporte: '+(r.titulo||''));
 else if(ev.eventType==='UPDATE'&&r.autor===nuvemId&&r.resposta&&(!ant||ant.resposta!==r.resposta))toast('💡 O suporte respondeu: '+(r.titulo||''));
 clearTimeout(V31.tS);V31.tS=setTimeout(sugVivo,400)}
/* quem está online: além dos 15 s, atualiza assim que alguém entra, sai ou troca de tela */
function onlineEvento(){if(telaAtual()!=='admin'||!document.getElementById('p30on'))return;clearTimeout(V31.tO);V31.tO=setTimeout(onlineCarrega,1500)}
/* busca tudo de novo e redesenha (respeitando quem está digitando) */
async function ressincroniza(){if(!me||!sb)return;if(V31.emAndamento){V31.pend=true;return}V31.emAndamento=true;
 try{await nuvemCarrega();V31.ultima=Date.now();V31.ress++;nuvemRedesenha();try{if(typeof pintaSino==='function')pintaSino()}catch(e){}
  if(SUG!==null)sugVivo();onlineEvento()}catch(e){console.warn('3.1 ressincroniza',e)}
 finally{V31.emAndamento=false;if(V31.pend){V31.pend=false;ressincroniza()}}}
window.ressincroniza31=ressincroniza;
const ressincLogo=ms=>{clearTimeout(V31.tR);V31.tR=setTimeout(ressincroniza,ms||2000)};
function liga31(){if(V31.canal||!sb||!me)return;try{
 let c=sb.channel('pcp31');
 c=c.on('postgres_changes',{event:'*',schema:'public',table:'pcp_sugestoes'},ev=>{try{sugEvento(ev)}catch(e){console.error(e)}});
 if(nuvemAdmin)c=c.on('postgres_changes',{event:'*',schema:'public',table:'pcp_presenca'},()=>{try{onlineEvento()}catch(e){console.error(e)}});
 /* tabelas que mudam pouco (importação de vendas, regras e contatos de avisos): busca tudo de novo, uma vez só */
 ['vendas_semanais','alerta_regras','alerta_config','alerta_prefs','alerta_contatos','plano_sugestoes'].forEach(t=>{c=c.on('postgres_changes',{event:'*',schema:'public',table:t},()=>ressincLogo(t==='vendas_semanais'?3000:1500))});
 V31.canal=c.subscribe()}catch(e){console.warn('3.1 ao vivo',e)}}
/* vigia a conexão ao vivo: se caiu e voltou, busca o que mudou enquanto estava fora */
function estado31(){try{if(!sb||!me)return 'off';const chs=sb.getChannels();if(!chs.length)return 'off';
 if(!navigator.onLine)return V31.est='caiu';if(chs.every(c=>c.state==='joined')){V31.ruim=0;return V31.est='ok'}
 /* conectando: só mostra "Reconectando…" se passar de 4 s (evita piscar amarelo ao entrar) */
 if(!V31.ruim)V31.ruim=Date.now();return Date.now()-V31.ruim<4000?(V31.est||'off'):(V31.est='caiu')}catch(e){return 'off'}}
function selo31(){const st=estado31();let b=document.getElementById('v31vivo');
 if(!b){const s=document.getElementById('s30bt')||document.getElementById('v2sino');if(!s||!me)return st;b=document.createElement('span');b.id='v31vivo';b.setAttribute('role','status');b.innerHTML='<i></i><span></span>';s.before(b)}
 b.className=st;b.querySelector('span').textContent=st==='ok'?'Ao vivo':st==='caiu'?'Reconectando…':'';
 b.title=st==='ok'?'Ao vivo: o que outras pessoas mudam aparece aqui na hora, sem atualizar a página':st==='caiu'?'Sem conexão ao vivo. Quando voltar, o sistema busca sozinho o que mudou.':'';return st}
setInterval(()=>{if(!me)return;const st=selo31();
 if(st==='caiu')V31.caiu=true;else if(st==='ok'&&V31.caiu){V31.caiu=false;ressincroniza()}
 /* rede de segurança: com a tela aberta, confere tudo a cada 5 minutos */
 else if(st==='ok'&&document.visibilityState==='visible'&&Date.now()-V31.ultima>5*60*1000)ressincroniza()},3000);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'){V31.escondeu=Date.now();return}
 if(me&&V31.escondeu&&Date.now()-V31.escondeu>15000)ressincroniza();V31.escondeu=0});
addEventListener('online',()=>{if(me)ressincLogo(1500)});
if(typeof nuvemOuve==='function'){const ou0=nuvemOuve;window.nuvemOuve=function(){const x=ou0.apply(this,arguments);try{liga31()}catch(e){console.warn('3.1',e)}return x}}
const r31=window.render;window.render=function(){const r=r31.apply(this,arguments);try{if(me){liga31();selo31()}}catch(e){}return r};
/* atualização ao vivo sem "pular" a tela: guarda rolagem, listas abertas e rolagem das tabelas */
if(typeof nuvemRedesenha==='function'){const nr0=nuvemRedesenha;window.nuvemRedesenha=function(){
 const m=document.getElementById('main');if(!me||!m)return nr0.apply(this,arguments);
 const t=telaAtual(),sx=scrollX,sy=scrollY,ms=m.scrollTop,sc=[...m.querySelectorAll('.sc,.t30long,[data-rola]')].map(e=>[e.scrollTop,e.scrollLeft]),
  dt=[...m.querySelectorAll('details')].map(d=>d.open);
 const r=nr0.apply(this,arguments);
 try{if(telaAtual()===t&&document.getElementById('main')===m){m.scrollTop=ms;
  m.querySelectorAll('.sc,.t30long,[data-rola]').forEach((e,i)=>{if(sc[i]){e.scrollTop=sc[i][0];e.scrollLeft=sc[i][1]}});
  const ds=m.querySelectorAll('details');if(ds.length===dt.length)ds.forEach((d,i)=>{d.open=dt[i]});
  if(scrollY!==sy||scrollX!==sx)scrollTo({left:sx,top:sy,behavior:'instant'})}}catch(e){}
 return r}}
