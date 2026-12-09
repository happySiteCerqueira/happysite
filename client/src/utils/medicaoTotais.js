export function calcularTotaisMedicao(linhas) {
  return linhas.reduce((totais, item) => {
    const mesAnterior = Number(item.detalhe_pagamento?.mes_anterior || 0);
    const valorLiquido = Number(item.valor_liquido);

    totais.geral += Number(item.valor_bruto) + Number(item.valor_vale) - mesAnterior;
    if (valorLiquido > 0) totais.aReceber += valorLiquido;
    return totais;
  }, { geral: 0, aReceber: 0 });
}
