import { describe, expect, it } from 'vitest';
import { extrairRegras, numeroPorExtenso, separarEndereco } from '../../src/conversa/regras.js';
import { carregarCatalogo } from '../../src/vendas/catalogo.js';

const catalogo = carregarCatalogo();

describe('regras locais', () => {
  it('extrai produto, quantidade e pagamento da mesma mensagem', () => {
    expect(extrairRegras('2 botijão P13 no pix', catalogo)).toMatchObject({ produto: 'P13', quantidade: 2, pagamento: 'PIX' });
  });
  it('"botijão" sem tamanho, com P13 e P45 no catálogo: não escolhe o produto (o bot pergunta)', () => {
    expect(extrairRegras('2 botijão no pix', catalogo)).toEqual({ quantidade: 2, pagamento: 'PIX' });
    expect(extrairRegras('2 botijão', catalogo.filter((p) => p.codigo === 'P13')).produto).toBe('P13');
  });
  it('entende quantidades por extenso, variações e troco', () => {
    expect(extrairRegras('dois botijões de 13kg, dinhero, troco pra 200', catalogo)).toMatchObject({
      produto: 'P13', quantidade: 2, pagamento: 'MONEY', trocoParaCentavos: 20000,
    });
  });
  it('reconhece débito e não assume o tipo de cartão', () => {
    expect(extrairRegras('cartao debito', catalogo).pagamento).toBe('CARTAO_DE_DEBITO');
    expect(extrairRegras('cartão', catalogo).pagamento).toBeUndefined();
  });
  it('reconhece crédito com ou sem "de"', () => {
    expect(extrairRegras('cartão de crédito', catalogo).pagamento).toBe('CARTAO_DE_CREDITO');
    expect(extrairRegras('cartao credito', catalogo).pagamento).toBe('CARTAO_DE_CREDITO');
  });
  it('quantidade só quando o número acompanha o produto (tamanho e número da casa não contam)', () => {
    expect(extrairRegras('quero o de 13 kg', catalogo)).toEqual({ produto: 'P13' });
    expect(extrairRegras('quero botijão pra Rua Nova, 10, Centro, Teresina', catalogo).quantidade).toBeUndefined();
    expect(extrairRegras('uma dúvida: vocês entregam?', catalogo)).toEqual({});
    expect(extrairRegras('3 águas', catalogo)).toMatchObject({ produto: 'AGUA20', quantidade: 3 });
    expect(extrairRegras('quero 2 do P45', catalogo)).toMatchObject({ produto: 'P45', quantidade: 2 });
    expect(extrairRegras('duas unidades', catalogo).quantidade).toBe(2);
  });
  it('separa endereço completo e ignora texto sem vírgulas suficientes', () => {
    expect(separarEndereco('Rua Nova, 10, Centro, Teresina')).toMatchObject({
      logradouro: 'Rua Nova', numero: '10', bairro: 'Centro', cidade: 'Teresina', uf: 'PI',
    });
    expect(separarEndereco('Rua Nova 10')).toBeNull();
  });
  it('converte números por extenso de um a dez', () => {
    expect(numeroPorExtenso('duas')).toBe(2);
    expect(numeroPorExtenso('dez')).toBe(10);
    expect(numeroPorExtenso('onze')).toBeNull();
  });
});
