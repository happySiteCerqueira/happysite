const express = require('express');
const db = require('../db/database');
const XLSX = require('xlsx');
const { autenticar, permitir } = require('../utils/auth');
const { registrar, registrarSnapshot } = require('../utils/auditoria');
const { recalcularServicoEmSegundoPlano } = require('../utils/recalculoAutomatico');

const router = express.Router();


router.use(autenticar);

// CERQUEIRA (matriz) é só um centro de custo: qualquer alteração em /obras/:id/... (editar,
// finalizar, excluir, criar serviços, marcar células) é recusada. GET continua livre.
router.use('/:id', async (req, res, next) => {
  if (req.method === 'GET' || !/^\d+$/.test(req.params.id)) return next();
  const obra = await db.get('SELECT eh_matriz FROM obras WHERE id = ?', req.params.id);
  if (obra && obra.eh_matriz) {
    return res.status(403).json({ erro: 'CERQUEIRA é o centro administrativo da matriz e não pode ser alterada como obra.' });
  }
  next();
});
// ---- Trava definitiva de ciclo pago ----
//
// Regra de negócio: um mês cujo pagamento já foi liquidado (medicoes.status = 'PAGO') não pode
// mais ser alterado. Antes isso era garantido só pelo recálculo automático, que preservava os
// meses pagos — mas a marcação/desmarcação em si ainda passava, e o valor da célula mudava.
// Agora a API rejeita a requisição logo na entrada, com 403, sem tocar no banco.

// Descobre TODOS os colaboradores afetados por uma operação de célula: tanto os que estão sendo
// marcados agora (individual, grupo ou equipe avulsa) quanto os que já estavam gravados naquela
// célula/mês — porque desmarcar ou substituir também altera o que essas pessoas receberiam.
async function colaboradoresEnvolvidos(servicoId, celulaKey, mesCiclo, payload) {
  const ids = new Set();

  const jaMarcados = await db.all(
    'SELECT colaborador_id FROM obra_servico_celulas WHERE obra_servico_id = ? AND celula_key = ? AND mes_ciclo = ?',
    servicoId, celulaKey, mesCiclo
  );
  jaMarcados.forEach(l => { if (l.colaborador_id) ids.add(l.colaborador_id); });

  if (payload.colaborador_id) ids.add(Number(payload.colaborador_id));

  if (Array.isArray(payload.colaboradores)) {
    payload.colaboradores.forEach(c => {
      const id = typeof c === 'object' ? c.colaborador_id : c;
      if (id) ids.add(Number(id));
    });
  }

  if (payload.grupo_id) {
    const membros = await db.all('SELECT colaborador_id FROM obra_servico_grupo_membros WHERE grupo_id = ?', payload.grupo_id);
    membros.forEach(m => ids.add(m.colaborador_id));
  }

  return [...ids];
}

// Responde 403 e devolve true se QUALQUER um dos colaboradores já tem medição paga no mês.
// A rota que chama precisa encerrar imediatamente com `return`.
async function bloquearSeCicloPago(res, colaboradorIds, mesCiclo) {
  if (!colaboradorIds || colaboradorIds.length === 0) return false;

  const marcadores = colaboradorIds.map(() => '?').join(',');
  const pago = await db.get(
    `SELECT m.colaborador_id, c.nome
     FROM medicoes m JOIN colaboradores c ON c.id = m.colaborador_id
     WHERE m.colaborador_id IN (${marcadores}) AND m.mes_ciclo = ? AND m.status = 'PAGO'
     LIMIT 1`,
    ...colaboradorIds, mesCiclo
  );

  if (pago) {
    res.status(403).json({
      erro: `Ciclo fechado: a medição de ${pago.nome} em ${mesCiclo} já foi PAGA e não pode ser alterada.`,
      codigo: 'CICLO_PAGO',
      colaborador_id: pago.colaborador_id
    });
    return true;
  }
  return false;
}

// ---- Serviços padrão (globais, usados como template ao criar novas obras) ----
router.get('/servicos-padrao', async (req, res) => {
  res.json(await db.all('SELECT * FROM servicos_padrao ORDER BY ordem, id'));
});

router.post('/servicos-padrao', permitir('RH', 'ADM'), async (req, res) => {
  const { nome } = req.body;
  if (!nome) return res.status(400).json({ erro: 'Nome é obrigatório' });
  const maxRow = await db.get('SELECT MAX(ordem) m FROM servicos_padrao');
  const max = maxRow.m || 0;
  try {
    const info = await db.run('INSERT INTO servicos_padrao (nome, ordem) VALUES (?,?)', nome, max + 1);
    await registrar(req.usuario.id, 'CRIAR', 'servicos_padrao', info.lastInsertRowid, { nome });
    res.json({ id: info.lastInsertRowid });
  } catch (e) {
    res.status(400).json({ erro: 'Esse serviço já existe' });
  }
});

router.delete('/servicos-padrao/:id', permitir('ADM'), async (req, res) => {
  await db.run('DELETE FROM servicos_padrao WHERE id = ?', req.params.id);
  await registrar(req.usuario.id, 'EXCLUIR', 'servicos_padrao', req.params.id, {});
  res.json({ ok: true });
});

function parseObra(o) {
  if (!o) return o;

  return {
    ...o,
    tem_transicao: !!o.tem_transicao,
    tem_atico: !!o.tem_atico,
    tem_caixa_dagua: !!o.tem_caixa_dagua,
    itens_terreo: JSON.parse(o.itens_terreo || '[]'),
    itens_cobertura: JSON.parse(o.itens_cobertura || '[]'),
    blocos_pavimentos: JSON.parse(o.blocos_pavimentos || '[]'),
    eh_matriz: !!o.eh_matriz
  };
}

router.get('/', async (req, res) => {
  const { status } = req.query; // status: 'ativas' (default) | 'finalizadas' | 'excluidas' | 'todas'
  let sql = 'SELECT * FROM obras WHERE 1=1';
  // CERQUEIRA (matriz) não é prédio: só entra na lista quando a tela financeira pede (?matriz=1),
  // para poder lançar custos nela. Telas de engenharia nunca a veem.
  if (req.query.matriz !== '1') sql += ' AND eh_matriz = 0';
  if (status === 'finalizadas') sql += " AND status = 'FINALIZADA'";
  else if (status === 'excluidas') sql += " AND status = 'EXCLUIDA'";
  else if (status === 'todas') sql += '';
  else sql += " AND status NOT IN ('FINALIZADA', 'EXCLUIDA')"; // 'ativas' (default)
  sql += ' ORDER BY criado_em DESC';
  const obras = await db.all(sql);
  res.json(obras.map(parseObra));
});



router.get('/:id', async (req, res) => {
  const obra = await db.get('SELECT * FROM obras WHERE id = ?', req.params.id);
  if (!obra) return res.status(404).json({ erro: 'Obra não encontrada' });
  const servicos = await db.all('SELECT * FROM obra_servicos WHERE obra_id = ? AND excluido = 0 ORDER BY ordem, id', req.params.id);
  res.json({ ...parseObra(obra), servicos });
});


