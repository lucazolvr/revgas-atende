# RevGás Atende v3 — Porta RevGás: Plano de Implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Uma porta única para a API da RevGás, usada pelo bot (qualquer caixa do Chatwoot) e por uma API de pedidos (página de pedidos própria, landing pages, outros sistemas), com cliente real no ERP e o canal de origem em cada venda.

**Architecture:**
- `src/porta/porta.ts` junta o que já existe em `src/vendas/` (catálogo, estoque, situação, criar, consultar e cancelar) e o cadastro de clientes novo, numa interface só e sem banco.
- O bot chama a porta para registrar e reconhecer clientes.
- As rotas `/api/v1` (Fastify, no mesmo servidor) chamam a porta para os canais que não são chat.
- A página `/pedir` é HTML e JS nossos e usa essas rotas.

**Tech Stack:** Node 22, TypeScript (ESM), Fastify 5, vitest. Sem dependência nova. O limite de requisições é feito à mão, num `Map` em memória.

**Spec:** `docs/superpowers/specs/2026-11-28-porta-revgas-design.md`

## Equipe e ordem

| Bloco | Tarefas | Responsável | Depende de |
|---|---|---|---|
| Chave nova e validações no ERP | 0 | **Lucas** | — (primeiro) |
| Clientes reais e porta | 1, 2 | **Lucas** | 0 |
| Canal no chat e API de pedidos | 3, 4 | **João Vitor** | 2 (interfaces abaixo; dá para começar com a `ApiRevGasFalsa`) |
| Página de pedidos `/pedir` | 5 | **Eduardo** | contrato JSON da Tarefa 4 (dá para começar com dados de exemplo) |
| Guia do integrador, Metabase por canal, roteiro e relatório | 6 | **Luiza** | 3 e 4 para o roteiro final |

Uma branch e um PR por tarefa, sempre com `Closes #N`, e o Lucas revisa. Quem partir da branch de outra tarefa avisa no PR qual mergear antes.

## Global Constraints

- **Sem banco de pedidos.** Nenhum pedido, cliente, nome, telefone ou endereço é guardado por nós. O Redis guarda só o estado da conversa (2 h) e o Postgres, que é opcional, só o registro das requisições.
- **Toda chamada à RevGás passa por `ApiRevGasHttp`:** fila única de 1 req/s, criar venda com prioridade, `aoChamar` registrando cada chamada.
- **Preço e código só do `config/catalogo.json`.** Estoque, situação e clientes vêm da API. Nada disso vem do navegador ou do canal.
- **Toda venda mantém a observação** `Pedido via WhatsApp (RevGás Atende). Cliente: <nome> <telefone>.`, com o texto "via WhatsApp" trocado pelo canal (`via Página de pedidos`, `via Instagram`…). Depois vem `Conversa N.` (quando é chat) e `Canal: <canal>.`. A marca `RevGás Atende` e o trecho `Cliente: <nome> <telefone>.` não mudam, porque o painel e o "meus pedidos" dependem deles.
- **Telefone:** sempre só dígitos com 55. A comparação usa `chaveTelefone`, com e sem o 9.
- **"Cancelado" só depois de 200 ou 204 da API.** Consulta e cancelamento externos só com o telefone da venda.
- **Chaves de canal** comparadas com `timingSafeEqual`. Nunca em log nem em resposta.
- **Textos ao cliente** em pt-BR, curtos, em `src/conversa/mensagens.ts` (bot) ou na própria página (`/pedir`).
- `npx tsc --noEmit -p .` e `npx vitest run` passando em todo PR.

## Review Focus

