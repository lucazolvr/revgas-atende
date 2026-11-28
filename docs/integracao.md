# Guia do integrador: ligar novos canais à RevGás

Para a revenda (ou quem ela contratar) que quer vender por mais canais além do WhatsApp. Todos os canais chegam à API da RevGás pela mesma **porta** (`src/porta/`), sem nenhum banco de pedidos nosso: a venda é criada, consultada e cancelada direto no ERP, no cadastro real do cliente.

```
WhatsApp · Instagram · Messenger · Telegram · chat do site ─► Chatwoot ─► bot ──┐
Página /pedir · landing page · sistema parceiro ─► API /api/v1 ─────────────────┼─► porta ─► API RevGás
```

O projeto entrega a estrutura pronta e testada com o WhatsApp, o chat do site e a página `/pedir`. Ligar contas de redes sociais e publicar o sistema na internet fica com quem contratar.

## 1. Canais de conversa (pelo Chatwoot)

O bot atende **qualquer caixa de entrada** do Chatwoot que tenha o Agent Bot "RevGás Atende". Ele identifica o canal pela caixa e, quando o canal não manda o telefone (Instagram, Messenger, chat do site), pergunta antes de fechar o pedido. A venda registra o canal ("Pedido via Instagram…", campo `channel` = `INTEGRATION`).

| Canal | Como ligar no Chatwoot | O que mais precisa |
|---|---|---|
| WhatsApp | já ligado pelo WAHA (`npm run setup`) | um chip por computador |
| Chat do site | Configurações → Caixas de entrada → Adicionar → **Website**. Cole no site o script que o Chatwoot gera. | — |
| Instagram / Messenger | Caixas de entrada → Adicionar → **Instagram** ou **Messenger** | conta comercial da revenda, app aprovado na Meta e o Chatwoot num endereço público com HTTPS |
| Telegram | Caixas de entrada → Adicionar → **Telegram**, com o token do @BotFather | — |

Depois de criar a caixa: **Configurações → Caixas de entrada → (a caixa) → Bot → "RevGás Atende"**. Pronto: o bot passa a responder ali também.

No chat do site, desligue também **"Coletar e-mail"** nas configurações da caixa: senão o Chatwoot pede o e-mail do cliente antes de o bot começar.

## 2. Página de pedidos pronta: `/pedir`

Um cardápio para celular (produtos com estoque do ERP, carrinho, entrega, pagamento, "Acompanhar pedido"), servido pelo próprio sistema. Para usar numa landing page ou no Instagram, basta um **link ou botão** para ela:

```html
<a href="https://pedidos.suarevenda.com.br/pedir">Peça seu gás</a>
```

Ela não pode ser aberta dentro de outro site (moldura/iframe), por segurança. Pedidos por ela ficam limitados a 3 a cada 10 minutos por IP e por telefone.

## 3. API de pedidos (sistemas parceiros)

Para um site ou sistema que já tem seu próprio carrinho. A chamada sai **do servidor do parceiro**, nunca do navegador (a chave ficaria exposta).

1. Gere uma chave aleatória (24+ caracteres) e adicione ao `.env`: `PORTA_CANAIS=loja-x:<chave>` (vários: separados por vírgula). Reinicie o bot.
2. As vendas desse parceiro aparecem como `Pedido via API (loja-x)` e `channel` = `PARTNER`.

```bash
# catálogo: preço (em centavos), disponibilidade no ERP e formas de pagamento
curl https://pedidos.suarevenda.com.br/api/v1/catalogo

# criar pedido (preço e total sempre vêm do catálogo, nunca do corpo)
curl -X POST https://pedidos.suarevenda.com.br/api/v1/pedidos \
  -H "Authorization: Bearer <chave>" -H "Content-Type: application/json" \
  -d '{"cliente":{"nome":"Maria","telefone":"86999990000"},
       "endereco":{"logradouro":"Rua Nova","numero":"10","bairro":"Centro","cidade":"Teresina","uf":"PI"},
       "itens":[{"codigo":"P13","quantidade":2}],"pagamento":"PIX"}'
# → 201 {"venda":31080054,"totalCentavos":22000}

# acompanhar e cancelar: sempre com o telefone do pedido
curl "https://pedidos.suarevenda.com.br/api/v1/pedidos/31080054?telefone=86999990000"
curl -X POST https://pedidos.suarevenda.com.br/api/v1/pedidos/31080054/cancelar \
  -H "Content-Type: application/json" -d '{"telefone":"86999990000"}'
```

| Resposta | Quando |
|---|---|
| 400 `dados_invalidos` (`campo`) ou `produto_desconhecido` | corpo errado ou produto fora do catálogo |
| 401 `chave_invalida` | chave errada |
| 404 `pedido_nao_encontrado` | número ou telefone não batem |
| 409 `sem_estoque` (`codigo`) / `revenda_fechada` / `ja_cancelado` | o ERP não permite agora |
| 429 | muitos pedidos seguidos (só sem chave) |
| 503 `erp_sem_resposta` | a RevGás não respondeu: **confira antes de repetir**, a venda pode ter sido criada |

## 4. Publicar na internet

Hoje tudo roda só em `127.0.0.1` (um computador). Para clientes de fora acessarem:

- um servidor (VPS) com Docker e um **domínio com HTTPS** (por exemplo, Caddy ou Nginx na frente das portas 3000, do Chatwoot, e 3001, do bot);
- publicar só o necessário: `/pedir` e `/api/v1` do bot, e o Chatwoot para a equipe. O painel `/painel` e o Metabase continuam internos;
- trocar o `FRONTEND_URL` do Chatwoot no `docker-compose.yml` e o `PAINEL_ORIGENS` no `.env` pelo domínio novo; chaves novas para tudo (nunca reaproveitar as de teste);
- para Instagram e Messenger, o endereço público é exigência da Meta.
