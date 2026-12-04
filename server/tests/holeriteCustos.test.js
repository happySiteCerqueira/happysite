const test = require('node:test');
const assert = require('node:assert/strict');

const dbPath = require.resolve('../db/database');
const asoPath = require.resolve('../utils/asoCusto');
const salario = { colaborador_id: 1, valor: 1000, consignado: 100, consignado_manual: null };
const complementares = [
  { colaborador_id: 1, tipo: 'FERIAS', valor: 300, consignado: 20 },
  { colaborador_id: 1, tipo: 'DECIMO_TERCEIRO', valor: 500, consignado: 30 }
];
require.cache[dbPath] = {
  id: dbPath, filename: dbPath, loaded: true,
  exports: {
    async all(sql) {
      if (sql.includes('FROM pagamentos_antecipados')) return [salario];
      if (sql.includes('FROM holerite_complementar')) return complementares;
      if (sql.includes('FROM obra_servico_celulas')) return [{ colaborador_id: 1, valor: 1200 }];
      if (sql.includes('FROM colaboradores c LEFT JOIN obras')) {
        return [{ id: 1, nome: 'Pessoa Exemplo', tipo: 'CPF', participa_producao: true, obra_id: 1, obra_nome: 'Obra Exemplo' }];
      }
      return [];
    }
  }
};
require.cache[asoPath] = {
  id: asoPath, filename: asoPath, loaded: true,
  exports: { async obterConfigAdmissao() { return { data_inicio_vigencia: '2026-01-01', valor_aso: 0, valor_treinamento: 0 }; } }
};
const { calcularCustosMes } = require('../utils/gastosCustos');

test('centro de custo soma consignado ao holerite e rateia somente o excedente', async () => {
  const { colaboradores } = await calcularCustosMes('2026-12');
  assert.equal(colaboradores[0].holerite_consignado, 150);
  assert.equal(colaboradores[0].holerite_recebido, 1950);
  assert.equal(colaboradores[0].holerite_custo, 750);
  salario.consignado_manual = 50;
  const ajustado = await calcularCustosMes('2026-12');
  assert.equal(ajustado.colaboradores[0].holerite_recebido, 1850);
  assert.equal(ajustado.colaboradores[0].holerite_custo, 650);
});
