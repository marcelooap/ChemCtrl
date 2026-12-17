import { Fragment, jsx, jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { AlertCircle, Lock, Plus, X } from "lucide-react";
import ConfirmDialog from "@shared/components/ConfirmDialog";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import NumberInputBr from "@transbordo/components/NumberInputBr";
import { brasiliaDateTime } from "@industrializacao/lib/brasilTime";
import { formatQty, listReservasForChave } from "@painel/lib/materialReservas";
function ReservaEditModal({
  open,
  onClose,
  onCreate,
  onUpdate,
  row,
  reservas = []
}) {
  const { t } = useTranslation();
  const [mode, setMode] = useState("list");
  const [editingId, setEditingId] = useState(null);
  const [quantidade, setQuantidade] = useState("");
  const [solicitante, setSolicitante] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const savingRef = useRef(false);
  useEffect(() => {
    if (!open) return;
    setMode("list");
    setEditingId(null);
    setQuantidade("");
    setSolicitante("");
    setError("");
    setPendingDelete(null);
    savingRef.current = false;
    setSaving(false);
  }, [open, row?.chave]);
  const ativas = useMemo(() => {
    if (!row?.chave) return [];
    return listReservasForChave(reservas, row.chave, {
      clienteId: row.clienteId,
      clienteNome: row.clienteNome,
      produtoId: row.produtoId,
      produtoCodigo: row.codigo,
      produtoNome: row.produto,
      lote: row.lote,
      unidade: row.unidade
    }).filter((r) => r.status === "ativa");
  }, [
    reservas,
    row?.chave,
    row?.clienteId,
    row?.clienteNome,
    row?.produtoId,
    row?.codigo,
    row?.produto,
    row?.lote,
    row?.unidade
  ]);
  const editing = ativas.find((r) => r.id === editingId) || null;
  if (!row) return null;
  const saldoAtual = Math.round(Number(row.saldoAtual) || 0);
  const bloqueio = Math.round(Number(row.bloqueioPendente) || 0);
  const bloqueioLote = Math.round(Number(row.saldoBloqueadoLote) || 0);
  const bloqueioMotivos = Array.isArray(row.bloqueioMotivos) ? row.bloqueioMotivos.filter(Boolean) : [];
  const reservado = ativas.reduce((sum, r) => sum + (Number(r.quantidade) || 0), 0);
  const disponivel = Math.max(0, saldoAtual - reservado - bloqueio - bloqueioLote);
  const editingQty = Math.round(Number(editing?.quantidade) || 0);
  const maxEdit = Math.max(
    0,
    saldoAtual - (reservado - editingQty) - bloqueio - bloqueioLote
  );
  const qtd = Math.round(Number(quantidade) || 0);
  const title = mode === "create" ? t("painel.comercial.reservarMaterial.newReservationTitle") : mode === "edit" ? t("painel.comercial.reservarMaterial.editReservationTitle") : t("painel.comercial.reservarMaterial.manageTitle");
  const openCreate = () => {
    setSolicitante("");
    setQuantidade("");
    setEditingId(null);
    setError("");
    setMode("create");
  };
  const openEdit = (reserva) => {
    setEditingId(reserva.id);
    setSolicitante(reserva.solicitante || "");
    setQuantidade(Math.round(Number(reserva.quantidade) || 0));
    setError("");
    setMode("edit");
  };
  const backToList = () => {
    if (saving) return;
    setMode("list");
    setEditingId(null);
    setError("");
  };
  const handleCreate = async (e) => {
    e.preventDefault();
    if (savingRef.current) return;
    if (!solicitante.trim()) {
      setError(t("painel.comercial.reservarMaterial.errors.requesterRequired"));
      return;
    }
    if (qtd <= 0) {
      setError(t("painel.comercial.reservarMaterial.errors.qtyRequired"));
      return;
    }
    if (qtd > disponivel) {
      setError(
        t("painel.comercial.reservarMaterial.errors.exceedsBalance", {
          max: formatQty(disponivel, row.unidade),
          unidade: row.unidade
        })
      );
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      await onCreate({ quantidade: qtd, solicitante: solicitante.trim() });
      setMode("list");
      setSolicitante("");
      setQuantidade("");
    } catch (err) {
      setError(err?.message || t("painel.comercial.reservarMaterial.errors.saveFailed"));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const handleUpdate = async (e) => {
    e.preventDefault();
    if (savingRef.current || !editing) return;
    if (qtd < 0) {
      setError(t("painel.comercial.reservarMaterial.errors.negative"));
      return;
    }
    if (!solicitante.trim()) {
      setError(t("painel.comercial.reservarMaterial.errors.requesterRequired"));
      return;
    }
    const sameRequester = solicitante.trim() === String(editing.solicitante || "").trim();
    if (qtd === editingQty && sameRequester) {
      backToList();
      return;
    }
    if (qtd > maxEdit) {
      setError(
        t("painel.comercial.reservarMaterial.errors.exceedsBalance", {
          max: formatQty(maxEdit, row.unidade),
          unidade: row.unidade
        })
      );
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setError("");
    try {
      await onUpdate({
        reservaId: editing.id,
        quantidade: qtd,
        solicitante: solicitante.trim()
      });
      setMode("list");
      setEditingId(null);
    } catch (err) {
      setError(err?.message || t("painel.comercial.reservarMaterial.errors.saveFailed"));
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };
  const handleConfirmDelete = async () => {
    if (!pendingDelete) return;
    await onUpdate({
      reservaId: pendingDelete.id,
      quantidade: 0,
      solicitante: pendingDelete.solicitante || ""
    });
  };
  return /* @__PURE__ */ jsxs(Fragment, { children: [
    /* @__PURE__ */ jsx(
      Dialog,
      {
        open,
        onOpenChange: (v) => {
          if (!v && (saving || pendingDelete)) return;
          if (!v) onClose();
        },
        children: /* @__PURE__ */ jsxs(
          DialogContent,
          {
            className: "sm:max-w-2xl max-h-[90vh] overflow-y-auto",
            onPointerDownOutside: (e) => pendingDelete && e.preventDefault(),
            onInteractOutside: (e) => pendingDelete && e.preventDefault(),
            onFocusOutside: (e) => pendingDelete && e.preventDefault(),
            children: [
              /* @__PURE__ */ jsx(DialogHeader, { children: /* @__PURE__ */ jsx(DialogTitle, { children: title }) }),
              /* @__PURE__ */ jsxs("div", { className: "space-y-4", children: [
                /* @__PURE__ */ jsx(ProductSummary, { row }),
                /* @__PURE__ */ jsxs("div", { className: "grid grid-cols-3 gap-2 text-center", children: [
                  /* @__PURE__ */ jsx(
                    Stat,
                    {
                      label: t("painel.comercial.reservarMaterial.columns.saldoAtual"),
                      value: `${formatQty(saldoAtual, row.unidade)} ${row.unidade}`
                    }
                  ),
                  /* @__PURE__ */ jsx(
                    Stat,
                    {
                      label: t("painel.comercial.reservarMaterial.columns.saldoReservado"),
                      value: `${formatQty(reservado, row.unidade)} ${row.unidade}`
                    }
                  ),
                  /* @__PURE__ */ jsx(
                    Stat,
                    {
                      label: t("painel.comercial.reservarMaterial.availableShort"),
                      value: `${formatQty(disponivel, row.unidade)} ${row.unidade}`
                    }
                  )
                ] }),
                bloqueioLote > 0 ? /* @__PURE__ */ jsxs("div", { role: "status", className: "flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-100", children: [
                  /* @__PURE__ */ jsx(Lock, { className: "mt-0.5 h-4 w-4 shrink-0" }),
                  /* @__PURE__ */ jsxs("div", { className: "space-y-0.5", children: [
                    /* @__PURE__ */ jsx("p", { className: "font-medium", children: t("painel.comercial.reservarMaterial.blockedBalanceNotice", {
                      qty: `${formatQty(bloqueioLote, row.unidade)} ${row.unidade}`
                    }) }),
                    bloqueioMotivos.length > 0 ? /* @__PURE__ */ jsx("p", { className: "text-xs text-amber-800 dark:text-amber-200", children: t("painel.comercial.reservarMaterial.blockedBalanceReason", {
                      reason: bloqueioMotivos.join(" · ")
                    }) }) : null
                  ] })
                ] }) : null,
                bloqueio > 0 ? /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: t("painel.comercial.reservarMaterial.pendingExitBlock", {
                  qty: `${formatQty(bloqueio, row.unidade)} ${row.unidade}`
                }) }) : null,
                mode === "list" ? /* @__PURE__ */ jsxs("div", { className: "space-y-3", children: [
                  /* @__PURE__ */ jsxs("div", { className: "flex items-center justify-between gap-3", children: [
                    /* @__PURE__ */ jsx("h3", { className: "text-sm font-semibold text-foreground", children: t("painel.comercial.reservarMaterial.activeReservations") }),
                    /* @__PURE__ */ jsxs(Button, { type: "button", size: "sm", onClick: openCreate, disabled: disponivel <= 0, children: [
                      /* @__PURE__ */ jsx(Plus, { className: "w-4 h-4" }),
                      t("painel.comercial.reservarMaterial.newReservation")
                    ] })
                  ] }),
                  ativas.length === 0 ? /* @__PURE__ */ jsx("div", { className: "rounded-lg border border-dashed border-border px-4 py-8 text-center text-sm text-muted-foreground", children: t("painel.comercial.reservarMaterial.noActiveReservations") }) : /* @__PURE__ */ jsx("div", { className: "grid grid-cols-1 sm:grid-cols-2 gap-3", children: ativas.map((reserva) => /* @__PURE__ */ jsxs("div", { className: "relative", children: [
                    /* @__PURE__ */ jsx(
                      "button",
                      {
                        type: "button",
                        onClick: () => openEdit(reserva),
                        className: "w-full rounded-lg border border-border bg-card p-3 pr-8 text-left shadow-sm transition-colors hover:border-primary/40 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                        "aria-label": t("painel.comercial.reservarMaterial.cardEdit", {
                          name: reserva.solicitante || "\u2014"
                        }),
                        children: /* @__PURE__ */ jsxs("div", { className: "flex items-start justify-between gap-3", children: [
                          /* @__PURE__ */ jsxs("div", { className: "min-w-0", children: [
                            /* @__PURE__ */ jsx("div", { className: "text-xs text-muted-foreground", children: t("painel.comercial.reservarMaterial.requester") }),
                            /* @__PURE__ */ jsx("div", { className: "font-medium text-foreground truncate", children: reserva.solicitante || "\u2014" }),
                            /* @__PURE__ */ jsx("div", { className: "text-xs text-muted-foreground mt-1", children: brasiliaDateTime(reserva.created_at) }),
                            /* @__PURE__ */ jsx("div", { className: "text-xs font-medium text-primary mt-2", children: t("buttons.edit") })
                          ] }),
                          /* @__PURE__ */ jsxs("div", { className: "text-right shrink-0", children: [
                            /* @__PURE__ */ jsx("div", { className: "text-xs text-muted-foreground", children: t("painel.comercial.reservarMaterial.reservedQty") }),
                            /* @__PURE__ */ jsxs("div", { className: "text-base font-semibold tabular-nums text-foreground", children: [
                              formatQty(reserva.quantidade, row.unidade),
                              /* @__PURE__ */ jsx("span", { className: "ml-1 text-xs font-medium text-muted-foreground", children: row.unidade })
                            ] })
                          ] })
                        ] })
                      }
                    ),
                    /* @__PURE__ */ jsx(
                      "button",
                      {
                        type: "button",
                        className: "absolute right-1.5 bottom-1.5 z-10 flex h-4 w-4 items-center justify-center rounded-full bg-red-100 text-red-500 transition-colors hover:bg-red-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-200 focus-visible:ring-offset-1",
                        "aria-label": t("painel.comercial.reservarMaterial.deleteReservation", {
                          name: reserva.solicitante || "\u2014"
                        }),
                        onClick: () => setPendingDelete(reserva),
                        children: /* @__PURE__ */ jsx(X, { className: "h-2.5 w-2.5", strokeWidth: 2.5 })
                      }
                    )
                  ] }, reserva.id)) }),
                  /* @__PURE__ */ jsx(DialogFooter, { children: /* @__PURE__ */ jsx(Button, { type: "button", variant: "outline", onClick: onClose, children: t("buttons.close") }) })
                ] }) : null,
                mode === "create" ? /* @__PURE__ */ jsxs("form", { onSubmit: handleCreate, className: "space-y-4", children: [
                  /* @__PURE__ */ jsxs("div", { className: "space-y-2", children: [
                    /* @__PURE__ */ jsxs(Label, { htmlFor: "reserva-solicitante", children: [
                      t("painel.comercial.reservarMaterial.requester"),
                      /* @__PURE__ */ jsx("span", { className: "text-destructive", children: " *" })
                    ] }),
                    /* @__PURE__ */ jsx(
                      Input,
                      {
                        id: "reserva-solicitante",
                        value: solicitante,
                        onChange: (e) => setSolicitante(e.target.value),
                        maxLength: 120,
                        autoComplete: "off",
                        placeholder: t("painel.comercial.reservarMaterial.requesterPlaceholder"),
                        "aria-required": true
                      }
                    )
                  ] }),
                  /* @__PURE__ */ jsx(
                    QuantityField,
                    {
                      id: "reserva-qtd-nova",
                      unidade: row.unidade,
                      value: quantidade,
                      onChange: setQuantidade,
                      max: disponivel,
                      hint: t("painel.comercial.reservarMaterial.availableToReserve", {
                        value: formatQty(disponivel, row.unidade),
                        unidade: row.unidade
                      })
                    }
                  ),
                  error ? /* @__PURE__ */ jsx(ErrorBanner, { message: error }) : null,
                  /* @__PURE__ */ jsxs(DialogFooter, { children: [
                    /* @__PURE__ */ jsx(Button, { type: "button", variant: "outline", onClick: backToList, disabled: saving, children: t("buttons.back") }),
                    /* @__PURE__ */ jsx(Button, { type: "submit", disabled: saving || disponivel <= 0, children: saving ? t("painel.comercial.reservarMaterial.saving") : t("buttons.save") })
                  ] })
                ] }) : null,
                mode === "edit" && editing ? /* @__PURE__ */ jsxs("form", { onSubmit: handleUpdate, className: "space-y-4", children: [
                  /* @__PURE__ */ jsxs("div", { className: "space-y-2", children: [
                    /* @__PURE__ */ jsxs(Label, { htmlFor: "reserva-solicitante-edit", children: [
                      t("painel.comercial.reservarMaterial.requester"),
                      /* @__PURE__ */ jsx("span", { className: "text-destructive", children: " *" })
                    ] }),
                    /* @__PURE__ */ jsx(
                      Input,
                      {
                        id: "reserva-solicitante-edit",
                        value: solicitante,
                        onChange: (e) => setSolicitante(e.target.value),
                        maxLength: 120,
                        autoComplete: "off",
                        placeholder: t("painel.comercial.reservarMaterial.requesterPlaceholder"),
                        "aria-required": true
                      }
                    )
                  ] }),
                  /* @__PURE__ */ jsx(
                    QuantityField,
                    {
                      id: "reserva-qtd-edit",
                      unidade: row.unidade,
                      value: quantidade,
                      onChange: setQuantidade,
                      max: maxEdit,
                      hint: t("painel.comercial.reservarMaterial.editQtyHint")
                    }
                  ),
                  error ? /* @__PURE__ */ jsx(ErrorBanner, { message: error }) : null,
                  /* @__PURE__ */ jsxs(DialogFooter, { children: [
                    /* @__PURE__ */ jsx(Button, { type: "button", variant: "outline", onClick: backToList, disabled: saving, children: t("buttons.back") }),
                    /* @__PURE__ */ jsx(Button, { type: "submit", disabled: saving, children: saving ? t("painel.comercial.reservarMaterial.saving") : t("buttons.save") })
                  ] })
                ] }) : null,
                mode === "edit" && !editing ? /* @__PURE__ */ jsxs("div", { className: "space-y-3", children: [
                  /* @__PURE__ */ jsx("p", { className: "text-sm text-muted-foreground", children: t("painel.comercial.reservarMaterial.errors.notFound") }),
                  /* @__PURE__ */ jsx(DialogFooter, { children: /* @__PURE__ */ jsx(Button, { type: "button", variant: "outline", onClick: backToList, children: t("buttons.back") }) })
                ] }) : null
              ] })
            ]
          }
        )
      }
    ),
    /* @__PURE__ */ jsx(
      ConfirmDialog,
      {
        open: !!pendingDelete,
        onOpenChange: (next) => {
          if (!next) setPendingDelete(null);
        },
        title: t("painel.comercial.reservarMaterial.deleteTitle"),
        message: t("painel.comercial.reservarMaterial.deleteMessage", {
          name: pendingDelete?.solicitante || "\u2014",
          qty: formatQty(pendingDelete?.quantidade, row.unidade),
          unidade: row.unidade
        }),
        confirmLabel: t("painel.comercial.reservarMaterial.deleteAction"),
        confirmColor: "#dc2626",
        onConfirm: handleConfirmDelete
      }
    )
  ] });
}
function ProductSummary({ row }) {
  const { t } = useTranslation();
  return /* @__PURE__ */ jsxs("div", { className: "rounded-lg border border-border bg-muted/30 p-3 text-sm space-y-1.5", children: [
    /* @__PURE__ */ jsxs("div", { className: "flex justify-between gap-3", children: [
      /* @__PURE__ */ jsx("span", { className: "text-muted-foreground", children: t("painel.comercial.reservarMaterial.columns.cliente") }),
      /* @__PURE__ */ jsx("span", { className: "font-medium text-right", children: row.clienteNome })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "flex justify-between gap-3", children: [
      /* @__PURE__ */ jsx("span", { className: "text-muted-foreground", children: t("painel.comercial.reservarMaterial.columns.produto") }),
      /* @__PURE__ */ jsxs("span", { className: "font-medium text-right", children: [
        row.codigo,
        " \u2014 ",
        row.produto
      ] })
    ] }),
    /* @__PURE__ */ jsxs("div", { className: "flex justify-between gap-3", children: [
      /* @__PURE__ */ jsx("span", { className: "text-muted-foreground", children: t("painel.comercial.reservarMaterial.columns.lote") }),
      /* @__PURE__ */ jsx("span", { className: "font-medium text-right tabular-nums", children: row.lote })
    ] })
  ] });
}
function Stat({ label, value }) {
  return /* @__PURE__ */ jsxs("div", { className: "rounded-lg border border-border bg-card px-2 py-2", children: [
    /* @__PURE__ */ jsx("div", { className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground leading-tight", children: label }),
    /* @__PURE__ */ jsx("div", { className: "text-sm font-semibold tabular-nums text-foreground mt-0.5", children: value })
  ] });
}
function QuantityField({ id, unidade, value, onChange, max, hint }) {
  const { t } = useTranslation();
  return /* @__PURE__ */ jsxs("div", { className: "space-y-2", children: [
    /* @__PURE__ */ jsxs(Label, { htmlFor: id, children: [
      t("painel.comercial.reservarMaterial.reservedQty"),
      " (",
      unidade,
      ")"
    ] }),
    /* @__PURE__ */ jsx(
      NumberInputBr,
      {
        id,
        value,
        onChange,
        decimals: 0,
        min: 0,
        max,
        "aria-label": t("painel.comercial.reservarMaterial.reservedQty")
      }
    ),
    /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground", children: hint })
  ] });
}
function ErrorBanner({ message }) {
  return /* @__PURE__ */ jsxs("div", { className: "flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive", children: [
    /* @__PURE__ */ jsx(AlertCircle, { className: "w-4 h-4 mt-0.5 shrink-0" }),
    /* @__PURE__ */ jsx("span", { children: message })
  ] });
}
export {
  ReservaEditModal as default
};
