// ⚠️ Depois de publicar o serviço de notificações (pasta /notificacoes),
// coloque aqui o endereço dele, por exemplo:
// "https://monteiro-notificacoes.SEU-NOME.workers.dev/api/pedido"
const ENDPOINT_PEDIDOS = "";

const ano = document.getElementById("ano");
if (ano) ano.textContent = new Date().getFullYear();

// Menu móvel
const toggle = document.querySelector(".nav-toggle");
const nav = document.getElementById("menu");
if (toggle) toggle.addEventListener("click", () => {
  const open = nav.classList.toggle("open");
  toggle.setAttribute("aria-expanded", String(open));
});
nav.querySelectorAll("a").forEach((a) =>
  a.addEventListener("click", () => {
    nav.classList.remove("open");
    toggle.setAttribute("aria-expanded", "false");
  })
);

// Data mínima = hoje
const dataInput = document.querySelector('input[name="data"]');
if (dataInput) dataInput.min = new Date().toISOString().slice(0, 10);

// Formulário de pedido
const form = document.getElementById("form-pedido");
if (form) {
const status = form.querySelector(".form__status");
const button = form.querySelector('button[type="submit"]');

function setStatus(msg, kind) {
  status.textContent = msg;
  status.className = "form__status " + (kind || "");
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  setStatus("");

  let valid = true;
  form.querySelectorAll("[required]").forEach((el) => {
    const ok = el.type === "checkbox" ? el.checked : el.value.trim() !== "";
    el.classList.toggle("invalid", !ok);
    if (!ok) valid = false;
  });
  const email = form.email.value.trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    form.email.classList.add("invalid");
    valid = false;
  }
  if (!valid) {
    setStatus("Preencha os campos obrigatórios assinalados.", "err");
    return;
  }

  const dados = Object.fromEntries(new FormData(form).entries());
  delete dados.consentimento;

  if (!ENDPOINT_PEDIDOS) {
    // Ainda sem servidor configurado: abre o email do cliente como alternativa.
    const corpo = Object.entries(dados)
      .filter(([k, v]) => v && k !== "website")
      .map(([k, v]) => `${k}: ${v}`)
      .join("\n");
    window.location.href =
      "mailto:geral@monteiropneus.pt?subject=" +
      encodeURIComponent("Pedido de serviço — " + dados.servico) +
      "&body=" + encodeURIComponent(corpo);
    return;
  }

  button.disabled = true;
  button.textContent = "A enviar…";
  try {
    const res = await fetch(ENDPOINT_PEDIDOS, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dados),
    });
    if (!res.ok) throw new Error(await res.text());
    form.reset();
    setStatus("Pedido enviado! Entraremos em contacto muito em breve.", "ok");
  } catch (err) {
    console.error(err);
    setStatus("Não foi possível enviar. Por favor ligue-nos para 916 379 324.", "err");
  } finally {
    button.disabled = false;
    button.textContent = "Enviar pedido";
  }
});

form.addEventListener("input", (e) => e.target.classList.remove("invalid"));

}
