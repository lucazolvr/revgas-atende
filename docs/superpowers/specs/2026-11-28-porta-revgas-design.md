# RevGás Atende v3 — Porta RevGás (adaptador universal de canais): Documento de Requisitos

Projeto de Extensão VI · Transformação Digital · 2026.2
Data: 2026-11-28 · Status: **rascunho para a equipe revisar** · Continua a [v2](2026-11-23-integracao-api-design.md)

---

## 1. Intenção (o porquê)

O professor pediu foco na integração com a API da RevGás. A v2 colocou a API no centro do atendimento pelo WhatsApp. A v3 dá o passo seguinte: **qualquer canal de venda chega à RevGás pela mesma porta**.

```
WhatsApp · Instagram · Messenger · Telegram · chat do site ─► Chatwoot ─► bot ──┐
Página de pedidos (nossa) · landing page da revenda · outro sistema ─► API ─────┼─► Porta RevGás ─► API RevGás
                                                                                   (sem banco de pedidos)
```

- **A Porta RevGás** é o código que já fala com a API (`src/vendas/`), exposto como uma camada única. Ela guarda a chave e respeita o limite de 1 requisição por segundo. Aplica as regras de pedido (catálogo e preço, estoque, revenda aberta, cliente) e **sempre lê e grava direto na RevGás**.
- **Os canais são só entradas.** O projeto entrega a estrutura pronta e documentada para cada um. Ligar a conta de cada rede social (Instagram, Messenger…) e hospedar o sistema num endereço público fica com a revenda que contratar.
- **A nova chave da API** (recebida em 28/11/2026) libera `/customers`. Isso permite trocar o cliente de demonstração pelo **cliente real** no ERP.

## 2. O que a nova chave permite (sondado em 28/11/2026, só leitura)

| Endpoint | Resultado | Uso na v3 |
|---|---|---|
| `GET /customers?page_size=` | 200 (215 clientes) | — |
| `GET /customers/{id}` | 200, com o endereço | endereço do cliente que volta |
| `GET /customers?phone=<só dígitos>` | 200, filtro funciona (achou exatamente 1) | **reconhecer o cliente pelo telefone** |
| `/sales`, `/products`, `/establishments` | continuam 200 | como na v2 |
| `POST /customers` | 201, `{ id, … }` sem envelope (testado em 28/11) | criar o cliente novo: `{ name, type: 'PHYSICAL', phones: ['+55…'], location, number, neighborhood, city, state_federation }`. A UF "PI" é gravada como "Piauí". |
| `channel` da venda | só aceita `WHATSAPP`, `INTEGRATION`, `LOBBY`, `SINO`, `PARTNER` e `DISK` (testado em 28/11) | WhatsApp → `WHATSAPP`; sistema parceiro com chave → `PARTNER`; os demais (Instagram, Messenger, chat do site, página de pedidos) → `INTEGRATION`. O nome exato do canal sempre vai na observação. |

O telefone vem em `phones` no formato `+55DDD…`. A busca usa só dígitos, testando com e sem o 9 extra (`chaveTelefone`).

## 3. Requisitos funcionais

### RF1 — Cliente real no ERP
- Ao fechar um pedido, a porta busca o cliente pelo telefone (`GET /customers?phone=`).
  - Achou: a venda sai no `customer_id` dele.
  - Não achou: cria o cliente (`POST /customers`) com nome, telefone e endereço, e usa o id novo.
- Se a criação falhar ou a chave não tiver acesso, a venda sai como na v2: cliente de demonstração, com nome e telefone na observação. **A venda nunca deixa de ser feita por causa do cadastro.**
- **Reconhecimento do cliente que volta:** troca a varredura das 100 últimas vendas pela busca de cliente por telefone. O nome e o endereço vêm do cadastro.
- "Meus pedidos" (acompanhar e cancelar) continua usando a marca do bot e o telefone na observação. A observação é mantida em toda venda, para as vendas antigas e o fallback continuarem funcionando.

### RF2 — Canal de origem
- Toda venda registra de onde veio: `WhatsApp`, `Instagram`, `Messenger`, `Telegram`, `Chat do site`, `Página de pedidos` ou `API (<nome do canal>)`. Vai sempre na observação (`Canal: Instagram.`), e no campo `channel` da API como `WHATSAPP`, `PARTNER` (API com chave) ou `INTEGRATION` (os demais), os únicos que a API aceita para esses casos.
- O painel do Chatwoot e o Metabase mostram o canal (contagem de vendas por canal).

### RF3 — Bot em qualquer caixa do Chatwoot
- O bot atende qualquer caixa de entrada do Chatwoot com o Agent Bot ligado. O canal vem do webhook (`conversation.channel` ou a caixa de entrada).
- **Canal sem telefone** (Instagram, Messenger, chat do site): antes do resumo, o bot pergunta "Qual o seu telefone com DDD?" e valida (10 ou 11 dígitos, sem contar o 55). O "meus pedidos" usa esse telefone.
- Nada muda para quem vem pelo WhatsApp.

