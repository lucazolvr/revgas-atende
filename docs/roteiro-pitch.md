# Roteiro do pitch do RevGás Atende

Roteiro para falar junto com os slides do pitch (10 slides, cerca de 5 minutos). Cada slide tem o tempo, a fala sugerida e os pontos que não podem faltar. No fim estão as respostas para as perguntas mais prováveis da banca: banco de dados, stack, integração com o Chatwoot e decisões de projeto.

A fala cabe em 5 minutos num ritmo de conversa (cerca de 130 palavras por minuto). Os detalhes técnicos ficam para as perguntas, para o pitch não estourar o tempo.

| Slide | Tema | Tempo | Quem fala |
|---|---|---|---|
| 1 | Capa | 0:00–0:15 | ___ |
| 2 | Problema | 0:15–0:45 | ___ |
| 3 | Proposta | 0:45–1:20 | ___ |
| 4 | Arquitetura | 1:20–2:05 | ___ |
| 5 | Fluxo do pedido | 2:05–2:40 | ___ |
| 6 | IA com limites | 2:40–3:15 | ___ |
| 7 | Demonstração | 3:15–3:55 | ___ |
| 8 | Resultados | 3:55–4:35 | ___ |
| 9 | Aprendizados | 4:35–4:55 | ___ |
| 10 | Contato | 4:55–5:00 | ___ |

## 1. Capa (0:00–0:15)

> Boa noite. Somos a equipe do RevGás Atende: Eduardo, João Vitor, Lucas e Luiza. Construímos um atendente virtual que recebe pedidos de gás pelo WhatsApp e registra a venda direto no sistema da revenda. O QR no canto leva ao bot: quem quiser pode testar enquanto a gente apresenta.

- O QR aparece no canto de todos os slides. Convidar a banca a testar logo no começo ganha tempo para a demo do slide 7.

## 2. Problema (0:15–0:45)

> Hoje o pedido de gás chega pelo WhatsApp. O atendente lê, pergunta o que falta, como endereço, pagamento e troco, e depois digita tudo de novo no ERP da RevGás. São dois sistemas para conferir e retrabalho sempre que o dado chega incompleto. A pergunta do projeto foi: e se o pedido já saísse pronto da própria conversa?

- Não citar números de perda ou de tempo de atendimento: o projeto não mediu isso na revenda.

## 3. Proposta (0:45–1:20)

> O RevGás Atende faz quatro coisas. Atende no WhatsApp, entendendo texto livre com IA ou guiando o cliente por menus numerados. Monta o pedido com produto e preço do catálogo, perguntando só o que falta. Registra a venda no ERP RevGás, mas só depois que o cliente confirma. E deixa a equipe no controle: emergência ou pedido de atendente vai para o Chatwoot já com um resumo. Com ou sem IA, o mesmo fluxo chega à venda.

- **Decisão:** o menu não é um plano B escondido. É um caminho completo, usado quando a IA está desligada para aquele número, demora ou falha.

## 4. Arquitetura (1:20–2:05)

> O cliente fala no WhatsApp. O WAHA faz a ponte do WhatsApp com o Chatwoot, onde ficam a caixa de entrada e os atendentes. A cada mensagem, o Chatwoot chama o nosso bot por webhook. O bot é um serviço em Node.js e TypeScript com uma máquina de estados. Ele responde, coloca nota e etiqueta e, quando precisa, transfere a conversa para um humano. Embaixo, o bot guarda a sessão no Redis, usa um modelo de linguagem para interpretar a mensagem e responder a FAQ, e cria a venda na API da RevGás. Um ponto importante: o bot só conversa com o Chatwoot. Quando a Evolution API, nosso primeiro conector, falhou em três versões seguidas, trocamos pelo WAHA sem mudar nenhuma linha do bot.

- **Setas do diagrama:**
  - "webhook": o Chatwoot avisa o bot de cada mensagem nova (Agent Bot).
  - "responde, nota, etiqueta, transfere": o bot age pela API do Chatwoot.
  - "aba Pedido" (tracejada): o painel do Chatwoot consulta o bot para mostrar o pedido daquela conversa.
