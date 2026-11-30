import React from 'react';
import { useTranslation } from 'react-i18next';
import { CheckCircle, XCircle, AlertTriangle } from 'lucide-react';

const TEXT_ANALYSES = new Set(['COR', 'ASPECTO']);

function isTextAnalysis(name) {
  return TEXT_ANALYSES.has(String(name || '').toUpperCase().trim());
}

function fmtNum(value) {
  if (value == null || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return String(value);
  return n.toLocaleString('en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  });
}

function formatSpec(row) {
  if (isTextAnalysis(row?.analysis_name)) {
    return row?.specification || '—';
  }
  const min = row?.min_limit != null ? fmtNum(row.min_limit) : '';
  const max = row?.max_limit != null ? fmtNum(row.max_limit) : '';
  if (min && max) return `${min} – ${max}`;
  if (min) return `≥ ${min}`;
  if (max) return `≤ ${max}`;
  return row?.specification || '—';
}

/** Status final do CQ a partir dos ensaios (mesma regra do COA). */
export function resolveQualityFinalStatus(result) {
  const rows = Array.isArray(result?.results) ? result.results : [];
  const statuses = rows.map((r) => r?.status);
  if (statuses.some((s) => s === 'Reprovado')) return 'Reprovado';
  if (statuses.length > 0 && statuses.every((s) => s === 'Aprovado')) return 'Aprovado';
  return result?.status || '—';
}

function StatusBadge({ status }) {
  const { t } = useTranslation();
  if (status === 'Aprovado') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1.5 rounded-lg bg-green-100 text-green-700">
        <CheckCircle className="w-4 h-4" />
        {t('publicTraceability.coa.statusApproved')}
      </span>
    );
  }
  if (status === 'Reprovado') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1.5 rounded-lg bg-red-100 text-red-700">
        <XCircle className="w-4 h-4" />
        {t('publicTraceability.coa.statusRejected')}
      </span>
    );
  }
  if (status === 'Com Restrição') {
    return (
      <span className="inline-flex items-center gap-1.5 text-sm font-bold px-3 py-1.5 rounded-lg bg-amber-100 text-amber-800">
        <AlertTriangle className="w-4 h-4" />
        {t('publicTraceability.coa.statusRestricted')}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center text-sm font-medium px-3 py-1.5 rounded-lg bg-gray-100 text-gray-600">
      {status || '—'}
    </span>
  );
}

function rowStatusClass(status) {
  if (status === 'Aprovado') return 'text-green-600 font-semibold';
  if (status === 'Reprovado') return 'text-red-600 font-semibold';
  return 'text-gray-600';
}

/**
 * Visualização pública do Controle de Qualidade (sem PDF Intertank / sem download).
 * Usa os mesmos dados do certificado já gravados para o lote.
 */
export default function PublicQualityControlView({ result }) {
  const { t } = useTranslation();
  const rows = Array.isArray(result?.results) ? result.results : [];
  const finalStatus = resolveQualityFinalStatus(result);

  return (
    <div className="flex flex-col gap-4 p-4 sm:p-5 overflow-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-gray-900">
            {t('publicTraceability.coa.qcTitle')}
          </h3>
          <p className="text-xs text-gray-500 mt-0.5">
            {t('publicTraceability.coa.qcSubtitle', {
              lot: result?.lot || '—',
              product: result?.product || '—',
            })}
          </p>
        </div>
        <div className="flex flex-col items-start sm:items-end gap-1">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
            {t('publicTraceability.coa.finalResult')}
          </p>
          <StatusBadge status={finalStatus} />
        </div>
      </div>

      <div className="rounded-xl border border-gray-200 overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm border-collapse">
          <thead>
            <tr className="text-[11px] font-semibold uppercase tracking-wide text-gray-500 bg-gray-50">
              <th className="px-3 py-2.5 text-left whitespace-nowrap">
                {t('publicTraceability.coa.columns.analysis')}
              </th>
              <th className="px-3 py-2.5 text-left whitespace-nowrap">
                {t('publicTraceability.coa.columns.methodology')}
              </th>
              <th className="px-3 py-2.5 text-left whitespace-nowrap">
                {t('publicTraceability.coa.columns.unit')}
              </th>
              <th className="px-3 py-2.5 text-left whitespace-nowrap">
                {t('publicTraceability.coa.columns.specification')}
              </th>
              <th className="px-3 py-2.5 text-left whitespace-nowrap">
                {t('publicTraceability.coa.columns.result')}
              </th>
              <th className="px-3 py-2.5 text-left whitespace-nowrap">
                {t('publicTraceability.coa.columns.status')}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-gray-500">
                  {t('publicTraceability.coa.noRows')}
                </td>
              </tr>
            ) : (
              rows.map((row, index) => (
                <tr
                  key={`${row?.analysis_name || 'row'}-${index}`}
                  className="border-t border-gray-100"
                >
                  <td className="px-3 py-2.5 font-medium text-gray-800 whitespace-nowrap">
                    {row?.analysis_name || '—'}
                  </td>
                  <td className="px-3 py-2.5 text-gray-700">
                    {row?.methodology || '—'}
                  </td>
                  <td className="px-3 py-2.5 text-gray-700 whitespace-nowrap">
                    {isTextAnalysis(row?.analysis_name) ? '—' : row?.unit || '—'}
                  </td>
                  <td className="px-3 py-2.5 text-gray-700 whitespace-nowrap">
                    {formatSpec(row)}
                  </td>
                  <td className="px-3 py-2.5 text-gray-800 font-medium whitespace-nowrap">
                    {row?.result || '—'}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-xs whitespace-nowrap ${rowStatusClass(row?.status)}`}
                  >
                    {row?.status || '—'}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
