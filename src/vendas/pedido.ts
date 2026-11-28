import { chaveTelefone } from '../config.js';
import type { FormaPagamento, Produto } from './catalogo.js';

export type Endereco = {
  logradouro: string;
  numero: string;
  bairro: string;
  cidade: string;
  uf: string;
  complemento?: string;
  referencia?: string;
};

export type Pedido = {
  telefone: string;
  nome?: string;
  produto?: string;
  quantidade?: number;
  endereco?: Partial<Endereco>;
  pagamento?: FormaPagamento;
  trocoParaCentavos?: number;
};

export type CorpoVenda = {
  customer_id: number;
  establishment_id: number;
  location: string;
  number: string;
  neighborhood: string;
  city: string;
  state_federation: string;
  // A API recusa texto vazio (precisa de 1 a 255 caracteres): sem valor, o campo não vai.
  complement?: string;
  landmark?: string;
  observation: string;
  products: { product_id: number; quantity: number; value: number }[];
  payments: { payment_type: FormaPagamento; value: number }[];
  channel: 'WHATSAPP' | 'INTEGRATION' | 'PARTNER';
  origin: 'INTEGRATION';
  option: 'NORMAL';
  broadcast: 'NONE';
};

/** Fuso da revenda (Teresina, UTC−3): "hoje" é o dia de lá, não o do servidor. */
const FUSO_REVENDA = 'America/Fortaleza';

/** Dia (AAAA-MM-DD) de um instante no fuso da revenda. */
export function diaDaRevenda(quando: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FUSO_REVENDA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(quando);
}

export const UFS = 'AC AL AP AM BA CE DF ES GO MA MT MS MG PA PB PR PE PI RJ RN RS RO RR SC SP SE TO'.split(' ');

export const CAMPOS_ENDERECO = ['logradouro', 'numero', 'bairro', 'cidade', 'uf'] as const;

const NOMES_UF: Record<string, string> = {
  acre: 'AC', alagoas: 'AL', amapa: 'AP', amazonas: 'AM', bahia: 'BA', ceara: 'CE', 'distrito federal': 'DF', 'espirito santo': 'ES',
  goias: 'GO', maranhao: 'MA', 'mato grosso': 'MT', 'mato grosso do sul': 'MS', 'minas gerais': 'MG', para: 'PA', paraiba: 'PB',
  parana: 'PR', pernambuco: 'PE', piaui: 'PI', 'rio de janeiro': 'RJ', 'rio grande do norte': 'RN', 'rio grande do sul': 'RS',
  rondonia: 'RO', roraima: 'RR', 'santa catarina': 'SC', 'sao paulo': 'SP', sergipe: 'SE', tocantins: 'TO',
};

/** "Piauí" ou "PI" → "PI" (o ERP grava a UF por extenso). Vazio se não reconhecer. */
export function siglaUf(texto: string | undefined): string {
  const t = (texto ?? '').trim();
  if (UFS.includes(t.toUpperCase())) return t.toUpperCase();
  return NOMES_UF[t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()] ?? '';
}