- **LLM:** no teste foi o Gemini, pela cota gratuita. A IA fica atrás de uma interface no código, então pode ser trocada por qualquer LLM.
- Se perguntarem do banco de dados, ver [Perguntas da banca](#perguntas-da-banca).

## 5. Fluxo do pedido (2:05–2:40)

> O caminho do pedido tem seis passos. O cliente escreve, de uma vez ou aos poucos. O bot interpreta e pergunta só o que falta, às vezes só o nome. Mostra o resumo com preço e total do catálogo. Só depois do "1 - Confirmar" a venda é criada no ERP, e o cliente recebe o número do pedido na hora. Há dois desvios. Uma dúvida no meio do pedido, como "vocês entregam no domingo?", é respondida pela base de conhecimento, e o bot retoma de onde parou. E uma emergência, como cheiro de gás, recebe na hora as orientações de segurança e vai para a equipe como urgente.

- O bot também transfere quando o cliente pede um atendente, quando não entende duas vezes seguidas, quando o cliente pede para corrigir o pedido três vezes ou quando a API recusa a venda.
- O estado da conversa fica no Redis por 2 horas, então sobrevive a um reinício do bot.

## 6. IA com limites (2:40–3:15)

> A regra do projeto é: a IA interpreta, o código decide. O modelo classifica a intenção da mensagem, extrai produto, quantidade, endereço e pagamento num formato validado, e acha a resposta da FAQ com RAG híbrido, que junta busca por significado e por palavras-chave. Mas tudo que tem efeito real fica no código. Preço e produto vêm do catálogo, nunca da IA. A venda só existe depois da confirmação. Se a IA demora mais de 8 segundos ou cai, o menu assume. E, sem um trecho relevante na FAQ, o bot não inventa resposta.

- **Decisão (tool calling parcial):** a IA não escolhe chamar a API de vendas. Uma venda tem efeito real e não pode depender de um modelo.
- **Validação:** a saída do modelo passa por esquema (zod). O que vem fora do esquema é descartado e o bot pergunta pelo menu.

## 7. Demonstração (3:15–3:55)

> Isto é o bot no WhatsApp real, no ensaio de 22/11. À esquerda, o pedido inteiro numa mensagem: o bot deduziu o estado pela cidade e só perguntou o nome. Depois do "1", a venda foi criada no ambiente de teste do ERP. Ele também respondeu a dúvida sobre entrega no domingo e, no "tô sentindo cheiro de gás", deu as orientações de segurança e chamou a equipe. Os cinco cenários do roteiro deram o resultado esperado, inclusive a resposta do atendente pelo Chatwoot, que chegou ao WhatsApp no mesmo minuto.

- **Demo ao vivo:** só se sobrar tempo e o ambiente estiver no ar (checklist em [roteiro-demo.md](roteiro-demo.md)). Senão, os prints bastam.
- Depois da apresentação, cancelar as vendas de teste (`npm run cancelar-venda -- <id>`).

## 8. Resultados (3:55–4:35)

> Medimos o bot de várias formas. A IA acertou a intenção em 100% de 60 mensagens rotuladas e extraiu os dados com F1 de 97,2%. Num experimento pareado com 20 perfis de cliente, a IA reduziu a mediana de mensagens de 11 para 6, uma queda de 45%, sem nenhum pedido errado. Com pessoas reais, as oito conversas registradas terminaram em venda, com mediana de 2,2 minutos. No teste de usabilidade, dez participantes deram nota SUS média de 99, com a ressalva de que as notas ficaram no teto e a amostra é pequena. E o projeto tem 155 testes automatizados passando.

- **Estatística do −45%:** Wilcoxon pareado, p = 0,00014. A IA foi melhor em 19 de 20 perfis e empatou em 1. Nos 40 pedidos simulados (20 pelo menu e 20 com IA), todos foram concluídos e corretos.
- **SUS:** sempre falar da ressalva. Nove de dez participantes deram nota máxima, a amostra foi recrutada pela equipe, e isso indica efeito teto e viés de desejabilidade social.

## 9. Aprendizados (4:35–4:55)

> Três aprendizados. Isolar o canal valeu: trocamos o conector sem mexer no bot. Testar com o WhatsApp real revelou problemas que os testes unitários não pegariam, como o bot respondendo em grupos e dois computadores ligados no mesmo chip. E o SUS alto pede cautela. Para produção, os próximos passos são a API oficial do WhatsApp, um modelo de linguagem com API paga ou hospedado pela revenda, e um teste com clientes de fora da equipe.

## 10. Contato (4:55–5:00)

> Obrigado! O bot está no ar: apontem a câmera para o QR e façam um pedido de teste. Ficamos à disposição para perguntas.

## Perguntas da banca

### Qual é o banco de dados?

- **Postgres:** é só do Chatwoot (conversas, contatos, etiquetas). Usamos a imagem com pgvector porque o Chatwoot exige. O bot não lê nem grava nele.
- **Redis:** é compartilhado em bancos separados. O bot guarda ali a sessão de cada conversa (estado e pedido em andamento, expira em 2 horas) e o registro dos pedidos confirmados, que alimenta o painel e expira em 2 dias. O Chatwoot e o WAHA também usam o Redis para as suas filas.
- **ERP RevGás:** a venda fica no ERP, criada pela API (`POST /v1/sales`). Não temos acesso ao banco do ERP, só à API de vendas do ambiente de teste.
- **FAQ do RAG:** os embeddings ficam em memória, sem banco vetorial. São poucos trechos (seis temas), então um banco vetorial seria exagero. Os textos ficam em `config/faq/`.
- **Text-to-SQL:** não se aplica. A IA não consulta nenhum banco.

### Qual é a stack?

| Camada | Tecnologia |
|---|---|
| Bot | Node.js 22 + TypeScript, servidor HTTP Fastify |
| Validação | zod (saída da IA e configuração) |
| IA | Gemini pela biblioteca `@google/genai`: `gemini-3.1-flash-lite` para interpretar e `gemini-embedding-001` para os embeddings do RAG |
| RAG | Busca híbrida: cosseno nos embeddings + BM25 por palavras-chave, unidos por Reciprocal Rank Fusion |
| Estado | Redis (biblioteca ioredis) |
| Atendimento | Chatwoot 4 self-hosted (Rails + Postgres + Redis) |
| WhatsApp | WAHA Core, motor GOWS |
| Infra | Docker Compose: tudo sobe com um `docker compose up`, com portas só em 127.0.0.1 |
| Testes | vitest: 155 testes em 18 arquivos, cobertura de 63% de `src/` (conversa 94%, vendas 98%) |
| Avaliação | Scripts em `eval/`: intenção, extração, experimento pareado, RAG e métricas de uso |

### Como foi a integração com o Chatwoot?

- **Canal:** a caixa "WhatsApp RevGás" é um canal API do Chatwoot, ligado ao WhatsApp pelo app de integração do WAHA.
- **Agent Bot:** o bot é registrado como Agent Bot da caixa. O Chatwoot chama o webhook do bot a cada mensagem nova, com um token secreto no caminho.
- **Transferência:** enquanto o bot atende, a conversa fica "pendente". Na transferência, ela passa para "aberta", com nota-resumo, etiquetas (`urgente`, `vazamento`, `pedido-incompleto`, `verificar-venda`) e prioridade. A partir daí o bot fica calado.
- **Aba "Pedido RevGás":** é um Dashboard App, um recurso nativo do Chatwoot, dentro da conversa. Mostra o pedido daquela conversa, a venda no ERP e um botão para cancelar a venda de teste.
- **Menu "Pedidos de hoje":** é um item no menu lateral do Chatwoot que lista todos os pedidos confirmados no dia.
- **Configuração automática:** etiquetas, respostas prontas, atributos, horário de atendimento, a aba e a marca RevGás são criados por script (`chatwoot-config`) a cada `docker compose up`.
- **Segurança do painel:** exige um token, só pode ser aberto dentro do Chatwoot e só mostra vendas que o próprio bot registrou.
### Por que essas decisões?

| Decisão | Por quê |
|---|---|
| Node/TypeScript com código próprio, em vez de n8n (low-code) ou Python | Código testável e próprio, diferente do projeto de referência; o n8n seria difícil de testar e de validar no relatório |
| Chatwoot self-hosted | Atendimento humano pronto (caixa, etiquetas, transferência) e gratuito, sem o Chatwoot Cloud pago |
| WAHA no lugar da Evolution API | A Evolution falhou em três versões (2.3.7 não conectava aparelhos, 2.3.6 perdia mensagens `@lid`, 2.4 passou a exigir licença). O WAHA é gratuito, sem licença e respondeu em 0,2 a 1,4 s, contra travamentos de 21 a 69 s |
| Não usar a WhatsApp Cloud API agora | Exige conta comercial na Meta e endereço público; o projeto roda localmente. É o caminho para produção |
| Gemini na cota gratuita | Custo zero para o teste. Por privacidade, a IA só atende quem foi avisado (`NUMEROS_IA`); na demo e no SUS, com termo de consentimento |
| Preço e produto só do catálogo | Anti-objetivo do projeto: a IA nunca pode inventar preço ou produto |
| Venda só após "1 - Confirmar" e sem duplicidade | Cada conversa guarda o id da venda; uma segunda confirmação não cria outra. Em timeout da API, o bot não repete às cegas: transfere com a etiqueta `verificar-venda` |
| Cliente de demonstração no ERP | A chave da API não acessa `/customers`; o nome e o telefone reais vão no campo de observação da venda |
| `broadcast: NONE` nas vendas de teste | A venda de teste não notifica entregadores |
| Bot ignora grupos | No teste real, o bot respondia dentro de grupos; desde o PR #19 só atende no privado |

### E a privacidade e a segurança?

- Segredos (chaves da RevGás, do Gemini, do Chatwoot e do WAHA) ficam só no `.env`, fora do repositório.
- O log de métricas não grava texto das mensagens, nome, telefone nem endereço: só eventos, estados e tempos.
- Todas as portas ficam em 127.0.0.1, e o webhook só é acessível pela rede interna do Docker, com token no caminho.
- O WAHA é um conector não oficial e o número pode ser bloqueado, por isso usamos um chip separado.

### O que falta para produção?

- WhatsApp Cloud API oficial.
- LLM com API paga ou hospedado pela revenda (latência estável e dados protegidos).
- Acesso ao cadastro de clientes do ERP, em vez do cliente de demonstração.
- Hospedagem em servidor, em vez de um notebook.
- Teste com clientes de fora da equipe, incluindo correção de dados e troco.
