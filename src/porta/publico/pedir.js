// Página de pedidos /pedir: catálogo → carrinho → entrega → pagamento → revisar → pedido feito.
// Usa só a API de pedidos (/api/v1), na mesma origem. Preço e total mostrados aqui são só para o
// cliente: o servidor recalcula tudo pelo catálogo. Textos do cliente entram sempre como texto.
'use strict';

const $ = (id) => document.getElementById(id);
const PASSOS = ['produtos', 'entrega', 'pagamento', 'revisar'];
const STATUS = { OPEN: 'Recebido', ACTIVE: 'Em andamento', CONFIRM: 'Confirmado', RECEIVED: 'Recebido', CHECK: 'Em conferência', CANCEL: 'Cancelado' };

let catalogo = { aberta: true, produtos: [], pagamentos: [] };
const carrinho = new Map(); // codigo → quantidade
let passo = 0;
let enviando = false;
let ultimoPedido = null; // { id, telefone }

const reais = (centavos) => (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const produto = (codigo) => catalogo.produtos.find((p) => p.codigo === codigo);
const totalCentavos = () => [...carrinho].reduce((s, [codigo, q]) => s + (produto(codigo)?.precoCentavos ?? 0) * q, 0);
const quantidadeTotal = () => [...carrinho.values()].reduce((s, q) => s + q, 0);

function aviso(texto) {
  $('aviso').textContent = texto || '';
  $('aviso').hidden = !texto;
}

async function chamar(caminho, metodo = 'GET', corpo) {
  const r = await fetch(caminho, {
    method: metodo,
    headers: corpo ? { 'Content-Type': 'application/json' } : {},
    body: corpo ? JSON.stringify(corpo) : undefined,
    cache: 'no-store',
  });
  const dados = await r.json().catch(() => ({}));
  return { status: r.status, dados };
}

function guardar(pedido) {
  ultimoPedido = pedido;
  try {
    sessionStorage.setItem('revgas:ultimo-pedido', JSON.stringify(pedido));
  } catch {
    /* sem armazenamento (aba anônima): só não lembra depois de recarregar */
  }
}

function lembrado() {
  try {
    return JSON.parse(sessionStorage.getItem('revgas:ultimo-pedido') || 'null');
  } catch {
    return null;
  }
}

// --- Catálogo e carrinho --------------------------------------------------------------------

function maximo(p) {
  return Math.min(20, p.disponivel == null ? 20 : p.disponivel);
}

function montarProdutos() {
  $('produtos').replaceChildren(
    ...catalogo.produtos.map((p) => {
      const esgotado = p.disponivel === 0;
      const li = document.createElement('li');
      li.className = `produto${esgotado ? ' esgotado' : ''}`;
      const info = document.createElement('div');
      const nome = document.createElement('span');
      nome.className = 'nome';
      nome.textContent = p.nome;
      const preco = document.createElement('span');
      preco.className = 'preco';
      preco.textContent = reais(p.precoCentavos);
      const estado = document.createElement('span');
      estado.className = 'estado';
      estado.textContent = esgotado ? 'Esgotado no momento' : p.disponivel != null && p.disponivel < 10 ? `Só ${p.disponivel} disponíveis` : '';
      info.append(nome, preco, estado);

      const contador = document.createElement('div');
      contador.className = 'contador';
      const menos = document.createElement('button');
      const qtd = document.createElement('output');
      const mais = document.createElement('button');
      menos.type = mais.type = 'button';
      menos.textContent = '−';
      mais.textContent = '+';
      menos.setAttribute('aria-label', `Tirar um ${p.nome}`);
      mais.setAttribute('aria-label', `Pôr mais um ${p.nome}`);
      qtd.setAttribute('aria-label', `Quantidade de ${p.nome}`);
      const atualizar = () => {
        const q = carrinho.get(p.codigo) ?? 0;
        qtd.textContent = String(q);
        menos.disabled = q === 0;
        mais.disabled = esgotado || q >= maximo(p) || !catalogo.aberta;
        atualizarBarra();
      };
      menos.addEventListener('click', () => {
        const q = (carrinho.get(p.codigo) ?? 0) - 1;
        if (q > 0) carrinho.set(p.codigo, q);
        else carrinho.delete(p.codigo);
        atualizar();
      });
      mais.addEventListener('click', () => {
        carrinho.set(p.codigo, (carrinho.get(p.codigo) ?? 0) + 1);
        atualizar();
      });
      contador.append(menos, qtd, mais);
      li.append(info, contador);
      atualizar();
      return li;
    }),
  );
}

function montarPagamentos() {
  const legenda = $('pagamentos').querySelector('legend');
  $('pagamentos').replaceChildren(
    legenda,
    ...catalogo.pagamentos.map((f, i) => {
      const label = document.createElement('label');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'pagamento';
      radio.value = f.codigo;
      radio.checked = i === 0;
      radio.addEventListener('change', () => ($('campo-troco').hidden = radio.value !== 'MONEY' || !radio.checked));
      label.append(radio, f.rotulo);
      return label;
    }),
  );
}

async function carregarCatalogo() {
  const { status, dados } = await chamar('/api/v1/catalogo').catch(() => ({ status: 0, dados: {} }));
  if (status !== 200) {
    $('situacao').textContent = 'Não foi possível carregar os produtos';
    aviso('Não conseguimos falar com a revenda agora. Tente de novo em instantes.');
    return;
  }
  catalogo = dados;
  $('situacao').textContent = catalogo.aberta ? 'Aberta agora' : 'Fechada no momento';
  $('situacao').className = `situacao ${catalogo.aberta ? 'aberta' : 'fechada'}`;
  if (!catalogo.aberta) aviso('A revenda não está recebendo pedidos agora. Você pode acompanhar um pedido já feito.');
  // Quem já está no carrinho e ficou acima do estoque desce ao máximo.
  for (const [codigo, q] of carrinho) {
    const p = produto(codigo);
    if (!p || maximo(p) === 0) carrinho.delete(codigo);
    else if (q > maximo(p)) carrinho.set(codigo, maximo(p));
  }
  montarProdutos();
  if (!$('pagamentos').querySelector('input')) montarPagamentos();
}

// --- Passos ---------------------------------------------------------------------------------

function atualizarBarra() {
  const q = quantidadeTotal();
  $('barra-itens').textContent = q ? `${q} ${q === 1 ? 'item' : 'itens'}` : 'Carrinho vazio';
  $('barra-total').textContent = reais(totalCentavos());
  if (PASSOS[passo] === 'produtos') $('avancar').disabled = q === 0 || !catalogo.aberta;
}

function mostrarPasso(nome) {
  for (const id of [...PASSOS, 'feito', 'acompanhar']) $(`passo-${id}`).hidden = id !== nome;
  const i = PASSOS.indexOf(nome);
  document.querySelectorAll('.passos li').forEach((li, j) => {
    li.toggleAttribute('aria-current', j === i);
    if (j === i) li.setAttribute('aria-current', 'step');
    li.classList.toggle('feito', i > j);
  });
  document.querySelector('.passos').hidden = i < 0;
  $('barra').hidden = i < 0;
  if (i >= 0) {
    passo = i;
    $('voltar').hidden = i === 0;
    $('avancar').textContent = nome === 'revisar' ? 'Confirmar pedido' : 'Continuar'; // o total já está ao lado
    $('avancar').disabled = false;
    atualizarBarra();
  }
  // Leva o foco ao título do passo: quem usa leitor de tela ouve onde está.
  const titulo = $(`passo-${nome}`).querySelector('h2');
  titulo?.setAttribute('tabindex', '-1');
  titulo?.focus();
  window.scrollTo({ top: 0 });
}

const campos = () => Object.fromEntries(new FormData($('form-entrega')).entries());

function marcarCampo(nome, mensagem) {
  const input = $('form-entrega').elements.namedItem(nome);
  if (!input) return;
  input.setAttribute('aria-invalid', 'true');
  let erro = input.parentElement.querySelector('.erro-campo');
  if (!erro) {
    erro = document.createElement('span');
    erro.className = 'erro-campo';
    input.after(erro);
  }
  erro.textContent = mensagem;
}

function validarEntrega() {
  const c = campos();
  for (const el of $('form-entrega').querySelectorAll('[aria-invalid]')) el.removeAttribute('aria-invalid');
  for (const el of $('form-entrega').querySelectorAll('.erro-campo')) el.remove();
  const problemas = [];
  if (c.nome.trim().length < 2) problemas.push(['nome', 'Diga seu nome.']);
  const fone = c.telefone.replace(/\D/g, '');
  if (!/^(55)?\d{10,11}$/.test(fone)) problemas.push(['telefone', 'Telefone com DDD, ex.: (86) 99999-0000.']);
  for (const [campo, texto] of [['logradouro', 'Falta a rua.'], ['numero', 'Falta o número.'], ['bairro', 'Falta o bairro.'], ['cidade', 'Falta a cidade.']]) {
    if (!c[campo].trim()) problemas.push([campo, texto]);
  }
  if (!/^[A-Za-z]{2}$/.test(c.uf.trim())) problemas.push(['uf', 'Sigla, ex.: PI.']);
  for (const [campo, texto] of problemas) marcarCampo(campo, texto);
  if (problemas.length) $('form-entrega').elements.namedItem(problemas[0][0]).focus();
  return problemas.length === 0;
}

function trocoCentavos() {
  const t = $('troco').value.replace(/[^\d,.]/g, '').replace(/\.(?=\d{3})/g, '').replace(',', '.');
  return t ? Math.round(Number(t) * 100) : 0;
}

function pagamentoEscolhido() {
  return $('pagamentos').querySelector('input:checked')?.value;
}

function validarPagamento() {
  if (pagamentoEscolhido() !== 'MONEY' || !$('troco').value.trim()) return true;
  if (trocoCentavos() > totalCentavos()) return true;
  aviso(`O troco precisa ser para mais que ${reais(totalCentavos())}.`);
  $('troco').focus();
  return false;
}

function montarRevisao() {
  const c = campos();
  const itens = [...carrinho].map(([codigo, q]) => `${q}× ${produto(codigo)?.nome ?? codigo}`).join(', ');
  const pagamento = catalogo.pagamentos.find((f) => f.codigo === pagamentoEscolhido())?.rotulo ?? '';
  const troco = pagamentoEscolhido() === 'MONEY' && trocoCentavos() ? ` (troco para ${reais(trocoCentavos())})` : '';
  const linhas = [
    ['Itens', itens],
    ['Entregar para', `${c.nome.trim()} · ${c.telefone.trim()}`],
    ['Endereço', `${c.logradouro.trim()}, ${c.numero.trim()} - ${c.bairro.trim()}, ${c.cidade.trim()}/${c.uf.trim().toUpperCase()}${c.complemento.trim() ? ` (${c.complemento.trim()})` : ''}`],
    ['Pagamento', pagamento + troco],
    ['Total', reais(totalCentavos())],
  ];
  $('revisao').replaceChildren(
    ...linhas.flatMap(([rotulo, valor]) => {
      const dt = document.createElement('dt');
      const dd = document.createElement('dd');
      dt.textContent = rotulo;
      dd.textContent = valor;
      if (rotulo === 'Total') dd.className = 'total';
      return [dt, dd];
    }),
  );
}

async function confirmar() {
  if (enviando) return;
  enviando = true;
  $('avancar').disabled = true;
  $('avancar').textContent = 'Enviando…';
  const c = campos();
  const corpo = {
    cliente: { nome: c.nome.trim(), telefone: c.telefone },
    endereco: {
      logradouro: c.logradouro.trim(), numero: c.numero.trim(), bairro: c.bairro.trim(), cidade: c.cidade.trim(), uf: c.uf.trim().toUpperCase(),
      ...(c.complemento.trim() && { complemento: c.complemento.trim() }),
    },
    itens: [...carrinho].map(([codigo, quantidade]) => ({ codigo, quantidade })),
    pagamento: pagamentoEscolhido(),
    ...(pagamentoEscolhido() === 'MONEY' && trocoCentavos() && { trocoParaCentavos: trocoCentavos() }),
  };
  const { status, dados } = await chamar('/api/v1/pedidos', 'POST', corpo).catch(() => ({ status: 0, dados: {} }));
  enviando = false;
  if (status === 201) {
    guardar({ id: dados.venda, telefone: c.telefone });
    $('numero-venda').textContent = String(dados.venda);
    $('total-feito').textContent = `Total ${reais(dados.totalCentavos)}, pago na entrega. Já vamos separar e sair para a entrega.`;
    carrinho.clear();
    aviso('');
    mostrarPasso('feito');
    return;
  }
  mostrarPasso('revisar');
  if (status === 409 && dados.erro === 'sem_estoque') {
    await carregarCatalogo();
    mostrarPasso('produtos');
    aviso(`${produto(dados.codigo)?.nome ?? 'Um produto'} acabou de esgotar. Ajustamos seu carrinho: confira antes de continuar.`);
  } else if (status === 409) {
    await carregarCatalogo();
    aviso('A revenda parou de receber pedidos agora. Tente mais tarde.');
  } else if (status === 400 && dados.campo) {
    mostrarPasso('entrega');
    marcarCampo(dados.campo.split('.').pop(), 'Confira este campo.');
    aviso('Algum dado da entrega não está certo. Confira o campo marcado.');
  } else if (status === 429) {
    aviso(dados.mensagem || 'Muitos pedidos seguidos. Aguarde alguns minutos.');
  } else if (status === 503) {
    aviso('O sistema da revenda não respondeu. Seu pedido pode ter sido registrado: confira em "Acompanhar pedido" antes de pedir de novo.');
  } else {
    aviso('Não deu para enviar o pedido. Tente de novo em instantes.');
  }
}

async function avancar() {
  aviso('');
  const atual = PASSOS[passo];
  if (atual === 'produtos') return mostrarPasso('entrega');
  if (atual === 'entrega') return validarEntrega() && mostrarPasso('pagamento');
  if (atual === 'pagamento') {
    if (!validarPagamento()) return;
    montarRevisao();
    return mostrarPasso('revisar');
  }
  return confirmar();
}

// --- Acompanhar -----------------------------------------------------------------------------

function mostrarAndamento(p, telefone) {
  const cancelado = p.status === 'CANCEL';
  $('selo').textContent = STATUS[p.status] ?? p.status;
  $('selo').className = `selo ${cancelado ? 'cancelada' : 'ativa'}`;
  $('andamento-total').textContent = reais(p.totalCentavos);
  $('andamento-itens').textContent = p.itens;
  $('historico').replaceChildren(
    ...p.logs.map((l) => {
      const li = document.createElement('li');
      const hora = new Date(l.quando).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'America/Fortaleza' });
      li.textContent = `${hora} · ${STATUS[l.status] ?? l.status}`;
      return li;
    }),
  );
  $('cancelar').hidden = cancelado;
  $('cancelar').onclick = () => cancelarPedido(p.id, telefone);
  $('andamento').hidden = false;
}

