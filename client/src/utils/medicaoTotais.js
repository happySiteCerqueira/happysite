export function calcularTotaisMedicao(linhas) {
  return linhas.reduce((totais, item) => {
    const detalhe = item.detalhe_pagamento || {};
    const holerite = ['vale', 'fgts', 'taxa', 'pagto', 'ferias', 'decimo_terceiro', 'consignado']
      .reduce((soma, campo) => soma + Number(detalhe[campo] || 0), 0);
    const valorLiquido = Number(item.valor_liquido);

    totais.geral += Math.max(Number(item.valor_bruto), holerite);
    if (valorLiquido > 0) {
      totais.acerto += valorLiquido;
      if (item.status !== 'PAGO') totais.aPagar += valorLiquido;
    }
    return totais;
  }, { geral: 0, acerto: 0, aPagar: 0 });
}
