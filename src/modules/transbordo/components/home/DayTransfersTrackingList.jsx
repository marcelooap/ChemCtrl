import { ArrowRight } from "lucide-react";
import { formatVolume } from "@transbordo/lib/format";
import { labelTipoEmbalagem } from "@transbordo/lib/tiposEmbalagem";

const ORIGEM_LABELS = {
  entrada: "Granel",
  granel: "Granel",
  tanka: "Tanka",
  vasilhame: "Vasilhame",
  embalado: "Embalado",
};

function labelOrigemTipo(tipo) {
  const key = String(tipo || "").trim().toLowerCase();
  if (!key) return "Granel";
  return ORIGEM_LABELS[key] || tipo;
}

function labelDestinoTipo(tipoEmbalagem) {
  const raw = String(tipoEmbalagem || "").trim();
  if (!raw) return "—";
  const lower = raw.toLowerCase();
  if (lower === "tankagem" || lower === "tanka") return "Tanka";
  if (lower === "vasilhame" || lower === "vasilhames") return "Vasilhame";
  if (lower.includes("ibc") || lower.includes("one way")) return "IBC";
  if (lower.includes("bombona")) return "Bombona";
  if (lower.includes("tambor")) return "Tambor";
  return labelTipoEmbalagem(raw) || raw;
}

