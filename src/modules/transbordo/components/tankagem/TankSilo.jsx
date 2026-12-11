import { Eye, Lock, Pencil } from "lucide-react";
import { formatVolume, formatPercent } from "@transbordo/lib/format";

export default function TankSilo({
  tanka,
  capacidade,
  volume,
  produto,
  fillColor,
  observacao,
  bloqueadoVolume = 0,
  bloqueioMotivo = "",
  onView,
  onEdit,
}) {
  const pct = capacidade > 0 ? (volume / capacidade) * 100 : 0;
  const pctClamped = Math.min(pct, 100);
  const hasBloqueado = Number(bloqueadoVolume) > 0;
  const bloqueioTitle = bloqueioMotivo
    ? `Saldo bloqueado (${formatVolume(bloqueadoVolume)} L): ${bloqueioMotivo}`
    : `Saldo bloqueado: ${formatVolume(bloqueadoVolume)} L`;

  return (
    <div className="flex flex-col items-center">
      <div
        className={`relative w-24 h-44 rounded-[2rem] border-2 bg-card overflow-hidden ${
          hasBloqueado
            ? "border-red-400 dark:border-red-700"
            : "border-border"
        }`}
      >
        <div
          className="absolute bottom-0 left-0 right-0 transition-all duration-500"
          style={{
            height: `${pctClamped}%`,
            backgroundColor: fillColor || "#E5E7EB",
          }}
        />
        {hasBloqueado && (
          <span
            className="absolute top-2 right-2 z-20 inline-flex items-center justify-center w-5 h-5 rounded-full bg-red-600 text-white shadow-sm"
            title={bloqueioTitle}
            aria-label={bloqueioTitle}
          >
            <Lock className="w-3 h-3" />
          </span>
        )}
        <div className="absolute inset-0 flex flex-col items-center justify-center z-10">
          <span className="text-sm font-bold text-foreground">
            {formatVolume(volume)} L
          </span>
          <span className="text-xs text-foreground/80">
            {formatPercent(pct)}%
          </span>
        </div>
      </div>

      <div className="text-center mt-2 space-y-0.5 w-full">
        <div className="flex items-center justify-center gap-1.5 min-w-0">
          <p className="text-sm font-bold text-foreground truncate">
            {tanka || "—"}
          </p>
          {onView && (
            <button
              type="button"
              onClick={onView}
              className="shrink-0 text-muted-foreground hover:text-primary transition-colors p-0.5"
              title="Visualizar tanka"
              aria-label={`Visualizar ${tanka || "tanka"}`}
            >
              <Eye className="w-3.5 h-3.5" />
            </button>
          )}
          {onEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="shrink-0 text-muted-foreground hover:text-primary transition-colors p-0.5"
              title="Editar observação"
              aria-label={`Editar observação de ${tanka || "tanka"}`}
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
        <p className="text-xs text-foreground truncate">{produto || "—"}</p>
        {hasBloqueado && (
          <span
            className="mt-1 inline-flex items-center gap-1 max-w-full rounded-full bg-red-100 dark:bg-red-950/60 px-2 py-0.5 text-[10px] font-semibold leading-snug text-red-700 dark:text-red-300"
            title={bloqueioTitle}
          >
            <Lock className="w-2.5 h-2.5 shrink-0" />
            <span className="truncate">Bloq: {formatVolume(bloqueadoVolume)} L</span>
          </span>
        )}
        {String(observacao || "").trim() ? (
          <span
            className="mt-1 inline-flex max-w-full rounded-full bg-orange-100 px-2 py-0.5 text-[10px] font-semibold leading-snug text-orange-800 line-clamp-2"
            title={String(observacao).trim()}
          >
            {String(observacao).trim()}
          </span>
        ) : null}
      </div>
    </div>
  );
}
