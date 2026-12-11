<script>
/* ===== Vários PDFs de uma vez (até 10): cada um é lido e entra numa fila de conferência ===== */
let FILA=[];const MAXPDF=10;
async function lerUmPDF(f){let r;try{const ls=await pdfLinhas(new Uint8Array(await f.arrayBuffer()));r=lerPedido(ls,f.name);if(!ls.join('').trim())r.aviso='O PDF não tem texto (parece escaneado). Preencha os campos à mão.'}
 catch(e){console.error(e);r=lerPedido([]);r.aviso='Não consegui ler este PDF aqui ('+esc(e.message||e)+'). Preencha os campos à mão.'}
 r.pdfN=f.name;r.pdf=f.size<1.5e6?await fileURL(f).catch(()=>null):null;return r}
async function lerPDFs(lista){const fs=[...(lista||[])].filter(f=>/pdf$/i.test(f.type)||/\.pdf$/i.test(f.name));if(!fs.length)return toast('Escolha arquivos PDF');
 const vagas=MAXPDF-FILA.length-(RAS?1:0);if(vagas<=0)return toast('Já tem '+MAXPDF+' PDFs esperando conferência. Lance ou pule alguns antes.');
 if(fs.length>vagas)toast('Até '+MAXPDF+' PDFs de uma vez: vou ler só '+vagas+' agora.');const ok=fs.slice(0,vagas);
 toast(ok.length>1?'Lendo '+ok.length+' PDFs…':'Lendo o PDF…');const novos=[];for(const f of ok)novos.push(await lerUmPDF(f));
 /* mesmo pedido duas vezes na leva, ou já lançado antes */
 const vistos=new Set(FILA.concat(RAS?[RAS]:[]).map(r=>r.num+'|'+(r.cnpj||norm(r.forn))));
 novos.forEach(r=>{const k=r.num+'|'+(r.cnpj||norm(r.forn));if(r.num&&vistos.has(k))r.aviso=(r.aviso?r.aviso+'<br>':'')+'Este pedido aparece mais de uma vez nesta leva de PDFs.';
  else if(r.num&&PED.some(p=>p.num===r.num&&chave(p)===(r.cnpj||norm(r.forn))))r.aviso=(r.aviso?r.aviso+'<br>':'')+'Este pedido já foi lançado antes.';vistos.add(k)});
 FILA.push(...novos);if(!RAS)RAS=FILA.shift();render();setTimeout(()=>{const e=$('#ras');if(e)e.scrollIntoView({behavior:'smooth',block:'start'})},50)}
/* situação de um pedido lido: pronto (tudo certo) ou conferir */
const rasOk=r=>!(r.falt&&r.falt.length)&&!(r.rev&&r.rev.length)&&!r.aviso&&!(r.notas&&r.notas.some(t=>/não bate/.test(t)));
function rasIr(i){if(!RAS)return;const r=FILA.splice(i,1)[0];FILA.unshift(RAS);RAS=r;render()}
function rasPular(){if(!RAS)return;if(FILA.length){FILA.push(RAS);RAS=FILA.shift()}render()}
function rasCancelar(){RAS=FILA.shift()||null;render()}
function rasLimparFila(){FILA=[];RAS=null;render()}
/* lista da leva, em cima do formulário */
function rasFila(){if(!FILA.length)return'';const tot=r=>r.itens.reduce((s,x)=>s+x.q*x.p,0),n=FILA.length+1;
 return `<div class="alert" style="background:#f6f6f6"><b>${n} PDFs nesta leva.</b> Você está conferindo <i>${esc(RAS.pdfN||'pedido sem PDF')}</i>. Os próximos:
 <div class="sc"><table style="margin-top:6px"><tr><th>Arquivo</th><th>Nº</th><th>Fornecedor</th><th>Total</th><th>Leitura</th><th></th></tr>${FILA.map((r,i)=>`<tr><td>${esc(r.pdfN||'')}</td><td>${esc(r.num||'—')}</td><td>${esc(r.forn||'—')}</td><td>${brl(tot(r))}</td><td>${rasOk(r)?'<span style="color:var(--ok,#1a7f37)">tudo certo</span>':'<span style="color:var(--red)">conferir</span>'}</td><td><a href="javascript:void 0" onclick="rasIr(${i})">abrir</a></td></tr>`).join('')}</table></div>
 <div class="row" style="margin-top:6px"><button class="ghost" onclick="rasPular()">Pular este (volta no fim da fila)</button><button class="ghost" onclick="rasLimparFila()">Descartar a leva toda</button></div></div>`}
if(typeof uxCarrega==='function'){const f=lerPDFs;window.lerPDFs=function(){return uxCarrega(f.apply(this,arguments))}}
</script>
