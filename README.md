# Monteiro Pneus — Site + notificações no telemóvel

Este projeto tem duas partes:

| Pasta | O que é |
|---|---|
| `docs/` | O site da oficina, em várias páginas: `index.html` (início), `servicos.html`, `sobre.html`, `pedido.html` (formulário) e `contactos.html` (com mapa). HTML/CSS/JS simples, sem nada para instalar. |
| `notificacoes/` | Um pequeno serviço (Cloudflare Worker, gratuito) que envia **notificações para o telemóvel via Telegram** sempre que chega um pedido pelo site **ou um email**, com um resumo e os botões **✅ Aceitar serviço** / **❌ Recusar**. |

## Como funciona

```
Cliente preenche o formulário ─┐
                               ├─► Serviço de notificações ─► 📱 Telegram (resumo + botões)
Cliente envia email ───────────┘         │                         │
  (também reencaminhado para a           │          carrega em "✅ Aceitar serviço"
   caixa de email normal)                │                         │
                                         ◄─────────────────────────┘
                                         ├─► mensagem atualizada em todos os telemóveis
                                         │   ("✅ ACEITE por Rui · 19/12 10:42")
                                         └─► (opcional) email automático ao cliente
                                             "Recebemos o seu pedido, vamos ligar..."
```

Porquê o Telegram? É gratuito, funciona em Android e iPhone, permite botões nas notificações e
vários funcionários podem receber os mesmos pedidos (quando um aceita, todos veem).

---

## 1. Personalizar o site

Já preenchido com os dados do Google Maps: telemóvel **916 379 324**, morada **Estr. São Paulo, 2680-029 Loures**,
serviços, assistência 24h, avaliação 5,0 ★ e a foto da entrada (`docs/img/oficina-entrada.jpg`).

Só se escreveu o que é certo. **Por confirmar com a oficina** (nos ficheiros `.html` de `docs/`):

- Horário completo (o site só diz que abrem às 9h00 nos dias úteis)
- Se o 916 379 324 tem WhatsApp (o formulário usa-o enquanto não houver o serviço de notificações)
- NIF da empresa (não aparece no site)
- Texto da `privacidade.html`: pedir a uma pessoa responsável que o reveja

**Mais fotos:** pôr os ficheiros em `docs/img/` e trocar/acrescentar o `<img src="img/...">` nas páginas `index.html` e `sobre.html`.

Para ver o site basta abrir `docs/index.html` no browser.

> O cabeçalho (menu) e o rodapé repetem-se em cada página. Se mudar o telemóvel ou a morada, use "Procurar e substituir" em todos os ficheiros `.html` da pasta `docs/`.

**Publicar o site (grátis):** GitHub Pages (Settings → Pages → Branch → pasta `/docs`), Cloudflare Pages ou Netlify.
Enquanto o serviço de notificações não estiver configurado, o formulário abre o programa de email do cliente.

## 2. Criar o bot do Telegram (5 min)

1. Instalar o Telegram no telemóvel.
2. Falar com **@BotFather** → `/newbot` → dar um nome (ex.: "Monteiro Pneus Pedidos").
3. Guardar o **token** que ele devolve (algo como `123456:ABC-...`).

## 3. Publicar o serviço de notificações

Precisa de uma conta gratuita em [cloudflare.com](https://dash.cloudflare.com) e do Node.js instalado.

```bash
cd notificacoes
npm install
npx wrangler login

# Base de dados para guardar os pedidos (copiar o "id" para o wrangler.toml)
npx wrangler kv namespace create PEDIDOS

# Segredos
npx wrangler secret put TELEGRAM_BOT_TOKEN        # colar o token do BotFather
npx wrangler secret put TELEGRAM_WEBHOOK_SECRET   # inventar uma palavra-passe longa (só letras/números)

npx wrangler deploy
```

O `deploy` mostra o endereço do serviço, ex.: `https://monteiro-notificacoes.SEU-NOME.workers.dev`.

4. Ligar o bot ao serviço — abrir no browser:
   `https://monteiro-notificacoes.SEU-NOME.workers.dev/configurar-telegram?chave=A_SUA_PALAVRA_PASSE`
   (deve aparecer `"ok": true`).
5. No Telegram, cada pessoa que deve receber pedidos abre o bot e envia `/id`. O bot responde com um número.
6. Colocar esses números em `TELEGRAM_CHAT_IDS` no `wrangler.toml` (separados por vírgula) e voltar a fazer `npx wrangler deploy`.
   - Dica: também pode criar um **grupo** do Telegram com a equipa, adicionar o bot e enviar `/id` no grupo.
7. Em `docs/script.js` preencher `ENDPOINT_PEDIDOS` com `https://monteiro-notificacoes.SEU-NOME.workers.dev/api/pedido`
   e em `wrangler.toml` pôr o endereço do site em `SITE_URL`.

Pronto: os pedidos do site já chegam ao telemóvel. 🎉

## 4. (Opcional) Notificação também para os emails recebidos

> O email da oficina é um Gmail (`geral.pneusmonteiro@gmail.com`). Os passos abaixo só servem com um domínio próprio.

Requer que o domínio do site (ex.: `monteiropneus.pt`) esteja na Cloudflare.

1. Cloudflare → domínio → **Email → Email Routing** → ativar.
2. Em **Destination addresses**, adicionar e verificar a caixa de email normal (ex.: Gmail da oficina).
3. Em `wrangler.toml`, pôr essa caixa em `REENCAMINHAR_PARA` e fazer `npx wrangler deploy`.
4. Em **Routing rules**, criar a regra `geral@monteiropneus.pt` → **Send to a Worker** → `monteiro-notificacoes`.

Cada email recebido é reencaminhado para a caixa normal (nada se perde) **e** chega uma notificação com
remetente, assunto e um resumo do texto (sem citações antigas nem assinatura). Newsletters e emails automáticos
são só reencaminhados, sem notificação.

## 5. (Opcional) Resposta automática ao cliente ao carregar em "Aceitar"

1. Criar conta grátis em [resend.com](https://resend.com) e verificar o domínio.
2. `npx wrangler secret put RESEND_API_KEY`
3. Em `wrangler.toml`: `EMAIL_REMETENTE = "Monteiro Pneus <geral@monteiropneus.pt>"` e `TELEFONE_OFICINA`.
4. (Opcional) `EMAIL_OFICINA` para receber também por email cada pedido feito no site.

Quando se carrega em **✅ Aceitar**, o cliente recebe: *"Recebemos o seu pedido e temos todo o gosto em tratar dele.
Vamos entrar em contacto consigo em breve para combinar o dia e a hora."* Em **❌ Recusar** recebe uma mensagem educada.
Os textos estão na função `responderCliente` em `notificacoes/src/index.js`.

## Testes

```bash
cd notificacoes && npm test
```
