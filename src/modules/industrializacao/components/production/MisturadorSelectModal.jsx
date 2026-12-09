import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Label } from '@shared/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@shared/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@shared/components/ui/select';
import { listMisturadoresAtivos } from '@painel/lib/misturadoresCadastro';

export default function MisturadorSelectModal({
  open,
  onOpenChange,
  production,
  onConfirm,
}) {
  const { t } = useTranslation();
  const [misturadores, setMisturadores] = useState([]);
  const [loadingList, setLoadingList] = useState(false);
  const [selected, setSelected] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSelected('');
    setLoadingList(true);
    listMisturadoresAtivos(production?.client)
      .then((list) => {
        if (!cancelled) setMisturadores(list);
      })
      .catch(() => {
        if (!cancelled) setMisturadores([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, production?.client]);

  const handleSubmit = async (e) => {
    e?.preventDefault?.();
    if (!selected || saving) return;
    setSaving(true);
    try {
      await onConfirm?.(selected);
      onOpenChange?.(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!saving) onOpenChange?.(next); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {t('production.mixerModal.title', { defaultValue: 'Selecionar Misturador' })}
          </DialogTitle>
          {production && (
            <DialogDescription>
              {t('production.mixerModal.description', {
                defaultValue: 'Informe o misturador que será usado na OP {{op}} ({{product}}).',
                op: production.op_number,
                product: production.product,
              })}
            </DialogDescription>
          )}
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="misturador-select">
              {t('production.mixerModal.fieldLabel', { defaultValue: 'Misturador' })}
            </Label>
            <Select
              value={selected}
              onValueChange={setSelected}
              disabled={loadingList || saving}
            >
              <SelectTrigger id="misturador-select" className="w-full">
                <SelectValue
                  placeholder={
                    loadingList
                      ? t('common.loading', { defaultValue: 'Carregando...' })
                      : t('production.mixerModal.placeholder', {
                          defaultValue: 'Selecione o misturador...',
                        })
                  }
                />
              </SelectTrigger>
              <SelectContent>
                {misturadores.map((nome) => (
                  <SelectItem key={nome} value={nome}>
                    {nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange?.(false)}
              disabled={saving}
            >
              {t('buttons.cancel', { defaultValue: 'Cancelar' })}
            </Button>
            <Button
              type="submit"
              disabled={!selected || saving || loadingList}
              className="text-white"
              style={{ background: '#1e40af' }}
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  {t('common.saving', { defaultValue: 'Salvando...' })}
                </>
              ) : (
                t('buttons.save', { defaultValue: 'Salvar' })
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
