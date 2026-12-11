import { useEffect, useRef, useState } from 'react';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Label } from '@shared/components/ui/label';
import { Textarea } from '@shared/components/ui/textarea';
import { AlertTriangle, Check, Unlock } from 'lucide-react';
import { desbloquearLote, desbloquearSaldoLote } from '@industrializacao/lib/lotBlockRpc';
import { formatQuantidade, formatVolume } from '@transbordo/lib/format';

function InfoCell({ label, value }) {
  return (
    <div className="space-y-0.5 min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="text-sm font-medium text-foreground break-words">{value || '—'}</p>
    </div>
  );
}

function formatDateTime(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('pt-BR');
  } catch {
    return String(value);
  }
}

function formatBloqueioLabel(b) {
  const un = b.unidade || 'L';
  const isL = String(un).toLowerCase() === 'l';
  const qtdFmt = isL
    ? `${formatVolume(Number(b.quantidade) || 0)} ${un}`
    : `${formatQuantidade(Number(b.quantidade) || 0)} ${un}`;
  if (b.tipo_local === 'embalado') return `Embalado · ${qtdFmt}`;
  if (b.tipo_local === 'tanque') {
    const vol = b.volume_l != null ? ` (${formatVolume(Number(b.volume_l))} L)` : '';
    return `Tanque · ${b.vasilhame_placa || 'Vasilhame'}${vol}`;
  }
  if (b.tipo_local === 'tanka') {
    const vol = b.volume_l != null ? ` (${formatVolume(Number(b.volume_l))} L)` : ` (${qtdFmt})`;
    return `Tanka · ${b.tanka_codigo || 'Tanka'}${vol}`;
  }
  return `Lote completo · ${qtdFmt}`;
}

/**
 * Modal de desbloqueio de lote (Admin).
 * Suporta desbloqueio total (Industrialização / legado) e desbloqueio granular por item bloqueado.
 */
