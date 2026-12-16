import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState, useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useRecipes } from '@industrializacao/hooks/useRecipes';
import { Loader2 } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { useToast } from '@shared/components/ui/use-toast';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import ProductCombobox from '@shared/components/ui/ProductCombobox';
import { PACKAGING_TYPES } from '@industrializacao/lib/packagingTypes';
import { fmtNumber } from '@/i18n/formatters';
import { translatePackagingType } from '@/i18n/domainMaps';
import { getLatestRecipeForProduct } from '@industrializacao/lib/recipeRevisions';
import { loadProdutosIndustrializacao, buildIndPaSelectOptions, } from '@industrializacao/lib/cadastroProdutosOptions';
import { registrarUsoProduto } from '@transbordo/lib/cadastroProdutosCentral';
import { ensureTankaByNome } from '@transbordo/lib/cadastroTankaCentral';
import SearchableSelect from '@transbordo/components/cadastro/SearchableSelect';
import { useChemflowClientes } from '@transbordo/hooks/useChemflowCatalogs';
import { ensureClienteByNome } from '@transbordo/lib/ensureCliente';
const emptyForm = () => ({
    container_number: '',
    barril_number: '',
    type: 'Tankagem',
    product: '',
    client: '',
    lot: '',
    volume: '',
    density: '',
    tare: '',
    seals: '',
    sling: '',
    gps: '',
    min_test_date: '',
});
/**
 * @param {{ recipes?: Array }} props `recipes` — quando informado pelo pai, evita um segundo
 *   fetch + assinatura realtime de Recipe enquanto o diálogo está fechado.
 */
