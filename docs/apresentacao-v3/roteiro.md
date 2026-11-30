# Roteiro da apresentação v3 (5 minutos)

Deck: [claude.ai](https://claude.ai/artifact/4NXfoMKjfy9xncjNCv9Vqn) · cópia estática: [index.html](index.html).
Cerca de 25 segundos por slide. As falas são um guia: digam com as suas palavras.

| Quem | Slides | Tempo |
|---|---|---|
| Luiza | 1, 2 e 11 (abertura e fechamento) | ~1 min 15 |
| João Vitor | 3, 5 e 9 (gateway, cliente real, garantias) | ~1 min 15 |
| Lucas | 4 e 6 (fluxo do pedido e máquina de estados) | ~1 min 15 |
| Eduardo | 7, 8 e 10 (API e página, telas reais, números) | ~1 min 15 |

---

## 1. Capa · Luiza

> Boa noite. Somos o RevGás Atende: Eduardo, João Vitor, Lucas e eu, Luiza. Vamos mostrar como ligamos qualquer canal de venda ao ERP da RevGás por um ponto só, o RevGás Gateway.

## 2. O problema · Luiza

> O cliente pede gás pelo WhatsApp, pelo Instagram, pelo site, por uma página de pedidos. Do outro lado, a API da RevGás tem regras: limite de requisições, o preço não vem dela, a venda precisa de um cliente cadastrado. Se cada canal falasse com o ERP por conta própria, essas regras seriam repetidas em todos, e alguma sairia errada. Passo para o João.

## 3. Arquitetura · João Vitor

> Essa é a arquitetura inteira. À esquerda, os canais. À direita, o que a API da RevGás oferece: vendas, clientes, estoque e a situação da revenda. No meio, o RevGás Gateway: todo pedido passa por ele, e é ele quem aplica as regras do ERP. Um canal novo é só mais um fio ligado aqui, não uma integração nova. O Lucas mostra o caminho de um pedido.

## 4. Caminho de um pedido · Lucas

> Vamos seguir um pedido do começo ao fim.
> O cliente escreve num canal de conversa, que pode ser WhatsApp, Instagram ou o chat do site.
> Essa mensagem cai no Chatwoot, a central de atendimento, que chama o webhook do nosso bot.
> O bot entende o pedido e, quando ele está completo, entrega ao Gateway.
> O Gateway resolve o cliente e cria a venda na API da RevGás, o `POST /sales`.
> A resposta volta pelo mesmo canal, em 0,2 a 1,4 segundo no nosso ambiente. Se a qualquer momento o cliente pedir uma pessoa, a conversa já está no Chatwoot, com um resumo para o atendente.

## 5. Máquina de estados · Joao Vitor

> Por dentro, o bot é uma máquina de estados, não um chat livre. Cada etapa sabe o que ainda falta: nome, produto, quantidade, endereço, pagamento.
> As regras vêm primeiro: uma mensagem com tudo vai direto ao resumo, sem chamar IA. A IA só entra quando as regras não entendem.
> O passo novo é o telefone, em laranja. Instagram e chat do site não mandam o número, então o bot pergunta antes do resumo, porque a venda e o acompanhamento dependem dele. Volto para o João.

## 6. Cliente real no ERP · Lucas

> Antes, toda venda ia para um cliente de demonstração. Agora o Gateway procura o cliente pelo telefone, com e sem o nono dígito. Achou, usa o cadastro dele. Não achou, cria. Se a API falhar ou recusar, a venda sai no cliente de demonstração, como antes. A regra é: a venda nunca se perde por causa do cadastro. Eduardo.

## 7. API de pedidos e página /pedir · Eduardo

> Para canais que não são conversa, o Gateway tem uma API. Um parceiro, como a loja de uma revenda, cria pedidos com uma chave só dele, sempre pelo servidor. Preço e total vêm do nosso catálogo; consultar e cancelar exigem o telefone do pedido.
> E a revenda já ganha uma vitrine: a página /pedir, um cardápio para celular com o estoque vindo do ERP.

## 8. Na prática · Eduardo

> Isso é real, do nosso ambiente de teste. No WhatsApp, o pedido inteiro numa mensagem; o bot só perguntou o nome. No chat do site, o bot pediu o telefone e fechou o pedido. Na página, o carrinho e o número da venda na hora. Três canais, o mesmo Gateway. João.

## 9. Garantias · João Vitor

> O Gateway também concentra as garantias, uma vez só para todos os canais: o limite de requisições da RevGás respeitado, preço só do catálogo, consulta e cancelamento só com o telefone do pedido, limite contra robôs, chave por parceiro, e cada chamada registrada no Metabase, sem dados pessoais. Eduardo.

## 10. Em números · Eduardo

> Em números: sete canais por um gateway, oito operações da API da RevGás em uso, 277 testes automatizados e três canais testados de ponta a ponta no ERP de teste. Luiza.

## 11. Fechamento · Luiza

> Para fechar: o bot, a página e a API são entradas. O que tem valor é o gateway que fala com a RevGás do jeito certo, e um canal novo é mais um fio nele. A estrutura está pronta e documentada; ligar a conta do Instagram ou hospedar na internet fica com quem contratar. Obrigada. Perguntas?
