/**
 * Renderizadores de gráficos do relatório de Logística.
 * Desenha em canvas (~300 DPI) com unidades em mm e devolve PNG para o jsPDF.
 */

const PX_PER_MM = 12;
const FONT = '"Segoe UI", Inter, "Helvetica Neue", Helvetica, Arial, sans-serif';

const INK = '#1f2937';
const MUTED = '#64748b';
const SUBTLE = '#94a3b8';
const GRID = '#e2e8f0';
const TRACK = '#f1f5f9';
const META = '#dc2626';
const OK = '#059669';
const BAD = '#dc2626';

const ptToMm = (pt) => pt * 0.3528;

function rgbToCss(color) {
  if (Array.isArray(color)) return `rgb(${color[0]}, ${color[1]}, ${color[2]})`;
  return color || INK;
}

function lighten(color, amount = 0.35) {
  const rgb = Array.isArray(color)
    ? color
    : String(color || '')
        .replace('#', '')
        .match(/.{2}/g)
        ?.map((h) => parseInt(h, 16)) || [37, 99, 235];
  const mix = rgb.map((c) => Math.round(c + (255 - c) * amount));
  return `rgb(${mix[0]}, ${mix[1]}, ${mix[2]})`;
}

function fmtPct(value) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  const n = Math.round(Number(value) * 10) / 10;
  return `${Number.isInteger(n) ? n : n.toFixed(1).replace('.', ',')}%`;
}

function createSurface(wMm, hMm) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(wMm * PX_PER_MM);
  canvas.height = Math.round(hMm * PX_PER_MM);
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(PX_PER_MM, PX_PER_MM);
  ctx.textBaseline = 'middle';
  return { canvas, ctx };
}

function setFont(ctx, sizePt, weight = 400) {
  ctx.font = `${weight} ${ptToMm(sizePt)}px ${FONT}`;
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

/** Barra com cantos superiores arredondados e base reta. */
function topRoundedBarPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h));
  ctx.beginPath();
  ctx.moveTo(x, y + h);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h);
  ctx.closePath();
}

function wrapText(ctx, text, maxWidth, maxLines = 3) {
  const words = String(text || '—').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
    last = last.slice(0, -1);
  }
  kept[maxLines - 1] = `${last}…`;
  return kept;
}

function toPng(surface) {
  return surface.canvas.toDataURL('image/png');
}

/**
 * Gráfico de rosca com total ao centro e percentuais sobre as fatias.
 * @param {{ value: number, color: number[]|string }[]} slices
 */
export function renderDonutChart(slices, { sizeMm = 40, centerLabel = 'carregamentos' } = {}) {
  const surface = createSurface(sizeMm, sizeMm);
  if (!surface) return null;
  const { ctx } = surface;

  const cx = sizeMm / 2;
  const cy = sizeMm / 2;
  const outer = sizeMm * 0.47;
  const thickness = outer * 0.36;
  const mid = outer - thickness / 2;
  const items = (slices || []).filter((s) => (Number(s.value) || 0) > 0);
  const total = items.reduce((acc, s) => acc + Number(s.value), 0);

  ctx.lineWidth = thickness;
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.arc(cx, cy, mid, 0, Math.PI * 2);
  ctx.strokeStyle = TRACK;
  ctx.stroke();

  if (total > 0) {
    const gap = items.length > 1 ? 0.035 : 0;
    let angle = -Math.PI / 2;
    for (const slice of items) {
      const sweep = (Number(slice.value) / total) * Math.PI * 2;
      ctx.beginPath();
      ctx.arc(cx, cy, mid, angle + gap / 2, angle + sweep - gap / 2);
      ctx.strokeStyle = rgbToCss(slice.color);
      ctx.stroke();
      angle += sweep;
    }

    angle = -Math.PI / 2;
    setFont(ctx, 6.6, 700);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    for (const slice of items) {
      const sweep = (Number(slice.value) / total) * Math.PI * 2;
      if (sweep >= 0.42) {
        const a = angle + sweep / 2;
        const pct = (Number(slice.value) / total) * 100;
        ctx.fillText(fmtPct(pct), cx + Math.cos(a) * mid, cy + Math.sin(a) * mid);
      }
      angle += sweep;
    }
  }

  ctx.textAlign = 'center';
  ctx.fillStyle = total > 0 ? INK : SUBTLE;
  setFont(ctx, 17, 700);
  ctx.fillText(total > 0 ? String(total) : '—', cx, cy - 1.3);
  ctx.fillStyle = MUTED;
  setFont(ctx, 5.8, 500);
  ctx.fillText(total > 0 ? centerLabel : 'sem dados', cx, cy + 3.6);

  return toPng(surface);
}