### RF4 — API de pedidos (para canais que não são chat)
Rotas em `/api/v1`, sem banco de pedidos, todas passando pela porta:

| Rota | O que faz |
|---|---|
| `GET /api/v1/catalogo` | Produtos com preço (catálogo) e disponibilidade (estoque do ERP), formas de pagamento e se a revenda está aberta |
| `POST /api/v1/pedidos` | Cria a venda: `{ cliente: { nome, telefone }, endereco, itens: [{ codigo, quantidade }], pagamento, trocoPara? }` → `{ venda, total, status }` |
| `GET /api/v1/pedidos/{id}?telefone=` | Status e histórico. Só responde se o telefone bater com o da venda. |
| `POST /api/v1/pedidos/{id}/cancelar` | Cancela, com a mesma regra do telefone. "Cancelado" só depois de a API confirmar. |

- **Autenticação por canal:** `PORTA_CANAIS=loja:<chave>,site-parceiro:<chave>` no `.env`. Cada sistema externo usa a sua chave, de servidor para servidor, e nunca no navegador. A chave dá nome ao canal de origem (RF2).
- **A nossa página de pedidos (RF5) não usa chave,** porque é servida pelo próprio sistema. Ela fica protegida por: mesma origem (CORS fechado), limite de pedidos por IP e por telefone (por exemplo 3 a cada 10 minutos) e validação de tudo no servidor (preço, estoque e quantidade nunca vêm do navegador).
- Erros com mensagem clara: produto sem estoque, revenda fechada, endereço incompleto, ERP fora do ar (503).

### RF5 — Página de pedidos "Peça seu gás" (demonstração e produto)
Uma página nossa, no estilo dos cardápios digitais, servida em `/pedir`, pensada para celular:
1. **Catálogo:** produtos com preço e foto ou ícone. Esgotado aparece desabilitado. Com a revenda fechada, a página avisa.
2. **Carrinho:** mais e menos por produto, com o total ao vivo.
3. **Dados:** nome, telefone (com máscara) e endereço (rua, número, bairro, cidade e complemento ou referência). **Sem sugestão de endereço pelo telefone** (decidido na implementação, 28/11): uma rota que devolvesse nome e endereço a partir de um telefone deixaria qualquer pessoa coletar endereços de clientes, e "confirmar que o número é meu" com um clique não prova nada.
4. **Pagamento:** PIX, dinheiro (com "troco para"), débito ou crédito.
5. **Checkout:** resumo e "Confirmar pedido" → `POST /api/v1/pedidos`.
6. **Confirmação:** número da venda e uma área "Acompanhar pedido" com o status e o histórico vindos da API, mais um link para falar no WhatsApp.

Ela mostra ao professor o mesmo pedido entrando pela web e chegando ao ERP, aparecendo no painel do Chatwoot e no Metabase como `Página de pedidos`.

### RF6 — Guia do integrador
`docs/integracao.md` explica, para quem contratar:
- como ligar Instagram, Messenger, Telegram e o chat do site no Chatwoot (caixa de entrada + Agent Bot), com o que a Meta exige;
- como pôr um botão "Pedir" numa landing page (link para `/pedir`) ou chamar a API de pedidos do seu servidor (exemplos com `curl`);
- o que é preciso para publicar na internet (HTTPS, domínio, variáveis).

## 4. Requisitos não funcionais

- **Nenhum pedido ou dado de cliente guardado por nós.** O Redis só guarda em que pergunta cada conversa está, por 2 horas. O Postgres (opcional) só guarda o registro das requisições para o Metabase.
- **1 req/s** à API pela fila única. A página de pedidos usa o catálogo e o estoque em cache (5 min). Criar pedido tem prioridade.
- **Segurança:**
  - chaves por canal comparadas em tempo constante;
  - limite de requisições;
  - validação no servidor;
  - textos do cliente sempre como texto na página (sem HTML);
  - consulta e cancelamento só com o telefone da venda.
- Tudo testado com a `ApiRevGasFalsa`, sem rede. Typecheck e testes passando em todo PR.

## 5. Fora do escopo

- Ligar contas reais de Instagram, Messenger ou Telegram, ou validar na Meta.
- Hospedar o sistema na internet ou registrar domínio.
- Pagamento online (PIX com QR, cartão). O pagamento continua na entrega.
- Cadastro ou login do cliente na página.

## 6. Critérios de aceite (para a demonstração)

1. Um pedido pela **página de pedidos** cria a venda na RevGás no **cliente real** (criado ou encontrado pelo telefone) e aparece no painel e no Metabase como `Página de pedidos`.
2. O mesmo telefone volta pelo **WhatsApp** e é reconhecido pelo cadastro da RevGás ("Olá de novo") e vê esse pedido em "meus pedidos".
3. Uma conversa pelo **chat do site** do Chatwoot faz um pedido completo, com o bot pedindo o telefone.
4. Com o ERP fora do ar ou a revenda fechada, a página e o bot avisam com clareza, sem criar venda pela metade.
5. Um `curl` com a chave de um canal cria um pedido pela API e aparece com o nome desse canal.
