// PCP Don Jaime · Edge Function "pcp-avisos" (Projeto 5, versão 2.4) · Integrações Filipe
// Manda por e-mail (Gmail) e WhatsApp (Meta Cloud API) os avisos que o banco deixou na fila
// (alerta_envios com status 'pendente'). Quem chama:
//   - o banco (pg_cron → pcp_avisos_chamar), com o cabeçalho x-pcp-token igual ao segredo do Vault;
//   - o site, por um usuário admin ou PCP logado (botões "Ver situação" e "Enviar agora").
// Segredos (painel do Supabase → Edge Functions → Secrets), NUNCA no repositório:
//   GMAIL_USUARIO      e-mail Gmail que envia (ex.: pcp.donjaime@gmail.com)
//   GMAIL_SENHA_APP    senha de app de 16 letras gerada no Google (não é a senha normal)
//   AVISOS_NOME        (opcional) nome que aparece como remetente e na assinatura, padrão "Equipe PCP Don Jaime"
//   WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_TEMPLATE (padrão pcp_alerta), WHATSAPP_IDIOMA (padrão pt_BR)
//     → só quando a empresa tiver o WhatsApp Business oficial na Meta. Sem eles, WhatsApp fica desligado.
import { createClient } from "npm:@supabase/supabase-js@2";
import { SMTPClient } from "https://deno.land/x/denomailer@1.6.0/mod.ts";

