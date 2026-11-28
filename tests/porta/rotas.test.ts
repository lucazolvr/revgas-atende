import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { criarPorta } from '../../src/porta/porta.js';
import { lerCanais, registrarApiPedidos } from '../../src/porta/rotas.js';
import { ApiRevGasFalsa, TempoEsgotado } from '../../src/vendas/api-revgas.js';
import { carregarCatalogo } from '../../src/vendas/catalogo.js';

const catalogo = carregarCatalogo();
const CHAVE = 'chave-da-loja-x-para-teste-123456';
const PEDIDO = {
  cliente: { nome: 'Maria', telefone: '(86) 99999-0000' },
  endereco: { logradouro: 'Rua Nova', numero: '10', bairro: 'Centro', cidade: 'Teresina', uf: 'PI' },
  itens: [{ codigo: 'P13', quantidade: 2 }],
  pagamento: 'PIX',
};

function montar() {
  const api = new ApiRevGasFalsa();
  const porta = criarPorta({ api, catalogo, ids: { clienteDemoId: 1, estabelecimentoId: 2580 } });
  const app = Fastify();
  registrarApiPedidos(app, { porta, catalogo, canais: lerCanais(`loja-x:${CHAVE}`) });
  let ip = 0;
  const pedir = (metodo: 'GET' | 'POST', url: string, corpo?: unknown, headers: Record<string, string> = {}) =>
    app.inject({ method: metodo, url, payload: corpo as never, headers, remoteAddress: `10.0.0.${++ip}` });
  return { api, app, pedir };
}

