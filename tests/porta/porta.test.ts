import { describe, expect, it, vi } from 'vitest';
import { criarPorta, type PedidoPorta } from '../../src/porta/porta.js';
import { ApiRevGasFalsa } from '../../src/vendas/api-revgas.js';
import { carregarCatalogo } from '../../src/vendas/catalogo.js';

const catalogo = carregarCatalogo();
const ENDERECO = { logradouro: 'Rua Nova', numero: '10', bairro: 'Centro', cidade: 'Teresina', uf: 'PI' };
const PEDIDO: PedidoPorta = {
  canal: 'Página de pedidos',
  cliente: { nome: 'Maria', telefone: '5586999990000' },
  endereco: ENDERECO,
  itens: [{ codigo: 'P13', quantidade: 2 }, { codigo: 'AGUA20', quantidade: 1 }],
  pagamento: 'PIX',
};

function montar() {
  const api = new ApiRevGasFalsa();
  const porta = criarPorta({ api, catalogo, ids: { clienteDemoId: 1, estabelecimentoId: 2580 } });
  return { api, porta };
}

describe('porta RevGás', () => {
  it('cliente novo: cria no ERP e a venda sai no id dele, com vários itens e o canal', async () => {
    const { api, porta } = montar();
    const r = await porta.criarPedido(PEDIDO);
    expect(r).toEqual({ tipo: 'ok', id: 1 });
    expect(api.clientes).toHaveLength(1);
    const venda = api.vendas[0]!;
    expect(venda.customer_id).toBe(api.clientes[0]!.id);
    expect(venda.products).toEqual([
      { product_id: 26717, quantity: 2, value: 110 },
      { product_id: 26255, quantity: 1, value: 12 },
    ]);
    expect(venda.payments).toEqual([{ payment_type: 'PIX', value: 232 }]);
    expect(venda.channel).toBe('INTEGRATION');
    expect(venda.observation).toBe('Pedido via Página de pedidos (RevGás Atende). Cliente: Maria 5586999990000. Canal: Página de pedidos.');
  });

  it('cliente existente: usa o id dele; dois pedidos do mesmo telefone não duplicam o cadastro', async () => {
    const { api, porta } = montar();
    await porta.criarPedido(PEDIDO);
    await porta.criarPedido({ ...PEDIDO, cliente: { nome: 'Maria', telefone: '558699990000' } }); // sem o 9
    expect(api.clientes).toHaveLength(1);
    expect(api.vendas.map((v) => v.customer_id)).toEqual([api.clientes[0]!.id, api.clientes[0]!.id]);
  });

  it('cadastro falha: a venda sai no cliente de demonstração, com nome e telefone na observação', async () => {
    const { api, porta } = montar();
    api.criarCliente = async () => {
      throw new Error('POST /customers respondeu 403');
    };
    expect(await porta.criarPedido(PEDIDO)).toEqual({ tipo: 'ok', id: 1 });
    expect(api.vendas[0]!.customer_id).toBe(1);
    expect(api.vendas[0]!.observation).toContain('Cliente: Maria 5586999990000.');
  });

  it('canal API de parceiro vai como PARTNER; WhatsApp como WHATSAPP', async () => {
    const { api, porta } = montar();
    await porta.criarPedido({ ...PEDIDO, canal: 'API (loja-x)' });
    await porta.criarPedido({ ...PEDIDO, canal: 'WhatsApp', conversaId: 12 });
    expect(api.vendas.map((v) => v.channel)).toEqual(['PARTNER', 'WHATSAPP']);
    expect(api.vendas[1]!.observation).toBe('Pedido via WhatsApp (RevGás Atende). Cliente: Maria 5586999990000. Conversa 12. Canal: WhatsApp.');
  });

  it('recusa sem chamar a API: produto desconhecido, sem estoque, revenda fechada, pedido incompleto', async () => {
    const { api, porta } = montar();
    const criar = vi.spyOn(api, 'criarVenda');
    expect(await porta.criarPedido({ ...PEDIDO, itens: [{ codigo: 'P99', quantidade: 1 }] })).toEqual({ tipo: 'recusado', motivo: 'produto_desconhecido', codigo: 'P99' });
    expect(await porta.criarPedido({ ...PEDIDO, itens: [] })).toEqual({ tipo: 'recusado', motivo: 'pedido_incompleto' });
    expect(await porta.criarPedido({ ...PEDIDO, endereco: { ...ENDERECO, numero: '' } })).toEqual({ tipo: 'recusado', motivo: 'pedido_incompleto' });
    api.produtosErp = [{ id: 26717, descricao: 'GLP 13KG', estoque: 1, ativo: true }];
    expect(await porta.criarPedido(PEDIDO)).toEqual({ tipo: 'recusado', motivo: 'sem_estoque', codigo: 'P13' });
    api.produtosErp = [];
    api.situacaoErp = { aceitaPedido: false, permiteCancelar: true };
    expect(await porta.criarPedido(PEDIDO)).toEqual({ tipo: 'recusado', motivo: 'revenda_fechada' });
    expect(criar).not.toHaveBeenCalled();
  });

  it('estoque ou situação fora do ar não impedem o pedido (o ERP decide)', async () => {
    const { api, porta } = montar();
    api.produtos = async () => {
      throw new Error('fora');
    };
    api.situacao = async () => {
      throw new Error('fora');
    };
    expect((await porta.criarPedido(PEDIDO)).tipo).toBe('ok');
  });

  it('catálogo: preço do catálogo, disponibilidade do ERP e revenda aberta', async () => {
    const { api, porta } = montar();
    api.produtosErp = [{ id: 26717, descricao: 'GLP 13KG', estoque: 933, ativo: true }];
    const c = await porta.catalogo();
    expect(c.aberta).toBe(true);
    expect(c.produtos.find((p) => p.codigo === 'P13')).toMatchObject({ precoCentavos: 11000, disponivel: 933 });
    expect(c.produtos.find((p) => p.codigo === 'P45')!.disponivel).toBeNull();
    expect(c.pagamentos.map((p) => p.codigo)).toEqual(['PIX', 'MONEY', 'CARTAO_DE_DEBITO', 'CARTAO_DE_CREDITO']);
  });

  it('pedido e cancelar só com o telefone do pedido', async () => {
    const { api, porta } = montar();
    await porta.criarPedido(PEDIDO);
    const cancelar = vi.spyOn(api, 'cancelarVenda');
    expect(await porta.pedido(1, '5586988887777')).toBeNull();
    expect(await porta.cancelar(1, '5586988887777')).toBe('nao_encontrado');
    expect(cancelar).not.toHaveBeenCalled();
    expect(await porta.pedido(1, '558699990000')).toMatchObject({ id: 1, canal: 'Página de pedidos', status: 'ACTIVE' });
    expect(await porta.cancelar(1, '5586999990000')).toBe('ok');
    expect(await porta.cancelar(1, '5586999990000')).toBe('ja_cancelada');
  });

  it('cliente que volta: nome e endereço do cadastro; sem cadastro, a última venda', async () => {
    const { api, porta } = montar();
    api.clientes.push({ id: 5, nome: 'Ana', telefone: '5586977776666', endereco: ENDERECO });
    expect(await porta.clienteAnterior('558677776666')).toEqual({ nome: 'Ana', endereco: ENDERECO });
    api.clientePorTelefone = async () => {
      throw new Error('fora');
    };
    await api.criarVenda({ ...(await import('../../src/vendas/pedido.js')).montarCorpo(
      { nome: 'Bia', telefone: '5586911112222', endereco: ENDERECO, itens: [{ codigo: 'P13', quantidade: 1 }], pagamento: 'PIX' }, catalogo, { clienteId: 1, estabelecimentoId: 2580 }) });
    expect(await porta.clienteAnterior('5586911112222')).toEqual({ nome: 'Bia', endereco: ENDERECO });
  });
});

describe('porta: telefone vazio (canal sem telefone)', () => {
  it('não reconhece ninguém nem consulta o ERP sem telefone', async () => {
    const { api, porta } = montar();
    api.clientes.push({ id: 5, nome: 'Ana', telefone: '5586977776666', endereco: ENDERECO });
    const buscar = vi.spyOn(api, 'clientePorTelefone');
    expect(await porta.clienteAnterior('')).toBeNull();
    expect(buscar).not.toHaveBeenCalled();
  });
});
