import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useId, useMemo } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Label } from '@shared/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, } from '@shared/components/ui/select';
import { cn } from '@shared/lib/utils';
import SaidaDestinoSelect from '@transbordo/components/saida/SaidaDestinoSelect';
import { destinoKey } from '@transbordo/lib/saidaDestinos';
import { createTempItemId } from '@painel/lib/checklistExpedicaoConfig';
import { COLOR_COD_TEXT_CLASS, COLOR_COD_VALUES, PRAZO_DESTINO_ERROR, TESTE_NOME_MAX, VALIDADE_TESTES_PRAZO_MAX_DIAS, VALIDADE_TESTES_PRAZO_MIN_DIAS, calcularDataLimiteTestes, formatDataLimiteTestes, parsePrazoDias, validarPrazosPorDestino, } from '@painel/lib/validadeTestesTanque';
const COLOR_NONE = '__none__';
function emptyTeste() {
    return { key: createTempItemId(), nome: '', validade: '', dias: '' };
}
/** Data mínima já formatada, ou null enquanto validade ou prazo ainda não são válidos. */
function dataMinimaExecucao(validade, dias, language) {
    if (parsePrazoDias(validade) == null || parsePrazoDias(dias) == null)
        return null;
    return formatDataLimiteTestes(calcularDataLimiteTestes(dias, new Date(), validade), language);
}
/**
 * Destinos da verificação, cada um com Color Cod e a lista de testes
 * (nome, validade e prazo de verificação, em dias) que o checklist deve conferir.
 *
 * @param {{
 *   rows: Array<{
 *     key: string,
 *     destino: string,
 *     color_cod?: string,
 *     testes: Array<{ key: string, nome: string, validade: string|number, dias: string|number }>,
 *   }>,
 *   onChange: (next: Array<object>) => void,
 *   disabled?: boolean,
 *   showErrors?: boolean,
 * }} props
 */