1. `POST /customers` falha (403, 422 ou ERP fora do ar) → a venda sai no cliente de demonstração, como na v2. Nunca fica sem venda. Teste na Tarefa 2.
2. O mesmo telefone pedindo duas vezes seguidas pela página → o segundo pedido acha o cliente criado no primeiro e **não cria um cliente duplicado**. Teste na Tarefa 2.
3. A página manda preço, total ou produto fora do catálogo → o servidor ignora o preço e recusa o código desconhecido (400). Teste na Tarefa 4.
4. Rajada de pedidos pela página (robô) → 429 a partir do 4º pedido em 10 min do mesmo IP ou telefone, sem chamar a RevGás. Teste na Tarefa 4.
5. Cliente do Instagram (sem telefone) chega ao resumo → o bot pede o telefone antes e não registra a venda sem ele. Teste na Tarefa 3.

---

### Task 0: Chave nova e validação no ERP de teste (Lucas)

- [ ] **Step 1:** Trocar `REVGAS_API_KEY` no `.env` pela chave nova. Nunca em commit, chat ou issue.
- [ ] **Step 2:** Sonda que **grava no ERP de teste**. Combinar antes, e cancelar ou limpar depois.
  - `POST /customers` com o mínimo (nome, telefone, endereço): anotar o corpo aceito, os campos obrigatórios e o formato da resposta (`{ id }` ou `{ data: { id } }`).
  - Uma venda com `channel` igual a `INSTAGRAM`, `WEBSITE` e outros valores plausíveis: anotar quais a API aceita. Cancelar as vendas criadas.
- [ ] **Step 3:** Anotar os resultados na issue da Tarefa 0 e atualizar a §2 dos requisitos. As tarefas 1 e 3 usam esses dados.

### Task 1: Clientes reais no cliente da API (Lucas)

**Files:** Modify `src/vendas/api-revgas.ts` · Test `tests/vendas/api-revgas.test.ts`

**Interfaces (Produces), em `src/vendas/api-revgas.ts`:**

```ts
export type ClienteErp = { id: number; nome: string; telefone: string; endereco: Partial<Endereco> };
export interface ClientesErp {
  /** Primeiro cliente cujo telefone bate (com e sem o 9). null = não achou. */
  clientePorTelefone(telefone: string): Promise<ClienteErp | null>;
  /** Cria no ERP e devolve o id novo. Lança erro se a API recusar. */
  criarCliente(c: { nome: string; telefone: string; endereco: Endereco }): Promise<ClienteErp>;
}
```

- `ApiRevGasHttp` implementa as duas pela fila de `consulta`, com `GET /customers?phone=<dígitos>`, tentando primeiro o número como veio e depois a outra variante do 9, e com `POST /customers` no corpo descoberto na Tarefa 0.
- `ApiRevGasFalsa` implementa as duas em memória, com o campo público `clientes: ClienteErp[]`.

- [ ] **Step 1: Testes que falham:**
  - acha o cliente pelo telefone com e sem o 9 (fetch falso responde só a uma das variantes);
  - `null` quando as duas vêm vazias;
  - `criarCliente` lê o id da resposta nos dois formatos;
  - `criarCliente` com 422 lança erro.
- [ ] **Step 2:** FAIL → implementar → PASS → commit `feat(vendas): clientes reais no ERP (buscar por telefone e criar)`.

### Task 2: A porta (Lucas)

**Files:** Create `src/porta/porta.ts`, `tests/porta/porta.test.ts` · Modify `src/vendas/pedido.ts`, `src/index.ts`, `src/servidor.ts`

**Interfaces (Produces), em `src/porta/porta.ts`:**

