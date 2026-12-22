// ⚠️ Depois de publicar o serviço de notificações (pasta /notificacoes),
// coloque aqui o endereço dele, por exemplo:
// "https://monteiro-notificacoes.SEU-NOME.workers.dev/api/pedido"
const ENDPOINT_PEDIDOS = "";

// Com ENDPOINT_PEDIDOS vazio, o pedido é enviado por WhatsApp para este número.
const WHATSAPP = "351916379324";

// Formulário de pedido
const form = document.getElementById("form-pedido");
if (form) {
  const estado = form.querySelector(".form__status");
  const botao = form.querySelector('button[type="submit"]');
  const textoBotao = botao.textContent;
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
        "Olá! Pedido de serviço pelo site:",
        `Nome: ${dados.nome}` + (dados.empresa ? ` (${dados.empresa})` : ""),
        `Telemóvel: ${dados.telefone}`,
        dados.email && `Email: ${dados.email}`,
        `Veículo: ${dados.veiculo}` + (dados.matricula ? ` · ${dados.matricula}` : ""),
        `Serviço: ${dados.servico}`,
        dados.data && `Data preferida: ${dados.data}`,
        `Mensagem: ${dados.mensagem}`,
      ].filter(Boolean);
      const link = document.createElement("a");
      link.href = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(linhas.join("\n"))}`;
      link.target = "_blank";
      link.rel = "noopener";
      link.textContent = "carregue aqui.";
      mostrar("Falta mandar a mensagem no WhatsApp. Se não abriu, ");
      estado.append(link);
      link.click();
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
      botao.textContent = textoBotao;
    }
  });
}

// O mapa da Google só carrega quando a pessoa pede (até lá não há cookies)
const mapa = document.querySelector("[data-mapa]");
if (mapa) {
  mapa.querySelector("button").addEventListener("click", () => {
    const quadro = document.createElement("iframe");
    quadro.className = "mapa";
    quadro.title = "Mapa da oficina";
    quadro.src = mapa.dataset.mapa;
    mapa.replaceWith(quadro);
  });
}

// Instalar no telemóvel
const instalar = document.querySelector(".instalar");
const iphone = /iPhone|iPad|iPod/.test(navigator.userAgent);
const telemovel = iphone || /Android/.test(navigator.userAgent);
const jaInstalado =
  navigator.standalone === true ||
  matchMedia("(display-mode: standalone), (display-mode: fullscreen)").matches;

if (instalar && telemovel && !jaInstalado) {
  const ajuda = instalar.querySelector(".instalar__ajuda");
  let convite = null;
  instalar.hidden = false;

  // O Chrome avisa quando pode mostrar a janela de instalação.
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    convite = e;
  });
  window.addEventListener("appinstalled", () => (instalar.hidden = true));

  instalar.querySelector("button").addEventListener("click", async () => {
    if (convite) {
      const c = convite;
      convite = null; // só pode ser usado uma vez
      await c.prompt();
      return;
    }
    ajuda.textContent = iphone
      ? "Abra esta página no Safari, toque em Partilhar e escolha «Adicionar ao ecrã principal»."
      : "Abra esta página no Chrome, toque nos três pontinhos e escolha «Adicionar ao ecrã principal» ou «Instalar».";
  });
}
