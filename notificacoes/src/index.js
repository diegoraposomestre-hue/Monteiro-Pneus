// Serviço de notificações da Monteiro Pneus
// ------------------------------------------------------------
// 1) Recebe os pedidos do formulário do site   -> POST /api/pedido
// 2) Recebe os emails enviados para a oficina   -> handler "email" (Cloudflare Email Routing)
// 3) Envia uma notificação para o Telegram (telemóvel) com um resumo
//    e os botões "✅ Aceitar" / "❌ Recusar"
// 4) Quando alguém carrega num botão                -> POST /telegram
//    a mensagem é atualizada e, se houver email do cliente, é enviada
//    uma resposta automática (opcional, via Resend).

import PostalMime from "postal-mime";

const TTL_SEGUNDOS = 60 * 60 * 24 * 60; // guardar pedidos 60 dias

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (request.method === "OPTIONS") return cors(env, new Response(null, { status: 204 }));

    try {
      if (url.pathname === "/api/pedido" && request.method === "POST") {
        return cors(env, await receberPedidoSite(request, env));
      }
      if (url.pathname === "/telegram" && request.method === "POST") {
        return await receberTelegram(request, env);
      }
      if (url.pathname === "/configurar-telegram") {
        return await configurarWebhook(url, env);
      }
      if (url.pathname === "/") {
        return new Response("Serviço de notificações Monteiro Pneus: a funcionar ✅");
      }
      return new Response("Não encontrado", { status: 404 });
    } catch (err) {
      console.error(err);
      return cors(env, json({ ok: false, erro: "Erro interno" }, 500));
    }
  },

  // Chamado pela Cloudflare sempre que chega um email ao endereço da oficina
  async email(message, env, ctx) {
    // Primeiro reencaminhar para a caixa normal, para nenhum email se perder
    if (env.REENCAMINHAR_PARA) {
      try {
        await message.forward(env.REENCAMINHAR_PARA);
      } catch (err) {
        console.error("Falha ao reencaminhar", err);
      }
    }

    const email = await PostalMime.parse(message.raw);
    const remetente = email.from?.address || message.from;

    // Ignorar newsletters / emails automáticos (continuam a ser reencaminhados)
    const automatico =
      /no-?reply|mailer-daemon|notifica/i.test(remetente) ||
      message.headers.get("list-unsubscribe") ||
      /bulk|list|junk/i.test(message.headers.get("precedence") || "");
    if (automatico) return;

    const id = novoId();
    const registo = {
      id,
      tipo: "email",
      estado: "pendente",
      criadoEm: new Date().toISOString(),
      nome: email.from?.name || "",
      email: remetente,
      assunto: email.subject || "(sem assunto)",
      resumo: resumir(email.text || htmlParaTexto(email.html || "")),
      messageId: email.messageId || "",
    };

    const texto =
      `📧 <b>Novo email</b>\n\n` +
      `<b>De:</b> ${esc(registo.nome ? `${registo.nome} <${registo.email}>` : registo.email)}\n` +
      `<b>Assunto:</b> ${esc(registo.assunto)}\n\n` +
      `${esc(registo.resumo)}` +
      (email.attachments?.length ? `\n\n📎 ${email.attachments.length} anexo(s)` : "");

    await notificar(env, registo, texto);
  },
};

// ---------------------------------------------------------------- Pedidos do site

async function receberPedidoSite(request, env) {
  let dados;
  try {
    dados = await request.json();
  } catch {
    return json({ ok: false, erro: "Pedido inválido" }, 400);
  }

  // Armadilha anti-spam: os robôs preenchem este campo escondido
  if (dados.website) return json({ ok: true });

  const campo = (k, max = 200) => String(dados[k] ?? "").trim().slice(0, max);
  const p = {
    nome: campo("nome", 100),
    empresa: campo("empresa", 100),
    telefone: campo("telefone", 30),
    email: campo("email", 120),
    veiculo: campo("veiculo", 50),
    matricula: campo("matricula", 15).toUpperCase(),
    servico: campo("servico", 60),
    data: campo("data", 10),
    mensagem: campo("mensagem", 2000),
  };

  if (!p.nome || !p.telefone || !p.servico || !p.mensagem) {
    return json({ ok: false, erro: "Faltam campos obrigatórios" }, 400);
  }
  if (p.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(p.email)) p.email = "";

  const id = novoId();
  const registo = {
    id,
    tipo: "site",
    estado: "pendente",
    criadoEm: new Date().toISOString(),
    ...p,
    assunto: `Pedido de serviço — ${p.servico}`,
  };

  const linhas = [
    `🛞 <b>Novo pedido de serviço</b>`,
    ``,
    `<b>Serviço:</b> ${esc(p.servico)}`,
    `<b>Veículo:</b> ${esc(p.veiculo || "—")}${p.matricula ? ` · ${esc(p.matricula)}` : ""}`,
    p.data ? `<b>Data preferida:</b> ${esc(formatarData(p.data))}` : null,
    ``,
    `<b>Cliente:</b> ${esc(p.nome)}${p.empresa ? ` (${esc(p.empresa)})` : ""}`,
    `<b>Tel.:</b> ${esc(p.telefone)}`,
    p.email ? `<b>Email:</b> ${esc(p.email)}` : null,
    ``,
    `📝 ${esc(resumir(p.mensagem))}`,
  ].filter((l) => l !== null);

  await notificar(env, registo, linhas.join("\n"));
  return json({ ok: true, id });
}

