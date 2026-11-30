# Apresentação v3 · pitch técnico (5 min)

O deck interativo, com animações, morphs e notas de fala, está no claude.ai:
**https://claude.ai/artifact/4NXfoMKjfy9xncjNCv9Vqn** (privado: o Lucas precisa compartilhar pelo menu Share para outras pessoas abrirem).

Esta pasta é uma cópia de consulta:

- **`index.html`**: os 11 slides em sequência, para abrir no navegador sem login. É só o visual estático: as setas dos diagramas, os ícones e as animações aparecem apenas no deck interativo. As notas de fala estão no próprio arquivo, dentro de cada `<aside>`.
- **`roteiro.md`**: quem fala em cada slide e o que dizer (5 minutos, 4 pessoas).
- **`imagens/`**: os prints do chat do site e da página `/pedir` usados no slide "Na prática" (ensaio de 28/11/2026, só dados de teste). O print do WhatsApp é o `../relatorio/ensaio-2026-11-22/1a-pedido-ia-whatsapp.webp`.

| # | Slide |
|---|---|
| 1 | Capa: RevGás Atende, um gateway único entre os canais e a API da RevGás |
| 2 | O problema: cada canal teria de repetir as regras do ERP |
| 3 | Arquitetura: 5 canais → RevGás Gateway → vendas, clientes, estoque e revenda |
| 4 | Caminho de um pedido: cliente → Chatwoot → bot → gateway → API RevGás |
| 5 | Máquina de estados, com o passo novo do telefone |
| 6 | Cliente real no ERP: busca, cria ou cai no cliente de demonstração |
| 7 | API de pedidos e a página `/pedir` |
| 8 | Na prática: WhatsApp, chat do site, página e pedido feito (prints reais) |
| 9 | O que o gateway garante |
| 10 | Em números: 7 canais, 8 operações da API, 277 testes, 3 canais testados no ERP |
| 11 | Fechamento: a integração é o produto |
