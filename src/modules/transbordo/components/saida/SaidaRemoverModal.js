import { jsxs as _jsxs, jsx as _jsx, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle, } from "@shared/components/ui/dialog";
import { Button } from "@shared/components/ui/button";
import { Label } from "@shared/components/ui/label";
import { Textarea } from "@shared/components/ui/textarea";
import { Ban, Trash2 } from "lucide-react";
import { isSaidaCancelada, isSaidaComValidacao, } from "@transbordo/lib/saidaOrigem";
/**
 * Fluxo do ícone excluir:
 * 1) escolher Cancelar carregamento ou Excluir definitivamente
 * 2a) justificativa obrigatória no cancelamento (somente se validada)
 * 2b) confirmação / bloqueio na exclusão definitiva
 */
export default function SaidaRemoverModal({ open, saida, busy = false, onClose, onCancelarCarregamento, onExcluirDefinitivamente, }) {
    const [step, setStep] = useState("choose"); // choose | cancel | delete
    const [justificativa, setJustificativa] = useState("");
    const [error, setError] = useState("");
    const cancelada = isSaidaCancelada(saida);
    const validada = isSaidaComValidacao(saida);
    const codigo = saida?.codigo || "";
    useEffect(() => {
        if (!open)
            return;
        setStep(cancelada ? "delete" : "choose");
        setJustificativa("");
        setError("");
    }, [open, saida?.id, cancelada]);
    const handleClose = () => {
        if (busy)
            return;
        onClose?.();
    };
    const handleConfirmCancel = async () => {
        if (!validada) {
            setError("Só é possível cancelar o carregamento após a validação da carga.");
            return;
        }
        const motivo = justificativa.trim();
        if (!motivo) {
            setError("A justificativa é obrigatória.");
            return;
        }
        setError("");
        await onCancelarCarregamento?.(motivo);
    };
    const handleConfirmDelete = async () => {
        if (cancelada) {
            setError("Carregamento cancelado permanece no histórico e não pode ser excluído definitivamente.");
            return;
        }
        if (validada) {
            setError("Esta saída já foi validada. Desvalide-a antes de excluir definitivamente.");
            return;
        }
        setError("");
        await onExcluirDefinitivamente?.();
    };
    return (_jsx(Dialog, { open: open, onOpenChange: (v) => {
            if (!v)
                handleClose();
        }, children: _jsxs(DialogContent, { className: "sm:max-w-md overflow-hidden", onCloseAutoFocus: (event) => event.preventDefault(), children: [step === "choose" ? (_jsxs(_Fragment, { children: [_jsx(DialogHeader, { children: _jsxs(DialogTitle, { children: ["Remover sa\u00EDda", codigo ? ` ${codigo}` : ""] }) }), _jsx("p", { className: "text-sm text-muted-foreground pr-6", children: "Escolha se deseja cancelar o carregamento (mant\u00E9m o hist\u00F3rico) ou excluir a solicita\u00E7\u00E3o de forma definitiva." }), _jsxs("div", { className: "flex w-full min-w-0 flex-col gap-2.5 pt-1", children: [_jsxs("button", { type: "button", disabled: busy || !validada, onClick: () => {
                                        setError("");
                                        setStep("cancel");
                                    }, className: "flex w-full min-w-0 items-start gap-3 rounded-md border border-input bg-transparent px-3 py-3 text-left shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50", children: [_jsx(Ban, { className: "mt-0.5 h-4 w-4 shrink-0 text-amber-600" }), _jsxs("span", { className: "min-w-0 flex-1 space-y-0.5", children: [_jsx("span", { className: "block text-sm font-medium text-foreground", children: "Cancelar carregamento" }), _jsx("span", { className: "block text-xs font-normal leading-snug text-muted-foreground whitespace-normal break-words", children: validada
                                                        ? "Mantém validação, data de saída e baixa de saldo. Itens não voltam ao estoque."
                                                        : "Disponível somente após a validação da carga (para garantir baixa e data de saída)." })] })] }), _jsxs("button", { type: "button", disabled: busy, onClick: () => {
                                        setError("");
                                        setStep("delete");
                                    }, className: "flex w-full min-w-0 items-start gap-3 rounded-md border border-red-200 bg-transparent px-3 py-3 text-left shadow-sm transition-colors hover:bg-red-50 hover:text-red-800 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50", children: [_jsx(Trash2, { className: "mt-0.5 h-4 w-4 shrink-0 text-red-600" }), _jsxs("span", { className: "min-w-0 flex-1 space-y-0.5", children: [_jsx("span", { className: "block text-sm font-medium text-foreground", children: "Excluir definitivamente" }), _jsx("span", { className: "block text-xs font-normal leading-snug text-muted-foreground whitespace-normal break-words", children: "Remove a sa\u00EDda dos registros. S\u00F3 permitido se ainda n\u00E3o estiver validada." })] })] })] }), _jsx(DialogFooter, { children: _jsx(Button, { type: "button", variant: "outline", onClick: handleClose, disabled: busy, children: "Fechar" }) })] })) : null, step === "cancel" ? (_jsxs(_Fragment, { children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: "Cancelar carregamento" }) }), _jsx("p", { className: "text-sm text-muted-foreground", children: "A sa\u00EDda permanecer\u00E1 no hist\u00F3rico com status Cancelado. A valida\u00E7\u00E3o, a data de sa\u00EDda e a baixa de saldo dos itens ser\u00E3o mantidas \u2014 nada retorna ao estoque. Informe a justificativa obrigat\u00F3ria." }), _jsxs("div", { className: "space-y-1.5", children: [_jsx(Label, { htmlFor: "saida-cancel-justificativa", children: "Justificativa *" }), _jsx(Textarea, { id: "saida-cancel-justificativa", value: justificativa, onChange: (e) => {
                                        setJustificativa(e.target.value);
                                        if (error)
                                            setError("");
                                    }, placeholder: "Descreva o motivo do cancelamento", disabled: busy, rows: 4, className: "bg-card resize-y min-h-[96px]" }), error ? (_jsx("p", { className: "text-xs text-destructive", children: error })) : null] }), _jsxs(DialogFooter, { className: "gap-2 sm:gap-2", children: [_jsx(Button, { type: "button", variant: "outline", onClick: () => {
                                        setError("");
                                        setStep("choose");
                                    }, disabled: busy, children: "Voltar" }), _jsx(Button, { type: "button", className: "bg-amber-600 hover:bg-amber-700 whitespace-normal h-auto min-h-9 py-2", disabled: busy || !validada, onClick: handleConfirmCancel, children: busy ? "Cancelando…" : "Confirmar cancelamento" })] })] })) : null, step === "delete" ? (_jsxs(_Fragment, { children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { children: "Excluir definitivamente" }) }), cancelada ? (_jsx("div", { className: "rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100", children: "Carregamento cancelado permanece no hist\u00F3rico com a valida\u00E7\u00E3o e a baixa de saldo preservadas. N\u00E3o \u00E9 poss\u00EDvel excluir definitivamente." })) : validada ? (_jsx("div", { className: "rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100", children: "Esta sa\u00EDda j\u00E1 foi validada. Desvalide-a antes de excluir definitivamente." })) : (_jsxs("p", { className: "text-sm text-muted-foreground", children: ["A sa\u00EDda", codigo ? ` ${codigo}` : "", " ser\u00E1 removida dos registros de solicita\u00E7\u00E3o e n\u00E3o poder\u00E1 ser recuperada."] })), error ? (_jsx("p", { className: "text-xs text-destructive", children: error })) : null, _jsxs(DialogFooter, { className: "gap-2 sm:gap-2", children: [!cancelada ? (_jsx(Button, { type: "button", variant: "outline", onClick: () => {
                                        setError("");
                                        setStep("choose");
                                    }, disabled: busy, children: "Voltar" })) : (_jsx(Button, { type: "button", variant: "outline", onClick: handleClose, disabled: busy, children: "Fechar" })), _jsx(Button, { type: "button", className: "bg-red-600 hover:bg-red-700 whitespace-normal h-auto min-h-9 py-2", disabled: busy || validada || cancelada, onClick: handleConfirmDelete, children: busy ? "Excluindo…" : "Excluir definitivamente" })] })] })) : null] }) }));
}