router.post('/', permitir('RH'), async (req, res) => {
  const b = req.body;
  if (!b.nome) return res.status(400).json({ erro: 'Nome da obra é obrigatório' });

  const info = await db.run(`INSERT INTO obras
    (nome, endereco, cidade, estado, tem_transicao, terreo_tipo, terreo_qtd_apto, fundacao_etapas,
     tem_atico, tem_caixa_dagua, itens_terreo, itens_cobertura, blocos_pavimentos, numeracao_apto)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    b.nome, b.endereco || null,
    // Cidade/UF alimentam o fecho dos documentos formais (ex: termo de advertência).
    (b.cidade || '').trim() || null,
    (b.estado || '').trim().toUpperCase() || null,
    b.tem_transicao ? 1 : 0,
    b.terreo_tipo || 'estacionamento',
    b.terreo_qtd_apto || 0,
    b.fundacao_etapas || 1,
    b.tem_atico ? 1 : 0,
    b.tem_caixa_dagua ? 1 : 0,
    JSON.stringify(b.itens_terreo || []),
    JSON.stringify(b.itens_cobertura || []),
    JSON.stringify(b.blocos_pavimentos || []),
    b.numeracao_apto || 'centena'
  );


  const obraId = info.lastInsertRowid;

  // Serviço "ADM" em TODA obra nova: não se mede onde foi executado, apenas quem recebeu e
  // quanto. ordem = -1 deixa-o como primeira aba; valor_manual = TRUE impede que o recálculo
  // automático zere os valores digitados (ver utils/recalculoAutomatico.js).
  await db.run(
    `INSERT INTO obra_servicos (obra_id, nome, modo_medicao, valor_unitario, unidade, ordem, valor_manual)
     VALUES (?, 'ADM', 'apartamento', 0, 'un', -1, TRUE)`,
    obraId
  );

  // Cria automaticamente as abas de serviços padrão vinculadas à obra
  const servicosPadrao = await db.all('SELECT * FROM servicos_padrao ORDER BY ordem');
  for (const s of servicosPadrao) {
    await db.run(
      'INSERT INTO obra_servicos (obra_id, nome, modo_medicao, valor_unitario, unidade) VALUES (?,?,?,?,?)',
      obraId, s.nome, 'apartamento', 0, 'un'
    );
  }

  await registrar(req.usuario.id, 'CRIAR', 'obras', obraId, b);
  res.json({ id: obraId });
});

router.put('/:id', permitir('ADM'), async (req, res) => {
  const id = req.params.id;
  const atual = await db.get('SELECT * FROM obras WHERE id = ?', id);
  if (!atual) return res.status(404).json({ erro: 'Obra não encontrada' });
  const b = req.body;

  await db.run(`UPDATE obras SET nome=?, endereco=?, cidade=?, estado=?, tem_transicao=?, terreo_tipo=?, terreo_qtd_apto=?,
    fundacao_etapas=?, tem_atico=?, tem_caixa_dagua=?, itens_terreo=?, itens_cobertura=?, blocos_pavimentos=?, numeracao_apto=?, status=?
    WHERE id=?`,
    b.nome ?? atual.nome,
    b.endereco ?? atual.endereco,
    b.cidade !== undefined ? ((b.cidade || '').trim() || null) : atual.cidade,
    b.estado !== undefined ? ((b.estado || '').trim().toUpperCase() || null) : atual.estado,
    b.tem_transicao !== undefined ? (b.tem_transicao ? 1 : 0) : atual.tem_transicao,
    b.terreo_tipo ?? atual.terreo_tipo,
    b.terreo_qtd_apto ?? atual.terreo_qtd_apto,
    b.fundacao_etapas ?? atual.fundacao_etapas,
    b.tem_atico !== undefined ? (b.tem_atico ? 1 : 0) : atual.tem_atico,
    b.tem_caixa_dagua !== undefined ? (b.tem_caixa_dagua ? 1 : 0) : atual.tem_caixa_dagua,
    b.itens_terreo ? JSON.stringify(b.itens_terreo) : atual.itens_terreo,
    b.itens_cobertura ? JSON.stringify(b.itens_cobertura) : atual.itens_cobertura,
    b.blocos_pavimentos ? JSON.stringify(b.blocos_pavimentos) : atual.blocos_pavimentos,
    b.numeracao_apto ?? atual.numeracao_apto,
    b.status ?? atual.status,
    id
  );


  await registrar(req.usuario.id, 'EDITAR', 'obras', id, b);
  res.json({ ok: true });
});

router.delete('/:id', permitir('ADM'), async (req, res) => {
  await db.run('DELETE FROM obras WHERE id = ?', req.params.id);
  await registrar(req.usuario.id, 'EXCLUIR', 'obras', req.params.id, {});
  res.json({ ok: true });
});

// Finaliza a obra (concluída) — permanece no histórico, some da lista de obras "ativas"
router.put('/:id/finalizar', permitir('RH', 'ADM'), async (req, res) => {
  const obra = await db.get('SELECT * FROM obras WHERE id = ?', req.params.id);
  if (!obra) return res.status(404).json({ erro: 'Obra não encontrada' });
  await db.run("UPDATE obras SET status = 'FINALIZADA' WHERE id = ?", req.params.id);
  await registrar(req.usuario.id, 'FINALIZAR', 'obras', req.params.id, {});
  res.json({ ok: true });
});

// Reativa uma obra finalizada, voltando para 'ATIVA'
router.put('/:id/reativar', permitir('RH', 'ADM'), async (req, res) => {
  const obra = await db.get('SELECT * FROM obras WHERE id = ?', req.params.id);
  if (!obra) return res.status(404).json({ erro: 'Obra não encontrada' });
  await db.run("UPDATE obras SET status = 'ATIVA' WHERE id = ?", req.params.id);
  await registrar(req.usuario.id, 'REATIVAR', 'obras', req.params.id, {});
  res.json({ ok: true });
});

// Move a obra para a "lixeira" (status = 'EXCLUIDA'). Não apaga nenhum dado do banco — a obra
// some das abas "Ativas"/"Finalizadas" e passa a aparecer na aba "Excluídas", de onde pode ser
// restaurada ou, só então, apagada definitivamente. Restrito ao ADM.
router.delete('/:id/definitivo', permitir('ADM'), async (req, res) => {
  const obra = await db.get('SELECT * FROM obras WHERE id = ?', req.params.id);
  if (!obra) return res.status(404).json({ erro: 'Obra não encontrada' });
  if (req.query.confirmar !== 'true') {
    return res.status(400).json({ erro: 'Confirmação obrigatória. A obra será movida para a Lixeira (aba "Excluídas"), de onde ainda pode ser restaurada.' });
  }
  await db.run("UPDATE obras SET status = 'EXCLUIDA' WHERE id = ?", req.params.id);
  await registrar(req.usuario.id, 'MOVER_LIXEIRA', 'obras', req.params.id, { nome: obra.nome });
  res.json({ ok: true });
});

// Restaura uma obra que estava na lixeira (status 'EXCLUIDA'), voltando para 'ATIVA'.
router.put('/:id/restaurar', permitir('ADM'), async (req, res) => {
  const obra = await db.get('SELECT * FROM obras WHERE id = ?', req.params.id);
  if (!obra) return res.status(404).json({ erro: 'Obra não encontrada' });
  await db.run("UPDATE obras SET status = 'ATIVA' WHERE id = ?", req.params.id);
  await registrar(req.usuario.id, 'RESTAURAR_LIXEIRA', 'obras', req.params.id, { nome: obra.nome });
  res.json({ ok: true });
});

// Exclui PERMANENTEMENTE a obra e todos os dados vinculados (serviços, marcações, quantidades,
// rótulos, medições, etc. — via ON DELETE CASCADE já configurado no schema). Ação irreversível,
// só pode ser feita a partir da lixeira (status 'EXCLUIDA'), por isso exige confirmação explícita
// (?confirmar=true) e é restrita ao ADM.
router.delete('/:id/permanente', permitir('ADM'), async (req, res) => {
  const obra = await db.get('SELECT * FROM obras WHERE id = ?', req.params.id);
  if (!obra) return res.status(404).json({ erro: 'Obra não encontrada' });
  if (obra.status !== 'EXCLUIDA') {
    return res.status(400).json({ erro: 'Só é possível excluir permanentemente obras que já estejam na Lixeira.' });
  }
  if (req.query.confirmar !== 'true') {
    return res.status(400).json({ erro: 'Confirmação obrigatória. Esta ação apaga TODOS os dados da obra (serviços, marcações, medições) e não pode ser desfeita.' });
  }
  await db.run('DELETE FROM obras WHERE id = ?', req.params.id);
  await registrar(req.usuario.id, 'EXCLUIR_DEFINITIVO', 'obras', req.params.id, { nome: obra.nome });
  res.json({ ok: true });
});



// ---- Serviços da obra (abas) ----

router.get('/:id/servicos', async (req, res) => {
  // excluido = 0: serviços removidos logicamente não aparecem como aba da obra.
  const servicos = await db.all('SELECT * FROM obra_servicos WHERE obra_id = ? AND excluido = 0 ORDER BY ordem, id', req.params.id);
  res.json(servicos);
});

router.post('/:id/servicos', permitir('RH', 'ADM'), async (req, res) => {
  const { nome, modo_medicao, valor_unitario, unidade } = req.body;
  if (!nome) return res.status(400).json({ erro: 'Nome do serviço é obrigatório' });
  const maxRow = await db.get('SELECT MAX(ordem) m FROM obra_servicos WHERE obra_id = ?', req.params.id);
  const novaOrdem = (maxRow.m === null ? -1 : maxRow.m) + 1;
  const info = await db.run(
    'INSERT INTO obra_servicos (obra_id, nome, modo_medicao, valor_unitario, unidade, ordem) VALUES (?,?,?,?,?,?)',
    req.params.id, nome, modo_medicao || 'apartamento', valor_unitario || 0, unidade || 'un', novaOrdem
  );
  await registrar(req.usuario.id, 'CRIAR', 'obra_servicos', info.lastInsertRowid, req.body);
  res.json({ id: info.lastInsertRowid });
});

// Reordenar as abas de serviço de uma obra (drag-and-drop no front).
// body: { ids: number[] } -> lista completa dos IDs de obra_servicos na ordem desejada.
router.put('/:id/servicos/reordenar', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const { ids } = req.body;
  if (!Array.isArray(ids)) return res.status(400).json({ erro: 'Lista de ids é obrigatória' });
  for (let index = 0; index < ids.length; index++) {
    await db.run('UPDATE obra_servicos SET ordem = ? WHERE id = ? AND obra_id = ?', index, ids[index], req.params.id);
  }
  await registrar(req.usuario.id, 'REORDENAR_SERVICOS', 'obras', req.params.id, { ids });
  res.json({ ok: true });
});


router.put('/servicos/:servicoId', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const id = req.params.servicoId;
  const atual = await db.get('SELECT * FROM obra_servicos WHERE id = ?', id);
  if (!atual) return res.status(404).json({ erro: 'Serviço não encontrado' });
  const b = req.body;
  await db.run('UPDATE obra_servicos SET nome=?, modo_medicao=?, modo_execucao=?, valor_unitario=?, unidade=?, ativo=? WHERE id=?',
    b.nome ?? atual.nome,
    b.modo_medicao ?? atual.modo_medicao,
    b.modo_execucao ?? atual.modo_execucao,
    b.valor_unitario ?? atual.valor_unitario,
    b.unidade ?? atual.unidade,
    b.ativo === undefined ? atual.ativo : (b.ativo ? 1 : 0),
    id
  );
  await registrar(req.usuario.id, 'EDITAR', 'obra_servicos', id, b);

  // Se o valor unitário mudou, as marcações já lançadas ficaram com o preço antigo gravado.
  // Recalcula automaticamente (em segundo plano) em vez de depender de alguém clicar em
  // "Atualizar tudo". Meses já pagos são preservados pela própria função.
  if (b.valor_unitario !== undefined && Number(b.valor_unitario) !== Number(atual.valor_unitario)) {
    recalcularServicoEmSegundoPlano(id);
  }

  res.json({ ok: true });
});

// ---- Grupos de execução (quando modo_execucao = 'grupo') ----

router.get('/servicos/:servicoId/grupos', async (req, res) => {
  const grupos = await db.all('SELECT * FROM obra_servico_grupos WHERE obra_servico_id = ? ORDER BY id', req.params.servicoId);
  const membros = await db.all(`
    SELECT gm.grupo_id, c.* FROM obra_servico_grupo_membros gm
    JOIN colaboradores c ON c.id = gm.colaborador_id
    WHERE gm.grupo_id IN (SELECT id FROM obra_servico_grupos WHERE obra_servico_id = ?)
  `, req.params.servicoId);
  const resultado = grupos.map(g => ({
    ...g,
    membros: membros.filter(m => m.grupo_id === g.id)
  }));
  res.json(resultado);
});

router.post('/servicos/:servicoId/grupos', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const { nome_grupo } = req.body;
  if (!nome_grupo) return res.status(400).json({ erro: 'Nome do grupo é obrigatório' });
  const info = await db.run('INSERT INTO obra_servico_grupos (obra_servico_id, nome_grupo) VALUES (?,?)',
    req.params.servicoId, nome_grupo);
  await registrar(req.usuario.id, 'CRIAR_GRUPO', 'obra_servico_grupos', info.lastInsertRowid, { nome_grupo });
  res.json({ id: info.lastInsertRowid });
});

router.delete('/grupos/:grupoId', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  await db.run('DELETE FROM obra_servico_grupos WHERE id = ?', req.params.grupoId);
  await registrar(req.usuario.id, 'EXCLUIR_GRUPO', 'obra_servico_grupos', req.params.grupoId, {});
  res.json({ ok: true });
});

// Atualiza a cor do grupo, propagando para todas as "cópias" vinculadas em outras obras
// (mesma lógica de sincronização usada para membros — ver idsGruposVinculados logo abaixo).
router.put('/grupos/:grupoId/cor', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const { cor } = req.body;
  if (!cor || !/^#[0-9a-fA-F]{6}$/.test(cor)) return res.status(400).json({ erro: 'Cor inválida (use o formato #RRGGBB)' });

  const idsAlvo = await idsGruposVinculados(req.params.grupoId);
  if (idsAlvo.length === 0) return res.status(404).json({ erro: 'Grupo não encontrado' });
  for (const id of idsAlvo) {
    await db.run('UPDATE obra_servico_grupos SET cor = ? WHERE id = ?', cor, id);
  }
  await registrar(req.usuario.id, 'ALTERAR_COR_GRUPO', 'obra_servico_grupos', req.params.grupoId, { cor, propagado_para: idsAlvo });
  res.json({ ok: true });
});

// Retorna os ids de todos os grupos "irmãos" (mesmo vínculo) de um grupo, incluindo ele mesmo.
// Se o grupo não estiver vinculado a nenhum outro (grupo_vinculo_id null), retorna só ele mesmo.
async function idsGruposVinculados(grupoId) {
  const grupo = await db.get('SELECT * FROM obra_servico_grupos WHERE id = ?', grupoId);
  if (!grupo) return [];
  if (!grupo.grupo_vinculo_id) return [grupo.id];
  const linhas = await db.all('SELECT id FROM obra_servico_grupos WHERE grupo_vinculo_id = ?', grupo.grupo_vinculo_id);
  return linhas.map(l => l.id);
}

// Adicionar/remover membro propaga automaticamente para todos os grupos vinculados (mesmas
// pessoas em todas as obras marcadas via "Add Obras"), já que o vínculo é permanente/sincronizado.
router.post('/grupos/:grupoId/membros', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const { colaborador_id } = req.body;
  const idsAlvo = await idsGruposVinculados(req.params.grupoId);
  for (const id of idsAlvo) {
    try {
      await db.run('INSERT INTO obra_servico_grupo_membros (grupo_id, colaborador_id) VALUES (?,?)', id, colaborador_id);
    } catch (e) { /* já existe */ }
  }
  await registrar(req.usuario.id, 'ADD_MEMBRO_GRUPO', 'obra_servico_grupos', req.params.grupoId, { colaborador_id, propagado_para: idsAlvo });
  res.json({ ok: true });
});

router.delete('/grupos/:grupoId/membros/:colaboradorId', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const idsAlvo = await idsGruposVinculados(req.params.grupoId);
  for (const id of idsAlvo) {
    await db.run('DELETE FROM obra_servico_grupo_membros WHERE grupo_id = ? AND colaborador_id = ?', id, req.params.colaboradorId);
  }
  await registrar(req.usuario.id, 'REMOVER_MEMBRO_GRUPO', 'obra_servico_grupos', req.params.grupoId, { colaborador_id: req.params.colaboradorId, propagado_para: idsAlvo });
  res.json({ ok: true });
});

// ---- "Add Obras": disponibiliza um grupo em outras obras, no serviço de mesmo nome ----

// Lista as obras ativas (exceto a atual) que possuem um serviço de mesmo nome do serviço deste
// grupo, indicando quais já estão vinculadas (mesmo grupo_vinculo_id) — usado no popup com
// checkboxes para marcar em quais obras o grupo deve ficar disponível.
router.get('/grupos/:grupoId/obras-vinculadas', async (req, res) => {
  const grupo = await db.get('SELECT * FROM obra_servico_grupos WHERE id = ?', req.params.grupoId);
  if (!grupo) return res.status(404).json({ erro: 'Grupo não encontrado' });
  const servico = await db.get('SELECT * FROM obra_servicos WHERE id = ?', grupo.obra_servico_id);
  const obraAtual = await db.get('SELECT * FROM obras WHERE id = ?', servico.obra_id);

  const obrasComServico = await db.all(`
    SELECT o.id as obra_id, o.nome as obra_nome, os.id as obra_servico_id
    FROM obras o
    JOIN obra_servicos os ON os.obra_id = o.id AND os.nome = ? AND os.ativo = 1
    WHERE o.status NOT IN ('FINALIZADA','EXCLUIDA') AND o.id != ?
    ORDER BY o.nome
  `, servico.nome, obraAtual.id);

  let gruposVinculados = grupo.grupo_vinculo_id
    ? await db.all('SELECT * FROM obra_servico_grupos WHERE grupo_vinculo_id = ?', grupo.grupo_vinculo_id)
    : [grupo];
  const obraServicoIdsJaVinculados = new Set(gruposVinculados.map(g => g.obra_servico_id));

  const obras = obrasComServico.map(o => ({
    obra_id: o.obra_id,
    obra_nome: o.obra_nome,
    obra_servico_id: o.obra_servico_id,
    vinculado: obraServicoIdsJaVinculados.has(o.obra_servico_id)
  }));

  res.json({ servico_nome: servico.nome, obra_atual_nome: obraAtual.nome, obras });
});

// Define o conjunto de obras vinculadas a este grupo (substitui a seleção anterior do popup).
// Cria uma cópia do grupo (com os membros atuais) em cada obra recém-marcada, e remove a cópia
// (sem excluir o grupo original) das obras desmarcadas. O vínculo passa a ser permanente: editar
// os membros de qualquer cópia propaga automaticamente para todas (ver idsGruposVinculados).
router.put('/grupos/:grupoId/obras-vinculadas', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const { obra_servico_ids } = req.body; // array de obra_servico_id marcados no popup
  if (!Array.isArray(obra_servico_ids)) return res.status(400).json({ erro: 'obra_servico_ids deve ser uma lista' });

  const grupo = await db.get('SELECT * FROM obra_servico_grupos WHERE id = ?', req.params.grupoId);
  if (!grupo) return res.status(404).json({ erro: 'Grupo não encontrado' });

  await db.transaction(async (trx) => {
    let vinculoId = grupo.grupo_vinculo_id;
    if (!vinculoId) {
      vinculoId = grupo.id;
      await trx.run('UPDATE obra_servico_grupos SET grupo_vinculo_id = ? WHERE id = ?', vinculoId, grupo.id);
    }

    const membrosAtuais = await trx.all('SELECT colaborador_id FROM obra_servico_grupo_membros WHERE grupo_id = ?', grupo.id);
    const gruposVinculadosAtuais = await trx.all('SELECT * FROM obra_servico_grupos WHERE grupo_vinculo_id = ?', vinculoId);
    const porObraServicoId = {};
    gruposVinculadosAtuais.forEach(g => { porObraServicoId[g.obra_servico_id] = g; });

    for (const obraServicoId of obra_servico_ids) {
      if (porObraServicoId[obraServicoId]) continue;
      if (obraServicoId === grupo.obra_servico_id) continue;
      const servicoDestino = await trx.get('SELECT * FROM obra_servicos WHERE id = ?', obraServicoId);
      if (!servicoDestino) continue;

      const novoGrupo = await trx.run(
        'INSERT INTO obra_servico_grupos (obra_servico_id, nome_grupo, grupo_vinculo_id, cor) VALUES (?,?,?,?)',
        obraServicoId, grupo.nome_grupo, vinculoId, grupo.cor
      );
      for (const m of membrosAtuais) {
        await trx.run('INSERT INTO obra_servico_grupo_membros (grupo_id, colaborador_id) VALUES (?,?)',
          novoGrupo.lastInsertRowid, m.colaborador_id);
      }
    }

    for (const g of gruposVinculadosAtuais) {
      if (g.id === grupo.id) continue; // nunca remove o próprio grupo original
      if (!obra_servico_ids.includes(g.obra_servico_id)) {
        await trx.run('DELETE FROM obra_servico_grupos WHERE id = ?', g.id);
      }
    }
  });

  await registrar(req.usuario.id, 'VINCULAR_GRUPO_OBRAS', 'obra_servico_grupos', req.params.grupoId, { obra_servico_ids });
  res.json({ ok: true });
});

// Exclusão LÓGICA do serviço: marca excluido = 1. A aba some da obra, mas o registro (e todo o
// histórico ligado a ele) continua no banco e pode ser restaurado.
router.delete('/servicos/:servicoId', permitir('ADM', 'RH'), async (req, res) => {
  const servico = await db.get('SELECT * FROM obra_servicos WHERE id = ?', req.params.servicoId);
  if (!servico) return res.status(404).json({ erro: 'Serviço não encontrado' });
  if (servico.excluido) return res.status(400).json({ erro: 'Este serviço já está excluído.' });

  const row = await db.get('SELECT COUNT(*)::int c FROM obra_servico_celulas WHERE obra_servico_id = ?', req.params.servicoId);
  if (row.c > 0) {
    return res.status(400).json({ erro: 'Este serviço já possui marcações/medições lançadas e não pode ser removido da obra. Você pode desativá-lo em vez de excluir.' });
  }

  await registrarSnapshot(req, 'EXCLUIR', 'obra_servicos', req.params.servicoId, servico, { excluido: 1 });

  await db.run('UPDATE obra_servicos SET excluido = 1 WHERE id = ?', req.params.servicoId);
  res.json({ ok: true });
});

// Restaura um serviço excluído logicamente.
router.put('/servicos/:servicoId/restaurar', permitir('ADM', 'RH'), async (req, res) => {
  const servico = await db.get('SELECT * FROM obra_servicos WHERE id = ?', req.params.servicoId);
  if (!servico) return res.status(404).json({ erro: 'Serviço não encontrado' });
  if (!servico.excluido) return res.status(400).json({ erro: 'Este serviço não está excluído.' });

  await registrarSnapshot(req, 'RESTAURAR', 'obra_servicos', req.params.servicoId, servico, { excluido: 0 });

  await db.run('UPDATE obra_servicos SET excluido = 0 WHERE id = ?', req.params.servicoId);
  res.json({ ok: true });
});

// ---- Aplicar em lote quais serviços padrão/customizados a obra deve ter (via checkboxes) ----
// body: { nomes: string[] } -> lista completa de nomes que devem existir como abas ativas nessa obra.
// Cria os que faltam, e tenta remover os que foram desmarcados (bloqueando os que já têm lançamentos).
router.put('/:id/servicos-em-lote', permitir('RH', 'ADM'), async (req, res) => {
  const { nomes } = req.body;
  if (!Array.isArray(nomes)) return res.status(400).json({ erro: 'Lista de nomes é obrigatória' });

  const obraId = req.params.id;
  const existentes = await db.all('SELECT * FROM obra_servicos WHERE obra_id = ? AND excluido = 0', obraId);
  const nomesDesejados = new Set(nomes.map(n => n.trim()).filter(Boolean));

  let criados = 0, removidos = 0;
  const bloqueados = [];

  // Cria os que faltam
  for (const nome of nomesDesejados) {
    if (!existentes.some(e => e.nome === nome)) {
      await db.run('INSERT INTO obra_servicos (obra_id, nome, modo_medicao, valor_unitario, unidade) VALUES (?,?,?,?,?)',
        obraId, nome, 'apartamento', 0, 'un');
      criados++;
    }
  }

  // Remove os que foram desmarcados (se não tiverem lançamentos)
  for (const e of existentes) {
    if (!nomesDesejados.has(e.nome)) {
      const row = await db.get('SELECT COUNT(*)::int c FROM obra_servico_celulas WHERE obra_servico_id = ?', e.id);
      if (row.c > 0) {
        bloqueados.push(e.nome);
      } else {
        // Exclusão lógica também aqui (desmarcar a aba na tela de configuração).
        await registrarSnapshot(req, 'EXCLUIR_EM_LOTE', 'obra_servicos', e.id, e, { excluido: 1 });
        await db.run('UPDATE obra_servicos SET excluido = 1 WHERE id = ?', e.id);
        removidos++;
      }
    }
  }

  await registrar(req.usuario.id, 'EDITAR_SERVICOS_LOTE', 'obras', obraId, { criados, removidos, bloqueados });
  res.json({ ok: true, criados, removidos, bloqueados });
});


// ---- Exportar/Importar planilha de preços da obra ----

router.get('/:id/precos/exportar', permitir('RH', 'ADM', 'FINANCEIRO'), async (req, res) => {
  const obra = await db.get('SELECT * FROM obras WHERE id = ?', req.params.id);
  if (!obra) return res.status(404).json({ erro: 'Obra não encontrada' });
  const servicos = await db.all('SELECT * FROM obra_servicos WHERE obra_id = ? AND excluido = 0 ORDER BY id', req.params.id);

  const dados = servicos.map(s => ({
    'ID (não alterar)': s.id,
    'Serviço': s.nome,
    'Modo de Medição (apartamento/pavimento)': s.modo_medicao,
    'Unidade': s.unidade,
    'Valor Unitário (R$)': s.valor_unitario
  }));

  const ws = XLSX.utils.json_to_sheet(dados);
  ws['!cols'] = [{ wch: 14 }, { wch: 30 }, { wch: 30 }, { wch: 10 }, { wch: 16 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Preços');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  const nomeArquivo = `precos-${obra.nome.replace(/[^a-z0-9]/gi, '_')}.xlsx`;
  res.setHeader('Content-Disposition', `attachment; filename="${nomeArquivo}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buffer);
});

router.post('/:id/precos/importar', permitir('RH', 'ADM', 'FINANCEIRO'), async (req, res) => {
  const { arquivo_base64 } = req.body; // arquivo enviado em base64
  if (!arquivo_base64) return res.status(400).json({ erro: 'Arquivo não enviado' });

  const obra = await db.get('SELECT * FROM obras WHERE id = ?', req.params.id);
  if (!obra) return res.status(404).json({ erro: 'Obra não encontrada' });

  const buffer = Buffer.from(arquivo_base64, 'base64');
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const linhas = XLSX.utils.sheet_to_json(ws);

  let atualizados = 0;
  const erros = [];
  const servicosAlterados = []; // ids cujos preços mudaram, para revalorizar as marcações

  for (const l of linhas) {
    const id = l['ID (não alterar)'];
    const valor = Number(l['Valor Unitário (R$)']);
    if (!id || isNaN(valor)) { erros.push(l); continue; }
    const info = await db.run('UPDATE obra_servicos SET valor_unitario = ? WHERE id = ? AND obra_id = ?', valor, id, req.params.id);
    if (info.changes > 0) { atualizados++; servicosAlterados.push(id); }
  }

  await registrar(req.usuario.id, 'IMPORTAR_PRECOS', 'obras', req.params.id, { atualizados });
  // Revaloriza as marcações já lançadas de cada serviço cujo preço mudou.
  servicosAlterados.forEach(id => recalcularServicoEmSegundoPlano(id));
  res.json({ ok: true, atualizados, erros: erros.length });
});


// pessoas liberadas para o serviço
router.get('/servicos/:servicoId/pessoas', async (req, res) => {
  const rows = await db.all(`
    SELECT c.* FROM obra_servico_pessoas osp
    JOIN colaboradores c ON c.id = osp.colaborador_id
    WHERE osp.obra_servico_id = ?
  `, req.params.servicoId);
  res.json(rows);
});

router.post('/servicos/:servicoId/pessoas', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const { colaborador_id } = req.body;
  try {
    await db.run('INSERT INTO obra_servico_pessoas (obra_servico_id, colaborador_id) VALUES (?,?)',
      req.params.servicoId, colaborador_id);
  } catch (e) { /* já existe */ }
  await registrar(req.usuario.id, 'VINCULAR_PESSOA', 'obra_servicos', req.params.servicoId, { colaborador_id });
  res.json({ ok: true });
});