export default function AddTankDialog({ open, onOpenChange, onSaved, recipes: recipesProp }) {
    const { t, i18n } = useTranslation();
    const lang = i18n.language;
    const [form, setForm] = useState(emptyForm());
    const [saving, setSaving] = useState(false);
    const { toast } = useToast();
    const { user: internalUser } = useInternalAuth();
    const { data: ownRecipes } = useRecipes('-updated_date', 500, { enabled: !recipesProp });
    const recipes = recipesProp ?? ownRecipes;
    const [catalogProdutos, setCatalogProdutos] = useState([]);
    useEffect(() => {
        if (open)
            setForm(emptyForm());
    }, [open]);
    useEffect(() => {
        if (!open)
            return;
        let cancelled = false;
        loadProdutosIndustrializacao()
            .then((rows) => {
            if (!cancelled)
                setCatalogProdutos(rows || []);
        })
            .catch(() => {
            if (!cancelled)
                setCatalogProdutos([]);
        });
        return () => {
            cancelled = true;
        };
    }, [open]);
    const productOptions = useMemo(() => buildIndPaSelectOptions({
        produtos: catalogProdutos,
        recipes,
        currentProductName: form.product,
    }).filter((o) => o.value), [catalogProdutos, recipes, form.product]);
    const handleProductSelect = (product) => {
        const fromOpt = productOptions.find((o) => o.value === product);
        const recipe = fromOpt?.item?.recipe || getLatestRecipeForProduct(recipes, product);
        const catalog = fromOpt?.item?.produto;
        setForm((prev) => ({
            ...prev,
            product,
            client: catalog?.cliente_nome || recipe?.client || prev.client,
            density: catalog?.densidade && catalog.densidade !== '-'
                ? String(catalog.densidade)
                : recipe?.density != null
                    ? String(recipe.density)
                    : prev.density,
        }));
    };
    const set = (field, value) => setForm(prev => ({ ...prev, [field]: value }));
    const density = parseFloat(form.density) || 0;
    const volume = parseFloat(form.volume) || 0;
    const netWeight = density > 0 ? volume * density : 0;
    const grossWeight = netWeight + (parseFloat(form.tare) || 0);
    const isValid = form.container_number.trim() && form.product.trim() && form.volume && form.tare !== '';
    const fmt3 = (n) => fmtNumber(n, { minimumFractionDigits: 3, maximumFractionDigits: 3 }, lang);
    const { data: clientesCatalog = [] } = useChemflowClientes();
    const handleSave = async () => {
        if (!isValid) {
            toast({ title: t('containers.addTank.errors.required'), variant: 'destructive' });
            return;
        }
        setSaving(true);
        try {
            const existing = await base44.entities.Container.list('-created_date', 500);
            const maxRegId = existing.reduce((max, c) => Math.max(max, c.registration_id || 0), 0);
            const operatorName = internalUser?.nome_completo || internalUser?.nome || '';
            if (form.client?.trim()) {
                await ensureClienteByNome(form.client.trim()).catch(() => { });
            }
            // Free-text / produto novo: garante presença no cadastro central
            try {
                await registrarUsoProduto({
                    codigo: form.product.trim().slice(0, 40) || form.product.trim(),
                    nome: form.product.trim(),
                    modulo: 'INDUSTRIALIZACAO',
                    attrs: {
                        cliente_nome: form.client || '',
                        densidade: form.density || '-',
                        densidade_tabelada: Boolean(form.density),
                    },
                });
            }
            catch {
                // RPC ausente ou falha não bloqueia entrada de tanque
            }
            // Garante identidade física no cadastro mestre (não duplica se nome já existe)
            if ((form.type || '') === 'Tankagem' || (form.type || '').toLowerCase().includes('tank')) {
                try {
                    await ensureTankaByNome({
                        nome: form.container_number.trim(),
                        clienteNome: form.client || '',
                    });
                }
                catch (tankErr) {
                    if (tankErr?.code !== 'TANKA_NOME_DUPLICADO') {
                        console.warn('[AddTankDialog] ensureTankaByNome:', tankErr);
                    }
                }
            }
            await base44.entities.Container.create({
                op_number: '',
                container_number: form.container_number,
                barril_number: form.barril_number || '',
                registration_id: maxRegId + 1,
                product: form.product,
                client: form.client || '',
                lot: form.lot || '',
                type: form.type,
                volume: parseFloat(form.volume) || 0,
                tare: parseFloat(form.tare) || 0,
                validacao: 'VALIDADO',
                net_weight: netWeight,
                gross_weight: grossWeight,
                seals: form.seals || '',
                sling: form.sling || '',
                gps: form.gps || '',
                min_test_date: form.min_test_date || null,
                operator: operatorName,
                status: 'No Pátio',
            });
            toast({
                title: t('containers.addTank.success.title'),
                description: t('containers.addTank.success.description', { number: form.container_number }),
            });
            onSaved?.();
            onOpenChange(false);
        }
        catch (err) {
            toast({ title: t('containers.addTank.errors.registerFailed'), description: err.message, variant: 'destructive' });
        }
        finally {
            setSaving(false);
        }
    };
    return (_jsx(Dialog, { open: open, onOpenChange: onOpenChange, children: _jsxs(DialogContent, { className: "max-w-2xl max-h-[92vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsx(DialogTitle, { className: "text-sm font-bold text-gray-800", children: t('containers.addTank.title') }) }), _jsxs("div", { className: "space-y-5", children: [_jsxs("div", { children: [_jsx("h4", { className: "text-sm font-bold mb-3", style: { color: '#2A5A95' }, children: t('containers.addTank.productData') }), _jsxs("div", { className: "grid grid-cols-2 gap-3", children: [_jsxs("div", { className: "col-span-2", children: [_jsxs("label", { className: "text-xs font-medium text-gray-500 mb-1 block", children: [t('common.product'), " *"] }), _jsx(ProductCombobox, { value: form.product, onChange: handleProductSelect, options: productOptions, allowFreeText: true, placeholder: t('containers.addTank.selectProduct') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-gray-500 mb-1 block", children: t('common.client') }), _jsx(SearchableSelect, { value: form.client || '', options: clientesCatalog, getOptionLabel: (c) => c.nome, getOptionValue: (c) => c.id, onChange: (label) => set('client', label), placeholder: t('common.client'), inputClassName: "h-10 text-sm" })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-gray-500 mb-1 block", children: t('common.lot') }), _jsx(Input, { value: form.lot, onChange: e => set('lot', e.target.value), className: "h-10 text-sm", placeholder: t('common.lot') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-gray-500 mb-1 block", children: t('recipes.simulator.density') }), _jsx(Input, { type: "number", step: "0.001", value: form.density, onChange: e => set('density', e.target.value), className: "h-10 text-sm", placeholder: "1.000" })] })] })] }), _jsxs("div", { children: [_jsx("h4", { className: "text-sm font-bold mb-3", style: { color: '#2A5A95' }, children: t('containers.addTank.packagingData') }), _jsxs("div", { className: "grid grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-3", children: [_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-gray-500 mb-1 block", children: [t('containers.fields.plateNumber'), " *"] }), _jsx(Input, { value: form.container_number, onChange: e => set('container_number', e.target.value), className: "h-10 text-sm", placeholder: t('containers.addTank.platePlaceholder') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-gray-500 mb-1 block", children: t('containers.fields.barrelNumber') }), _jsx(Input, { value: form.barril_number, onChange: e => set('barril_number', e.target.value), className: "h-10 text-sm", placeholder: t('containers.addTank.barrelPlaceholder') })] }), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-gray-500 mb-1 block", children: [t('packaging.fields.type'), " *"] }), _jsxs(Select, { value: form.type, onValueChange: v => set('type', v), children: [_jsx(SelectTrigger, { className: "h-10 text-sm", children: _jsx(SelectValue, {}) }), _jsx(SelectContent, { children: PACKAGING_TYPES.map(pt => _jsx(SelectItem, { value: pt, children: translatePackagingType(pt) }, pt)) })] })] }), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-gray-500 mb-1 block", children: [t('production.packaging.volume'), " *"] }), _jsx(Input, { type: "number", value: form.volume, onChange: e => set('volume', e.target.value), className: "h-10 text-sm text-right", placeholder: "0" })] }), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-gray-500 mb-1 block", children: [t('containers.vasilhames.tare'), " *"] }), _jsx(Input, { type: "number", value: form.tare, onChange: e => set('tare', e.target.value), className: "h-10 text-sm text-right", placeholder: "0" })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-gray-500 mb-1 block", children: t('containers.vasilhames.minTestDate') }), _jsx(Input, { type: "date", value: form.min_test_date, onChange: e => set('min_test_date', e.target.value), className: "h-10 text-sm" })] }), _jsxs("div", { className: "lg:col-span-2", children: [_jsx("label", { className: "text-xs font-medium text-gray-500 mb-1 block", children: t('packaging.fields.seals') }), _jsx(Input, { value: form.seals, onChange: e => set('seals', e.target.value), className: "h-10 text-sm", placeholder: t('packaging.fields.seals') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-gray-500 mb-1 block", children: t('containers.vasilhames.sling') }), _jsx(Input, { value: form.sling, onChange: e => set('sling', e.target.value), className: "h-10 text-sm", placeholder: t('containers.vasilhames.sling') })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-gray-500 mb-1 block", children: t('containers.vasilhames.gps') }), _jsx(Input, { value: form.gps, onChange: e => set('gps', e.target.value), className: "h-10 text-sm", placeholder: t('containers.vasilhames.gps') })] })] })] }), _jsxs("div", { className: "grid grid-cols-2 gap-3 text-sm border rounded-lg px-4 py-3 bg-muted/50", children: [_jsxs("div", { children: [_jsx("p", { className: "text-[10px] font-semibold text-gray-400 uppercase tracking-wide", children: t('containers.addTank.netWeight') }), _jsx("p", { className: "font-bold text-green-700", children: fmt3(netWeight) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-[10px] font-semibold text-gray-400 uppercase tracking-wide", children: t('containers.addTank.grossWeight') }), _jsx("p", { className: "font-bold", children: fmt3(grossWeight) })] })] }), _jsxs("div", { className: "flex justify-end gap-2 mt-2", children: [_jsx(Button, { variant: "outline", onClick: () => onOpenChange(false), disabled: saving, children: t('buttons.cancel') }), _jsx(Button, { onClick: handleSave, disabled: saving || !isValid, style: { background: '#1E40AF', color: 'white' }, children: saving ? _jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), " ", t('containers.addTank.saving')] }) : t('containers.addTank.registerEntry') })] })] })] }) }));
}
