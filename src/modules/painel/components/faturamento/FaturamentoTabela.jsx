import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Eye,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  Loader2,
} from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { RowActionButton } from '@shared/components/ui/RowActionButton';
import {
  ToggleGroup,
  ToggleGroupItem,
} from '@shared/components/ui/toggle-group';
import { useToast } from '@shared/components/ui/use-toast';
import { formatCurrency, formatQuantidade } from '@transbordo/lib/format';
import {
  ORIGEM_ENTRADA,
  ORIGEM_ESTOQUE,
  REGISTRO_COM_MOVIMENTACAO,
  REGISTRO_SEM_MOVIMENTACAO,
} from '@painel/lib/faturamentoEmbalados';
import { exportFaturamentoEmbaladosExcel } from '@painel/lib/exportFaturamentoEmbaladosExcel';

const PAGE_SIZE = 25;

function MoneyBadge({ value, dash, tone }) {
  if (value == null) {
    return <span className="text-muted-foreground">{dash}</span>;
  }
  const tones = {
    orange:
      'bg-orange-100 text-orange-800 dark:bg-orange-950/50 dark:text-orange-200',
    blue: 'bg-sky-100 text-sky-800 dark:bg-sky-950/50 dark:text-sky-200',
    green:
      'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200',
  };
  return (
    <span
      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums ${tones[tone] || tones.orange}`}
    >
      {formatCurrency(value)}
    </span>
  );
}

function origemBadgeClass(origem) {
  if (origem === ORIGEM_ENTRADA) {
    return 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200';
  }
  if (origem === ORIGEM_ESTOQUE) {
    return 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200';
  }
  return 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200';
}

function origemLabelKey(origem) {
  if (origem === ORIGEM_ENTRADA) return 'entrada';
  if (origem === ORIGEM_ESTOQUE) return 'estoque';
  return 'saida';
}

function formatQuantidadeRow(row) {
  if (row.quantidade == null) return null;
  const qtd = formatQuantidade(row.quantidade);
  return row.unidade ? `${qtd} ${row.unidade}` : qtd;
}

function formatProdutoRow(row, dash) {
  const codigo = String(row?.codigo || '').trim();
  const produto = String(row?.produto || '').trim();
  if (codigo && produto) return `${codigo} - ${produto}`;
  return produto || codigo || dash;
}

function formatDateBR(iso) {
  const s = String(iso || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const [y, m, d] = s.split('-');
  return `${d}/${m}/${y}`;
}

export default function FaturamentoTabela({
  rows = [],
  totals,
  exportRows = null,
  exportTotals = null,
  tarifa = null,
  clienteNome = '',
  dateFrom,
  dateTo,
  registroMode = REGISTRO_COM_MOVIMENTACAO,
  onRegistroModeChange,
  onView,
}) {
  const { t } = useTranslation();
  const { toast } = useToast();
  const [page, setPage] = useState(1);
  const [sortKey, setSortKey] = useState('data');
  const [sortDir, setSortDir] = useState('desc');
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setPage(1);
  }, [registroMode, rows.length]);

  const sorted = useMemo(() => {
    const list = [...rows];
    list.sort((a, b) => {
      let av;
      let bv;
      if (sortKey === 'total') {
        av = a.totalCents || 0;
        bv = b.totalCents || 0;
      } else if (sortKey === 'diasPatio') {
        av = a.diasPatio ?? -1;
        bv = b.diasPatio ?? -1;
      } else if (sortKey === 'dataSaida') {
        av = String(a.dataSaida || '');
        bv = String(b.dataSaida || '');
      } else if (sortKey === 'dataEntrada') {
        av = String(a.dataEntrada || '');
        bv = String(b.dataEntrada || '');
      } else if (sortKey === 'cliente') {
        av = String(a.cliente || '').toLowerCase();
        bv = String(b.cliente || '').toLowerCase();
      } else if (sortKey === 'produto') {
        av = `${a.codigo || ''} ${a.produto || ''}`.trim().toLowerCase();
        bv = `${b.codigo || ''} ${b.produto || ''}`.trim().toLowerCase();
      } else {
        av = String(a.data || '');
        bv = String(b.data || '');
      }
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });
    return list;
  }, [rows, sortKey, sortDir]);

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      await exportFaturamentoEmbaladosExcel({
        rows: exportRows ?? rows,
        totals: exportTotals ?? totals,
        dateFrom,
        dateTo,
        tarifa,
        clienteNome,
      });
      toast({ title: t('painel.faturamento.export.success') });
    } catch (err) {
      console.error('[Faturamento] exportExcel:', err);
      toast({
        title: t('painel.faturamento.export.error'),
        description: err?.message,
        variant: 'destructive',
      });
    } finally {
      setExporting(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageRows = sorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const dash = t('painel.faturamento.table.dash');
  const showDataEntrada = registroMode === REGISTRO_COM_MOVIMENTACAO;
  const canExport = (exportRows ?? rows).length > 0;

  const toggleSort = (key) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir(
        key === 'data' || key === 'dataSaida' || key === 'dataEntrada'
          ? 'desc'
          : 'asc'
      );
    }
    setPage(1);
  };

  const SortHeader = ({ id, label }) => (
    <button
      type="button"
      onClick={() => toggleSort(id)}
      className="inline-flex items-center gap-1 hover:text-foreground"
    >
      {label}
      {sortKey === id ? (
        <span className="text-[10px]">{sortDir === 'asc' ? '↑' : '↓'}</span>
      ) : null}
    </button>
  );

  return (
    <div className="bg-card rounded-xl border border-border shadow-sm overflow-hidden flex flex-col">
      <div className="shrink-0 px-5 py-3 border-b border-border flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-foreground">
            {t('painel.faturamento.table.title')}
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            {t('painel.faturamento.table.count', { count: rows.length })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <ToggleGroup
            type="single"
            value={registroMode}
            onValueChange={(v) => v && onRegistroModeChange?.(v)}
            aria-label={t('painel.faturamento.table.movimentacaoFilterLabel')}
            className="justify-start bg-muted/60 border border-border rounded-lg p-0.5 w-fit"
          >
            <ToggleGroupItem
              value={REGISTRO_COM_MOVIMENTACAO}
              className="text-xs px-3 h-8 data-[state=on]:bg-[#2575D1] data-[state=on]:text-white"
            >
              {t('painel.faturamento.table.comMovimentacao')}
            </ToggleGroupItem>
            <ToggleGroupItem
              value={REGISTRO_SEM_MOVIMENTACAO}
              className="text-xs px-3 h-8 data-[state=on]:bg-[#2575D1] data-[state=on]:text-white"
            >
              {t('painel.faturamento.table.semMovimentacao')}
            </ToggleGroupItem>
          </ToggleGroup>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={exporting || !canExport}
            onClick={handleExportExcel}
            className="gap-1.5 shrink-0"
          >
            {exporting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Download className="h-3.5 w-3.5" />
            )}
            {exporting
              ? t('painel.faturamento.export.exporting')
              : t('painel.faturamento.export.excel')}
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto">
        {rows.length === 0 ? (
          <div className="flex items-center justify-center p-8">
            <p className="text-sm text-muted-foreground">
              {t('painel.faturamento.table.empty')}
            </p>
          </div>
        ) : (
          <table className="w-max min-w-full text-sm">
            <thead className="bg-muted/80 text-xs text-muted-foreground">
              <tr>
                <th className="px-3 py-2.5 text-left font-medium whitespace-nowrap">
                  {t('painel.faturamento.table.id')}
                </th>
                <th className="px-3 py-2.5 text-left font-medium whitespace-nowrap">
                  <SortHeader
                    id="data"
                    label={t('painel.faturamento.table.dataRegistro')}
                  />
                </th>
                <th className="px-3 py-2.5 text-left font-medium whitespace-nowrap">
                  {t('painel.faturamento.table.origem')}
                </th>
                <th className="px-3 py-2.5 text-left font-medium whitespace-nowrap">
                  <SortHeader id="produto" label={t('painel.faturamento.table.produto')} />
                </th>
                <th className="px-3 py-2.5 text-left font-medium whitespace-nowrap">
                  {t('painel.faturamento.table.lote')}
                </th>
                <th className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                  {t('painel.faturamento.table.quantidade')}
                </th>
                <th className="px-3 py-2.5 text-left font-medium whitespace-nowrap">
                  <SortHeader id="cliente" label={t('painel.faturamento.table.cliente')} />
                </th>
                <th className="px-3 py-2.5 text-left font-medium whitespace-nowrap">
                  {t('painel.faturamento.table.local')}
                </th>
                <th className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                  {t('painel.faturamento.table.paletes')}
                </th>
                <th className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                  {t('painel.faturamento.table.movimentacao')}
                </th>
                {showDataEntrada ? (
                  <th className="px-3 py-2.5 text-left font-medium whitespace-nowrap">
                    <SortHeader
                      id="dataEntrada"
                      label={t('painel.faturamento.table.colunaEntrada')}
                    />
                  </th>
                ) : null}
                <th className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                  <SortHeader id="diasPatio" label={t('painel.faturamento.table.diasPatio')} />
                </th>
                <th className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                  {t('painel.faturamento.table.armazenagem')}
                </th>
                <th className="px-3 py-2.5 text-right font-medium whitespace-nowrap">
                  <SortHeader id="total" label={t('painel.faturamento.table.total')} />
                </th>
                <th className="px-3 py-2.5 text-center font-medium whitespace-nowrap">
                  {t('painel.faturamento.table.acoes')}
                </th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((row) => {
                const pendingList = row.pendencias || [];
                const pending = pendingList.length > 0;
                const pendingTitle = pending
                  ? pendingList
                      .map((p) =>
                        t(`painel.faturamento.modal.pendencia.${p}`, {
                          defaultValue: t('painel.faturamento.table.pending'),
                        })
                      )
                      .join(' · ')
                  : '';
                return (
                  <tr
                    key={row.key}
                    className={`border-t border-border hover:bg-muted/30 ${
                      pending ? 'bg-amber-50/40 dark:bg-amber-950/20' : ''
                    }`}
                  >
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="font-semibold text-primary">{row.id}</span>
                        {pending ? (
                          <AlertTriangle
                            className="h-3.5 w-3.5 text-amber-600 shrink-0"
                            title={pendingTitle}
                            aria-label={pendingTitle}
                          />
                        ) : null}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                      {formatDateBR(row.data) || dash}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md text-[11px] font-medium ${origemBadgeClass(
                          row.origem
                        )}`}
                      >
                        {t(`painel.faturamento.table.${origemLabelKey(row.origem)}`)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {formatProdutoRow(row, dash)}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{row.lote || dash}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                      {formatQuantidadeRow(row) || dash}
                    </td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{row.cliente || dash}</td>
                    <td className="px-3 py-2.5 whitespace-nowrap">{row.local || dash}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                      {row.paletes != null ? row.paletes : dash}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <MoneyBadge value={row.movimentacao} dash={dash} tone="orange" />
                    </td>
                    {showDataEntrada ? (
                      <td className="px-3 py-2.5 whitespace-nowrap tabular-nums">
                        {formatDateBR(row.dataEntrada) || dash}
                      </td>
                    ) : null}
                    <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums">
                      {row.diasPatio != null ? row.diasPatio : dash}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <MoneyBadge value={row.armazenagem} dash={dash} tone="blue" />
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <MoneyBadge value={row.total} dash={dash} tone="green" />
                    </td>
                    <td className="px-3 py-2.5 text-center">
                      <RowActionButton
                        title={t('painel.faturamento.table.view')}
                        onClick={() => onView?.(row)}
                      >
                        <Eye />
                      </RowActionButton>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {sorted.length > PAGE_SIZE ? (
        <div className="shrink-0 border-t border-border px-4 py-2.5 flex items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">
            {t('painel.faturamento.pagination.page', {
              page: safePage,
              total: totalPages,
            })}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="gap-1"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              {t('painel.faturamento.pagination.prev')}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="gap-1"
            >
              {t('painel.faturamento.pagination.next')}
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
