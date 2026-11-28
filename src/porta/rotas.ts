/**
 * API de pedidos `/api/v1`: a porta RevGás para canais que não são chat (a página /pedir, landing
 * pages, sistemas de parceiros). Sem banco: cada rota chama a porta, que fala direto com a RevGás.
 *
 * Quem chama:
 * - com `Authorization: Bearer <chave>` de PORTA_CANAIS: um sistema parceiro, de servidor para
 *   servidor (a chave nunca vai para o navegador). Canal "API (<nome>)".
 * - sem chave: a página /pedir, servida por este mesmo sistema. Um navegador de outro site é barrado
 *   pelo Origin; robôs, pelos limites por IP e por telefone. Canal "Página de pedidos".
 * Preço, total e disponibilidade nunca vêm do corpo: sempre do catálogo e do ERP.
 */
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Produto } from '../vendas/catalogo.js';
import { UFS } from '../vendas/pedido.js';
import type { Porta } from './porta.js';

export type DepsApiPedidos = {
  porta: Porta;
  catalogo: Produto[];
  /** chave → nome do canal (ver lerCanais). */
  canais: Map<string, string>;
  /** Relógio dos limites (testes). */
  agora?: () => number;
};

const CHAVE_MINIMA = 24;

/** "loja-x:<chave>,site:<chave>" → chave → nome. Ignora chave curta ou nome com caracteres estranhos. */
export function lerCanais(texto: string): Map<string, string> {
  const canais = new Map<string, string>();
  for (const parte of texto.split(',')) {
    const [nome, chave] = parte.split(':').map((s) => s?.trim() ?? '');
    if (nome && chave && /^[a-z0-9-]{1,30}$/i.test(nome) && chave.length >= CHAVE_MINIMA) canais.set(chave, nome);
  }
  return canais;
}

/** 10 ou 11 dígitos (DDD + número) ganham o 55; 12 ou 13 já com 55 passam. Outro formato = ''. */
export function telefoneCompleto(texto: string): string {
  const d = texto.replace(/\D/g, '');
  const com55 = d.length === 10 || d.length === 11 ? `55${d}` : d;
  return /^55\d{10,11}$/.test(com55) ? com55 : '';
}

const texto = (min: number, max: number) => z.string().trim().min(min).max(max);
const esquemaPedido = z.object({
  cliente: z.object({
    nome: texto(2, 80),
    telefone: z.string().transform(telefoneCompleto).refine((t) => t !== '', 'telefone com DDD'),
  }),
  endereco: z.object({
    logradouro: texto(2, 120),
    numero: texto(1, 20),
    bairro: texto(2, 120),
    cidade: texto(2, 120),
    uf: z.string().trim().toUpperCase().refine((u) => UFS.includes(u), 'sigla do estado'),
    complemento: texto(0, 255).optional(),
    referencia: texto(0, 255).optional(),
  }),
  itens: z.array(z.object({ codigo: texto(1, 20), quantidade: z.number().int().min(1).max(20) })).min(1).max(10),
  pagamento: z.enum(['PIX', 'MONEY', 'CARTAO_DE_DEBITO', 'CARTAO_DE_CREDITO']),
  trocoParaCentavos: z.number().int().positive().max(1_000_000).optional(),
});

/** Até `maximo` usos por chave na janela. Memória limitada: zera se passar de 10 mil chaves. */
function limitador(maximo: number, janelaMs: number, agora: () => number) {
  const usos = new Map<string, number[]>();
  return (chave: string): boolean => {
    const t = agora();
    const recentes = (usos.get(chave) ?? []).filter((x) => t - x < janelaMs);
    if (usos.size > 10_000) usos.clear();
    if (recentes.length >= maximo) {
      usos.set(chave, recentes);
      return false;
    }
    usos.set(chave, [...recentes, t]);
    return true;
  };
}

const RECUSA_STATUS = { produto_desconhecido: 400, pedido_incompleto: 400, sem_estoque: 409, revenda_fechada: 409 } as const;
const ERP_FORA = { erro: 'erp_sem_resposta' };