```ts
export type ItemPedido = { codigo: string; quantidade: number };
export type PedidoPorta = {
  canal: string;                 // 'WhatsApp' | 'Instagram' | 'Página de pedidos' | 'API (loja-x)' …
  cliente: { nome: string; telefone: string };
  endereco: Endereco;
  itens: ItemPedido[];
  pagamento: FormaPagamento;
  trocoParaCentavos?: number;
  conversaId?: number;
};
export type ProdutoPorta = Produto & { disponivel: number | null }; // null = estoque desconhecido
export type CatalogoPorta = { aberta: boolean; produtos: ProdutoPorta[]; pagamentos: typeof FORMAS_PAGAMENTO };
export type ErroPorta = 'produto_desconhecido' | 'sem_estoque' | 'revenda_fechada' | 'pedido_incompleto';

export function criarPorta(deps: {
  api: ApiRevGas & ConsultaVendas & BuscaCliente & ConsultaErp & ClientesErp;
  catalogo: Produto[];
  ids: { clienteDemoId: number; estabelecimentoId: number };
}): {
  catalogo(): Promise<CatalogoPorta>;
  /** Valida (catálogo, estoque, aberta), resolve o cliente e cria a venda. */
  criarPedido(p: PedidoPorta): Promise<ResultadoRegistro | { tipo: 'recusado'; motivo: ErroPorta }>;
  /** Cliente que volta (bot e página): nome e endereço do cadastro no ERP. */
  clienteAnterior(telefone: string): Promise<Pick<Pedido, 'nome' | 'endereco'> | null>;
  /** Venda do bot com esse telefone; null = não existe ou é de outro telefone. */
  pedido(id: number, telefone: string): Promise<HistoricoVenda | null>;
  cancelar(id: number, telefone: string): Promise<'ok' | 'ja_cancelada' | 'nao_encontrado' | 'falha'>;
};
```

**Decisões:**
- `corpoDaVenda` passa a montar `products` a partir de `itens` (vários produtos). Recebe `customer_id` e `canal`, e a observação segue as Global Constraints. O `Pedido` do chat vira `itens: [{ codigo: produto, quantidade }]` no servidor.
- **Cliente:** `clientePorTelefone` → se `null`, `criarCliente` → se lançar erro, `ids.clienteDemoId`. Sem erro no cadastro, a venda sempre sai.
- `pedido` e `cancelar` usam `historico` e conferem o telefone pela observação (`clienteDaVenda`).
- No `index.ts`, `registrar` e `clienteAnterior` do servidor passam a chamar a porta. O canal do chat vem da Tarefa 3; até lá, `'WhatsApp'`.
- **Canal visível (RF2):**
  - `VendaResumo` ganha `canal: string | null`, lido de `Canal: X.` na observação (`null` nas vendas antigas). A ficha e as comandas do painel mostram o canal.
  - O evento `venda` registra o canal em `motivo` (`registrarEvento({ tipo: 'venda', resultado, motivo: canal })`). A Tarefa 6 usa isso no Metabase.

- [ ] **Step 1: Testes que falham** (`porta.test.ts`, com `ApiRevGasFalsa`):
  - cliente existente → venda com o `customer_id` dele;
  - cliente novo → criado e usado;
  - `criarCliente` lança erro → venda com `clienteDemoId` e observação completa (Review Focus 1);
  - dois pedidos do mesmo telefone → 1 cliente só (Review Focus 2);
  - código fora do catálogo → `produto_desconhecido`;
  - quantidade acima do estoque → `sem_estoque`;
  - revenda fechada → `revenda_fechada`;
  - `pedido(id, outroTelefone)` → `null`;
  - `cancelar` com outro telefone → `nao_encontrado`, sem chamar `cancelarVenda`;
  - observação com `Canal: Página de pedidos.`;
  - `VendaResumo.canal` lido da observação, e `null` numa venda antiga.
- [ ] **Step 2:** FAIL → implementar → PASS. Os testes do servidor e do painel continuam verdes.
- [ ] **Step 3:** Commit `feat(porta): porta única para a API RevGás, com cliente real`.

### Task 3: Bot em qualquer caixa do Chatwoot (João Vitor)

**Files:** Modify `src/canal/chatwoot.ts`, `src/conversa/motor.ts`, `src/conversa/mensagens.ts`, `src/servidor.ts` · Tests `tests/canal/chatwoot.test.ts`, `tests/conversa/motor.test.ts`, `tests/servidor.test.ts`

