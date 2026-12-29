import { useState, useEffect, useMemo } from "react";
import { entities } from '@transbordo/services/entities';
import { listProdutos } from '@transbordo/lib/cadastroProdutosCentral';
import { listTankas } from '@transbordo/lib/cadastroTankaCentral';
import {
  loadTransbordoWorkspaceLists,
  invalidateTransbordoWorkspaceCache,
} from '@transbordo/services/transbordoWorkspace';
import { Plus, Search, Eye, Pencil, Printer, Trash2 } from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { RowActionButton } from "@shared/components/ui/RowActionButton";
import { Input } from "@shared/components/ui/input";
import { ServerPaginationBar } from "@shared/components/ServerPaginationBar";
import { DEFAULT_PAGE_SIZE } from "@shared/lib/pagination";
import { useDebouncedValue } from "@shared/hooks/useDebouncedValue";
import { withScreenLoadPerf } from "@shared/lib/perfMarks";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@shared/components/ui/alert-dialog";
import SearchableSelect from "@transbordo/components/cadastro/SearchableSelect";
import EntradaModal from "@transbordo/components/entrada/EntradaModal";
import EntradaEtiquetaDialog from "@transbordo/components/entrada/EntradaEtiquetaDialog";
import { getEntradaLotes } from "@transbordo/lib/entradaEtiqueta";
import { asLoteList } from "@transbordo/lib/lotesList";
import ComunicacaoRecebimentoDialog from "@transbordo/components/entrada/ComunicacaoRecebimentoDialog";
import { buildEntradaCodigoById } from "@transbordo/lib/entradaCodigo";
import {
  reconcileEntradasComVasilhames,
  reconcileOrigemVasilhameTransbordo,
} from "@transbordo/lib/vasilhameOrigemTransbordo";
import { loteQuantidadeEstoque, loteUnidadeEstoque } from "@transbordo/lib/conversao";
import { formatQuantidade } from "@transbordo/lib/format";
import {
  applyDeclaredVolumeDecimals,
} from "@transbordo/lib/declaredVolume";
import {
  syncEntradaEstoqueCascade,
  validarLotesDaEntrada,
} from "@transbordo/lib/cascadeEntradaUpdate";
import { toast } from "@shared/components/ui/use-toast";
import {
  computeEntradaSaldoResumo,
  persistAjustePatioAlocacoes,
  validateAjusteQuantidade,
} from "@transbordo/lib/entradaAjusteSaldo";
import { Can } from '@industrializacao/lib/rbac/Can';
import { ensureClienteByNome } from "@transbordo/lib/ensureCliente";
import {
  listNomesClientesIndustrializacao,
  persistClienteSelecionado,
} from "@painel/lib/saidaClientes";
import { buildSaidaClienteOptions } from "@painel/lib/recebimentoCatalog";
import { resolveTipoRecebimento } from "@transbordo/lib/tipoRecebimento";
import { createEntradaCompleta } from "@transbordo/lib/createEntradaCompleta";
import { prepareEntradaView } from "@industrializacao/lib/syncMpEntradaTransbordo";
import { syncVasilhamesFromEntradaLotes } from "@transbordo/lib/syncVasilhamesFromEntrada";
import { excluirEntradaCompleta } from "@transbordo/lib/excluirTransbordo";
import { findVasilhameExpedidoDaEntrada } from "@transbordo/lib/vasilhamePatio";
import { useSubmitGuard } from "@/shared/hooks/useSubmitGuard";
import { peekScrollAnchor, scheduleScrollRestore } from "@shared/lib/preserveScroll";

const ORIGEM_OPTIONS = [
  { value: "all", label: "Todas" },
  { value: "ARMAZENAGEM", label: "Armazenagem" },
  { value: "MATERIA_PRIMA", label: "Matéria-prima" },
];

function origemOperacional(entrada) {
  const origem = entrada?.origem;
  if (origem === "MATERIA_PRIMA" || origem === "industrializacao") return "MATERIA_PRIMA";
  return "ARMAZENAGEM";
}

function getSistemaOrigem(entrada) {
  return origemOperacional(entrada) === "MATERIA_PRIMA" ? "Matéria-prima" : "Armazenagem";
}

