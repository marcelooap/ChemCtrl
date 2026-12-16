import React from 'react';
import { useTranslation } from 'react-i18next';
import { Eye, Pencil, Truck, Printer, ArrowUpRight, Trash2 } from 'lucide-react';
import { Checkbox } from '@shared/components/ui/checkbox';
import FractionalBadge from '@industrializacao/components/production/FractionalBadge';
import { isAggregatedUnitContainer } from '@industrializacao/lib/packagingTypes';
import { containerDisplayVolume } from '@industrializacao/lib/fractionalSupply';
import {
  calcInclusiveCalendarDays,
  fmtDate,
  fmtNumber,
  todayDateInputValue,
  toDateInputValue,
} from '@/i18n/formatters';

const CONTAINER_STATUS_KEYS = {
  'No Pátio': 'containers.status.yard',
  Expedido: 'containers.status.shipped',
};

const STATUS_CLASSES = {
  'No Pátio': 'bg-amber-100 text-amber-700',
  Expedido: 'bg-green-100 text-green-700',
};

export function ContainerStatusBadge({ status }) {
  const { t } = useTranslation();
  const key = CONTAINER_STATUS_KEYS[status];
  return (
    <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${STATUS_CLASSES[status] || 'bg-muted'}`}>
      {key ? t(key) : status}
    </span>
  );
}

export function PatioDaysBadge({ days }) {
  if (days == null) return <span className="text-muted-foreground">—</span>;
  return (
    <span className="inline-flex px-2 py-0.5 rounded-full text-xs font-semibold bg-sky-100 text-sky-700">
      {days}
    </span>
  );
}

/**
 * Linha da tabela de Vasilhames (Industrialização).
 * Memoizada: digitar na busca / marcar um checkbox re-renderiza só as linhas afetadas
 * em vez das ~500 linhas da lista.
 */
function VasilhameRowImpl({
  container: c,
  rowMeta,
  production,
  productions,
  transfers,
  isHighlighted,
  highlightRef,
  isSelected,
  canEdit,
  canDelete,
  onToggleSelect,
  onPrintLabel,
  onView,
  onEdit,
  onDelete,
  onDepart,
}) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const na = t('common.notAvailable');
  const fmtVolume = (n) =>
    fmtNumber(n || 0, { minimumFractionDigits: 0, maximumFractionDigits: 0 }, lang);

  return (
    <tr
      ref={isHighlighted ? highlightRef : undefined}
      className={`border-b border-border hover:bg-accent/30 ${isSelected ? 'bg-blue-50/40' : ''} ${isHighlighted ? 'bg-primary/10 ring-2 ring-inset ring-primary' : ''}`}
    >
      <td className="px-3 py-2.5 text-center">
        <Checkbox
          checked={isSelected}
          onCheckedChange={() => onToggleSelect(c.id)}
          aria-label={t('containers.vasilhames.selectItem', { label: c.container_number || c.id })}
        />
      </td>
      <td className="px-4 py-2.5 font-semibold text-sm" style={{ color: '#2575D1' }}>
        {(rowMeta?.displayOpNumber || c.op_number || rowMeta?.primaryOpNumber) ? (
          <span className="inline-flex items-center gap-1">
            {rowMeta?.displayOpNumber || c.op_number || rowMeta?.primaryOpNumber}
            {(rowMeta?.extraOriginCount ?? 0) > 0 && (
              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-blue-50 text-blue-700">
                +{rowMeta.extraOriginCount}
              </span>
            )}
          </span>
        ) : (
          <span className="text-muted-foreground">{t('containers.vasilhames.manual')}</span>
        )}
      </td>
      <td className="px-4 py-2.5 text-sm whitespace-nowrap">
        {c.created_date ? fmtDate(c.created_date, undefined, lang) : na}
      </td>
      <td className="px-4 py-2.5 text-sm font-medium">
        <span className="inline-flex items-center gap-1">
          {c.container_number}
          {rowMeta?.transferRel && (
            <ArrowUpRight
              className="w-3.5 h-3.5"
              style={{ color: '#4B0082' }}
              title={
                rowMeta.transferRel.role === 'origem'
                  ? t('containers.vasilhames.transferOrigin')
                  : t('containers.vasilhames.transferDest')
              }
            />
          )}
        </span>
      </td>
      <td className="px-4 py-2.5 text-sm font-medium">{c.barril_number || na}</td>
      <td className="px-4 py-2.5 text-sm">{c.product}</td>
      <td className="px-4 py-2.5 text-sm text-muted-foreground">{c.client}</td>
      <td className="px-4 py-2.5 text-sm">{c.lot}</td>
      <td className="px-4 py-2.5 text-right text-sm font-medium">
        <span className="inline-flex items-center justify-end gap-1">
          <FractionalBadge
            production={production}
            container={c}
            transfers={transfers}
            fractional={rowMeta?.showFractionalBadge}
            variant="container"
          />
          {fmtVolume(rowMeta?.displayVolume ?? containerDisplayVolume(c, productions))}
        </span>
      </td>
      <td className="px-4 py-2.5 text-center"><ContainerStatusBadge status={c.status} /></td>
      <td className="px-4 py-2.5 text-center">
        <PatioDaysBadge
          days={calcInclusiveCalendarDays(c.created_date, c.departure_date)}
        />
      </td>
      <td className="px-4 py-2.5 text-sm">
        {c.departure_date ? fmtDate(c.departure_date, undefined, lang) : na}
      </td>
      <td className="px-4 py-2.5 text-center">
        <div className="flex items-center justify-center gap-1">
          <button
            onClick={() => onPrintLabel(c)}
            className="p-1 rounded hover:bg-muted"
            title={t('containers.vasilhames.printLabel')}
          >
            <Printer className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
          <button onClick={() => onView(c)} className="p-1 rounded hover:bg-muted">
            <Eye className="w-3.5 h-3.5 text-muted-foreground" />
          </button>
          {canEdit && (
            <button onClick={() => onEdit(c)} className="p-1 rounded hover:bg-muted">
              <Pencil className="w-3.5 h-3.5 text-muted-foreground" />
            </button>
          )}
          {canDelete && (
            <button
              onClick={() => onDelete(c)}
              className="p-1 rounded hover:bg-red-50"
              title={t('containers.vasilhames.delete')}
            >
              <Trash2 className="w-3.5 h-3.5 text-red-500" />
            </button>
          )}
          {canEdit && (
            <button
              onClick={() => onDepart(c, {
                date: c.departure_date
                  ? toDateInputValue(c.departure_date)
                  : todayDateInputValue(),
                qty: isAggregatedUnitContainer(c) ? '1' : '',
              })}
              className="p-1 rounded hover:bg-muted"
              title={t('containers.actions.depart')}
            >
              <Truck className="w-3.5 h-3.5 text-green-600" />
            </button>
          )}
        </div>
      </td>
    </tr>
  );
}

const VasilhameRow = React.memo(VasilhameRowImpl);
export default VasilhameRow;
