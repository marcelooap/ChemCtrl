import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Check, ChevronsUpDown } from "lucide-react";
import { Button } from "@shared/components/ui/button";
import { Label } from "@shared/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger, } from "@shared/components/ui/popover";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, } from "@shared/components/ui/command";
import { cn } from "@shared/lib/utils";
import { produtoOptionKey, produtoOptionLabel, } from "@transbordo/lib/validacaoProduto";
function normalizeSearch(value) {
    return String(value || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .trim();
}
function filterProduto(_value, search, keywords = []) {
    const query = normalizeSearch(search);
    if (!query)
        return 1;
    return normalizeSearch(keywords.join(" ")).includes(query) ? 1 : 0;
}
export default function ValidacaoProdutoSelect({ label, value, selectedKey, options, showCliente = false, hint = "", disabled = false, onSelect, }) {
    const { t } = useTranslation();
    const id = useId();
    const [open, setOpen] = useState(false);
    return (_jsxs("div", { className: "space-y-1", children: [_jsx(Label, { htmlFor: id, className: "text-[10px] font-semibold uppercase tracking-wide text-muted-foreground", children: label }), _jsxs(Popover, { open: open, onOpenChange: setOpen, modal: true, children: [_jsx(PopoverTrigger, { asChild: true, children: _jsxs(Button, { id: id, type: "button", variant: "outline", role: "combobox", "aria-expanded": open, "aria-describedby": hint ? `${id}-hint` : undefined, disabled: disabled, className: "h-9 w-full justify-between bg-card px-3 font-normal", children: [_jsx("span", { className: "truncate", children: value || "—" }), _jsx(ChevronsUpDown, { className: "ml-2 h-4 w-4 shrink-0 opacity-50" })] }) }), _jsx(PopoverContent, { align: "start", className: "w-[var(--radix-popover-trigger-width)] p-0", children: _jsxs(Command, { filter: filterProduto, children: [_jsx(CommandInput, { placeholder: t("transbordo.validacao.produtoSelect.search", {
                                        defaultValue: "Buscar produto por código ou nome",
                                    }) }), _jsxs(CommandList, { className: "max-h-64", children: [_jsx(CommandEmpty, { children: t("transbordo.validacao.produtoSelect.empty", {
                                                defaultValue: "Nenhum produto encontrado.",
                                            }) }), _jsx(CommandGroup, { children: options.map((produto) => {
                                                const key = produtoOptionKey(produto);
                                                const optionLabel = produtoOptionLabel(produto);
                                                const cliente = showCliente ? produto.cliente_nome || "" : "";
                                                return (_jsxs(CommandItem, { value: key, keywords: [optionLabel, cliente], onSelect: () => {
                                                        onSelect(produto);
                                                        setOpen(false);
                                                    }, className: "cursor-pointer", children: [_jsx(Check, { className: cn("h-4 w-4", key === selectedKey ? "opacity-100" : "opacity-0") }), _jsx("span", { className: "min-w-0 flex-1 truncate", children: optionLabel }), cliente ? (_jsx("span", { className: "max-w-[40%] truncate text-xs text-muted-foreground", children: cliente })) : null] }, key));
                                            }) })] })] }) })] }), hint ? (_jsx("p", { id: `${id}-hint`, className: "text-xs text-amber-700 dark:text-amber-400", children: hint })) : null] }));
}
