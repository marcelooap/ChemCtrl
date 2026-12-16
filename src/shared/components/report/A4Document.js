import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { forwardRef } from "react";
import "./a4-document.css";
/**
 * Blocos reutilizáveis para relatórios A4 imprimíveis.
 *
 * Espelham a estrutura dos PDFs jsPDF do sistema (título + régua azul,
 * seções com barra de destaque, grade de informações, tabelas zebradas e
 * rodapé), de modo que documentos HTML e PDFs mantenham a mesma identidade.
 */
/** Container da tela de visualização: fundo cinza + folha centralizada. */
export function A4Viewer({ toolbar, children }) {
    return (_jsxs("div", { className: "a4-viewer", children: [toolbar ? _jsx("div", { className: "a4-toolbar a4-no-print", children: toolbar }) : null, children] }));
}
/** Folha A4 propriamente dita. */
export const A4Sheet = forwardRef(function A4Sheet({ children }, ref) {
    return (_jsx("article", { ref: ref, className: "a4-sheet", children: children }));
});
export function ReportHeader({ organization, title, subtitle, subtitleAside, logoSrc, aside, }) {
    const hasMeta = Boolean(subtitle || subtitleAside);
    return (_jsxs(_Fragment, { children: [_jsxs("header", { className: "a4-header", children: [_jsxs("div", { children: [organization ? _jsx("p", { className: "a4-header__org", children: organization }) : null, _jsx("h1", { className: "a4-header__title", children: title })] }), _jsxs("div", { className: "a4-header__aside", children: [logoSrc ? _jsx("img", { className: "a4-header__logo", src: logoSrc, alt: "" }) : null, aside] })] }), hasMeta ? (_jsxs("div", { className: "a4-header__meta", children: [subtitle ? (_jsx("div", { className: "a4-header__subtitle", children: subtitle })) : (_jsx("div", {})), subtitleAside ? (_jsx("div", { className: "a4-header__subtitle-aside", children: subtitleAside })) : null] })) : null, _jsx("div", { className: "a4-header__rule" })] }));
}
const BADGE_VARIANTS = new Set(["success", "danger", "neutral"]);
/** Selo compacto para destacar um estado dentro do documento. */
export function ReportBadge({ variant = "neutral", children }) {
    const safe = BADGE_VARIANTS.has(variant) ? variant : "neutral";
    return _jsx("span", { className: `a4-badge a4-badge--${safe}`, children: children });
}
export function ReportSection({ title, children }) {
    return (_jsxs("section", { className: "a4-section", children: [title ? _jsx("h2", { className: "a4-section__title", children: title }) : null, children] }));
}
/**
 * Grade rotulada de informações.
 * @param {{
 *   items: Array<{ label: string, value: import('react').ReactNode }>,
 *   columns?: number,
 *   centered?: boolean,
 * }} props
 */
export function ReportInfoGrid({ items, columns = 3, centered = false }) {
    const visible = (items || []).filter(Boolean);
    if (visible.length === 0)
        return null;
    // Completa a última linha com células vazias para as bordas internas
    // continuarem até a borda direita (ex.: 9 itens em 6 colunas).
    const remainder = visible.length % columns;
    const padCount = remainder === 0 ? 0 : columns - remainder;
    const cells = [
        ...visible.map((item) => ({ kind: "item", item })),
        ...Array.from({ length: padCount }, () => ({ kind: "empty" })),
    ];
    return (_jsx("div", { className: [
            "a4-grid",
            columns >= 5 ? "a4-grid--compact" : "",
            centered ? "a4-grid--centered" : "",
        ]
            .filter(Boolean)
            .join(" "), style: { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }, children: cells.map((cell, index) => {
            const isFirstCol = index % columns === 0;
            const isFirstRow = index < columns;
            const className = [
                "a4-grid__cell",
                isFirstCol ? "a4-grid__cell--first-col" : "",
                isFirstRow ? "a4-grid__cell--first-row" : "",
                cell.kind === "empty" ? "a4-grid__cell--empty" : "",
            ]
                .filter(Boolean)
                .join(" ");
            if (cell.kind === "empty") {
                return (_jsx("div", { className: className, "aria-hidden": "true" }, `empty-${index}`));
            }
            return (_jsxs("div", { className: className, children: [_jsx("div", { className: "a4-grid__label", children: cell.item.label }), _jsx("div", { className: "a4-grid__value", children: cell.item.value ?? "-" })] }, `${cell.item.label}-${index}`));
        }) }));
}
/**
 * Tabela de documento.
 * @param {{
 *   columns: Array<{
 *     key: string,
 *     label: string,
 *     align?: 'left'|'right'|'center',
 *     width?: string,
 *     nowrap?: boolean,
 *   }>,
 *   rows: Array<Record<string, import('react').ReactNode>>
 * }} props
 */
export function ReportTable({ columns, rows }) {
    const cellClass = (col) => [
        col.align === "right"
            ? "a4-align-right"
            : col.align === "center"
                ? "a4-align-center"
                : "",
        col.nowrap ? "a4-nowrap" : "",
    ]
        .filter(Boolean)
        .join(" ") || undefined;
    return (_jsxs("table", { className: "a4-table", children: [_jsx("thead", { children: _jsx("tr", { children: columns.map((col) => (_jsx("th", { className: cellClass(col), style: { width: col.width }, children: col.label }, col.key))) }) }), _jsx("tbody", { children: rows.map((row, index) => (_jsx("tr", { children: columns.map((col) => (_jsx("td", { className: cellClass(col), children: row[col.key] ?? "-" }, col.key))) }, row.__key ?? index))) })] }));
}
export function ReportNote({ children }) {
    return _jsx("div", { className: "a4-note", children: children });
}
/**
 * Área de assinaturas. O nome fica acima da linha, para que a rubrica seja
 * lançada sobre ele; o papel de quem assina fica abaixo.
 * @param {{ signatures: Array<{ role: string, name?: string, hint?: string }> }} props
 */
export function ReportSignatures({ signatures }) {
    const visible = (signatures || []).filter(Boolean);
    if (visible.length === 0)
        return null;
    // Uma assinatura sozinha não deve esticar por toda a largura da folha.
    const columns = visible.length === 1
        ? "minmax(0, 75mm)"
        : `repeat(${visible.length}, minmax(0, 1fr))`;
    return (_jsx("div", { className: "a4-signatures", style: { gridTemplateColumns: columns }, children: visible.map((item) => (_jsxs("div", { className: "a4-signature", children: [_jsx("div", { className: "a4-signature__name", children: item.name || "\u00a0" }), _jsxs("div", { className: "a4-signature__line", children: [_jsx("div", { className: "a4-signature__role", children: item.role }), item.hint ? _jsx("div", { className: "a4-signature__hint", children: item.hint }) : null] })] }, item.role))) }));
}
export function ReportFooter({ left, right }) {
    return (_jsxs("footer", { className: "a4-footer", children: [_jsx("span", { children: left }), _jsx("span", { children: right })] }));
}
