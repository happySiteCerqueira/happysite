import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularTotaisMedicao } from './medicaoTotais.js';

test('soma bruto e pagamentos do mês, sem incluir saldo do mês anterior', () => {
  const totais = calcularTotaisMedicao([
    { valor_bruto: 1100, valor_vale: 450, valor_liquido: 650, detalhe_pagamento: { mes_anterior: 50 } },
    { valor_bruto: 200, valor_vale: -30, valor_liquido: 230, detalhe_pagamento: null }
  ]);
  assert.deepEqual(totais, { geral: 1670, aReceber: 880 });
});

test('soma apenas líquidos positivos, independentemente do status', () => {
  const totais = calcularTotaisMedicao([
    { valor_bruto: 100, valor_vale: 0, valor_liquido: 100, status: 'PAGO' },
    { valor_bruto: 20, valor_vale: 50, valor_liquido: -30, status: 'PENDENTE' },
    { valor_bruto: 0, valor_vale: 0, valor_liquido: 0, status: 'APROVADO' }
  ]);
  assert.equal(totais.aReceber, 100);
  assert.deepEqual(calcularTotaisMedicao([]), { geral: 0, aReceber: 0 });
});