export default function DesbloquearLoteModal({
  open,
  onClose,
  onSuccess,
  item,
  moduloOrigem = 'industrializacao',
  bloqueiosAtivos = [],
}) {
  const [justificativa, setJustificativa] = useState('');
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const itemKey = item?.estoque_produtos_id ?? item?.id;
  const hasGranular = Array.isArray(bloqueiosAtivos) && bloqueiosAtivos.length > 0;

  useEffect(() => {
    if (!open) return;
    setJustificativa('');
    setSelectedIds(new Set((bloqueiosAtivos || []).map((b) => String(b.id))));
    setError('');
    setConfirming(false);
    savingRef.current = false;
    setSaving(false);
  }, [open, itemKey, bloqueiosAtivos]);

  if (!item) return null;

  const produto = item.produto || item.mp_name || item.produto_nome || '—';
  const lote = item.lote || item.lot || '—';
  const motivoOriginal = item.bloqueio_motivo || bloqueiosAtivos?.[0]?.motivo || '—';
  const responsavel = item.bloqueado_por_nome || bloqueiosAtivos?.[0]?.bloqueado_por_nome || '—';
  const dataHora = formatDateTime(item.bloqueado_em || bloqueiosAtivos?.[0]?.bloqueado_em);

  const toggleId = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const k = String(id);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
    setError('');
  };

  const handleConfirmClick = () => {
    const trimmed = justificativa.trim();
    if (!trimmed) {
      setError('Informe a justificativa do desbloqueio.');
      return;
    }
    if (hasGranular && selectedIds.size === 0) {
      setError('Selecione ao menos um bloqueio para liberar.');
      return;
    }
    setError('');
    setConfirming(true);
  };

  const handleSubmit = async () => {
    if (savingRef.current) return;
    const trimmed = justificativa.trim();
    if (!trimmed) {
      setError('Informe a justificativa do desbloqueio.');
      setConfirming(false);
      return;
    }
    if (!item.estoque_produtos_id) {
      setError('Identificação do estoque inválida.');
      setConfirming(false);
      return;
    }
    if (hasGranular && selectedIds.size === 0) {
      setError('Selecione ao menos um bloqueio para liberar.');
      setConfirming(false);
      return;
    }

    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const result = hasGranular
        ? await desbloquearSaldoLote({
            estoqueProdutosId: item.estoque_produtos_id,
            bloqueioIds: [...selectedIds],
            justificativa: trimmed,
            moduloOrigem,
          })
        : await desbloquearLote({
            estoqueProdutosId: item.estoque_produtos_id,
            justificativa: trimmed,
            moduloOrigem,
          });
      onSuccess?.(result, item);
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Falha ao desbloquear o lote.');
      setConfirming(false);
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v && !saving) onClose?.(); }}>
      <DialogContent className="max-w-lg max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Unlock className="w-4 h-4 text-emerald-600" />
            Desbloquear lote
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 overflow-y-auto pr-1">
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/30 p-3">
            <InfoCell label="Produto" value={produto} />
            <InfoCell label="Lote" value={lote} />
            <InfoCell
              label="Status atual"
              value={
                <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800">
                  BLOQUEADO
                </span>
              }
            />
            <InfoCell label="Responsável pelo bloqueio" value={responsavel} />
            <div className="col-span-2">
              <InfoCell label="Motivo do bloqueio original" value={motivoOriginal} />
            </div>
            <InfoCell label="Data e horário do bloqueio" value={dataHora} />
          </div>

          {!confirming ? (
            <>
              {hasGranular && (
                <div className="space-y-2">
                  <Label className="text-xs uppercase tracking-wide text-muted-foreground">
                    Bloqueios ativos ({bloqueiosAtivos.length})
                  </Label>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-0.5">
                    {bloqueiosAtivos.map((b) => {
                      const checked = selectedIds.has(String(b.id));
                      return (
                        <button
                          key={b.id}
                          type="button"
                          disabled={saving}
                          onClick={() => toggleId(b.id)}
                          className={`w-full text-left flex items-start gap-2.5 rounded-lg border px-3 py-2 transition-colors ${
                            checked
                              ? 'border-emerald-400 bg-emerald-50/60 dark:border-emerald-800 dark:bg-emerald-950/30'
                              : 'border-border bg-card hover:bg-muted/40'
                          }`}
                        >
                          <span
                            className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                              checked
                                ? 'border-emerald-600 bg-emerald-600 text-white'
                                : 'border-muted-foreground/40 bg-background'
                            }`}
                          >
                            {checked && <Check className="w-3 h-3 stroke-[3]" />}
                          </span>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-foreground">
                              {formatBloqueioLabel(b)}
                            </p>
                            {b.motivo && (
                              <p className="text-xs text-muted-foreground truncate">
                                Motivo: {b.motivo}
                              </p>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <Label htmlFor="desbloqueio-justificativa">
                  Justificativa do desbloqueio <span className="text-red-500">*</span>
                </Label>
                <Textarea
                  id="desbloqueio-justificativa"
                  value={justificativa}
                  onChange={(e) => setJustificativa(e.target.value)}
                  placeholder="Explique por que o lote está sendo liberado novamente (análise do CQ concluída, divergência corrigida, liberação autorizada…)"
                  rows={3}
                  className="resize-none"
                  disabled={saving}
                />
              </div>
            </>
          ) : (
            <div className="flex gap-3 rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/30 p-3">
              <AlertTriangle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-sm text-foreground space-y-1">
                <p className="font-semibold">Confirmar desbloqueio?</p>
                <p className="text-muted-foreground">
                  {hasGranular
                    ? `${selectedIds.size} bloqueio(s) selecionado(s) voltarão a ficar disponíveis para utilização nas operações do sistema.`
                    : 'O lote voltará a ficar disponível para utilização nas operações do sistema.'}{' '}
                  O saldo e o histórico de estoque não serão alterados.
                </p>
              </div>
            </div>
          )}

          {error && (
            <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
          )}
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          {confirming ? (
            <>
              <Button variant="outline" onClick={() => setConfirming(false)} disabled={saving}>
                Voltar
              </Button>
              <Button
                onClick={handleSubmit}
                disabled={saving}
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                {saving ? 'Desbloqueando…' : 'Confirmar desbloqueio'}
              </Button>
            </>
          ) : (
            <>
              <Button variant="outline" onClick={onClose} disabled={saving}>
                Cancelar
              </Button>
              <Button
                onClick={handleConfirmClick}
                disabled={saving}
                className="bg-emerald-600 hover:bg-emerald-700 text-white"
              >
                Confirmar desbloqueio
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