router.delete('/servicos/:servicoId/pessoas/:colaboradorId', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  await db.run('DELETE FROM obra_servico_pessoas WHERE obra_servico_id = ? AND colaborador_id = ?',
    req.params.servicoId, req.params.colaboradorId);
  await registrar(req.usuario.id, 'DESVINCULAR_PESSOA', 'obra_servicos', req.params.servicoId, { colaborador_id: req.params.colaboradorId });
  res.json({ ok: true });
});

// células do desenho (apartamentos/pavimentos marcados)
router.get('/servicos/:servicoId/celulas', async (req, res) => {
  const { mes } = req.query;
  let sql = 'SELECT * FROM obra_servico_celulas WHERE obra_servico_id = ?';
  const params = [req.params.servicoId];
  if (mes) { sql += ' AND mes_ciclo = ?'; params.push(mes); }
  res.json(await db.all(sql, ...params));
});

// Recalcula o valor de TODAS as marcações já lançadas neste serviço (todos os meses), usando
// sempre os dados MAIS ATUAIS: a quantidade cadastrada agora na tela "Quantidades" para cada
// célula (não a quantidade que ficou gravada na hora da marcação original) e o valor unitário
// atual do serviço (considerando preço específico do colaborador, se houver). Corrige o caso em
// que a quantidade foi alterada DEPOIS de já ter marcações lançadas com o valor antigo.
router.post('/servicos/:servicoId/recalcular-valores', permitir('ENGENHEIRO', 'MESTRE', 'ADM', 'RH'), async (req, res) => {
  const servico = await db.get('SELECT * FROM obra_servicos WHERE id = ?', req.params.servicoId);
  if (!servico) return res.status(404).json({ erro: 'Serviço não encontrado' });

  const celulas = await db.all('SELECT * FROM obra_servico_celulas WHERE obra_servico_id = ?', req.params.servicoId);
  const quantidadesCadastradas = await db.all('SELECT * FROM obra_servico_quantidades WHERE obra_servico_id = ?', req.params.servicoId);
  const qtdPorCelula = {};
  quantidadesCadastradas.forEach(q => { qtdPorCelula[q.celula_key] = q.quantidade; });

  const precosEspecificos = await db.all('SELECT * FROM colaborador_precos WHERE obra_servico_id = ?', req.params.servicoId);
  const precoPorColaborador = {};
  precosEspecificos.forEach(p => { precoPorColaborador[p.colaborador_id] = p.valor_unitario; });

  // Agrupa por (celula_key, mes_ciclo) para tratar corretamente marcações em grupo, que gravam
  // uma linha por membro mas precisam manter o valor TOTAL dividido igualmente entre eles.
  const grupos = {};
  celulas.forEach(c => {
    const chave = `${c.celula_key}|${c.mes_ciclo}`;
    if (!grupos[chave]) grupos[chave] = [];
    grupos[chave].push(c);
  });

  let atualizadas = 0;
  await db.transaction(async (trx) => {
    for (const chave of Object.keys(grupos)) {
      const linhas = grupos[chave];
      const [celulaKey] = chave.split('|');
      // Quantidade atual cadastrada para esta célula; se nunca foi definida, mantém a que já
      // estava gravada na própria marcação (fallback, evita zerar por engano).
      const qtdAtual = qtdPorCelula[celulaKey] !== undefined ? qtdPorCelula[celulaKey] : linhas[0].quantidade;

      // Quando a célula tem MAIS DE UMA pessoa, o serviço foi executado em conjunto: a
      // quantidade e o valor pertencem à célula como um todo e precisam ser RATEADOS.
      // Isso vale tanto para grupo cadastrado (grupo_id preenchido) quanto para equipe avulsa
      // (grupo_id NULL, marcada pela opção "várias pessoas").
      //
      // ATENÇÃO: sem essa checagem por linhas.length, a equipe avulsa caía no bloco individual e
      // cada pessoa recebia a quantidade TOTAL da célula (ex: 386 m² x R$ 17 = R$ 6.562,00 para
      // cada um dos 3, em vez de 128,67 m² e R$ 2.187,33 para cada).
      const execucaoCompartilhada = !!linhas[0].grupo_id || linhas.length > 1;

      if (execucaoCompartilhada) {
        const valorTotal = qtdAtual * (servico.valor_unitario || 0);
        const valorPorMembro = valorTotal / linhas.length;
        const qtdPorMembro = qtdAtual / linhas.length;
        for (const linha of linhas) {
          await trx.run('UPDATE obra_servico_celulas SET quantidade = ?, valor = ? WHERE id = ?',
            qtdPorMembro, valorPorMembro, linha.id);
          atualizadas++;
        }
      } else {
        // Marcação individual (uma única pessoa na célula): respeita preço específico dela.
        for (const linha of linhas) {
          const valorUnitario = precoPorColaborador[linha.colaborador_id] !== undefined
            ? precoPorColaborador[linha.colaborador_id]
            : (servico.valor_unitario || 0);
          const valor = qtdAtual * valorUnitario;
          await trx.run('UPDATE obra_servico_celulas SET quantidade = ?, valor = ? WHERE id = ?',
            qtdAtual, valor, linha.id);
          atualizadas++;
        }
      }
    }
  });

  await registrar(req.usuario.id, 'RECALCULAR_VALORES', 'obra_servicos', req.params.servicoId, { atualizadas });
  res.json({ ok: true, atualizadas });
});

