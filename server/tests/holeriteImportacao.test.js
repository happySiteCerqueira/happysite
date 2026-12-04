const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

function mock(caminho, exports) {
  const id = require.resolve(caminho);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

const salario = { id: 1, consignado_manual: 99, vale_ex_rh: 50 };
let complementar;
let pago = false;
const trx = {
  async get(sql) {
    if (sql.includes('FROM colaboradores')) return { id: 1, nome: 'Pessoa Exemplo' };
    if (sql.includes('FROM pagamentos_antecipados')) return salario;
    throw new Error(`SQL inesperado: ${sql}`);
  },
  async run(sql, ...params) {
    if (sql.includes('INSERT INTO holerite_complementar')) {
      complementar = { tipo: params[2], vale: params[3], fgts: params[4], taxa: params[5], pagto: params[6], consignado: params[7] };
    } else if (sql.includes('SET consignado_manual = NULL')) {
      salario.consignado_manual = null;
    } else if (sql.includes('UPDATE pagamentos_antecipados SET vale =')) {
      [salario.vale, salario.fgts, salario.taxa, salario.pagto, salario.consignado] = params;
      salario.consignado_manual = null;
    } else {
      throw new Error(`SQL inesperado: ${sql}`);
    }
  }
};
mock('../db/database', {
  async all(sql) {
    if (sql.includes('FROM medicoes')) return pago ? [{ colaborador_id: 1, status: 'PAGO' }] : [];
    throw new Error(`SQL inesperado: ${sql}`);
  },
  async transaction(fn) { await fn(trx); }
});
mock('../utils/auth', { autenticar(req, res, next) { req.usuario = { id: 1, perfil: 'ADM' }; next(); } });
mock('../utils/permissaoModulo', { permissaoModulo() { return (req, res, next) => next(); } });
mock('../utils/auditoria', { async registrar() {} });
const app = express();
app.use(express.json());
app.use('/conciliacao', require('../routes/conciliacao'));

test('importação separa os holerites e preserva o Vale Ex RH', async () => {
  const server = await new Promise(resolve => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const url = `http://127.0.0.1:${server.address().port}/conciliacao/importar/confirmar`;
  const importar = async (tipo, valores) => {
    const res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mes_ciclo: '2026-12', tipo, itens: [{ colaborador_id: 1, valores }] })
    });
    assert.equal(res.status, 200);
    return res.json();
  };
  try {
    await importar('SALARIO', { vale: 100, fgts: 50, taxa: 10, pagto: 840, consignado: 695.82 });
    assert.equal(salario.consignado, 695.82);
    assert.equal(salario.consignado_manual, null);
    assert.equal(salario.vale_ex_rh, 50);
    salario.consignado_manual = 123;
    await importar('DECIMO_TERCEIRO', { vale: 0, fgts: 20, taxa: 0, pagto: 480, consignado: 30 });
    assert.deepEqual(complementar, { tipo: 'DECIMO_TERCEIRO', vale: 0, fgts: 20, taxa: 0, pagto: 480, consignado: 30 });
    assert.equal(salario.pagto, 840);
    assert.equal(salario.consignado, 695.82);
    assert.equal(salario.consignado_manual, null);
    assert.equal(salario.vale_ex_rh, 50);
    pago = true;
    const resultado = await importar('SALARIO', { consignado: 1 });
    assert.equal(resultado.total_aplicados, 0);
    assert.equal(salario.consignado, 695.82);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