// ---------------------------------------------------------------- Telegram

async function notificar(env, registo, texto) {
  const chats = listaChats(env);
  if (!chats.length) throw new Error("TELEGRAM_CHAT_IDS não está configurado");

  registo.textoOriginal = texto;
  registo.mensagens = [];

  for (const chat_id of chats) {
    const r = await telegram(env, "sendMessage", {
      chat_id,
      text: texto,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: botoesPendente(registo),
    });
    if (r.ok) registo.mensagens.push({ chat_id, message_id: r.result.message_id });
  }

  await env.PEDIDOS.put(registo.id, JSON.stringify(registo), { expirationTtl: TTL_SEGUNDOS });

  // Email de aviso para a oficina (opcional) — só para pedidos do site,
  // porque os emails recebidos já são reencaminhados.
  if (registo.tipo === "site" && env.EMAIL_OFICINA) {
    await enviarEmail(env, {
      para: env.EMAIL_OFICINA,
      responderPara: registo.email || undefined,
      assunto: `[Site] ${registo.assunto} — ${registo.nome}`,
      texto: htmlParaTexto(texto.replace(/\n/g, "<br>")),
    });
  }
}

function botoesPendente(registo) {
  return {
    inline_keyboard: [
      [
        { text: "✅ Aceitar serviço", callback_data: `ok:${registo.id}` },
        { text: "❌ Recusar", callback_data: `no:${registo.id}` },
      ],
    ],
  };
}

async function receberTelegram(request, env) {
  // Confirmar que o pedido vem mesmo do Telegram
  if (request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== env.TELEGRAM_WEBHOOK_SECRET) {
    return new Response("Proibido", { status: 403 });
  }

  const update = await request.json();
  const cb = update.callback_query;

  // Mensagem normal enviada ao bot (útil para descobrir o chat_id na configuração)
  if (!cb) {
    const msg = update.message;
    if (msg?.text === "/start" || msg?.text === "/id") {
      await telegram(env, "sendMessage", {
        chat_id: msg.chat.id,
        text: `O ID desta conversa é: ${msg.chat.id}\nColoque-o em TELEGRAM_CHAT_IDS para receber os pedidos.`,
      });
    }
    return new Response("ok");
  }

  const chatId = String(cb.message?.chat?.id ?? "");
  if (!listaChats(env).includes(chatId)) {
    await telegram(env, "answerCallbackQuery", { callback_query_id: cb.id, text: "Sem permissão." });
    return new Response("ok");
  }

  const [acao, id] = String(cb.data || "").split(":");
  const bruto = await env.PEDIDOS.get(id);
  if (!bruto) {
    await telegram(env, "answerCallbackQuery", { callback_query_id: cb.id, text: "Pedido não encontrado ou expirado." });
    return new Response("ok");
  }
  const registo = JSON.parse(bruto);

  if (acao === "undo") {
    registo.estado = "pendente";
    delete registo.decididoPor;
    delete registo.decididoEm;
  } else if (registo.estado !== "pendente") {
    await telegram(env, "answerCallbackQuery", {
      callback_query_id: cb.id,
      text: `Este pedido já foi ${registo.estado} por ${registo.decididoPor}.`,
      show_alert: true,
    });
    return new Response("ok");
  } else if (acao === "ok" || acao === "no") {
    registo.estado = acao === "ok" ? "aceite" : "recusado";
    registo.decididoPor = cb.from?.first_name || "alguém";
    registo.decididoEm = new Date().toISOString();
  } else {
    return new Response("ok");
  }

  // Responder ao cliente por email (se houver email e o Resend estiver configurado)
  let emailEnviado = false;
  if (registo.estado !== "pendente" && registo.email && !registo.respostaEnviada) {
    emailEnviado = await responderCliente(env, registo);
    if (emailEnviado) registo.respostaEnviada = true;
  }

  await env.PEDIDOS.put(id, JSON.stringify(registo), { expirationTtl: TTL_SEGUNDOS });

  // Atualizar a mensagem em todos os telemóveis
  let rodape = "";
  let teclado = botoesPendente(registo);
  if (registo.estado !== "pendente") {
    const icone = registo.estado === "aceite" ? "✅" : "❌";
    rodape =
      `\n\n━━━━━━━━━━\n${icone} <b>${registo.estado.toUpperCase()}</b> por ${esc(registo.decididoPor)} · ${formatarHora(registo.decididoEm)}` +
      (registo.respostaEnviada ? `\n✉️ Resposta enviada ao cliente` : "");
    teclado = { inline_keyboard: [[{ text: "↩️ Desfazer", callback_data: `undo:${id}` }]] };
  }

  for (const m of registo.mensagens || []) {
    await telegram(env, "editMessageText", {
      chat_id: m.chat_id,
      message_id: m.message_id,
      text: registo.textoOriginal + rodape,
      parse_mode: "HTML",
      disable_web_page_preview: true,
      reply_markup: teclado,
    });
  }

  const aviso =
    registo.estado === "aceite" ? "Serviço aceite 👍" :
    registo.estado === "recusado" ? "Pedido recusado" : "Voltou a pendente";
  await telegram(env, "answerCallbackQuery", {
    callback_query_id: cb.id,
    text: aviso + (emailEnviado ? " · cliente avisado por email" : ""),
  });
  return new Response("ok");
}