const SB_URL = Deno.env.get("SUPABASE_URL")!;
const SB_SRK = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GU = (Deno.env.get("GMAIL_USUARIO") ?? "").trim();
const GS = (Deno.env.get("GMAIL_SENHA_APP") ?? "").replace(/\s+/g, "");
const NOME = (Deno.env.get("AVISOS_NOME") ?? "Equipe PCP Don Jaime").replace(/[<>"\r\n]/g, "");
const WT = Deno.env.get("WHATSAPP_TOKEN") ?? "";
const WP = Deno.env.get("WHATSAPP_PHONE_ID") ?? "";
const WTPL = Deno.env.get("WHATSAPP_TEMPLATE") ?? "pcp_alerta";
const WL = Deno.env.get("WHATSAPP_IDIOMA") ?? "pt_BR";
const SITE = "https://interface1454-bit.github.io/57ui1fbcw0ny/";
const ORIGENS = ["https://interface1454-bit.github.io", "http://localhost:8765", "http://127.0.0.1:8765"];

const db = createClient(SB_URL, SB_SRK, { auth: { persistSession: false } });
const emailOk = () => !!(GU && GS.length >= 16);
const zapOk = () => !!(WT && WP);

function cors(req: Request) {
  const o = req.headers.get("origin") ?? "";
  return {
    "Access-Control-Allow-Origin": ORIGENS.includes(o) ? o : ORIGENS[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
const esc = (s: string) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function htmlEmail(nome: string, titulo: string, texto: string, link: string | null) {
  const linhas = esc(texto).split("\n").map((l) => {
    const m = l.match(/^([A-ZÇÃÕÁÉÍÓÚÂÊÔ ]{4,}):\s*(.*)$/);   // "OPs ATRASADAS: ..." vira título em negrito
    return m ? `<p style="margin:10px 0 2px"><b>${m[1]}</b></p><p style="margin:0">${m[2]}</p>` : `<p style="margin:8px 0">${l}</p>`;
  }).join("");
  const url = SITE + (link ? "#" + encodeURIComponent(link) : "");
  return `<!doctype html><html><body style="margin:0;background:#f4f1f0;font-family:Arial,Helvetica,sans-serif;color:#2b2523">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#fff;border-radius:12px;overflow:hidden">
<tr><td style="background:#b5121b;color:#fff;padding:16px 20px;font-size:13px;letter-spacing:.5px"><b>DON JAIME</b> · PCP</td></tr>
<tr><td style="padding:20px"><p style="margin:0 0 4px;color:#7a6f6c;font-size:13px">Olá, ${esc(nome || "")}</p>
<h2 style="margin:0 0 12px;font-size:19px;color:#b5121b">${esc(titulo)}</h2>
<div style="font-size:15px;line-height:1.45">${linhas}</div>
<p style="margin:18px 0 0;font-size:15px">Atenciosamente,<br><b>${esc(NOME)}</b></p>
<p style="margin:22px 0 4px"><a href="${url}" style="background:#b5121b;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;display:inline-block;font-weight:bold">Abrir o sistema</a></p>
</td></tr>
<tr><td style="padding:12px 20px;background:#faf7f6;color:#8a807d;font-size:12px">Aviso automático do sistema PCP. Para mudar o que você recebe, abra o sistema em Avisos.</td></tr>
</table></td></tr></table></body></html>`;
}

async function marcar(id: number, status: string, erro: string | null = null) {
  const { error } = await db.rpc("pcp_avisos_marcar", { p_id: id, p_status: status, p_erro: erro });
  if (error) console.error("marcar", id, error.message);
}

async function situacao(extra: Record<string, unknown> = {}) {
  const v = { id: 1, email_ok: emailOk(), whatsapp_ok: zapOk(), remetente: GU || null, verificado_em: new Date().toISOString(), ...extra };
  const { error } = await db.from("alerta_config").upsert(v);
  if (error) console.error("config", error.message);
  return v;
}

async function enviar() {
  const { data, error } = await db.rpc("pcp_avisos_pendentes", { p_limite: 50 });
  if (error) throw new Error("fila: " + error.message);
  const L = (data ?? []) as Array<{ envio_id: number; canal: string; endereco: string; nome: string; tipo: string; titulo: string; texto: string; link: string | null }>;
  let ok = 0, falha = 0, ultimoErro: string | null = null;
  const emails = L.filter((x) => x.canal === "email"), zaps = L.filter((x) => x.canal === "whatsapp");

  if (emails.length) {
    if (!emailOk()) {
      for (const e of emails) await marcar(e.envio_id, "sem_canal", "E-mail ainda não configurado no Supabase");
    } else {
      const smtp = new SMTPClient({ connection: { hostname: "smtp.gmail.com", port: 465, tls: true, auth: { username: GU, password: GS } } });
      try {
        for (const e of emails) {
          try {
            await smtp.send({
              from: `${NOME} <${GU}>`, to: e.endereco, subject: e.titulo.slice(0, 180),
              content: e.texto + "\n\nAtenciosamente,\n" + NOME + "\n\nAbrir o sistema: " + SITE + (e.link ? "#" + e.link : ""),
              html: htmlEmail(e.nome, e.titulo, e.texto, e.link),
            });
            await marcar(e.envio_id, "enviado"); ok++;
          } catch (x) { falha++; ultimoErro = "e-mail: " + String((x as Error).message ?? x); await marcar(e.envio_id, "erro", ultimoErro); }
        }
      } finally { try { await smtp.close(); } catch (_) { /* já fechado */ } }
    }
  }

  for (const z of zaps) {
    if (!zapOk()) { await marcar(z.envio_id, "sem_canal", "WhatsApp ainda não configurado"); continue; }
    // Meta não aceita quebra de linha nem tab nos parâmetros do modelo
    const p = (s: string, n: number) => s.replace(/[\r\n\t]+/g, " · ").replace(/ {4,}/g, "   ").slice(0, n);
    try {
      const r = await fetch(`https://graph.facebook.com/v21.0/${WP}/messages`, {
        method: "POST", headers: { Authorization: `Bearer ${WT}`, "Content-Type": "application/json" },
        body: JSON.stringify({ messaging_product: "whatsapp", to: z.endereco, type: "template",
          template: { name: WTPL, language: { code: WL }, components: [{ type: "body", parameters: [{ type: "text", text: p(z.titulo, 200) }, { type: "text", text: p(z.texto, 900) }] }] } }),
      });
      if (r.ok) { await marcar(z.envio_id, "enviado"); ok++; }
      else { falha++; ultimoErro = "whatsapp: " + (await r.text()).slice(0, 300); await marcar(z.envio_id, "erro", ultimoErro); }
    } catch (x) { falha++; ultimoErro = "whatsapp: " + String((x as Error).message ?? x); await marcar(z.envio_id, "erro", ultimoErro); }
  }

  await situacao({ ...(ok ? { ultimo_envio: new Date().toISOString() } : {}), ...(ultimoErro ? { ultimo_erro: ultimoErro.slice(0, 500) } : {}) });
  return { lidos: L.length, enviados: ok, falhas: falha };
}

async function autorizado(req: Request) {
  const tk = req.headers.get("x-pcp-token");
  if (tk) {
    const { data } = await db.rpc("pcp_aviso_token");
    return typeof data === "string" && data.length > 20 && data === tk;
  }
  const jwt = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return false;
  const { data: u } = await db.auth.getUser(jwt);
  if (!u?.user) return false;
  const { data: p } = await db.from("profiles").select("setor,ativo").eq("id", u.user.id).maybeSingle();
  return !!p && p.ativo && (p.setor === "admin" || p.setor === "pcp");
}

Deno.serve(async (req) => {
  const h = { ...cors(req), "Content-Type": "application/json" };
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(req) });
  if (req.method !== "POST") return new Response(JSON.stringify({ erro: "use POST" }), { status: 405, headers: h });
  try {
    if (!(await autorizado(req))) return new Response(JSON.stringify({ erro: "sem permissão" }), { status: 401, headers: h });
    let acao = "enviar";
    try { acao = (await req.json())?.acao ?? "enviar"; } catch (_) { /* sem corpo */ }
    const r = acao === "status" ? await situacao() : await enviar();
    return new Response(JSON.stringify(r), { headers: h });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ erro: String((e as Error).message ?? e) }), { status: 500, headers: h });
  }
});