function uniqueLabels(labels) {
  const seen = new Set();
  const out = [];
  for (const label of labels) {
    const key = String(label || "").trim();
    if (!key || key === "—" || seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  return out;
}

export function summarizeOrigemDestino(transbordo) {
  const origens = Array.isArray(transbordo?.origens) ? transbordo.origens : [];
  const destinos = Array.isArray(transbordo?.destinos)
    ? transbordo.destinos
    : Array.isArray(transbordo?.destinations)
      ? transbordo.destinations
      : [];

  const fromLabels = uniqueLabels(
    origens.map((o) => labelOrigemTipo(o?.tipo_origem))
  );
  const toLabels = uniqueLabels(
    destinos.map((d) => labelDestinoTipo(d?.tipo_embalagem))
  );

  return {
    from: fromLabels.length ? fromLabels.join(", ") : "—",
    to: toLabels.length ? toLabels.join(", ") : "—",
    fromList: fromLabels,
    toList: toLabels,
  };
}

function TypeChip({ label, tone = "muted" }) {
  const toneClass =
    tone === "from"
      ? "bg-slate-500/10 text-slate-700 dark:text-slate-300 border-slate-500/25"
      : tone === "to"
        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25"
        : "bg-muted text-muted-foreground border-border";

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold leading-5 border truncate max-w-[9.5rem] shrink-0 ${toneClass}`}
      title={label}
    >
      {label}
    </span>
  );
}

function DeParaCell({ from, to, fromList = [], toList = [] }) {
  const origins = fromList.length ? fromList : from && from !== "—" ? [from] : [];
  const dests = toList.length ? toList : to && to !== "—" ? [to] : [];

  return (
    <div className="flex items-center gap-1.5 min-w-0 flex-nowrap overflow-hidden">
      {origins.length === 0 ? (
        <TypeChip label="—" />
      ) : (
        origins.slice(0, 2).map((label) => (
          <TypeChip key={`from-${label}`} label={label} tone="from" />
        ))
      )}
      <ArrowRight className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
      {dests.length === 0 ? (
        <TypeChip label="—" />
      ) : (
        dests.slice(0, 2).map((label) => (
          <TypeChip key={`to-${label}`} label={label} tone="to" />
        ))
      )}
      {(origins.length > 2 || dests.length > 2) && (
        <span className="text-xs text-muted-foreground shrink-0">+</span>
      )}
    </div>
  );
}

function shortOperatorName(nome) {
  const parts = String(nome || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length <= 1) return parts[0] || "—";
  return `${parts[0]} ${parts[parts.length - 1][0]}.`;
}

function OperatorPills({ operadores = [] }) {
  if (!operadores.length) {
    return <span className="text-sm text-muted-foreground">—</span>;
  }

  return (
    <div className="flex items-center gap-1.5 flex-nowrap min-w-0 overflow-hidden">
      {operadores.slice(0, 2).map((nome) => (
        <span
          key={nome}
          className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium leading-5 bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border border-cyan-500/25 whitespace-nowrap shrink-0"
          title={nome}
        >
          {shortOperatorName(nome)}
        </span>
      ))}
      {operadores.length > 2 && (
        <span className="text-xs text-muted-foreground shrink-0">
          +{operadores.length - 2}
        </span>
      )}
    </div>
  );
}

/**
 * Lista de transbordos do dia no mesmo layout de
 * ProductionTrackingTable (Produções em andamento).
 */
export default function DayTransfersTrackingList({
  operations = [],
  loading = false,
  onViewAll,
  totalCount,
  maxRows = 10,
}) {
  if (loading) {
    return (
      <div className="px-5 py-8 text-center text-sm text-muted-foreground">
        Carregando transbordos...
      </div>
    );
  }

  if (!operations.length) {
    return (
      <div className="px-5 py-8 text-center text-sm text-muted-foreground">
        Nenhum transbordo hoje.
      </div>
    );
  }

  const visibleRows = operations.slice(0, maxRows);

  return (
    <div>
      <div className="p-3 space-y-2">
        {visibleRows.map((op, idx) => (
            <div
              key={op.id || `${op.numero}-${idx}`}
              className="rounded-lg border border-border bg-muted/25 dark:bg-slate-900/50 hover:bg-muted/45 dark:hover:bg-slate-800/60 transition-colors px-3.5 py-2"
            >
              {/* Mesma trilha em todos os cards: label e valor compartilham o início da coluna. */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-[5.25rem_minmax(0,1.05fr)_minmax(0,1.2fr)_minmax(0,1.1fr)_6.5rem_minmax(0,1fr)] gap-x-4 gap-y-1.5 items-start min-w-0">
                <div className="min-w-0 flex flex-col items-start gap-1">
                  <p className="text-[11px] text-muted-foreground leading-none">
                    Código
                  </p>
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-mono font-semibold leading-5 bg-cyan-500/15 text-cyan-700 dark:text-cyan-400 border border-cyan-500/25">
                    {op.numero}
                  </span>
                </div>

                <div className="min-w-0 flex flex-col items-start gap-1">
                  <p className="text-[11px] text-muted-foreground leading-none">
                    De → Para
                  </p>
                  <DeParaCell
                    from={op.dePara?.from}
                    to={op.dePara?.to}
                    fromList={op.dePara?.fromList}
                    toList={op.dePara?.toList}
                  />
                </div>

                <div className="min-w-0 flex flex-col items-start gap-1">
                  <p className="text-[11px] text-muted-foreground leading-none">
                    Produto
                  </p>
                  <p
                    className="text-sm text-foreground/90 truncate leading-5 w-full"
                    title={op.produto}
                  >
                    {op.produto || "—"}
                  </p>
                </div>

                <div className="min-w-0 flex flex-col items-start gap-1">
                  <p className="text-[11px] text-muted-foreground leading-none">
                    Cliente
                  </p>
                  <p
                    className="text-sm text-foreground/90 truncate leading-5 w-full"
                    title={op.cliente}
                  >
                    {op.cliente}
                  </p>
                </div>

                <div className="min-w-0 flex flex-col items-start gap-1">
                  <p className="text-[11px] text-muted-foreground leading-none">
                    Volume
                  </p>
                  <p className="text-sm font-bold tabular-nums text-cyan-600 dark:text-cyan-400 leading-5">
                    {typeof op.volumeNum === "number"
                      ? `${formatVolume(op.volumeNum)} L`
                      : op.volume}
                  </p>
                </div>

                <div className="min-w-0 flex flex-col items-start gap-1">
                  <p className="text-[11px] text-muted-foreground leading-none">
                    Operadores
                  </p>
                  <OperatorPills operadores={op.operadores} />
                </div>
              </div>
            </div>
          ))}
      </div>

      {onViewAll && (
        <div className="px-5 py-2.5 border-t border-border">
          <button
            type="button"
            onClick={onViewAll}
            className="text-xs font-medium inline-flex items-center gap-1.5 text-cyan-600 dark:text-cyan-400 hover:underline cursor-pointer"
          >
            Ver todos
            {typeof totalCount === "number" ? ` (${totalCount})` : ""}
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
