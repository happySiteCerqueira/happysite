const test = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');

const gravacoes = [];
const membros = [{ colaborador_id: 1 }, { colaborador_id: 2 }];

function mock(caminho, exports) {
  const id = require.resolve(caminho);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

mock('../db/database', {
  async all(sql) {
    if (sql.includes('FROM obra_servico_grupo_membros')) return membros;
    return [];
  },
  async get(sql) {
    if (sql.includes('FROM obra_servicos')) return { id: 10, valor_unitario: 100 };
    if (sql.includes('FROM obra_servico_grupos')) return { id: 5 };
    return undefined;
  },
  async run(sql, ...params) {
    gravacoes.push({ sql, params });
    return { changes: 1 };
  },
  async transaction(callback) {
    return callback(this);
  }
});
mock('../utils/auth', {
  autenticar(req, res, next) { req.usuario = { id: 1, perfil: 'ADM' }; next(); },
  permitir() { return (req, res, next) => next(); }
});
mock('../utils/auditoria', { async registrar() {}, async registrarSnapshot() {} });
mock('../utils/recalculoAutomatico', { recalcularServicoEmSegundoPlano() {} });

const app = express();
app.use(express.json());
app.use('/obras', require('../routes/obras'));

test('divide a quantidade e o valor igualmente entre os membros do grupo', async () => {
  gravacoes.length = 0;
  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });

  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/obras/servicos/10/celulas`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        celula_key: 'apto-701',
        grupo_id: 5,
        mes_ciclo: '2026-12',
        quantidade: 1
      })
    });

    assert.equal(response.status, 200);
    const inserts = gravacoes.filter(g => g.sql.includes('INSERT INTO obra_servico_celulas'));
    assert.equal(inserts.length, 2);
    assert.deepEqual(inserts.map(g => g.params[5]), [0.5, 0.5]);
    assert.deepEqual(inserts.map(g => g.params[6]), [50, 50]);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});

test('salva a quantidade apenas nas células selecionadas', async () => {
  gravacoes.length = 0;
  const server = await new Promise(resolve => {
    const instance = app.listen(0, '127.0.0.1', () => resolve(instance));
  });
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/obras/servicos/10/quantidades-em-lote`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ celulas: ['terreo-0', 'apto-b0-a1-0'], quantidade: 0.5 })
    });
    assert.equal(response.status, 200);
    assert.deepEqual(gravacoes.map(g => g.params), [
      ['10', 'terreo-0', 0.5], ['10', 'apto-b0-a1-0', 0.5]
    ]);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