function formatEntradaData(entrada) {
  const raw = entrada?.data || entrada?.created_date || entrada?.created_at;
  if (!raw) return "-";
  const value = String(raw);
  const date = value.includes("T")
    ? new Date(value)
    : new Date(`${value.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString("pt-BR");
}

function normClienteNome(value) {
  return String(value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
}

function matchesClienteFilter(entrada, clienteFilter, clientes) {
  if (!clienteFilter || clienteFilter === "Todos os clientes") return true;

  const alvo = normClienteNome(clienteFilter);
  if (!alvo) return true;
  if (normClienteNome(entrada?.cliente_nome) === alvo) return true;

  const selecionado = (clientes || []).find(
    (cliente) => normClienteNome(cliente?.nome) === alvo
  );
  const clienteId = entrada?.cliente_id;
  if (
    selecionado?.id != null &&
    clienteId != null &&
    String(selecionado.id) === String(clienteId)
  ) {
    return true;
  }

  return false;
}

async function listAllClientes() {
  const pageSize = 1000;
  const all = [];
  for (let page = 0; page < 20; page += 1) {
    const rows = await entities.clientes.list("nome", {
      limit: pageSize,
      offset: page * pageSize,
    });
    const list = Array.isArray(rows) ? rows : [];
    all.push(...list);
    if (list.length < pageSize) break;
  }
  return all;
}

function matchesText(value, q) {
  if (value == null || value === "") return false;
  return String(value).toLowerCase().includes(q);
}

function StackedCell({ items, className = "", mono = false }) {
  return (
    <div className={`flex flex-col gap-1 ${className}`}>
      {items.map((item, i) => (
        <div
          key={i}
          className={`leading-5 min-h-5 truncate ${mono ? "font-medium" : ""}`}
          title={item && item !== "-" ? String(item) : undefined}
        >
          {item || "-"}
        </div>
      ))}
    </div>
  );
}

export default function Entrada() {
  const [entradas, setEntradas] = useState([]);
  const [produtos, setProdutos] = useState([]);
  const [clientes, setClientes] = useState([]);
  const [transbordos, setTransbordos] = useState([]);
  const [estoque, setEstoque] = useState([]);
  const [vasilhames, setVasilhames] = useState([]);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search, 300);
  const [page, setPage] = useState(1);
  const [clienteFilter, setClienteFilter] = useState("");
  const [origemFilter, setOrigemFilter] = useState("");
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntrada, setEditingEntrada] = useState(null);
  const [viewEntrada, setViewEntrada] = useState(null);
  const [viewDestinos, setViewDestinos] = useState([]);
  const [viewControleLotes, setViewControleLotes] = useState([]);
  const [viewOpen, setViewOpen] = useState(false);
  const [deleteId, setDeleteId] = useState(null);
  const [editBlockMessage, setEditBlockMessage] = useState("");
  const [labelEntrada, setLabelEntrada] = useState(null);
  const [loading, setLoading] = useState(true);
  const { busy: submitBusy, run: runSubmit } = useSubmitGuard();

  const loadData = async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    await withScreenLoadPerf("entrada", async () => {
      try {
        // Workspace cobre transbordos/estoque/vasilhames; entradas + catálogos em paralelo.
        // listNomesClientesIndustrializacao carrega em segundo plano para não bloquear o primeiro paint.
        const [ents, prods, cliens, workspace, isotanques] =
          await Promise.all([
            entities.entradas.list("-created_date"),
            listProdutos({ modulo: "ARMAZENAGEM" }),
            listAllClientes(),
            loadTransbordoWorkspaceLists({ force: silent, includeSaidas: false }),
            listTankas({ select: "id, cliente_nome" }).catch(() => []),
          ]);
        const transbs = workspace.transbordos || [];
        const ests = workspace.estoque || [];
        const vascs = workspace.vasilhames || [];
        let entradasLista = ents || [];
        try {
          const recovered = await reconcileEntradasComVasilhames({
            entradas: entradasLista,
            vasilhames: vascs,
            // Só leitura: a correção do código é gravada em "Correções pendentes".
            entities: { entradas: entities.entradas },
          });
          entradasLista = recovered.entradas || entradasLista;
        } catch (err) {
          console.error("[Entrada] Falha ao recuperar entradas do pátio:", err);
        }

        let vasilhamesLista = vascs;
        try {
          const origemHeal = await reconcileOrigemVasilhameTransbordo({
            vasilhames: vasilhamesLista,
            transbordos: transbs,
            entradas: entradasLista,
            estoque: ests,
          });
          if (origemHeal.changed) vasilhamesLista = origemHeal.vasilhames;
        } catch (err) {
          console.error("[Entrada] Falha ao corrigir tanque de origem:", err);
        }

        const volumes = applyDeclaredVolumeDecimals({
          estoque: ests,
          entradas: entradasLista,
          transbordos: transbs,
          vasilhames: vasilhamesLista,
        });

        const baseExtras = [
          ...(prods || []).map((p) => p.cliente_nome),
          ...(entradasLista || []).map((e) => e.cliente_nome),
          ...(vasilhamesLista || []).map((v) => v.cliente_nome),
          ...(isotanques || []).map((iso) => iso.cliente_nome),
        ];

        setEntradas(entradasLista);
        setProdutos(prods);
        setClientes(buildSaidaClienteOptions(cliens, baseExtras));
        setTransbordos(volumes.transbordos);
        setEstoque(volumes.estoque);
        setVasilhames(vasilhamesLista);
        if (!silent) setLoading(false);

        // Complementa clientes da Industrialização e cadastra clientes faltantes em segundo plano
        void (async () => {
          const [nomesInd] = await Promise.all([
            listNomesClientesIndustrializacao().catch((err) => {
              console.warn(
                "[Entrada] Clientes da Industrialização não carregaram:",
                err?.message || err
              );
              return [];
            }),
          ]);
          const nomesExistentes = new Set(
            cliens.map((c) => c.nome?.trim().toLowerCase()).filter(Boolean)
          );
          const nomesFaltando = [
            ...new Set(
              prods
                .map((p) => p.cliente_nome?.trim())
                .filter((n) => n && !nomesExistentes.has(n.toLowerCase()))
            ),
          ];
          let clientesAtualizados = cliens;
          if (nomesFaltando.length > 0) {
            const criados = await Promise.all(
              nomesFaltando.map((nome) => ensureClienteByNome(nome).catch(() => ({})))
            );
            clientesAtualizados = [
              ...cliens,
              ...criados.filter((c) => c?.id).map((c) => ({ id: c.id, nome: c.nome })),
            ];
          }
          setClientes(
            buildSaidaClienteOptions(clientesAtualizados, [
              ...(nomesInd || []),
              ...baseExtras,
            ])
          );
        })();
        return;
      } catch (err) {
        console.error("[Transbordo] Erro ao carregar Entrada:", err);
        if (!silent) {
          setEntradas([]);
          setProdutos([]);
          setClientes([]);
        }
      }
      if (!silent) setLoading(false);
    });
  };

  useEffect(() => {
    loadData();
  }, []);

  const idMap = useMemo(() => buildEntradaCodigoById(entradas), [entradas]);

  const getVasilhameExpedido = (entrada, rows = vasilhames) =>
    findVasilhameExpedidoDaEntrada(entrada, rows, idMap[entrada?.id]);

  const assertEntradaNaoExpedida = (entrada, rows) => {
    const expedido = getVasilhameExpedido(entrada, rows);
    if (!expedido) return;

    const identificacao =
      String(expedido.placa || expedido.codigo || "").trim() || "vinculado";
    throw new Error(
      `Esta entrada não pode ser editada porque o tanque ${identificacao} já foi expedido.`
    );
  };

  const assertEntradaEditavel = async (entrada) => {
    let rows;
    try {
      rows = await entities.vasilhames.list();
    } catch (err) {
      console.error("[Entrada] Falha ao validar status do tanque:", err);
      throw new Error(
        "Não foi possível validar o status do tanque. Tente novamente antes de editar."
      );
    }

    setVasilhames(rows || []);
    assertEntradaNaoExpedida(entrada, rows || []);
  };

  const estoqueByEntradaId = useMemo(() => {
    return estoque.reduce((acc, item) => {
      if (!item?.entrada_id) return acc;
      if (!acc[item.entrada_id]) acc[item.entrada_id] = [];
      acc[item.entrada_id].push(item);
      return acc;
    }, {});
  }, [estoque]);

  const filtered = useMemo(() => {
    return entradas.filter((e) => {
      const q = debouncedSearch.toLowerCase().trim();
      const lotes = getEntradaLotes(e);
      const estoqueItens = estoqueByEntradaId[e.id] || [];
      const matchSearch =
        !q ||
        matchesText(idMap[e.id], q) ||
        matchesText(e.id_entrada, q) ||
        matchesText(e.entrada_codigo, q) ||
        matchesText(e.produto_codigo, q) ||
        matchesText(e.produto_nome, q) ||
        matchesText(e.cliente_nome, q) ||
        matchesText(e.lote, q) ||
        matchesText(e.nota_fiscal, q) ||
        matchesText(e.nota_fiscal_troca, q) ||
        lotes.some(
          (l) =>
            matchesText(l.produto_codigo, q) ||
            matchesText(l.produto_nome, q) ||
            matchesText(l.lote, q) ||
            matchesText(l.placa, q) ||
            matchesText(l.barril, q) ||
            matchesText(l.nota_fiscal, q) ||
            matchesText(l.nota_fiscal_troca, q)
        ) ||
        estoqueItens.some(
          (item) =>
            matchesText(item.nota_fiscal, q) ||
            matchesText(item.nota_fiscal_troca, q) ||
            matchesText(item.lote, q) ||
            asLoteList(item.lotes).some(
              (l) =>
                matchesText(l.nota_fiscal, q) ||
                matchesText(l.nota_fiscal_troca, q) ||
                matchesText(l.lote, q)
            )
        );

      const sistema = getSistemaOrigem(e);
      const matchOrigem =
        !origemFilter ||
        origemFilter === "all" ||
        origemFilter === "Todas" ||
        origemFilter === origemOperacional(e) ||
        origemFilter === sistema;

      const matchCliente = matchesClienteFilter(e, clienteFilter, clientes);

      return matchSearch && matchOrigem && matchCliente;
    });
  }, [entradas, debouncedSearch, origemFilter, clienteFilter, clientes, estoqueByEntradaId, idMap]);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, origemFilter, clienteFilter]);

  const pagedFiltered = useMemo(() => {
    const start = (page - 1) * DEFAULT_PAGE_SIZE;
    return filtered.slice(start, start + DEFAULT_PAGE_SIZE);
  }, [filtered, page]);

  const totalQuantidadeFiltrada = useMemo(
    () =>
      filtered.reduce((sum, e) => {
        const lotes = getEntradaLotes(e);
        const fromLotes = lotes.reduce(
          (s, l) => s + (parseFloat(l.quantidade) || 0),
          0
        );
        return sum + (fromLotes > 0 ? fromLotes : e.quantidade || 0);
      }, 0),
    [filtered]
  );

  const clienteFilterOptions = [
    { id: "all", nome: "Todos os clientes" },
    ...(clientes || []).filter((cliente) => String(cliente?.nome || "").trim()),
  ];

  const handleNew = () => {
    setEditingEntrada(null);
    setModalOpen(true);
  };

  const handleEdit = async (entrada) => {
    try {
      await assertEntradaEditavel(entrada);
      setEditingEntrada(entrada);
      setModalOpen(true);
    } catch (err) {
      setEditBlockMessage(
        err?.message || "Esta entrada não está disponível para edição."
      );
    }
  };

  const handleView = async (entrada) => {
    let current = entrada;
    let destinos = [];
    let controleLotes = [];
    try {
      const prepared = await prepareEntradaView(entrada);
      current = prepared.entrada;
      destinos = prepared.destinosInformados || [];
      controleLotes = prepared.controleLotes || [];
      if (current !== entrada) {
        setEntradas((prev) =>
          prev.map((item) =>
            item.id === current.id ? { ...item, ...current } : item
          )
        );
      }
    } catch (err) {
      console.error("[Entrada] visualização:", err);
    }
    setViewEntrada(current);
    setViewDestinos(destinos);
    setViewControleLotes(controleLotes);
    setViewOpen(true);
  };

  const handleSave = async (data) => {
    let vasilhamesValidados = null;
    if (editingEntrada) {
      try {
        vasilhamesValidados = await entities.vasilhames.list();
      } catch (err) {
        console.error("[Entrada] Falha ao revalidar status do tanque:", err);
        throw new Error(
          "Não foi possível validar o status do tanque. A entrada não foi alterada."
        );
      }
      setVasilhames(vasilhamesValidados || []);
      assertEntradaNaoExpedida(editingEntrada, vasilhamesValidados || []);
    }

    const clientePersistido = await persistClienteSelecionado(
      data.cliente_id,
      data.cliente_nome
    );
    if (!clientePersistido?.id) {
      throw new Error("Selecione um cliente.");
    }
    data = {
      ...data,
      cliente_id: clientePersistido.id,
      cliente_nome: clientePersistido.nome || data.cliente_nome,
    };

    if (!editingEntrada) {
      const result = await createEntradaCompleta({ data, produtos });
      await loadData();
      setModalOpen(false);
      setEditingEntrada(null);
      return result;
    }

    const nullIfEmpty = (v) => (v === "" || v === undefined ? null : v);
    const ajusteAlocacoes = Array.isArray(data.ajuste_alocacoes)
      ? data.ajuste_alocacoes
      : [];

    const [existingEstoque, vasilhamesList, saidasList] = await Promise.all([
      entities.estoque.filter({ entrada_id: editingEntrada.id }),
      Promise.resolve(vasilhamesValidados || []),
      entities.saidas.list(),
    ]);
    const estoqueDaEntrada = (existingEstoque || []).filter(
      (e) => !String(e?.grupo_entrada || "").startsWith("TB")
    );
    // Trava de persistência: piso = volume já saído do pátio (não o transbordado interno).
    const resumoAtual = computeEntradaSaldoResumo({
      entradaId: editingEntrada.id,
      estoqueItems: estoqueDaEntrada,
      transbordos,
      saidas: saidasList || [],
      vasilhames: vasilhamesList || [],
    });
    const novaQtd = (data.lotes || []).reduce(
      (sum, lote) => sum + (loteQuantidadeEstoque(lote) || 0),
      0
    );
    const pisoCheck = validateAjusteQuantidade({
      novaQuantidade: novaQtd,
      movimentado: resumoAtual.movimentado,
      unidade: resumoAtual.unidade,
    });
    if (!pisoCheck.ok) {
      throw new Error(pisoCheck.message);
    }

    const entradaPayload = {
      ...data,
      data: data.data || (() => {
        const d = new Date();
        const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000);
        return local.toISOString().slice(0, 10);
      })(),
      cliente_id: nullIfEmpty(data.cliente_id),
      produto_id: nullIfEmpty(data.produto_id),
      data_fabricacao: nullIfEmpty(data.data_fabricacao),
      data_validade: data.validade_indeterminada
        ? null
        : nullIfEmpty(data.data_validade),
      lotes: (data.lotes || []).map((l) => {
        const validadeIndeterminada = !!l.validade_indeterminada;
        return {
          ...l,
          produto_id: nullIfEmpty(l.produto_id),
          data_fabricacao: nullIfEmpty(l.data_fabricacao),
          data_validade: validadeIndeterminada
            ? null
            : nullIfEmpty(l.data_validade),
          validade_indeterminada: validadeIndeterminada,
        };
      }),
    };
    // Flag só em lotes[] (jsonb) — evita coluna inexistente no update.
    delete entradaPayload.validade_indeterminada;
    delete entradaPayload.ajuste_alocacoes;
    delete entradaPayload.ajuste_manter_na_origem;

    const grupoId = data.grupo_entrada || `GRP-${Date.now()}`;
    const entradaCodigo =
      idMap[editingEntrada.id] ||
      `E${String(entradas.length + 1).padStart(3, "0")}`;

    // Cada lote do formulário carrega o id do seu registro de estoque.
    const existingById = new Map(
      estoqueDaEntrada.map((row) => [String(row.id), row])
    );
    const lotesComRef = entradaPayload.lotes || [];
    entradaPayload.lotes = lotesComRef.map(
      ({ estoque_ref_id: _ref, ...lote }) => lote
    );

    const estoqueRecords = entradaPayload.lotes.map((lote, index) => {
      const loteQtd = loteQuantidadeEstoque(lote);
      const lotePreco = lote.preco_unitario || data.preco_unitario || 0;
      const estoqueRefId = lotesComRef[index]?.estoque_ref_id || null;
      const prev = estoqueRefId
        ? existingById.get(String(estoqueRefId))
        : null;
      const prevLoteJson =
        Array.isArray(prev?.lotes) && prev.lotes[0] ? prev.lotes[0] : null;
      const notaFiscalTroca =
        prev?.nota_fiscal_troca ??
        prevLoteJson?.nota_fiscal_troca ??
        null;

      const record = {
        ...(estoqueRefId ? { _estoqueId: estoqueRefId } : {}),
        entrada_id: editingEntrada.id,
        entrada_codigo: prev?.entrada_codigo || entradaCodigo,
        grupo_entrada: grupoId,
        cliente_id: nullIfEmpty(data.cliente_id),
        cliente_nome: data.cliente_nome || "",
        produto_id: nullIfEmpty(lote.produto_id || data.produto_id),
        produto_nome: lote.produto_nome || data.produto_nome,
        produto_codigo: lote.produto_codigo || data.produto_codigo,
        nota_fiscal: lote.nota_fiscal,
        lote: lote.lote,
        densidade: lote.densidade,
        data_fabricacao: nullIfEmpty(lote.data_fabricacao),
        data_validade: lote.validade_indeterminada
          ? null
          : nullIfEmpty(lote.data_validade),
        validade_indeterminada: !!lote.validade_indeterminada,
        saldo_inicial: loteQtd,
        quantidade: loteQtd,
        unidade_medida: loteUnidadeEstoque(lote),
        // saldo_final recalculado por syncEstoqueSaldos após persistir
        saldo_final: prev?.saldo_final ?? prev?.saldo_atual ?? loteQtd,
        saldo_atual: prev?.saldo_final ?? prev?.saldo_atual ?? loteQtd,
        preco_unitario: lotePreco,
        custo_total: loteQtd * lotePreco,
        embalado: lote.embalado || false,
        peso_liquido:
          lote.embalado || resolveTipoRecebimento(lote) === "vasilhame"
            ? lote.peso_liquido || null
            : null,
        quantidade_embalagens: lote.embalado
          ? lote.quantidade_embalagens || null
          : null,
        local_armazenagem: lote.embalado
          ? lote.local_armazenagem || null
          : null,
        qtd_paletes: lote.embalado ? lote.qtd_paletes ?? null : null,
        status_wms: data.status_wms || false,
        origem: data.origem || null,
        granel_pesagem: data.granel_pesagem || false,
        granel_ticket: data.granel_ticket || null,
        granel_peso_bruto: data.granel_peso_bruto ?? null,
        granel_validacao_bruto: data.granel_validacao_bruto ?? null,
        granel_peso_liquido: data.granel_peso_liquido ?? null,
        granel_validacao_liquido: data.granel_validacao_liquido ?? null,
        granel_erro_admissivel: data.granel_erro_admissivel ?? null,
        granel_peso_minimo: data.granel_peso_minimo ?? null,
        granel_peso_maximo: data.granel_peso_maximo ?? null,
        granel_margem: data.granel_margem || null,
        lotes: [
          {
            ...lote,
            ...(notaFiscalTroca != null
              ? { nota_fiscal_troca: notaFiscalTroca }
              : {}),
          },
        ],
      };

      // Preserva coluna só se já existia no registro (evita erro de schema cache)
      if (prev && Object.prototype.hasOwnProperty.call(prev, "nota_fiscal_troca")) {
        record.nota_fiscal_troca = notaFiscalTroca;
      }

      return record;
    });

    // Confere os lotes antes da primeira gravação: recusar depois deixaria o
    // cabeçalho da entrada alterado e os lotes antigos.
    await validarLotesDaEntrada({
      entradaId: editingEntrada.id,
      estoqueRecords,
    });

    const savedEntrada = await entities.entradas.update(
      editingEntrada.id,
      entradaPayload
    );

    const { savedEstoques } = await syncEntradaEstoqueCascade({
      entradaId: savedEntrada.id,
      estoqueRecords,
    });

    try {
      await syncVasilhamesFromEntradaLotes({
        lotes: entradaPayload.lotes,
        savedEntrada,
        savedEstoques,
        entradaCodigo,
        clienteId: nullIfEmpty(data.cliente_id),
        clienteNome: data.cliente_nome || "",
        produtos,
      });
    } catch (err) {
      console.error("[Transbordo] Erro ao sincronizar vasilhames da entrada:", err);
      throw new Error(
        err?.message ||
          "Entrada salva, mas não foi possível registrar o vasilhame no pátio."
      );
    }

    try {
      const densFallback =
        parseFloat(String(entradaPayload.densidade || "0").replace(",", ".")) ||
        0;
      await persistAjustePatioAlocacoes({
        alocacoes: ajusteAlocacoes,
        estoqueItems: savedEstoques,
        entrada: savedEntrada,
        entradaCodigo,
        densFallback,
        transbordos,
      });
    } catch (err) {
      console.error("[Transbordo] Erro ao ajustar saldos do pátio:", err);
      throw new Error(
        err?.message ||
          "Entrada salva, mas não foi possível ajustar os saldos remanescentes no pátio."
      );
    }

    await loadData();
    setModalOpen(false);
    setEditingEntrada(null);
    return {
      savedEntrada,
      savedEstoques,
      entrada_codigo: entradaCodigo,
    };
  };

  const handleDelete = () => runSubmit(async () => {
    const id = deleteId;
    const snap = peekScrollAnchor();
    setDeleteId(null);
    try {
      const { avisos } = await excluirEntradaCompleta(id);
      if (avisos.length) {
        toast({ title: "Entrada excluída com aviso", description: avisos.join(" "), variant: "destructive" });
      }
      setEntradas((prev) => prev.filter((e) => e.id !== id));
      setEstoque((prev) => prev.filter((e) => e.entrada_id !== id));
      await loadData({ silent: true });
    } catch (err) {
      console.error("[Entrada] Falha ao excluir:", err);
      toast({
        title: "Exclusão não concluída",
        description: err?.message || "Falha ao excluir a entrada.",
        variant: "destructive",
      });
      await loadData({ silent: true });
    }
    scheduleScrollRestore(snap);
  });

  const handleDialogClose = () => {
    setViewOpen(false);
  };

  const handleToggleStatus = async (entrada, checked) => {
    setEntradas((prev) =>
      prev.map((e) =>
        e.id === entrada.id ? { ...e, comunicacao_enviada: checked } : e
      )
    );
    try {
      await entities.entradas.update(entrada.id, { comunicacao_enviada: checked });
    } catch {
      setEntradas((prev) =>
        prev.map((e) =>
          e.id === entrada.id
            ? { ...e, comunicacao_enviada: !checked }
            : e
        )
      );
      toast({
        title: "Não foi possível atualizar o envio de e-mail",
        variant: "destructive",
      });
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden gap-4">
      <div className="shrink-0 space-y-4">
        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-foreground">Entradas</h1>
            <p className="text-sm text-muted-foreground mt-0.5">
              {entradas.length} registro(s) de recebimento
            </p>
          </div>
          <Can permission="tb_entrada.create">
            <Button onClick={handleNew} className="bg-primary hover:bg-primary/90 gap-2">
              <Plus className="w-4 h-4" />
              Nova Entrada
            </Button>
          </Can>
        </div>

        {/* Filters */}
        <div className="flex items-center gap-4 flex-wrap">
          <div className="relative flex-1 min-w-[260px] max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por ID, produto, cliente, lote, NF ou tanque..."
              className="pl-10 bg-card"
            />
          </div>
          <div className="w-56">
            <SearchableSelect
              value={clienteFilter}
              onChange={(label) => setClienteFilter(label)}
              options={clienteFilterOptions}
              getOptionLabel={(c) => c.nome}
              getOptionValue={(c) => c.id}
              placeholder="Cliente"
              ariaLabel="Filtrar por cliente"
              inputClassName="h-9 bg-card text-base font-normal text-foreground shadow-sm placeholder:text-muted-foreground md:text-sm"
            />
          </div>
          <div className="w-52">
            <SearchableSelect
              value={origemFilter}
              onChange={(label) => setOrigemFilter(label)}
              options={ORIGEM_OPTIONS}
              getOptionLabel={(o) => o.label}
              getOptionValue={(o) => o.value}
              placeholder="Origem"
              inputClassName="h-9 bg-card text-base font-normal text-foreground shadow-sm placeholder:text-muted-foreground md:text-sm"
            />
          </div>
        </div>
      </div>

      {/* Table */}
      <div className="bg-card rounded-xl border border-border shadow-sm flex flex-col flex-1 min-h-0 overflow-hidden">
        <div className="overflow-auto flex-1 min-h-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase sticky top-0 z-10">
                <th className="px-5 py-3 font-medium">ID</th>
                <th className="px-5 py-3 font-medium">Data</th>
                <th className="px-5 py-3 font-medium">Origem</th>
                <th className="px-5 py-3 font-medium">Cód</th>
                <th className="px-5 py-3 font-medium">Produto</th>
                <th className="px-5 py-3 font-medium">Cliente</th>
                <th className="px-5 py-3 font-medium">Lote(s)</th>
                <th className="px-5 py-3 font-medium">Qtd. Total</th>
                <th className="px-5 py-3 font-medium">Unidade</th>
                <th className="px-5 py-3 font-medium">Envio E-mail</th>
                <th className="px-5 py-3 font-medium">Ações</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={11} className="px-5 py-8 text-center text-muted-foreground">
                    Carregando recebimentos...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} className="px-5 py-8 text-center text-muted-foreground">
                    Nenhum recebimento encontrado.
                  </td>
                </tr>
              ) : (
                pagedFiltered.map((e, i) => {
                  const lotes = getEntradaLotes(e);
                  const sistema = getSistemaOrigem(e);
                  const isMateriaPrima = origemOperacional(e) === "MATERIA_PRIMA";
                  const vasilhameExpedido = getVasilhameExpedido(e);
                  const unidades = lotes.map((l) => l.unidade_medida || "-");
                  const unidadesDistintas = [...new Set(unidades.filter((u) => u && u !== "-"))];
                  const showUnidadesStacked = unidadesDistintas.length > 1;

                  return (
                    <tr
                      key={e.id}
                      className={`border-b border-border last:border-0 hover:bg-muted/40 transition-colors align-middle ${
                        i % 2 === 1 ? "bg-muted/40/30" : ""
                      }`}
                    >
                      <td className="px-5 py-3 font-medium text-primary">
                        {idMap[e.id] || "-"}
                      </td>
                      <td className="px-5 py-3 whitespace-nowrap text-muted-foreground">
                        {formatEntradaData(e)}
                      </td>
                      <td className="px-5 py-3">
                        <span
                          className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${
                            isMateriaPrima
                              ? "bg-orange-100 text-orange-800"
                              : "bg-primary/10 text-primary"
                          }`}
                        >
                          {sistema}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-foreground">
                        <StackedCell
                          mono
                          items={lotes.map((l) => l.produto_codigo || "-")}
                        />
                      </td>
                      <td className="px-5 py-3 text-foreground">
                        <StackedCell
                          items={lotes.map((l) => l.produto_nome || "-")}
                        />
                      </td>
                      <td className="px-5 py-3 text-muted-foreground">{e.cliente_nome || "-"}</td>
                      <td className="px-5 py-3 text-muted-foreground">
                        <StackedCell items={lotes.map((l) => l.lote || "-")} />
                      </td>
                      <td className="px-5 py-3 font-medium text-foreground">
                        <StackedCell
                          items={lotes.map((l) =>
                            formatQuantidade(l.quantidade, { empty: "-" })
                          )}
                        />
                      </td>
                      <td className="px-5 py-3 text-muted-foreground">
                        {showUnidadesStacked ? (
                          <StackedCell items={unidades} />
                        ) : (
                          unidadesDistintas[0] || e.unidade_medida || "-"
                        )}
                      </td>
                      <td className="px-5 py-3">
                        <button
                          type="button"
                          onClick={() =>
                            handleToggleStatus(e, !e.comunicacao_enviada)
                          }
                          title={
                            e.comunicacao_enviada
                              ? "Marcar como pendente"
                              : "Marcar como enviado"
                          }
                          className="inline-flex items-center gap-2"
                        >
                          <span
                            className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors duration-200 ${
                              e.comunicacao_enviada
                                ? "bg-green-500"
                                : "bg-amber-400"
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200 ${
                                e.comunicacao_enviada
                                  ? "translate-x-4"
                                  : "translate-x-0.5"
                              }`}
                            />
                          </span>
                          <span
                            className={`text-xs font-semibold ${
                              e.comunicacao_enviada
                                ? "text-green-700"
                                : "text-amber-700"
                            }`}
                          >
                            {e.comunicacao_enviada ? "Enviado" : "Pendente"}
                          </span>
                        </button>
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-1">
                          <RowActionButton onClick={() => handleView(e)} title="Visualizar">
                            <Eye />
                          </RowActionButton>
                          <RowActionButton
                            onClick={() => setLabelEntrada(e)}
                            title="Imprimir etiqueta"
                          >
                            <Printer />
                          </RowActionButton>
                          {!isMateriaPrima && (
                            <Can permission="tb_entrada.edit">
                              <RowActionButton
                                onClick={() => handleEdit(e)}
                                disabled={!!vasilhameExpedido}
                                title={
                                  vasilhameExpedido
                                    ? "Edição bloqueada: tanque expedido"
                                    : "Editar"
                                }
                              >
                                <Pencil />
                              </RowActionButton>
                            </Can>
                          )}
                          <Can permission="tb_entrada.delete">
                            <RowActionButton tone="danger" onClick={() => setDeleteId(e.id)} title="Excluir">
                              <Trash2 />
                            </RowActionButton>
                          </Can>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <ServerPaginationBar
          page={page}
          pageSize={DEFAULT_PAGE_SIZE}
          total={filtered.length}
          onPageChange={setPage}
          disabled={loading}
          className="px-5 border-t border-border shrink-0 bg-card"
          meta={
            <>
              <span>
                Itens filtrados:{" "}
                <span className="font-medium text-foreground">
                  {filtered.length}
                </span>
              </span>
              <span>
                Quantidade total:{" "}
                <span className="font-medium text-foreground">
                  {formatQuantidade(totalQuantidadeFiltrada)}
                </span>
              </span>
            </>
          }
        />
      </div>

      {/* Modal */}
      <EntradaModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setEditingEntrada(null);
        }}
        onSave={handleSave}
        editingEntrada={editingEntrada}
        readOnly={false}
        clientes={clientes}
        produtos={produtos}
        transbordos={transbordos}
        estoque={estoque}
      />

      {/* View Dialog */}
      <ComunicacaoRecebimentoDialog
        open={viewOpen}
        onClose={handleDialogClose}
        entrada={viewEntrada}
        entradaId={viewEntrada ? idMap[viewEntrada.id] || "-" : "-"}
        destinosInformados={viewDestinos}
        controleLotes={viewControleLotes}
        produtos={produtos}
        transbordos={transbordos}
        estoque={estoque}
        vasilhames={vasilhames}
      />

      <EntradaEtiquetaDialog
        open={!!labelEntrada}
        onOpenChange={(open) => {
          if (!open) setLabelEntrada(null);
        }}
        entrada={labelEntrada}
        entradaCodigo={labelEntrada ? idMap[labelEntrada.id] || "" : ""}
      />

      <AlertDialog
        open={!!editBlockMessage}
        onOpenChange={(open) => !open && setEditBlockMessage("")}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Edição bloqueada</AlertDialogTitle>
            <AlertDialogDescription>{editBlockMessage}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogAction onClick={() => setEditBlockMessage("")}>
              Entendi
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Confirmation */}
      <AlertDialog open={!!deleteId} onOpenChange={(v) => !v && setDeleteId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirmar exclusão</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir esta entrada? O estoque associado será
              removido e os transbordos que consumiram esse lote — inclusive o volume
              lançado em tankas — serão desfeitos. Esta ação não pode ser desfeita.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              disabled={submitBusy}
              className="bg-red-600 hover:bg-red-700"
            >
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}