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
import { AlertTriangle, Unlock } from 'lucide-react';
import { desbloquearLote } from '@industrializacao/lib/lotBlockRpc';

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

/**
 * Modal de desbloqueio de lote (Admin).
 */
export default function DesbloquearLoteModal({
  open,
  onClose,
  onSuccess,
  item,
  moduloOrigem = 'industrializacao',
}) {
  const [justificativa, setJustificativa] = useState('');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const itemKey = item?.estoque_produtos_id ?? item?.id;

  useEffect(() => {
    if (!open) return;
    setJustificativa('');
    setError('');
    setConfirming(false);
    savingRef.current = false;
    setSaving(false);
  }, [open, itemKey]);

  if (!item) return null;

  const produto = item.produto || item.mp_name || item.produto_nome || '—';
  const lote = item.lote || item.lot || '—';
  const motivoOriginal = item.bloqueio_motivo || '—';
  const responsavel = item.bloqueado_por_nome || '—';
  const dataHora = formatDateTime(item.bloqueado_em);

  const handleConfirmClick = () => {
    const trimmed = justificativa.trim();
    if (!trimmed) {
      setError('Informe a justificativa do desbloqueio.');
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

    savingRef.current = true;
    setSaving(true);
    setError('');
    try {
      const result = await desbloquearLote({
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
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Unlock className="w-4 h-4 text-emerald-600" />
            Desbloquear lote
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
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
            <div className="space-y-2">
              <Label htmlFor="desbloqueio-justificativa">
                Justificativa do desbloqueio <span className="text-red-500">*</span>
              </Label>
              <Textarea
                id="desbloqueio-justificativa"
                value={justificativa}
                onChange={(e) => setJustificativa(e.target.value)}
                placeholder="Explique por que o lote está sendo liberado novamente (análise do CQ concluída, divergência corrigida, liberação autorizada…)"
                rows={4}
                className="resize-none"
                disabled={saving}
              />
            </div>
          ) : (
            <div className="flex gap-3 rounded-lg border border-emerald-200 bg-emerald-50 dark:border-emerald-900/50 dark:bg-emerald-950/30 p-3">
              <AlertTriangle className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div className="text-sm text-foreground space-y-1">
                <p className="font-semibold">Confirmar desbloqueio?</p>
                <p className="text-muted-foreground">
                  O lote voltará a ficar disponível para utilização nas operações do sistema.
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