describe('API de pedidos /api/v1', () => {
  it('serve a página /pedir com CSP restrita (só este sistema, sem moldura de outro site)', async () => {
    const { pedir } = montar();
    for (const url of ['/pedir', '/pedir/pedir.css', '/pedir/pedir.js']) {
      const r = await pedir('GET', url);
      expect(r.statusCode).toBe(200);
      expect(r.headers['content-security-policy']).toContain("frame-ancestors 'none'");
      expect(r.headers['content-security-policy']).toContain("connect-src 'self'");
    }
    expect((await pedir('GET', '/pedir')).body).toContain('Peça seu gás');
  });

  it('catálogo com preço, disponibilidade, pagamentos e revenda aberta', async () => {
    const { api, pedir } = montar();
    api.produtosErp = [{ id: 26717, descricao: 'GLP 13KG', estoque: 933, ativo: true }];
    const r = await pedir('GET', '/api/v1/catalogo');
    expect(r.statusCode).toBe(200);
    expect(r.json()).toMatchObject({ aberta: true, pagamentos: [{ codigo: 'PIX', rotulo: 'PIX' }, {}, {}, {}] });
    expect(r.json().produtos[0]).toEqual({ codigo: 'P13', nome: 'Botijão P13 (13kg)', precoCentavos: 11000, disponivel: 933 });
    expect(r.json().produtos[0]).not.toHaveProperty('productId');
  });

  it('pedido pela página: 201, venda com o canal; o preço do corpo é ignorado', async () => {
    const { api, pedir } = montar();
    const r = await pedir('POST', '/api/v1/pedidos', { ...PEDIDO, itens: [{ codigo: 'P13', quantidade: 2, precoCentavos: 1 }], totalCentavos: 1 });
    expect(r.statusCode).toBe(201);
    expect(r.json()).toEqual({ venda: 1, totalCentavos: 22000 });
    expect(api.vendas[0]!.observation).toContain('Canal: Página de pedidos.');
    expect(api.vendas[0]!.payments[0]!.value).toBe(220);
  });

  it('chave de canal: vira "API (nome)" e PARTNER; chave errada → 401', async () => {
    const { api, pedir } = montar();
    expect((await pedir('POST', '/api/v1/pedidos', PEDIDO, { authorization: `Bearer ${CHAVE}` })).statusCode).toBe(201);
    expect(api.vendas[0]!.observation).toContain('Canal: API (loja-x).');
    expect(api.vendas[0]!.channel).toBe('PARTNER');
    expect((await pedir('POST', '/api/v1/pedidos', PEDIDO, { authorization: 'Bearer errada' })).statusCode).toBe(401);
  });

  it('valida o corpo: produto desconhecido, quantidade, telefone, endereço', async () => {
    const { api, pedir } = montar();
    expect((await pedir('POST', '/api/v1/pedidos', { ...PEDIDO, itens: [{ codigo: 'P99', quantidade: 1 }] })).json()).toEqual({ erro: 'produto_desconhecido', codigo: 'P99' });
    expect((await pedir('POST', '/api/v1/pedidos', { ...PEDIDO, itens: [{ codigo: 'P13', quantidade: 21 }] })).statusCode).toBe(400);
    expect((await pedir('POST', '/api/v1/pedidos', { ...PEDIDO, cliente: { nome: 'Maria', telefone: '123' } })).json()).toMatchObject({ campo: 'cliente.telefone' });
    expect((await pedir('POST', '/api/v1/pedidos', { ...PEDIDO, endereco: { ...PEDIDO.endereco, numero: '' } })).statusCode).toBe(400);
    expect((await pedir('POST', '/api/v1/pedidos', { ...PEDIDO, pagamento: 'BOLETO' })).statusCode).toBe(400);
    expect(api.vendas).toHaveLength(0);
  });

  it('sem estoque e revenda fechada → 409', async () => {
    const { api, pedir } = montar();
    api.produtosErp = [{ id: 26717, descricao: 'GLP 13KG', estoque: 1, ativo: true }];
    expect((await pedir('POST', '/api/v1/pedidos', PEDIDO)).json()).toEqual({ erro: 'sem_estoque', codigo: 'P13' });
    api.produtosErp = [];
    api.situacaoErp = { aceitaPedido: false, permiteCancelar: true };
    const r = await pedir('POST', '/api/v1/pedidos', PEDIDO);
    expect([r.statusCode, r.json()]).toEqual([409, { erro: 'revenda_fechada' }]);
  });

  it('rajada: o 4º pedido do mesmo telefone em 10 min recebe 429, sem venda nova', async () => {
    const { api, pedir } = montar();
    for (let i = 0; i < 3; i++) expect((await pedir('POST', '/api/v1/pedidos', PEDIDO)).statusCode).toBe(201);
    const r = await pedir('POST', '/api/v1/pedidos', PEDIDO);
    expect(r.statusCode).toBe(429);
    expect(api.vendas).toHaveLength(3);
  });

  it('rajada: o 4º pedido do mesmo IP em 10 min recebe 429', async () => {
    const { app } = montar();
    const enviar = (n: number) => app.inject({ method: 'POST', url: '/api/v1/pedidos', remoteAddress: '10.9.9.9',
      payload: { ...PEDIDO, cliente: { nome: 'Maria', telefone: `86 9999${n}-0000` } } });
    for (let i = 1; i <= 3; i++) expect((await enviar(i)).statusCode).toBe(201);
    expect((await enviar(4)).statusCode).toBe(429);
  });

  it('pedido de outro site (Origin diferente) → 403', async () => {
    const { pedir } = montar();
    const r = await pedir('POST', '/api/v1/pedidos', PEDIDO, { origin: 'https://golpe.exemplo', host: 'localhost:3001' });
    expect(r.statusCode).toBe(403);
    const mesmo = await pedir('POST', '/api/v1/pedidos', PEDIDO, { origin: 'http://localhost:3001', host: 'localhost:3001' });
    expect(mesmo.statusCode).toBe(201);
  });

  it('consulta e cancelamento só com o telefone do pedido', async () => {
    const { pedir } = montar();
    await pedir('POST', '/api/v1/pedidos', PEDIDO);
    expect((await pedir('GET', '/api/v1/pedidos/1?telefone=86988887777')).statusCode).toBe(404);
    expect((await pedir('POST', '/api/v1/pedidos/1/cancelar', { telefone: '86988887777' })).statusCode).toBe(404);
    const r = await pedir('GET', '/api/v1/pedidos/1?telefone=86999990000');
    expect(r.json()).toMatchObject({ id: 1, status: 'ACTIVE', totalCentavos: 22000, logs: [{ status: 'OPEN' }] });
    expect((await pedir('POST', '/api/v1/pedidos/1/cancelar', { telefone: '86999990000' })).json()).toEqual({ status: 'CANCEL' });
    expect((await pedir('POST', '/api/v1/pedidos/1/cancelar', { telefone: '86999990000' })).statusCode).toBe(409);
  });

  it('ERP fora do ar → 503', async () => {
    const { api, pedir } = montar();
    api.proximaResposta = 'timeout';
    expect((await pedir('POST', '/api/v1/pedidos', PEDIDO)).statusCode).toBe(503);
    api.historico = async () => {
      throw new TempoEsgotado('fora');
    };
    expect((await pedir('GET', '/api/v1/pedidos/1?telefone=86999990000')).statusCode).toBe(503);
  });

  it('lerCanais: só chaves com 24+ caracteres; nome sem caracteres estranhos', () => {
    expect([...lerCanais('loja-x:curta,site:chave-boa-com-mais-de-24-caracteres').values()]).toEqual(['site']);
    expect(lerCanais('').size).toBe(0);
  });
});
