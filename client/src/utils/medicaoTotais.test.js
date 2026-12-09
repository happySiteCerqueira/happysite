import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularTotaisMedicao } from './medicaoTotais.js';

test('soma o maior entre produção com diárias e holerite de cada pessoa', () => {
  const totais = calcularTotaisMedicao([
    {
      valor_bruto: 1100, valor_liquido: 400, status: 'PENDENTE',
      detalhe_pagamento: { vale: 200, fgts: 50, taxa: 20, pagto: 100, ferias: 80, decimo_terceiro: 30, consignado: 20, vale_extra: 500, mes_anterior: 300 }
    },
    {
      valor_bruto: 200, valor_liquido: -400, status: 'PENDENTE',
      detalhe_pagamento: { vale: 100, fgts: 50, taxa: 20, pagto: 200, ferias: 100, decimo_terceiro: 100, consignado: 30 }
    },
    { valor_bruto: 300, valor_liquido: 300, status: 'PENDENTE', detalhe_pagamento: null }
  ]);
  assert.deepEqual(totais, { geral: 2000, acerto: 700, aPagar: 700 });
});

test('acerto inclui valores positivos pagos; a pagar inclui apenas os não pagos', () => {
  const totais = calcularTotaisMedicao([
    { valor_bruto: 100, valor_vale: 0, valor_liquido: 100, status: 'PAGO' },
    { valor_bruto: 20, valor_vale: 50, valor_liquido: -30, status: 'PENDENTE' },
    { valor_bruto: 50, valor_vale: 0, valor_liquido: 50, status: 'APROVADO' },
    { valor_bruto: 25, valor_vale: 0, valor_liquido: 25, status: 'PENDENTE' },
    { valor_bruto: 0, valor_vale: 0, valor_liquido: 0, status: 'PENDENTE' }
  ]);
  assert.equal(totais.acerto, 175);
  assert.equal(totais.aPagar, 75);
  assert.deepEqual(calcularTotaisMedicao([]), { geral: 0, acerto: 0, aPagar: 0 });
});
