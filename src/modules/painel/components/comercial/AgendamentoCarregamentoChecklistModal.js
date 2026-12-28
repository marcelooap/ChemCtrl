import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Container,
  Loader2,
  MinusCircle,
  Package,
  Save,
  XCircle
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { useToast } from "@shared/components/ui/use-toast";
import { Can } from "@industrializacao/lib/rbac/Can";
import { isAdminUser } from "@industrializacao/lib/permissions";
import { cn } from "@shared/lib/utils";
import { useInternalAuth } from "@/lib/InternalAuthContext";
import { uploadFileToSupabase } from "@industrializacao/api/storage";
import ChecklistFotos from "./ChecklistFotos";
import ChecklistPhotoPreview from "./ChecklistPhotoPreview";
import {
  ENCAIXE_HORARIO,
  formatDateBR,
  normalizeBookings,
  summarizeSlotBookings
} from "@painel/lib/agendamentosCarregamento";
import {
  COLOR_COD_TEXT_CLASS
} from "@painel/lib/validadeTestesTanque";
import {
  CHECK_ANSWER,
  CHECKLIST_KIND,
  CHECKLIST_STATUS,
  ESLINGA_COLOR_CHECK_KEY,
  ESLINGA_COLOR_SECTION,
  VALIDADE_TESTES_SECTION,
  VASILHAME_PHOTO_TYPES,
  areAllItemsApproved,
  areAllItemsReleasable,
  buildChecklistItemsFromSaidas,
  buildChecklistPayloadV2,
  checkDefLabel,
  checkDefsForItem,
  computeChecksSummary,
  computeItemStatus,
  hasRejectedItem,
  isChecklistTanqueVazio,
  itemHasNoConfiguredChecklist,
  itemHasPhotos,
  itemRequiresPhoto,
  mergeChecklistItems,
  parseStoredChecklist
} from "@painel/lib/carregamentoChecklistConfig";
import { loadChecklistExpedicaoOperacional } from "@painel/lib/checklistExpedicaoConfig";
import { formatDataLimiteTestes } from "@painel/lib/validadeTestesTanque";
import { entities } from "@transbordo/services/entities";
import { TIPO_IND_VASILHAME } from "@transbordo/lib/saidaOrigem";
import {
  loadContainerIdentityMap,
  loadContainerLoteDatasMap
} from "@industrializacao/lib/containerLoteDatas";
const EMPTY_LIST = [];
const STATUS_STYLE = {
  [CHECKLIST_STATUS.PENDENTE]: "bg-muted text-muted-foreground",
  [CHECKLIST_STATUS.EM_CONFERENCIA]: "bg-amber-100 text-amber-800",
  [CHECKLIST_STATUS.APROVADO]: "bg-emerald-100 text-emerald-800",
  [CHECKLIST_STATUS.REPROVADO]: "bg-red-100 text-red-800"
};
const STATUS_ICON = {
  [CHECKLIST_STATUS.APROVADO]: CheckCircle2,
  [CHECKLIST_STATUS.REPROVADO]: XCircle
};
function StatusBadge({ status, label, className }) {
  const Icon = STATUS_ICON[status];
  return /* @__PURE__ */ jsxs(
    "span",
    {
      className: cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold",
        STATUS_STYLE[status] || STATUS_STYLE[CHECKLIST_STATUS.PENDENTE],
        className
      ),
      children: [
        Icon ? /* @__PURE__ */ jsx(Icon, { className: "h-3 w-3" }) : null,
        label
      ]
    }
  );
}
function InfoChip({ label, value, className, valueClassName }) {
  return /* @__PURE__ */ jsxs("div", { className: cn("rounded-md border border-border bg-card px-2.5 py-1.5 shadow-sm", className), children: [
    /* @__PURE__ */ jsx("p", { className: "text-[10px] uppercase tracking-wide text-muted-foreground", children: label }),
    /* @__PURE__ */ jsx("p", { className: cn("text-sm font-medium text-foreground break-words", valueClassName), children: value || "\u2014" })
  ] });
}
const ANSWER_OPTIONS = [
  {
    value: CHECK_ANSWER.APROVADO,
    icon: CheckCircle2,
    labelKey: "painel.comercial.agendamentos.checklist.answers.aprovado",
    active: "bg-emerald-600 border-emerald-600 text-white",
    idle: "border-border text-muted-foreground hover:border-emerald-400 hover:text-emerald-700"
  },
  {
    value: CHECK_ANSWER.REPROVADO,
    icon: XCircle,
    labelKey: "painel.comercial.agendamentos.checklist.answers.reprovado",
    active: "bg-red-600 border-red-600 text-white",
    idle: "border-border text-muted-foreground hover:border-red-400 hover:text-red-700"
  },
  {
    value: CHECK_ANSWER.NAO_SE_APLICA,
    icon: MinusCircle,
    labelKey: "painel.comercial.agendamentos.checklist.answers.naoSeAplica",
    active: "bg-slate-500 border-slate-500 text-white",
    idle: "border-border text-muted-foreground hover:border-slate-400 hover:text-slate-700"
  }
];
function formatItemNumber(n) {
  return `${String(n).padStart(2, "0")} -`;
}
function CheckAnswerRow({
  label,
  number,
  value,
  disabled,
  onChange,
  t,
  options = ANSWER_OPTIONS,
  bare = false
}) {
  const isRejected = value === CHECK_ANSWER.REPROVADO;
  return /* @__PURE__ */ jsxs(
    "div",
    {
      className: cn(
        "flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between",
        !bare && "rounded-lg border px-3 py-2.5 shadow-sm",
        !bare && (isRejected ? "border-red-200 bg-red-50" : "border-border bg-card")
      ),
      children: [
        /* @__PURE__ */ jsxs("p", { className: "text-sm leading-snug sm:flex-1", children: [
          number != null ? /* @__PURE__ */ jsx("span", { className: "mr-1.5 font-semibold tabular-nums text-[#2575D1]", children: formatItemNumber(number) }) : null,
          label
        ] }),
        /* @__PURE__ */ jsx("div", { className: "flex shrink-0 gap-1.5", children: options.map((opt) => {
          const Icon = opt.icon;
          const selected = value === opt.value;
          return /* @__PURE__ */ jsxs(
            "button",
            {
              type: "button",
              disabled,
              onClick: () => onChange(selected ? "" : opt.value),
              className: cn(
                "inline-flex items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium transition-colors disabled:opacity-60 disabled:cursor-default",
                selected ? opt.active : opt.idle
              ),
              children: [
                /* @__PURE__ */ jsx(Icon, { className: "h-3.5 w-3.5" }),
                t(opt.labelKey)
              ]
            },
            opt.value
          );
        }) })
      ]
    }
  );
}
const APPROVE_REJECT_OPTIONS = ANSWER_OPTIONS.filter(
  (o) => o.value === CHECK_ANSWER.APROVADO || o.value === CHECK_ANSWER.REPROVADO
);
function ValidadeTestesSection({ validade, defs, itemNumbers, checks, disabled, onChange, language, t }) {
  const prefix = "painel.comercial.agendamentos.checklist.validadeTestes";
  const testes = Array.isArray(validade?.testes) ? validade.testes : [];
  const legado = testes.length === 0 && validade?.dias != null && validade?.configurado !== false;
  const chipClass = "border-border/60 bg-muted/30 shadow-none";
  const testeByKey = new Map(testes.map((teste) => [teste.key, teste]));
  return /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
    /* @__PURE__ */ jsx("p", { className: "text-xs font-semibold uppercase tracking-wide text-muted-foreground", children: t(`painel.comercial.agendamentos.checklist.sections.${VALIDADE_TESTES_SECTION}`) }),
    /* @__PURE__ */ jsxs("div", { className: "space-y-2", children: [
      /* @__PURE__ */ jsx(
        InfoChip,
        {
          className: chipClass,
          label: t(`${prefix}.destino`),
          value: validade?.destino || t(`${prefix}.destinoVazio`)
        }
      ),
      (defs || []).map((def) => {
        const teste = testeByKey.get(def.key);
        const value = checks?.[def.key] || "";
        const isRejected = value === CHECK_ANSWER.REPROVADO;
        const dataLimite = teste ? formatDataLimiteTestes(teste.data_limite, language) : legado ? formatDataLimiteTestes(validade.data_limite, language) : "\u2014";
        const dias = teste?.dias ?? (legado ? validade.dias : null);
        const validadeDias = teste?.validade ?? null;
        return /* @__PURE__ */ jsxs(
          "div",
          {
            className: cn(
              "space-y-3 rounded-lg border p-3 shadow-sm",
              isRejected ? "border-red-200 bg-red-50" : "border-border bg-card"
            ),
            children: [
              /* @__PURE__ */ jsx("p", { className: "text-sm font-semibold text-foreground", children: teste?.nome || (legado ? t(`${prefix}.resultado`) : checkDefLabel(def, t)) }),
              /* @__PURE__ */ jsxs(
                "div",
                {
                  className: cn(
                    "grid gap-2",
                    validadeDias != null ? "grid-cols-1 sm:grid-cols-3" : "grid-cols-2"
                  ),
                  children: [
                    validadeDias != null ? /* @__PURE__ */ jsx(
                      InfoChip,
                      {
                        className: chipClass,
                        label: t(`${prefix}.validade`),
                        value: t(`${prefix}.prazoDias`, { dias: validadeDias })
                      }
                    ) : null,
                    /* @__PURE__ */ jsx(
                      InfoChip,
                      {
                        className: chipClass,
                        label: t(`${prefix}.prazo`),
                        value: dias != null ? t(`${prefix}.prazoDias`, { dias }) : "\u2014"
                      }
                    ),
                    /* @__PURE__ */ jsx(
                      InfoChip,
                      {
                        className: chipClass,
                        label: t(
                          validadeDias != null ? `${prefix}.prazoMinimo` : teste ? `${prefix}.dataLimiteExecucao` : `${prefix}.dataLimite`
                        ),
                        value: dataLimite,
                        valueClassName: dias != null ? "font-bold text-emerald-800" : void 0
                      }
                    )
                  ]
                }
              ),
              teste ? /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: validadeDias != null ? t(`${prefix}.execucaoHintValidade`, {
                validade: validadeDias,
                prazo: teste.dias,
                data: dataLimite
              }) : t(`${prefix}.execucaoHint`, { dias: teste.dias, data: dataLimite }) }) : legado ? /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: t(`${prefix}.hint`, { dias: validade.dias }) }) : null,
              /* @__PURE__ */ jsx("div", { className: "border-t border-border/60 pt-3", children: /* @__PURE__ */ jsx(
                CheckAnswerRow,
                {
                  bare: true,
                  label: t(`${prefix}.resultado`),
                  number: itemNumbers.get(def.key),
                  value,
                  disabled,
                  onChange: (v) => onChange(def.key, v),
                  options: APPROVE_REJECT_OPTIONS,
                  t
                }
              ) })
            ]
          },
          def.key
        );
      })
    ] })
  ] });
}
function EslingaColorSection({ colorCod, number, value, disabled, onChange, t }) {
  const prefix = "painel.comercial.agendamentos.checklist.eslingaColor";
  const isRejected = value === CHECK_ANSWER.REPROVADO;
  const colorClass = COLOR_COD_TEXT_CLASS[colorCod] || "text-foreground";
  const colorName = t(
    `painel.configuracao.checklistExpedicao.validadeTestes.destinos.colorOptions.${colorCod}`,
    { defaultValue: colorCod }
  );
  return /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
    /* @__PURE__ */ jsx("p", { className: "text-xs font-semibold uppercase tracking-wide text-muted-foreground", children: t(`painel.comercial.agendamentos.checklist.sections.${ESLINGA_COLOR_SECTION}`) }),
    /* @__PURE__ */ jsxs(
      "div",
      {
        className: cn(
          "space-y-3 rounded-lg border p-3 shadow-sm",
          isRejected ? "border-red-200 bg-red-50" : "border-border bg-card"
        ),
        children: [
          /* @__PURE__ */ jsxs("div", { className: "rounded-lg border border-border/60 bg-muted/30 px-3 py-2.5", children: [
            /* @__PURE__ */ jsx("p", { className: "text-[10px] uppercase tracking-wide text-muted-foreground", children: t(`${prefix}.colorLabel`) }),
            /* @__PURE__ */ jsx("p", { className: cn("mt-0.5 text-base font-bold tracking-wide", colorClass), children: colorName }),
            /* @__PURE__ */ jsx("p", { className: "mt-1 text-xs text-muted-foreground", children: t(`${prefix}.hint`) })
          ] }),
          /* @__PURE__ */ jsx("div", { className: "border-t border-border/60 pt-3", children: /* @__PURE__ */ jsx(
            CheckAnswerRow,
            {
              bare: true,
              label: t(`${prefix}.resultado`),
              number,
              value,
              disabled,
              onChange,
              options: APPROVE_REJECT_OPTIONS,
              t
            }
          ) })
        ]
      }
    )
  ] });
}
function AgendamentoCarregamentoChecklistModal({
  open,
  onClose,
  bookings,
  saidas = EMPTY_LIST,
  vasilhames = EMPTY_LIST,
  entradas = EMPTY_LIST,
  permissionPrefix = "painel_logistica_agendamentos",
  onSaveProgress,
  onLiberar
}) {
  const { t, i18n } = useTranslation();
  const { user } = useInternalAuth();
  const { toast } = useToast();
  const bodyRef = useRef(null);
  const list = useMemo(() => normalizeBookings(bookings), [bookings]);
  const summary = summarizeSlotBookings(list);
  const booking = summary.first;
  const alreadyLiberated = Boolean(booking?.checklist_validado_em);
  const isCarregado = list.length > 0 && list.every((r) => r.status === "concluido");
  const readOnly = isCarregado;
  const [checkDefsByCliente, setCheckDefsByCliente] = useState(null);
  const [checkDefsTanqueVazioByCliente, setCheckDefsTanqueVazioByCliente] = useState(null);
  const [validadeTestesByCliente, setValidadeTestesByCliente] = useState(null);
  const [defsLoading, setDefsLoading] = useState(false);
  const clientesKey = useMemo(() => {
    const byKey = /* @__PURE__ */ new Map();
    const collect = (row) => {
      const id = row?.cliente_id ? String(row.cliente_id) : "";
      const nome = String(row?.cliente_nome || "").trim();
      if (!id && !nome) return;
      byKey.set(`${id}|${nome.toLowerCase()}`, { id, nome });
    };
    const saidaIds = new Set(list.map((b) => String(b?.saida_id)));
    list.forEach(collect);
    (saidas || []).filter((s) => saidaIds.has(String(s?.id))).forEach(collect);
    return JSON.stringify([...byKey.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, c]) => c));
  }, [list, saidas]);
  useEffect(() => {
    if (!open) {
      setCheckDefsByCliente(null);
      setCheckDefsTanqueVazioByCliente(null);
      setValidadeTestesByCliente(null);
      setDefsLoading(false);
      return;
    }
    let cancelled = false;
    setDefsLoading(true);
    loadChecklistExpedicaoOperacional(JSON.parse(clientesKey)).then(({ checkDefs: checkDefs2, checkDefsTanqueVazio, validadeTestes }) => {
      if (cancelled) return;
      setCheckDefsByCliente(checkDefs2);
      setCheckDefsTanqueVazioByCliente(checkDefsTanqueVazio || /* @__PURE__ */ new Map());
      setValidadeTestesByCliente(validadeTestes);
    }).catch(() => {
      if (cancelled) return;
      setCheckDefsByCliente(/* @__PURE__ */ new Map());
      setCheckDefsTanqueVazioByCliente(/* @__PURE__ */ new Map());
      setValidadeTestesByCliente(/* @__PURE__ */ new Map());
    }).finally(() => {
      if (!cancelled) setDefsLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, clientesKey]);
  const origemNeeds = useMemo(() => {
    const containerIds = /* @__PURE__ */ new Set();
    let precisaTransbordos = false;
    for (const saida of saidas || []) {
      for (const linha of saida?.itens || []) {
        if (linha?.vasilhame_id) precisaTransbordos = true;
        if (linha?.tipo === TIPO_IND_VASILHAME && linha.container_id) {
          containerIds.add(String(linha.container_id));
        }
      }
    }
    return {
      precisaTransbordos,
      containerKey: [...containerIds].sort().join(",")
    };
  }, [saidas]);
  const [transbordos, setTransbordos] = useState([]);
  const [containerDatasById, setContainerDatasById] = useState(null);
  const [containerDatasLoading, setContainerDatasLoading] = useState(false);
  const awaitingContainers = Boolean(origemNeeds.containerKey) && (containerDatasLoading || containerDatasById == null);
  useEffect(() => {
    if (!open) {
      setTransbordos([]);
      setContainerDatasById(null);
      setContainerDatasLoading(false);
      return void 0;
    }
    let cancelled = false;
    if (origemNeeds.precisaTransbordos) {
      entities.transbordos.list().then((rows) => !cancelled && setTransbordos(rows || [])).catch(() => {
      });
    }
    if (!origemNeeds.containerKey) {
      setContainerDatasById(null);
      setContainerDatasLoading(false);
      return () => {
        cancelled = true;
      };
    }
    const ids = origemNeeds.containerKey.split(",");
    setContainerDatasLoading(true);
    loadContainerIdentityMap(ids).then(async (identityMap) => {
      if (cancelled) return;
      setContainerDatasById(identityMap);
      setContainerDatasLoading(false);
      try {
        const fullMap = await loadContainerLoteDatasMap(ids);
        if (!cancelled) setContainerDatasById(fullMap);
      } catch {
      }
    }).catch(() => {
      if (cancelled) return;
      setContainerDatasById(/* @__PURE__ */ new Map());
      setContainerDatasLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [open, origemNeeds.precisaTransbordos, origemNeeds.containerKey]);
  const builtItems = useMemo(
    () => {
      if (defsLoading || awaitingContainers || checkDefsByCliente == null || checkDefsTanqueVazioByCliente == null) {
        return [];
      }
      return buildChecklistItemsFromSaidas({
        bookings: list,
        saidas,
        vasilhames,
        entradas,
        transbordos,
        containerDatasById,
        checkDefsByCliente,
        checkDefsTanqueVazioByCliente,
        validadeTestesByCliente
      });
    },
    [
      list,
      saidas,
      vasilhames,
      entradas,
      transbordos,
      containerDatasById,
      checkDefsByCliente,
      checkDefsTanqueVazioByCliente,
      validadeTestesByCliente,
      defsLoading,
      awaitingContainers
    ]
  );
  const [items, setItems] = useState([]);
  const [activeKey, setActiveKey] = useState(null);
  const [saving, setSaving] = useState(false);
  const [uploadAction, setUploadAction] = useState("");
  const uploading = Boolean(uploadAction);
  const [error, setError] = useState("");
  const [previewPhotoIndex, setPreviewPhotoIndex] = useState(null);
  const dirtyRef = useRef(false);
  const initializedRef = useRef(false);
  useEffect(() => {
    if (!open) {
      initializedRef.current = false;
      setPreviewPhotoIndex(null);
      return;
    }
    if (!booking || defsLoading || awaitingContainers || checkDefsByCliente == null || checkDefsTanqueVazioByCliente == null) {
      return;
    }
    if (initializedRef.current) return;
    initializedRef.current = true;
    const stored = parseStoredChecklist(booking.checklist_respostas);
    setItems(mergeChecklistItems(builtItems, stored.items));
    setActiveKey(null);
    setSaving(false);
    setUploadAction("");
    setError("");
    setPreviewPhotoIndex(null);
    dirtyRef.current = false;
  }, [
    open,
    booking,
    builtItems,
    defsLoading,
    awaitingContainers,
    checkDefsByCliente,
    checkDefsTanqueVazioByCliente
  ]);
  useEffect(() => {
    if (!open || !initializedRef.current || builtItems.length === 0) return;
    setItems((prev) => {
      if (prev.length === 0) {
        const stored = parseStoredChecklist(booking?.checklist_respostas);
        return mergeChecklistItems(builtItems, stored.items);
      }
      return mergeChecklistItems(builtItems, prev);
    });
  }, [builtItems, open, booking?.checklist_respostas]);
  const activeIndex = activeKey ? items.findIndex((it) => it.item_key === activeKey) : -1;
  const active = activeIndex >= 0 ? items[activeIndex] : null;
  const nextItem = activeIndex >= 0 && activeIndex < items.length - 1 ? items[activeIndex + 1] : null;
  const allApproved = areAllItemsApproved(items);
  const hasInspectedApproval = items.some(
    (it) => !itemHasNoConfiguredChecklist(it) && it.status === CHECKLIST_STATUS.APROVADO
  );
  const isAdmin = isAdminUser(user);
  const releaseOptions = {
    requirePhotos: !alreadyLiberated && !isAdmin
  };
  const canRelease = areAllItemsReleasable(items, releaseOptions);
  const anyRejected = hasRejectedItem(items);
  const doneCount = items.filter(
    (it) => itemHasNoConfiguredChecklist(it) || it.status === CHECKLIST_STATUS.APROVADO || it.status === CHECKLIST_STATUS.REPROVADO
  ).length;
  const operadorNome = user?.nome || user?.full_name || user?.username || user?.email || "\u2014";
  const statusLabel = (status) => t(`painel.comercial.agendamentos.checklist.status.${{
    [CHECKLIST_STATUS.PENDENTE]: "pendente",
    [CHECKLIST_STATUS.EM_CONFERENCIA]: "emConferencia",
    [CHECKLIST_STATUS.APROVADO]: "aprovado",
    [CHECKLIST_STATUS.REPROVADO]: "reprovado"
  }[status] || "pendente"}`);
  const updateItem = (itemKey, updater) => {
    setItems(
      (prev) => prev.map((it) => {
        if (it.item_key !== itemKey) return it;
        const next = updater(it);
        const status = computeItemStatus(next);
        const wasFinal = it.status === CHECKLIST_STATUS.APROVADO || it.status === CHECKLIST_STATUS.REPROVADO;
        const isFinal = status === CHECKLIST_STATUS.APROVADO || status === CHECKLIST_STATUS.REPROVADO;
        return {
          ...next,
          status,
          conferido_em: isFinal ? wasFinal && it.conferido_em ? it.conferido_em : (/* @__PURE__ */ new Date()).toISOString() : null,
          conferido_por_id: isFinal ? user?.id != null ? String(user.id) : null : null,
          conferido_por_nome: isFinal ? operadorNome : null
        };
      })
    );
    dirtyRef.current = true;
    setError("");
  };
  const setAnswer = (key, value) => {
    if (!active || readOnly) return;
    updateItem(active.item_key, (it) => ({
      ...it,
      checks: { ...it.checks, [key]: value }
    }));
  };
  const persistChainRef = useRef(Promise.resolve());
  const persist = async (nextItems, { markValidated = false } = {}) => {
    const run = persistChainRef.current.then(async () => {
      const payload = buildChecklistPayloadV2({ items: nextItems, user });
      await onSaveProgress?.({
        payload,
        markValidated: markValidated || areAllItemsReleasable(nextItems, releaseOptions)
      });
      dirtyRef.current = false;
      return payload;
    });
    persistChainRef.current = run.then(
      () => void 0,
      () => void 0
    );
    return run;
  };
  const saveIfDirty = async (currentItems) => {
    if (!dirtyRef.current || readOnly) return;
    try {
      await persist(currentItems);
    } catch {
    }
  };
  const handleBackToList = async () => {
    setPreviewPhotoIndex(null);
    setActiveKey(null);
    await saveIfDirty(items);
  };
  const handleGoToNextItem = async () => {
    if (!nextItem || saving || uploading) return;
    setPreviewPhotoIndex(null);
    setActiveKey(nextItem.item_key);
    await saveIfDirty(items);
  };
  const handleClose = async () => {
    if (saving || uploading) return;
    onClose();
    await saveIfDirty(items);
  };
  const handleLiberar = async () => {
    if (!canRelease || readOnly) return;
    setSaving(true);
    setError("");
    try {
      const payload = await persist(items, { markValidated: true });
      const stamped = list.map((row) => ({
        ...row,
        checklist_respostas: payload,
        checklist_validado_em: (/* @__PURE__ */ new Date()).toISOString(),
        checklist_operador_id: user?.id != null ? String(user.id) : null,
        checklist_operador_nome: operadorNome
      }));
      await onLiberar?.(stamped);
    } catch (err) {
      setError(err?.message || t("painel.comercial.agendamentos.checklist.liberarError"));
    } finally {
      setSaving(false);
    }
  };
  const handleSaveChanges = async () => {
    if (readOnly) return;
    setSaving(true);
    setError("");
    try {
      await persist(items, { markValidated: areAllItemsReleasable(items, releaseOptions) });
      dirtyRef.current = false;
      toast({ title: t("painel.comercial.agendamentos.checklist.progressSaved") });
    } catch (err) {
      setError(err?.message || t("painel.comercial.agendamentos.checklist.submitError"));
    } finally {
      setSaving(false);
    }
  };
  const handlePhotoUpload = async (files, action) => {
    if (!files.length || !active || readOnly || saving || uploading) return;
    setUploadAction(action);
    setError("");
    const guided = VASILHAME_PHOTO_TYPES.includes(action);
    try {
      for (const file of files) {
        const url = await uploadFileToSupabase(file, "fotos-cq");
        updateItem(active.item_key, (it) => ({
          ...it,
          fotos: [...it.fotos || [], url],
          ...guided && { foto_modelos: { ...it.foto_modelos, [url]: action } }
        }));
      }
    } catch (err) {
      setError(err?.message || t("painel.comercial.agendamentos.checklist.photoError"));
    } finally {
      setUploadAction("");
    }
  };
  const removePhoto = (url) => {
    if (!active || readOnly || saving || uploading) return;
    updateItem(active.item_key, (it) => {
      const models = { ...it.foto_modelos };
      delete models[url];
      return { ...it, fotos: it.fotos.filter((f) => f !== url), foto_modelos: models };
    });
  };
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    el.scrollTop = 0;
  }, [activeKey]);
  if (!booking) return null;
  const horarioLabel = booking.horario === ENCAIXE_HORARIO ? t("painel.comercial.agendamentos.encaixe") : booking.horario;
  const checkDefs = active ? checkDefsForItem(active) : [];
  const hasCustomChecks = Array.isArray(active?.check_defs) && active.check_defs.length > 0;
  const sections = [...new Set(checkDefs.map((c) => c.section))];
  const sectionTitle = (section) => t(`painel.comercial.agendamentos.checklist.sections.${section}`, { defaultValue: section });
  const isTanqueVazioActive = isChecklistTanqueVazio(active);
  const activeRequiresPhoto = releaseOptions.requirePhotos && !isTanqueVazioActive;
  const showLacresBlock = active?.kind === CHECKLIST_KIND.CONVENCIONAL && !hasCustomChecks && !isTanqueVazioActive;
  const showEslingaColor = Boolean(active?.validade_testes?.color_cod);
  const validadeDefs = checkDefs.filter((c) => c.section === VALIDADE_TESTES_SECTION);
  const visibleSections = sections.filter(
    (section) => section !== VALIDADE_TESTES_SECTION && section !== ESLINGA_COLOR_SECTION && !(showLacresBlock && section === "lacres")
  );
  const itemNumbers = (() => {
    const orderedKeys = [];
    if (showLacresBlock) {
      checkDefs.filter((c) => c.section === "lacres").forEach((c) => orderedKeys.push(c.key));
    }
    validadeDefs.forEach((c) => orderedKeys.push(c.key));
    if (showEslingaColor) orderedKeys.push(ESLINGA_COLOR_CHECK_KEY);
    visibleSections.forEach((section) => {
      checkDefs.filter((c) => c.section === section).forEach((c) => orderedKeys.push(c.key));
    });
    return new Map(orderedKeys.map((key, index) => [key, index + 1]));
  })();
  return /* @__PURE__ */ jsx(Dialog, { open, onOpenChange: (v) => !v && !saving && handleClose(), children: /* @__PURE__ */ jsxs(DialogContent, { className: "flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl", children: [
    /* @__PURE__ */ jsxs(DialogHeader, { className: "space-y-2 border-b border-border px-6 py-4", children: [
      /* @__PURE__ */ jsxs(DialogTitle, { className: "flex items-center gap-2", children: [
        /* @__PURE__ */ jsx(ClipboardList, { className: "h-5 w-5 text-[#2575D1]" }),
        t("painel.comercial.agendamentos.checklist.title")
      ] }),
      /* @__PURE__ */ jsxs("p", { className: "text-sm text-muted-foreground", children: [
        t("painel.comercial.agendamentos.modal.slotLabel", {
          date: formatDateBR(String(booking.data).slice(0, 10)),
          time: horarioLabel
        }),
        summary.codesLabel && summary.codesLabel !== "\u2014" ? ` \xB7 ${summary.codesLabel}` : ""
      ] }),
      items.length > 0 ? /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
        /* @__PURE__ */ jsxs("div", { className: "flex items-center justify-between text-xs", children: [
          /* @__PURE__ */ jsx("span", { className: "font-medium text-muted-foreground", children: t("painel.comercial.agendamentos.checklist.progress", {
            done: doneCount,
            total: items.length
          }) }),
          allApproved && hasInspectedApproval ? /* @__PURE__ */ jsxs("span", { className: "inline-flex items-center gap-1 font-semibold text-emerald-700", children: [
            /* @__PURE__ */ jsx(CheckCircle2, { className: "h-3.5 w-3.5" }),
            t("painel.comercial.agendamentos.checklist.status.aprovado")
          ] }) : anyRejected ? /* @__PURE__ */ jsxs("span", { className: "inline-flex items-center gap-1 font-semibold text-red-700", children: [
            /* @__PURE__ */ jsx(XCircle, { className: "h-3.5 w-3.5" }),
            t("painel.comercial.agendamentos.checklist.status.reprovado")
          ] }) : null
        ] }),
        /* @__PURE__ */ jsx("div", { className: "h-1.5 w-full overflow-hidden rounded-full bg-muted", children: /* @__PURE__ */ jsx(
          "div",
          {
            className: cn(
              "h-full rounded-full transition-all",
              anyRejected ? "bg-red-500" : "bg-emerald-500"
            ),
            style: { width: `${items.length ? doneCount / items.length * 100 : 0}%` }
          }
        ) })
      ] }) : null
    ] }),
    /* @__PURE__ */ jsx("div", { ref: bodyRef, className: "min-h-0 flex-1 overflow-y-auto", children: defsLoading || awaitingContainers ? /* @__PURE__ */ jsxs("div", { className: "flex items-center justify-center gap-2 px-6 py-10 text-sm text-muted-foreground", children: [
      /* @__PURE__ */ jsx(Loader2, { className: "h-4 w-4 animate-spin" }),
      t("painel.comercial.agendamentos.checklist.loadingDefs", {
        defaultValue: "Carregando checklist..."
      })
    ] }) : items.length === 0 ? /* @__PURE__ */ jsx("div", { className: "px-6 py-10 text-center text-sm text-muted-foreground", children: t("painel.comercial.agendamentos.checklist.emptyItems") }) : !active ? (
      /* ---- Tela 1: lista de itens ---- */
      /* @__PURE__ */ jsxs("div", { className: "space-y-2 px-6 py-4", children: [
        anyRejected ? /* @__PURE__ */ jsxs("div", { className: "flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-800", children: [
          /* @__PURE__ */ jsx(AlertTriangle, { className: "mt-0.5 h-4 w-4 shrink-0" }),
          /* @__PURE__ */ jsx("span", { children: t("painel.comercial.agendamentos.checklist.rejectedBanner") })
        ] }) : null,
        items.map((it) => {
          const s = computeChecksSummary(it);
          const semChecklist = itemHasNoConfiguredChecklist(it);
          const Icon = it.kind === CHECKLIST_KIND.CONVENCIONAL || it.kind === CHECKLIST_KIND.TANQUE_VAZIO || it.tanque_vazio ? Container : Package;
          return /* @__PURE__ */ jsxs(
            "button",
            {
              type: "button",
              onClick: () => setActiveKey(it.item_key),
              className: cn(
                "flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left shadow-sm transition-colors",
                it.status === CHECKLIST_STATUS.REPROVADO ? "border-red-200 bg-red-50 hover:bg-red-100/60" : it.status === CHECKLIST_STATUS.APROVADO ? "border-emerald-200 bg-emerald-50 hover:bg-emerald-100/60" : "border-border bg-card hover:bg-slate-50"
              ),
              children: [
                /* @__PURE__ */ jsx(
                  "div",
                  {
                    className: cn(
                      "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
                      it.status === CHECKLIST_STATUS.APROVADO ? "bg-emerald-100 text-emerald-700" : it.status === CHECKLIST_STATUS.REPROVADO ? "bg-red-100 text-red-700" : "bg-muted text-muted-foreground"
                    ),
                    children: /* @__PURE__ */ jsx(Icon, { className: "h-5 w-5" })
                  }
                ),
                /* @__PURE__ */ jsxs("div", { className: "min-w-0 flex-1", children: [
                  /* @__PURE__ */ jsxs("div", { className: "flex items-center gap-2", children: [
                    /* @__PURE__ */ jsx("p", { className: "truncate text-sm font-semibold text-foreground", children: it.label }),
                    semChecklist ? null : /* @__PURE__ */ jsx(StatusBadge, { status: it.status, label: statusLabel(it.status), className: "shrink-0" })
                  ] }),
                  /* @__PURE__ */ jsxs("p", { className: "mt-0.5 truncate text-xs text-muted-foreground", children: [
                    it.saida_codigo,
                    " \xB7 ",
                    it.tipo_label,
                    " \xB7 ",
                    it.produto,
                    it.lote && it.lote !== "\u2014" ? ` \xB7 ${t("painel.comercial.agendamentos.checklist.fields.lote")} ${it.lote}` : ""
                  ] }),
                  /* @__PURE__ */ jsxs("p", { className: "mt-0.5 text-[11px] text-muted-foreground", children: [
                    semChecklist ? t("painel.comercial.agendamentos.checklist.noChecklist") : t("painel.comercial.agendamentos.checklist.checksProgress", {
                      answered: s.answered,
                      total: s.total
                    }),
                    !semChecklist && releaseOptions.requirePhotos && itemRequiresPhoto(it) && !itemHasPhotos(it) ? /* @__PURE__ */ jsxs("span", { className: "ml-2 font-medium text-amber-700", children: [
                      "\xB7 ",
                      t("painel.comercial.agendamentos.checklist.photoRequired")
                    ] }) : null
                  ] })
                ] }),
                /* @__PURE__ */ jsx(ChevronRight, { className: "h-4 w-4 shrink-0 text-muted-foreground" })
              ]
            },
            it.item_key
          );
        })
      ] })
    ) : (
      /* ---- Tela 2: conferência do item ---- */
      /* @__PURE__ */ jsxs("div", { className: "space-y-4 px-6 py-4", children: [
        /* @__PURE__ */ jsxs("div", { className: "flex items-center justify-between gap-2", children: [
          /* @__PURE__ */ jsxs(
            "button",
            {
              type: "button",
              onClick: handleBackToList,
              disabled: uploading,
              className: "inline-flex items-center gap-1 text-sm font-medium text-[#2575D1] hover:underline",
              children: [
                /* @__PURE__ */ jsx(ChevronLeft, { className: "h-4 w-4" }),
                t("painel.comercial.agendamentos.checklist.backToItems")
              ]
            }
          ),
          itemHasNoConfiguredChecklist(active) ? null : /* @__PURE__ */ jsx(StatusBadge, { status: active.status, label: statusLabel(active.status) })
        ] }),
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("h3", { className: "text-base font-semibold text-foreground", children: active.label }),
          /* @__PURE__ */ jsxs("p", { className: "text-xs text-muted-foreground", children: [
            t("painel.comercial.agendamentos.checklist.saidaId"),
            ":",
            " ",
            /* @__PURE__ */ jsx("span", { className: "font-medium text-foreground", children: active.saida_codigo })
          ] })
        ] }),
        /* @__PURE__ */ jsx("div", { className: "grid grid-cols-2 gap-2 sm:grid-cols-3", children: isTanqueVazioActive ? /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx(
            InfoChip,
            {
              label: t("painel.comercial.agendamentos.checklist.fields.tipo"),
              value: active.tipo_label || "Gen\xE9rico"
            }
          ),
          /* @__PURE__ */ jsx(
            InfoChip,
            {
              label: "Carregamento",
              value: active.produto || active.label || "\u2014"
            }
          )
        ] }) : /* @__PURE__ */ jsxs(Fragment, { children: [
          /* @__PURE__ */ jsx(
            InfoChip,
            {
              label: t("painel.comercial.agendamentos.checklist.fields.produto"),
              value: active.produto
            }
          ),
          /* @__PURE__ */ jsx(
            InfoChip,
            {
              label: t("painel.comercial.agendamentos.checklist.fields.tipo"),
              value: active.tipo_label
            }
          ),
          /* @__PURE__ */ jsx(
            InfoChip,
            {
              label: t("painel.comercial.agendamentos.checklist.fields.quantidade"),
              value: active.quantidade
            }
          ),
          /* @__PURE__ */ jsx(
            InfoChip,
            {
              label: t("painel.comercial.agendamentos.checklist.fields.lote"),
              value: active.lote
            }
          ),
          active.kind === CHECKLIST_KIND.CONVENCIONAL ? /* @__PURE__ */ jsxs(Fragment, { children: [
            /* @__PURE__ */ jsx(
              InfoChip,
              {
                label: t("painel.comercial.agendamentos.checklist.fields.tanque"),
                value: [active.vasilhame_placa, active.vasilhame_barril].filter(Boolean).join(" / ") || "\u2014"
              }
            ),
            /* @__PURE__ */ jsx(
              InfoChip,
              {
                label: t(
                  "painel.comercial.agendamentos.checklist.fields.pesoLiquido"
                ),
                value: active.peso_liquido != null ? `${formatMassSafe(active.peso_liquido)} kg` : "\u2014"
              }
            )
          ] }) : /* @__PURE__ */ jsx(
            InfoChip,
            {
              label: t(
                "painel.comercial.agendamentos.checklist.fields.embalagens"
              ),
              value: formatEmbalagens(active.quantidade_embalagens)
            }
          ),
          /* @__PURE__ */ jsx(
            InfoChip,
            {
              label: t("painel.comercial.agendamentos.checklist.fields.fabricacao"),
              value: formatChecklistDate(active.data_fabricacao, i18n.language)
            }
          ),
          /* @__PURE__ */ jsx(
            InfoChip,
            {
              label: t("painel.comercial.agendamentos.checklist.fields.validade"),
              value: formatChecklistDate(active.data_validade, i18n.language)
            }
          )
        ] }) }),
        isTanqueVazioActive && active.checklist_config_missing ? /* @__PURE__ */ jsx("div", { className: "rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900", children: t(
          "painel.configuracao.checklistExpedicao.tanqueVazio.missingConfigHint"
        ) }) : null,
        showLacresBlock ? /* @__PURE__ */ jsxs("div", { className: "space-y-3 rounded-lg border border-border bg-card p-3 shadow-sm", children: [
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx("p", { className: "text-xs font-semibold uppercase tracking-wide text-muted-foreground", children: t("painel.comercial.agendamentos.checklist.sections.lacres") }),
            active.lacres?.length > 0 ? /* @__PURE__ */ jsxs(Fragment, { children: [
              /* @__PURE__ */ jsx("p", { className: "mt-1 text-xs text-muted-foreground", children: t("painel.comercial.agendamentos.checklist.lacresCount", {
                count: active.lacres.length
              }) }),
              /* @__PURE__ */ jsx("div", { className: "mt-2 flex flex-wrap items-center gap-2", children: active.lacres.map((l, i) => /* @__PURE__ */ jsx(
                "span",
                {
                  className: "inline-flex items-center rounded-md border border-border bg-muted/40 px-2.5 py-1 font-mono text-sm font-medium text-foreground",
                  children: l.numero
                },
                `${l.numero}-${i}`
              )) })
            ] }) : /* @__PURE__ */ jsx("p", { className: "mt-1 text-sm text-amber-700", children: t("painel.comercial.agendamentos.checklist.noLacres") })
          ] }),
          /* @__PURE__ */ jsx("div", { className: "space-y-1.5 border-t border-border pt-3", children: checkDefs.filter((c) => c.section === "lacres").map((c) => /* @__PURE__ */ jsx(
            CheckAnswerRow,
            {
              label: checkDefLabel(c, t),
              number: itemNumbers.get(c.key),
              value: active.checks?.[c.key] || "",
              disabled: readOnly || saving,
              onChange: (v) => setAnswer(c.key, v),
              options: APPROVE_REJECT_OPTIONS,
              t
            },
            c.key
          )) })
        ] }) : null,
        active.kind === CHECKLIST_KIND.CONVENCIONAL && hasCustomChecks && active.lacres?.length > 0 ? /* @__PURE__ */ jsxs("div", { className: "space-y-2 rounded-lg border border-border bg-card p-3 shadow-sm", children: [
          /* @__PURE__ */ jsx("p", { className: "text-xs font-semibold uppercase tracking-wide text-muted-foreground", children: t("painel.comercial.agendamentos.checklist.sections.lacres") }),
          /* @__PURE__ */ jsx("div", { className: "flex flex-wrap items-center gap-2", children: active.lacres.map((l, i) => /* @__PURE__ */ jsx(
            "span",
            {
              className: "inline-flex items-center rounded-md border border-border bg-muted/40 px-2.5 py-1 font-mono text-sm font-medium text-foreground",
              children: l.numero
            },
            `${l.numero}-${i}`
          )) })
        ] }) : null,
        validadeDefs.length > 0 ? /* @__PURE__ */ jsx(
          ValidadeTestesSection,
          {
            validade: active.validade_testes,
            defs: validadeDefs,
            itemNumbers,
            checks: active.checks,
            disabled: readOnly || saving,
            onChange: setAnswer,
            language: i18n.language,
            t
          }
        ) : null,
        showEslingaColor ? /* @__PURE__ */ jsx(
          EslingaColorSection,
          {
            colorCod: active.validade_testes.color_cod,
            number: itemNumbers.get(ESLINGA_COLOR_CHECK_KEY),
            value: active.checks?.[ESLINGA_COLOR_CHECK_KEY] || "",
            disabled: readOnly || saving,
            onChange: (v) => setAnswer(ESLINGA_COLOR_CHECK_KEY, v),
            t
          }
        ) : null,
        visibleSections.map((section) => /* @__PURE__ */ jsxs("div", { className: "space-y-1.5", children: [
          /* @__PURE__ */ jsx("p", { className: "text-xs font-semibold uppercase tracking-wide text-muted-foreground", children: sectionTitle(section) }),
          checkDefs.filter((c) => c.section === section).map((c) => /* @__PURE__ */ jsx(
            CheckAnswerRow,
            {
              label: checkDefLabel(c, t),
              number: itemNumbers.get(c.key),
              value: active.checks?.[c.key] || "",
              disabled: readOnly || saving,
              onChange: (v) => setAnswer(c.key, v),
              t
            },
            c.key
          ))
        ] }, section)),
        /* @__PURE__ */ jsxs("div", { className: "space-y-2", children: [
          /* @__PURE__ */ jsxs("p", { className: "text-xs font-semibold uppercase tracking-wide text-muted-foreground", children: [
            t("painel.comercial.agendamentos.checklist.sections.fotos"),
            activeRequiresPhoto ? /* @__PURE__ */ jsx("span", { className: "ml-1 text-red-600", "aria-hidden": "true", children: "*" }) : null
          ] }),
          activeRequiresPhoto && !itemHasPhotos(active) ? /* @__PURE__ */ jsx("p", { className: "text-xs text-amber-700", children: t("painel.comercial.agendamentos.checklist.photoRequiredHint") }) : null,
          /* @__PURE__ */ jsx(
            ChecklistFotos,
            {
              item: active,
              readOnly,
              saving,
              uploadAction,
              onUpload: handlePhotoUpload,
              onPreview: setPreviewPhotoIndex,
              onRemove: removePhoto
            },
            active.item_key
          )
        ] }),
        active.conferido_em ? /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: t("painel.comercial.agendamentos.checklist.itemValidatedAt", {
          date: new Date(active.conferido_em).toLocaleString(i18n.language || "pt-BR", {
            day: "2-digit",
            month: "2-digit",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit"
          }),
          operador: active.conferido_por_nome || "\u2014"
        }) }) : null,
        nextItem ? /* @__PURE__ */ jsxs(
          "button",
          {
            type: "button",
            onClick: handleGoToNextItem,
            disabled: saving || uploading,
            className: "flex w-full items-center gap-3 rounded-xl border border-[#2575D1]/30 bg-[#2575D1]/5 px-4 py-3 text-left shadow-sm transition-colors hover:bg-[#2575D1]/10 disabled:cursor-default disabled:opacity-60",
            children: [
              /* @__PURE__ */ jsxs("div", { className: "min-w-0 flex-1", children: [
                /* @__PURE__ */ jsx("p", { className: "text-[11px] font-semibold uppercase tracking-wide text-[#2575D1]", children: t("painel.comercial.agendamentos.checklist.nextItem") }),
                /* @__PURE__ */ jsx("p", { className: "truncate text-sm font-semibold text-foreground", children: nextItem.label }),
                /* @__PURE__ */ jsxs("p", { className: "truncate text-xs text-muted-foreground", children: [
                  nextItem.saida_codigo,
                  nextItem.produto ? ` \xB7 ${nextItem.produto}` : ""
                ] })
              ] }),
              /* @__PURE__ */ jsx("span", { className: "flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#2575D1] text-white", children: /* @__PURE__ */ jsx(ChevronRight, { className: "h-5 w-5" }) })
            ]
          }
        ) : null
      ] })
    ) }),
    /* @__PURE__ */ jsxs("div", { className: "space-y-2 border-t border-border bg-muted/20 px-6 py-3", children: [
      /* @__PURE__ */ jsxs("div", { className: "flex flex-wrap items-center justify-between gap-2 text-sm", children: [
        /* @__PURE__ */ jsxs("div", { children: [
          /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: t("painel.comercial.agendamentos.checklist.responsible") }),
          /* @__PURE__ */ jsx("p", { className: "font-semibold text-foreground", children: operadorNome })
        ] }),
        readOnly && booking.checklist_validado_em ? /* @__PURE__ */ jsx("p", { className: "text-xs text-emerald-700 font-medium", children: t("painel.comercial.agendamentos.checklist.validatedAt", {
          date: new Date(booking.checklist_validado_em).toLocaleString(
            i18n.language || "pt-BR",
            {
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit"
            }
          ),
          operador: booking.checklist_operador_nome || "\u2014"
        }) }) : alreadyLiberated && booking.checklist_validado_em ? /* @__PURE__ */ jsx("p", { className: "text-xs text-emerald-700 font-medium", children: t("painel.comercial.agendamentos.checklist.validatedEditableHint", {
          date: new Date(booking.checklist_validado_em).toLocaleString(
            i18n.language || "pt-BR",
            {
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
              hour: "2-digit",
              minute: "2-digit"
            }
          ),
          operador: booking.checklist_operador_nome || "\u2014"
        }) }) : null
      ] }),
      error ? /* @__PURE__ */ jsxs("div", { className: "flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive", children: [
        /* @__PURE__ */ jsx(AlertCircle, { className: "mt-0.5 h-4 w-4 shrink-0" }),
        /* @__PURE__ */ jsx("span", { children: error })
      ] }) : null
    ] }),
    previewPhotoIndex != null && active ? /* @__PURE__ */ jsx(
      ChecklistPhotoPreview,
      {
        urls: active.fotos || [],
        models: active.foto_modelos,
        index: previewPhotoIndex,
        onClose: () => setPreviewPhotoIndex(null),
        onChangeIndex: setPreviewPhotoIndex
      }
    ) : null,
    /* @__PURE__ */ jsxs(DialogFooter, { className: "gap-2 border-t border-border bg-muted/30 px-6 py-3", children: [
      /* @__PURE__ */ jsx(Button, { type: "button", variant: "outline", onClick: handleClose, disabled: saving || uploading, children: t("buttons.close") }),
      !readOnly ? /* @__PURE__ */ jsxs(Can, { anyOf: [`${permissionPrefix}.edit`, `${permissionPrefix}.view`], children: [
        items.length > 0 ? /* @__PURE__ */ jsxs(
          Button,
          {
            type: "button",
            variant: alreadyLiberated ? "default" : "outline",
            disabled: saving || uploading,
            onClick: handleSaveChanges,
            className: alreadyLiberated ? "text-white" : void 0,
            style: alreadyLiberated ? { background: "#2575D1" } : void 0,
            children: [
              saving ? /* @__PURE__ */ jsx(Loader2, { className: "mr-2 h-4 w-4 animate-spin" }) : /* @__PURE__ */ jsx(Save, { className: "mr-2 h-4 w-4" }),
              t("painel.comercial.agendamentos.checklist.saveProgress")
            ]
          }
        ) : null,
        !alreadyLiberated ? /* @__PURE__ */ jsxs(
          Button,
          {
            type: "button",
            disabled: !canRelease || saving || uploading,
            onClick: handleLiberar,
            className: "text-white",
            style: { background: canRelease ? "#059669" : "#94a3b8" },
            title: canRelease ? "" : doneCount === items.length ? t("painel.comercial.agendamentos.checklist.photoRequiredHint") : t("painel.comercial.agendamentos.checklist.liberarBlockedHint"),
            children: [
              saving ? /* @__PURE__ */ jsx(Loader2, { className: "mr-2 h-4 w-4 animate-spin" }) : /* @__PURE__ */ jsx(CheckCircle2, { className: "mr-2 h-4 w-4" }),
              t("painel.comercial.agendamentos.checklist.liberarExpedicao")
            ]
          }
        ) : null
      ] }) : null
    ] })
  ] }) });
}
function formatEmbalagens(n) {
  if (n == null || n === "") return "\u2014";
  const value = Number(n);
  if (!Number.isFinite(value)) return "\u2014";
  return value.toLocaleString("pt-BR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}
function formatMassSafe(n) {
  try {
    return Number(n).toLocaleString("pt-BR", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 3
    });
  } catch {
    return String(n);
  }
}
function formatChecklistDate(value, language = "pt-BR") {
  if (!value) return "\u2014";
  const raw = String(value);
  const date = raw.includes("T") ? new Date(raw) : /* @__PURE__ */ new Date(`${raw.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return "\u2014";
  return date.toLocaleDateString(language || "pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}
export {
  AgendamentoCarregamentoChecklistModal as default
};