router.post('/servicos/:servicoId/celulas', permitir('ENGENHEIRO', 'MESTRE', 'ADM', 'RH'), async (req, res) => {
  const { celula_key, colaborador_id, grupo_id, mes_ciclo, quantidade, colaboradores } = req.body;
  if (!celula_key || !mes_ciclo) return res.status(400).json({ erro: 'celula_key e mes_ciclo são obrigatórios' });

  const servico = await db.get('SELECT * FROM obra_servicos WHERE id = ?', req.params.servicoId);
  if (!servico) return res.status(404).json({ erro: 'Serviço não encontrado' });

  // ---- TRAVA DEFINITIVA DE CICLO PAGO ----
  // Rejeita ANTES de qualquer escrita: nem grava, nem apaga, nem dispara recálculo.
  // Considera todo mundo envolvido na operação — quem está sendo marcado agora E quem já
  // estava marcado nesta célula (uma desmarcação também altera o valor de quem já recebeu).
  const envolvidos = await colaboradoresEnvolvidos(req.params.servicoId, celula_key, mes_ciclo, {
    colaborador_id, grupo_id, colaboradores
  });
  if (await bloquearSeCicloPago(res, envolvidos, mes_ciclo)) return;

  // Quando o front não envia "quantidade" explícita, busca a quantidade cadastrada nesta
  // célula (tela "Quantidades"). Se ainda não houver nenhuma cadastrada, usa 1 como padrão.
  let qtd = quantidade;
  if (qtd === undefined || qtd === null) {
    const qtdCadastrada = await db.get('SELECT quantidade FROM obra_servico_quantidades WHERE obra_servico_id = ? AND celula_key = ?',
      req.params.servicoId, celula_key);
    qtd = qtdCadastrada ? qtdCadastrada.quantidade : 1;
  }

  // Remoção de marcação (limpa todas as linhas daquela célula/mês, seja individual ou grupo).
  // ATENÇÃO: só é remoção quando NÃO veio também a lista "colaboradores" (modo equipe avulsa) —
  // nesse modo, colaborador_id e grupo_id ficam vazios de propósito, e sem esta checagem a
  // requisição caía aqui, apagava a célula e respondia "ok" sem nunca gravar a divisão.
  const temListaEquipe = Array.isArray(colaboradores) && colaboradores.length > 0;
  if (!temListaEquipe && (colaborador_id === null || colaborador_id === undefined) && (grupo_id === null || grupo_id === undefined)) {
    await db.run('DELETE FROM obra_servico_celulas WHERE obra_servico_id=? AND celula_key=? AND mes_ciclo=?',
      req.params.servicoId, celula_key, mes_ciclo);
    await registrar(req.usuario.id, 'DESMARCAR_CELULA', 'obra_servico_celulas', req.params.servicoId, { celula_key, mes_ciclo });
    return res.json({ ok: true, removido: true });
  }

  // ---- Modo VÁRIAS PESSOAS (equipe avulsa, sem grupo fixo cadastrado) ----
  // Para serviços executados por uma turma que muda a cada medição (ex: limpeza de um pavimento
  // feita hoje por 4 pessoas, amanhã por 2). A quantidade e o valor são SEMPRE do serviço como um
  // todo — nunca por pessoa: o total (quantidade x valor unitário) é dividido entre os marcados.
  //
  // Ex: 8 apartamentos x R$ 20 = R$ 160; com 4 pessoas marcadas, cada uma recebe R$ 40.
  //
  // "colaboradores" pode vir como uma lista simples de ids [3, 7, 9] (divide igualmente) ou como
  // uma lista de objetos [{ colaborador_id, valor }] quando o usuário ajustou manualmente quanto
  // cada um recebe (ex: alguém entrou só na metade do serviço).
  if (temListaEquipe) {
    // Normaliza os dois formatos aceitos em { id, valorManual }
    const lista = colaboradores
      .map(c => (typeof c === 'object' && c !== null)
        ? {
          id: Number(c.colaborador_id),
          valorManual: c.valor === undefined || c.valor === null ? null : Number(c.valor),
          // Quantidade atribuída a esta pessoa (quando ela fez mais/menos que as outras).
          qtdManual: c.quantidade === undefined || c.quantidade === null ? null : Number(c.quantidade)
        }
        : { id: Number(c), valorManual: null, qtdManual: null })
      .filter(c => Number.isFinite(c.id) && c.id > 0);

    if (lista.length === 0) return res.status(400).json({ erro: 'Nenhum colaborador válido informado' });

    const valorTotal = qtd * (servico.valor_unitario || 0);

    // Divisão igual como padrão. Quando há valores manuais, eles são respeitados e o restante
    // do total é dividido entre quem NÃO teve valor definido manualmente.
    const comValorManual = lista.filter(c => c.valorManual !== null && Number.isFinite(c.valorManual));
    const semValorManual = lista.filter(c => !(c.valorManual !== null && Number.isFinite(c.valorManual)));
    const somaManual = comValorManual.reduce((acc, c) => acc + c.valorManual, 0);
    const restante = valorTotal - somaManual;
    const valorPorPessoaRestante = semValorManual.length > 0 ? restante / semValorManual.length : 0;

    await db.run('DELETE FROM obra_servico_celulas WHERE obra_servico_id=? AND celula_key=? AND mes_ciclo=?',
      req.params.servicoId, celula_key, mes_ciclo);

    // Quantidade padrão por pessoa quando não houve ajuste: a do serviço dividida igualmente,
    // para que a soma das partes continue batendo com o total medido na célula.
    const qtdPorPessoaPadrao = lista.length > 0 ? qtd / lista.length : qtd;

    for (const c of lista) {
      const valorPessoa = (c.valorManual !== null && Number.isFinite(c.valorManual))
        ? c.valorManual
        : valorPorPessoaRestante;
      const qtdPessoa = (c.qtdManual !== null && Number.isFinite(c.qtdManual))
        ? c.qtdManual
        : qtdPorPessoaPadrao;
      await db.run(`INSERT INTO obra_servico_celulas
        (obra_servico_id, celula_key, colaborador_id, grupo_id, mes_ciclo, quantidade, valor, criado_por)
        VALUES (?,?,?,NULL,?,?,?,?)`,
        req.params.servicoId, celula_key, c.id, mes_ciclo, qtdPessoa, valorPessoa, req.usuario.id);
    }

    await registrar(req.usuario.id, 'MARCAR_CELULA_EQUIPE', 'obra_servico_celulas', req.params.servicoId,
      { celula_key, mes_ciclo, pessoas: lista.length, valorTotal });
    return res.json({ ok: true, valor: valorTotal, dividido_entre: lista.length });
  }

  // ---- Modo GRUPO: divide o valor igualmente entre os membros e grava 1 linha por membro ----
  if (grupo_id) {
    const grupo = await db.get('SELECT * FROM obra_servico_grupos WHERE id = ?', grupo_id);
    if (!grupo) return res.status(404).json({ erro: 'Grupo não encontrado' });
    const membros = await db.all('SELECT colaborador_id FROM obra_servico_grupo_membros WHERE grupo_id = ?', grupo_id);
    if (membros.length === 0) return res.status(400).json({ erro: 'Este grupo não possui membros cadastrados' });

    const valorTotal = qtd * (servico.valor_unitario || 0);
    const valorPorMembro = valorTotal / membros.length;
    const quantidadePorMembro = qtd / membros.length;

    // limpa marcações anteriores desta célula/mês antes de gravar o novo grupo
    await db.run('DELETE FROM obra_servico_celulas WHERE obra_servico_id=? AND celula_key=? AND mes_ciclo=?',
      req.params.servicoId, celula_key, mes_ciclo);

    for (const m of membros) {
      await db.run(`INSERT INTO obra_servico_celulas
        (obra_servico_id, celula_key, colaborador_id, grupo_id, mes_ciclo, quantidade, valor, criado_por)
        VALUES (?,?,?,?,?,?,?,?)`,
        req.params.servicoId, celula_key, m.colaborador_id, grupo_id, mes_ciclo, quantidadePorMembro, valorPorMembro, req.usuario.id);
    }

    await registrar(req.usuario.id, 'MARCAR_CELULA_GRUPO', 'obra_servico_celulas', req.params.servicoId, { celula_key, grupo_id, mes_ciclo, valorTotal });
    return res.json({ ok: true, valor: valorTotal, dividido_entre: membros.length });
  }

  // ---- Modo INDIVIDUAL ----
  let valorUnitario = servico.valor_unitario || 0;
  const precoEspecifico = await db.get('SELECT valor_unitario FROM colaborador_precos WHERE colaborador_id = ? AND obra_servico_id = ?',
    colaborador_id, req.params.servicoId);
  if (precoEspecifico) valorUnitario = precoEspecifico.valor_unitario;
  const valor = qtd * valorUnitario;

  await db.run('DELETE FROM obra_servico_celulas WHERE obra_servico_id=? AND celula_key=? AND mes_ciclo=?',
    req.params.servicoId, celula_key, mes_ciclo);

  await db.run(`INSERT INTO obra_servico_celulas
    (obra_servico_id, celula_key, colaborador_id, grupo_id, mes_ciclo, quantidade, valor, criado_por)
    VALUES (?,?,?,NULL,?,?,?,?)`, req.params.servicoId, celula_key, colaborador_id, mes_ciclo, qtd, valor, req.usuario.id);

  await registrar(req.usuario.id, 'MARCAR_CELULA', 'obra_servico_celulas', req.params.servicoId, { celula_key, colaborador_id, mes_ciclo, valor });
  res.json({ ok: true, valor });
});

