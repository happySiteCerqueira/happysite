import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import api from '../api/api';
import { useAuth } from '../context/AuthContext';
import { useApuracao } from '../context/ApuracaoContext';
import PredioDesenho from '../components/PredioDesenho';
import ObraWizard from '../components/ObraWizard';
import { gerarListaCelulas } from '../utils/celulasPredio';

export default function ObraDetalhe() {
  const { id } = useParams();
  const { temPermissao } = useAuth();
  const [obra, setObra] = useState(null);
  const [servicoAtivoId, setServicoAtivoId] = useState(null);
  const [pessoasLiberadas, setPessoasLiberadas] = useState([]);
  const [todasPessoas, setTodasPessoas] = useState([]);
  const [grupos, setGrupos] = useState([]);
  const [marcacoes, setMarcacoes] = useState({});
  // Usa a Data de Apuração global (seletor no topo do sistema), em vez de um mês próprio da tela.
  const { mes, setMes } = useApuracao();
  const [celulaSelecionada, setCelulaSelecionada] = useState(null);
  // Marcação de equipe avulsa: quando ligado, o modal permite escolher VÁRIAS pessoas e o valor
  // total da célula é dividido entre elas (serviço feito por uma turma que muda a cada medição).
  const [modoEquipe, setModoEquipe] = useState(false);
  const [equipeSelecionada, setEquipeSelecionada] = useState([]); // ids marcados
  const [ajustesValor, setAjustesValor] = useState({}); // { colaboradorId: valor } quando editado à mão
  const [quantidadeModalCelula, setQuantidadeModalCelula] = useState('');
  // Modal somente leitura: mostra quem executou uma célula já marcada em um mês anterior
  // (histórica), sem permitir editar/remarcar.
  const [celulaHistoricaSelecionada, setCelulaHistoricaSelecionada] = useState(null);
  // Mover uma medição lançada no mês errado para o mês correto (sem desmarcar e refazer).
  // Guarda { celulaKey, mesOrigem } enquanto o usuário escolhe o mês de destino.
  const [movendoMes, setMovendoMes] = useState(null);
  const [mesDestino, setMesDestino] = useState('');
  // Busca na tela "Configurar serviço": com muitos colaboradores, rolar a lista inteira é lento.
  const [buscaPessoa, setBuscaPessoa] = useState('');
  const [filtroFuncao, setFiltroFuncao] = useState('');
  // Escape manual: traz TODOS os desligados, inclusive os antigos (fora da janela de carência).
  const [incluirDesligados, setIncluirDesligados] = useState(false);

  const [mostrarConfigServico, setMostrarConfigServico] = useState(false);

  const [importandoPrecos, setImportandoPrecos] = useState(false);
  const [novoGrupoNome, setNovoGrupoNome] = useState('');
  const [addObrasGrupoId, setAddObrasGrupoId] = useState(null); // id do grupo com o popup "Add Obras" aberto
  const [addObrasInfo, setAddObrasInfo] = useState(null); // { servico_nome, obra_atual_nome, obras: [...] }
  const [addObrasSelecao, setAddObrasSelecao] = useState(new Set()); // obra_servico_id marcados no popup
  const [salvandoAddObras, setSalvandoAddObras] = useState(false);
  const [mostrarEditarServicos, setMostrarEditarServicos] = useState(false);
  const [servicosPadrao, setServicosPadrao] = useState([]);
  const [selecaoServicos, setSelecaoServicos] = useState(new Set());
  const [novoServicoNome, setNovoServicoNome] = useState('');
  const [salvandoServicos, setSalvandoServicos] = useState(false);
  const [avisoServicos, setAvisoServicos] = useState('');
  const [ordemAbas, setOrdemAbas] = useState([]); // lista de ids na ordem exibida (para drag-and-drop)
  const [arrastandoId, setArrastandoId] = useState(null);
  const [sobreId, setSobreId] = useState(null);
  const [mostrarRevisaoObra, setMostrarRevisaoObra] = useState(false);

  // ---- Tela de Quantidades (quantidade cadastrada por célula, base do cálculo de valor) ----
  const [mostrarQuantidades, setMostrarQuantidades] = useState(false);
  const [listaCelulasQtd, setListaCelulasQtd] = useState([]);
  const [quantidadesMapa, setQuantidadesMapa] = useState({});
  const [importandoQuantidades, setImportandoQuantidades] = useState(false);
  // etapa do fluxo dentro do modal: 'inicio' (importar/manual) -> 'individual' | 'grupo'
  const [etapaQuantidades, setEtapaQuantidades] = useState('inicio');
  const [selecaoGrupoQtd, setSelecaoGrupoQtd] = useState(new Set()); // células marcadas p/ aplicar quantidade em lote
  const [valorGrupoQtd, setValorGrupoQtd] = useState('');
  const [aplicandoGrupoQtd, setAplicandoGrupoQtd] = useState(false);
  const [celulaReplicando, setCelulaReplicando] = useState(null); // key da célula com popover de replicar aberto
  const [andarDestinoReplicar, setAndarDestinoReplicar] = useState('');
  const [replicando, setReplicando] = useState(false);

  // ---- Rótulos customizados de apartamento (por OBRA, compartilhado entre todas as abas) ----
  const [rotulosAptos, setRotulosAptos] = useState({});
  const [mostrarAlterarNome, setMostrarAlterarNome] = useState(false);
  const [novoNomeApto, setNovoNomeApto] = useState('');
  const [salvandoNome, setSalvandoNome] = useState(false);

  // ---- Rótulos customizados de ANDAR (coluna à esquerda do desenho: T, 1, 2, 3...) ----
  // Usado, por exemplo, para obras com subsolo (2SS, 1SS antes do térreo). Compartilhado entre
  // todas as abas de serviço, igual aos rótulos de apartamento.
  const [rotulosAndares, setRotulosAndares] = useState({});
  const [andarEditando, setAndarEditando] = useState(null); // { slot, valorAtual }
  const [novoNomeAndar, setNovoNomeAndar] = useState('');
  const [salvandoAndar, setSalvandoAndar] = useState(false);

  // ---- Definir quantidade em vários andares (atalho direto do desenho) ----
  const [mostrarQtdVariosAndares, setMostrarQtdVariosAndares] = useState(false);
  const [valorQtdVariosAndares, setValorQtdVariosAndares] = useState('');
  const [andaresSelecionadosQtd, setAndaresSelecionadosQtd] = useState(new Set());
  const [aplicandoQtdVariosAndares, setAplicandoQtdVariosAndares] = useState(false);
  const [mostrarQtdCelula, setMostrarQtdCelula] = useState(false);
  const [valorQtdCelula, setValorQtdCelula] = useState('');
  const [salvandoQtdCelula, setSalvandoQtdCelula] = useState(false);

  function carregarObra() {
    api.get(`/obras/${id}`).then(res => {
      setObra(res.data);
      setOrdemAbas((res.data.servicos || []).map(s => s.id));
      if (!servicoAtivoId && res.data.servicos?.length) setServicoAtivoId(res.data.servicos[0].id);
    });
    api.get(`/obras/${id}/rotulos-aptos`).then(res => setRotulosAptos(res.data || {}));
    api.get(`/obras/${id}/rotulos-andares`).then(res => setRotulosAndares(res.data || {}));
  }
  useEffect(carregarObra, [id]);

  // Abre o modal de renomear andar (coluna à esquerda do desenho). "valorAtual" é o rótulo
  // exibido no momento do clique (customizado ou padrão), usado como valor inicial do campo.
  function abrirEditarAndar(slot, valorAtual) {
    if (!temPermissao('ENGENHEIRO', 'MESTRE', 'RH')) return;
    setAndarEditando({ slot });
    setNovoNomeAndar(String(valorAtual ?? ''));
  }

  async function salvarNomeAndar(seguirSequencia) {
    if (!andarEditando || !novoNomeAndar.trim()) return;
    setSalvandoAndar(true);
    try {
      await api.put(`/obras/${id}/rotulos-andares`, {
        slot_index: andarEditando.slot,
        rotulo: novoNomeAndar.trim(),
        seguir_sequencia: seguirSequencia
      });
      setAndarEditando(null);
      api.get(`/obras/${id}/rotulos-andares`).then(res => setRotulosAndares(res.data || {}));
    } catch (err) {
      alert(err.response?.data?.erro || 'Erro ao renomear andar');
    }
    setSalvandoAndar(false);
  }


  function iniciarArraste(servicoId) {
    setArrastandoId(servicoId);
  }

  function passarSobre(e, servicoId) {
    e.preventDefault();
    if (servicoId !== sobreId) setSobreId(servicoId);
  }

  function soltarAba(e, servicoIdDestino) {
    e.preventDefault();
    setSobreId(null);
    if (!arrastandoId || arrastandoId === servicoIdDestino) { setArrastandoId(null); return; }
    setOrdemAbas(prev => {
      const nova = prev.slice();
      const origemIdx = nova.indexOf(arrastandoId);
      const destinoIdx = nova.indexOf(servicoIdDestino);
      if (origemIdx === -1 || destinoIdx === -1) return prev;
      nova.splice(origemIdx, 1);
      nova.splice(destinoIdx, 0, arrastandoId);
      api.put(`/obras/${id}/servicos/reordenar`, { ids: nova }).catch(() => {});
      return nova;
    });
    setArrastandoId(null);
  }

  useEffect(() => {
    // status=todos (inclui desligados): uma medição já lançada é registro HISTÓRICO e precisa
    // continuar mostrando quem executou, mesmo que a pessoa tenha sido desativada depois.
    // Sem isso, o nome sumia do desenho/modal e parecia que a marcação havia se perdido —
    // embora os dados sempre tenham permanecido íntegros no banco.
    api.get('/colaboradores', { params: { status: 'todos' } }).then(res => setTodasPessoas(res.data));
  }, []);

  useEffect(() => {
    if (!servicoAtivoId) return;
    api.get(`/obras/servicos/${servicoAtivoId}/pessoas`).then(res => setPessoasLiberadas(res.data));
    carregarGrupos();
    carregarCelulas();
    // Carrega as quantidades já cadastradas para este serviço, mesmo sem abrir o modal de
    // Quantidades, pois o desenho usa esse mapa para pintar em cinza-pendência as células
    // ainda sem quantidade definida.
    api.get(`/obras/servicos/${servicoAtivoId}/quantidades`).then(res => setQuantidadesMapa(res.data || {}));
  }, [servicoAtivoId, mes]);

  function carregarGrupos() {
    if (!servicoAtivoId) return;
    api.get(`/obras/servicos/${servicoAtivoId}/grupos`).then(res => setGrupos(res.data));
  }

  // Retorna a Promise do api.get para que quem chama possa aguardar o recarregamento terminar
  // (ex: marcarEquipe, que só fecha o modal depois que a tela já refletiu a marcação nova).
  // ATENÇÃO: esta função NÃO é usada diretamente em useEffect — se algum dia for, precisa ser
  // envolvida em () => carregarCelulas(), pois o React trata o retorno como função de limpeza.
  function carregarCelulas() {
    if (!servicoAtivoId) return Promise.resolve();
    // Busca as marcações de TODOS os meses deste serviço (sem filtrar por "mes"), para que uma
    // célula já executada em um mês anterior não "suma" (fique cinza, como se nunca tivesse sido
    // marcada) ao trocar a Data de Apuração para o mês seguinte. Se a célula tiver marcação no mês
    // atualmente selecionado, ela continua com o comportamento normal (clicável, cor da pessoa/
    // grupo). Se só tiver marcação em outro mês, é exibida em verde clarinho e fica bloqueada
    // (não é possível marcar de novo), mostrando o mês/ano em que foi executada.
    return api.get(`/obras/servicos/${servicoAtivoId}/celulas`).then(res => {
      const porCelula = {};
      res.data.forEach(c => {
        if (!porCelula[c.celula_key]) porCelula[c.celula_key] = [];
        porCelula[c.celula_key].push(c);
      });

      const map = {};
      Object.keys(porCelula).forEach(key => {
        const linhas = porCelula[key];
        const linhasDoMesAtual = linhas.filter(l => l.mes_ciclo === mes);

        if (linhasDoMesAtual.length > 0) {
          const base = linhasDoMesAtual[0];
          // "linhas" guarda TODAS as pessoas marcadas nesta célula/mês (com quantidade e valor de
          // cada uma). É o que permite reabrir a célula e ver como foi medido — inclusive no modo
          // "várias pessoas", em que grupo_id é NULL e por isso não entra em membrosGrupo.
          map[key] = { ...base, membrosGrupo: [], linhas: linhasDoMesAtual };
          linhasDoMesAtual.forEach(l => { if (l.grupo_id) map[key].membrosGrupo.push(l.colaborador_id); });
          return;
        }

        // Sem marcação no mês atual: usa a marcação já feita em outro mês (a mais recente entre
        // elas), exibida como histórica/bloqueada.
        const mesesOrdenados = [...new Set(linhas.map(l => l.mes_ciclo))].sort().reverse();
        const mesMaisRecente = mesesOrdenados[0];
        const linhasDoMesHistorico = linhas.filter(l => l.mes_ciclo === mesMaisRecente);
        const base = linhasDoMesHistorico[0];
        // "linhas" também aqui: sem isso, uma célula medida em mês ANTERIOR (ex: consultar em
        // novembro algo medido em setembro) mostrava apenas a primeira pessoa, dando a impressão
        // de que a divisão entre vários colaboradores havia se perdido.
        map[key] = { ...base, membrosGrupo: [], historica: true, linhas: linhasDoMesHistorico };
        linhasDoMesHistorico.forEach(l => { if (l.grupo_id) map[key].membrosGrupo.push(l.colaborador_id); });
      });

      setMarcacoes(map);
    });
  }

  const servicoAtivo = obra?.servicos?.find(s => s.id === servicoAtivoId);
  const pessoasPorId = {};
  todasPessoas.forEach(p => { pessoasPorId[p.id] = p; });
  // NOTA: "todasPessoas" inclui desligados de propósito, para que medições antigas continuem
  // mostrando o nome de quem executou. Nas listas de CONFIGURAÇÃO (liberar pessoas no serviço e
  // montar grupos) elas são filtradas com p.ativo !== 0 no próprio JSX — mantendo visível apenas
  // quem já estiver vinculado, para que ainda seja possível removê-la.

  // Função/cargo da pessoa: empreiteiros (PJ) não têm "função", usam o contato responsável —
  // mesmo padrão já adotado em Medição, Diárias e Prestadores.
  function funcaoDe(p) {
    return (p.tipo === 'PJ' ? p.contato_responsavel : p.funcao) || '';
  }

  // Opções do filtro de cargo, montadas a partir de quem está ativo (sem repetir, em ordem).
  //
  // O agrupamento ignora maiúsculas/minúsculas e espaços sobrando: o campo é texto livre e,
  // sem isto, "Ajudante" e "AJUDANTE" viravam DUAS opções no filtro, com as pessoas divididas
  // entre elas. Ver normalizarFuncao em server/routes/colaboradores.js.
  const chaveFuncao = f => (f || '').trim().replace(/\s+/g, ' ').toUpperCase();
  const funcoesDisponiveis = [...new Map(
    todasPessoas
      .filter(p => p.ativo !== 0)
      .map(funcaoDe)
      .filter(f => f.trim())
      .map(f => [chaveFuncao(f), f.trim()])
  ).values()].sort((a, b) => a.localeCompare(b, 'pt-BR'));

  // Janela de carência após o desligamento. Motivo: o pagamento é feito no mês seguinte ao
  // trabalho, então quem saiu dia 05 ainda tem produção a medir/receber na virada do mês.
  // 35 dias cobre com folga esse ciclo (saiu dia 05 → continua disponível até dia ~09/10 do
  // mês seguinte), evitando ter que reativar a pessoa só para fechar a medição.
  const DIAS_CARENCIA_DESLIGADO = 35;

  // Dias desde o desligamento. Retorna null quando a pessoa está ativa ou quando a data é
  // desconhecida (desligamentos anteriores à criação da coluna data_desligamento).
  function diasDesdeDesligamento(p) {
    if (p.ativo !== 0 || !p.data_desligamento) return null;
    const d = new Date(p.data_desligamento);
    if (isNaN(d.getTime())) return null;
    return Math.floor((Date.now() - d.getTime()) / (1000 * 60 * 60 * 24));
  }

  // Pessoa desligada que ainda está dentro da janela — aparece automaticamente nas listas.
  function dentroDaCarencia(p) {
    const dias = diasDesdeDesligamento(p);
    return dias !== null && dias <= DIAS_CARENCIA_DESLIGADO;
  }

  // Aplica busca por nome (ignora acentos e maiúsculas) e filtro por cargo.
  // "jaVinculada" entra sempre, mesmo que não case com os filtros, para que uma pessoa já
  // marcada nunca fique escondida — senão seria impossível desmarcá-la.
  function filtrarPessoas(lista, jaVinculada) {
    const termo = buscaPessoa.trim().toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    return lista.filter(p => {
      if (jaVinculada(p)) return true;
      // Desligados: entram se estiverem na carência (automático) ou se o usuário pediu todos.
      if (p.ativo === 0 && !incluirDesligados && !dentroDaCarencia(p)) return false;
      if (filtroFuncao && chaveFuncao(funcaoDe(p)) !== chaveFuncao(filtroFuncao)) return false;
      if (!termo) return true;
      const nome = (p.nome || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      return nome.includes(termo);
    });
  }

  // Texto curto do status de desligamento, exibido ao lado do nome nas listas.
  function rotuloDesligado(p) {
    if (p.ativo !== 0) return null;
    const dias = diasDesdeDesligamento(p);
    if (dias === null) return '(desligado)';
    if (dias <= DIAS_CARENCIA_DESLIGADO) {
      return `(desligado há ${dias} dia${dias === 1 ? '' : 's'})`;
    }
    return '(desligado)';
  }
  const gruposPorId = {};
  grupos.forEach(g => { gruposPorId[g.id] = g; });

  function abrirSelecaoPessoa(celulaKey) {
    if (!temPermissao('ENGENHEIRO', 'MESTRE', 'RH')) return;
    setCelulaSelecionada(celulaKey);
    const qtdAtual = quantidadesMapa[celulaKey];
    setQuantidadeModalCelula(qtdAtual != null ? String(qtdAtual) : '');
    // Sempre começa no modo normal (1 pessoa/grupo); a seleção múltipla é opcional.
    setModoEquipe(false);
    setEquipeSelecionada([]);
    setAjustesValor({});
  }

  // Abre o modal somente leitura mostrando quem executou uma célula já marcada em um mês
  // anterior (histórica) — não permite editar/remarcar, apenas consultar.
  function abrirCelulaHistorica(celulaKey, marc) {
    setCelulaHistoricaSelecionada({ celulaKey, marc });
  }

  function rotuloMesAno(mesCiclo) {
    if (!mesCiclo) return '';
    const [ano, m] = mesCiclo.split('-');
    const nomes = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    return `${nomes[Number(m) - 1]}/${ano}`;
  }


  // Se o usuário alterou o campo de quantidade dentro do modal "Quem executou", envia esse valor
  // junto na marcação e também persiste na tabela de quantidades (mantém quantidadesMapa em dia).
  async function salvarQuantidadeModalSeAlterada() {
    if (quantidadeModalCelula === '' || quantidadeModalCelula == null) return undefined;
    const valor = Number(quantidadeModalCelula);
    if (isNaN(valor)) return undefined;
    await api.put(`/obras/servicos/${servicoAtivoId}/quantidades`, { celula_key: celulaSelecionada, quantidade: valor });
    setQuantidadesMapa(prev => ({ ...prev, [celulaSelecionada]: valor }));
    return valor;
  }

  async function marcarPessoa(colaboradorId) {
    const quantidade = await salvarQuantidadeModalSeAlterada();
    await api.post(`/obras/servicos/${servicoAtivoId}/celulas`, {
      celula_key: celulaSelecionada,
      colaborador_id: colaboradorId,
      mes_ciclo: mes,
      ...(quantidade !== undefined ? { quantidade } : {})
      // sem "quantidade": o backend usa a quantidade cadastrada nessa célula (tela Quantidades),
      // ou 1 se nenhuma tiver sido definida ainda.
    });
    setCelulaSelecionada(null);
    carregarCelulas();
  }

  // Marca VÁRIAS pessoas avulsas (equipe que muda a cada medição, sem grupo fixo cadastrado).
  // A quantidade/valor é sempre do serviço como um todo: o backend divide o total entre os
  // selecionados. "ajustes" é opcional — { colaboradorId: valor } quando o usuário editou
  // manualmente quanto alguém recebe; os demais ficam com a divisão igual do restante.
  async function marcarEquipe(ids, ajustes) {
    if (!ids || ids.length === 0) return;
    const quantidade = await salvarQuantidadeModalSeAlterada();

    // Monta a lista enviando, para cada pessoa, o valor final já calculado na tela (respeitando
    // os ajustes de qtd/unitário/total) e a quantidade atribuída a ela. Quem não teve nenhum
    // ajuste vai sem esses campos e o backend aplica a divisão igual.
    const qtdBase = quantidade !== undefined
      ? Number(quantidade)
      : (quantidadesMapa[celulaSelecionada] ?? 1);
    const unitBase = Number(servicoAtivo?.valor_unitario) || 0;
    const qtdPorPessoa = ids.length > 0 ? (Number(qtdBase) || 0) / ids.length : 0;

    const payloadPessoas = ids.map(id => {
      const a = (ajustes && ajustes[id]) || {};
      const temQtd = a.qtd !== undefined && a.qtd !== '';
      const temUnit = a.unit !== undefined && a.unit !== '';
      const temTotal = a.total !== undefined && a.total !== '';

      if (!temQtd && !temUnit && !temTotal) return { colaborador_id: id };

      const q = temQtd ? Number(a.qtd) : qtdPorPessoa;
      const u = temUnit ? Number(a.unit) : unitBase;
      const valorFinal = temTotal ? Number(a.total) : q * u;

      return { colaborador_id: id, valor: valorFinal, quantidade: q };
    });

    try {
      await api.post(`/obras/servicos/${servicoAtivoId}/celulas`, {
        celula_key: celulaSelecionada,
        colaboradores: payloadPessoas,
        mes_ciclo: mes,
        ...(quantidade !== undefined ? { quantidade } : {})
      });
    } catch (err) {
      // Antes o erro passava despercebido e a marcação simplesmente "sumia" da tela sem
      // explicação. Agora o usuário é avisado e o modal continua aberto para tentar de novo.
      alert(err.response?.data?.erro || 'Erro ao salvar a divisão entre as pessoas.');
      return;
    }

    // Recarrega ANTES de limpar os estados do modal: carregarCelulas() depende de
    // servicoAtivoId/mes e precisa rodar com a tela ainda consistente.
    await carregarCelulas();

    setCelulaSelecionada(null);
    setEquipeSelecionada([]);
    setAjustesValor({});
    setModoEquipe(false);
  }

  async function marcarGrupo(grupoId) {
    const quantidade = await salvarQuantidadeModalSeAlterada();
    await api.post(`/obras/servicos/${servicoAtivoId}/celulas`, {
      celula_key: celulaSelecionada,
      grupo_id: grupoId,
      mes_ciclo: mes,
      ...(quantidade !== undefined ? { quantidade } : {})
    });
    setCelulaSelecionada(null);
    carregarCelulas();
  }


  // Reabre a medição atual em modo de edição: liga o modo equipe e pré-preenche a seleção com
  // as pessoas já lançadas e os valores de cada uma. Assim dá para corrigir só o que está errado
  // (ex: a quantidade de uma pessoa) sem remover a marcação e refazer tudo do zero.
  //
  // Preenchemos QTD e UNITÁRIO (não o total). Antes o total era pré-preenchido como ajuste
  // manual e, como o total manual tem prioridade sobre "qtd x unitário", alterar a quantidade
  // de alguém não mudava o valor que a pessoa recebia — a metragem ficava certa e o dinheiro
  // errado. Gravando o unitário, o total volta a ser recalculado a cada mudança de qtd.
  function editarMarcacaoAtual(linhasMarcadas) {
    if (!linhasMarcadas || linhasMarcadas.length === 0) return;
    const ids = linhasMarcadas.map(l => l.colaborador_id);
    const unitPadrao = Number(servicoAtivo?.valor_unitario) || 0;
    const ajustes = {};
    linhasMarcadas.forEach(l => {
      const q = Number(l.quantidade) || 0;
      const v = Number(l.valor) || 0;
      // Unitário efetivo do que está gravado. Sem quantidade não dá para derivar: nesse caso
      // mantemos o total travado, que é o único dado confiável do lançamento.
      if (q > 0) {
        const unitEfetivo = v / q;
        ajustes[l.colaborador_id] = {
          qtd: String(q),
          // Só grava o unitário quando ele difere do preço do serviço, para o campo continuar
          // em branco (seguindo o padrão) nos casos normais.
          ...(Math.abs(unitEfetivo - unitPadrao) > 0.005
            ? { unit: String(Number(unitEfetivo.toFixed(4))) }
            : {})
        };
      } else {
        ajustes[l.colaborador_id] = { total: String(v) };
      }
    });
    setModoEquipe(true);
    setEquipeSelecionada(ids);
    setAjustesValor(ajustes);
  }

  // Abre o seletor de mês de destino para a célula informada.
  function abrirMoverMes(celulaKey, mesOrigem) {
    setMovendoMes({ celulaKey, mesOrigem });
    setMesDestino(mesOrigem);
  }

  async function confirmarMoverMes() {
    if (!movendoMes || !mesDestino) return;
    try {
      const res = await api.put(`/obras/servicos/${servicoAtivoId}/celulas/mover-mes`, {
        celula_key: movendoMes.celulaKey,
        mes_origem: movendoMes.mesOrigem,
        mes_destino: mesDestino
      });
      alert(`Medição movida para ${mesDestino} (${res.data.movidas} lançamento(s)).`);
      setMovendoMes(null);
      setCelulaSelecionada(null);
      setCelulaHistoricaSelecionada(null);
      await carregarCelulas();
    } catch (err) {
      alert(err.response?.data?.erro || 'Erro ao mover a medição de mês');
    }
  }

  async function desmarcar() {
    await api.post(`/obras/servicos/${servicoAtivoId}/celulas`, {
      celula_key: celulaSelecionada,
      colaborador_id: null,
      mes_ciclo: mes
    });
    setCelulaSelecionada(null);
    carregarCelulas();
  }

  async function vincularPessoa(colaboradorId) {
    await api.post(`/obras/servicos/${servicoAtivoId}/pessoas`, { colaborador_id: colaboradorId });
    api.get(`/obras/servicos/${servicoAtivoId}/pessoas`).then(res => setPessoasLiberadas(res.data));
  }

  async function desvincularPessoa(colaboradorId) {
    await api.delete(`/obras/servicos/${servicoAtivoId}/pessoas/${colaboradorId}`);
    api.get(`/obras/servicos/${servicoAtivoId}/pessoas`).then(res => setPessoasLiberadas(res.data));
  }

  async function salvarConfigServico(campo, valor) {
    await api.put(`/obras/servicos/${servicoAtivoId}`, { [campo]: valor });
    carregarObra();
  }

  // OBS: o botão "Recalcular valores já lançados" foi removido — o recálculo passou a ser
  // automático no servidor sempre que o valor unitário, o preço específico de um colaborador
  // ou a quantidade de uma célula muda (ver server/utils/recalculoAutomatico.js).


  async function removerServico(servicoId, nome) {
    if (!confirm(`Remover a aba de serviço "${nome}" desta obra? Isso apagará todas as marcações feitas nela.`)) return;
    try {
      await api.delete(`/obras/servicos/${servicoId}`);
      if (servicoAtivoId === servicoId) setServicoAtivoId(null);
      carregarObra();
    } catch (err) {
      alert(err.response?.data?.erro || 'Erro ao remover serviço');
    }
  }

  async function abrirEditarServicos() {
    setAvisoServicos('');
    const [resPadrao] = await Promise.all([api.get('/obras/servicos-padrao')]);
    setServicosPadrao(resPadrao.data);
    const nomesAtuais = new Set((obra.servicos || []).map(s => s.nome));
    setSelecaoServicos(nomesAtuais);
    setNovoServicoNome('');
    setMostrarEditarServicos(true);
  }

  function alternarSelecaoServico(nome) {
    setSelecaoServicos(prev => {
      const novo = new Set(prev);
      if (novo.has(nome)) novo.delete(nome); else novo.add(nome);
      return novo;
    });
  }

  function adicionarServicoPersonalizado() {
    const nome = novoServicoNome.trim();
    if (!nome) return;
    setSelecaoServicos(prev => new Set(prev).add(nome));
    setNovoServicoNome('');
  }

  async function salvarServicosEmLote() {
    setSalvandoServicos(true);
    setAvisoServicos('');
    try {
      const res = await api.put(`/obras/${id}/servicos-em-lote`, { nomes: Array.from(selecaoServicos) });
      if (res.data.bloqueados?.length) {
        setAvisoServicos(`Não foi possível remover: ${res.data.bloqueados.join(', ')} — já possuem lançamentos. Marque-os novamente na lista.`);
        setSelecaoServicos(prev => {
          const novo = new Set(prev);
          res.data.bloqueados.forEach(n => novo.add(n));
          return novo;
        });
      } else {
        setMostrarEditarServicos(false);
      }
      carregarObra();
    } catch (err) {
      setAvisoServicos(err.response?.data?.erro || 'Erro ao salvar serviços');
    }
    setSalvandoServicos(false);
  }

  async function criarGrupo() {
    if (!novoGrupoNome.trim()) return;
    await api.post(`/obras/servicos/${servicoAtivoId}/grupos`, { nome_grupo: novoGrupoNome.trim() });
    setNovoGrupoNome('');
    carregarGrupos();
  }

  async function excluirGrupo(grupoId) {
    if (!confirm('Excluir este grupo?')) return;
    await api.delete(`/obras/grupos/${grupoId}`);
    carregarGrupos();
  }

  async function alternarMembroGrupo(grupoId, colaboradorId, jaEsta) {
    if (jaEsta) {
      await api.delete(`/obras/grupos/${grupoId}/membros/${colaboradorId}`);
    } else {
      await api.post(`/obras/grupos/${grupoId}/membros`, { colaborador_id: colaboradorId });
    }
    carregarGrupos();
  }

  async function alterarCorGrupo(grupoId, cor) {
    await api.put(`/obras/grupos/${grupoId}/cor`, { cor });
    carregarGrupos();
  }

  // ---- "Add Obras": disponibiliza um grupo em outras obras (mesmo serviço, mesmo nome) ----
  async function abrirAddObras(grupoId) {
    const { data } = await api.get(`/obras/grupos/${grupoId}/obras-vinculadas`);
    setAddObrasGrupoId(grupoId);
    setAddObrasInfo(data);
    setAddObrasSelecao(new Set(data.obras.filter(o => o.vinculado).map(o => o.obra_servico_id)));
  }

  function alternarAddObraSelecao(obraServicoId) {
    setAddObrasSelecao(prev => {
      const novo = new Set(prev);
      if (novo.has(obraServicoId)) novo.delete(obraServicoId);
      else novo.add(obraServicoId);
      return novo;
    });
  }

  async function salvarAddObras() {
    setSalvandoAddObras(true);
    try {
      await api.put(`/obras/grupos/${addObrasGrupoId}/obras-vinculadas`, {
        obra_servico_ids: Array.from(addObrasSelecao)
      });
      setAddObrasGrupoId(null);
      setAddObrasInfo(null);
      carregarGrupos();
    } catch (err) {
      alert(err.response?.data?.erro || 'Erro ao salvar obras vinculadas');
    }
    setSalvandoAddObras(false);
  }

  async function exportarPrecos() {
    const res = await api.get(`/obras/${id}/precos/exportar`, { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `precos-${obra.nome.replace(/[^a-z0-9]/gi, '_')}.xlsx`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  }

  async function importarPrecos(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportandoPrecos(true);
    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const base64 = reader.result.split(',')[1];
        const res = await api.post(`/obras/${id}/precos/importar`, { arquivo_base64: base64 });
        alert(`Preços importados: ${res.data.atualizados} serviço(s) atualizado(s).${res.data.erros ? ` (${res.data.erros} linha(s) ignorada(s))` : ''}`);
        carregarObra();
        setImportandoPrecos(false);
      };
      reader.readAsDataURL(file);
    } catch (err) {
      alert(err.response?.data?.erro || 'Erro ao importar planilha');
      setImportandoPrecos(false);
    }
    e.target.value = '';
  }

  // ---- Quantidades por célula (base do cálculo de valor ao marcar quem executou) ----

  async function abrirQuantidades() {
    if (!servicoAtivo) return;
    const lista = gerarListaCelulas(obra, servicoAtivo.modo_medicao, rotulosAptos);

    setListaCelulasQtd(lista);
    const res = await api.get(`/obras/servicos/${servicoAtivoId}/quantidades`);
    setQuantidadesMapa(res.data || {});
    setEtapaQuantidades('inicio');
    setSelecaoGrupoQtd(new Set());
    setValorGrupoQtd('');
    setMostrarQuantidades(true);
  }

  function fecharQuantidades() {
    setMostrarQuantidades(false);
    setEtapaQuantidades('inicio');
  }

  function editarQuantidadeLocal(key, valor) {
    setQuantidadesMapa(prev => ({ ...prev, [key]: valor }));
  }

  async function salvarQuantidadeCelula(key) {
    const valor = Number(quantidadesMapa[key]) || 0;
    await api.put(`/obras/servicos/${servicoAtivoId}/quantidades`, { celula_key: key, quantidade: valor });
  }

  // ---- Replicar quantidade de uma célula (apartamento, pavimento ou frente/fundo) para outros
  // andares do mesmo bloco. Reconhece os 3 formatos possíveis, dependendo do modo de medição do serviço. ----
  const REGEX_APTO = /^apto-b(\d+)-a(\d+)-(\d+)$/;
  const REGEX_PAV_FRENTE_FUNDO = /^pav-b(\d+)-a(\d+)-(frente|fundo)$/;
  const REGEX_PAVIMENTO = /^pav-b(\d+)-a(\d+)$/;

  function infoReplicacao(key) {
    if (!obra) return null;
    let m = REGEX_APTO.exec(key);
    if (m) {
      const blocoIdx = Number(m[1]);
      const andarAtual = Number(m[2]);
      const bloco = (obra.blocos_pavimentos || [])[blocoIdx];
      if (!bloco) return null;
      return { blocoIdx, andarAtual, qtdAndares: bloco.qtd_andares, tipo: 'apartamento' };
    }
    m = REGEX_PAV_FRENTE_FUNDO.exec(key);
    if (m) {
      const blocoIdx = Number(m[1]);
      const andarAtual = Number(m[2]);
      const bloco = (obra.blocos_pavimentos || [])[blocoIdx];
      if (!bloco) return null;
      return { blocoIdx, andarAtual, qtdAndares: bloco.qtd_andares, tipo: 'frente_fundo' };
    }
    m = REGEX_PAVIMENTO.exec(key);
    if (m) {
      const blocoIdx = Number(m[1]);
      const andarAtual = Number(m[2]);
      const bloco = (obra.blocos_pavimentos || [])[blocoIdx];
      if (!bloco) return null;
      return { blocoIdx, andarAtual, qtdAndares: bloco.qtd_andares, tipo: 'pavimento' };
    }
    return null;
  }

  function descricaoTipoReplicacao(tipo) {
    if (tipo === 'pavimento') return 'este pavimento';
    if (tipo === 'frente_fundo') return 'este lado (frente/fundo)';
    return 'este apartamento (mesma posição/terminação)';
  }


  // ---- Alterar nome (rótulo customizado) do apartamento clicado no desenho ----
  function abrirAlterarNome() {
    if (!celulaSelecionada) return;
    setNovoNomeApto(rotulosAptos[celulaSelecionada] || '');
    setMostrarAlterarNome(true);
  }

  async function salvarNomeApto() {
    if (!celulaSelecionada || !novoNomeApto.trim()) return;
    setSalvandoNome(true);
    try {
      const res = await api.put(`/obras/${id}/rotulos-aptos`, {
        celula_key: celulaSelecionada,
        rotulo: novoNomeApto.trim()
      });
      setRotulosAptos(prev => {
        const novo = { ...prev };
        (res.data.atualizados || []).forEach(a => { novo[a.key] = a.rotulo; });
        return novo;
      });
      setMostrarAlterarNome(false);
      setCelulaSelecionada(null);
    } catch (err) {
      alert(err.response?.data?.erro || 'Erro ao alterar nome do apartamento');
    }
    setSalvandoNome(false);
  }

  // ---- Definir quantidade em vários andares (atalho direto do clique no desenho) ----
  function abrirQtdVariosAndares() {
    if (!celulaSelecionada) return;
    const qtdAtual = quantidadesMapa[celulaSelecionada];
    setValorQtdVariosAndares(qtdAtual != null ? String(qtdAtual) : '');
    setAndaresSelecionadosQtd(new Set());
    setMostrarQtdVariosAndares(true);
  }

  function abrirQtdCelula() {
    if (!celulaSelecionada) return;
    const qtdAtual = quantidadesMapa[celulaSelecionada];
    setValorQtdCelula(qtdAtual != null ? String(qtdAtual) : '');
    setMostrarQtdCelula(true);
  }

  async function salvarQtdCelula() {
    if (!celulaSelecionada) return;
    const quantidade = Number(valorQtdCelula);
    if (valorQtdCelula.trim() === '' || !Number.isFinite(quantidade)) {
      alert('Informe uma quantidade válida.');
      return;
    }

    setSalvandoQtdCelula(true);
    try {
      await api.put(`/obras/servicos/${servicoAtivoId}/quantidades`, {
        celula_key: celulaSelecionada,
        quantidade
      });
      setQuantidadesMapa(prev => ({ ...prev, [celulaSelecionada]: quantidade }));
      setQuantidadeModalCelula(String(quantidade));
      setMostrarQtdCelula(false);
    } catch (err) {
      alert(err.response?.data?.erro || 'Erro ao salvar a quantidade deste local.');
    } finally {
      setSalvandoQtdCelula(false);
    }
  }

  function alternarAndarQtd(andar) {
    setAndaresSelecionadosQtd(prev => {
      const novo = new Set(prev);
      if (novo.has(andar)) novo.delete(andar); else novo.add(andar);
      return novo;
    });
  }

  function marcarTodosAndaresQtd(qtdAndares) {
    setAndaresSelecionadosQtd(new Set(Array.from({ length: qtdAndares }, (_, i) => i)));
  }

  async function confirmarQtdVariosAndares() {
    if (!celulaSelecionada) return;
    const info = infoReplicacao(celulaSelecionada);
    if (!info) return;
    if (andaresSelecionadosQtd.size === 0) { alert('Selecione ao menos um andar.'); return; }
    const valor = Number(valorQtdVariosAndares);
    if (isNaN(valor)) { alert('Informe uma quantidade válida.'); return; }
    setAplicandoQtdVariosAndares(true);
    try {
      const res = await api.put(`/obras/servicos/${servicoAtivoId}/quantidades/aplicar-varios-andares`, {
        celula_key_origem: celulaSelecionada,
        andares_destino: Array.from(andaresSelecionadosQtd),
        quantidade: valor
      });
      setQuantidadesMapa(prev => {
        const novo = { ...prev };
        (res.data.celulas || []).forEach(k => { novo[k] = valor; });
        return novo;
      });
      setMostrarQtdVariosAndares(false);
      setCelulaSelecionada(null);
    } catch (err) {
      alert(err.response?.data?.erro || 'Erro ao aplicar quantidade em vários andares');
    }
    setAplicandoQtdVariosAndares(false);
  }


  function abrirReplicar(key) {
    setCelulaReplicando(key);
    setAndarDestinoReplicar('');
  }

  function fecharReplicar() {
    setCelulaReplicando(null);
    setAndarDestinoReplicar('');
  }

  async function confirmarReplicar() {
    if (!celulaReplicando || andarDestinoReplicar === '') return;
    setReplicando(true);
    try {
      const res = await api.put(`/obras/servicos/${servicoAtivoId}/quantidades/replicar`, {
        celula_key_origem: celulaReplicando,
        andar_destino: Number(andarDestinoReplicar)
      });
      setQuantidadesMapa(prev => {
        const novo = { ...prev };
        (res.data.celulas || []).forEach(k => { novo[k] = res.data.quantidade; });
        return novo;
      });
      fecharReplicar();
    } catch (err) {
      alert(err.response?.data?.erro || 'Erro ao replicar quantidade');
    }
    setReplicando(false);
  }


  function alternarSelecaoGrupoQtd(key) {
    setSelecaoGrupoQtd(prev => {
      const novo = new Set(prev);
      if (novo.has(key)) novo.delete(key); else novo.add(key);
      return novo;
    });
  }

  async function aplicarQuantidadeEmGrupo() {
    if (selecaoGrupoQtd.size === 0) { alert('Selecione ao menos um item da lista.'); return; }
    const valor = Number(valorGrupoQtd);
    if (isNaN(valor)) { alert('Informe uma quantidade válida.'); return; }
    setAplicandoGrupoQtd(true);
    try {
      await api.put(`/obras/servicos/${servicoAtivoId}/quantidades-em-lote`, {
        celulas: Array.from(selecaoGrupoQtd),
        quantidade: valor
      });
      setQuantidadesMapa(prev => {
        const novo = { ...prev };
        selecaoGrupoQtd.forEach(key => { novo[key] = valor; });
        return novo;
      });
      setSelecaoGrupoQtd(new Set());
      setValorGrupoQtd('');
    } catch (err) {
      alert(err.response?.data?.erro || 'Erro ao aplicar quantidade em lote');
    }
    setAplicandoGrupoQtd(false);
  }

  async function exportarQuantidades() {
    const res = await api.post(`/obras/servicos/${servicoAtivoId}/quantidades/exportar`,
      { celulas: listaCelulasQtd }, { responseType: 'blob' });
    const url = window.URL.createObjectURL(new Blob([res.data]));
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `quantidades-${servicoAtivo.nome.replace(/[^a-z0-9]/gi, '_')}.xlsx`);
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.URL.revokeObjectURL(url);
  }

  async function importarQuantidades(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportandoQuantidades(true);
    try {
      const reader = new FileReader();
      reader.onload = async () => {
        const base64 = reader.result.split(',')[1];
        const res = await api.post(`/obras/servicos/${servicoAtivoId}/quantidades/importar`, { arquivo_base64: base64 });
        alert(`Quantidades importadas: ${res.data.atualizados} célula(s) atualizada(s).${res.data.erros ? ` (${res.data.erros} linha(s) ignorada(s))` : ''}`);
        const res2 = await api.get(`/obras/servicos/${servicoAtivoId}/quantidades`);
        setQuantidadesMapa(res2.data || {});
        setImportandoQuantidades(false);
      };
      reader.readAsDataURL(file);
    } catch (err) {
      alert(err.response?.data?.erro || 'Erro ao importar planilha');
      setImportandoQuantidades(false);
    }
    e.target.value = '';
  }

  if (!obra) return <div>Carregando...</div>;

  return (
    <div>
      <Link to="/obras" style={{ color: '#2563eb', fontSize: 13 }}>← Voltar para Obras</Link>
      <div className="flex gap-2" style={{ alignItems: 'center', marginTop: 6 }}>
        <h2 style={{ margin: 0 }}>{obra.nome}</h2>
        {temPermissao('ADM') && (
          <button className="btn-secondary btn-sm" onClick={() => setMostrarRevisaoObra(true)} title="Revisar todas as etapas do cadastro desta obra para corrigir algum erro de preenchimento">
            🔄 Revisar cadastro
          </button>
        )}
      </div>
      <div style={{ color: '#6b7280', marginBottom: 16 }}>{obra.endereco}</div>


      {temPermissao('RH', 'ADM', 'FINANCEIRO') && (
        <div className="flex gap-2" style={{ marginBottom: 16 }}>
          <button className="btn-secondary btn-sm" onClick={exportarPrecos}>📥 Exportar planilha de preços</button>
          <label className="btn-secondary btn-sm" style={{ cursor: 'pointer', margin: 0 }}>
            {importandoPrecos ? 'Importando...' : '📤 Importar preços'}
            <input type="file" accept=".xlsx,.xls" onChange={importarPrecos} style={{ display: 'none' }} disabled={importandoPrecos} />
          </label>
        </div>
      )}

      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 16, alignItems: 'center' }}>
        {ordemAbas.map(sid => {
          const s = obra.servicos?.find(x => x.id === sid);
          if (!s) return null;
          const podeArrastar = temPermissao('RH', 'ADM', 'ENGENHEIRO', 'MESTRE');
          return (
            <button
              key={s.id}
              className={s.id === servicoAtivoId ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
              onClick={() => setServicoAtivoId(s.id)}
              draggable={podeArrastar}
              onDragStart={() => podeArrastar && iniciarArraste(s.id)}
              onDragOver={e => podeArrastar && passarSobre(e, s.id)}
              onDrop={e => podeArrastar && soltarAba(e, s.id)}
              onDragEnd={() => { setArrastandoId(null); setSobreId(null); }}
              title={podeArrastar ? 'Arraste para reordenar' : s.nome}
              style={{
                cursor: podeArrastar ? 'grab' : 'pointer',
                opacity: arrastandoId === s.id ? 0.4 : 1,
                outline: sobreId === s.id && arrastandoId && arrastandoId !== s.id ? '2px dashed #2563eb' : undefined
              }}
            >
              {podeArrastar && <span style={{ marginRight: 4, opacity: 0.6 }}>⠿</span>}
              {s.nome}
            </button>
          );
        })}
        {temPermissao('RH', 'ADM') && (
          <button className="btn-secondary btn-sm" title="Escolher quais serviços esta obra deve ter" onClick={abrirEditarServicos}>
            ✏️ Editar serviços desta obra
          </button>
        )}
      </div>

      {/* Serviço de valor manual (ADM): não tem desenho do prédio nem células a marcar — é só
          uma lista de "pessoa + valor + obs" do mês. Por isso tem tela própria. */}
      {servicoAtivo && servicoAtivo.valor_manual && (
        <ServicoManual
          servico={servicoAtivo}
          mes={mes}
          setMes={setMes}
          pessoas={todasPessoas}
          podeEditar={temPermissao('RH', 'ENGENHEIRO', 'MESTRE', 'ADM')}
        />
      )}

      {servicoAtivo && !servicoAtivo.valor_manual && (
        <div className="card">
          <div className="flex gap-2" style={{ alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
            <strong>{servicoAtivo.nome}</strong>
            <span style={{ fontSize: 12, color: '#6b7280' }}>
              Medição: {servicoAtivo.modo_medicao} • Execução: {servicoAtivo.modo_execucao === 'grupo' ? 'Em grupo' : 'Individual'} • Valor unit.: R$ {servicoAtivo.valor_unitario}
            </span>
            <input type="month" value={mes} onChange={e => setMes(e.target.value)} style={{ marginLeft: 'auto' }} />
            {temPermissao('RH', 'ENGENHEIRO', 'MESTRE') && (
              <>
                <button className="btn-secondary btn-sm" onClick={() => setMostrarConfigServico(true)}>Configurar serviço</button>
                <button className="btn-secondary btn-sm" onClick={abrirQuantidades} title="Definir a quantidade (m², m³, un...) de cada apartamento/pavimento para este serviço">
                  📏 Quantidades
                </button>
              </>
            )}
          </div>

          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
            <span style={{ fontSize: 12, color: '#6b7280', alignSelf: 'center' }}>Liberados para executar:</span>
            {servicoAtivo.modo_execucao === 'grupo' && grupos.map(g => (
              <span key={`grupo-${g.id}`} className="badge" style={{ background: g.cor || '#7c3aed' }}>
                👥 {g.nome_grupo}
              </span>
            ))}
            {pessoasLiberadas.map(p => (
              <span key={p.id} className="badge" style={{ background: p.cor }}>{p.nome}</span>
            ))}
            {pessoasLiberadas.length === 0 && grupos.length === 0 && <span style={{ fontSize: 12, color: '#9ca3af' }}>Nenhum vinculado ainda</span>}
          </div>

          <div style={{ overflowX: 'auto', paddingBottom: 10 }}>
            <PredioDesenho
              obra={obra}
              modoMedicao={servicoAtivo.modo_medicao}
              marcacoes={marcacoes}
              pessoasPorId={pessoasPorId}
              gruposPorId={gruposPorId}
              onClickCelula={abrirSelecaoPessoa}
              onClickCelulaHistorica={abrirCelulaHistorica}
              rotulosAndares={rotulosAndares}
              onClickAndar={abrirEditarAndar}
              rotulosAptos={rotulosAptos}
              quantidadesMapa={quantidadesMapa}
            />
          </div>
        </div>
      )}

      {/* Sem onClick no overlay: clicar fora NÃO fecha, para não perder o preenchimento.
          A saída é pelo ✕ (sem salvar) ou pelos botões de ação. */}
      {celulaSelecionada && (
        <div className="modal-overlay">
          {/* Largura maior (e responsiva) para caber o nome da pessoa junto dos campos de
              quantidade/unitário/total sem truncar em uma letra só. */}
          <div className="modal-content" style={{ width: 'min(520px, 95vw)' }} onClick={e => e.stopPropagation()}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <h4 style={{ margin: 0, flex: 1 }}>Quem executou: {rotulosAptos[celulaSelecionada] || celulaSelecionada}</h4>
              <button
                type="button"
                onClick={() => setCelulaSelecionada(null)}
                title="Fechar sem salvar"
                style={{
                  background: '#dc2626', color: '#fff', border: 'none', borderRadius: 6,
                  width: 34, height: 30, cursor: 'pointer', fontSize: 15, fontWeight: 700, lineHeight: 1
                }}
              >
                ✕
              </button>
            </div>

            {/* Se a célula JÁ foi medida neste mês, mostra primeiro COMO foi medida (quem,
                quanto cada um fez e quanto recebeu). Antes a tela ia direto para a escolha de
                pessoas, dando a impressão de que a medição havia se perdido. */}
            {(() => {
              const marc = marcacoes[celulaSelecionada];
              const linhasMarcadas = marc && !marc.historica ? (marc.linhas || []) : [];
              if (linhasMarcadas.length === 0) return null;

              const totalCelula = linhasMarcadas.reduce((acc, l) => acc + (Number(l.valor) || 0), 0);
              return (
                <div style={{
                  background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: 6,
                  padding: 8, marginBottom: 10, fontSize: 12
                }}>
                  <div style={{ fontWeight: 700, color: '#166534', marginBottom: 4 }}>
                    ✔ Já medido neste mês
                  </div>
                  {linhasMarcadas.map(l => {
                    const pessoa = pessoasPorId[l.colaborador_id];
                    return (
                      <div key={l.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 6, padding: '1px 0' }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {pessoa ? pessoa.nome : `#${l.colaborador_id}`}
                          <span style={{ color: '#6b7280' }}> · {Number(l.quantidade) || 0} {servicoAtivo?.unidade || 'un'}</span>
                        </span>
                        <strong>R$ {(Number(l.valor) || 0).toFixed(2)}</strong>
                      </div>
                    );
                  })}
                  {linhasMarcadas.length > 1 && (
                    <div style={{ borderTop: '1px solid #bbf7d0', marginTop: 4, paddingTop: 4, display: 'flex', justifyContent: 'space-between' }}>
                      <span style={{ color: '#6b7280' }}>Total</span>
                      <strong>R$ {totalCelula.toFixed(2)}</strong>
                    </div>
                  )}
                  {/* Editar: reabre a seleção JÁ PREENCHIDA com quem está lançado e os valores
                      atuais, para corrigir um detalhe sem precisar remover e refazer do zero. */}
                  <button
                    className="btn-primary btn-sm"
                    style={{ width: '100%', marginTop: 8 }}
                    onClick={() => editarMarcacaoAtual(linhasMarcadas)}
                  >
                    ✏️ Editar esta medição
                  </button>
                  {/* Corrige lançamento feito com a Data de Apuração errada, sem refazer tudo */}
                  <button
                    className="btn-secondary btn-sm"
                    style={{ width: '100%', marginTop: 6 }}
                    onClick={() => abrirMoverMes(celulaSelecionada, mes)}
                  >
                    📅 Lancei no mês errado — mover
                  </button>
                </div>
              );
            })()}

            {temPermissao('RH', 'ADM', 'ENGENHEIRO', 'MESTRE') && (
              <div className="flex-col gap-2" style={{ marginBottom: 10 }}>
                <label style={{ fontSize: 11, color: '#6b7280' }}>Quantidade ({servicoAtivo?.unidade || 'un'})</label>
                <input
                  type="number" step="0.01"
                  value={quantidadeModalCelula}
                  onChange={e => setQuantidadeModalCelula(e.target.value)}
                  placeholder="Usar quantidade já cadastrada"
                  style={{ width: '100%' }}
                />
              </div>
            )}

            {/* Alterna entre marcar UMA pessoa/grupo (padrão) e marcar VÁRIAS pessoas avulsas,
                dividindo o valor total da célula entre elas. Útil para serviços tocados por uma
                turma que muda a cada medição, sem precisar cadastrar um grupo fixo. */}
            {pessoasLiberadas.length > 0 && (
              <button
                className={modoEquipe ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
                style={{ width: '100%', marginBottom: 10 }}
                onClick={() => { setModoEquipe(!modoEquipe); setEquipeSelecionada([]); setAjustesValor({}); }}
              >
                {modoEquipe ? '← Marcar uma pessoa só' : '👥 Marcar várias pessoas (dividir valor)'}
              </button>
            )}

            {modoEquipe ? (
              <ListaEquipe
                pessoas={pessoasLiberadas}
                selecionados={equipeSelecionada}
                setSelecionados={setEquipeSelecionada}
                ajustes={ajustesValor}
                setAjustes={setAjustesValor}
                valorUnitario={servicoAtivo?.valor_unitario || 0}
                quantidade={quantidadeModalCelula !== '' ? Number(quantidadeModalCelula) : (quantidadesMapa[celulaSelecionada] ?? 1)}
                onConfirmar={() => marcarEquipe(equipeSelecionada, ajustesValor)}
              />
            ) : (
            <div className="flex-col gap-2">
              {servicoAtivo?.modo_execucao === 'grupo' ? (
                <>
                  {grupos.length > 0 && (
                    <>
                      <strong style={{ fontSize: 11, color: '#6b7280' }}>👥 Grupos</strong>
                      {grupos.map(g => (
                        <button key={g.id} className="btn-secondary" style={{ borderLeft: `6px solid ${g.cor || '#7c3aed'}` }} onClick={() => marcarGrupo(g.id)}>
                          👥 {g.nome_grupo} ({g.membros.length} pessoa{g.membros.length !== 1 ? 's' : ''})
                        </button>
                      ))}
                    </>
                  )}
                  {pessoasLiberadas.length > 0 && (
                    <>
                      <strong style={{ fontSize: 11, color: '#6b7280', marginTop: grupos.length > 0 ? 8 : 0 }}>Pessoas individuais</strong>
                      {pessoasLiberadas.map(p => (
                        <button key={p.id} className="btn-secondary" style={{ borderLeft: `6px solid ${p.cor}` }} onClick={() => marcarPessoa(p.id)}>
                          {p.nome}
                        </button>
                      ))}
                    </>
                  )}
                  {grupos.length === 0 && pessoasLiberadas.length === 0 && (
                    <div style={{ color: '#9ca3af', fontSize: 13 }}>Nenhum grupo ou pessoa liberada para este serviço ainda. Vá em "Configurar serviço".</div>
                  )}
                </>
              ) : (
                <>
                  {pessoasLiberadas.map(p => (
                    <button key={p.id} className="btn-secondary" style={{ borderLeft: `6px solid ${p.cor}` }} onClick={() => marcarPessoa(p.id)}>
                      {p.nome}
                    </button>
                  ))}
                  {pessoasLiberadas.length === 0 && <div style={{ color: '#9ca3af', fontSize: 13 }}>Nenhuma pessoa liberada para este serviço ainda. Vá em "Configurar serviço".</div>}
                </>
              )}
            </div>
            )}
            <button className="btn-danger" style={{ marginTop: 12, width: '100%' }} onClick={desmarcar}>Remover marcação</button>

            {temPermissao('RH', 'ADM', 'ENGENHEIRO', 'MESTRE') && (
              <div className="flex-col gap-2" style={{ marginTop: 8 }}>
                <button className="btn-secondary btn-sm" style={{ width: '100%' }} onClick={abrirQtdCelula}>
                  🔢 Definir quantidade neste local
                </button>
                {infoReplicacao(celulaSelecionada) && (
                  <button className="btn-secondary btn-sm" style={{ width: '100%' }} onClick={abrirQtdVariosAndares}>
                    ↕️ Aplicar quantidade em vários andares
                  </button>
                )}
                {REGEX_APTO.test(celulaSelecionada) && (
                  <button className="btn-secondary btn-sm" style={{ width: '100%' }} onClick={abrirAlterarNome}>
                    ✏️ Alterar nome
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}


      {/* Escolha do mês de destino ao mover uma medição lançada na Data de Apuração errada */}
      {movendoMes && (
        <div className="modal-overlay" style={{ zIndex: 60 }}>
          <div className="modal-content" style={{ width: 320 }} onClick={e => e.stopPropagation()}>
            <h4 style={{ marginTop: 0 }}>Mover medição de mês</h4>
            <p style={{ fontSize: 12, color: '#6b7280', marginTop: -6 }}>
              Item: <strong>{rotulosAptos[movendoMes.celulaKey] || movendoMes.celulaKey}</strong><br />
              Atualmente lançado em <strong>{rotuloMesAno(movendoMes.mesOrigem)}</strong>.
            </p>

            <div className="flex-col gap-2" style={{ marginBottom: 12 }}>
              <label style={{ fontSize: 12 }}>Mover para o mês</label>
              <input type="month" value={mesDestino} onChange={e => setMesDestino(e.target.value)} />
            </div>

            <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 12 }}>
              As pessoas, quantidades e valores são mantidos — muda apenas o mês da medição.
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                className="btn-success"
                style={{ flex: 1, fontWeight: 700 }}
                disabled={!mesDestino || mesDestino === movendoMes.mesOrigem}
                onClick={confirmarMoverMes}
              >
                ✔ Mover
              </button>
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setMovendoMes(null)}>Cancelar</button>
            </div>
          </div>
        </div>
      )}

      {celulaHistoricaSelecionada && (() => {
        const { celulaKey, marc } = celulaHistoricaSelecionada;
        const ehGrupo = !!marc.grupo_id;
        const grupo = ehGrupo ? gruposPorId[marc.grupo_id] : null;
        // Todas as pessoas que executaram esta célula no mês histórico. Cobre os três casos:
        // uma pessoa só, grupo cadastrado e equipe avulsa ("várias pessoas"). Antes só eram
        // tratados grupo/indivíduo, então uma medição dividida entre 3 pessoas aparecia com
        // apenas 1 nome ao ser consultada num mês posterior.
        const linhasExec = marc.linhas && marc.linhas.length > 0
          ? marc.linhas
          : [{ id: marc.id, colaborador_id: marc.colaborador_id, quantidade: marc.quantidade, valor: marc.valor }];
        const qtdTotal = linhasExec.reduce((acc, l) => acc + (Number(l.quantidade) || 0), 0);
        const valorTotal = linhasExec.reduce((acc, l) => acc + (Number(l.valor) || 0), 0);
        return (
          <div className="modal-overlay" onClick={() => setCelulaHistoricaSelecionada(null)}>
            <div className="modal-content" style={{ width: 340 }} onClick={e => e.stopPropagation()}>
              <h4>{rotulosAptos[celulaKey] || celulaKey}</h4>
              <p style={{ fontSize: 12, color: '#6b7280', marginTop: -6 }}>
                Já executado em <strong>{rotuloMesAno(marc.mes_ciclo)}</strong>. Este item não pode ser remarcado.
              </p>

              <div className="card" style={{ marginTop: 8, marginBottom: 8 }}>
                {ehGrupo && (
                  <div className="flex gap-2" style={{ alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ width: 14, height: 14, borderRadius: 4, background: grupo?.cor || '#7c3aed', display: 'inline-block' }} />
                    <strong>👥 {grupo?.nome_grupo || 'Grupo'}</strong>
                  </div>
                )}

                {/* Uma linha por pessoa, com a parte que coube a cada uma */}
                {linhasExec.map(l => {
                  const pessoa = pessoasPorId[l.colaborador_id];
                  return (
                    <div key={l.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, padding: '2px 0' }}>
                      <span style={{ width: 12, height: 12, borderRadius: 3, background: pessoa?.cor || '#9ca3af', display: 'inline-block', flexShrink: 0 }} />
                      <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {pessoa ? pessoa.nome : `Colaborador #${l.colaborador_id}`}
                        {pessoa && pessoa.ativo === 0 && (
                          <span style={{ color: '#9ca3af', fontSize: 11 }}> (desligado)</span>
                        )}
                        <span style={{ color: '#6b7280' }}> · {Number(l.quantidade) || 0} {servicoAtivo?.unidade || 'un'}</span>
                      </span>
                      <strong>R$ {(Number(l.valor) || 0).toFixed(2)}</strong>
                    </div>
                  );
                })}
              </div>

              <div style={{ fontSize: 13, marginBottom: 12 }}>
                {linhasExec.length > 1 && (
                  <span style={{ color: '#6b7280' }}>{linhasExec.length} pessoas · </span>
                )}
                Quantidade total: <strong>{qtdTotal}</strong> • Valor total: <strong>R$ {valorTotal.toFixed(2)}</strong>
              </div>

              {temPermissao('ENGENHEIRO', 'MESTRE', 'RH') && (
                <button
                  className="btn-secondary"
                  style={{ width: '100%', marginBottom: 6 }}
                  onClick={() => abrirMoverMes(celulaKey, marc.mes_ciclo)}
                >
                  📅 Mover para outro mês
                </button>
              )}
              <button className="btn-secondary" style={{ width: '100%' }} onClick={() => setCelulaHistoricaSelecionada(null)}>Fechar</button>
            </div>
          </div>
        );
      })()}

      {andarEditando && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ width: 340 }} onClick={e => e.stopPropagation()}>
            <h4>Renomear andar</h4>
            <p style={{ fontSize: 12, color: '#6b7280', marginTop: -6 }}>
              Isso altera o rótulo exibido na coluna à esquerda do desenho, em <strong>todas as abas de serviço</strong> desta obra.
              Útil, por exemplo, para indicar subsolos (2SS, 1SS) antes do térreo.
            </p>
            <input
              autoFocus
              value={novoNomeAndar}
              onChange={e => setNovoNomeAndar(e.target.value)}
              placeholder="Ex: 2SS"
              style={{ width: '100%', marginBottom: 12 }}
            />
            <p style={{ fontSize: 12, color: '#6b7280', marginBottom: 8 }}>
              <strong>Somente esse</strong>: renomeia apenas este andar.<br />
              <strong>Seguir sequência</strong>: insere este novo nível aqui e empurra os rótulos que já existiam
              (deste ponto pra cima) uma posição acima.
            </p>
            <div className="flex gap-2" style={{ marginBottom: 8 }}>
              <button className="btn-secondary" style={{ flex: 1 }} disabled={salvandoAndar || !novoNomeAndar.trim()} onClick={() => salvarNomeAndar(false)}>
                Somente esse
              </button>
              <button className="btn-primary" style={{ flex: 1 }} disabled={salvandoAndar || !novoNomeAndar.trim()} onClick={() => salvarNomeAndar(true)}>
                Seguir sequência
              </button>
            </div>
            <button className="btn-secondary" style={{ width: '100%' }} onClick={() => setAndarEditando(null)}>Cancelar</button>
          </div>
        </div>
      )}

      {mostrarAlterarNome && celulaSelecionada && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ width: 340 }} onClick={e => e.stopPropagation()}>
            <h4>Alterar nome do apartamento</h4>
            <p style={{ fontSize: 12, color: '#6b7280' }}>
              Isso altera o rótulo exibido em <strong>todas as abas de serviço</strong> desta obra (é a mesma unidade física).
              Se você informar um número, os demais apartamentos deste andar e de todos os andares acima (mesmo bloco)
              serão renumerados automaticamente em sequência.
            </p>
            <input
              autoFocus
              value={novoNomeApto}
              onChange={e => setNovoNomeApto(e.target.value)}
              placeholder="Ex: 155"
              style={{ width: '100%', marginBottom: 12 }}
            />
            <div className="flex gap-2">
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setMostrarAlterarNome(false)}>Cancelar</button>
              <button className="btn-primary" style={{ flex: 1 }} disabled={salvandoNome || !novoNomeApto.trim()} onClick={salvarNomeApto}>
                {salvandoNome ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {mostrarQtdCelula && celulaSelecionada && (
        <div className="modal-overlay" style={{ zIndex: 60 }}>
          <div className="modal-content" style={{ width: 360 }} onClick={e => e.stopPropagation()}>
            <h4>Definir quantidade neste local</h4>
            <p style={{ fontSize: 12, color: '#6b7280' }}>
              {rotulosAptos[celulaSelecionada] || celulaSelecionada}
            </p>
            <label>Quantidade ({servicoAtivo?.unidade || 'un'})</label>
            <input
              type="number"
              step="0.01"
              value={valorQtdCelula}
              onChange={e => setValorQtdCelula(e.target.value)}
              style={{ width: '100%', marginBottom: 12 }}
              autoFocus
            />
            <div className="flex gap-2">
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setMostrarQtdCelula(false)}>
                Cancelar
              </button>
              <button className="btn-primary" style={{ flex: 1 }} disabled={salvandoQtdCelula} onClick={salvarQtdCelula}>
                {salvandoQtdCelula ? 'Salvando...' : 'Salvar quantidade'}
              </button>
            </div>
          </div>
        </div>
      )}

      {mostrarQtdVariosAndares && celulaSelecionada && (() => {
        const info = infoReplicacao(celulaSelecionada);
        if (!info) return null;
        return (
          <div className="modal-overlay">
            <div className="modal-content" style={{ width: 380, maxHeight: '85vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
              <h4>Definir quantidade em vários andares</h4>
              <p style={{ fontSize: 12, color: '#6b7280' }}>
                Aplica a mesma quantidade a {descricaoTipoReplicacao(info.tipo)} em todos os andares
                marcados abaixo, dentro deste mesmo bloco.
              </p>

              <label>Quantidade ({servicoAtivo?.unidade || 'un'})</label>
              <input
                type="number" step="0.01"
                value={valorQtdVariosAndares}
                onChange={e => setValorQtdVariosAndares(e.target.value)}
                style={{ width: '100%', marginBottom: 12 }}
              />
              <div className="flex gap-2" style={{ marginBottom: 8, alignItems: 'center' }}>
                <strong style={{ fontSize: 13, flex: 1 }}>Andares deste bloco:</strong>
                <button className="btn-secondary btn-sm" onClick={() => marcarTodosAndaresQtd(info.qtdAndares)}>Marcar todos</button>
                <button className="btn-secondary btn-sm" onClick={() => setAndaresSelecionadosQtd(new Set())}>Limpar</button>
              </div>
              <div style={{ maxHeight: 220, overflow: 'auto', border: '1px solid #e5e7eb', borderRadius: 6, padding: 8 }}>
                {Array.from({ length: info.qtdAndares }, (_, i) => i).map(andar => (
                  <label key={andar} className="flex gap-2" style={{ alignItems: 'center', fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={andaresSelecionadosQtd.has(andar)}
                      onChange={() => alternarAndarQtd(andar)}
                    />
                    {andar + 1}º andar do bloco{andar === info.andarAtual ? ' (atual)' : ''}
                  </label>
                ))}
              </div>
              <div className="flex gap-2" style={{ marginTop: 12 }}>
                <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setMostrarQtdVariosAndares(false)}>Cancelar</button>
                <button className="btn-primary" style={{ flex: 1 }} disabled={aplicandoQtdVariosAndares} onClick={confirmarQtdVariosAndares}>
                  {aplicandoQtdVariosAndares ? 'Aplicando...' : `Aplicar a ${andaresSelecionadosQtd.size} andar(es)`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {mostrarConfigServico && servicoAtivo && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ width: 460, maxHeight: '85vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
            <h4>Configurar: {servicoAtivo.nome}</h4>
            <div className="flex-col gap-2" style={{ marginBottom: 12 }}>
              <label>Modo de medição</label>
              <select defaultValue={servicoAtivo.modo_medicao} onChange={e => salvarConfigServico('modo_medicao', e.target.value)}>
                <option value="apartamento">Por apartamento</option>
                <option value="pavimento">Por pavimento</option>
                <option value="frente_fundo">Frente/Fundo</option>
              </select>


              <label>Modo de execução</label>
              <select defaultValue={servicoAtivo.modo_execucao} onChange={e => salvarConfigServico('modo_execucao', e.target.value)}>
                <option value="individual">Individual (uma pessoa por vez)</option>
                <option value="grupo">Em grupo (valor dividido entre a equipe)</option>
              </select>

              <label>Valor unitário (R$)</label>
              <input type="number" step="0.01" defaultValue={servicoAtivo.valor_unitario}
                onBlur={e => salvarConfigServico('valor_unitario', Number(e.target.value))} />

              <div style={{ fontSize: 11, color: '#6b7280', marginTop: 6 }}>
                Ao alterar o valor, as marcações já lançadas são recalculadas automaticamente
                (meses já pagos não são alterados).
              </div>
            </div>


            {/* Busca por nome + filtro por cargo. Fica aqui em cima porque vale tanto para a
                montagem dos grupos quanto para a lista de pessoas liberadas, logo abaixo. */}
            <div style={{ display: 'flex', gap: 6, marginTop: 12, marginBottom: 4, flexWrap: 'wrap' }}>
              <input
                placeholder="🔍 Buscar pessoa por nome..."
                value={buscaPessoa}
                onChange={e => setBuscaPessoa(e.target.value)}
                style={{ flex: 1, minWidth: 140, fontSize: 13 }}
              />
              <select
                value={filtroFuncao}
                onChange={e => setFiltroFuncao(e.target.value)}
                style={{ fontSize: 13, maxWidth: 170 }}
              >
                <option value="">Todos os cargos</option>
                {funcoesDisponiveis.map(f => <option key={f} value={f}>{f}</option>)}
              </select>
              {(buscaPessoa || filtroFuncao) && (
                <button
                  className="btn-secondary btn-sm"
                  onClick={() => { setBuscaPessoa(''); setFiltroFuncao(''); }}
                  title="Limpar busca e filtro"
                >
                  ✕
                </button>
              )}
            </div>

            {/* Quem saiu há até 35 dias já aparece sozinho (produção do mês anterior ainda a
                medir). Esta caixa é o escape para casos fora dessa janela. */}
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#6b7280', marginBottom: 8 }}>
              <input
                type="checkbox"
                checked={incluirDesligados}
                onChange={e => setIncluirDesligados(e.target.checked)}
              />
              Incluir colaboradores desligados há mais de {DIAS_CARENCIA_DESLIGADO} dias
            </label>

            {servicoAtivo.modo_execucao === 'grupo' && (
              <div style={{ marginBottom: 16, borderTop: '1px solid #e5e7eb', paddingTop: 12 }}>
                <h5>Grupos de execução</h5>
                <div className="flex gap-2" style={{ marginBottom: 10 }}>
                  <input placeholder="Nome do novo grupo (ex: Equipe A)" value={novoGrupoNome}
                    onChange={e => setNovoGrupoNome(e.target.value)} style={{ flex: 1 }} />
                  <button className="btn-primary btn-sm" onClick={criarGrupo}>+ Criar grupo</button>
                </div>
                {grupos.map(g => (
                  <div key={g.id} className="card" style={{ marginBottom: 8, padding: 10 }}>
                    <div className="flex gap-2" style={{ alignItems: 'center', marginBottom: 6 }}>
                      <input
                        type="color"
                        value={g.cor || '#7c3aed'}
                        onChange={e => alterarCorGrupo(g.id, e.target.value)}
                        title="Alterar cor do grupo"
                        style={{ width: 28, height: 28, padding: 0, border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer' }}
                      />
                      <strong style={{ flex: 1 }}>
                        👥 {g.nome_grupo}
                        {g.grupo_vinculo_id && <span title="Este grupo está vinculado a outras obras" style={{ marginLeft: 6 }}>🔗</span>}
                      </strong>
                      <button className="btn-secondary btn-sm" onClick={() => abrirAddObras(g.id)}>➕ Add Obras</button>
                      <button className="btn-danger btn-sm" onClick={() => excluirGrupo(g.id)}>Excluir</button>
                    </div>
                    <div style={{ maxHeight: 130, overflow: 'auto' }}>
                      {/* Idem: só ativos, mantendo quem já é membro para poder ser retirado.
                          Respeita também a busca/filtro de cargo definidos acima. */}
                      {filtrarPessoas(todasPessoas, p => g.membros.some(m => m.id === p.id))
                        .map(p => {
                          const jaEsta = g.membros.some(m => m.id === p.id);
                          return (
                            <label key={p.id} className="flex gap-2" style={{ alignItems: 'center', fontSize: 13 }}>
                              <input type="checkbox" checked={jaEsta} onChange={() => alternarMembroGrupo(g.id, p.id, jaEsta)} />
                              <span style={{ width: 10, height: 10, background: p.cor, borderRadius: 2, display: 'inline-block' }}></span>
                              {p.nome}
                              {p.ativo === 0 && (
                                <span style={{ color: dentroDaCarencia(p) ? '#b45309' : '#9ca3af', fontSize: 11 }}>
                                  {rotuloDesligado(p)}
                                </span>
                              )}
                            </label>
                          );
                        })}
                    </div>
                  </div>
                ))}
                {grupos.length === 0 && <div style={{ color: '#9ca3af', fontSize: 13 }}>Nenhum grupo criado ainda.</div>}
              </div>
            )}

            <h5>Pessoas/Empresas liberadas para este serviço</h5>

            <div className="flex-col gap-2" style={{ maxHeight: 200, overflow: 'auto' }}>
              {/* Só pessoas ativas — mais quem já estiver liberado, mesmo que desligado depois,
                  para continuar sendo possível desmarcá-la. */}
              {filtrarPessoas(todasPessoas, p => pessoasLiberadas.some(pl => pl.id === p.id))
                .map(p => {
                  const liberado = pessoasLiberadas.some(pl => pl.id === p.id);
                  return (
                    <label key={p.id} className="flex gap-2" style={{ alignItems: 'center' }}>
                      <input type="checkbox" checked={liberado} onChange={() => liberado ? desvincularPessoa(p.id) : vincularPessoa(p.id)} />
                      <span style={{ width: 12, height: 12, background: p.cor, borderRadius: 3, display: 'inline-block' }}></span>
                      {p.nome}
                      {funcaoDe(p) && <span style={{ color: '#9ca3af', fontSize: 11 }}>· {funcaoDe(p)}</span>}
                      {p.ativo === 0 && (
                        <span style={{ color: dentroDaCarencia(p) ? '#b45309' : '#9ca3af', fontSize: 11 }}>
                          {rotuloDesligado(p)}
                        </span>
                      )}
                    </label>
                  );
                })}
              {filtrarPessoas(todasPessoas, p => pessoasLiberadas.some(pl => pl.id === p.id)).length === 0 && (
                <div style={{ color: '#9ca3af', fontSize: 12 }}>Nenhuma pessoa encontrada com esses filtros.</div>
              )}
            </div>
            <button className="btn-primary" style={{ marginTop: 12, width: '100%' }} onClick={() => setMostrarConfigServico(false)}>Fechar</button>
          </div>
        </div>
      )}

      {addObrasGrupoId && addObrasInfo && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ width: 420, maxHeight: '80vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
            <h4>Disponibilizar grupo em outras obras</h4>
            <p style={{ fontSize: 12, color: '#6b7280' }}>
              Marque as obras onde este grupo (serviço "<strong>{addObrasInfo.servico_nome}</strong>") também deve
              ficar disponível. Ao marcar, o sistema cria automaticamente o grupo lá com os mesmos membros de agora.
              Editar os membros depois (em qualquer uma das obras) atualiza todas as demais automaticamente.
            </p>
            <div className="flex-col gap-2" style={{ maxHeight: 300, overflow: 'auto', marginTop: 8 }}>
              {addObrasInfo.obras.length === 0 && (
                <div style={{ color: '#9ca3af', fontSize: 13 }}>
                  Nenhuma outra obra ativa possui um serviço chamado "{addObrasInfo.servico_nome}".
                </div>
              )}
              {addObrasInfo.obras.map(o => (
                <label key={o.obra_servico_id} className="flex gap-2" style={{ alignItems: 'center' }}>
                  <input
                    type="checkbox"
                    checked={addObrasSelecao.has(o.obra_servico_id)}
                    onChange={() => alternarAddObraSelecao(o.obra_servico_id)}
                  />
                  {o.obra_nome}
                </label>
              ))}
            </div>
            <div className="flex gap-2" style={{ marginTop: 16 }}>
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setAddObrasGrupoId(null)}>Cancelar</button>
              <button className="btn-primary" style={{ flex: 1 }} disabled={salvandoAddObras} onClick={salvarAddObras}>
                {salvandoAddObras ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {mostrarQuantidades && servicoAtivo && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ width: 560, maxHeight: '85vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
            <h4>Quantidades: {servicoAtivo.nome}</h4>
            <p style={{ fontSize: 12, color: '#6b7280' }}>
              Defina a quantidade ({servicoAtivo.unidade || 'un'}) de cada {servicoAtivo.modo_medicao === 'pavimento' ? 'pavimento' : servicoAtivo.modo_medicao === 'frente_fundo' ? 'frente/fundo' : 'apartamento/local'} deste serviço.

              O valor é multiplicado pelo valor unitário (R$ {servicoAtivo.valor_unitario}) ao marcar quem executou.
            </p>

            {etapaQuantidades === 'inicio' && (
              <div className="flex-col gap-2">
                <p style={{ fontSize: 13, fontWeight: 600 }}>Como você quer preencher as quantidades?</p>
                <button className="btn-primary" onClick={exportarQuantidades}>📥 Exportar planilha (para editar no Excel)</button>
                <label className="btn-secondary" style={{ cursor: 'pointer', textAlign: 'center' }}>
                  {importandoQuantidades ? 'Importando...' : '📤 Importar planilha preenchida'}
                  <input type="file" accept=".xlsx,.xls" onChange={importarQuantidades} style={{ display: 'none' }} disabled={importandoQuantidades} />
                </label>
                <div style={{ borderTop: '1px solid #e5e7eb', margin: '8px 0' }}></div>
                <p style={{ fontSize: 13, fontWeight: 600 }}>Ou preencher manualmente na tela:</p>
                <button className="btn-secondary" onClick={() => setEtapaQuantidades('individual')}>
                  🔢 Individual (um local por vez)
                </button>
                <button className="btn-secondary" onClick={() => setEtapaQuantidades('grupo')}>
                  👥 Em grupo (selecionar vários locais e aplicar a mesma quantidade)
                </button>
              </div>
            )}

            {etapaQuantidades === 'individual' && (
              <div>
                <button className="btn-secondary btn-sm" style={{ marginBottom: 10 }} onClick={() => setEtapaQuantidades('inicio')}>← Voltar</button>
                <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '1px solid #e5e7eb' }}>
                      <th style={{ padding: 6 }}>Local</th>
                      <th style={{ padding: 6, width: 120 }}>Quantidade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listaCelulasQtd.map(item => {
                      const info = infoReplicacao(item.key);
                      return (
                        <tr key={item.key} style={{ borderBottom: '1px solid #f3f4f6' }}>
                          <td style={{ padding: 6 }}>{item.label}</td>
                          <td style={{ padding: 6 }}>
                            <div style={{ display: 'flex', gap: 4, alignItems: 'center', position: 'relative' }}>
                              <input
                                type="number" step="0.01"
                                value={quantidadesMapa[item.key] ?? 0}
                                onChange={e => editarQuantidadeLocal(item.key, e.target.value)}
                                onBlur={() => salvarQuantidadeCelula(item.key)}
                                style={{ width: '100%' }}
                              />
                              {info && (
                                <button
                                  type="button"
                                  className="btn-secondary btn-sm"
                                  title="Replicar esta quantidade para outros andares (mesmo apartamento)"
                                  style={{ padding: '2px 6px', fontSize: 11 }}
                                  onClick={() => abrirReplicar(item.key)}
                                >
                                  ↕
                                </button>
                              )}
                              {celulaReplicando === item.key && info && (
                                <div className="card" style={{
                                  position: 'absolute', top: '100%', right: 0, zIndex: 10,
                                  width: 220, padding: 10, boxShadow: '0 4px 12px rgba(0,0,0,0.15)'
                                }}>
                                  <div style={{ fontSize: 12, marginBottom: 6 }}>
                                    Replicar quantidade ({quantidadesMapa[item.key] ?? 0}) para {descricaoTipoReplicacao(info.tipo)} até:
                                  </div>

                                  <select
                                    value={andarDestinoReplicar}
                                    onChange={e => setAndarDestinoReplicar(e.target.value)}
                                    style={{ width: '100%', marginBottom: 6 }}
                                  >
                                    <option value="">Selecione o andar...</option>
                                    {Array.from({ length: info.qtdAndares }, (_, i) => i).map(i => (
                                      <option key={i} value={i} disabled={i === info.andarAtual}>
                                        {i + 1}º andar do bloco{i === info.andarAtual ? ' (atual)' : ''}
                                      </option>
                                    ))}
                                  </select>
                                  <div className="flex gap-2">
                                    <button className="btn-secondary btn-sm" style={{ flex: 1 }} onClick={fecharReplicar}>Cancelar</button>
                                    <button className="btn-primary btn-sm" style={{ flex: 1 }} disabled={replicando || andarDestinoReplicar === ''} onClick={confirmarReplicar}>
                                      {replicando ? '...' : 'Aplicar'}
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}


            {etapaQuantidades === 'grupo' && (
              <div>
                <button className="btn-secondary btn-sm" style={{ marginBottom: 10 }} onClick={() => setEtapaQuantidades('inicio')}>← Voltar</button>
                <p style={{ fontSize: 12, color: '#6b7280' }}>
                  Marque os locais que têm a mesma quantidade (ex: todos os apartamentos final 3), informe o valor e aplique.
                  Isso só facilita a digitação — na medição cada local continua entrando separado.
                </p>

                <div className="flex gap-2" style={{ marginBottom: 10, position: 'sticky', top: 0, background: 'white', paddingBottom: 8, borderBottom: '1px solid #e5e7eb' }}>
                  <input
                    type="number" step="0.01" placeholder="Quantidade a aplicar"
                    value={valorGrupoQtd} onChange={e => setValorGrupoQtd(e.target.value)}
                    style={{ flex: 1 }}
                  />
                  <button className="btn-primary btn-sm" disabled={aplicandoGrupoQtd} onClick={aplicarQuantidadeEmGrupo}>
                    {aplicandoGrupoQtd ? 'Aplicando...' : `Aplicar a ${selecaoGrupoQtd.size} selecionado(s)`}
                  </button>
                </div>

                <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
                  <thead>
                    <tr style={{ textAlign: 'left', borderBottom: '1px solid #e5e7eb' }}>
                      <th style={{ padding: 6, width: 30 }}></th>
                      <th style={{ padding: 6 }}>Local</th>
                      <th style={{ padding: 6, width: 100 }}>Qtd. atual</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listaCelulasQtd.map(item => (
                      <tr key={item.key} style={{ borderBottom: '1px solid #f3f4f6', background: selecaoGrupoQtd.has(item.key) ? '#eff6ff' : undefined }}>
                        <td style={{ padding: 6 }}>
                          <input type="checkbox" checked={selecaoGrupoQtd.has(item.key)} onChange={() => alternarSelecaoGrupoQtd(item.key)} />
                        </td>
                        <td style={{ padding: 6, cursor: 'pointer' }} onClick={() => alternarSelecaoGrupoQtd(item.key)}>{item.label}</td>
                        <td style={{ padding: 6, color: '#6b7280' }}>{quantidadesMapa[item.key] ?? 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <button className="btn-primary" style={{ marginTop: 12, width: '100%' }} onClick={fecharQuantidades}>Fechar</button>
          </div>
        </div>
      )}

      {mostrarEditarServicos && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ width: 420, maxHeight: '85vh', overflow: 'auto' }} onClick={e => e.stopPropagation()}>
            <h4>Editar serviços desta obra</h4>
            <p style={{ fontSize: 12, color: '#6b7280' }}>Marque os serviços que esta obra deve ter. Ao salvar, os desmarcados serão removidos (exceto os que já têm lançamentos).</p>

            {avisoServicos && (
              <div style={{ background: '#fef3c7', color: '#92400e', padding: 8, borderRadius: 6, fontSize: 12, marginBottom: 10 }}>
                {avisoServicos}
              </div>
            )}

            <div className="flex-col gap-2" style={{ maxHeight: 320, overflow: 'auto', marginBottom: 12 }}>
              {servicosPadrao.map(sp => (
                <label key={sp.id} className="flex gap-2" style={{ alignItems: 'center' }}>
                  <input type="checkbox" checked={selecaoServicos.has(sp.nome)} onChange={() => alternarSelecaoServico(sp.nome)} />
                  {sp.nome}
                </label>
              ))}
              {Array.from(selecaoServicos).filter(nome => !servicosPadrao.some(sp => sp.nome === nome)).map(nome => (
                <label key={nome} className="flex gap-2" style={{ alignItems: 'center' }}>
                  <input type="checkbox" checked={true} onChange={() => alternarSelecaoServico(nome)} />
                  {nome} <span style={{ fontSize: 11, color: '#9ca3af' }}>(personalizado)</span>
                </label>
              ))}
            </div>

            <div className="flex gap-2" style={{ marginBottom: 12 }}>
              <input placeholder="Personalizar: nome de novo serviço" value={novoServicoNome}
                onChange={e => setNovoServicoNome(e.target.value)} style={{ flex: 1 }} />
              <button className="btn-secondary btn-sm" onClick={adicionarServicoPersonalizado}>+ Adicionar</button>
            </div>

            <div className="flex gap-2">
              <button className="btn-secondary" style={{ flex: 1 }} onClick={() => setMostrarEditarServicos(false)}>Cancelar</button>
              <button className="btn-primary" style={{ flex: 1 }} disabled={salvandoServicos} onClick={salvarServicosEmLote}>
                {salvandoServicos ? 'Salvando...' : 'Salvar'}
              </button>
            </div>
          </div>
        </div>
      )}

      {mostrarRevisaoObra && (
        <ObraWizard
          obraExistente={obra}
          onClose={() => setMostrarRevisaoObra(false)}
          onCriada={() => { setMostrarRevisaoObra(false); carregarObra(); }}
        />
      )}
    </div>
  );
}

// ===========================================================================================
// SERVIÇO DE VALOR MANUAL ("ADM")
// ===========================================================================================
//
// Não há desenho do prédio nem célula a marcar: o ADM é apenas uma lista de lançamentos do mês,
// cada um com pessoa, valor e observação. A linha em branco do fim é sempre renderizada — ao
// preenchê-la, ela vira um lançamento e uma nova linha vazia aparece por baixo.
//
// Os valores lançados aqui entram na Medição como qualquer outra produção da obra.
function ServicoManual({ servico, mes, setMes, pessoas, podeEditar }) {
  const [linhas, setLinhas] = useState([]);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  // Linha nova ainda não gravada (a que fica sempre no fim da lista).
  const [nova, setNova] = useState({ colaborador_id: '', valor: '', observacao: '' });
  const [salvando, setSalvando] = useState(false);

  function carregar() {
    setCarregando(true);
    api.get(`/obras/servicos/${servico.id}/manual`, { params: { mes } })
      .then(res => setLinhas(res.data))
      .catch(() => setLinhas([]))
      .finally(() => setCarregando(false));
  }
  useEffect(carregar, [servico.id, mes]);

  // Só pessoas ativas; quem já foi lançado sai da lista para não duplicar (uma linha por
  // pessoa/mês é a regra da chave única no banco).
  const jaLancados = new Set(linhas.map(l => l.colaborador_id));
  const disponiveis = pessoas
    .filter(p => p.ativo !== 0 && !jaLancados.has(p.id))
    .sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));

  async function salvar(colaboradorId, valor, observacao) {
    setSalvando(true);
    setErro('');
    try {
      await api.post(`/obras/servicos/${servico.id}/manual`, {
        colaborador_id: colaboradorId, mes_ciclo: mes, valor, observacao
      });
      carregar();
      return true;
    } catch (e) {
      setErro(e.response?.data?.erro || 'Não foi possível salvar o lançamento.');
      return false;
    } finally {
      setSalvando(false);
    }
  }

  // Grava a linha nova e limpa o formulário, deixando-o pronto para o próximo lançamento.
  async function adicionar() {
    if (!nova.colaborador_id) { setErro('Escolha o colaborador.'); return; }
    const ok = await salvar(Number(nova.colaborador_id), Number(nova.valor) || 0, nova.observacao);
    if (ok) setNova({ colaborador_id: '', valor: '', observacao: '' });
  }

  async function remover(linha) {
    if (!window.confirm(`Remover o lançamento de ${linha.nome}?`)) return;
    try {
      await api.delete(`/obras/servicos/${servico.id}/manual/${linha.id}`);
      carregar();
    } catch (e) {
      setErro(e.response?.data?.erro || 'Não foi possível remover.');
    }
  }

  const total = linhas.reduce((soma, l) => soma + (Number(l.valor) || 0), 0);

  return (
    <div className="card">
      <div className="flex gap-2" style={{ alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
        <strong>{servico.nome}</strong>
        <span style={{ fontSize: 12, color: '#6b7280' }}>
          Lançamento direto: escolha a pessoa e informe o valor. Não é marcado no prédio.
        </span>
        <input type="month" value={mes} onChange={e => setMes(e.target.value)} style={{ marginLeft: 'auto' }} />
      </div>

      {erro && <div style={{ color: '#b91c1c', fontSize: 13, fontWeight: 600, marginBottom: 10 }}>{erro}</div>}
      {carregando && <div style={{ fontSize: 13, color: '#6b7280' }}>Carregando...</div>}

      <TabelaManual
        linhas={linhas} podeEditar={podeEditar} nova={nova} setNova={setNova}
        disponiveis={disponiveis} salvando={salvando} total={total}
        onSalvarLinha={salvar} onRemover={remover} onAdicionar={adicionar}
      />

      <div style={{ fontSize: 12, color: '#6b7280', marginTop: 10 }}>
        Estes valores entram na <strong>Medição</strong> do mês, somando à produção da pessoa.
      </div>
    </div>
  );
}

function TabelaManual({ linhas, podeEditar, nova, setNova, disponiveis, salvando, total, onSalvarLinha, onRemover, onAdicionar }) {
  return (
    <div style={{ overflowX: 'auto' }}>
      <table>
        <thead>
          <tr>
            <th style={{ minWidth: 220 }}>Colaborador</th>
            <th style={{ width: 140 }}>Valor (R$)</th>
            <th>Observação</th>
            {podeEditar && <th style={{ width: 50 }}></th>}
          </tr>
        </thead>
        <tbody>
          {linhas.map(linha => (
            <LinhaManual
              key={linha.id}
              linha={linha}
              podeEditar={podeEditar}
              onSalvar={(valor, obs) => onSalvarLinha(linha.colaborador_id, valor, obs)}
              onRemover={() => onRemover(linha)}
            />
          ))}

          {/* Linha em branco permanente: preencheu, vira lançamento e nasce outra embaixo. */}
          {podeEditar && (
            <tr style={{ background: '#f8fafc' }}>
              <td>
                <select
                  value={nova.colaborador_id}
                  onChange={e => setNova({ ...nova, colaborador_id: e.target.value })}
                  style={{ width: '100%' }}
                >
                  <option value="">+ Adicionar colaborador...</option>
                  {disponiveis.map(p => (
                    <option key={p.id} value={p.id}>
                      {p.nome}{p.tipo === 'PJ' ? ' (PJ)' : ''}
                    </option>
                  ))}
                </select>
              </td>
              <td>
                <input
                  type="number" step="0.01" placeholder="0,00" value={nova.valor}
                  onChange={e => setNova({ ...nova, valor: e.target.value })}
                  style={{ width: '100%' }}
                />
              </td>
              <td>
                <input
                  placeholder="obs (opcional)" value={nova.observacao}
                  onChange={e => setNova({ ...nova, observacao: e.target.value })}
                  // Enter grava direto, sem tirar a mão do teclado.
                  onKeyDown={e => { if (e.key === 'Enter') onAdicionar(); }}
                  style={{ width: '100%' }}
                />
              </td>
              <td>
                <button className="btn-primary btn-sm" onClick={onAdicionar} disabled={salvando || !nova.colaborador_id}>
                  ✔
                </button>
              </td>
            </tr>
          )}

          {linhas.length === 0 && !podeEditar && (
            <tr><td colSpan={3} style={{ color: '#9ca3af' }}>Nenhum lançamento neste mês.</td></tr>
          )}
        </tbody>
        {linhas.length > 0 && (
          <tfoot>
            <tr>
              <td style={{ fontWeight: 700, textAlign: 'right' }}>Total do mês</td>
              <td style={{ fontWeight: 800 }}>
                R$ {total.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
              </td>
              <td colSpan={podeEditar ? 2 : 1}></td>
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

// Linha já gravada: valor e observação são editáveis e salvam ao sair do campo (onBlur).
function LinhaManual({ linha, podeEditar, onSalvar, onRemover }) {
  const [valor, setValor] = useState(linha.valor);
  const [obs, setObs] = useState(linha.observacao || '');

  // Se a lista for recarregada (ex: depois de gravar outra linha), reflete o valor do servidor.
  useEffect(() => {
    setValor(linha.valor);
    setObs(linha.observacao || '');
  }, [linha.valor, linha.observacao]);

  // Só envia ao servidor se algo mudou de facto — evita gravação a cada clique fora do campo.
  function salvarSeMudou() {
    const mudouValor = Number(valor) !== Number(linha.valor);
    const mudouObs = (obs || '') !== (linha.observacao || '');
    if (mudouValor || mudouObs) onSalvar(Number(valor) || 0, obs);
  }

  return (
    <tr>
      <td>
        {linha.nome}
        {linha.funcao && <div style={{ fontSize: 11, color: '#9ca3af' }}>{linha.funcao}</div>}
      </td>
      <td>
        {podeEditar
          ? <input type="number" step="0.01" value={valor} style={{ width: '100%' }}
              onChange={e => setValor(e.target.value)} onBlur={salvarSeMudou} />
          : `R$ ${Number(linha.valor).toFixed(2)}`}
      </td>
      <td>
        {podeEditar
          ? <input value={obs} placeholder="obs (opcional)" style={{ width: '100%' }}
              onChange={e => setObs(e.target.value)} onBlur={salvarSeMudou} />
          : (linha.observacao || '-')}
      </td>
      {podeEditar && (
        <td>
          <button className="btn-secondary btn-sm" onClick={onRemover} title="Remover">🗑️</button>
        </td>
      )}
    </tr>
  );
}

// Nome curto para listas apertadas: primeiro nome completo + inicial do segundo.
// Ex: "José Carlos da Silva" -> "José C." | "Maria" -> "Maria"
// Evita que o nome seja cortado em uma letra só quando dividimos espaço com os campos de
// quantidade, valor unitário e total.
function nomeCurto(nomeCompleto) {
  const partes = (nomeCompleto || '').trim().split(/\s+/).filter(Boolean);
  if (partes.length === 0) return '';
  if (partes.length === 1) return partes[0];
  return `${partes[0]} ${partes[1].charAt(0).toUpperCase()}.`;
}

// Mostra o nome COMPLETO sempre que ele couber no espaço disponível; só quando não cabe é que
// cai para a versão abreviada (primeiro nome + inicial do sobrenome).
//
// Por que medir em vez de encurtar sempre: a largura útil muda conforme a tela (o modal é
// responsivo) e conforme a linha estar ou não marcada (quando marcada, os campos de Qtd/Unit./
// Total roubam espaço). Antes abreviávamos incondicionalmente, e nomes curtos como "Ana Silva" —
// que caberiam inteiros — apareciam desnecessariamente como "Ana S.".
//
// Como funciona: ao lado do texto visível existe uma cópia OCULTA do nome completo, usada só
// como régua. Comparamos a largura dessa régua com o espaço disponível no container; se não
// couber, exibimos o nome curto. A régua é sempre o nome completo — por isso a decisão pode ser
// revertida quando o espaço aumentar (se medíssemos o texto já abreviado, ele sempre caberia e
// o nome ficaria preso na versão curta para sempre).
//
// A medição NÃO é feita escrevendo no DOM do texto visível: esse nó é controlado pelo React e
// qualquer alteração manual seria desfeita (ou não) de forma imprevisível no próximo render.
function NomeAdaptavel({ nome, style }) {
  const containerRef = useRef(null);
  const reguaRef = useRef(null);
  const [abreviar, setAbreviar] = useState(false);

  // useLayoutEffect (e não useEffect): a medição precisa acontecer antes da pintura, senão o
  // usuário chega a ver o nome completo "piscar" e ser trocado pelo abreviado.
  useLayoutEffect(() => {
    const container = containerRef.current;
    const regua = reguaRef.current;
    if (!container || !regua) return;

    function medir() {
      const disponivel = container.clientWidth;
      if (!disponivel) return; // elemento ainda não medido/invisível: não decide nada ainda
      // +1 absorve o arredondamento sub-pixel do navegador (evita abreviar por 0,3px).
      setAbreviar(regua.scrollWidth > disponivel + 1);
    }

    medir();
    if (typeof ResizeObserver === 'undefined') return;
    const observador = new ResizeObserver(medir);
    observador.observe(container);
    return () => observador.disconnect();
  }, [nome]);

  return (
    <span ref={containerRef} title={nome} style={style}>
      {abreviar ? nomeCurto(nome) : nome}
      {/* Régua invisível: fora do fluxo (position absolute) para não ocupar espaço nem
          influenciar a largura do container que estamos medindo. */}
      <span
        ref={reguaRef}
        aria-hidden="true"
        style={{
          position: 'absolute', visibility: 'hidden', pointerEvents: 'none',
          whiteSpace: 'nowrap', left: 0, top: 0
        }}
      >
        {nome}
      </span>
    </span>
  );
}

// Seleção de VÁRIAS pessoas para um mesmo serviço/célula, dividindo o trabalho entre elas.
//
// Por padrão a quantidade do serviço é dividida igualmente e todos recebem o mesmo valor
// unitário (ex: 8 apartamentos x R$ 20 = R$ 160; com 4 pessoas, cada uma fica com 2 aptos e
// R$ 40). Mas CADA PESSOA pode ter os três campos ajustados à mão:
//   - Qtd        : quando alguém fez mais do que os outros (ex: 3 aptos em vez de 2)
//   - Unitário   : quando o preço combinado com aquela pessoa é diferente
//   - Total      : quando o acerto é direto em reais, sem passar por qtd x unitário
//
// Os campos se auto-completam: digitando qtd e unitário, o total é calculado; digitando o
// total direto, ele prevalece sobre o cálculo.
//
// "ajustes" guarda { [colaboradorId]: { qtd, unit, total } } — todos opcionais.
function ListaEquipe({ pessoas, selecionados, setSelecionados, ajustes, setAjustes, valorUnitario, quantidade, onConfirmar }) {
  const qtdServico = Number(quantidade) || 0;
  const unitServico = Number(valorUnitario) || 0;
  const valorTotal = qtdServico * unitServico;

  // Divisão automática: a quantidade do serviço rateada entre todos os marcados.
  const qtdAutomatica = selecionados.length > 0 ? qtdServico / selecionados.length : 0;

  function campo(id, nome) {
    const a = ajustes[id];
    return a && a[nome] !== undefined && a[nome] !== '' ? a[nome] : '';
  }

  function setCampo(id, nome, valor) {
    setAjustes(prev => ({ ...prev, [id]: { ...(prev[id] || {}), [nome]: valor } }));
  }

  // Valor final de uma pessoa: total manual tem prioridade; senão, qtd x unitário (cada um
  // podendo ser o ajustado ou o padrão do serviço/divisão automática).
  function calcularTotalPessoa(id) {
    const totalManual = campo(id, 'total');
    if (totalManual !== '') return Number(totalManual) || 0;
    return calcularPorQtdUnit(id);
  }

  // Resultado de qtd x unitário, ignorando o total manual.
  function calcularPorQtdUnit(id) {
    const q = campo(id, 'qtd') !== '' ? Number(campo(id, 'qtd')) : qtdAutomatica;
    const u = campo(id, 'unit') !== '' ? Number(campo(id, 'unit')) : unitServico;
    return (q || 0) * (u || 0);
  }

  // Um total digitado à mão sobrepõe qtd x unitário. Isso é proposital, mas quando a pessoa
  // muda a quantidade e esquece o total preenchido, o valor a receber fica desatualizado sem
  // nenhum aviso. Aqui detectamos essa divergência para sinalizar na tela.
  function totalDesatualizado(id) {
    const totalManual = campo(id, 'total');
    if (totalManual === '') return false;
    return Math.abs((Number(totalManual) || 0) - calcularPorQtdUnit(id)) > 0.01;
  }

  function alternar(id) {
    setSelecionados(prev => prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]);
    // Ao desmarcar alguém, descarta também os ajustes manuais dele.
    if (selecionados.includes(id)) {
      setAjustes(prev => { const novo = { ...prev }; delete novo[id]; return novo; });
    }
  }

  const somaDistribuida = selecionados.reduce((acc, id) => acc + calcularTotalPessoa(id), 0);
  const sobrouDiferenca = Math.abs(somaDistribuida - valorTotal) > 0.01;

  return (
    <div>
      <div style={{ fontSize: 11, color: '#6b7280', marginBottom: 8 }}>
        Marque quem executou. Por padrão a quantidade e o valor são divididos igualmente — ajuste
        <strong> Qtd</strong>, <strong>Unit.</strong> ou <strong>Total</strong> de quem fez mais ou
        tem preço diferente. Campos em branco seguem a divisão automática.
      </div>

      <div style={{ maxHeight: 240, overflowY: 'auto', border: '1px solid #e2e8f0', borderRadius: 6, padding: 6, marginBottom: 8 }}>
        {/* Cabeçalho das colunas de ajuste */}
        {selecionados.length > 0 && (
          <div style={{ display: 'flex', gap: 4, fontSize: 10, color: '#9ca3af', fontWeight: 700, paddingLeft: 30, marginBottom: 2 }}>
            <span style={{ flex: 1, minWidth: 110 }}></span>
            <span style={{ width: 70, textAlign: 'center' }}>Qtd</span>
            <span style={{ width: 76, textAlign: 'center' }}>Unit.</span>
            <span style={{ width: 84, textAlign: 'center' }}>Total</span>
          </div>
        )}

        {pessoas.map(p => {
          const marcado = selecionados.includes(p.id);
          return (
            <div
              key={p.id}
              style={{
                display: 'flex', alignItems: 'center', gap: 4, padding: '3px 2px',
                borderLeft: `5px solid ${p.cor || '#cbd5e1'}`, paddingLeft: 8, marginBottom: 2,
                background: marcado ? '#eff6ff' : 'transparent', borderRadius: 4
              }}
            >
              <input type="checkbox" checked={marcado} onChange={() => alternar(p.id)} />
              {/* Nome inteiro tem prioridade: só abrevia quando realmente não couber no espaço.
                  minWidth garante o mínimo para o nome curto; o title mostra o nome completo.
                  position relative ancora a "régua" invisível usada na medição. */}
              <NomeAdaptavel
                nome={p.nome}
                style={{
                  flex: 1, fontSize: 12, minWidth: 110, overflow: 'hidden',
                  textOverflow: 'ellipsis', whiteSpace: 'nowrap', position: 'relative'
                }}
              />
              {marcado && (
                <>
                  <input
                    type="number" step="0.01"
                    value={campo(p.id, 'qtd')}
                    placeholder={qtdAutomatica.toFixed(2).replace(/\.00$/, '')}
                    onChange={e => setCampo(p.id, 'qtd', e.target.value)}
                    title="Quantidade feita por esta pessoa"
                    style={{ width: 70, fontSize: 12, padding: '3px 4px' }}
                  />
                  <input
                    type="number" step="0.01"
                    value={campo(p.id, 'unit')}
                    placeholder={unitServico.toFixed(2)}
                    onChange={e => setCampo(p.id, 'unit', e.target.value)}
                    title="Valor unitário para esta pessoa"
                    style={{ width: 76, fontSize: 12, padding: '3px 4px' }}
                  />
                  {/* Borda laranja + botão de recalcular quando o total fixado não bate mais
                      com qtd x unitário (ex: a quantidade foi corrigida depois). */}
                  <input
                    type="number" step="0.01"
                    value={campo(p.id, 'total')}
                    placeholder={calcularTotalPessoa(p.id).toFixed(2)}
                    onChange={e => setCampo(p.id, 'total', e.target.value)}
                    title={totalDesatualizado(p.id)
                      ? `Total fixado à mão. Por qtd x unitário daria R$ ${calcularPorQtdUnit(p.id).toFixed(2)}.`
                      : 'Valor total desta pessoa (sobrepõe qtd x unitário)'}
                    style={{
                      width: 84, fontSize: 12, padding: '3px 4px', fontWeight: 700,
                      ...(totalDesatualizado(p.id)
                        ? { border: '2px solid #f59e0b', background: '#fffbeb' }
                        : {})
                    }}
                  />
                  {totalDesatualizado(p.id) && (
                    <button
                      type="button"
                      onClick={() => setCampo(p.id, 'total', '')}
                      title={`Recalcular: usar R$ ${calcularPorQtdUnit(p.id).toFixed(2)} (qtd x unitário)`}
                      style={{
                        border: 'none', background: '#f59e0b', color: '#fff', borderRadius: 4,
                        width: 22, height: 24, cursor: 'pointer', fontSize: 12, lineHeight: 1, padding: 0
                      }}
                    >
                      ↻
                    </button>
                  )}
                </>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ fontSize: 12, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 6, padding: 8, marginBottom: 8 }}>
        <div>
          Total do serviço: <strong>R$ {valorTotal.toFixed(2)}</strong>
          <span style={{ color: '#9ca3af' }}> ({qtdServico} × R$ {unitServico.toFixed(2)})</span>
        </div>
        <div style={{ color: '#6b7280' }}>
          {selecionados.length === 0
            ? 'Nenhuma pessoa marcada ainda.'
            : `${selecionados.length} pessoa${selecionados.length > 1 ? 's' : ''} · distribuído: R$ ${somaDistribuida.toFixed(2)}`}
        </div>
        {sobrouDiferenca && selecionados.length > 0 && (
          <div style={{ color: '#b45309', marginTop: 4 }}>
            ⚠️ Diferença de R$ {(somaDistribuida - valorTotal).toFixed(2)} em relação ao total do serviço.
          </div>
        )}
      </div>

      <button
        className="btn-success"
        style={{ width: '100%' }}
        disabled={selecionados.length === 0}
        onClick={onConfirmar}
      >
        ✔ Confirmar {selecionados.length > 0 ? `(${selecionados.length})` : ''}
      </button>
    </div>
  );
}

