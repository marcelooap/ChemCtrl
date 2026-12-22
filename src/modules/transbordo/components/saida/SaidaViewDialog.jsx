import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { useInternalAuth as useAuth } from "@/lib/InternalAuthContext";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { SelectDot } from "@shared/components/ui/SelectDot";
import { useToast } from "@shared/components/ui/use-toast";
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
import { entities } from "@transbordo/services/entities";
import {
  AlertTriangle,
  Check,
  ClipboardList,
  Download,
  Files,
  FileText,
  Loader2,
  Pencil,
  Printer,
  Undo2,
} from "lucide-react";
import { formatMass, formatVolume } from "@transbordo/lib/format";
import {
  alignSaidaItemVolumeToVasilhame,
  healSaidaVolumesFromVasilhames,
  refreshSaidaItemMassaFromVasilhame,
  resolveVasilhameLoteDatas,
} from "@transbordo/lib/vasilhameComposicao";
import { isValidadeIndeterminada } from "@transbordo/lib/entradaForm";
import { getSignedFileUrl } from "@industrializacao/api/storage";
import {
  formatQtdEmbalagens,
  loadConvencionalLabelContext,
  printSaidaAgendamento,
} from "@transbordo/lib/printSaidaAgendamento";
import { applySaidaItemDevalidacao } from "@transbordo/lib/saidaFiscal";
import {
  TIPO_EMBALADO,
  TIPO_CONVENCIONAL,
  TIPO_IND_VASILHAME,
  TIPO_IND_RETORNO_MP,
  tipoItemLabel,
  isSaidaItemEmbalagemUnitaria,
  formatSaidaItemLote,
  formatSaidaItemEmbalagem,
  resolveItemOrigem,
  isSaidaValidadaNoModulo,
  isSaidaCancelada,
  isItemValidadoParaExibicao,
  itemFoiBaixado,
  itemTemFlagValidadoOrfao,
  saidaTemItemPendenteNoModulo,
  isTanqueVazioItem,
  descricaoCarregamentoGenerico,
  isItemSaidaVazio,
  calcSaidaQuantidadeTotal,
  aggregateUnitarioSaidaItens,
  isSaidaModuloPainel,
} from "@transbordo/lib/saidaOrigem";
import { resolveVasilhameDaSaida } from "@transbordo/lib/vasilhameSaidaLink";
import { containerAsVolumeSource } from "@transbordo/lib/containerVolumeSource";
import {
  formatWmsNokAlertMessage,
  listSaidaItemWmsNokOrigins,
  listSaidaWmsNokOrigins,
} from "@transbordo/lib/saidaStatusWms";
import {
  checklistItemsFromBooking,
  findChecklistItemForSaidaLinha,
  isChecklistItemRealizado,
} from "@painel/lib/carregamentoChecklistConfig";
import {
  formatJustificativaAtrasoMotivo,
  formatJustificativaAtrasoResponsavel,
  getAgendamentoChecklistRespostas,
  getAgendamentoPontualidade,
} from "@painel/lib/agendamentosCarregamento";
import SaidaChecklistItemViewDialog from "@painel/components/logistica/SaidaChecklistItemViewDialog";
import PrintContainerLabelDialog from "@industrializacao/components/vasilhames/PrintContainerLabelDialog";
import { loadIndContainerLabelContext } from "@transbordo/lib/saidaIndEtiqueta";
import { loadContainerLoteDatasMap } from "@industrializacao/lib/containerLoteDatas";
import { base44 } from "@industrializacao/api/base44Client";

const formatDate = (d) => {
  if (!d) return "—";
  const date = new Date(d + "T00:00:00");
  return date.toLocaleDateString("pt-BR");
};

const formatDateTime = (d) => {
  if (!d) return "—";
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("pt-BR");
};

function InfoItem({ label, value }) {
  return (
    <div className="space-y-0.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-sm font-medium text-foreground">{value || "—"}</p>
    </div>
  );
}

function formatQtdItem(n, unidade) {
  const u = String(unidade || "kg").toLowerCase().trim();
  const isVol = u === "l" || u === "lt" || u === "litro" || u === "litros";
  return `${isVol ? formatVolume(n) : formatMass(n)} ${unidade || "kg"}`;
}

function qtdSolicitada(item) {
  if (isTanqueVazioItem(item)) return "—";
  if (item.tipo === TIPO_CONVENCIONAL || item.tipo === TIPO_IND_VASILHAME) {
    return `${formatVolume(item.volume_solicitado)} L`;
  }
  return formatQtdItem(item.quantidade_solicitada, item.unidade);
}

function qtdFinalEstoque(item) {
  if (isTanqueVazioItem(item)) return "—";
  if (item.tipo === TIPO_EMBALADO || item.tipo === TIPO_IND_RETORNO_MP) {
    return formatQtdItem(item.estoque_final, item.unidade);
  }
  if (item.tipo === TIPO_CONVENCIONAL || item.tipo === TIPO_IND_VASILHAME) {
    return `${formatVolume(item.saldo_final)} L`;
  }
  return "—";
}

function isItemVasilhameTipo(item) {
  const tipo = String(item?.tipo || "");
  return (
    tipo === TIPO_CONVENCIONAL ||
    tipo === TIPO_IND_VASILHAME ||
    tipo === "Vasilhame"
  );
}

function findEstoqueForItem(item, estoqueById) {
  if (!item || !estoqueById?.size) return null;
  for (const id of [item.entrada_id, item.stock_id, item.estoque_id]) {
    if (!id) continue;
    const row = estoqueById.get(String(id));
    if (row) return row;
  }
  return null;
}

/** Validade do item da saída (vasilhame/container/estoque). */
function formatItemValidade(
  item,
  { embalagemSource = null, estoqueById = null, transbordos = [] } = {}
) {
  if (isTanqueVazioItem(item)) return "—";

  const estoque = findEstoqueForItem(item, estoqueById);
  const sources = [item, embalagemSource, estoque].filter(Boolean);
  if (sources.some((s) => isValidadeIndeterminada(s))) return "Indeterminado";

  const isTransbordoVasilhame =
    item?.tipo === TIPO_CONVENCIONAL ||
    Array.isArray(embalagemSource?.composicao);

  if (isTransbordoVasilhame && embalagemSource) {
    const datas = resolveVasilhameLoteDatas(embalagemSource, estoqueById, {
      transbordos,
    });
    if (datas.data_validade) return formatDate(datas.data_validade);
  }

  const raw =
    embalagemSource?.data_validade ||
    item?.data_validade ||
    estoque?.data_validade ||
    null;
  return raw ? formatDate(raw) : "—";
}

