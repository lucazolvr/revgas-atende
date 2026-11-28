/**
 * Porta RevGás: o único caminho de qualquer canal (bot em qualquer caixa do Chatwoot, API de
 * pedidos, página /pedir) até a API da RevGás. Não guarda nada: valida pelo catálogo e pelo ERP,
 * resolve o cliente real no ERP e cria, consulta ou cancela a venda direto na API.
 */
import { chaveTelefone } from '../config.js';
import { registrarEvento } from '../metricas.js';
import type { ApiRevGas, BuscaCliente, ClientesErp, ConsultaErp, ConsultaVendas, HistoricoVenda } from '../vendas/api-revgas.js';
import { estoqueDoCatalogo, FORMAS_PAGAMENTO, type FormaPagamento, type Produto } from '../vendas/catalogo.js';
import { CAMPOS_ENDERECO, montarCorpo, type Endereco, type Pedido } from '../vendas/pedido.js';
import { registrarVenda, type ResultadoRegistro } from '../vendas/registrar.js';

export type ItemPedido = { codigo: string; quantidade: number };
export type PedidoPorta = {
  /** "WhatsApp", "Instagram", "Chat do site", "Página de pedidos", "API (loja-x)"… */
  canal: string;
  cliente: { nome: string; telefone: string };
  endereco: Partial<Endereco>;
  itens: ItemPedido[];
  pagamento: FormaPagamento;
  trocoParaCentavos?: number;
  conversaId?: number;
};
/** `disponivel`: estoque no ERP (inativo = 0); null = o ERP não informou, sem limite. */
export type ProdutoPorta = Produto & { disponivel: number | null };
export type CatalogoPorta = { aberta: boolean; produtos: ProdutoPorta[]; pagamentos: typeof FORMAS_PAGAMENTO };
export type ErroPorta = 'produto_desconhecido' | 'sem_estoque' | 'revenda_fechada' | 'pedido_incompleto';
export type Recusado = { tipo: 'recusado'; motivo: ErroPorta; codigo?: string };

export type DepsPorta = {
  api: ApiRevGas & Pick<ConsultaVendas, 'historico' | 'cancelarVenda'> & Pick<BuscaCliente, 'ultimoCliente'> & ConsultaErp & ClientesErp;
  catalogo: Produto[];
  ids: { clienteDemoId: number; estabelecimentoId: number };
};