**Interfaces:**
- `MensagemRecebida` ganha `canal: string`, vindo de `conversation.channel`. Confirmar o valor real do webhook com uma caixa "Website" criada no Chatwoot local.
  - Mapa: `Channel::Api` (WAHA) → `WhatsApp`, `Channel::Instagram` → `Instagram`, `Channel::FacebookPage` → `Messenger`, `Channel::Telegram` → `Telegram`, `Channel::WebWidget` → `Chat do site`.
  - Valor desconhecido → o próprio texto.
- `Estado` ganha `'TELEFONE'`. `Pedido.telefone` pode chegar vazio.
- `proximoEstado` pergunta o telefone antes do `RESUMO` quando `!chaveTelefone(p.telefone)`.
- `M.PERGUNTA_TELEFONE = 'Qual o seu telefone com DDD? (só números)'`. Aceita 10 ou 11 dígitos e põe o 55 na frente.
- O servidor passa `canal` e `conversaId` para a porta. "Meus pedidos" usa o telefone da sessão quando o da mensagem vier vazio.

- [ ] **Step 1: Testes que falham:**
  - webhook do WebWidget sem telefone → `canal: 'Chat do site'`, `telefone: ''`;
  - pedido completo sem telefone → pergunta o telefone antes do resumo, e "86 99999-0000" é aceito (Review Focus 5);
  - "123" → pede de novo;
  - a venda pelo servidor sai com `Canal: Chat do site.`;
  - fluxo do WhatsApp inalterado: os testes antigos continuam verdes.
- [ ] **Step 2:** FAIL → implementar → PASS.
- [ ] **Step 3:** Conferir no Chatwoot local: criar a caixa "Website", ligar o Agent Bot e fazer um pedido pelo widget.
- [ ] **Step 4:** Commit `feat(canal): bot em qualquer caixa do Chatwoot, pedindo o telefone quando falta`.

### Task 4: API de pedidos `/api/v1` (João Vitor)

**Files:** Create `src/porta/rotas.ts`, `tests/porta/rotas.test.ts` · Modify `src/config.ts`, `src/index.ts`, `.env.example`

**Contrato** (é o que a página da Tarefa 5 usa; valores em centavos e datas ISO):

```
GET  /api/v1/catalogo
  → 200 { aberta, produtos: [{ codigo, nome, precoCentavos, disponivel }], pagamentos: [{ codigo, rotulo }] }
POST /api/v1/pedidos
  { cliente: { nome, telefone }, endereco: { logradouro, numero, bairro, cidade, uf, complemento?, referencia? },
    itens: [{ codigo, quantidade }], pagamento, trocoParaCentavos? }
  → 201 { venda: number, totalCentavos }
  → 400 { erro, campo? } · 409 { erro: 'sem_estoque' | 'revenda_fechada', codigo? } · 429 { erro } · 503 { erro }
GET  /api/v1/pedidos/:id?telefone=  → 200 { id, status, data, totalCentavos, itens, logs } · 404
POST /api/v1/pedidos/:id/cancelar   { telefone } → 200 { status: 'CANCEL' } · 404 · 409 (já cancelada) · 503
GET  /api/v1/clientes?telefone=     → 200 { nome, endereco } · 404   (sugerir o endereço na página)
```

**Regras:**
- **Quem chama:**
  - com `Authorization: Bearer <chave>` de `PORTA_CANAIS` (`loja-x:<chave>,…`), o canal é `API (loja-x)`;
  - sem chave, só da mesma origem (`/pedir`), e o canal é `Página de pedidos`;
  - chave errada → 401.
- **CORS** desligado, ou seja, só a mesma origem.
- **Limite:** criar pedido aceita 3 por IP e 3 por telefone a cada 10 min (`Map` em memória, limpo junto com o resto). Consultas aceitam 60 por minuto por IP.
- **Validação com `zod`** (já é dependência): nome com 2 a 80 caracteres, telefone com 10 a 13 dígitos, quantidade de 1 a 20, até 10 itens e endereço completo. O preço nunca é lido do corpo.