/** Lacres só para vasilhame; demais tipos mostram "-". */
function formatItemLacres(item, embalagemSource = null) {
  if (!isItemVasilhameTipo(item) || isTanqueVazioItem(item)) return "-";
  const lacres = String(
    embalagemSource?.lacres ||
      embalagemSource?.seals ||
      item?.lacres ||
      item?.seals ||
      ""
  ).trim();
  return lacres || "-";
}

function tipoBadgeClass(item, vasilhame = null) {
  if (isTanqueVazioItem(item)) return "bg-sky-100 text-sky-800";
  // Unitário (IBC etc.) exibe como Embalado, mesmo com origem vasilhame.
  if (
    item?.tipo === TIPO_EMBALADO ||
    isSaidaItemEmbalagemUnitaria(item, vasilhame)
  ) {
    return "bg-blue-100 text-blue-700";
  }
  const tipo = item?.tipo ?? item;
  if (tipo === TIPO_IND_VASILHAME) return "bg-violet-100 text-violet-700";
  if (tipo === TIPO_IND_RETORNO_MP) return "bg-yellow-100 text-yellow-800";
  return "bg-amber-100 text-amber-700";
}

function quantidadeItens(items) {
  return calcSaidaQuantidadeTotal(items);
}

function checklistItemsProntos(checklistItems, saida, itens) {
  const seen = new Set();
  const ready = [];
  (itens || []).forEach((linha, index) => {
    const item = findChecklistItemForSaidaLinha(checklistItems, saida, linha, index);
    if (!isChecklistItemRealizado(item)) return;
    const key = item.item_key || `${item.saida_id}:${item.item_index ?? index}`;
    if (seen.has(key)) return;
    seen.add(key);
    ready.push(item);
  });
  return ready;
}

async function signedChecklistFotos(item) {
  const urls = [];
  for (const path of item?.fotos || []) {
    try {
      const signed = await getSignedFileUrl(path);
      urls.push(signed || path);
    } catch {
      urls.push(path);
    }
  }
  return urls;
}

function formatCarregamentoQuando(agendamento) {
  const hora = String(agendamento?.hora_carregamento || "").trim();
  const raw = agendamento?.data_carregamento
    ? String(agendamento.data_carregamento).slice(0, 10)
    : "";
  const data = raw ? formatDate(raw) : "";
  return [hora, data !== "—" ? data : ""].filter(Boolean).join(" · ");
}