async function consultar() {
  const dados = Object.fromEntries(new FormData($('form-acompanhar')).entries());
  $('resultado-cancelar').textContent = '';
  if (!/^\d+$/.test(dados.id.trim()) || dados.telefone.replace(/\D/g, '').length < 10) {
    aviso('Informe o número do pedido e o telefone usado nele.');
    return;
  }
  aviso('');
  const { status, dados: p } = await chamar(`/api/v1/pedidos/${dados.id.trim()}?telefone=${encodeURIComponent(dados.telefone)}`).catch(() => ({ status: 0, dados: {} }));
  if (status === 200) return mostrarAndamento(p, dados.telefone);
  $('andamento').hidden = true;
  aviso(status === 404 ? 'Não encontramos um pedido com esse número e telefone.' : 'Não deu para consultar agora. Tente em instantes.');
}

async function cancelarPedido(id, telefone) {
  if (!confirm(`Cancelar o pedido nº ${id}?`)) return;
  $('cancelar').disabled = true;
  const { status } = await chamar(`/api/v1/pedidos/${id}/cancelar`, 'POST', { telefone }).catch(() => ({ status: 0 }));
  $('cancelar').disabled = false;
  const mensagens = { 200: 'Pedido cancelado.', 409: 'Esse pedido já estava cancelado.', 404: 'Pedido não encontrado.' };
  $('resultado-cancelar').textContent = mensagens[status] ?? 'Não foi possível cancelar agora. Fale com a revenda.';
  if (status === 200 || status === 409) await consultar();
}

function abrirAcompanhar(pedido) {
  aviso('');
  mostrarPasso('acompanhar');
  const form = $('form-acompanhar');
  if (pedido) {
    form.elements.namedItem('id').value = String(pedido.id);
    form.elements.namedItem('telefone').value = pedido.telefone;
    consultar();
  }
}

// --- Início ---------------------------------------------------------------------------------

$('avancar').addEventListener('click', avancar);
$('voltar').addEventListener('click', () => {
  aviso('');
  mostrarPasso(PASSOS[Math.max(0, passo - 1)]);
});
$('ir-acompanhar').addEventListener('click', () => abrirAcompanhar(ultimoPedido ?? lembrado()));
$('ver-andamento').addEventListener('click', () => abrirAcompanhar(ultimoPedido));
$('consultar').addEventListener('click', consultar);
$('voltar-loja').addEventListener('click', () => mostrarPasso('produtos'));
$('novo-pedido').addEventListener('click', () => {
  carregarCatalogo();
  mostrarPasso('produtos');
});
$('form-entrega').addEventListener('submit', (e) => e.preventDefault());
$('form-acompanhar').addEventListener('submit', (e) => {
  e.preventDefault();
  consultar();
});

mostrarPasso('produtos');
carregarCatalogo();
