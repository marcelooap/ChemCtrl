import { jsx, jsxs } from "react/jsx-runtime";
import { useEffect, useId, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@shared/components/ui/button";
import { Input } from "@shared/components/ui/input";
import { Label } from "@shared/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from "@shared/components/ui/select";
import { cn } from "@shared/lib/utils";
import SaidaDestinoSelect from "@transbordo/components/saida/SaidaDestinoSelect";
import {
  destinoKey,
  getDestinosCache,
  listDestinosAtivosNomes
} from "@transbordo/lib/saidaDestinos";
import { createTempItemId } from "@painel/lib/checklistExpedicaoConfig";
import {
  COLOR_COD_TEXT_CLASS,
  COLOR_COD_VALUES,
  PRAZO_DESTINO_ERROR,
  TESTE_NOME_MAX,
  VALIDADE_TESTES_PRAZO_MAX_DIAS,
  VALIDADE_TESTES_PRAZO_MIN_DIAS,
  calcularDataLimiteTestes,
  formatDataLimiteTestes,
  parsePrazoDias,
  validarPrazosPorDestino
} from "@painel/lib/validadeTestesTanque";
const COLOR_NONE = "__none__";
function emptyTeste() {
  return { key: createTempItemId(), nome: "", validade: "", dias: "" };
}
function dataMinimaExecucao(validade, dias, language) {
  if (parsePrazoDias(validade) == null || parsePrazoDias(dias) == null) return null;
  return formatDataLimiteTestes(calcularDataLimiteTestes(dias, /* @__PURE__ */ new Date(), validade), language);
}
function ChecklistExpedicaoValidadeDestinosEditor({
  rows,
  onChange,
  disabled = false,
  showErrors = false
}) {
  const { t, i18n } = useTranslation();
  const baseId = useId();
  const prefix = "painel.configuracao.checklistExpedicao.validadeTestes.destinos";
  const [destinosConhecidos, setDestinosConhecidos] = useState(getDestinosCache);
  const [destinosReady, setDestinosReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    listDestinosAtivosNomes().then((nomes) => {
      if (cancelled) return;
      setDestinosConhecidos(nomes);
      setDestinosReady(true);
    }).catch(() => {
      if (!cancelled) setDestinosReady(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  const errorsByRow = useMemo(() => {
    const map = /* @__PURE__ */ new Map();
    for (const err of validarPrazosPorDestino(rows, destinosConhecidos).errors) {
      const teste = err.testeIndex == null ? null : rows[err.index]?.testes?.[err.testeIndex];
      const typedNome = String(teste?.nome ?? "").trim() !== "";
      const typedPrazo = String(teste?.dias ?? "").trim() !== "";
      const typedValidade = String(teste?.validade ?? "").trim() !== "";
      const visible = err.code === PRAZO_DESTINO_ERROR.DUPLICATE_DESTINO || err.code === PRAZO_DESTINO_ERROR.DESTINO_INVALID && destinosReady || err.code === PRAZO_DESTINO_ERROR.DUPLICATE_TESTE || showErrors || err.code === PRAZO_DESTINO_ERROR.TESTE_PRAZO_INVALID && typedPrazo || err.code === PRAZO_DESTINO_ERROR.TESTE_VALIDADE_INVALID && typedValidade || err.code === PRAZO_DESTINO_ERROR.TESTE_NOME_LONG && typedNome;
      if (!visible) continue;
      const mapKey = err.testeIndex == null ? `${err.index}:${err.field}` : `${err.index}:${err.testeIndex}:${err.field}`;
      map.set(mapKey, err.code);
    }
    return map;
  }, [rows, showErrors, destinosConhecidos, destinosReady]);
  const updateRow = (key, patch) => onChange(rows.map((row) => row.key === key ? { ...row, ...patch } : row));
  const updateTeste = (rowKey, testeKey, patch) => onChange(
    rows.map(
      (row) => row.key === rowKey ? {
        ...row,
        testes: (row.testes || []).map(
          (teste) => teste.key === testeKey ? { ...teste, ...patch } : teste
        )
      } : row
    )
  );
  const removeRow = (key) => onChange(rows.filter((row) => row.key !== key));
  const addRow = () => onChange([
    ...rows,
    { key: createTempItemId(), destino: "", color_cod: "", testes: [] }
  ]);
  const addTeste = (rowKey) => onChange(
    rows.map(
      (row) => row.key === rowKey ? { ...row, testes: [...row.testes || [], emptyTeste()] } : row
    )
  );
  const removeTeste = (rowKey, testeKey) => onChange(
    rows.map(
      (row) => row.key === rowKey ? { ...row, testes: (row.testes || []).filter((teste) => teste.key !== testeKey) } : row
    )
  );
  const destinoErrorText = (code) => {
    if (code === PRAZO_DESTINO_ERROR.DUPLICATE_DESTINO) {
      return t(`${prefix}.duplicateDestino`);
    }
    if (code === PRAZO_DESTINO_ERROR.DESTINO_INVALID) {
      return t(`${prefix}.destinoInvalid`);
    }
    return t(`${prefix}.destinoRequired`);
  };
  const excludeDestinoKeysForRow = (rowKey, destinoAtual) => {
    const currentKey = destinoKey(destinoAtual);
    return rows.filter((r) => r.key !== rowKey).map((r) => destinoKey(r.destino)).filter((k) => k && k !== currentKey);
  };
  const testeNomeErrorText = (code) => {
    if (code === PRAZO_DESTINO_ERROR.DUPLICATE_TESTE) return t(`${prefix}.duplicateTeste`);
    if (code === PRAZO_DESTINO_ERROR.TESTE_NOME_LONG) {
      return t(`${prefix}.testeNomeLong`, { max: TESTE_NOME_MAX });
    }
    return t(`${prefix}.testeNomeRequired`);
  };
  const colorLabel = (value) => t(`${prefix}.colorOptions.${value}`, {
    defaultValue: value
  });
  return /* @__PURE__ */ jsxs("div", { className: "mt-5 border-t border-border pt-4", children: [
    /* @__PURE__ */ jsx("h3", { className: "text-sm font-semibold text-foreground", children: t(`${prefix}.title`) }),
    /* @__PURE__ */ jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: t(`${prefix}.hint`) }),
    rows.length === 0 ? /* @__PURE__ */ jsx("p", { className: "mt-3 rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground", children: t(`${prefix}.empty`) }) : /* @__PURE__ */ jsx("ul", { className: "mt-3 space-y-3", children: rows.map((row, index) => {
      const destinoError = errorsByRow.get(`${index}:destino`);
      const colorId = `${baseId}-color-${row.key}`;
      const colorValue = row.color_cod || "";
      const colorClass = COLOR_COD_TEXT_CLASS[colorValue] || "";
      const testes = row.testes || [];
      return /* @__PURE__ */ jsxs("li", { className: "rounded-lg border border-border bg-muted/20 p-3", children: [
        /* @__PURE__ */ jsxs("div", { className: "grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto] sm:items-start", children: [
          /* @__PURE__ */ jsxs("div", { className: "min-w-0", children: [
            /* @__PURE__ */ jsx(Label, { className: "text-xs font-medium", children: t(`${prefix}.destinoLabel`) }),
            /* @__PURE__ */ jsx("div", { className: "mt-1.5", children: /* @__PURE__ */ jsx(
              SaidaDestinoSelect,
              {
                allowBlank: false,
                excludeDestinoKeys: excludeDestinoKeysForRow(row.key, row.destino),
                value: row.destino,
                onChange: (destino) => updateRow(row.key, { destino }),
                disabled,
                placeholder: t(`${prefix}.destinoPlaceholder`),
                ariaLabel: t(`${prefix}.destinoLabel`),
                inputClassName: destinoError ? "border-destructive" : ""
              }
            ) }),
            destinoError ? /* @__PURE__ */ jsx("p", { role: "alert", className: "mt-1 text-xs text-destructive", children: destinoErrorText(destinoError) }) : null
          ] }),
          /* @__PURE__ */ jsxs("div", { children: [
            /* @__PURE__ */ jsx(Label, { htmlFor: colorId, className: "text-xs font-medium", children: t(`${prefix}.colorCodLabel`) }),
            /* @__PURE__ */ jsxs(
              Select,
              {
                value: colorValue || COLOR_NONE,
                disabled,
                onValueChange: (v) => updateRow(row.key, { color_cod: v === COLOR_NONE ? "" : v }),
                children: [
                  /* @__PURE__ */ jsx(
                    SelectTrigger,
                    {
                      id: colorId,
                      className: cn("mt-1.5 h-9 font-semibold", colorClass),
                      children: /* @__PURE__ */ jsx(SelectValue, { placeholder: t(`${prefix}.colorCodPlaceholder`) })
                    }
                  ),
                  /* @__PURE__ */ jsxs(SelectContent, { children: [
                    /* @__PURE__ */ jsx(SelectItem, { value: COLOR_NONE, className: "text-muted-foreground", children: t(`${prefix}.colorCodPlaceholder`) }),
                    COLOR_COD_VALUES.map((value) => /* @__PURE__ */ jsx(
                      SelectItem,
                      {
                        value,
                        className: cn("font-semibold", COLOR_COD_TEXT_CLASS[value]),
                        children: colorLabel(value)
                      },
                      value
                    ))
                  ] })
                ]
              }
            )
          ] }),
          /* @__PURE__ */ jsx(
            Button,
            {
              type: "button",
              variant: "ghost",
              size: "icon",
              className: "shrink-0 justify-self-end text-muted-foreground hover:text-destructive sm:mt-[1.625rem]",
              disabled,
              onClick: () => removeRow(row.key),
              "aria-label": t(`${prefix}.remove`),
              title: t(`${prefix}.remove`),
              children: /* @__PURE__ */ jsx(Trash2, { className: "w-4 h-4" })
            }
          )
        ] }),
        /* @__PURE__ */ jsxs("div", { className: "mt-3 space-y-2 border-t border-border pt-3", children: [
          /* @__PURE__ */ jsx("p", { className: "text-xs font-semibold text-foreground", children: t(`${prefix}.testesTitle`) }),
          testes.length === 0 ? /* @__PURE__ */ jsx("p", { className: "rounded-md border border-dashed border-border px-3 py-2 text-xs text-muted-foreground", children: t(`${prefix}.testesEmpty`) }) : /* @__PURE__ */ jsx("ul", { className: "space-y-2", children: testes.map((teste, testeIndex) => {
            const nomeError = errorsByRow.get(`${index}:${testeIndex}:nome`);
            const validadeError = errorsByRow.get(`${index}:${testeIndex}:validade`);
            const prazoError = errorsByRow.get(`${index}:${testeIndex}:dias`);
            const nomeId = `${baseId}-nome-${teste.key}`;
            const validadeId = `${baseId}-validade-${teste.key}`;
            const prazoId = `${baseId}-prazo-${teste.key}`;
            const dataMinima = dataMinimaExecucao(teste.validade, teste.dias, i18n.language);
            const labelClass = testeIndex === 0 ? "text-xs font-medium sm:flex sm:min-h-8 sm:items-end" : "text-xs font-medium sm:sr-only";
            const fieldClass = cn(
              "h-9",
              testeIndex === 0 ? "mt-1.5" : "mt-1.5 sm:mt-0"
            );
            return /* @__PURE__ */ jsxs("li", { className: "space-y-1.5", children: [
              /* @__PURE__ */ jsxs("div", { className: "grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_7.5rem_9.5rem_auto] sm:items-start", children: [
                /* @__PURE__ */ jsxs("div", { className: "min-w-0", children: [
                  /* @__PURE__ */ jsx(Label, { htmlFor: nomeId, className: labelClass, children: t(`${prefix}.testeNomeLabel`) }),
                  /* @__PURE__ */ jsx(
                    Input,
                    {
                      id: nomeId,
                      value: teste.nome,
                      maxLength: TESTE_NOME_MAX,
                      disabled,
                      placeholder: t(`${prefix}.testeNomePlaceholder`),
                      onChange: (e) => updateTeste(row.key, teste.key, { nome: e.target.value }),
                      "aria-invalid": Boolean(nomeError),
                      className: cn(fieldClass, nomeError && "border-destructive")
                    }
                  ),
                  nomeError ? /* @__PURE__ */ jsx("p", { role: "alert", className: "mt-1 text-xs text-destructive", children: testeNomeErrorText(nomeError) }) : null
                ] }),
                /* @__PURE__ */ jsxs("div", { children: [
                  /* @__PURE__ */ jsx(Label, { htmlFor: validadeId, className: labelClass, children: t(`${prefix}.testeValidadeLabel`) }),
                  /* @__PURE__ */ jsx(
                    Input,
                    {
                      id: validadeId,
                      type: "number",
                      inputMode: "numeric",
                      min: VALIDADE_TESTES_PRAZO_MIN_DIAS,
                      max: VALIDADE_TESTES_PRAZO_MAX_DIAS,
                      step: 1,
                      value: teste.validade ?? "",
                      disabled,
                      onChange: (e) => updateTeste(row.key, teste.key, { validade: e.target.value }),
                      "aria-invalid": Boolean(validadeError),
                      className: cn(fieldClass, validadeError && "border-destructive")
                    }
                  ),
                  validadeError ? /* @__PURE__ */ jsx("p", { role: "alert", className: "mt-1 text-xs text-destructive", children: t(
                    "painel.configuracao.checklistExpedicao.validadeTestes.validadeInvalid",
                    {
                      min: VALIDADE_TESTES_PRAZO_MIN_DIAS,
                      max: VALIDADE_TESTES_PRAZO_MAX_DIAS
                    }
                  ) }) : null
                ] }),
                /* @__PURE__ */ jsxs("div", { children: [
                  /* @__PURE__ */ jsx(Label, { htmlFor: prazoId, className: labelClass, children: t(`${prefix}.testePrazoLabel`) }),
                  /* @__PURE__ */ jsx(
                    Input,
                    {
                      id: prazoId,
                      type: "number",
                      inputMode: "numeric",
                      min: VALIDADE_TESTES_PRAZO_MIN_DIAS,
                      max: VALIDADE_TESTES_PRAZO_MAX_DIAS,
                      step: 1,
                      value: teste.dias,
                      disabled,
                      onChange: (e) => updateTeste(row.key, teste.key, { dias: e.target.value }),
                      "aria-invalid": Boolean(prazoError),
                      className: cn(fieldClass, prazoError && "border-destructive")
                    }
                  ),
                  prazoError ? /* @__PURE__ */ jsx("p", { role: "alert", className: "mt-1 text-xs text-destructive", children: t(
                    "painel.configuracao.checklistExpedicao.validadeTestes.prazoInvalid",
                    {
                      min: VALIDADE_TESTES_PRAZO_MIN_DIAS,
                      max: VALIDADE_TESTES_PRAZO_MAX_DIAS
                    }
                  ) }) : null
                ] }),
                /* @__PURE__ */ jsx(
                  Button,
                  {
                    type: "button",
                    variant: "ghost",
                    size: "icon",
                    className: cn(
                      "shrink-0 justify-self-end text-muted-foreground hover:text-destructive",
                      testeIndex === 0 && "sm:mt-[2.375rem]"
                    ),
                    disabled,
                    onClick: () => removeTeste(row.key, teste.key),
                    "aria-label": t(`${prefix}.removeTeste`),
                    title: t(`${prefix}.removeTeste`),
                    children: /* @__PURE__ */ jsx(Trash2, { className: "w-4 h-4" })
                  }
                )
              ] }),
              /* @__PURE__ */ jsxs("p", { className: "text-xs text-muted-foreground", children: [
                t(`${prefix}.dataMinimaLabel`),
                ": ",
                /* @__PURE__ */ jsx(
                  "span",
                  {
                    className: cn(
                      "font-semibold tabular-nums",
                      dataMinima ? "text-emerald-800" : "text-foreground"
                    ),
                    children: dataMinima || "\u2014"
                  }
                )
              ] })
            ] }, teste.key);
          }) }),
          /* @__PURE__ */ jsxs(
            Button,
            {
              type: "button",
              variant: "outline",
              size: "sm",
              className: "gap-2",
              onClick: () => addTeste(row.key),
              disabled,
              children: [
                /* @__PURE__ */ jsx(Plus, { className: "w-4 h-4" }),
                t(`${prefix}.addTeste`)
              ]
            }
          )
        ] })
      ] }, row.key);
    }) }),
    /* @__PURE__ */ jsxs(
      Button,
      {
        type: "button",
        variant: "outline",
        size: "sm",
        className: "mt-3 gap-2",
        onClick: addRow,
        disabled,
        children: [
          /* @__PURE__ */ jsx(Plus, { className: "w-4 h-4" }),
          t(`${prefix}.add`)
        ]
      }
    )
  ] });
}
export {
  ChecklistExpedicaoValidadeDestinosEditor as default
};
