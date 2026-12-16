import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { QRCodeSVG } from 'qrcode.react';
import { useTranslation } from 'react-i18next';
import { formatEtiquetaDate, formatEtiquetaEmbalagemPlaca, getVerticalEtiquetaLayout, partitionEtiquetaCampos, resolveEtiquetaFieldsScale, resolveEtiquetaProductTitleFont, } from '@transbordo/lib/etiquetaConfig';
function FieldRow({ label, value, wrap = false, stacked = false, fill = false, emphasis = false, flow = false, center = false, valueOnly = false, scale = null, }) {
    const scaledStyle = scale
        ? { fontSize: `${scale.previewPx}px`, lineHeight: scale.lineHeight }
        : undefined;
    if (center || valueOnly) {
        const sizeClass = center
            ? (emphasis ? 'text-[15px]' : 'text-[13px]')
            : scale
                ? ''
                : fill
                    ? (emphasis ? 'text-[14px] leading-snug' : 'text-[12px] leading-snug')
                    : (emphasis ? 'text-[12px] leading-tight' : 'text-[10px] leading-tight');
        return (_jsx("div", { className: `w-full min-w-0 leading-snug ${center ? 'text-center uppercase font-extrabold' : 'text-left font-bold'} ${sizeClass}`, style: scaledStyle, children: _jsx("span", { className: center ? '' : (wrap || fill ? 'whitespace-normal break-words' : 'truncate block'), children: value }) }));
    }
    if (flow) {
        const size = fill
            ? (emphasis ? 'text-[14px] leading-snug' : 'text-[12px] leading-snug')
            : (emphasis ? 'text-[12px] leading-tight' : 'text-[10px] leading-snug');
        return (_jsxs("p", { className: `w-full min-w-0 text-left ${scale ? '' : size}`, style: scaledStyle, children: [_jsx("span", { className: "font-extrabold uppercase", children: label }), _jsx("span", { className: "font-normal text-black/80", children: " \u2022 " }), _jsx("span", { className: "font-normal", children: value })] }));
    }
    if (stacked) {
        return (_jsxs("div", { className: "min-w-0", children: [_jsx("div", { className: `font-extrabold uppercase leading-none tracking-wide ${emphasis ? 'text-[10px]' : 'text-[8px]'}`, children: label }), _jsx("div", { className: `font-normal leading-tight truncate mt-[1px] ${emphasis ? 'text-[12px]' : 'text-[10px]'}`, children: value })] }));
    }
    const alignClass = wrap || fill ? 'items-start' : 'items-baseline';
    const sizeClass = scale
        ? alignClass
        : fill
            ? (emphasis ? `w-full text-[14px] ${alignClass} leading-snug` : `w-full text-[12px] ${alignClass} leading-snug`)
            : emphasis
                ? `text-[12px] ${alignClass} ${wrap ? 'leading-tight' : 'leading-tight'}`
                : `text-[10px] ${alignClass} ${wrap ? 'leading-snug' : 'leading-tight'}`;
    return (_jsxs("div", { className: `flex gap-1 min-w-0 shrink-0 ${fill || scale ? 'w-full' : ''} ${sizeClass}`, style: scaledStyle, children: [_jsx("span", { className: "font-extrabold uppercase shrink-0", children: label }), _jsx("span", { className: "font-normal text-black/80 shrink-0", children: "\u2022" }), _jsx("span", { className: `font-normal min-w-0 flex-1 ${fill || wrap ? 'whitespace-normal break-words' : 'truncate'}`, children: value })] }));
}
function formatWeight(n, decimals = 3) {
    const value = Number(n) || 0;
    if (decimals <= 0)
        return `${Math.round(value)}`;
    return value.toFixed(decimals);
}
function WeightTable({ layout, t, v, compact = false, weightDecimals = 3, spaced = false }) {
    if (layout.weights.length === 0)
        return null;
    return (_jsx("table", { className: `w-full border-collapse shrink-0 ${compact ? 'mt-1 text-[8px]' : spaced ? 'mt-1 text-[9px]' : 'mt-0.5 text-[9px]'}`, children: _jsx("tbody", { children: layout.weights.map((w, i) => (_jsxs("tr", { children: [i === 0 && (_jsx("td", { rowSpan: layout.weights.length, className: "border border-black px-1 py-0.5 font-extrabold uppercase text-center w-[28%]", children: t('pdf.label.mass') })), _jsx("td", { className: "border border-black px-1 py-0.5 font-bold uppercase w-[38%]", children: w.key === 'peso_bruto' ? t('pdf.label.grossWeight') : t('pdf.label.netWeight') }), _jsx("td", { className: "border border-black px-1 py-0.5 font-extrabold text-right", children: w.key === 'peso_bruto'
                            ? `${formatWeight(v.gross_weight, weightDecimals)} kg`
                            : `${formatWeight(v.net_weight, weightDecimals)} kg` })] }, w.key))) }) }));
}
export default function EtiquetaPreview({ campos, values, dateFormat = 'dmy', orientation = 'horizontal', consultaPath = '/consulta', className = '', chrome = true, weightDecimals = 3, emphasis = false, convencional = false, }) {
    const { t, i18n } = useTranslation();
    const layout = partitionEtiquetaCampos(campos);
    const verticalLayout = getVerticalEtiquetaLayout(campos);
    const dataLayout = layout.dataLayout || { mode: 'stack', left: layout.dataRows || [], right: [] };
    const v = values || {};
    const vertical = orientation === 'vertical';
    const convencionalVertical = vertical && convencional;
    const split = dataLayout.mode === 'split';
    const dense = split || dataLayout.left.length >= 4;
    const fieldsCount = vertical
        ? (verticalLayout.dataRows?.length || 0)
        : (dataLayout.left?.length || 0);
    const fieldsScale = resolveEtiquetaFieldsScale(fieldsCount, { emphasis });
    const productTitle = resolveEtiquetaProductTitleFont(v.product, {
        dense,
        emphasis,
        vertical,
    });
    const dataValue = (key) => {
        switch (key) {
            case 'id':
                return v.op_number || '—';
            case 'lote':
                return v.lot || '—';
            case 'fabricacao':
                // Sem data de fabricação preenchida → em branco (não usa recebimento).
                if (!v.manufactureDate)
                    return '';
                return formatEtiquetaDate(v.manufactureDate, dateFormat, i18n.language);
            case 'data_envase':
                if (convencional && !v.fillingDate)
                    return '';
                return formatEtiquetaDate(v.fillingDate, dateFormat, i18n.language);
            case 'validade':
                if (!v.expiryDate)
                    return '';
                return formatEtiquetaDate(v.expiryDate, dateFormat, i18n.language);
            case 'cliente':
                return v.client || '—';
            case 'volume':
                return v.volume != null ? `${v.volume} L` : '—';
            case 'responsavel_tecnico':
                return v.responsavel_tecnico || '—';
            default:
                return '—';
        }
    };
    const dataLabel = (key) => {
        const map = {
            id: t('pdf.label.ref'),
            lote: t('pdf.label.lot'),
            fabricacao: t('pdf.label.manufacture'),
            data_envase: t('pdf.label.fillingDate', { defaultValue: 'DATA ENVASE' }),
            validade: t('pdf.label.expiry'),
            cliente: t('pdf.label.client'),
            volume: t('pdf.label.volume', { defaultValue: 'VOLUME' }),
            responsavel_tecnico: t('pdf.label.technicalManager', { defaultValue: 'RESP. TÉC.' }),
        };
        return map[key] || key;
    };
    const wrapKey = (key) => vertical || key === 'responsavel_tecnico' || key === 'cliente';
    const renderRows = (rows, stacked = false, { scaled = false } = {}) => rows.map((row) => (_jsx(FieldRow, { stacked: stacked && row.key !== 'cliente', fill: vertical, wrap: wrapKey(row.key), emphasis: emphasis, center: convencionalVertical && row.key === 'cliente', valueOnly: row.key === 'cliente' && !(convencionalVertical), flow: row.key === 'responsavel_tecnico', scale: scaled && !stacked ? fieldsScale : null, label: dataLabel(row.key), value: dataValue(row.key) }, row.key)));
    const placaBarril = formatEtiquetaEmbalagemPlaca(v.container_number, v.barril_number);
    // Preferir `embalagem` já formatada (sem "10 x" em tambor/bombona/IBC).
    const embalagemFmt = String(v.embalagem || '').trim();
    const embalagem = convencionalVertical
        ? (embalagemFmt || placaBarril || '—')
        : (embalagemFmt
            || (v.barril_number
                ? `${v.container_number || ''} (${v.barril_number})`
                : v.container_number || v.packaging_type || '—'));
    const qrUrl = `${(import.meta.env.VITE_APP_URL || window.location.origin).replace(/\/+$/, '')}${consultaPath}/${v.publicToken || 'preview'}`;
    const showEmbalagem = vertical ? verticalLayout.showEmbalagem : layout.showEmbalagem;
    const packaging = showEmbalagem && (convencionalVertical ? (_jsx("div", { className: "w-full shrink-0 text-center font-extrabold leading-tight text-[16px] tracking-wide", children: embalagem })) : (_jsxs("div", { className: `uppercase flex gap-1 shrink-0 min-w-0 ${vertical ? `w-full items-start leading-snug ${emphasis ? 'text-[14px]' : 'text-[12px]'}` : `${emphasis ? 'text-[12px]' : 'text-[10px]'} mt-0.5 items-baseline`}`, children: [_jsx("span", { className: "font-extrabold shrink-0", children: t('pdf.label.packaging') }), _jsx("span", { className: "font-normal text-black/80 shrink-0", children: "\u2022" }), _jsx("span", { className: `font-bold min-w-0 flex-1 ${vertical ? 'whitespace-normal break-words' : 'truncate text-[11px]'}`, children: embalagem })] })));
    const qrBlock = (vertical ? verticalLayout.showQr : layout.showQr) && (_jsxs("div", { className: `shrink-0 flex flex-col items-center ${vertical ? 'w-full py-1' : 'w-[88px] border-l border-black pl-2'}`, children: [!vertical && layout.showId && (_jsxs("div", { className: "font-bold text-[10px] self-start", children: [t('pdf.label.ref'), ": ", v.op_number || '—'] })), _jsx("div", { className: "flex items-center justify-center py-0.5", children: _jsx(QRCodeSVG, { value: qrUrl, size: vertical ? 88 : dense ? 64 : 72, level: "M", bgColor: "#ffffff", fgColor: "#000000" }) }), _jsx("div", { className: `font-bold uppercase text-center leading-tight ${vertical ? 'text-[7px]' : 'text-[6px]'}`, children: t('pdf.label.qrHint') })] }));
    return (_jsxs("div", { className: `flex flex-col items-center gap-3 ${className}`, children: [chrome && (_jsx("p", { className: "text-xs font-medium text-muted-foreground uppercase tracking-wide", children: t('painel.configuracao.etiquetas.previewTitle') })), _jsx("div", { className: "bg-white text-black border border-black shadow-lg origin-top", style: vertical
                    ? { width: 200, height: 420, padding: '7px 8px' }
                    : { width: 420, height: 200, padding: '5px 12px', overflow: 'hidden' }, children: vertical ? (_jsxs("div", { className: "flex h-full min-h-0 w-full flex-col", children: [verticalLayout.showNome && (_jsx("div", { className: "font-extrabold leading-tight text-center shrink-0 line-clamp-4 pb-1.5 mb-1 border-b border-black", style: { fontSize: `${productTitle.previewPx}px` }, children: productTitle.display || '—' })), _jsxs("div", { className: `flex min-h-0 flex-1 flex-col justify-between ${emphasis ? 'gap-1.5' : 'gap-1'}`, children: [_jsx("div", { className: `flex w-full flex-1 flex-col justify-evenly ${emphasis ? 'gap-1.5' : 'gap-0.5'}`, children: renderRows(verticalLayout.dataRows, false, { scaled: true }) }), qrBlock, _jsxs("div", { className: "flex w-full shrink-0 flex-col justify-evenly gap-1", children: [verticalLayout.weights.map((w) => (_jsx(FieldRow, { fill: true, wrap: true, emphasis: emphasis, label: w.key === 'peso_bruto' ? t('pdf.label.grossWeight') : t('pdf.label.netWeight'), value: w.key === 'peso_bruto'
                                                ? `${formatWeight(v.gross_weight, weightDecimals)} kg`
                                                : `${formatWeight(v.net_weight, weightDecimals)} kg` }, w.key))), packaging] })] })] })) : (_jsxs("div", { className: "flex h-full flex-col min-h-0", children: [_jsxs("div", { className: "flex min-h-0 flex-1 overflow-hidden", children: [_jsxs("div", { className: "flex-1 flex flex-col pr-2 min-w-0 overflow-hidden", children: [layout.showNome && (_jsx("div", { className: "font-extrabold leading-tight shrink-0 line-clamp-2 max-w-full break-words", style: { fontSize: `${productTitle.previewPx}px` }, children: productTitle.display || '—' })), _jsxs("div", { className: "flex flex-1 gap-2 min-h-0 overflow-hidden pt-1", children: [_jsx("div", { className: "flex-1 flex flex-col min-w-0 justify-between gap-0 pb-1", children: renderRows(dataLayout.left, false, { scaled: true }) }), split && dataLayout.right.length > 0 && (_jsx("div", { className: "w-[34%] shrink-0 flex flex-col justify-start gap-1.5 min-w-0", children: renderRows(dataLayout.right, true) }))] })] }), qrBlock] }), _jsx(WeightTable, { layout: layout, t: t, v: v, weightDecimals: weightDecimals, spaced: emphasis }), packaging] })) }), chrome && (_jsx("p", { className: "text-[11px] text-muted-foreground", children: vertical
                    ? t('painel.configuracao.etiquetas.previewHintVertical')
                    : t('painel.configuracao.etiquetas.previewHint') }))] }));
}