function SaidaAgendamentoResumo({ agendamento, t }) {
  if (!agendamento) return null;
  const transportadora = String(agendamento.transportadora || "").trim();
  const motorista = String(agendamento.motorista || "").trim();
  const placa = String(agendamento.placa || "").trim();
  const hasTransporte = Boolean(transportadora || motorista || placa);
  const carregado = agendamento.status === "concluido";
  if (!hasTransporte && !carregado) return null;

  const responsavel = String(
    agendamento.operador_conclusao_nome || agendamento.usuario_nome || ""
  ).trim();
  const pontualidade = getAgendamentoPontualidade(agendamento);
  const showJustificativa = pontualidade === "fora";
  const justificativaResponsavel = formatJustificativaAtrasoResponsavel(
    agendamento.justificativa_atraso_responsavel,
    t
  );
  const justificativaMotivo = formatJustificativaAtrasoMotivo(
    agendamento.justificativa_atraso_motivo,
    t
  );

  return (
    <div className="rounded-lg border border-border bg-muted/20 px-4 py-3 space-y-3">
      {hasTransporte ? (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t("painel.logistica.carregamentos.saidaTransporteTitle")}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <InfoItem
              label={t("painel.comercial.agendamentos.transporte.transportadora")}
              value={transportadora}
            />
            <InfoItem
              label={t("painel.comercial.agendamentos.transporte.motorista")}
              value={motorista}
            />
            <InfoItem
              label={t("painel.comercial.agendamentos.transporte.placa")}
              value={placa}
            />
          </div>
        </div>
      ) : null}
      {carregado ? (
        <div className="space-y-2">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t("painel.logistica.carregamentos.saidaCarregamentoTitle")}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
            <InfoItem
              label={t("painel.logistica.carregamentos.saidaCarregamentoResponsavel")}
              value={responsavel}
            />
            <InfoItem
              label={t("painel.logistica.carregamentos.saidaCarregamentoHorario")}
              value={formatCarregamentoQuando(agendamento)}
            />
          </div>
        </div>
      ) : null}
      {showJustificativa ? (
        <div className="space-y-2 border-t border-border/60 pt-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t("painel.logistica.carregamentos.saidaJustificativaTitle")}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <InfoItem
              label={t("painel.comercial.agendamentos.justificativa.responsavelLabel")}
              value={justificativaResponsavel}
            />
            <InfoItem
              label={t("painel.comercial.agendamentos.justificativa.motivoLabel")}
              value={justificativaMotivo}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Vasilhame do Transbordo ou container da Industrialização ligado à linha. */
function resolveEmbalagemSource(item, vasilhames, containersById) {
  const vasilhame = resolveVasilhameDaSaida(item, vasilhames);
  if (vasilhame) return vasilhame;
  if (!item?.container_id) return null;
  const container = containersById.get(String(item.container_id)) || null;
  return containerAsVolumeSource(container);
}

export default function SaidaViewDialog({
  open,
  onClose,
  saida,
  vasilhames = [],
  transbordos = [],
  entradas = [],
  variant = "default",
  showRelatorioFiscal = true,
  showRelatorioSaida = true,
  highlightModule = null,
  checklistItems = null,
  showChecklistColumn = false,
  /** Solicitações de Saída: Validade + Lacre no lugar de Qtd. Final Estoque. */
  showValidadeLacreColumns = false,
  /** Transbordo/Industrialização: banner + fundo amarelo WMS NOK. Painel Solicitações: só ícone. */
  showWmsNokHighlight = true,
  showPrintEtiqueta = true,
  agendamento = null,
  onSaidaChange,
  /** Admin: editar data/hora/responsável/justificativa do carregamento concluído. */
  canEditCarregamento = false,
  onEditCarregamento,
}) {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();
  const { user } = useAuth();
  const [checklistItemView, setChecklistItemView] = useState(null);
  const [selected, setSelected] = useState(() => new Set());
  const [, setMarkedLocal] = useState(() => new Set());
  const [printing, setPrinting] = useState(false);
  const [labelDialog, setLabelDialog] = useState(null);
  const [labelLoadingIndex, setLabelLoadingIndex] = useState(null);
  const [checklistDownloadingIndex, setChecklistDownloadingIndex] = useState(null);
  const [unifyingChecklists, setUnifyingChecklists] = useState(false);
  const [containersById, setContainersById] = useState(() => new Map());
  const [stocksById, setStocksById] = useState(() => new Map());
  const [devalidarItem, setDevalidarItem] = useState(null);
  const [devalidando, setDevalidando] = useState(false);
  const [loadedChecklistItems, setLoadedChecklistItems] = useState(null);
  const [checklistStatusLoading, setChecklistStatusLoading] = useState(false);

  useEffect(() => {
    setSelected(new Set());
    setMarkedLocal(new Set());
    setPrinting(false);
    setLabelDialog(null);
    setLabelLoadingIndex(null);
    setChecklistDownloadingIndex(null);
    setUnifyingChecklists(false);
    setDevalidarItem(null);
    setDevalidando(false);
    setLoadedChecklistItems(null);
    setChecklistStatusLoading(false);
  }, [open, saida?.id]);

  // A listagem de agendamentos omite checklist_respostas (JSONB pesado).
  // Sem hidratar ao abrir, a coluna Checklist fica "Aguardando" mesmo após a conferência.
  useEffect(() => {
    if (!open || !showChecklistColumn || !saida?.id) return undefined;

    const passedItems = Array.isArray(checklistItems) ? checklistItems : [];
    if (passedItems.length > 0) {
      setLoadedChecklistItems(passedItems);
      setChecklistStatusLoading(false);
      return undefined;
    }

    if (!agendamento?.id) {
      setLoadedChecklistItems([]);
      setChecklistStatusLoading(false);
      return undefined;
    }

    if (agendamento.checklist_respostas !== undefined) {
      setLoadedChecklistItems(
        checklistItemsFromBooking(agendamento, saida.id, { vasilhames })
      );
      setChecklistStatusLoading(false);
      return undefined;
    }

    let cancelled = false;
    setChecklistStatusLoading(true);
    getAgendamentoChecklistRespostas(agendamento.id)
      .then((checklistRespostas) => {
        if (cancelled) return;
        setLoadedChecklistItems(
          checklistItemsFromBooking(
            { ...agendamento, checklist_respostas: checklistRespostas },
            saida.id,
            { vasilhames }
          )
        );
      })
      .catch((err) => {
        console.error(
          "[SaidaViewDialog] Falha ao carregar checklist da saída:",
          err
        );
        if (!cancelled) setLoadedChecklistItems([]);
      })
      .finally(() => {
        if (!cancelled) setChecklistStatusLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // Identidade de agendamento/checklistItems/vasilhames muda a cada render da listagem.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- ids + respostas
  }, [
    open,
    showChecklistColumn,
    saida?.id,
    agendamento?.id,
    agendamento?.checklist_respostas,
    Array.isArray(checklistItems) ? checklistItems.length : 0,
  ]);

  // Persiste volume do tanque nas saídas abertas (ex.: 4.648 → 5.000 L),
  // incluindo containers da Industrialização já carregados no diálogo.
  useEffect(() => {
    if (!open || !saida?.id) return undefined;
    let cancelled = false;
    (async () => {
      try {
        const containers = [...containersById.values()];
        const healed = await healSaidaVolumesFromVasilhames({
          saidas: [saida],
          vasilhames,
          containers,
          transbordos,
          entitiesApi: entities,
        });
        if (cancelled) return;
        if (!(healed.updates || []).length) return;
        const next = (healed.saidas || [])[0];
        if (next) onSaidaChange?.(next);
      } catch (err) {
        console.error(
          "[Transbordo] Falha ao alinhar volume da saída no diálogo:",
          err
        );
      }
    })();
    return () => {
      cancelled = true;
    };
    // Heal ao abrir e quando os containers da Ind. chegarem (volume atualizado).
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open/id/containers
  }, [open, saida?.id, containersById]);

  useEffect(() => {
    if (!open || !saida) {
      setContainersById(new Map());
      return undefined;
    }

    const ids = [
      ...new Set(
        (saida.itens || [])
          .map((item) => item?.container_id)
          .filter(Boolean)
          .map(String)
      ),
    ];
    if (ids.length === 0) {
      setContainersById(new Map());
      return undefined;
    }

    let cancelled = false;
    (async () => {
      const containerApi = base44.entities.Container;
      const rows =
        typeof containerApi?.getByIds === "function"
          ? await containerApi.getByIds(ids).catch(() => [])
          : await Promise.all(
              ids.map((id) => containerApi.get(id).catch(() => null))
            );
      if (cancelled) return;

      const next = new Map();
      rows.forEach((row) => {
        if (row?.id) next.set(String(row.id), row);
      });

      // Industrialização: validade/fabricação não ficam no container — mesmas
      // regras da tela de Vasilhames / etiqueta (produção + CQ/receita).
      if (showValidadeLacreColumns) {
        try {
          const loteDatas = await loadContainerLoteDatasMap(ids);
          if (cancelled) return;
          loteDatas.forEach((datas, id) => {
            const row = next.get(String(id));
            if (row) {
              next.set(String(id), {
                ...row,
                data_fabricacao:
                  datas?.data_fabricacao || row.data_fabricacao || null,
                data_validade:
                  datas?.data_validade || row.data_validade || null,
              });
              return;
            }
            if (datas) next.set(String(id), datas);
          });
        } catch (err) {
          console.error(
            "[SaidaViewDialog] Falha ao resolver validade dos containers:",
            err
          );
        }
      }

      if (!cancelled) setContainersById(next);
    })();

    return () => {
      cancelled = true;
    };
  }, [open, saida, showValidadeLacreColumns]);

  // Entrada de MP: peso líquido (packaging_capacity) e tipo de embalagem.
  useEffect(() => {
    if (!open || !saida) {
      setStocksById(new Map());
      return undefined;
    }

    const ids = [
      ...new Set(
        (saida.itens || [])
          .filter((item) => {
            if (item?.tipo !== TIPO_IND_RETORNO_MP || !item?.stock_id) {
              return false;
            }
            const hasPeso = Number(item.peso_liquido_embalagem) > 0;
            const hasTipo = Boolean(
              String(item.tipo_embalagem || item.packaging_type || "").trim()
            );
            return !hasPeso || !hasTipo;
          })
          .map((item) => String(item.stock_id))
      ),
    ];
    if (ids.length === 0) {
      setStocksById(new Map());
      return undefined;
    }

    let cancelled = false;
    (async () => {
      const stockApi = base44.entities.RawMaterialStock;
      const rows =
        typeof stockApi?.getByIds === "function"
          ? await stockApi.getByIds(ids).catch(() => [])
          : await Promise.all(
              ids.map((id) => stockApi.get(id).catch(() => null))
            );
      if (cancelled) return;
      const next = new Map();
      rows.forEach((row) => {
        if (row?.id) next.set(String(row.id), row);
      });
      setStocksById(next);
    })();

    return () => {
      cancelled = true;
    };
  }, [open, saida]);

  const displayItens = useMemo(() => {
    if (!saida) return [];
    const aligned = (saida.itens || []).map((item) => {
      const vasilhame = resolveEmbalagemSource(
        item,
        vasilhames,
        containersById
      );
      const alignedVol = alignSaidaItemVolumeToVasilhame(
        item,
        vasilhame,
        transbordos
      );
      return refreshSaidaItemMassaFromVasilhame(
        alignedVol,
        vasilhame,
        transbordos
      );
    });
    // Agendamento (comercial/logística): unifica linhas do mesmo produto/lote.
    if (variant === "agendamento") {
      return aggregateUnitarioSaidaItens(aligned, {
        vasilhames,
        containersById,
      });
    }
    return aligned;
  }, [saida, vasilhames, containersById, transbordos, variant]);

  const displayQuantidadeTotal = useMemo(
    () => calcSaidaQuantidadeTotal(displayItens),
    [displayItens]
  );

  const wmsCtx = useMemo(
    () => ({
      vasilhames,
      transbordos,
      estoque: entradas,
    }),
    [vasilhames, transbordos, entradas]
  );

  const estoqueById = useMemo(() => {
    const map = new Map();
    (entradas || []).forEach((row) => {
      if (row?.id) map.set(String(row.id), row);
    });
    return map;
  }, [entradas]);

  // Agendamentos (comercial/logística): não exibe alerta/destaque WMS NOK no modal.
  // Painel Solicitações (showWmsNokHighlight=false): só o ícone ao lado do item.
  const wmsNokOrigins = useMemo(() => {
    if (!showWmsNokHighlight || variant === "agendamento") return [];
    return listSaidaWmsNokOrigins({ itens: displayItens }, wmsCtx);
  }, [displayItens, wmsCtx, variant, showWmsNokHighlight]);
  const hasWmsNok = wmsNokOrigins.length > 0;
  const wmsAlertMessage = formatWmsNokAlertMessage(wmsNokOrigins);

  if (!saida) return null;

  const isAgendamento = variant === "agendamento";
  const resolvedChecklistItems =
    loadedChecklistItems ?? (Array.isArray(checklistItems) ? checklistItems : []);
  const hasChecklist = resolvedChecklistItems.length > 0;
  const itens = displayItens;
  const checklistProntos = checklistItemsProntos(
    resolvedChecklistItems,
    saida,
    itens
  );
  const itemPertenceAoModulo = (item) =>
    !highlightModule || resolveItemOrigem(item) === highlightModule;
  const selectableIndexes = itens
    .map((item, index) =>
      itemPertenceAoModulo(item) && !isItemSaidaVazio(item) ? index : -1
    )
    .filter((index) => index >= 0);
  const selectableSet = new Set(selectableIndexes);
  const cancelada = isSaidaCancelada(saida);
  const canSelectFiscal = showRelatorioFiscal && !isAgendamento && !cancelada;
  const canDevalidarItem =
    canSelectFiscal && Boolean(highlightModule || !isAgendamento);
  const useValidadeLacre = showValidadeLacreColumns && !isAgendamento;
  const colCount =
    (isAgendamento ? 8 : useValidadeLacre ? 8 : 7) +
    (canSelectFiscal ? 1 : 0) +
    (canDevalidarItem ? 2 : 0) +
    (showChecklistColumn ? 1 : 0);
  const allSelected =
    selectableIndexes.length > 0 &&
    selectableIndexes.every((index) => selected.has(index));
  const someSelected =
    selectableIndexes.some((index) => selected.has(index)) && !allSelected;
  const statusLabel = cancelada
    ? "Cancelado"
    : highlightModule
      ? saidaTemItemPendenteNoModulo(saida, highlightModule)
        ? "Pendente"
        : isSaidaValidadaNoModulo(saida, highlightModule)
          ? "Validado"
          : "Pendente"
      : (saida.itens || []).some((item) => item?.validado === false)
        ? "Pendente"
        : saida.status === "enviado_fiscal" || saida.enviado_ao_fiscal
          ? "Validado"
          : "Pendente";
  const showRelatorio = isAgendamento ? showRelatorioSaida : showRelatorioFiscal;

  const toggleItem = (index) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const toggleAll = () => {
    setSelected((prev) =>
      selectableIndexes.length > 0 &&
      selectableIndexes.every((index) => prev.has(index))
        ? new Set()
        : new Set(selectableIndexes)
    );
  };

  const itemJaValidado = (item) => isItemValidadoParaExibicao(item, saida);
  const itemPodeDesvalidar = (item) =>
    itemFoiBaixado(item, saida) || itemTemFlagValidadoOrfao(item);
  const itemStatusAtual = (item) =>
    itemFoiBaixado(item, saida) ? "Validado" : "Pendente";

  const handleConfirmDevalidarItem = async () => {
    if (!devalidarItem || !saida?.id || devalidando) return;
    setDevalidando(true);
    try {
      const updated = await applySaidaItemDevalidacao(saida, devalidarItem, {
        userNome: user?.nome || user?.full_name || "",
        estoque: entradas,
        vasilhames,
        transbordos,
        moduleScope: isSaidaModuloPainel(saida)
          ? highlightModule || resolveItemOrigem(devalidarItem)
          : "all",
      });
      onSaidaChange?.(updated);
      setDevalidarItem(null);
      toast({
        title: "Item desvalidado",
        description:
          "O status atual do item voltou para Pendente. O histórico de validação foi preservado.",
      });
    } catch (err) {
      toast({
        title: "Não foi possível desvalidar o item",
        description: err?.message || "Tente novamente.",
        variant: "destructive",
      });
    } finally {
      setDevalidando(false);
    }
  };

  const handlePrintRelatorio = async () => {
    if (isAgendamento) {
      setPrinting(true);
      try {
        await printSaidaAgendamento(
          { ...saida, itens, quantidade_total: displayQuantidadeTotal },
          {
            t,
            vasilhames,
            entradas,
            transbordos,
            agendamento,
            containersById,
          }
        );
      } finally {
        setPrinting(false);
      }
      return;
    }

    const indexes =
      selected.size > 0
        ? [...selected]
            .filter((index) => selectableSet.has(index))
            .sort((a, b) => a - b)
        : selectableIndexes;
    if (indexes.length === 0) return;
    const picked = indexes.map((index) => itens[index]).filter(Boolean);
    const reportSaida = {
      ...saida,
      itens: picked,
      quantidade_total: quantidadeItens(picked),
    };

    try {
      const { generateRelatorioFiscalSaidaPDF } = await import("@transbordo/lib/pdfFiscal");
      generateRelatorioFiscalSaidaPDF(reportSaida, {
        vasilhames,
        entradas,
        responsavel: user?.nome || user?.full_name || "",
      });
    } catch (err) {
      toast({
        title: "Erro ao gerar relatório fiscal",
        description: err?.message || "Tente novamente.",
        variant: "destructive",
      });
      return;
    }

    if (!saida.id || indexes.length === 0) return;

    const now = new Date().toISOString();
    const mark = new Set(indexes);
    const nextItens = itens.map((item, index) =>
      mark.has(index)
        ? {
            ...item,
            relatorio_fiscal_gerado: true,
            relatorio_fiscal_gerado_em: now,
          }
        : item
    );

    setPrinting(true);
    try {
      const saved = await entities.saidas.update(saida.id, { itens: nextItens });
      const nextSaida = saved?.itens ? saved : { ...saida, itens: nextItens };
      setMarkedLocal((prev) => {
        const next = new Set(prev);
        indexes.forEach((index) => next.add(index));
        return next;
      });
      setSelected(new Set());
      onSaidaChange?.(nextSaida);
    } catch (err) {
      toast({
        title: "Relatório gerado",
        description:
          err?.message ||
          "Não foi possível registrar quais itens já tiveram relatório.",
        variant: "destructive",
      });
    } finally {
      setPrinting(false);
    }
  };

  const handleDownloadChecklist = async (item, index) => {
    if (!item || checklistDownloadingIndex != null || unifyingChecklists) return;
    setChecklistDownloadingIndex(index);
    try {
      const { generateChecklistItemPDF } = await import("@painel/lib/pdfChecklistItem");
      await generateChecklistItemPDF({
        item,
        saida,
        fotoUrls: await signedChecklistFotos(item),
        t,
        language: i18n.language,
      });
    } catch (err) {
      toast({
        title: t("painel.logistica.carregamentos.checklistPrintError"),
        description: err?.message,
        variant: "destructive",
      });
    } finally {
      setChecklistDownloadingIndex(null);
    }
  };

  const handleUnifyChecklists = async () => {
    if (unifyingChecklists || checklistDownloadingIndex != null || checklistProntos.length === 0) {
      return;
    }
    setUnifyingChecklists(true);
    try {
      const { generateChecklistCargaPDF } = await import("@painel/lib/pdfChecklistItem");
      await generateChecklistCargaPDF({
        items: checklistProntos,
        saida,
        t,
        language: i18n.language,
        resolveFotoUrls: signedChecklistFotos,
      });
    } catch (err) {
      toast({
        title: t("painel.logistica.carregamentos.checklistPrintError"),
        description: err?.message,
        variant: "destructive",
      });
    } finally {
      setUnifyingChecklists(false);
    }
  };

  const handlePrintEtiqueta = async (item, index) => {
    // Mesmo modal da tela de Vasilhames (prévia, volume editável, cópias).
    setLabelLoadingIndex(index);
    try {
      if (item.tipo === TIPO_IND_VASILHAME) {
        const ctx = await loadIndContainerLabelContext(item.container_id);
        setLabelDialog({
          contexto: "industrializacao",
          container: ctx.container,
          productions: ctx.productions,
          recipes: ctx.recipes,
        });
        return;
      }

      setLabelDialog(
        await loadConvencionalLabelContext(item, saida, vasilhames)
      );
    } catch (err) {
      toast({
        title: t("painel.comercial.agendamentos.printLabel"),
        description:
          err?.message || t("painel.comercial.agendamentos.printBlocked"),
        variant: "destructive",
      });
    } finally {
      setLabelLoadingIndex(null);
    }
  };

  return (
    <>
    <Dialog
      open={open}
      onOpenChange={(v) => {
        if (!v) {
          setChecklistItemView(null);
          onClose();
        }
      }}
    >
      <DialogContent
        className={`max-h-[90vh] overflow-y-auto gap-4 w-[min(96vw,90rem)] max-w-[min(96vw,90rem)] ${
          useValidadeLacre ? "overflow-x-auto" : "overflow-x-hidden"
        }`}
      >
        <DialogHeader>
          <DialogTitle>
            Saída {saida.codigo || ""}
          </DialogTitle>
        </DialogHeader>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <InfoItem label="Cliente" value={saida.cliente_nome} />
          <InfoItem label="Destino" value={saida.destino} />
          <InfoItem label="Pedido Cliente" value={saida.pedido_cliente} />
          <InfoItem label="Data da Solicitação" value={formatDate(saida.data_solicitacao)} />
          <InfoItem label="Data Programada" value={formatDate(saida.data_programada)} />
          <InfoItem label="Validação" value={statusLabel} />
        </div>

        {saida.observacoes ? (
          <div className="space-y-0.5">
            <p className="text-xs text-muted-foreground">Observações</p>
            <p className="text-sm text-foreground">{saida.observacoes}</p>
          </div>
        ) : null}

        {hasWmsNok ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50/60 dark:bg-amber-950/30 dark:border-amber-900 px-3 py-2.5 flex items-start gap-2">
            <AlertTriangle
              className="h-3.5 w-3.5 text-amber-600 shrink-0 mt-0.5"
              aria-hidden
            />
            <p className="text-xs text-amber-800 dark:text-amber-200">
              {wmsAlertMessage}
            </p>
          </div>
        ) : null}

        <div
          className={`rounded-lg border border-border ${
            useValidadeLacre ? "overflow-x-auto" : ""
          }`}
        >
          <table
            className={`text-sm border-collapse ${
              useValidadeLacre ? "w-max min-w-full table-auto" : "w-full"
            }`}
          >
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b border-border bg-muted/40 uppercase">
                {canSelectFiscal ? (
                  <th className="pl-2 pr-1 py-2.5 w-9">
                    <SelectDot
                      checked={allSelected}
                      indeterminate={someSelected}
                      onClick={toggleAll}
                      label={
                        allSelected
                          ? "Desmarcar todos os itens"
                          : "Selecionar todos os itens"
                      }
                    />
                  </th>
                ) : null}
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">Item</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">Produto</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">Tipo</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">Lote</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">Embalagem</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">Qtd. Solicitada</th>
                <th className="px-2 py-2.5 font-medium whitespace-nowrap">
                  {isAgendamento
                    ? t("painel.comercial.agendamentos.qtdEmbalagens")
                    : useValidadeLacre
                      ? "Validade"
                      : "Qtd. Final Estoque"}
                </th>
                {useValidadeLacre ? (
                  <th className="px-2 py-2.5 font-medium whitespace-nowrap">Lacre</th>
                ) : null}
                {canDevalidarItem ? (
                  <>
                    <th className="px-2 py-2.5 font-medium text-center whitespace-nowrap">
                      Status
                    </th>
                    <th className="px-2 py-2.5 font-medium text-center whitespace-nowrap">
                      Desvalidar
                    </th>
                  </>
                ) : null}
                {isAgendamento ? <th className="px-2 py-2.5 w-10" /> : null}
                {showChecklistColumn ? (
                  <th className="px-2 py-2.5 font-medium text-center whitespace-nowrap">
                    {t("painel.logistica.carregamentos.checklistColumn")}
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {itens.length === 0 ? (
                <tr>
                  <td
                    colSpan={colCount}
                    className="px-3 py-6 text-center text-muted-foreground"
                  >
                    Nenhum produto nesta saída.
                  </td>
                </tr>
              ) : (
                itens.map((item, i) => {
                  const aguardandoInfo = isItemSaidaVazio(item);
                  const vasilhame = aguardandoInfo
                    ? null
                    : resolveEmbalagemSource(
                        item,
                        vasilhames,
                        containersById
                      );
                  const isForeignModule =
                    !aguardandoInfo &&
                    Boolean(highlightModule) &&
                    resolveItemOrigem(item) !== highlightModule;
                  const checklistItem =
                    !aguardandoInfo && (hasChecklist || showChecklistColumn)
                      ? findChecklistItemForSaidaLinha(
                          resolvedChecklistItems,
                          saida,
                          item,
                          i
                        )
                      : null;
                  const checklistPronto = isChecklistItemRealizado(checklistItem);
                  const wmsNokOriginsItem =
                    !isAgendamento && !aguardandoInfo
                      ? listSaidaItemWmsNokOrigins(item, wmsCtx)
                      : [];
                  const wmsNok = wmsNokOriginsItem.length > 0;
                  const wmsItemAlert = formatWmsNokAlertMessage(wmsNokOriginsItem);

                  if (aguardandoInfo) {
                    const awaitingCols =
                      colCount - (canSelectFiscal ? 1 : 0) - 1;
                    return (
                      <tr
                        key={i}
                        className={`border-b border-border last:border-0 ${
                          i % 2 === 1 ? "bg-muted/30" : ""
                        }`}
                      >
                        {canSelectFiscal ? (
                          <td className="pl-2 pr-1 py-2.5" />
                        ) : null}
                        <td className="px-2 py-2.5 font-medium whitespace-nowrap text-primary">
                          {String(i + 1).padStart(2, "0")}
                        </td>
                        <td
                          colSpan={Math.max(awaitingCols, 1)}
                          className="px-2 py-2.5 text-center text-sm text-muted-foreground"
                        >
                          {t("painel.comercial.agendamentos.awaitingInfo")}
                        </td>
                      </tr>
                    );
                  }

                  return (
                  <tr
                    key={i}
                    className={`border-b border-border last:border-0 ${
                      wmsNok && showWmsNokHighlight
                        ? "bg-amber-50/40 dark:bg-amber-950/20"
                        : i % 2 === 1
                          ? "bg-muted/30"
                          : ""
                    } ${isForeignModule ? "text-muted-foreground/80" : ""}`}
                  >
                    {canSelectFiscal ? (
                      <td className="pl-2 pr-1 py-2.5">
                        {isForeignModule ? null : (
                          <SelectDot
                            checked={selected.has(i)}
                            onClick={() => toggleItem(i)}
                            label={`Incluir ${item.produto_nome || "item"} no relatório fiscal`}
                          />
                        )}
                      </td>
                    ) : null}
                    <td className={`px-2 py-2.5 font-medium whitespace-nowrap ${
                      isForeignModule ? "text-muted-foreground" : "text-primary"
                    }`}>
                      <span className="inline-flex items-center gap-1.5">
                        <span>{String(i + 1).padStart(2, "0")}</span>
                        {wmsNok ? (
                          <AlertTriangle
                            className="h-3.5 w-3.5 text-amber-600 shrink-0"
                            title={wmsItemAlert}
                            aria-label={wmsItemAlert}
                          />
                        ) : null}
                      </span>
                    </td>
                    <td className={`px-2 py-2.5 whitespace-nowrap ${
                      isForeignModule ? "text-muted-foreground" : "text-foreground"
                    }`}>
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        {canSelectFiscal && itemJaValidado(item) ? (
                          <Check
                            className="w-3.5 h-3.5 shrink-0 text-emerald-600"
                            aria-label="Histórico: item já foi validado anteriormente"
                            title="Histórico: item já foi validado anteriormente"
                          />
                        ) : null}
                        <span className="whitespace-nowrap">
                          {isTanqueVazioItem(item)
                            ? descricaoCarregamentoGenerico(item) ||
                              "Carregamento genérico"
                            : item.produto_nome || "—"}
                        </span>
                      </span>
                    </td>
                    <td className="px-2 py-2.5 whitespace-nowrap">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-full text-xs font-medium ${tipoBadgeClass(item, vasilhame)} ${
                          isForeignModule ? "opacity-60" : ""
                        }`}
                      >
                        {tipoItemLabel(item, { vasilhame })}
                      </span>
                    </td>
                    <td className="px-2 py-2.5 text-muted-foreground whitespace-nowrap">
                      {formatSaidaItemLote(item, {
                        vasilhame,
                        preferVasilhame: true,
                      })}
                    </td>
                    <td className="px-2 py-2.5 text-muted-foreground whitespace-nowrap">
                      {formatSaidaItemEmbalagem(item, {
                        vasilhame,
                        stock: item?.stock_id
                          ? stocksById.get(String(item.stock_id)) || null
                          : null,
                      })}
                    </td>
                    <td className={`px-2 py-2.5 font-medium whitespace-nowrap ${
                      isForeignModule ? "text-muted-foreground" : "text-foreground"
                    }`}>
                      {qtdSolicitada(item)}
                    </td>
                    <td className={`px-2 py-2.5 font-medium whitespace-nowrap ${
                      isForeignModule ? "text-muted-foreground" : "text-foreground"
                    }`}>
                      {isAgendamento
                        ? formatQtdEmbalagens(item, {
                            stock: item?.stock_id
                              ? stocksById.get(String(item.stock_id)) || null
                              : null,
                          })
                        : useValidadeLacre
                          ? formatItemValidade(item, {
                              embalagemSource: vasilhame,
                              estoqueById,
                              transbordos,
                            })
                          : qtdFinalEstoque(item)}
                    </td>
                    {useValidadeLacre ? (
                      <td
                        className={`px-2 py-2.5 whitespace-nowrap ${
                          isForeignModule
                            ? "text-muted-foreground"
                            : "text-foreground"
                        }`}
                      >
                        {formatItemLacres(item, vasilhame)}
                      </td>
                    ) : null}
                    {canDevalidarItem ? (
                      <>
                        <td className="px-2 py-2.5 text-center whitespace-nowrap">
                          {isForeignModule ? (
                            <span className="text-muted-foreground">—</span>
                          ) : (
                            <span
                              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${
                                itemFoiBaixado(item, saida)
                                  ? "bg-green-50 text-green-700 border-green-300"
                                  : "bg-amber-50 text-amber-700 border-amber-300"
                              }`}
                            >
                              {itemStatusAtual(item)}
                            </span>
                          )}
                        </td>
                        <td className="px-2 py-2.5 text-center whitespace-nowrap">
                          {!isForeignModule && itemPodeDesvalidar(item) ? (
                            <button
                              type="button"
                              className="inline-flex items-center gap-1 px-1.5 py-1 rounded-md text-xs font-medium text-amber-800 hover:bg-amber-50 disabled:opacity-60"
                              title="Remover validação deste item"
                              aria-label={`Desvalidar ${item.produto_nome || "item"}`}
                              disabled={devalidando}
                              onClick={() => setDevalidarItem(item)}
                            >
                              <Undo2 className="w-3.5 h-3.5 shrink-0" />
                              Desvalidar
                            </button>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                      </>
                    ) : null}
                    {isAgendamento ? (
                      <td className="px-2 py-2.5 text-right">
                        <div className="inline-flex items-center justify-end gap-0.5">
                          {checklistItem ? (
                            <button
                              type="button"
                              className="p-1 rounded hover:bg-muted"
                              title={t("painel.logistica.carregamentos.viewChecklist")}
                              aria-label={t("painel.logistica.carregamentos.viewChecklist")}
                              onClick={() => setChecklistItemView(checklistItem)}
                            >
                              <ClipboardList className="w-3.5 h-3.5 text-muted-foreground" />
                            </button>
                          ) : null}
                          {showPrintEtiqueta &&
                          (item.tipo === TIPO_CONVENCIONAL ||
                            (item.tipo === TIPO_IND_VASILHAME && item.container_id)) ? (
                            <button
                              type="button"
                              className="p-1 rounded hover:bg-muted disabled:opacity-60"
                              title={t("painel.comercial.agendamentos.printLabel")}
                              aria-label={t("painel.comercial.agendamentos.printLabel")}
                              disabled={labelLoadingIndex === i}
                              onClick={() => handlePrintEtiqueta(item, i)}
                            >
                              {labelLoadingIndex === i ? (
                                <Loader2 className="w-3.5 h-3.5 text-muted-foreground animate-spin" />
                              ) : (
                                <Printer className="w-3.5 h-3.5 text-muted-foreground" />
                              )}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                    {showChecklistColumn ? (
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        {checklistStatusLoading ? (
                          <Loader2
                            className="mx-auto w-4 h-4 animate-spin text-muted-foreground"
                            aria-label={t("painel.logistica.carregamentos.checklistLoading")}
                          />
                        ) : checklistPronto ? (
                          <button
                            type="button"
                            className="inline-flex p-1 rounded-md text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-60"
                            title={t("painel.logistica.carregamentos.checklistDownload")}
                            aria-label={t("painel.logistica.carregamentos.checklistDownload")}
                            disabled={checklistDownloadingIndex != null || unifyingChecklists}
                            onClick={() => handleDownloadChecklist(checklistItem, i)}
                          >
                            {checklistDownloadingIndex === i ? (
                              <Loader2 className="w-4 h-4 animate-spin" />
                            ) : (
                              <Download className="w-4 h-4" />
                            )}
                          </button>
                        ) : (
                          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border bg-amber-50 text-amber-700 border-amber-300">
                            {t("painel.logistica.carregamentos.checklistAwaiting")}
                          </span>
                        )}
                      </td>
                    ) : null}
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between text-sm text-muted-foreground">
          <span>
            {String(itens.length).padStart(2, "0")}{" "}
            {itens.length === 1 ? "produto" : "produtos"}
          </span>
          <span>
            Qtd. total:{" "}
            <span className="font-medium text-foreground">
              {formatMass(displayQuantidadeTotal || saida.quantidade_total)} kg
            </span>
          </span>
        </div>

        <SaidaAgendamentoResumo agendamento={agendamento} t={t} />

        {cancelada ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/40 px-3 py-3 space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300">
              Cancelamento do carregamento
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <InfoItem
                label="Cancelado por"
                value={saida.cancelamento_usuario || "—"}
              />
              <InfoItem
                label="Data e horário"
                value={formatDateTime(saida.cancelamento_data)}
              />
            </div>
            <div className="space-y-0.5">
              <p className="text-xs text-muted-foreground">Justificativa</p>
              <p className="text-sm font-medium text-foreground whitespace-pre-wrap">
                {saida.cancelamento_justificativa || "—"}
              </p>
            </div>
          </div>
        ) : null}

        {canSelectFiscal ? (
          <p className="text-xs text-muted-foreground -mt-1">
            {selected.size > 0
              ? `${selected.size} ${
                  selected.size === 1 ? "item selecionado" : "itens selecionados"
                }. O relatório sai só com eles.`
              : highlightModule
                ? "Sem seleção, o relatório inclui os itens deste módulo."
                : "Sem seleção, o relatório inclui todos os itens."}
          </p>
        ) : null}

        <DialogFooter className="sm:justify-between sm:items-end gap-3">
          <div className="mr-auto text-left space-y-0.5 min-w-0">
            <p className="text-xs text-muted-foreground">
              Responsável pelo registro
            </p>
            <p className="text-sm font-medium text-foreground truncate">
              {saida.usuario_criador || saida.usuario_responsavel || "—"}
            </p>
            <p className="text-xs text-muted-foreground">
              Inclusão:{" "}
              <span className="font-medium text-foreground">
                {formatDateTime(saida.created_at || saida.created_date)}
              </span>
            </p>
          </div>
          <div className="flex flex-col-reverse sm:flex-row gap-2 sm:space-x-2 shrink-0">
            {canEditCarregamento && agendamento?.status === "concluido" ? (
              <Button
                type="button"
                variant="outline"
                className="gap-2"
                onClick={() => onEditCarregamento?.(agendamento)}
              >
                <Pencil className="w-4 h-4" />
                {t("buttons.edit")}
              </Button>
            ) : null}
            {checklistProntos.length > 0 ? (
              <Button
                type="button"
                className="gap-2"
                disabled={unifyingChecklists || checklistDownloadingIndex != null}
                title={t("painel.logistica.carregamentos.checklistUnifyHint")}
                onClick={handleUnifyChecklists}
              >
                {unifyingChecklists ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Files className="w-4 h-4" />
                )}
                {t("painel.logistica.carregamentos.checklistUnify")}
              </Button>
            ) : null}
            {showRelatorio ? (
              <Button
                type="button"
                variant="outline"
                className="gap-2"
                disabled={
                  printing || (!isAgendamento && selectableIndexes.length === 0)
                }
                onClick={handlePrintRelatorio}
              >
                <FileText className="w-4 h-4" />
                {isAgendamento
                  ? t("painel.comercial.agendamentos.relatorioSaida")
                  : selected.size > 0
                    ? `Relatório Fiscal (${selected.size})`
                    : "Relatório Fiscal"}
              </Button>
            ) : null}
            <Button variant="outline" onClick={onClose}>
              Fechar
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <SaidaChecklistItemViewDialog
      open={!!checklistItemView}
      item={checklistItemView}
      saida={saida}
      onClose={() => setChecklistItemView(null)}
    />

    <PrintContainerLabelDialog
      key={labelDialog?.container?.id || "closed"}
      open={!!labelDialog}
      onOpenChange={(v) => {
        if (!v) setLabelDialog(null);
      }}
      container={labelDialog?.container || null}
      productions={labelDialog?.productions}
      recipes={labelDialog?.recipes}
      initialVolume={labelDialog?.initialVolume}
      density={labelDialog?.density}
      contexto={labelDialog?.contexto || "convencional"}
      clienteId={labelDialog?.clienteId}
      clienteNome={labelDialog?.clienteNome}
      manufactureDate={labelDialog?.manufactureDate || undefined}
      expiryDate={labelDialog?.expiryDate || undefined}
      resolvePublicToken={labelDialog?.resolvePublicToken}
    />

    <AlertDialog
      open={!!devalidarItem}
      onOpenChange={(v) => {
        if (!v && !devalidando) setDevalidarItem(null);
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Desvalidar item</AlertDialogTitle>
          <AlertDialogDescription>
            Confirma a remoção da validação de{" "}
            <strong>
              {isTanqueVazioItem(devalidarItem)
                ? descricaoCarregamentoGenerico(devalidarItem) ||
                  "carregamento genérico"
                : devalidarItem?.produto_nome || "este item"}
            </strong>
            ?{" "}
            {isTanqueVazioItem(devalidarItem)
              ? "Nenhum saldo é alterado, porque este carregamento não está cadastrado no sistema."
              : "O saldo correspondente retorna ao estoque."}{" "}
            Os demais itens permanecem validados e o histórico é preservado.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={devalidando}>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            disabled={devalidando}
            onClick={(e) => {
              e.preventDefault();
              handleConfirmDevalidarItem();
            }}
            className="bg-amber-600 hover:bg-amber-700"
          >
            {devalidando ? "Desvalidando..." : "Confirmar"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