function accumulatedPct(series) {
  let total = 0;
  let atrasos = 0;
  for (const m of series || []) {
    if (!(m?.total > 0)) continue;
    total += Number(m.total) || 0;
    atrasos += Number(m.atrasos) || 0;
  }
  return total > 0 ? ((total - atrasos) / total) * 100 : null;
}

/**
 * Barras verticais mensais (% desempenho) com linha de meta.
 * Barra verde quando atinge a meta; vermelha quando fica abaixo.
 */
export function renderMonthlyPerformanceChart(
  series,
  { widthMm = 176, heightMm = 82, meta = 90 } = {}
) {
  const surface = createSurface(widthMm, heightMm);
  if (!surface) return null;
  const { ctx } = surface;
  const data = series || [];

  const padL = 11;
  const padR = 3;
  const padT = 13;
  const padB = 8;
  const plotX = padL;
  const plotY = padT;
  const plotW = widthMm - padL - padR;
  const plotH = heightMm - padT - padB;
  const yOf = (pct) => plotY + plotH - (Math.max(0, Math.min(100, pct)) / 100) * plotH;

  // Cabeçalho: legenda + resumo anual
  const withData = data.filter((m) => m?.value != null && m.total > 0);
  const inMeta = withData.filter((m) => Number(m.value) >= meta).length;
  const acumulado = accumulatedPct(data);

  let lx = 0;
  const ly = 3.2;
  const legend = [
    { kind: 'box', color: OK, label: 'Atingiu a meta' },
    { kind: 'box', color: BAD, label: 'Abaixo da meta' },
    { kind: 'dash', color: META, label: `Meta: ${meta}%` },
  ];
  setFont(ctx, 6.4, 500);
  ctx.textAlign = 'left';
  for (const item of legend) {
    if (item.kind === 'box') {
      ctx.fillStyle = item.color;
      roundRectPath(ctx, lx, ly - 1.3, 2.6, 2.6, 0.6);
      ctx.fill();
    } else {
      ctx.strokeStyle = item.color;
      ctx.lineWidth = 0.4;
      ctx.setLineDash([1, 0.7]);
      ctx.beginPath();
      ctx.moveTo(lx, ly);
      ctx.lineTo(lx + 4, ly);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const offset = item.kind === 'box' ? 3.6 : 5;
    ctx.fillStyle = MUTED;
    ctx.fillText(item.label, lx + offset, ly);
    lx += offset + ctx.measureText(item.label).width + 5;
  }

  const summary = [
    `Acumulado: ${fmtPct(acumulado)}`,
    `Meses na meta: ${inMeta} de ${withData.length}`,
  ];
  ctx.textAlign = 'right';
  let sx = widthMm;
  for (let i = summary.length - 1; i >= 0; i -= 1) {
    setFont(ctx, 6.4, 600);
    const w = ctx.measureText(summary[i]).width + 4;
    const chipX = sx - w;
    ctx.fillStyle = '#f1f5f9';
    roundRectPath(ctx, chipX, ly - 2.1, w, 4.2, 2.1);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.textAlign = 'center';
    ctx.fillText(summary[i], chipX + w / 2, ly);
    sx = chipX - 2;
  }

  // Grade
  setFont(ctx, 5.8, 400);
  ctx.textAlign = 'right';
  for (let tick = 0; tick <= 100; tick += 20) {
    const yy = yOf(tick);
    ctx.strokeStyle = tick === 0 ? '#cbd5e1' : GRID;
    ctx.lineWidth = tick === 0 ? 0.3 : 0.18;
    ctx.beginPath();
    ctx.moveTo(plotX, yy);
    ctx.lineTo(plotX + plotW, yy);
    ctx.stroke();
    ctx.fillStyle = SUBTLE;
    ctx.fillText(`${tick}%`, plotX - 1.6, yy);
  }

  // Barras
  const n = Math.max(1, data.length || 12);
  const slot = plotW / n;
  const barW = Math.min(9, slot * 0.58);
  data.forEach((item, i) => {
    const cx = plotX + slot * i + slot / 2;
    const hasData = item?.value != null && item.total > 0;

    ctx.textAlign = 'center';
    setFont(ctx, 6, hasData ? 600 : 400);
    ctx.fillStyle = hasData ? MUTED : SUBTLE;
    ctx.fillText(String(item?.monthLabel || ''), cx, plotY + plotH + 4);

    if (!hasData) {
      setFont(ctx, 6, 400);
      ctx.fillStyle = SUBTLE;
      ctx.fillText('—', cx, plotY + plotH - 2.5);
      return;
    }

    const value = Number(item.value);
    const top = yOf(value);
    const h = Math.max(0.6, plotY + plotH - top);
    const base = value >= meta ? OK : BAD;
    const grad = ctx.createLinearGradient(0, top, 0, plotY + plotH);
    grad.addColorStop(0, base);
    grad.addColorStop(1, lighten(base, 0.35));
    ctx.fillStyle = grad;
    topRoundedBarPath(ctx, cx - barW / 2, top, barW, h, 1.3);
    ctx.fill();

    setFont(ctx, 6.2, 700);
    ctx.fillStyle = INK;
    ctx.fillText(fmtPct(value), cx, top - 2.2);
  });

  // Linha de meta (por cima das barras)
  const metaY = yOf(meta);
  ctx.strokeStyle = META;
  ctx.lineWidth = 0.38;
  ctx.setLineDash([1.6, 1]);
  ctx.beginPath();
  ctx.moveTo(plotX, metaY);
  ctx.lineTo(plotX + plotW, metaY);
  ctx.stroke();
  ctx.setLineDash([]);

  return toPng(surface);
}

/**
 * Barras horizontais de justificativas (ordenadas desc. pelo chamador).
 * @returns {{ dataUrl: string, heightMm: number }|null}
 */
export function renderJustificativasChart(items, { widthMm = 176, color = [37, 99, 235] } = {}) {
  const list = items || [];
  const labelW = 64;
  const valueW = 20;
  const lineH = 3.1;
  const padY = 2;

  const probe = createSurface(1, 1);
  if (!probe) return null;
  setFont(probe.ctx, 6.8, 500);
  const rows = list.map((item) => {
    const lines = wrapText(probe.ctx, item.label || item.motivo || '—', labelW - 8, 3);
    return { item, lines, h: Math.max(8.5, lines.length * lineH + 4) };
  });
  const heightMm = Math.max(14, rows.reduce((acc, r) => acc + r.h, 0) + padY * 2);

  const surface = createSurface(widthMm, heightMm);
  if (!surface) return null;
  const { ctx } = surface;

  if (!rows.length) {
    setFont(ctx, 7.5, 400);
    ctx.textAlign = 'center';
    ctx.fillStyle = MUTED;
    ctx.fillText('Nenhuma justificativa registrada no período.', widthMm / 2, heightMm / 2);
    return { dataUrl: toPng(surface), heightMm };
  }

  const maxVal = Math.max(1, ...list.map((i) => Number(i.count) || 0));
  const barX = labelW;
  const barMaxW = widthMm - labelW - valueW;
  const css = rgbToCss(color);
  let y = padY;

  rows.forEach(({ item, lines, h }, idx) => {
    const cy = y + h / 2;

    if (idx > 0) {
      ctx.strokeStyle = TRACK;
      ctx.lineWidth = 0.2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(widthMm, y);
      ctx.stroke();
    }

    // Posição no ranking
    ctx.fillStyle = idx === 0 ? css : '#f1f5f9';
    ctx.beginPath();
    ctx.arc(2.6, cy, 2.3, 0, Math.PI * 2);
    ctx.fill();
    setFont(ctx, 5.8, 700);
    ctx.textAlign = 'center';
    ctx.fillStyle = idx === 0 ? '#ffffff' : MUTED;
    ctx.fillText(String(idx + 1), 2.6, cy);

    setFont(ctx, 6.8, 500);
    ctx.textAlign = 'left';
    ctx.fillStyle = INK;
    const textTop = cy - ((lines.length - 1) * lineH) / 2;
    lines.forEach((line, li) => ctx.fillText(line, 7, textTop + li * lineH));

    const barH = 4.2;
    ctx.fillStyle = TRACK;
    roundRectPath(ctx, barX, cy - barH / 2, barMaxW, barH, barH / 2);
    ctx.fill();

    const w = Math.max(barH, ((Number(item.count) || 0) / maxVal) * barMaxW);
    const grad = ctx.createLinearGradient(barX, 0, barX + w, 0);
    grad.addColorStop(0, lighten(color, 0.25));
    grad.addColorStop(1, css);
    ctx.fillStyle = grad;
    roundRectPath(ctx, barX, cy - barH / 2, w, barH, barH / 2);
    ctx.fill();

    ctx.textAlign = 'left';
    setFont(ctx, 7.4, 700);
    ctx.fillStyle = INK;
    const countText = String(Math.round(Number(item.count) || 0));
    const vx = barX + barMaxW + 2.4;
    ctx.fillText(countText, vx, cy);
    const cw = ctx.measureText(countText).width;
    setFont(ctx, 5.8, 500);
    ctx.fillStyle = SUBTLE;
    ctx.fillText(fmtPct(item.percent), vx + cw + 1.2, cy);

    y += h;
  });

  return { dataUrl: toPng(surface), heightMm };
}