// Move uma marcação já lançada de um mês para outro, mantendo as MESMAS pessoas, quantidades e
// valores. Serve para corrigir o caso comum de medir com a Data de Apuração errada (ex: lançar
// em novembro algo que era de outubro) sem precisar desmarcar e refazer tudo.
router.put('/servicos/:servicoId/celulas/mover-mes', permitir('ENGENHEIRO', 'MESTRE', 'ADM', 'RH'), async (req, res) => {
  const { celula_key, mes_origem, mes_destino } = req.body;
  if (!celula_key || !mes_origem || !mes_destino) {
    return res.status(400).json({ erro: 'celula_key, mes_origem e mes_destino são obrigatórios' });
  }
  if (!/^\d{4}-\d{2}$/.test(mes_destino)) {
    return res.status(400).json({ erro: 'mes_destino inválido (use AAAA-MM)' });
  }
  if (mes_origem === mes_destino) {
    return res.status(400).json({ erro: 'O mês de destino é o mesmo da marcação atual.' });
  }

  const linhas = await db.all(
    'SELECT * FROM obra_servico_celulas WHERE obra_servico_id = ? AND celula_key = ? AND mes_ciclo = ?',
    req.params.servicoId, celula_key, mes_origem
  );
  if (linhas.length === 0) return res.status(404).json({ erro: 'Nenhuma marcação encontrada nesse mês.' });

  // Não permite mover para um mês onde a célula já tem marcação (evita sobrescrever outra medição).
  const jaExiste = await db.get(
    'SELECT 1 FROM obra_servico_celulas WHERE obra_servico_id = ? AND celula_key = ? AND mes_ciclo = ? LIMIT 1',
    req.params.servicoId, celula_key, mes_destino
  );
  if (jaExiste) {
    return res.status(400).json({ erro: 'Este item já possui medição no mês de destino. Remova-a antes de mover.' });
  }

  // Bloqueia se QUALQUER pessoa envolvida já teve a medição PAGA — no mês de origem ou no de
  // destino. Mover alteraria um valor já liquidado, quebrando o histórico financeiro.
  for (const l of linhas) {
    const pago = await db.get(
      "SELECT 1 FROM medicoes WHERE colaborador_id = ? AND mes_ciclo IN (?, ?) AND status = 'PAGO' LIMIT 1",
      l.colaborador_id, mes_origem, mes_destino
    );
    if (pago) {
      return res.status(400).json({ erro: 'Não é possível mover: há medição já PAGA para alguém desta marcação.' });
    }
  }

  await db.run(
    'UPDATE obra_servico_celulas SET mes_ciclo = ? WHERE obra_servico_id = ? AND celula_key = ? AND mes_ciclo = ?',
    mes_destino, req.params.servicoId, celula_key, mes_origem
  );

  await registrar(req.usuario.id, 'MOVER_CELULA_MES', 'obra_servico_celulas', req.params.servicoId,
    { celula_key, mes_origem, mes_destino, pessoas: linhas.length });
  res.json({ ok: true, movidas: linhas.length });
});

// ---- Quantidade cadastrada por célula (base do cálculo de valor ao marcar quem executou) ----
// Retorna um mapa { celula_key: quantidade } para facilitar o uso direto no front.
router.get('/servicos/:servicoId/quantidades', async (req, res) => {
  const linhas = await db.all('SELECT celula_key, quantidade FROM obra_servico_quantidades WHERE obra_servico_id = ?',
    req.params.servicoId);
  const mapa = {};
  linhas.forEach(l => { mapa[l.celula_key] = l.quantidade; });
  res.json(mapa);
});