function mesmaChave(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Página /pedir: só recursos deste sistema; não pode ser emoldurada por outro site. */
const CSP_PAGINA = [
  "default-src 'none'",
  "script-src 'self'",
  "style-src 'self'",
  "connect-src 'self'",
  "img-src 'self' data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

const ler = (nome: string) => readFileSync(new URL(`./publico/${nome}`, import.meta.url), 'utf8');

export function registrarApiPedidos(app: FastifyInstance, deps: DepsApiPedidos) {
  const agora = deps.agora ?? Date.now;
  for (const [rota, arquivo, tipo] of [
    ['/pedir', 'pedir.html', 'text/html; charset=utf-8'],
    ['/pedir/pedir.css', 'pedir.css', 'text/css; charset=utf-8'],
    ['/pedir/pedir.js', 'pedir.js', 'text/javascript; charset=utf-8'],
  ] as const) {
    const conteudo = ler(arquivo);
    app.get(rota, async (_req, reply) =>
      reply.header('content-security-policy', CSP_PAGINA).header('referrer-policy', 'no-referrer').header('x-content-type-options', 'nosniff').type(tipo).send(conteudo),
    );
  }
  const pedidosPorIp = limitador(3, 10 * 60_000, agora);
  const pedidosPorTelefone = limitador(3, 10 * 60_000, agora);
  const consultasPorIp = limitador(60, 60_000, agora);

  /** Canal de quem chama; null = já respondeu 401/403. */
  function canalDe(req: FastifyRequest, reply: FastifyReply): { canal: string; parceiro: boolean } | null {
    const [tipo, chave] = (req.headers.authorization ?? '').split(' ');
    if (req.headers.authorization) {
      const nome = tipo === 'Bearer' && chave ? [...deps.canais].find(([k]) => mesmaChave(k, chave))?.[1] : undefined;
      if (nome) return { canal: `API (${nome})`, parceiro: true };
      void reply.code(401).send({ erro: 'chave_invalida' });
      return null;
    }
    const origem = req.headers.origin;
    if (origem && origem !== `${req.protocol}://${req.headers.host}`) {
      void reply.code(403).send({ erro: 'origem_nao_permitida' });
      return null;
    }
    return { canal: 'Página de pedidos', parceiro: false };
  }

  app.get('/api/v1/catalogo', async (req, reply) => {
    if (!consultasPorIp(req.ip)) return reply.code(429).send({ erro: 'muitas_requisicoes' });
    const c = await deps.porta.catalogo();
    return {
      aberta: c.aberta,
      produtos: c.produtos.map((p) => ({ codigo: p.codigo, nome: p.nome, precoCentavos: p.precoCentavos, disponivel: p.disponivel })),
      pagamentos: c.pagamentos,
    };
  });

  app.post('/api/v1/pedidos', async (req, reply) => {
    const quem = canalDe(req, reply);
    if (!quem) return reply;
    const lido = esquemaPedido.safeParse(req.body);
    if (!lido.success) {
      const problema = lido.error.issues[0]!;
      return reply.code(400).send({ erro: 'dados_invalidos', campo: problema.path.join('.') });
    }
    const p = lido.data;
    // Parceiros com chave são servidores identificados; o limite protege a página aberta de robôs.
    if (!quem.parceiro && (!pedidosPorIp(req.ip) || !pedidosPorTelefone(p.cliente.telefone))) {
      return reply.code(429).send({ erro: 'muitos_pedidos', mensagem: 'Aguarde alguns minutos para fazer outro pedido.' });
    }
    const r = await deps.porta.criarPedido({ ...p, canal: quem.canal });
    if (r.tipo === 'recusado') return reply.code(RECUSA_STATUS[r.motivo]).send({ erro: r.motivo, ...(r.codigo && { codigo: r.codigo }) });
    if (r.tipo === 'ok') {
      const totalCentavos = p.itens.reduce((s, i) => s + (deps.catalogo.find((x) => x.codigo === i.codigo)?.precoCentavos ?? 0) * i.quantidade, 0);
      return reply.code(201).send({ venda: r.id, totalCentavos });
    }
    if (r.tipo === 'invalida') return reply.code(400).send({ erro: 'recusado_pelo_erp' });
    // Sem resposta, a venda PODE ter sido criada: quem chamou confere antes de repetir.
    return reply.code(503).send({ ...ERP_FORA, mensagem: 'O sistema da revenda não respondeu. Confira antes de pedir de novo.' });
  });

  /** Id da URL e telefone (consulta ou corpo): null = já respondeu 4xx. */
  function idETelefone(req: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply, telefone: unknown) {
    if (!consultasPorIp(req.ip)) {
      void reply.code(429).send({ erro: 'muitas_requisicoes' });
      return null;
    }
    const id = Number(req.params.id);
    const fone = typeof telefone === 'string' ? telefoneCompleto(telefone) : '';
    if (!/^\d{1,12}$/.test(req.params.id) || !Number.isSafeInteger(id) || id <= 0 || !fone) {
      void reply.code(400).send({ erro: 'dados_invalidos' });
      return null;
    }
    return { id, fone };
  }

  app.get<{ Params: { id: string }; Querystring: { telefone?: string } }>('/api/v1/pedidos/:id', async (req, reply) => {
    const lido = idETelefone(req, reply, req.query.telefone);
    if (!lido) return reply;
    try {
      const h = await deps.porta.pedido(lido.id, lido.fone);
      if (!h) return reply.code(404).send({ erro: 'pedido_nao_encontrado' });
      return {
        id: h.id, status: h.status, data: h.data, totalCentavos: Math.round(h.total * 100),
        itens: h.itens, pagamento: h.pagamento, endereco: h.endereco, canal: h.canal, logs: h.logs,
      };
    } catch {
      return reply.code(503).send(ERP_FORA);
    }
  });

  app.post<{ Params: { id: string }; Body: { telefone?: unknown } }>('/api/v1/pedidos/:id/cancelar', async (req, reply) => {
    const lido = idETelefone(req, reply, req.body?.telefone);
    if (!lido) return reply;
    const r = await deps.porta.cancelar(lido.id, lido.fone);
    if (r === 'ok') return { status: 'CANCEL' };
    if (r === 'ja_cancelada') return reply.code(409).send({ erro: 'ja_cancelado' });
    if (r === 'nao_encontrado') return reply.code(404).send({ erro: 'pedido_nao_encontrado' });
    return reply.code(503).send(ERP_FORA); // sem confirmação da API, nunca "cancelado"
  });
}