export function criarPorta(deps: DepsPorta) {
  const { api, catalogo } = deps;

  /** Estoque e situação são melhor esforço: sem resposta, quem decide é o ERP ao criar a venda. */
  const estoque = () => api.produtos().then((p) => estoqueDoCatalogo(catalogo, p)).catch(() => ({}) as Record<string, number | null>);
  const aberta = () => api.situacao().then((s) => s.aceitaPedido).catch(() => true);

  /** Cliente real no ERP (achado pelo telefone ou criado); se o cadastro falhar, o de demonstração. */
  async function idDoCliente(p: PedidoPorta): Promise<number> {
    try {
      const achado = await api.clientePorTelefone(p.cliente.telefone);
      if (achado) return achado.id;
      return (await api.criarCliente({ nome: p.cliente.nome, telefone: p.cliente.telefone, endereco: p.endereco as Endereco })).id;
    } catch {
      return deps.ids.clienteDemoId; // nunca deixa de vender por causa do cadastro
    }
  }

  async function validar(p: PedidoPorta): Promise<Recusado | null> {
    const recusa = (motivo: ErroPorta, codigo?: string): Recusado => ({ tipo: 'recusado', motivo, ...(codigo && { codigo }) });
    const telefone = p.cliente.telefone.replace(/\D/g, '');
    if (!p.itens.length || !p.cliente.nome.trim() || telefone.length < 12 || CAMPOS_ENDERECO.some((c) => !p.endereco[c]?.trim())) {
      return recusa('pedido_incompleto');
    }
    if (p.itens.some((i) => !Number.isInteger(i.quantidade) || i.quantidade < 1)) return recusa('pedido_incompleto');
    const desconhecido = p.itens.find((i) => !catalogo.some((x) => x.codigo === i.codigo));
    if (desconhecido) return recusa('produto_desconhecido', desconhecido.codigo);
    if (!(await aberta())) return recusa('revenda_fechada');
    const disponivel = await estoque();
    const pedidoPor = new Map<string, number>();
    for (const i of p.itens) pedidoPor.set(i.codigo, (pedidoPor.get(i.codigo) ?? 0) + i.quantidade);
    for (const [codigo, qtd] of pedidoPor) {
      const d = disponivel[codigo];
      if (d != null && qtd > d) return recusa('sem_estoque', codigo);
    }
    return null;
  }

  async function pedido(id: number, telefone: string): Promise<HistoricoVenda | null> {
    const h = await api.historico(id);
    return h?.telefone && chaveTelefone(h.telefone) === chaveTelefone(telefone) ? h : null;
  }

  return {
    async catalogo(): Promise<CatalogoPorta> {
      const [estaAberta, disponivel] = [await aberta(), await estoque()];
      return {
        aberta: estaAberta,
        produtos: catalogo.map((p) => ({ ...p, disponivel: disponivel[p.codigo] ?? null })),
        pagamentos: FORMAS_PAGAMENTO,
      };
    },

    /** Valida (catálogo, estoque, revenda aberta), resolve o cliente e cria a venda. */
    async criarPedido(p: PedidoPorta): Promise<ResultadoRegistro | Recusado> {
      const recusa = await validar(p);
      if (recusa) return recusa;
      const clienteId = await idDoCliente(p);
      const corpo = montarCorpo(
        {
          nome: p.cliente.nome.trim(),
          telefone: p.cliente.telefone.replace(/\D/g, ''),
          endereco: p.endereco,
          itens: p.itens,
          pagamento: p.pagamento,
          trocoParaCentavos: p.trocoParaCentavos,
          canal: p.canal,
          conversaId: p.conversaId,
        },
        catalogo,
        { clienteId, estabelecimentoId: deps.ids.estabelecimentoId },
      );
      const r = await registrarVenda(api, corpo);
      registrarEvento({ conversaId: p.conversaId ?? 0, tipo: 'venda', resultado: r.tipo, motivo: p.canal });
      return r;
    },

    /** Cliente que volta: nome e endereço do cadastro no ERP; sem cadastro, os da última venda. */
    async clienteAnterior(telefone: string): Promise<Pick<Pedido, 'nome' | 'endereco'> | null> {
      if (telefone.replace(/\D/g, '').length < 10) return null; // canal sem telefone: ninguém a reconhecer
      const c = await api.clientePorTelefone(telefone).catch(() => null);
      if (c) return { nome: c.nome, endereco: c.endereco };
      return api.ultimoCliente(telefone);
    },

    /** Venda do bot com esse telefone; null = não existe ou é de outro telefone. */
    pedido,

    async cancelar(id: number, telefone: string): Promise<'ok' | 'ja_cancelada' | 'nao_encontrado' | 'falha'> {
      try {
        const h = await pedido(id, telefone);
        if (!h) return 'nao_encontrado';
        if (h.status === 'CANCEL') return 'ja_cancelada';
        const r = await api.cancelarVenda(id);
        if (r.status !== 200 && r.status !== 204) return 'falha';
        registrarEvento({ conversaId: h.conversaId ?? 0, tipo: 'cancelamento', resultado: 'cliente' });
        return 'ok';
      } catch {
        return 'falha'; // sem confirmação da API, nunca "cancelado"
      }
    },
  };
}

export type Porta = ReturnType<typeof criarPorta>;

/** O pedido montado na conversa (um produto) entra na porta como qualquer outro canal. */
export function pedidoDoChat(p: Pedido, canal: string, conversaId: number): PedidoPorta {
  return {
    canal,
    conversaId,
    cliente: { nome: p.nome ?? '', telefone: p.telefone },
    endereco: p.endereco ?? {},
    itens: p.produto && p.quantidade ? [{ codigo: p.produto, quantidade: p.quantidade }] : [],
    pagamento: p.pagamento!,
    trocoParaCentavos: p.trocoParaCentavos,
  };
}

/** No chat, uma recusa da porta (rara: o motor já confere estoque e revenda) vira "venda inválida". */
export async function registrarPeloChat(porta: Porta, p: Pedido, canal: string, conversaId: number): Promise<ResultadoRegistro> {
  const r = await porta.criarPedido(pedidoDoChat(p, canal, conversaId));
  return r.tipo === 'recusado' ? { tipo: 'invalida', detalhe: r.motivo } : r;
}