- [ ] **Step 1: Testes que falham:**
  - catálogo com `disponivel` e `aberta`;
  - pedido válido → 201 e venda na `ApiRevGasFalsa` com `Canal: Página de pedidos.`;
  - corpo com `precoCentavos: 1` → ignorado (o total vem do catálogo);
  - código desconhecido → 400 (Review Focus 3);
  - 4º pedido do mesmo IP em 10 min → 429, sem venda nova (Review Focus 4);
  - chave de canal válida → `Canal: API (loja-x).`; chave errada → 401;
  - consulta e cancelamento com outro telefone → 404;
  - ERP fora do ar → 503.
- [ ] **Step 2:** FAIL → implementar → PASS → commit `feat(porta): API de pedidos para canais que não são chat`.

### Task 5: Página de pedidos `/pedir` (Eduardo)

**Files:**
- Create `src/porta/publico/pedir.html`, `pedir.js` e `pedir.css`, servidos pela Tarefa 4, com a mesma CSP restrita do painel, mas sem o `frame-ancestors` do Chatwoot.
- Modify `src/porta/rotas.ts` (servir os arquivos) e `tests/porta/rotas.test.ts` (as páginas respondem 200 com CSP).

**Telas** (uma página só, em passos): catálogo e carrinho → dados (nome, telefone, endereço) → pagamento → resumo e "Confirmar pedido" → confirmação com o número da venda e "Acompanhar pedido".

**Regras:**
- Usa só o contrato da Tarefa 4. Até ela existir, um `dados-exemplo.json` local serve de stand-in e é apagado no PR final.
- Textos do cliente sempre com `textContent`.
- Pensada para celular primeiro, com foco visível e rótulos em todos os campos.
- Erros da API viram mensagens claras no passo certo: sem estoque volta ao carrinho, endereço incompleto volta aos dados, 429 pede para esperar.
- Ao digitar o telefone, oferecer "Usar o endereço cadastrado?" (`GET /api/v1/clientes`) e só preencher se o cliente aceitar.
- Visual: seguir o painel (`src/painel/publico/painel.css`: tokens de cor, temas claro e escuro, fontes do sistema), com o laranja RevGás.

- [ ] **Step 1:** Montar a página com os dados de exemplo e conferir no navegador, no celular e no desktop, nos temas claro e escuro.
- [ ] **Step 2:** Ligar à API real da Tarefa 4 e fazer um pedido de ponta a ponta no ERP de teste. Cancelar a venda depois.
- [ ] **Step 3:** Commit `feat(porta): página de pedidos /pedir`.

### Task 6: Guia do integrador, Metabase por canal, roteiro e relatório (Luiza)

**Files:** Create `docs/integracao.md` · Modify `docs/metabase.md`, `docs/roteiro-demo.md`, `docs/relatorio/README.md`, `.env.example` (incluindo a linha `METABASE_API_KEY=`, pendente da #40)

- [ ] **Step 1:** `docs/integracao.md` com o conteúdo da RF6 dos requisitos: Chatwoot por canal, com o que a Meta exige; botão ou link para `/pedir`; exemplos de `curl` da API com chave de canal; o que é preciso para publicar.
- [ ] **Step 2:** Metabase: pergunta "Vendas por canal" (`revgas.eventos` com `tipo = 'venda' and resultado = 'ok'`, agrupado por `motivo`, que é o canal vindo da Tarefa 2). SQL em `docs/metabase.md`.
- [ ] **Step 3:** Roteiro v3 com os 5 critérios de aceite dos requisitos (§6), e no relatório a seção "v3: porta única para a RevGás".
- [ ] **Step 4:** Ensaio completo, registrado no roteiro, e commit `docs: guia do integrador, Metabase por canal e roteiro da v3`.
