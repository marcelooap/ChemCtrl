import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2 } from 'lucide-react';
import { base44 } from '@industrializacao/api/base44Client';
import { listMisturadoresAtivos } from '@painel/lib/misturadoresCadastro';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { useToast } from '@shared/components/ui/use-toast';
import { fmtCurrency, fmtNumber } from '@/i18n/formatters';

export default function EditProductionDialog({
  open,
  onOpenChange,
  production,
  containers = [],
  onSaved,
}) {
  const { t, i18n } = useTranslation();
  const { toast } = useToast();

  const [clientOrder, setClientOrder] = useState('');
  const [editMisturador, setEditMisturador] = useState('');
  const [misturadoresList, setMisturadoresList] = useState([]);
  const [pkgValue, setPkgValue] = useState('');
  const [unitPrice, setUnitPrice] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !production) return;
    setPkgValue(production.packaging_info || production.packaging_type || '');
    setUnitPrice(production.unit_price || '');
    setClientOrder(production.client_order || '');
    setEditMisturador(production.misturador || '');
    listMisturadoresAtivos(production.client)
      .then(setMisturadoresList)
      .catch(() => setMisturadoresList([]));
  }, [open, production]);

  const fmt = (n) => fmtNumber(n, { minimumFractionDigits: 0 }, i18n.language);
  const fmtMoney = (n) => fmtCurrency(n, 'BRL', i18n.language);

  const handleSave = async () => {
    if (!production) return;
    const price = parseFloat(unitPrice) || 0;
    const totalValue = price * (production.mass || 0);
    const updates = {
      packaging_type: pkgValue,
      packaging_info: pkgValue,
      unit_price: price,
      total_value: totalValue,
      misturador: editMisturador || null,
    };
    if (clientOrder.trim()) updates.client_order = clientOrder.trim();

    setSaving(true);
    try {
      await base44.entities.Production.update(production.id, updates);

      if (clientOrder.trim()) {
        const syncedClientOrder = clientOrder.trim();
        const opNum = production.op_number;
        if (production.order_id) {
          await base44.entities.Order.update(production.order_id, { client_order: syncedClientOrder }).catch(() => {});
          await base44.entities.Production.updateMany(
            { order_id: production.order_id },
            { client_order: syncedClientOrder }
          ).catch(() => {});
        }
        const allQR = await base44.entities.QualityResult.filter({ production_id: production.id });
        await Promise.all(
          allQR.map((qr) =>
            base44.entities.QualityResult.update(qr.id, { op_number: opNum }).catch(() => {})
          )
        );
        const allC = containers.filter((c) => c.op_number === opNum);
        await Promise.all(
          allC.map((c) =>
            base44.entities.Container.update(c.id, { op_number: opNum }).catch(() => {})
          )
        );
      }

      onSaved?.(production, updates, clientOrder.trim() || null);
      onOpenChange(false);
      toast({ title: t('production.messages.updated') });
    } catch (err) {
      toast({
        title: t('production.messages.updateError'),
        description: err?.message,
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{t('production.list.editTitle', { op: production?.op_number })}</DialogTitle>
        </DialogHeader>
        <div className="grid gap-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground">
              {t('production.list.clientOrder')}
            </label>
            <Input
              value={clientOrder}
              onChange={(e) => setClientOrder(e.target.value)}
              placeholder={t('production.list.clientOrderPlaceholder')}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">
              {t('production.fields.mixer', { defaultValue: 'Misturador' })}
            </label>
            <Select
              value={editMisturador || '__none__'}
              onValueChange={(v) => setEditMisturador(v === '__none__' ? '' : v)}
            >
              <SelectTrigger className="w-full">
                <SelectValue
                  placeholder={t('production.mixerModal.placeholder', {
                    defaultValue: 'Selecione o misturador...',
                  })}
                />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">
                  {t('common.notAvailable', { defaultValue: '-' })}
                </SelectItem>
                {editMisturador && !misturadoresList.includes(editMisturador) && (
                  <SelectItem value={editMisturador}>{editMisturador}</SelectItem>
                )}
                {misturadoresList.map((nome) => (
                  <SelectItem key={nome} value={nome}>
                    {nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">
              {t('production.fields.packaging')}
            </label>
            <Input
              value={pkgValue}
              onChange={(e) => setPkgValue(e.target.value)}
              placeholder={t('production.newProduction.packagingPlaceholder')}
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">
              {t('production.list.unitPriceBrl')}
            </label>
            <Input
              type="number"
              step="0.01"
              value={unitPrice}
              onChange={(e) => setUnitPrice(e.target.value)}
              placeholder="0.00"
            />
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">
              {t('production.list.totalValueAuto')}
            </label>
            <Input
              value={fmtMoney((parseFloat(unitPrice) || 0) * (production?.mass || 0))}
              readOnly
              className="bg-muted/50 font-semibold"
            />
            <p className="text-xs text-muted-foreground mt-1">
              {fmt(production?.mass || 0)} kg × {fmtCurrency(parseFloat(unitPrice) || 0, 'BRL', i18n.language)}
            </p>
          </div>
        </div>
        <div className="flex justify-end gap-2 mt-4">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            {t('buttons.cancel')}
          </Button>
          <Button onClick={handleSave} disabled={saving} style={{ background: '#2575D1', color: 'white' }}>
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t('common.saving')}
              </>
            ) : (
              t('buttons.save')
            )}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
