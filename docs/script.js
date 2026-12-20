// ⚠️ Depois de publicar o serviço de notificações (pasta /notificacoes),
// coloque aqui o endereço dele, por exemplo:
// "https://monteiro-notificacoes.SEU-NOME.workers.dev/api/pedido"
const ENDPOINT_PEDIDOS = "";

// Enquanto não houver serviço de notificações, o pedido é enviado por WhatsApp.
const WHATSAPP = "351916379324";

const ano = document.getElementById("ano");
if (ano) ano.textContent = new Date().getFullYear();

// Menu móvel
const toggle = document.querySelector(".nav-toggle");
const nav = document.getElementById("menu");
if (toggle && nav) {
  const fechar = () => { nav.classList.remove("open"); toggle.setAttribute("aria-expanded", "false"); };
  toggle.addEventListener("click", () => {
    const aberto = nav.classList.toggle("open");
    toggle.setAttribute("aria-expanded", String(aberto));
  });
  nav.querySelectorAll("a").forEach((a) => a.addEventListener("click", fechar));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(); });
}

// Aparecer ao fazer scroll
const alvos = document.querySelectorAll(".reveal");
if ("IntersectionObserver" in window) {
  const obs = new IntersectionObserver((entradas) => {
    entradas.forEach((en) => { if (en.isIntersecting) { en.target.classList.add("in"); obs.unobserve(en.target); } });
  }, { threshold: 0.12 });
  alvos.forEach((el) => obs.observe(el));
} else {
  alvos.forEach((el) => el.classList.add("in"));
}

// Formulário de pedido
const form = document.getElementById("form-pedido");
if (form) {
  const estado = form.querySelector(".form__status");
  const botao = form.querySelector('button[type="submit"]');
  const dataInput = form.querySelector('input[name="data"]');
  if (dataInput) dataInput.min = new Date().toISOString().slice(0, 10);

  const mostrar = (msg, tipo) => { estado.textContent = msg; estado.className = "form__status " + (tipo || ""); };

  form.addEventListener("input", (e) => e.target.classList.remove("invalid"));

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    mostrar("");

    let valido = true;
    form.querySelectorAll("[required]").forEach((el) => {
      const ok = el.type === "checkbox" ? el.checked : el.value.trim() !== "";
      el.classList.toggle("invalid", !ok);
      if (!ok) valido = false;
    });
    const email = form.email.value.trim();
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { form.email.classList.add("invalid"); valido = false; }
    if (!valido) { mostrar("Preencha os campos obrigatórios assinalados.", "err"); return; }

    const dados = Object.fromEntries(new FormData(form).entries());
    delete dados.consentimento;
    if (dados.website) return; // robô

    if (!ENDPOINT_PEDIDOS) {
      const linhas = [
        "Pedido de serviço",
        `Nome: ${dados.nome}` + (dados.empresa ? ` (${dados.empresa})` : ""),
        `Telemóvel: ${dados.telefone}`,
        dados.email && `Email: ${dados.email}`,
        `Veículo: ${dados.veiculo}` + (dados.matricula ? ` · ${dados.matricula}` : ""),
        `Serviço: ${dados.servico}`,
        dados.data && `Data preferida: ${dados.data}`,
        `Mensagem: ${dados.mensagem}`,
      ].filter(Boolean);
      window.open(`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(linhas.join("\n"))}`, "_blank", "noopener");
      mostrar("A abrir o WhatsApp para enviar o pedido. Se preferir, ligue para 916 379 324.");
      return;
    }

    botao.disabled = true;
    botao.textContent = "A enviar…";
    try {
      const res = await fetch(ENDPOINT_PEDIDOS, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(dados),
      });
      if (!res.ok) throw new Error(await res.text());
      form.reset();
      form.classList.add("is-sent");
      form.scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (err) {
      console.error(err);
      mostrar("Não foi possível enviar. Por favor ligue para 916 379 324.", "err");
    } finally {
      botao.disabled = false;
      botao.textContent = "Enviar pedido";
    }
  });
}