export default function ChecklistExpedicaoValidadeDestinosEditor({ rows, onChange, disabled = false, showErrors = false, }) {
    const { t, i18n } = useTranslation();
    const baseId = useId();
    const prefix = 'painel.configuracao.checklistExpedicao.validadeTestes.destinos';
    const errorsByRow = useMemo(() => {
        const map = new Map();
        for (const err of validarPrazosPorDestino(rows).errors) {
            const teste = err.testeIndex == null ? null : rows[err.index]?.testes?.[err.testeIndex];
            const typedNome = String(teste?.nome ?? '').trim() !== '';
            const typedPrazo = String(teste?.dias ?? '').trim() !== '';
            const typedValidade = String(teste?.validade ?? '').trim() !== '';
            const visible = err.code === PRAZO_DESTINO_ERROR.DUPLICATE_DESTINO ||
                err.code === PRAZO_DESTINO_ERROR.DESTINO_INVALID ||
                err.code === PRAZO_DESTINO_ERROR.DUPLICATE_TESTE ||
                showErrors ||
                (err.code === PRAZO_DESTINO_ERROR.TESTE_PRAZO_INVALID && typedPrazo) ||
                (err.code === PRAZO_DESTINO_ERROR.TESTE_VALIDADE_INVALID && typedValidade) ||
                (err.code === PRAZO_DESTINO_ERROR.TESTE_NOME_LONG && typedNome);
            if (!visible)
                continue;
            const mapKey = err.testeIndex == null
                ? `${err.index}:${err.field}`
                : `${err.index}:${err.testeIndex}:${err.field}`;
            map.set(mapKey, err.code);
        }
        return map;
    }, [rows, showErrors]);
    const updateRow = (key, patch) => onChange(rows.map((row) => (row.key === key ? { ...row, ...patch } : row)));
    const updateTeste = (rowKey, testeKey, patch) => onChange(rows.map((row) => row.key === rowKey
        ? {
            ...row,
            testes: (row.testes || []).map((teste) => teste.key === testeKey ? { ...teste, ...patch } : teste),
        }
        : row));
    const removeRow = (key) => onChange(rows.filter((row) => row.key !== key));
    const addRow = () => onChange([
        ...rows,
        { key: createTempItemId(), destino: '', color_cod: '', testes: [emptyTeste()] },
    ]);
    const addTeste = (rowKey) => onChange(rows.map((row) => row.key === rowKey ? { ...row, testes: [...(row.testes || []), emptyTeste()] } : row));
    const removeTeste = (rowKey, testeKey) => onChange(rows.map((row) => row.key === rowKey
        ? { ...row, testes: (row.testes || []).filter((teste) => teste.key !== testeKey) }
        : row));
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
        return rows
            .filter((r) => r.key !== rowKey)
            .map((r) => destinoKey(r.destino))
            .filter((k) => k && k !== currentKey);
    };
    const testeNomeErrorText = (code) => {
        if (code === PRAZO_DESTINO_ERROR.DUPLICATE_TESTE)
            return t(`${prefix}.duplicateTeste`);
        if (code === PRAZO_DESTINO_ERROR.TESTE_NOME_LONG) {
            return t(`${prefix}.testeNomeLong`, { max: TESTE_NOME_MAX });
        }
        return t(`${prefix}.testeNomeRequired`);
    };
    const colorLabel = (value) => t(`${prefix}.colorOptions.${value}`, {
        defaultValue: value,
    });
    return (_jsxs("div", { className: "mt-5 border-t border-border pt-4", children: [_jsx("h3", { className: "text-sm font-semibold text-foreground", children: t(`${prefix}.title`) }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: t(`${prefix}.hint`) }), rows.length === 0 ? (_jsx("p", { className: "mt-3 rounded-lg border border-dashed border-border px-3 py-3 text-xs text-muted-foreground", children: t(`${prefix}.empty`) })) : (_jsx("ul", { className: "mt-3 space-y-3", children: rows.map((row, index) => {
                    const destinoError = errorsByRow.get(`${index}:destino`);
                    const testesError = errorsByRow.get(`${index}:testes`);
                    const colorId = `${baseId}-color-${row.key}`;
                    const colorValue = row.color_cod || '';
                    const colorClass = COLOR_COD_TEXT_CLASS[colorValue] || '';
                    const testes = row.testes || [];
                    return (_jsxs("li", { className: "rounded-lg border border-border bg-muted/20 p-3", children: [_jsxs("div", { className: "grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_11rem_auto] sm:items-start", children: [_jsxs("div", { className: "min-w-0", children: [_jsx(Label, { className: "text-xs font-medium", children: t(`${prefix}.destinoLabel`) }), _jsx("div", { className: "mt-1.5", children: _jsx(SaidaDestinoSelect, { allowBlank: false, excludeDestinoKeys: excludeDestinoKeysForRow(row.key, row.destino), value: row.destino, onChange: (destino) => updateRow(row.key, { destino }), disabled: disabled, placeholder: t(`${prefix}.destinoPlaceholder`), ariaLabel: t(`${prefix}.destinoLabel`), inputClassName: destinoError ? 'border-destructive' : '' }) }), destinoError ? (_jsx("p", { role: "alert", className: "mt-1 text-xs text-destructive", children: destinoErrorText(destinoError) })) : null] }), _jsxs("div", { children: [_jsx(Label, { htmlFor: colorId, className: "text-xs font-medium", children: t(`${prefix}.colorCodLabel`) }), _jsxs(Select, { value: colorValue || COLOR_NONE, disabled: disabled, onValueChange: (v) => updateRow(row.key, { color_cod: v === COLOR_NONE ? '' : v }), children: [_jsx(SelectTrigger, { id: colorId, className: cn('mt-1.5 h-9 font-semibold', colorClass), children: _jsx(SelectValue, { placeholder: t(`${prefix}.colorCodPlaceholder`) }) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: COLOR_NONE, className: "text-muted-foreground", children: t(`${prefix}.colorCodPlaceholder`) }), COLOR_COD_VALUES.map((value) => (_jsx(SelectItem, { value: value, className: cn('font-semibold', COLOR_COD_TEXT_CLASS[value]), children: colorLabel(value) }, value)))] })] })] }), _jsx(Button, { type: "button", variant: "ghost", size: "icon", className: "shrink-0 justify-self-end text-muted-foreground hover:text-destructive sm:mt-[1.625rem]", disabled: disabled, onClick: () => removeRow(row.key), "aria-label": t(`${prefix}.remove`), title: t(`${prefix}.remove`), children: _jsx(Trash2, { className: "w-4 h-4" }) })] }), _jsxs("div", { className: "mt-3 space-y-2 border-t border-border pt-3", children: [_jsx("p", { className: "text-xs font-semibold text-foreground", children: t(`${prefix}.testesTitle`) }), testes.length === 0 ? (_jsx("p", { role: testesError ? 'alert' : undefined, className: cn('rounded-md border border-dashed px-3 py-2 text-xs', testesError
                                            ? 'border-destructive/40 text-destructive'
                                            : 'border-border text-muted-foreground'), children: t(`${prefix}.testesRequired`) })) : (_jsx("ul", { className: "space-y-2", children: testes.map((teste, testeIndex) => {
                                            const nomeError = errorsByRow.get(`${index}:${testeIndex}:nome`);
                                            const validadeError = errorsByRow.get(`${index}:${testeIndex}:validade`);
                                            const prazoError = errorsByRow.get(`${index}:${testeIndex}:dias`);
                                            const nomeId = `${baseId}-nome-${teste.key}`;
                                            const validadeId = `${baseId}-validade-${teste.key}`;
                                            const prazoId = `${baseId}-prazo-${teste.key}`;
                                            const dataMinima = dataMinimaExecucao(teste.validade, teste.dias, i18n.language);
                                            const labelClass = testeIndex === 0
                                                ? 'text-xs font-medium sm:flex sm:min-h-8 sm:items-end'
                                                : 'text-xs font-medium sm:sr-only';
                                            const fieldClass = cn('h-9', testeIndex === 0 ? 'mt-1.5' : 'mt-1.5 sm:mt-0');
                                            return (_jsxs("li", { className: "space-y-1.5", children: [_jsxs("div", { className: "grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_7.5rem_9.5rem_auto] sm:items-start", children: [_jsxs("div", { className: "min-w-0", children: [_jsx(Label, { htmlFor: nomeId, className: labelClass, children: t(`${prefix}.testeNomeLabel`) }), _jsx(Input, { id: nomeId, value: teste.nome, maxLength: TESTE_NOME_MAX, disabled: disabled, placeholder: t(`${prefix}.testeNomePlaceholder`), onChange: (e) => updateTeste(row.key, teste.key, { nome: e.target.value }), "aria-invalid": Boolean(nomeError), className: cn(fieldClass, nomeError && 'border-destructive') }), nomeError ? (_jsx("p", { role: "alert", className: "mt-1 text-xs text-destructive", children: testeNomeErrorText(nomeError) })) : null] }), _jsxs("div", { children: [_jsx(Label, { htmlFor: validadeId, className: labelClass, children: t(`${prefix}.testeValidadeLabel`) }), _jsx(Input, { id: validadeId, type: "number", inputMode: "numeric", min: VALIDADE_TESTES_PRAZO_MIN_DIAS, max: VALIDADE_TESTES_PRAZO_MAX_DIAS, step: 1, value: teste.validade ?? '', disabled: disabled, onChange: (e) => updateTeste(row.key, teste.key, { validade: e.target.value }), "aria-invalid": Boolean(validadeError), className: cn(fieldClass, validadeError && 'border-destructive') }), validadeError ? (_jsx("p", { role: "alert", className: "mt-1 text-xs text-destructive", children: t('painel.configuracao.checklistExpedicao.validadeTestes.validadeInvalid', {
                                                                            min: VALIDADE_TESTES_PRAZO_MIN_DIAS,
                                                                            max: VALIDADE_TESTES_PRAZO_MAX_DIAS,
                                                                        }) })) : null] }), _jsxs("div", { children: [_jsx(Label, { htmlFor: prazoId, className: labelClass, children: t(`${prefix}.testePrazoLabel`) }), _jsx(Input, { id: prazoId, type: "number", inputMode: "numeric", min: VALIDADE_TESTES_PRAZO_MIN_DIAS, max: VALIDADE_TESTES_PRAZO_MAX_DIAS, step: 1, value: teste.dias, disabled: disabled, onChange: (e) => updateTeste(row.key, teste.key, { dias: e.target.value }), "aria-invalid": Boolean(prazoError), className: cn(fieldClass, prazoError && 'border-destructive') }), prazoError ? (_jsx("p", { role: "alert", className: "mt-1 text-xs text-destructive", children: t('painel.configuracao.checklistExpedicao.validadeTestes.prazoInvalid', {
                                                                            min: VALIDADE_TESTES_PRAZO_MIN_DIAS,
                                                                            max: VALIDADE_TESTES_PRAZO_MAX_DIAS,
                                                                        }) })) : null] }), _jsx(Button, { type: "button", variant: "ghost", size: "icon", className: cn('shrink-0 justify-self-end text-muted-foreground hover:text-destructive', testeIndex === 0 && 'sm:mt-[2.375rem]'), disabled: disabled, onClick: () => removeTeste(row.key, teste.key), "aria-label": t(`${prefix}.removeTeste`), title: t(`${prefix}.removeTeste`), children: _jsx(Trash2, { className: "w-4 h-4" }) })] }), _jsxs("p", { className: "text-xs text-muted-foreground", children: [t(`${prefix}.dataMinimaLabel`), ': ', _jsx("span", { className: cn('font-semibold tabular-nums', dataMinima ? 'text-emerald-800' : 'text-foreground'), children: dataMinima || '—' })] })] }, teste.key));
                                        }) })), _jsxs(Button, { type: "button", variant: "outline", size: "sm", className: "gap-2", onClick: () => addTeste(row.key), disabled: disabled, children: [_jsx(Plus, { className: "w-4 h-4" }), t(`${prefix}.addTeste`)] })] })] }, row.key));
                }) })), _jsxs(Button, { type: "button", variant: "outline", size: "sm", className: "mt-3 gap-2", onClick: addRow, disabled: disabled, children: [_jsx(Plus, { className: "w-4 h-4" }), t(`${prefix}.add`)] })] }));
}