export function formatarReais(centavos: number): string {
  return 'R$ ' + (centavos / 100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

export function produtoDo(p: Pedido, cat: Produto[]): Produto | undefined {
  return cat.find((x) => x.codigo === p.produto);
}

export function totalCentavos(p: Pedido, cat: Produto[]): number {
  const produto = produtoDo(p, cat);
  if (!produto || !p.quantidade) throw new Error('pedido sem produto ou quantidade');
  return produto.precoCentavos * p.quantidade;
}

/** Venda como a API devolve na listagem (só o que serve para reconhecer o cliente). */
export type VendaListada = {
  establishment_id?: number;
  observation?: string | null;
  location?: string;
  number?: string;
  neighborhood?: string;
  city?: string;
  state_federation?: string;
};

/**
 * Nome e endereço do cliente numa venda criada pelo bot. O nome e o telefone estão na observação
 * (ver corpoDaVenda). `null` = a venda não é desse telefone.
 */
export function clienteDaVenda(v: VendaListada, telefone: string): Pick<Pedido, 'nome' | 'endereco'> | null {
  const m = v.observation?.match(/Cliente: (.+?) \+?(\d{10,13})\./);
  if (!m || chaveTelefone(m[2]!) !== chaveTelefone(telefone)) return null;
  const endereco = { logradouro: v.location, numero: v.number, bairro: v.neighborhood, cidade: v.city, uf: v.state_federation };
  return { nome: m[1]!.trim(), ...(CAMPOS_ENDERECO.every((c) => endereco[c]?.trim()) && { endereco: endereco as Endereco }) };
}

/** O pedido de qualquer canal, já completo: o que vira uma venda no ERP. */
export type DadosVenda = {
  nome: string;
  telefone: string;
  endereco: Partial<Endereco>;
  itens: { codigo: string; quantidade: number }[];
  pagamento: FormaPagamento;
  trocoParaCentavos?: number;
  /** "WhatsApp", "Instagram", "Página de pedidos", "API (loja-x)"… Sem valor = WhatsApp. */
  canal?: string;
  conversaId?: number;
};

/** O campo `channel` da API só aceita alguns valores (testado em 28/11): o nome exato vai na observação. */
export function canalDaApi(canal = 'WhatsApp'): CorpoVenda['channel'] {
  if (canal === 'WhatsApp') return 'WHATSAPP';
  return canal.startsWith('API (') ? 'PARTNER' : 'INTEGRATION';
}

export function montarCorpo(d: DadosVenda, cat: Produto[], ids: { clienteId: number; estabelecimentoId: number }): CorpoVenda {
  const e = d.endereco;
  const linhas = d.itens.map((i) => ({ produto: cat.find((x) => x.codigo === i.codigo), quantidade: i.quantidade }));
  if (!linhas.length || linhas.some((l) => !l.produto || !l.quantidade) || !d.pagamento || !d.nome || CAMPOS_ENDERECO.some((c) => !e[c])) {
    throw new Error('pedido incompleto');
  }
  const total = linhas.reduce((s, l) => s + l.produto!.precoCentavos * l.quantidade, 0);
  const canal = d.canal ?? 'WhatsApp';
  // A marca "RevGás Atende" e o "Cliente: <nome> <telefone>." não mudam: o painel e o "meus pedidos" dependem deles.
  const obs = [`Pedido via ${canal} (RevGás Atende). Cliente: ${d.nome} ${d.telefone}.`];
  // O painel do Chatwoot liga a venda à conversa por aqui (a API é a fonte; o bot não guarda pedidos).
  if (d.conversaId) obs.push(`Conversa ${d.conversaId}.`);
  if (d.pagamento === 'MONEY' && d.trocoParaCentavos) obs.push(`Troco para ${formatarReais(d.trocoParaCentavos)}.`);
  if (d.canal) obs.push(`Canal: ${canal}.`);
  return {
    customer_id: ids.clienteId,
    establishment_id: ids.estabelecimentoId,
    location: e.logradouro!,
    number: e.numero!,
    neighborhood: e.bairro!,
    city: e.cidade!,
    state_federation: e.uf!,
    ...(e.complemento?.trim() && { complement: e.complemento.trim().slice(0, 255) }),
    ...(e.referencia?.trim() && { landmark: e.referencia.trim().slice(0, 255) }),
    observation: obs.join(' '),
    // A API recebe reais como número JSON; centavos inteiros evitam erro de arredondamento até aqui.
    products: linhas.map((l) => ({ product_id: l.produto!.productId, quantity: l.quantidade, value: l.produto!.precoCentavos / 100 })),
    payments: [{ payment_type: d.pagamento, value: total / 100 }],
    channel: canalDaApi(d.canal),
    origin: 'INTEGRATION',
    option: 'NORMAL',
    broadcast: 'NONE',
  };
}

/** O pedido montado na conversa (um produto só) vira os dados de venda. */
export function dadosDoPedido(p: Pedido, extra: { canal?: string; conversaId?: number } = {}): DadosVenda {
  return {
    nome: p.nome ?? '',
    telefone: p.telefone,
    endereco: p.endereco ?? {},
    itens: p.produto && p.quantidade ? [{ codigo: p.produto, quantidade: p.quantidade }] : [],
    pagamento: p.pagamento!,
    trocoParaCentavos: p.trocoParaCentavos,
    ...extra,
  };
}

export function corpoDaVenda(
  p: Pedido,
  cat: Produto[],
  ids: { clienteId: number; estabelecimentoId: number; conversaId?: number },
): CorpoVenda {
  return montarCorpo(dadosDoPedido(p, { conversaId: ids.conversaId }), cat, ids);
}
