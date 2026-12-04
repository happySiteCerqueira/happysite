const test = require('node:test');
const assert = require('node:assert/strict');
const { extrairConsignado, agruparVias } = require('../utils/parserHolerite');
const { totalComplementar, totalConsignado } = require('../utils/holeriteValores');

test('soma apenas as parcelas da rubrica 7305, inclusive na continuação', () => {
  const fragmentos = [
    'Crédito do trabalhador 7305\n89,18 Nº 123\nContinua na próxima página...\nTotais',
    'RECIBO DE PAGAMENTO DE SALÁRIO\nNovembro/2026\n03132\n606,64 Nº 456\nSALÁRIO LÍQUIDO R$ 2.109,00'
  ];
  assert.equal(extrairConsignado(fragmentos), 695.82);
  assert.equal(extrairConsignado(['Crédito do trabalhador 7305\n100,00 Nº 123\n200,00 Nº 456\nOutro desconto 7306\n300,00 Nº 789']), 300);
  assert.equal(extrairConsignado(['Outro desconto 7306\n300,00 Nº 789']), 0);
});

test('avisa quando a rubrica existe mas seus valores ou continuação não são identificados', () => {
  assert.throws(() => extrairConsignado(['Crédito do trabalhador 7305\ntexto não reconhecido']), /7305/);
  assert.throws(() => extrairConsignado(['Crédito do trabalhador 7305\n89,18 Nº 123\nContinua na próxima página...']), /7305/);
});

test('não duplica vias idênticas nem descarta vias com parcelas diferentes', () => {
  const via = valor => `RECIBO DE PAGAMENTO DE SALÁRIO\nNome do Colaborador\n000001 PESSOA EXEMPLO\nCrédito do trabalhador 7305\n${valor} Nº 123`;
  const mesma = agruparVias([{ pagina: 1, via: via('100,00') }, { pagina: 1, via: via('100,00') }]);
  assert.equal(mesma[0].cod_7305, 100);
  const diferentes = agruparVias([{ pagina: 1, via: via('100,00') }, { pagina: 2, via: via('200,00') }]);
  assert.equal(diferentes[0].cod_7305, 300);
});

test('ajustes manuais substituem os totais importados sem perder os componentes', () => {
  const ferias = { vale: 100, fgts: 50, taxa: 10, pagto: 840, consignado: 20, total_manual: null };
  const decimo = { vale: 0, fgts: 20, taxa: 0, pagto: 480, consignado: 30, total_manual: 600 };
  const salario = { consignado: 50, consignado_manual: null };
  assert.equal(totalComplementar(ferias), 1000);
  assert.equal(totalComplementar(decimo), 600);
  assert.equal(totalConsignado(salario, [ferias, decimo]), 100);
  assert.equal(totalConsignado({ ...salario, consignado_manual: 0 }, [ferias, decimo]), 0);
  assert.equal(totalConsignado({ ...salario, consignado_manual: 175 }, [ferias, decimo]), 175);
});
