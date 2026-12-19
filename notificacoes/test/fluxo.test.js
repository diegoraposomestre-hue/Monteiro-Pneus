import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { _teste } from "../src/index.js";

function ambiente() {
  const kv = new Map();
  const chamadas = [];
  let msgId = 100;
  globalThis.fetch = async (url, opts) => {
    const corpo = JSON.parse(opts.body);
    chamadas.push({ url: String(url), corpo });
    if (String(url).includes("sendMessage")) {
      return new Response(JSON.stringify({ ok: true, result: { message_id: ++msgId } }));
    }
    if (String(url).includes("resend.com")) return new Response("{}", { status: 200 });
    return new Response(JSON.stringify({ ok: true, result: true }));
  };
  const env = {
    PEDIDOS: {
      get: async (k) => kv.get(k) ?? null,
      put: async (k, v) => void kv.set(k, v),
    },
    TELEGRAM_BOT_TOKEN: "t",
    TELEGRAM_WEBHOOK_SECRET: "segredo",
    TELEGRAM_CHAT_IDS: "111, 222",
    RESEND_API_KEY: "re_x",
    EMAIL_REMETENTE: "Monteiro <geral@exemplo.pt>",
    REENCAMINHAR_PARA: "caixa@exemplo.pt",
  };
  return { env, kv, chamadas };
}

const pedido = {
  nome: "João Silva", empresa: "Transportes JS", telefone: "912345678", email: "joao@exemplo.pt",
  veiculo: "Camião", matricula: "aa-11-bb", servico: "Alinhamento de direção", data: "2027-01-05",
  mensagem: "Pneu da frente a gastar <só> por dentro.",
};

const clique = (acao, id, chat = 111) =>
  new Request("https://w.dev/telegram", {
    method: "POST",
    headers: { "X-Telegram-Bot-Api-Secret-Token": "segredo" },
    body: JSON.stringify({
      callback_query: { id: "cb1", data: `${acao}:${id}`, from: { first_name: "Rui" }, message: { chat: { id: chat } } },
    }),
  });

test("pedido do site -> notificação -> aceitar -> email ao cliente", async () => {
  const { env, kv, chamadas } = ambiente();
  const res = await worker.fetch(
    new Request("https://w.dev/api/pedido", { method: "POST", body: JSON.stringify(pedido) }), env
  );
  assert.equal(res.status, 200);
  const { id } = await res.json();

  const enviados = chamadas.filter((c) => c.url.endsWith("/sendMessage"));
  assert.equal(enviados.length, 2, "uma mensagem por telemóvel");
  assert.match(enviados[0].corpo.text, /Alinhamento de direção/);
  assert.match(enviados[0].corpo.text, /AA-11-BB/);
  assert.match(enviados[0].corpo.text, /&lt;só&gt;/, "HTML escapado");
  assert.equal(enviados[0].corpo.reply_markup.inline_keyboard[0][0].callback_data, `ok:${id}`);

  chamadas.length = 0;
  await worker.fetch(clique("ok", id), env);
  const reg = JSON.parse(kv.get(id));
  assert.equal(reg.estado, "aceite");
  assert.equal(reg.decididoPor, "Rui");
  assert.ok(reg.respostaEnviada);
  assert.equal(chamadas.filter((c) => c.url.endsWith("/editMessageText")).length, 2);
  const mail = chamadas.find((c) => c.url.includes("resend"));
  assert.deepEqual(mail.corpo.to, ["joao@exemplo.pt"]);
  assert.match(mail.corpo.text, /Olá João/);

  // Segundo clique não muda nada
  await worker.fetch(clique("no", id), env);
  assert.equal(JSON.parse(kv.get(id)).estado, "aceite");
});

test("pedidos sem segredo ou de chats desconhecidos são rejeitados", async () => {
  const { env, kv } = ambiente();
  const sem = await worker.fetch(new Request("https://w.dev/telegram", { method: "POST", body: "{}" }), env);
  assert.equal(sem.status, 403);

  const res = await worker.fetch(
    new Request("https://w.dev/api/pedido", { method: "POST", body: JSON.stringify(pedido) }), env
  );
  const { id } = await res.json();
  await worker.fetch(clique("ok", id, 999), env);
  assert.equal(JSON.parse(kv.get(id)).estado, "pendente");
});

test("spam (campo escondido) é ignorado e campos em falta dão erro", async () => {
  const { env, chamadas } = ambiente();
  const r1 = await worker.fetch(
    new Request("https://w.dev/api/pedido", { method: "POST", body: JSON.stringify({ ...pedido, website: "x" }) }), env
  );
  assert.equal(r1.status, 200);
  assert.equal(chamadas.length, 0);
  const r2 = await worker.fetch(
    new Request("https://w.dev/api/pedido", { method: "POST", body: JSON.stringify({ nome: "x" }) }), env
  );
  assert.equal(r2.status, 400);
});

test("email recebido -> reencaminhado + notificação com resumo", async () => {
  const { env, chamadas } = ambiente();
  const raw =
    "From: Maria Costa <maria@frota.pt>\r\nTo: geral@exemplo.pt\r\nSubject: Orçamento pneus autocarro\r\n" +
    "Message-ID: <abc@frota.pt>\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n" +
    "Bom dia,\r\nPrecisava de 6 pneus 295/80 R22.5 para um autocarro.\r\n\r\n-- \r\nMaria\r\nTelefone 999\r\n";
  let reencaminhado = null;
  const message = {
    from: "maria@frota.pt",
    raw: new Response(raw).body,
    headers: new Headers(),
    forward: async (to) => { reencaminhado = to; },
  };
  await worker.email(message, env, {});
  assert.equal(reencaminhado, "caixa@exemplo.pt");
  const msg = chamadas.find((c) => c.url.endsWith("/sendMessage"));
  assert.match(msg.corpo.text, /Orçamento pneus autocarro/);
  assert.match(msg.corpo.text, /295\/80 R22.5/);
  assert.doesNotMatch(msg.corpo.text, /Telefone 999/, "assinatura cortada");
});

test("resumir corta texto citado e limita o tamanho", () => {
  const t = "Olá\n> antigo\nlinha\nEm seg, 1 jan, X escreveu:\nmais";
  assert.equal(_teste.resumir(t), "Olá\nlinha");
  assert.ok(_teste.resumir("palavra ".repeat(300)).length <= 601);
});