// Salva/atualiza a quantidade de UMA célula (edição individual na tela de Quantidades).
router.put('/servicos/:servicoId/quantidades', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const { celula_key, quantidade } = req.body;
  if (!celula_key) return res.status(400).json({ erro: 'celula_key é obrigatório' });
  const qtd = Number(quantidade) || 0;
  await db.run(`INSERT INTO obra_servico_quantidades (obra_servico_id, celula_key, quantidade, atualizado_em)
    VALUES (?,?,?, NOW())
    ON CONFLICT(obra_servico_id, celula_key) DO UPDATE SET quantidade = EXCLUDED.quantidade, atualizado_em = EXCLUDED.atualizado_em`,
    req.params.servicoId, celula_key, qtd);
  await registrar(req.usuario.id, 'SALVAR_QUANTIDADE', 'obra_servico_quantidades', req.params.servicoId, { celula_key, quantidade: qtd });
  // Quantidade mudou: marcações já lançadas nesta célula precisam ser revalorizadas.
  recalcularServicoEmSegundoPlano(req.params.servicoId);
  res.json({ ok: true });
});

// Aplica a MESMA quantidade a várias células de uma vez (seleção em grupo na tela de Quantidades).
router.put('/servicos/:servicoId/quantidades-em-lote', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const { celulas, quantidade } = req.body;
  if (!Array.isArray(celulas) || celulas.length === 0) return res.status(400).json({ erro: 'Lista de células é obrigatória' });
  const qtd = Number(quantidade) || 0;
  await db.transaction(async trx => {
    for (const key of celulas) {
      await trx.run(`INSERT INTO obra_servico_quantidades (obra_servico_id, celula_key, quantidade, atualizado_em)
        VALUES (?,?,?, NOW())
        ON CONFLICT(obra_servico_id, celula_key) DO UPDATE SET quantidade = EXCLUDED.quantidade, atualizado_em = EXCLUDED.atualizado_em`,
        req.params.servicoId, key, qtd);
    }
  });
  await registrar(req.usuario.id, 'SALVAR_QUANTIDADE_LOTE', 'obra_servico_quantidades', req.params.servicoId, { celulas, quantidade: qtd });
  recalcularServicoEmSegundoPlano(req.params.servicoId);
  res.json({ ok: true, atualizados: celulas.length });
});

// ---- Reconhecimento genérico de células "replicáveis" entre andares do mesmo bloco ----
// Suporta os 3 formatos possíveis de célula de pavimento, dependendo do modo de medição do serviço:
//  - apartamento:   apto-b{bloco}-a{andar}-{posApto}
//  - pavimento:      pav-b{bloco}-a{andar}
//  - frente_fundo:    pav-b{bloco}-a{andar}-frente  |  pav-b{bloco}-a{andar}-fundo
// Retorna { blocoIdx, andar, sufixo, montarKey(andar) } ou null se não for um formato replicável.
function parseCelulaReplicavel(key) {
  let m = /^apto-b(\d+)-a(\d+)-(\d+)$/.exec(key);
  if (m) {
    const blocoIdx = Number(m[1]), andar = Number(m[2]), aptoIdx = Number(m[3]);
    return { blocoIdx, andar, montarKey: (a) => `apto-b${blocoIdx}-a${a}-${aptoIdx}` };
  }
  m = /^pav-b(\d+)-a(\d+)-(frente|fundo)$/.exec(key);
  if (m) {
    const blocoIdx = Number(m[1]), andar = Number(m[2]), lado = m[3];
    return { blocoIdx, andar, montarKey: (a) => `pav-b${blocoIdx}-a${a}-${lado}` };
  }
  m = /^pav-b(\d+)-a(\d+)$/.exec(key);
  if (m) {
    const blocoIdx = Number(m[1]), andar = Number(m[2]);
    return { blocoIdx, andar, montarKey: (a) => `pav-b${blocoIdx}-a${a}` };
  }
  return null;
}

// Replica a quantidade de UMA célula (apartamento, pavimento ou frente/fundo) para os andares
// entre a origem e um andar-destino, dentro do MESMO bloco de pavimentos.
// Ex: apto-b0-a0-0 (1º andar, apto 1) replicado até a5 -> aplica em a1,a2,a3,a4,a5 (mesmo apto 1).
router.put('/servicos/:servicoId/quantidades/replicar', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const { celula_key_origem, andar_destino } = req.body;
  if (!celula_key_origem) return res.status(400).json({ erro: 'celula_key_origem é obrigatório' });

  const info = parseCelulaReplicavel(celula_key_origem);
  if (!info) return res.status(400).json({ erro: 'Só é possível replicar células de apartamento, pavimento ou frente/fundo' });
  const { blocoIdx, andar: andarOrigem, montarKey } = info;
  const andarDestino = Number(andar_destino);
  if (isNaN(andarDestino)) return res.status(400).json({ erro: 'andar_destino é obrigatório' });

  const servico = await db.get('SELECT * FROM obra_servicos WHERE id = ?', req.params.servicoId);
  if (!servico) return res.status(404).json({ erro: 'Serviço não encontrado' });
  const obra = await db.get('SELECT * FROM obras WHERE id = ?', servico.obra_id);
  const blocos = obra.blocos_pavimentos ? JSON.parse(obra.blocos_pavimentos) : [];
  const bloco = blocos[blocoIdx];
  if (!bloco) return res.status(400).json({ erro: 'Bloco de pavimentos não encontrado' });
  if (andarDestino < 0 || andarDestino >= bloco.qtd_andares) {
    return res.status(400).json({ erro: `andar_destino deve estar entre 0 e ${bloco.qtd_andares - 1} (dentro do mesmo bloco)` });
  }

  const linhaOrigem = await db.get('SELECT quantidade FROM obra_servico_quantidades WHERE obra_servico_id = ? AND celula_key = ?',
    req.params.servicoId, celula_key_origem);
  const quantidade = linhaOrigem ? linhaOrigem.quantidade : 0;

  const inicio = Math.min(andarOrigem, andarDestino);
  const fim = Math.max(andarOrigem, andarDestino);

  const celulasAtualizadas = [];
  for (let andar = inicio; andar <= fim; andar++) {
    const key = montarKey(andar);
    await db.run(`INSERT INTO obra_servico_quantidades (obra_servico_id, celula_key, quantidade, atualizado_em)
      VALUES (?,?,?, NOW())
      ON CONFLICT(obra_servico_id, celula_key) DO UPDATE SET quantidade = EXCLUDED.quantidade, atualizado_em = EXCLUDED.atualizado_em`,
      req.params.servicoId, key, quantidade);
    celulasAtualizadas.push(key);
  }

  await registrar(req.usuario.id, 'REPLICAR_QUANTIDADE', 'obra_servico_quantidades', req.params.servicoId,
    { celula_key_origem, andar_destino: andarDestino, quantidade, celulas: celulasAtualizadas });
  recalcularServicoEmSegundoPlano(req.params.servicoId);
  res.json({ ok: true, quantidade, atualizados: celulasAtualizadas.length, celulas: celulasAtualizadas });
});


