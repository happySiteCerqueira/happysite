const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

function mock(caminho, exports) {
  const id = require.resolve(caminho);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

const pessoa = { id: 1, nome: 'Pessoa Exemplo', tipo: 'CPF', ativo: 1, funcao: 'Pedreiro' };
const pagamento = {
  id: 1, colaborador_id: 1, vale: 100, fgts: 50, taxa: 0, pagto: 850,
  vale_extra: 20, adiantamento: 0, vale_ex_rh: 0, consignado: 100, consignado_manual: null
};
const ferias = { colaborador_id: 1, tipo: 'FERIAS', vale: 0, fgts: 0, taxa: 0, pagto: 300, consignado: 20, total_manual: null };
const decimo = { colaborador_id: 1, tipo: 'DECIMO_TERCEIRO', vale: 0, fgts: 0, taxa: 0, pagto: 500, consignado: 30, total_manual: null };
let pago = false;

mock('../db/database', {
  async all(sql) {
    if (sql.includes('FROM obra_servico_celulas cel')) return [{
      colaborador_id: 1, nome: pessoa.nome, tipo: 'CPF', obra_id: 1, obra_nome: 'Obra',
      servico_nome: 'Serviço', celula_key: 'item', grupo_id: 5, quantidade: 1, valor: 5000,
      quantidade_cadastrada: 1, quantidade_pessoas: 2, grupo_pago: pago
    }];
    if (sql.includes('FROM obra_apto_rotulos')) return [];
    if (sql.includes('FROM colaboradores c WHERE')) return [pessoa];
    if (sql.includes('FROM holerite_complementar hc')) return [];
    if (sql.includes('FROM holerite_complementar')) return [ferias, decimo];
    if (sql.includes('FROM pagamentos_antecipados pa')) return [];
    if (sql.includes('FROM pagamentos_antecipados')) return [pagamento];
    if (sql.includes('FROM medicoes')) return pago ? [{ colaborador_id: 1, status: 'PAGO' }] : [];
    return [];
  },
  async get(sql) {
    if (sql.includes('FROM colaboradores')) return pessoa;
    if (sql.includes('FROM obras')) return { id: 1 };
    if (sql.includes('FROM pagamentos_antecipados')) return pagamento;
    if (sql.includes('FROM medicoes')) return pago ? { status: 'PAGO' } : undefined;
    return undefined;
  },
  async run(sql, ...params) {
    if (sql.includes('INSERT INTO holerite_complementar')) {
      const linha = params[2] === 'FERIAS' ? ferias : decimo;
      linha.total_manual = params[3];
    } else if (sql.includes('SET consignado_manual')) {
      pagamento.consignado_manual = params[0];
    } else {
      throw new Error(`SQL inesperado: ${sql}`);
    }
    return { lastInsertRowid: 1 };
  }
});
mock('../utils/auth', {
  autenticar(req, res, next) { req.usuario = { id: 1, perfil: 'ADM' }; next(); },
  permitir() { return (req, res, next) => next(); }
});
mock('../utils/permissaoModulo', { permissaoModulo() { return (req, res, next) => next(); } });
mock('../utils/auditoria', { async registrar() {} });
mock('../utils/mesAnterior', { async carregarMesAnterior() { return new Map(); } });

const app = express();
app.use(express.json());
app.use('/pagamentos', require('../routes/pagamentos-antecipados'));
app.use('/medicoes', require('../routes/medicoes'));

test('versões antigas não conseguem acionar o recálculo geral', async () => {
  const server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const resposta = await fetch(`http://127.0.0.1:${server.address().port}/medicoes/atualizar-tudo`, { method: 'POST' });
    assert.equal(resposta.status, 410);
    assert.match((await resposta.json()).erro, /desativado/);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('colunas editáveis refletem na planilha e no desconto da medição e respeitam bloqueio', async () => {
  const server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = async path => (await fetch(base + path)).json();
  const editar = (coluna, valor) => fetch(`${base}/pagamentos/celula`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ colaborador_id: 1, mes_ciclo: '2026-12', coluna, valor })
  });
  try {
    let planilha = await get('/pagamentos/planilha?mes=2026-12');
    assert.equal(planilha.CPF[0].ferias, 300);
    assert.equal(planilha.CPF[0].decimo_terceiro, 500);
    assert.equal(planilha.CPF[0].consignado, 150);
    let medicao = (await get('/medicoes/gerar?mes=2026-12'))[0];
    assert.equal(medicao.itens[0].quantidade, 0.5);
    assert.equal(medicao.valor_vale, 1970);
    assert.equal(medicao.valor_liquido, 3030);
    assert.equal((await editar('ferias', 350)).status, 200);
    assert.equal((await editar('decimo_terceiro', 600)).status, 200);
    assert.equal((await editar('consignado', 80)).status, 200);
    planilha = await get('/pagamentos/planilha?mes=2026-12');
    assert.equal(planilha.CPF[0].ferias, 350);
    assert.equal(planilha.CPF[0].decimo_terceiro, 600);
    assert.equal(planilha.CPF[0].consignado, 80);
    medicao = (await get('/medicoes/gerar?mes=2026-12'))[0];
    assert.equal(medicao.valor_vale, 2050);
    assert.equal(medicao.detalhe_pagamento.consignado, 80);
    assert.equal(medicao.valor_liquido, 2950);
    pago = true;
    medicao = (await get('/medicoes/gerar?mes=2026-12'))[0];
    assert.equal(medicao.itens[0].quantidade, 1);
    assert.equal((await editar('consignado', 100)).status, 400);
    assert.equal(pagamento.consignado_manual, 80);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
