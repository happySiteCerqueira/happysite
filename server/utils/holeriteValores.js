function totalComplementar(linha) {
  if (!linha) return 0;
  return linha.total_manual !== null && linha.total_manual !== undefined
    ? Number(linha.total_manual)
    : Number(linha.vale || 0) + Number(linha.fgts || 0) + Number(linha.taxa || 0) + Number(linha.pagto || 0);
}

function totalConsignado(lancamento, complementares) {
  if (lancamento && lancamento.consignado_manual !== null && lancamento.consignado_manual !== undefined) {
    return Number(lancamento.consignado_manual);
  }
  return Number(lancamento?.consignado || 0)
    + complementares.reduce((s, c) => s + Number(c.consignado || 0), 0);
}

module.exports = { totalComplementar, totalConsignado };