// Exporta planilha com a lista de células (recebida do front, já calculada com base na obra) e a quantidade atual.
router.post('/servicos/:servicoId/quantidades/exportar', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {

  const { celulas } = req.body; // [{ key, label }]
  if (!Array.isArray(celulas)) return res.status(400).json({ erro: 'Lista de células é obrigatória' });
  const servico = await db.get('SELECT * FROM obra_servicos WHERE id = ?', req.params.servicoId);
  if (!servico) return res.status(404).json({ erro: 'Serviço não encontrado' });
  const linhas = await db.all('SELECT celula_key, quantidade FROM obra_servico_quantidades WHERE obra_servico_id = ?', req.params.servicoId);
  const mapa = {};
  linhas.forEach(l => { mapa[l.celula_key] = l.quantidade; });

  const dados = celulas.map(c => ({
    'Chave (não alterar)': c.key,
    'Local': c.label,
    [`Quantidade (${servico.unidade || 'un'})`]: mapa[c.key] ?? 0
  }));

  const ws = XLSX.utils.json_to_sheet(dados);
  ws['!cols'] = [{ wch: 30 }, { wch: 35 }, { wch: 18 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Quantidades');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  const nomeArquivo = `quantidades-${servico.nome.replace(/[^a-z0-9]/gi, '_')}.xlsx`;
  res.setHeader('Content-Disposition', `attachment; filename="${nomeArquivo}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buffer);
});

router.post('/servicos/:servicoId/quantidades/importar', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const { arquivo_base64 } = req.body;
  if (!arquivo_base64) return res.status(400).json({ erro: 'Arquivo não enviado' });
  const servico = await db.get('SELECT * FROM obra_servicos WHERE id = ?', req.params.servicoId);
  if (!servico) return res.status(404).json({ erro: 'Serviço não encontrado' });

  const buffer = Buffer.from(arquivo_base64, 'base64');
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const linhas = XLSX.utils.sheet_to_json(ws);

  let atualizados = 0;
  const erros = [];

  for (const l of linhas) {
    const key = l['Chave (não alterar)'];
    const colunaQtd = Object.keys(l).find(k => k.startsWith('Quantidade'));
    const valor = Number(l[colunaQtd]);
    if (!key || isNaN(valor)) { erros.push(l); continue; }
    await db.run(`INSERT INTO obra_servico_quantidades (obra_servico_id, celula_key, quantidade, atualizado_em)
      VALUES (?,?,?, NOW())
      ON CONFLICT(obra_servico_id, celula_key) DO UPDATE SET quantidade = EXCLUDED.quantidade, atualizado_em = EXCLUDED.atualizado_em`,
      req.params.servicoId, key, valor);
    atualizados++;
  }

  await registrar(req.usuario.id, 'IMPORTAR_QUANTIDADES', 'obra_servico_quantidades', req.params.servicoId, { atualizados });
  recalcularServicoEmSegundoPlano(req.params.servicoId);
  res.json({ ok: true, atualizados, erros: erros.length });
});

// ---- Exportar / Modelo / Importar planilha de serviços da obra ----

const COLUNAS_SERVICO = ['ID (deixe vazio para criar novo)', 'Nome do Serviço', 'Modo de Medição (apartamento/pavimento)',
  'Modo de Execução (individual/grupo)', 'Quantidade', 'Unidade (m²/m³/metro/un)', 'Valor Unitário (R$)'];

router.get('/:id/servicos/exportar', permitir('RH', 'ADM'), async (req, res) => {
  const obra = await db.get('SELECT * FROM obras WHERE id = ?', req.params.id);
  if (!obra) return res.status(404).json({ erro: 'Obra não encontrada' });
  const servicos = await db.all('SELECT * FROM obra_servicos WHERE obra_id = ? AND excluido = 0 ORDER BY id', req.params.id);

  const dados = servicos.map(s => ({
    [COLUNAS_SERVICO[0]]: s.id,
    [COLUNAS_SERVICO[1]]: s.nome,
    [COLUNAS_SERVICO[2]]: s.modo_medicao,
    [COLUNAS_SERVICO[3]]: s.modo_execucao,
    [COLUNAS_SERVICO[4]]: 1,
    [COLUNAS_SERVICO[5]]: s.unidade,
    [COLUNAS_SERVICO[6]]: s.valor_unitario
  }));

  const ws = XLSX.utils.json_to_sheet(dados);
  ws['!cols'] = COLUNAS_SERVICO.map(() => ({ wch: 20 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Serviços');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  const nomeArquivo = `servicos-${obra.nome.replace(/[^a-z0-9]/gi, '_')}.xlsx`;
  res.setHeader('Content-Disposition', `attachment; filename="${nomeArquivo}"`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buffer);
});

router.get('/servicos/modelo', permitir('RH', 'ADM'), (req, res) => {
  const exemplo = {
    [COLUNAS_SERVICO[0]]: '',
    [COLUNAS_SERVICO[1]]: 'Pintura (exemplo)',
    [COLUNAS_SERVICO[2]]: 'apartamento',
    [COLUNAS_SERVICO[3]]: 'individual',
    [COLUNAS_SERVICO[4]]: 1,
    [COLUNAS_SERVICO[5]]: 'm²',
    [COLUNAS_SERVICO[6]]: 25.5
  };
  const ws = XLSX.utils.json_to_sheet([exemplo]);
  ws['!cols'] = COLUNAS_SERVICO.map(() => ({ wch: 20 }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Modelo');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', 'attachment; filename="modelo-servicos-obra.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buffer);
});

router.post('/:id/servicos/importar', permitir('RH', 'ADM'), async (req, res) => {
  const { arquivo_base64 } = req.body;
  if (!arquivo_base64) return res.status(400).json({ erro: 'Arquivo não enviado' });
  const obra = await db.get('SELECT * FROM obras WHERE id = ?', req.params.id);
  if (!obra) return res.status(404).json({ erro: 'Obra não encontrada' });

  const buffer = Buffer.from(arquivo_base64, 'base64');
  const wb = XLSX.read(buffer, { type: 'buffer' });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const linhas = XLSX.utils.sheet_to_json(ws);

  let criados = 0, atualizados = 0;
  const erros = [];

  for (const l of linhas) {
    const nome = l[COLUNAS_SERVICO[1]];
    if (!nome) { erros.push(l); continue; }
    const modoMedicao = (l[COLUNAS_SERVICO[2]] || 'apartamento').toString().toLowerCase().includes('pav') ? 'pavimento' : 'apartamento';
    const modoExecucao = (l[COLUNAS_SERVICO[3]] || 'individual').toString().toLowerCase().includes('grupo') ? 'grupo' : 'individual';
    const unidade = l[COLUNAS_SERVICO[5]] || 'un';
    const valorUnitario = Number(l[COLUNAS_SERVICO[6]]) || 0;
    const id = l[COLUNAS_SERVICO[0]];

    if (id) {
      const info = await db.run('UPDATE obra_servicos SET nome=?, modo_medicao=?, modo_execucao=?, valor_unitario=?, unidade=? WHERE id=? AND obra_id=?',
        nome, modoMedicao, modoExecucao, valorUnitario, unidade, id, req.params.id);
      if (info.changes > 0) atualizados++; else erros.push(l);
    } else {
      await db.run('INSERT INTO obra_servicos (obra_id, nome, modo_medicao, modo_execucao, valor_unitario, unidade) VALUES (?,?,?,?,?,?)',
        req.params.id, nome, modoMedicao, modoExecucao, valorUnitario, unidade);
      criados++;
    }
  }

  await registrar(req.usuario.id, 'IMPORTAR_SERVICOS', 'obras', req.params.id, { criados, atualizados });
  res.json({ ok: true, criados, atualizados, erros: erros.length });
});

// ---- Rótulos customizados de apartamento (por OBRA, compartilhado entre todas as abas de serviço) ----
// Retorna um mapa { celula_key: rotulo } com todos os rótulos customizados já definidos nesta obra.
router.get('/:id/rotulos-aptos', async (req, res) => {
  const linhas = await db.all('SELECT celula_key, rotulo FROM obra_apto_rotulos WHERE obra_id = ?', req.params.id);
  const mapa = {};
  linhas.forEach(l => { mapa[l.celula_key] = l.rotulo; });
  res.json(mapa);
});

// Define o rótulo customizado de UM apartamento (célula do formato apto-bX-aY-Z) e recalcula
// automaticamente, em sequência, os demais apartamentos do MESMO andar + todos os andares
// ACIMA dentro do MESMO bloco (usando o mesmo deslocamento aplicado no apto editado).
// Os andares abaixo do editado permanecem inalterados.
router.put('/:id/rotulos-aptos', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const { celula_key, rotulo } = req.body;
  if (!celula_key || !rotulo) return res.status(400).json({ erro: 'celula_key e rotulo são obrigatórios' });

  const m = /^apto-b(\d+)-a(\d+)-(\d+)$/.exec(celula_key);
  if (!m) return res.status(400).json({ erro: 'Só é possível renomear células de apartamento (formato apto-bX-aY-Z)' });
  const blocoIdx = Number(m[1]);
  const andarEditado = Number(m[2]);
  const posEditada = Number(m[3]);

  const obra = await db.get('SELECT * FROM obras WHERE id = ?', req.params.id);
  if (!obra) return res.status(404).json({ erro: 'Obra não encontrada' });
  const blocos = obra.blocos_pavimentos ? JSON.parse(obra.blocos_pavimentos) : [];
  const bloco = blocos[blocoIdx];
  if (!bloco) return res.status(400).json({ erro: 'Bloco de pavimentos não encontrado' });
  if (posEditada < 0 || posEditada >= bloco.apto_por_andar) {
    return res.status(400).json({ erro: 'Apartamento fora do range do bloco' });
  }

  // Calcula o número base (automático) do apto editado, para descobrir o deslocamento
  // (diferença) entre o rótulo customizado informado e o número automático original.
  function multiplicadorAndar(aptoPorAndar) {
    const qtd = Math.max(1, Number(aptoPorAndar) || 1);
    let mult = 10;
    while (qtd > mult - 1) mult *= 10;
    return mult;
  }
  // Recalcula o "número de andar sequencial" (1-based, contando todos os blocos anteriores + andares deste bloco)
  let numeroAndarBase = 0;
  for (let i = 0; i < blocoIdx; i++) numeroAndarBase += blocos[i].qtd_andares;

  const numeroAndarEditado = numeroAndarBase + andarEditado + 1;
  const mult = multiplicadorAndar(bloco.apto_por_andar);
  const numeroAutomaticoEditado = numeroAndarEditado * mult + (posEditada + 1);

  const rotuloNumerico = Number(rotulo);
  const deslocamento = !isNaN(rotuloNumerico) ? (rotuloNumerico - numeroAutomaticoEditado) : null;

  const atualizados = [];

  // 1) Salva o rótulo do apto editado
  await db.run(`INSERT INTO obra_apto_rotulos (obra_id, celula_key, rotulo, atualizado_em)
    VALUES (?,?,?, NOW())
    ON CONFLICT(obra_id, celula_key) DO UPDATE SET rotulo = EXCLUDED.rotulo, atualizado_em = EXCLUDED.atualizado_em`,
    req.params.id, celula_key, String(rotulo));
  atualizados.push({ key: celula_key, rotulo: String(rotulo) });

  // Se não foi possível interpretar como número, não há como recalcular os demais em sequência
  // (o rótulo é só textual/cosmético) — salva apenas o próprio e retorna.
  if (deslocamento === null) {
    await registrar(req.usuario.id, 'RENOMEAR_APTO', 'obra_apto_rotulos', req.params.id, { celula_key, rotulo });
    return res.json({ ok: true, atualizados });
  }

  // 2) Resequencia os demais apartamentos do MESMO andar (mesma lógica de deslocamento)
  for (let pos = 0; pos < bloco.apto_por_andar; pos++) {
    if (pos === posEditada) continue;
    const numAuto = numeroAndarEditado * mult + (pos + 1);
    const novoRotulo = String(numAuto + deslocamento);
    const key = `apto-b${blocoIdx}-a${andarEditado}-${pos}`;
    await db.run(`INSERT INTO obra_apto_rotulos (obra_id, celula_key, rotulo, atualizado_em)
      VALUES (?,?,?, NOW())
      ON CONFLICT(obra_id, celula_key) DO UPDATE SET rotulo = EXCLUDED.rotulo, atualizado_em = EXCLUDED.atualizado_em`,
      req.params.id, key, novoRotulo);
    atualizados.push({ key, rotulo: novoRotulo });
  }

  // 3) Resequencia todos os andares ACIMA, dentro do MESMO bloco (mesmo deslocamento aplicado)
  for (let andar = andarEditado + 1; andar < bloco.qtd_andares; andar++) {
    const numeroAndarAtual = numeroAndarBase + andar + 1;
    for (let pos = 0; pos < bloco.apto_por_andar; pos++) {
      const numAuto = numeroAndarAtual * mult + (pos + 1);
      const novoRotulo = String(numAuto + deslocamento);
      const key = `apto-b${blocoIdx}-a${andar}-${pos}`;
      await db.run(`INSERT INTO obra_apto_rotulos (obra_id, celula_key, rotulo, atualizado_em)
        VALUES (?,?,?, NOW())
        ON CONFLICT(obra_id, celula_key) DO UPDATE SET rotulo = EXCLUDED.rotulo, atualizado_em = EXCLUDED.atualizado_em`,
        req.params.id, key, novoRotulo);
      atualizados.push({ key, rotulo: novoRotulo });
    }
  }

  await registrar(req.usuario.id, 'RENOMEAR_APTO', 'obra_apto_rotulos', req.params.id,
    { celula_key, rotulo, deslocamento, qtd_atualizados: atualizados.length });
  res.json({ ok: true, atualizados });
});

// Remove o rótulo customizado de um apartamento (volta a usar a numeração automática).
router.delete('/:id/rotulos-aptos/:celulaKey', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  await db.run('DELETE FROM obra_apto_rotulos WHERE obra_id = ? AND celula_key = ?', req.params.id, req.params.celulaKey);
  await registrar(req.usuario.id, 'REMOVER_ROTULO_APTO', 'obra_apto_rotulos', req.params.id, { celula_key: req.params.celulaKey });
  res.json({ ok: true });
});

// ---- Rótulos customizados de ANDAR (coluna à esquerda do desenho: T, 1, 2, 3...) ----
// Usado, por exemplo, quando a obra tem subsolos (2SS, 1SS) antes do térreo. O rótulo padrão de
// cada "slot" (posição do andar contando do térreo pra cima: slot 0 = térreo, slot 1 = 1º andar,
// slot 2 = 2º andar...) é "T" para o slot 0 e o número do slot para os demais.
function rotuloAndarPadrao(slot) {
  return slot === 0 ? 'T' : String(slot);
}

function totalSlotsAndar(obra) {
  const blocos = obra.blocos_pavimentos ? JSON.parse(obra.blocos_pavimentos) : [];
  return 1 + blocos.reduce((soma, b) => soma + (b.qtd_andares || 0), 0); // +1 pelo térreo (slot 0)
}

// Retorna um mapa { slot_index: rotulo } com os rótulos de andar já customizados nesta obra.
router.get('/:id/rotulos-andares', async (req, res) => {
  const linhas = await db.all('SELECT slot_index, rotulo FROM obra_andar_rotulos WHERE obra_id = ?', req.params.id);
  const mapa = {};
  linhas.forEach(l => { mapa[l.slot_index] = l.rotulo; });
  res.json(mapa);
});

// Define o rótulo de UM andar (slot). Se seguir_sequencia=true, insere o novo rótulo naquele slot
// e desloca os rótulos que já existiam dali pra cima em 1 posição (o rótulo que estava no slot
// editado passa para o slot seguinte, e assim por diante); o rótulo do último slot "sai" da lista
// (não há posição acima para recebê-lo). Se seguir_sequencia=false, altera apenas aquele slot.
router.put('/:id/rotulos-andares', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const { slot_index, rotulo, seguir_sequencia } = req.body;
  if (slot_index === undefined || slot_index === null || !rotulo) {
    return res.status(400).json({ erro: 'slot_index e rotulo são obrigatórios' });
  }
  const slotIndex = Number(slot_index);
  const obra = await db.get('SELECT * FROM obras WHERE id = ?', req.params.id);
  if (!obra) return res.status(404).json({ erro: 'Obra não encontrada' });

  const totalSlots = totalSlotsAndar(obra);
  if (isNaN(slotIndex) || slotIndex < 0 || slotIndex >= totalSlots) {
    return res.status(400).json({ erro: 'Andar (slot) fora do range desta obra' });
  }

  async function upsertSlot(slot, valor) {
    await db.run(`INSERT INTO obra_andar_rotulos (obra_id, slot_index, rotulo, atualizado_em)
      VALUES (?,?,?, NOW())
      ON CONFLICT(obra_id, slot_index) DO UPDATE SET rotulo = EXCLUDED.rotulo, atualizado_em = EXCLUDED.atualizado_em`,
      req.params.id, slot, String(valor));
  }

  if (!seguir_sequencia) {
    await upsertSlot(slotIndex, rotulo);
    await registrar(req.usuario.id, 'RENOMEAR_ANDAR', 'obra_andar_rotulos', req.params.id, { slot_index: slotIndex, rotulo });
    return res.json({ ok: true });
  }

  // Captura os rótulos ATUAIS (customizados ou padrão) de todos os slots a partir do editado,
  // antes de fazer qualquer alteração, para poder deslocá-los corretamente em cascata.
  const existentes = await db.all('SELECT slot_index, rotulo FROM obra_andar_rotulos WHERE obra_id = ?', req.params.id);
  const mapaAtual = {};
  existentes.forEach(l => { mapaAtual[l.slot_index] = l.rotulo; });
  function labelAtual(slot) {
    return mapaAtual[slot] !== undefined ? mapaAtual[slot] : rotuloAndarPadrao(slot);
  }

  // Desloca de cima para baixo (do topo até slotIndex+1) para não perder valores no caminho:
  // o slot "i" passa a ter o rótulo que estava no slot "i-1".
  for (let i = totalSlots - 1; i > slotIndex; i--) {
    await upsertSlot(i, labelAtual(i - 1));
  }
  await upsertSlot(slotIndex, rotulo);

  await registrar(req.usuario.id, 'RENOMEAR_ANDAR', 'obra_andar_rotulos', req.params.id,
    { slot_index: slotIndex, rotulo, seguir_sequencia: true });
  res.json({ ok: true });
});

// Aplica a mesma quantidade de UM apartamento (mesma posição/terminação) em VÁRIOS andares
// selecionados de uma vez, dentro do MESMO bloco. Atalho direto do desenho do prédio
// (equivalente ao "Replicar" da tela de Quantidades, mas com múltipla seleção de andares).
router.put('/servicos/:servicoId/quantidades/aplicar-varios-andares', permitir('RH', 'ADM', 'ENGENHEIRO', 'MESTRE'), async (req, res) => {
  const { celula_key_origem, andares_destino, quantidade } = req.body;
  if (!celula_key_origem) return res.status(400).json({ erro: 'celula_key_origem é obrigatório' });
  if (!Array.isArray(andares_destino) || andares_destino.length === 0) {
    return res.status(400).json({ erro: 'andares_destino (lista) é obrigatório' });
  }

  const info = parseCelulaReplicavel(celula_key_origem);
  if (!info) return res.status(400).json({ erro: 'Só é possível aplicar em células de apartamento, pavimento ou frente/fundo' });
  const { blocoIdx, montarKey } = info;

  const servico = await db.get('SELECT * FROM obra_servicos WHERE id = ?', req.params.servicoId);
  if (!servico) return res.status(404).json({ erro: 'Serviço não encontrado' });
  const obra = await db.get('SELECT * FROM obras WHERE id = ?', servico.obra_id);
  const blocos = obra.blocos_pavimentos ? JSON.parse(obra.blocos_pavimentos) : [];
  const bloco = blocos[blocoIdx];
  if (!bloco) return res.status(400).json({ erro: 'Bloco de pavimentos não encontrado' });

  let qtd = quantidade;
  if (qtd === undefined || qtd === null) {
    const linhaOrigem = await db.get('SELECT quantidade FROM obra_servico_quantidades WHERE obra_servico_id = ? AND celula_key = ?',
      req.params.servicoId, celula_key_origem);
    qtd = linhaOrigem ? linhaOrigem.quantidade : 0;
  }
  qtd = Number(qtd) || 0;

  const celulasAtualizadas = [];
  for (const andarRaw of andares_destino) {
    const andar = Number(andarRaw);
    if (isNaN(andar) || andar < 0 || andar >= bloco.qtd_andares) continue;
    const key = montarKey(andar);
    await db.run(`INSERT INTO obra_servico_quantidades (obra_servico_id, celula_key, quantidade, atualizado_em)
      VALUES (?,?,?, NOW())
      ON CONFLICT(obra_servico_id, celula_key) DO UPDATE SET quantidade = EXCLUDED.quantidade, atualizado_em = EXCLUDED.atualizado_em`,
      req.params.servicoId, key, qtd);
    celulasAtualizadas.push(key);
  }

  await registrar(req.usuario.id, 'APLICAR_QUANTIDADE_VARIOS_ANDARES', 'obra_servico_quantidades', req.params.servicoId,
    { celula_key_origem, andares_destino, quantidade: qtd, celulas: celulasAtualizadas });
  recalcularServicoEmSegundoPlano(req.params.servicoId);
  res.json({ ok: true, quantidade: qtd, atualizados: celulasAtualizadas.length, celulas: celulasAtualizadas });
});


// ===========================================================================================
// SERVIÇO DE VALOR MANUAL ("ADM")
// ===========================================================================================
//
// Diferente dos demais serviços, o ADM não é medido por local: não há célula a marcar no
// desenho do prédio. Cada linha é simplesmente "pessoa + valor + observação", dentro de um mês.
//
// Para não criar uma tabela nova (e para que esses valores entrem na Medição automaticamente,
// já que ela lê obra_servico_celulas), cada lançamento é gravado como uma célula com
// celula_key fixa = 'ADM'. A chave única da tabela é (obra_servico_id, celula_key, mes_ciclo,
// colaborador_id), o que garante UMA linha por pessoa/mês — exatamente a regra desejada.
const CELULA_ADM = 'ADM';

// Lista os lançamentos do serviço manual num mês, já com o nome da pessoa.
router.get('/servicos/:servicoId/manual', async (req, res) => {
  const { mes } = req.query;
  if (!mes) return res.status(400).json({ erro: 'mes (YYYY-MM) é obrigatório' });

  const linhas = await db.all(
    `SELECT cel.id, cel.colaborador_id, cel.valor, cel.observacao,
            c.nome, c.tipo, c.funcao, c.contato_responsavel
     FROM obra_servico_celulas cel
     JOIN colaboradores c ON c.id = cel.colaborador_id
     WHERE cel.obra_servico_id = ? AND cel.celula_key = ? AND cel.mes_ciclo = ?
     ORDER BY c.nome`,
    req.params.servicoId, CELULA_ADM, mes
  );

  res.json(linhas.map(l => ({
    ...l,
    valor: Number(l.valor) || 0,
    funcao: l.tipo === 'PJ' ? (l.contato_responsavel || '') : (l.funcao || '')
  })));
});

// Cria ou atualiza o lançamento de UMA pessoa no mês. O mesmo colaborador lançado duas vezes
// atualiza a linha existente (chave única), em vez de duplicar.
router.post('/servicos/:servicoId/manual', permitir('ENGENHEIRO', 'MESTRE', 'ADM', 'RH'), async (req, res) => {
  const { colaborador_id, mes_ciclo, valor, observacao } = req.body;
  if (!colaborador_id || !mes_ciclo) return res.status(400).json({ erro: 'colaborador_id e mes_ciclo são obrigatórios' });

  const servico = await db.get('SELECT * FROM obra_servicos WHERE id = ? AND excluido = 0', req.params.servicoId);
  if (!servico) return res.status(404).json({ erro: 'Serviço não encontrado' });
  if (!servico.valor_manual) return res.status(400).json({ erro: 'Este serviço não é de lançamento manual.' });

  // Mesma trava dos demais lançamentos: mês já pago não pode ser alterado.
  if (await bloquearSeCicloPago(res, [Number(colaborador_id)], mes_ciclo)) return;

  const valorNum = Number(valor) || 0;
  const existente = await db.get(
    `SELECT id FROM obra_servico_celulas
     WHERE obra_servico_id = ? AND celula_key = ? AND mes_ciclo = ? AND colaborador_id = ?`,
    req.params.servicoId, CELULA_ADM, mes_ciclo, colaborador_id
  );

  if (existente) {
    await db.run(
      'UPDATE obra_servico_celulas SET valor = ?, observacao = ? WHERE id = ?',
      valorNum, observacao || null, existente.id
    );
    await registrar(req.usuario.id, 'EDITAR_LANCAMENTO_MANUAL', 'obra_servico_celulas', existente.id, req.body);
    return res.json({ id: existente.id, atualizado: true });
  }

  // quantidade = 1 apenas para manter a coluna coerente; o que vale é o valor digitado.
  const info = await db.run(
    `INSERT INTO obra_servico_celulas
     (obra_servico_id, celula_key, colaborador_id, grupo_id, mes_ciclo, quantidade, valor, observacao, criado_por)
     VALUES (?,?,?,NULL,?,1,?,?,?)`,
    req.params.servicoId, CELULA_ADM, colaborador_id, mes_ciclo, valorNum, observacao || null, req.usuario.id
  );
  await registrar(req.usuario.id, 'CRIAR_LANCAMENTO_MANUAL', 'obra_servico_celulas', info.lastInsertRowid, req.body);
  res.json({ id: info.lastInsertRowid });
});

router.delete('/servicos/:servicoId/manual/:id', permitir('ENGENHEIRO', 'MESTRE', 'ADM', 'RH'), async (req, res) => {
  const linha = await db.get(
    'SELECT * FROM obra_servico_celulas WHERE id = ? AND obra_servico_id = ?',
    req.params.id, req.params.servicoId
  );
  if (!linha) return res.status(404).json({ erro: 'Lançamento não encontrado' });
  if (await bloquearSeCicloPago(res, [linha.colaborador_id], linha.mes_ciclo)) return;

  await db.run('DELETE FROM obra_servico_celulas WHERE id = ?', req.params.id);
  await registrar(req.usuario.id, 'REMOVER_LANCAMENTO_MANUAL', 'obra_servico_celulas', req.params.id, linha);
  res.json({ ok: true });
});

module.exports = router;
