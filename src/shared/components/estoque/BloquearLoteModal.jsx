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
import { AlertTriangle, Lock } from 'lucide-react';
import { bloquearLote } from '@industrializacao/lib/lotBlockRpc';

function InfoCell({ label, value }) {
  return (
    <div className="space-y-0.5 min-w-0">
      <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className="text-sm font-medium text-foreground break-words">{value || '—'}</p>
    </div>
  );
}

/**
 * Modal de bloqueio de lote (Admin).
 * @param {'industrializacao'|'transbordo'} moduloOrigem
 * @param {object} item — shape unificado: { estoque_produtos_id, produto, lote, quantidade, unidade }
 */
export default function BloquearLoteModal({
  open,
  onClose,
  onSuccess,
  item,
  moduloOrigem = 'industrializacao',
}) {
  const [motivo, setMotivo] = useState('');
  const [error, setError] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const itemKey = item?.estoque_produtos_id ?? item?.id;

  useEffect(() => {
    if (!open) return;
    setMotivo('');
    setError('');
    setConfirming(false);
    savingRef.current = false;
    setSaving(false);
  }, [open, itemKey]);

  if (!item) return null;

  const produto = item.produto || item.mp_name || item.produto_nome || '—';
  const lote = item.lote || item.lot || '—';
  const quantidade = item.quantidadeLabel
    || (item.quantidade != null
      ? `${item.quantidade}${item.unidade ? ` ${item.unidade}` : ''}`
      : '—');
  const dataHoje = new Date().toLocaleDateString('pt-BR');

  const handleConfirmClick = () => {
    const trimmed = motivo.trim();
    if (!trimmed) {
      setError('Informe o motivo do bloqueio.');
      return;
    }
    setError('');
    setConfirming(true);
  };

  const handleSubmit = async () => {
    if (savingRef.current) return;
    const trimmed = motivo.trim();
    if (!trimmed) {
      setError('Informe o motivo do bloqueio.');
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
      const result = await bloquearLote({
        estoqueProdutosId: item.estoque_produtos_id,
        motivo: trimmed,
        moduloOrigem,
      });
      onSuccess?.(result, item);
      onClose?.();
    } catch (err) {
      setError(err?.message || 'Falha ao bloquear o lote.');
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
            <Lock className="w-4 h-4 text-red-600" />
            Bloquear lote
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 rounded-lg border border-border bg-muted/30 p-3">
            <InfoCell label="Produto" value={produto} />
            <InfoCell label="Lote" value={lote} />
            <InfoCell label="Quantidade" value={quantidade} />
            <InfoCell label="Data do bloqueio" value={dataHoje} />
          </div>

          {!confirming ? (
            <div className="space-y-2">
              <Label htmlFor="bloqueio-motivo">
                Motivo do bloqueio <span className="text-red-500">*</span>
              </Label>
              <Textarea
                id="bloqueio-motivo"
                value={motivo}
                onChange={(e) => setMotivo(e.target.value)}
                placeholder="Descreva detalhadamente o motivo do bloqueio (qualidade, não conformidade, contaminação, identificação, análise pendente…)"
                rows={4}
                className="resize-none"
                disabled={saving}
              />
            </div>
          ) : (
            <div className="flex gap-3 rounded-lg border border-amber-200 bg-amber-50 dark:border-amber-900/50 dark:bg-amber-950/30 p-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div className="text-sm text-foreground space-y-1">
                <p className="font-semibold">Confirmar bloqueio?</p>
                <p className="text-muted-foreground">
                  O lote ficará indisponível para utilização nas operações do sistema
                  (nova produção e transbordo). O saldo do estoque não será alterado.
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
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                {saving ? 'Bloqueando…' : 'Confirmar bloqueio'}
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
                className="bg-red-600 hover:bg-red-700 text-white"
              >
                Confirmar bloqueio
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
