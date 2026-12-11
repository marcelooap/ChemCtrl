import { useEffect, useState } from "react";
import { AlertCircle, Loader2, Warehouse } from "lucide-react";
import {
  formatMass,
  formatNum,
  formatVolume,
} from "@transbordo/lib/format";
import { listEnvaseSolventeByEntrada } from "@shared/services/envaseSolvente";

function fmtOptionalText(value) {
  if (value === null || value === undefined) return "—";
  const text = String(value).trim();
  return text === "" ? "—" : text;
}

function fmtOptionalNumeric(value, formatter, suffix = "") {
  if (value === null || value === undefined || value === "") return "—";
  const n = Number(value);
  if (!Number.isFinite(n)) return "—";
  return `${formatter(n)}${suffix ? ` ${suffix}` : ""}`;
}

/**
 * Seção exclusiva do modal de visualização da Validação para matérias-primas
 * de origem GRANEL. Consulta exclusivamente `01_envase_solvente` via
 * `id_entrada = 01_estoque_produtos.id` e exibe cada tanque/vasilhame
 * individualmente em tabela organizada.
 */
export default function EnvaseSolventeSection({
  idEntrada,
  open = false,
  headerAction = null,
}) {
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState(null);
  const [tableMissing, setTableMissing] = useState(false);

  useEffect(() => {
    if (!open || !idEntrada) {
      setRows([]);
      setError(null);
      setTableMissing(false);
      setLoading(false);
      return undefined;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    listEnvaseSolventeByEntrada(idEntrada)
      .then((res) => {
        if (cancelled) return;
        setRows(res.rows || []);
        setError(res.error || null);
        setTableMissing(Boolean(res.tableMissing));
      })
      .catch((err) => {
        if (cancelled) return;
        setRows([]);
        setError(err?.message || "Não foi possível carregar os tanques de destino.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, idEntrada]);

  const th =
    "px-3 py-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground whitespace-nowrap";
  const td = "px-3 py-2.5 text-sm text-foreground align-middle";

  return (
    <section className="rounded-xl border border-border/80 bg-card shadow-sm overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-border/60 bg-muted/40 px-4 py-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg bg-primary/10 text-primary shrink-0">
            <Warehouse className="h-3.5 w-3.5" />
          </span>
          <h3 className="text-sm font-semibold text-foreground truncate">
            Tanques / Vasilhames de Destino
          </h3>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {!loading && rows.length > 0 ? (
            <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold tabular-nums text-foreground/70">
              {rows.length}
            </span>
          ) : null}
          {headerAction}
        </div>
      </div>

      <div className="p-4">
        {loading ? (
          <div
            className="flex items-center gap-2 py-4 text-xs text-muted-foreground"
            role="status"
            aria-live="polite"
          >
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            <span>Carregando tanques e vasilhames de destino...</span>
          </div>
        ) : error ? (
          <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-800">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        ) : rows.length === 0 ? (
          <p className="text-xs text-muted-foreground py-1">
            {tableMissing
              ? "A tabela 01_envase_solvente ainda não está disponível neste ambiente. Nenhum tanque/vasilhame de destino foi carregado."
              : "Nenhum tanque ou vasilhame de destino registrado em 01_envase_solvente para esta entrada."}
          </p>
        ) : (
          <div className="-mx-4 -my-4 overflow-x-auto">
            <table className="w-full min-w-[920px] text-sm">
              <thead className="border-b border-border/60 bg-muted/20">
                <tr className="text-left">
                  <th className={`${th} text-center w-12`}>#</th>
                  <th className={th}>Barril / Tanque</th>
                  <th className={th}>Placa</th>
                  <th className={th}>Lote</th>
                  <th className={`${th} text-right`}>Volume</th>
                  <th className={`${th} text-right`}>Densidade</th>
                  <th className={`${th} text-right`}>Massa</th>
                  <th className={`${th} text-right`}>Tara</th>
                  <th className={th}>Lacres</th>
                  <th className={th}>GPS</th>
                  <th className={th}>Menor Teste</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row, idx) => (
                  <tr
                    key={row.id || idx}
                    className="border-b border-border/40 last:border-0 hover:bg-muted/20 transition-colors"
                  >
                    <td className={`${td} text-center tabular-nums text-muted-foreground`}>
                      {String(idx + 1).padStart(2, "0")}
                    </td>
                    <td className={`${td} font-medium whitespace-nowrap`}>
                      {fmtOptionalText(row.n_barril)}
                    </td>
                    <td className={`${td} whitespace-nowrap`}>
                      {fmtOptionalText(row.n_placa)}
                    </td>
                    <td className={`${td} whitespace-nowrap`}>
                      {fmtOptionalText(row.lote)}
                    </td>
                    <td className={`${td} text-right font-semibold tabular-nums whitespace-nowrap`}>
                      {fmtOptionalNumeric(row.volume, formatVolume, "L")}
                    </td>
                    <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <span>
                          {fmtOptionalNumeric(
                            row.densidade,
                            (n) => formatNum(n, 4)
                          )}
                        </span>
                        {row.densidade_tabelada ? (
                          <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium text-sky-700">
                            Tabelada
                          </span>
                        ) : null}
                      </div>
                    </td>
                    <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
                      {fmtOptionalNumeric(row.massa, formatMass, "kg")}
                    </td>
                    <td className={`${td} text-right tabular-nums whitespace-nowrap`}>
                      {fmtOptionalNumeric(row.tara, formatMass, "kg")}
                    </td>
                    <td className={`${td} whitespace-nowrap`}>
                      {fmtOptionalText(row.lacres)}
                    </td>
                    <td className={`${td} whitespace-nowrap`}>
                      {fmtOptionalText(row.gps)}
                    </td>
                    <td className={`${td} whitespace-nowrap`}>
                      {fmtOptionalText(row.menor_teste)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
