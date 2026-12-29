import { useMemo } from "react";
import { AlertTriangle } from "lucide-react";

const MAX_ITENS = 20;

const fmt = (n) =>
  (Number(n) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 3 });

/**
 * Divergências que o cálculo de saldo não mostra sozinho: saída maior que a
 * entrada (o saldo para em zero) e saída validada cujo vasilhame foi excluído
 * (a baixa deixa de ser descontada). Só informa; não altera nenhum saldo.
 */
export default function EstoqueDivergenciasAviso({
  estoque = [],
  saidasSemVasilhame = [],
}) {
  const excedentes = useMemo(
    () => estoque.filter((e) => Number(e?.saldo_excedente) > 0),
    [estoque]
  );
  const total = excedentes.length + saidasSemVasilhame.length;
  if (total === 0) return null;

  return (
    <details className="shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm">
      <summary className="flex cursor-pointer items-center gap-2 font-medium">
        <AlertTriangle className="h-4 w-4 text-amber-600" />
        {total} divergência(s) de estoque para conferir
      </summary>
      <ul className="mt-2 max-h-48 space-y-1 overflow-auto text-muted-foreground">
        {excedentes.slice(0, MAX_ITENS).map((e) => (
          <li key={`exc-${e.id}`}>
            Estoque {e.codigo_estoque || "—"} · {e.produto_nome} · Lote{" "}
            {e.lote || "—"}: saíram {fmt(e.saldo_excedente)}{" "}
            {e.unidade_medida || ""} a mais que o recebido.
          </li>
        ))}
        {saidasSemVasilhame.slice(0, MAX_ITENS).map((s, i) => (
          <li key={`sem-${s.saida_id}-${s.vasilhame_id}-${i}`}>
            Saída {s.saida_codigo || "—"} · {s.placa || "sem placa"} · Lote{" "}
            {s.lote || "—"}: o vasilhame foi excluído e a baixa pode não estar
            no saldo.
          </li>
        ))}
        {total > MAX_ITENS && <li>Lista limitada aos primeiros registros.</li>}
      </ul>
    </details>
  );
}