async function configurarWebhook(url, env) {
  if (url.searchParams.get("chave") !== env.TELEGRAM_WEBHOOK_SECRET) {
    return new Response("Chave errada", { status: 403 });
  }
  const r = await telegram(env, "setWebhook", {
    url: `${url.origin}/telegram`,
    secret_token: env.TELEGRAM_WEBHOOK_SECRET,
    allowed_updates: ["message", "callback_query"],
  });
  return json(r);
}

async function telegram(env, metodo, corpo) {
  const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${metodo}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  });
  const data = await res.json().catch(() => ({ ok: false }));
  if (!data.ok) console.error("Telegram", metodo, JSON.stringify(data));
  return data;
}

// ---------------------------------------------------------------- Email de resposta (opcional)

async function responderCliente(env, registo) {
  if (!env.RESEND_API_KEY || !env.EMAIL_REMETENTE) return false;

  const nome = (registo.nome || "").split(" ")[0];
  const ola = nome ? `Olá ${nome},` : "Olá,";
  const assinatura = `\n\nCom os melhores cumprimentos,\nMonteiro Pneus\n${env.TELEFONE_OFICINA || ""}`.trimEnd();

  const texto =
    registo.estado === "aceite"
      ? `${ola}\n\nRecebemos o seu pedido e temos todo o gosto em tratar dele. ` +
        `Vamos entrar em contacto consigo em breve para combinar o dia e a hora.` + assinatura
      : `${ola}\n\nObrigado pelo seu contacto. Infelizmente, de momento não conseguimos dar resposta a este pedido. ` +
        `Se preferir, ligue-nos para falarmos sobre alternativas.` + assinatura;

  return enviarEmail(env, {
    para: registo.email,
    assunto: registo.tipo === "email" ? `Re: ${registo.assunto}` : `O seu pedido na Monteiro Pneus`,
    texto,
    emResposta: registo.messageId,
  });
}

async function enviarEmail(env, { para, assunto, texto, responderPara, emResposta }) {
  if (!env.RESEND_API_KEY || !env.EMAIL_REMETENTE) return false;
  const corpo = { from: env.EMAIL_REMETENTE, to: [para], subject: assunto, text: texto };
  if (responderPara) corpo.reply_to = responderPara;
  if (emResposta) corpo.headers = { "In-Reply-To": emResposta, References: emResposta };

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify(corpo),
  });
  if (!res.ok) console.error("Resend", res.status, await res.text());
  return res.ok;
}

// ---------------------------------------------------------------- Utilitários

function resumir(texto, max = 600) {
  const limpo = String(texto || "")
    .split(/\r?\n/)
    // cortar a parte citada de respostas anteriores e a assinatura
    .reduce((acc, linha) => {
      if (acc.parar) return acc;
      if (/^(-- ?$|_{5,}|Em .+escreveu:|On .+wrote:|De: |From: |Enviado do meu)/i.test(linha.trim())) acc.parar = true;
      else if (!linha.trim().startsWith(">")) acc.linhas.push(linha);
      return acc;
    }, { linhas: [], parar: false })
    .linhas.join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]+/g, " ")
    .trim();
  return limpo.length > max ? limpo.slice(0, max).replace(/\s+\S*$/, "") + "…" : limpo || "(sem texto)";
}

function htmlParaTexto(html) {
  return String(html)
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>|<\/p>|<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function esc(s) {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatarData(iso) {
  const [a, m, d] = iso.split("-");
  return a && m && d ? `${d}/${m}/${a}` : iso;
}

function formatarHora(iso) {
  return new Date(iso).toLocaleString("pt-PT", {
    timeZone: "Europe/Lisbon", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });
}

function novoId() {
  return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
}

function listaChats(env) {
  return String(env.TELEGRAM_CHAT_IDS || "").split(",").map((s) => s.trim()).filter(Boolean);
}

function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json" } });
}

function cors(env, res) {
  const h = new Headers(res.headers);
  h.set("Access-Control-Allow-Origin", env.SITE_URL || "*");
  h.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  h.set("Access-Control-Allow-Headers", "Content-Type");
  return new Response(res.body, { status: res.status, headers: h });
}

// Exportado só para os testes
export const _teste = { resumir, htmlParaTexto, esc };
