import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { useRecipes } from '@industrializacao/hooks/useRecipes';
import { loadRecipeForProduction } from '@industrializacao/lib/checklists/loadRecipeForProduction';
import { findRevisionByAnchorId } from '@industrializacao/lib/recipeComposition';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Switch } from '@shared/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import ProductCombobox from '@shared/components/ui/ProductCombobox';
import Combobox from '@shared/components/ui/combobox';
import { X, Loader2, Lock } from 'lucide-react';
import moment from 'moment';
import LoadingOverlay from '@shared/components/ui/LoadingOverlay';
import { generatePublicToken } from '@industrializacao/lib/publicToken';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { fmtNumber, fmtVolume } from '@/i18n/formatters';
import { translatePriority } from '@/i18n/domainMaps';
import { useToast } from '@shared/components/ui/use-toast';
import { parseArr, calcMassBalance, canSaveStandard, canSaveFractional, calcVolumeMetrics, buildSupplyHistoryEntry, flattenAllocatedLots, calcMpDeficits, mergeMpDeficitsPreservingLots, mpQtyNeededKg, isContainerFractional, productionOfContainer, containerDisplayVolume, } from '@industrializacao/lib/fractionalSupply';
import { getLatestRecipeForProduct, getRevisionsForProduct, getRevisionNumber, orderMatchesSelectedProduct } from '@industrializacao/lib/recipeRevisions';
import { buildRecipeProductSelectOptions } from '@industrializacao/lib/cadastroProdutosOptions';
import { createProductionWithUniqueOp, parseOpNumber } from '@industrializacao/lib/allocateOpNumber';
import { deductStockBatch } from '@industrializacao/lib/stockRpc';
import { lerAtual, mesmasMateriasPrimas } from '@industrializacao/lib/lerAtual';
import { comCompensacao } from '@shared/lib/compensacao';
import { useSubmitGuard } from '@industrializacao/hooks/useSubmitGuard';
import { resolveProductionRecipe, syncFractionalVolumesAfterMpChange, } from '@industrializacao/lib/syncProductionMpVolumes';
import { densityForMpConversion } from '@industrializacao/lib/productionViewUtils';
const convertToKg = (value, unit, density) => {
    const d = density || 1;
    switch (unit) {
        case 'kg': return value;
        case 'L': return value * d;
        case 'gal': return value * 3.78541 * d;
        case 'lb': return value * 0.453592;
        default: return value;
    }
};
const round3 = (n) => Math.round((n + Number.EPSILON) * 1000) / 1000;
const convertFromKg = (kg, unit, density) => {
    const d = density || 1;
    switch (unit) {
        case 'kg': return kg;
        case 'L': return kg / d;
        case 'gal': return kg / (3.78541 * d);
        case 'lb': return kg / 0.453592;
        default: return kg;
    }
};
const groupUsedIntoMpList = (used, recipe) => {
    const rawMaterials = parseArr(recipe?.raw_materials);
    const map = new Map();
    for (const rm of rawMaterials) {
        map.set(rm.mp_code, {
            mp_code: rm.mp_code,
            mp_name: rm.mp_name,
            percentage: rm.percentage,
            mp_density: rm.mp_density,
            quantity_kg: rm.quantity_kg,
            lots: [],
            locked: true,
        });
    }
    for (const u of used) {
        if (!map.has(u.mp_code)) {
            map.set(u.mp_code, {
                mp_code: u.mp_code,
                mp_name: u.mp_name,
                lots: [],
                locked: true,
            });
        }
        map.get(u.mp_code).lots.push({
            stock_id: u.stock_id,
            lot: u.lot,
            qty_fiscal: u.qty_fiscal,
            qty_operational: u.qty_operational,
            qty_operational_raw: u.qty_operational,
            locked: true,
        });
    }
    return Array.from(map.values());
};
export default function NovaProducao() {
    const { t, i18n } = useTranslation();
    const { toast } = useToast();
    const [searchParams] = useSearchParams();
    const complementId = searchParams.get('complement');
    const isComplementMode = !!complementId;
    const { data: recipes, loading } = useRecipes('-created_date', 2000);
    // Ref para acessar a lista mais recente de receitas dentro de efeitos assíncronos
    // sem precisar re-disparar o efeito a cada atualização de `recipes` (realtime/poll).
    const recipesRef = useRef(recipes);
    recipesRef.current = recipes;
    const { data: allOrders } = useRealtimeEntity('Order', () => base44.entities.Order.list('-created_date', 500));
    const { data: stocks } = useRealtimeEntity('RawMaterialStock', () => base44.entities.RawMaterialStock.list('-created_date', 500));
    const { data: containers } = useRealtimeEntity('Container', () => base44.entities.Container.list('-created_date', 500));
    const { data: productionsList } = useRealtimeEntity('Production', () => base44.entities.Production.list('-created_date', 500));
    const { data: transfers } = useRealtimeEntity('Transfer', () => base44.entities.Transfer.list('-created_date', 500));
    const navigate = useNavigate();
    const { user: internalUser } = useInternalAuth();
    const [form, setForm] = useState({
        date: new Date().toISOString().split('T')[0],
        product: '', client: '', recipe_id: '', recipe_revision: '',
        order_id: '', client_order: '', volume_pending: 0,
        volume: '', priority: 'Média', packaging_type: '', observations: '',
        density: '', mass: 0
    });
    const [mpList, setMpList] = useState([]);
    const [deficitMpList, setDeficitMpList] = useState([]);
    const [complementProduction, setComplementProduction] = useState(null);
    const [complementRecipe, setComplementRecipe] = useState(null);
    const [complementLoading, setComplementLoading] = useState(isComplementMode);
    const [fractionalSupply, setFractionalSupply] = useState(false);
    const [complementPackaging, setComplementPackaging] = useState(false);
    const [complementContainerId, setComplementContainerId] = useState('');
    const [saving, setSaving] = useState(false);
    const { busy: submitBusy, run: runSubmit } = useSubmitGuard();
    const productOptions = useMemo(() => buildRecipeProductSelectOptions({
        recipes,
        currentProductName: form.product,
    }), [recipes, form.product]);
    const orders = useMemo(() => allOrders.filter(o => o.status === 'Pendente' || o.status === 'Em produção'), [allOrders]);
    const packagingOptions = useMemo(() => {
        const isDashOnly = (v) => !v || /^[\-–—]+$/.test(v);
        const normalizeLabel = (raw) => {
            let s = String(raw || '').trim();
            if (!s)
                return '';
            // Remove hífens/traços soltos nas extremidades (ex.: "- TANKA 38", "TANKA 38 -")
            s = s.replace(/^(?:[\s\-–—]+)+|(?:[\s\-–—]+)+$/g, '').trim();
            // Colapsa sufixos tipo "TANKA 38 - -"
            s = s.replace(/(?:\s*[\-–—]\s*)+$/g, '').trim();
            return s;
        };
        const seen = new Map();
        const add = (raw) => {
            const trimmed = normalizeLabel(raw);
            if (!trimmed)
                return;
            const key = trimmed.toLowerCase();
            if (!seen.has(key))
                seen.set(key, trimmed);
        };
        (containers || [])
            .filter(c => c.status === 'No Pátio')
            .forEach(c => {
            const plateRaw = (c.container_number || '').trim();
            const barrilRaw = (c.barril_number || '').trim();
            const plate = isDashOnly(plateRaw) ? '' : plateRaw;
            const barril = isDashOnly(barrilRaw) ? '' : barrilRaw;
            if (!plate && !barril)
                return;
            // Só junta placa + barril quando ambos são úteis (evita "TANKA 38 - -")
            if (plate && barril)
                add(`${plate} - ${barril}`);
            else
                add(plate || barril);
        });
        (productionsList || []).forEach(p => {
            add(p.packaging_type);
            add(p.packaging_info);
        });
        return Array.from(seen.values())
            .sort((a, b) => a.localeCompare(b))
            .map(label => ({ value: label, label }));
    }, [containers, productionsList]);
    const fractionalContainersForProduct = useMemo(() => {
        const product = (form.product || '').trim();
        if (!product)
            return [];
        return (containers || []).filter((c) => {
            if ((c.product || '').trim() !== product)
                return false;
            if (c.status && c.status !== 'No Pátio')
                return false;
            if ((parseFloat(c.volume) || 0) <= 0.001)
                return false;
            const prod = productionOfContainer(c, productionsList || []);
            return isContainerFractional(c, prod, transfers || []);
        });
    }, [containers, form.product, productionsList, transfers]);
    const selectedComplementContainer = useMemo(() => (containers || []).find((c) => c.id === complementContainerId) || null, [containers, complementContainerId]);
    const containerLabel = (c) => {
        const plate = (c.container_number || '').trim();
        const barril = (c.barril_number || '').trim();
        if (plate && barril && !/^[\-–—]+$/.test(barril))
            return `${plate} - ${barril}`;
        return plate || barril || c.registration_id || c.id;
    };
    useEffect(() => {
        if (!complementPackaging)
            return;
        if (!form.product) {
            setComplementContainerId('');
            return;
        }
        if (complementContainerId && !fractionalContainersForProduct.some((c) => c.id === complementContainerId)) {
            setComplementContainerId('');
            setForm((prev) => ({ ...prev, packaging_type: '' }));
        }
    }, [complementPackaging, form.product, complementContainerId, fractionalContainersForProduct]);
    useEffect(() => {
        if (!isComplementMode || !complementId)
            return;
        let cancelled = false;
        setComplementLoading(true);
        (async () => {
            try {
                const prod = await base44.entities.Production.get(complementId);
                if (cancelled)
                    return;
                if (!prod?.fractional_supply || prod.complement_status === 'Completa') {
                    toast({ title: t('common.error'), description: t('production.fractional.validationExceeds'), variant: 'destructive' });
                    navigate('/producoes');
                    return;
                }
                let recipe = null;
                if (prod.recipe_id) {
                    recipe = await loadRecipeForProduction(prod);
                }
                if (!recipe) {
                    const cachedRecipes = recipesRef.current;
                    recipe =
                        findRevisionByAnchorId(cachedRecipes, prod.recipe_id) ||
                            cachedRecipes.find((r) => r.product_name === prod.product) ||
                            null;
                }
                setComplementProduction(prod);
                setComplementRecipe(recipe);
                setForm({
                    date: prod.date ? moment(prod.date).format('YYYY-MM-DD') : new Date().toISOString().split('T')[0],
                    product: prod.product || '',
                    client: prod.client || '',
                    recipe_id: prod.recipe_id || recipe?.id || '',
                    recipe_revision: prod.recipe_revision || '',
                    order_id: prod.order_id || '',
                    client_order: prod.client_order || '',
                    volume_pending: 0,
                    volume: String(prod.volume || ''),
                    priority: prod.priority || 'Média',
                    packaging_type: prod.packaging_type || '',
                    observations: prod.observations || '',
                    density: String(prod.density || ''),
                    mass: prod.mass || (prod.volume || 0) * (prod.density || 1),
                });
                setMpList(groupUsedIntoMpList(parseArr(prod.raw_materials_used), recipe));
            }
            catch {
                if (!cancelled)
                    navigate('/producoes');
            }
            finally {
                if (!cancelled)
                    setComplementLoading(false);
            }
        })();
        return () => { cancelled = true; };
    }, [isComplementMode, complementId, navigate, toast, t]);
    useEffect(() => {
        if (!isComplementMode || !complementProduction || !complementRecipe)
            return;
        // Re-run on stocks poll so derived deficit metadata stays fresh; lot selections are preserved.
        void stocks;
        const fresh = calcMpDeficits(complementRecipe, complementProduction);
        setDeficitMpList((prev) => {
            if (!prev.length)
                return fresh;
            return mergeMpDeficitsPreservingLots(fresh, prev);
        });
    }, [isComplementMode, complementProduction, complementRecipe, stocks]);
    const recalculateMp = (mp, mass, density) => {
        const qtyNeededKg = (isComplementMode && mp.deficit_kg != null)
            ? mp.deficit_kg
            : mpQtyNeededKg(mp, mass, density);
        let remainingKg = qtyNeededKg;
        const lots = mp.lots.map(lot => {
            if (lot.locked)
                return lot;
            if (!lot.stock_id) {
                const remKg = Math.max(0, remainingKg);
                return {
                    ...lot,
                    qty_fiscal: round3(remKg),
                    qty_operational: round3(remKg),
                    qty_operational_raw: remKg,
                };
            }
            const stock = stocks.find(s => s.id === lot.stock_id);
            const unit = stock?.unit || 'kg';
            const d = densityForMpConversion(stock, mp.mp_density);
            const stockAvailableKg = convertToKg(stock?.current_stock || 0, unit, d);
            const qtyKg = Math.min(stockAvailableKg, Math.max(0, remainingKg));
            remainingKg -= qtyKg;
            const qtyFiscal = convertFromKg(qtyKg, unit, d);
            return {
                ...lot,
                qty_fiscal: round3(qtyFiscal),
                qty_operational: round3(qtyKg),
                qty_operational_raw: qtyKg,
            };
        });
        return { ...mp, lots, qty_needed_raw: qtyNeededKg };
    };
    const ensureSingleEmptyLotIfNeeded = (mp) => {
        const neededKg = (isComplementMode && mp.deficit_kg != null)
            ? mp.deficit_kg
            : (mp.qty_needed_raw ?? 0);
        const filled = mp.lots.filter((l) => l.stock_id);
        const totalUsed = filled.reduce((s, l) => s + (l.qty_operational_raw || l.qty_operational || 0), 0);
        const remaining = neededKg - totalUsed;
        let lots = [...filled];
        if (remaining > 0.001 || lots.length === 0) {
            const empty = mp.lots.find((l) => !l.stock_id);
            lots.push(empty || { stock_id: '', lot: '', qty_fiscal: 0, qty_operational: 0, qty_operational_raw: 0 });
        }
        return { ...mp, lots };
    };
    const handleProductSelect = (productName) => {
        if (isComplementMode)
            return;
        const fromOpt = productOptions.find((o) => o.value === productName);
        const recipe = fromOpt?.item?.recipe || getLatestRecipeForProduct(recipes, productName);
        if (!recipe) {
            toast({
                title: t('production.new.errors.noRecipe', {
                    defaultValue: 'Produto sem receita cadastrada',
                }),
                description: t('production.new.errors.noRecipeDesc', {
                    defaultValue: 'Selecione um produto que possua receita na Industrialização.',
                }),
                variant: 'destructive',
            });
            return;
        }
        const linkedOrder = orders.find(o => orderMatchesSelectedProduct(o.product, productName, recipes));
        setForm(prev => ({
            ...prev, product: productName, client: recipe.client || '',
            recipe_id: recipe.id, recipe_revision: recipe.revision || '',
            density: recipe.density || 0,
            order_id: linkedOrder?.id || '', client_order: linkedOrder?.client_order || '',
            volume_pending: linkedOrder?.volume_pending || 0,
        }));
        const mps = parseArr(recipe.raw_materials).map(m => ({
            mp_code: m.mp_code, mp_name: m.mp_name, percentage: m.percentage, mp_density: m.mp_density, quantity_kg: m.quantity_kg,
            lots: [{ stock_id: '', lot: '', qty_fiscal: 0, qty_operational: 0 }],
        }));
        setMpList(mps);
    };
    // Permite trocar manualmente a revisão da receita do produto já selecionado.
    // A produção (OP) sempre usa exatamente a revisão escolhida aqui, nunca a mais
    // recente automaticamente, caso o usuário selecione outra.
    const productRevisions = useMemo(() => getRevisionsForProduct(recipes, form.product), [recipes, form.product]);
    const handleRevisionSelect = (recipeId) => {
        if (isComplementMode)
            return;
        const recipe = recipes.find(r => r.id === recipeId);
        if (!recipe)
            return;
        setForm(prev => ({
            ...prev,
            recipe_id: recipe.id,
            recipe_revision: recipe.revision || '',
            density: recipe.density || prev.density,
        }));
        const density = parseFloat(recipe.density ?? form.density) || 1;
        const mass = form.mass || 0;
        const mps = parseArr(recipe.raw_materials).map(m => recalculateMp({
            mp_code: m.mp_code, mp_name: m.mp_name, percentage: m.percentage, mp_density: m.mp_density, quantity_kg: m.quantity_kg,
            lots: [{ stock_id: '', lot: '', qty_fiscal: 0, qty_operational: 0 }],
        }, mass, density));
        setMpList(mps);
    };
    const handleVolumeChange = (rawVol) => {
        if (isComplementMode)
            return;
        const vol = parseFloat(rawVol) || 0;
        const density = parseFloat(form.density) || 1;
        const mass = round3(vol * density);
        setForm(prev => ({ ...prev, volume: rawVol, mass }));
        setMpList(prev => prev.map(mp => recalculateMp(mp, mass, density)));
    };
    const handleDensityChange = (rawDensity) => {
        if (isComplementMode)
            return;
        const density = parseFloat(rawDensity) || 0;
        const vol = parseFloat(form.volume) || 0;
        const mass = round3(vol * density);
        setForm(prev => ({ ...prev, density: rawDensity, mass }));
        setMpList(prev => prev.map(mp => recalculateMp(mp, mass, density)));
    };
    // Permite arredondar/ajustar a massa total sem alterar volume nem densidade.
    // As necessidades de MP e o balanço passam a usar este valor.
    const handleMassChange = (rawMass) => {
        if (isComplementMode)
            return;
        const mass = round3(parseFloat(rawMass) || 0);
        const density = parseFloat(form.density) || 1;
        setForm(prev => ({ ...prev, mass: rawMass === '' ? 0 : mass }));
        setMpList(prev => prev.map(mp => recalculateMp(mp, mass, density)));
    };
    const handleLotSelect = (mpIdx, lotIdx, stockId, listSetter, list) => {
        const stock = stocks.find(s => s.id === stockId);
        if (stock?.bloqueado) {
            toast({
                title: 'Lote bloqueado',
                description: 'Este lote está bloqueado e não pode ser utilizado em uma nova produção.',
                variant: 'destructive',
            });
            return;
        }
        listSetter(prev => {
            const updated = [...prev];
            const lots = [...updated[mpIdx].lots];
            lots[lotIdx] = { ...lots[lotIdx], stock_id: stockId, lot: stock?.lot || '' };
            updated[mpIdx] = { ...updated[mpIdx], lots };
            const mass = form.mass;
            const density = parseFloat(form.density) || 1;
            const recalculated = updated.map((mp, i) => i === mpIdx ? recalculateMp(mp, mass, density) : mp);
            const mp = recalculated[mpIdx];
            if (isComplementMode) {
                let next = ensureSingleEmptyLotIfNeeded(mp);
                next = recalculateMp(next, mass, density);
                next = ensureSingleEmptyLotIfNeeded(next);
                recalculated[mpIdx] = next;
            }
            else {
                const totalUsed = mp.lots.reduce((s, l) => s + (l.qty_operational_raw || l.qty_operational || 0), 0);
                const neededKg = mp.qty_needed_raw ?? 0;
                const diff = neededKg - totalUsed;
                const isLastLot = lotIdx === mp.lots.length - 1;
                if (isLastLot && diff > 0.001) {
                    recalculated[mpIdx] = {
                        ...mp,
                        lots: [...mp.lots, { stock_id: '', lot: '', qty_fiscal: 0, qty_operational: 0 }],
                    };
                }
            }
            return recalculated;
        });
    };
    const handleQtyFiscalChange = (mpIdx, lotIdx, rawVal, listSetter) => {
        const val = parseFloat(rawVal) || 0;
        listSetter(prev => {
            const updated = [...prev];
            const lots = [...updated[mpIdx].lots];
            const lot = { ...lots[lotIdx] };
            if (lot.locked)
                return prev;
            lot.qty_fiscal = round3(val);
            const mp = updated[mpIdx];
            const stock = lot.stock_id ? stocks.find(s => s.id === lot.stock_id) : null;
            const unit = stock?.unit || 'kg';
            const d = densityForMpConversion(stock, mp.mp_density);
            const kg = convertToKg(val, unit, d);
            lot.qty_operational = round3(kg);
            lot.qty_operational_raw = kg;
            lots[lotIdx] = lot;
            updated[mpIdx] = { ...updated[mpIdx], lots };
            return updated;
        });
    };
    const handleQtyOperationalChange = (mpIdx, lotIdx, rawVal, listSetter, maxKg) => {
        let val = parseFloat(rawVal) || 0;
        if (maxKg != null)
            val = Math.min(val, maxKg);
        listSetter(prev => {
            const updated = [...prev];
            const lots = [...updated[mpIdx].lots];
            const lot = { ...lots[lotIdx] };
            if (lot.locked)
                return prev;
            lot.qty_operational = round3(val);
            lot.qty_operational_raw = val;
            const mp = updated[mpIdx];
            const stock = lot.stock_id ? stocks.find(s => s.id === lot.stock_id) : null;
            const unit = stock?.unit || 'kg';
            const d = densityForMpConversion(stock, mp.mp_density);
            const fiscal = convertFromKg(val, unit, d);
            lot.qty_fiscal = round3(fiscal);
            lots[lotIdx] = lot;
            updated[mpIdx] = { ...updated[mpIdx], lots };
            return updated;
        });
    };
    const addLot = (mpIdx, listSetter) => {
        listSetter(prev => {
            const n = [...prev];
            n[mpIdx] = { ...n[mpIdx], lots: [...n[mpIdx].lots, { stock_id: '', lot: '', qty_fiscal: 0, qty_operational: 0 }] };
            return n;
        });
    };
    const removeLot = (mpIdx, lotIdx, listSetter) => {
        listSetter(prev => {
            const updated = [...prev];
            const lots = updated[mpIdx].lots.filter((_, i) => i !== lotIdx);
            const newLots = lots.length ? lots : [{ stock_id: '', lot: '', qty_fiscal: 0, qty_operational: 0 }];
            updated[mpIdx] = { ...updated[mpIdx], lots: newLots };
            const mass = form.mass;
            const density = parseFloat(form.density) || 1;
            return updated.map((mp, i) => {
                if (i !== mpIdx)
                    return mp;
                let next = recalculateMp(mp, mass, density);
                if (isComplementMode) {
                    next = ensureSingleEmptyLotIfNeeded(next);
                    next = recalculateMp(next, mass, density);
                    next = ensureSingleEmptyLotIfNeeded(next);
                }
                return next;
            });
        });
    };
    const balance = calcMassBalance(isComplementMode ? [...mpList, ...deficitMpList] : mpList);
    const { totalOperationQty, totalNeeded, massDiff } = balance;
    const massOk = fractionalSupply
        ? canSaveFractional(balance, form.mass, mpList)
        : canSaveStandard(balance, form.mass, mpList);
    const complementNewQty = deficitMpList.reduce((s, mp) => s + mp.lots.filter(l => l.stock_id).reduce((ls, l) => ls + (l.qty_operational_raw ?? l.qty_operational ?? 0), 0), 0);
    const complementCanSave = isComplementMode && complementNewQty > 0 && !deficitMpList.some(mp => {
        const newKg = mp.lots.filter(l => l.stock_id).reduce((s, l) => s + (l.qty_operational_raw ?? l.qty_operational ?? 0), 0);
        return newKg > mp.deficit_kg + 0.001 || mp.lots.some(l => l.stock_id && (l.qty_operational_raw ?? l.qty_operational ?? 0) < 0);
    });
    const pendingVolumeL = fractionalSupply && !isComplementMode
        ? calcVolumeMetrics(form.volume, totalOperationQty, totalNeeded).volume_pendente
        : 0;
    const fmt3 = (n) => fmtNumber(n, { minimumFractionDigits: 3, maximumFractionDigits: 3 }, i18n.language);
    const lotsBlocked = (lotsSource) => {
        for (const mp of lotsSource || []) {
            for (const lot of mp.lots || []) {
                if (!lot.stock_id)
                    continue;
                const qty = Number(lot.qty_fiscal) || Number(lot.qty_operational) || 0;
                if (qty <= 0 && !lot.stock_id)
                    continue;
                const stock = stocks.find((s) => s.id === lot.stock_id);
                if (stock?.bloqueado) {
                    toast({
                        title: 'Lote bloqueado',
                        description: 'Este lote está bloqueado e não pode ser utilizado em uma nova produção.',
                        variant: 'destructive',
                    });
                    return true;
                }
            }
        }
        return false;
    };
    const lotsExceedStock = (lotsSource) => {
        if (lotsBlocked(lotsSource))
            return true;
        const needed = new Map();
        for (const mp of lotsSource || []) {
            for (const lot of mp.lots || []) {
                const qty = Number(lot.qty_fiscal) || 0;
                if (!lot.stock_id || qty <= 0)
                    continue;
                const prev = needed.get(lot.stock_id) || { qty: 0, mp, lot };
                prev.qty += qty;
                needed.set(lot.stock_id, prev);
            }
        }
        for (const [stockId, row] of needed) {
            const stock = stocks.find((s) => s.id === stockId);
            if (!stock)
                continue;
            const available = Number(stock.current_stock) || 0;
            if (row.qty > available + 0.0005) {
                toast({
                    title: t('production.messages.mpStockInsufficient'),
                    description: t('production.messages.mpStockInsufficientDetail', {
                        mp: row.mp.mp_name || row.mp.mp_code,
                        lot: stock.lot || row.lot.lot || t('common.notAvailable'),
                        available: fmt3(available),
                        unit: stock.unit || 'kg',
                    }),
                    variant: 'destructive',
                });
                return true;
            }
        }
        return false;
    };
    const deductStock = async (lotsSource) => {
        const stockDeductions = {};
        for (const mp of lotsSource) {
            for (const lot of mp.lots) {
                if (lot.stock_id && lot.qty_fiscal > 0) {
                    stockDeductions[lot.stock_id] = (stockDeductions[lot.stock_id] || 0) + lot.qty_fiscal;
                }
            }
        }
        const items = Object.entries(stockDeductions).map(([stock_id, qty]) => ({
            stock_id,
            qty: Number(qty),
        }));
        if (items.length === 0)
            return;
        await deductStockBatch(items);
    };
    const save = async () => {
        if (!form.product || !form.volume)
            return;
        if (!massOk)
            return;
        if (complementPackaging && !complementContainerId)
            return;
        setSaving(true);
        const volNum = parseFloat(form.volume) || 0;
        const densityNum = parseFloat(form.density) || 0;
        const operatorName = internalUser?.nome_completo || internalUser?.nome || internalUser?.full_name || '';
        try {
            if (lotsExceedStock(mpList)) {
                setSaving(false);
                return;
            }
            const allocatedLots = flattenAllocatedLots(mpList);
            const metrics = calcVolumeMetrics(volNum, totalOperationQty, totalNeeded);
            const { volume_pending, order_id, client_order, ...productionFields } = form;
            // O lote deriva do número da OP, então o payload é remontado a cada
            // tentativa de realocação (ver createProductionWithUniqueOp).
            const buildProductionData = (opNumber) => {
                const data = {
                    ...productionFields,
                    date: new Date(form.date).toISOString(),
                    volume: volNum,
                    density: densityNum,
                    op_number: opNumber,
                    lot: `${moment().format('YYMMDD')}-${String(parseOpNumber(opNumber)).padStart(3, '0')}`,
                    public_token: generatePublicToken(),
                    status: 'Aguardando Início',
                    operator: operatorName,
                    order_id: form.order_id,
                    client_order: form.client_order,
                    unit_price: recipes.find(r => r.id === form.recipe_id)?.price || 0,
                    total_value: (volNum * densityNum) * (recipes.find(r => r.id === form.recipe_id)?.price || 0),
                    raw_materials_used: mpList.flatMap(m => m.lots.filter(l => l.stock_id).map(l => {
                        const stock = stocks.find(s => s.id === l.stock_id);
                        return {
                            mp_code: m.mp_code,
                            mp_name: m.mp_name,
                            stock_id: l.stock_id,
                            lot: l.lot,
                            unit: stock?.unit || 'kg',
                            density: stock?.density || null,
                            qty_fiscal: l.qty_fiscal,
                            qty_operational: l.qty_operational,
                            checked: false,
                        };
                    })),
                };
                if (complementPackaging && complementContainerId) {
                    data.complement_packaging = true;
                    data.complement_container_id = complementContainerId;
                    const target = selectedComplementContainer;
                    if (target) {
                        data.packaging_type = containerLabel(target);
                    }
                }
                if (fractionalSupply) {
                    data.fractional_supply = true;
                    data.volume_apontado = metrics.volume_apontado;
                    data.volume_pendente = metrics.volume_pendente;
                    data.complement_status = metrics.volume_pendente > 0.001 ? 'Pendente' : 'Completa';
                    data.supply_complements = [buildSupplyHistoryEntry('initial', operatorName, allocatedLots)];
                }
                return data;
            };
            await comCompensacao(async (compensacao) => {
                const created = await createProductionWithUniqueOp(base44.entities.Production, buildProductionData, {
                    pageSize: 1000,
                });
                if (created?.record?.id) {
                    compensacao.registrar(`criação da ${created.record.op_number || 'OP'}`, () => base44.entities.Production.delete(created.record.id));
                }
                await deductStock(mpList);
            });
            // A OP já existe: falha aqui não pode parecer que ela não foi criada.
            let orderErr = null;
            if (form.order_id) {
                try {
                    await base44.entities.Order.update(form.order_id, { status: 'Em produção' });
                }
                catch (err) {
                    console.error('[NovaProducao] Falha ao atualizar o pedido:', err);
                    orderErr = err;
                }
            }
            // Zera a tela como se tivesse saído e voltado — pronto para uma nova OP
            setForm({
                date: new Date().toISOString().split('T')[0],
                product: '',
                client: '',
                recipe_id: '',
                recipe_revision: '',
                order_id: '',
                client_order: '',
                volume_pending: 0,
                volume: '',
                priority: 'Média',
                packaging_type: '',
                observations: '',
                density: '',
                mass: 0,
            });
            setMpList([]);
            setDeficitMpList([]);
            setFractionalSupply(false);
            setComplementPackaging(false);
            setComplementContainerId('');
            if (orderErr) {
                toast({
                    title: 'OP criada, mas o status do pedido não foi atualizado',
                    description: `${orderErr.message} Não crie a OP novamente.`,
                    variant: 'destructive',
                });
            }
            else {
                toast({ title: t('production.messages.created') });
            }
        }
        catch (err) {
            toast({ title: t('common.error'), description: err?.message, variant: 'destructive' });
        }
        finally {
            setSaving(false);
        }
    };
    const saveComplement = async () => {
        if (!complementCanSave || !complementProduction)
            return;
        setSaving(true);
        const operatorName = internalUser?.nome_completo || internalUser?.nome || internalUser?.full_name || '';
        try {
            if (lotsExceedStock(deficitMpList)) {
                setSaving(false);
                return;
            }
            const atual = await lerAtual(base44.entities, 'Production', complementProduction.id);
            if (atual.status !== complementProduction.status
                || !mesmasMateriasPrimas(atual.raw_materials_used, complementProduction.raw_materials_used)) {
                throw new Error('Esta OP foi alterada por outro usuário. Abra o complemento novamente. Nada foi gravado.');
            }
            const newLots = deficitMpList.flatMap(m => m.lots.filter(l => l.stock_id).map(l => {
                const stock = stocks.find(s => s.id === l.stock_id);
                return {
                    mp_code: m.mp_code,
                    mp_name: m.mp_name,
                    stock_id: l.stock_id,
                    lot: l.lot,
                    unit: stock?.unit || 'kg',
                    density: stock?.density || null,
                    qty_fiscal: l.qty_fiscal,
                    qty_operational: l.qty_operational,
                };
            }));
            const pastProduction = !['Aguardando Início', 'Em Produção'].includes(complementProduction.status);
            const existingUsed = parseArr(complementProduction.raw_materials_used);
            const appended = newLots.map(l => ({
                ...l,
                checked: pastProduction,
            }));
            const allUsed = [...existingUsed, ...appended];
            const recipe = complementRecipe || recipes.find(r => r.id === complementProduction.recipe_id);
            const mass = complementProduction.mass || (complementProduction.volume || 0) * (complementProduction.density || 1);
            const totalNeededAll = parseArr(recipe?.raw_materials).reduce((s, rm) => s + mpQtyNeededKg(rm, mass, complementProduction.density || 1), 0);
            const totalOpAll = allUsed.reduce((s, u) => s + (u.qty_operational || 0), 0);
            const metrics = calcVolumeMetrics(complementProduction.volume, totalOpAll, totalNeededAll);
            const history = parseArr(complementProduction.supply_complements);
            history.push(buildSupplyHistoryEntry('complement', operatorName, newLots));
            const complementPatch = {
                raw_materials_used: allUsed,
                volume_apontado: metrics.volume_apontado,
                volume_pendente: metrics.volume_pendente,
                complement_status: metrics.volume_pendente > 0.001 ? 'Pendente' : 'Completa',
                supply_complements: history,
            };
            const complementSnapshot = {
                raw_materials_used: complementProduction.raw_materials_used,
                volume_apontado: complementProduction.volume_apontado,
                volume_pendente: complementProduction.volume_pendente,
                complement_status: complementProduction.complement_status,
                supply_complements: complementProduction.supply_complements,
            };
            await comCompensacao(async (compensacao) => {
                await base44.entities.Production.update(complementProduction.id, complementPatch);
                compensacao.registrar('complemento da OP', () => base44.entities.Production.update(complementProduction.id, complementSnapshot));
                await deductStock(deficitMpList);
            });
            const nextProduction = { ...complementProduction, ...complementPatch };
            try {
                await syncFractionalVolumesAfterMpChange({
                    entities: base44.entities,
                    production: nextProduction,
                    recipe: recipe || resolveProductionRecipe(nextProduction, recipes),
                    containers: containers || [],
                    origins: [],
                    transfers: transfers || [],
                    forcePackaging: true,
                });
            }
            catch (syncErr) {
                console.error('[NovaProducao] Falha ao realinhar vasilhame após complemento:', syncErr);
                toast({
                    title: 'Complemento salvo, mas o volume do vasilhame não foi atualizado',
                    description: syncErr?.message,
                    variant: 'destructive',
                });
            }
            toast({ title: t('production.fractional.complementSuccess') });
            navigate('/producoes');
        }
        catch (err) {
            toast({ title: t('common.error'), description: err.message, variant: 'destructive' });
        }
        finally {
            setSaving(false);
        }
    };
    const renderLotRows = (list, listSetter, { readOnly = false, maxKgByMp = null, hideAddLot = false } = {}) => (_jsx("div", { className: "space-y-4", children: list.map((mp, idx) => {
            const totalUsed = mp.lots.reduce((s, l) => s + (l.qty_operational_raw || l.qty_operational || 0), 0);
            const maxKg = maxKgByMp ? (mp.deficit_kg ?? null) : null;
            return (_jsxs("div", { className: "border rounded-lg overflow-hidden bg-card", children: [_jsxs("div", { className: "px-4 py-2 flex items-center gap-3 border-b border-border bg-muted/50 flex-wrap", children: [_jsx("span", { className: "text-xs font-mono px-2 py-0.5 rounded bg-indigo-100 text-indigo-700", children: mp.mp_code }), _jsx("span", { className: "text-sm font-semibold", children: mp.mp_name }), mp.deficit_kg != null && (_jsx("span", { className: "text-xs text-amber-700 font-medium", children: t('production.fractional.remainingQty', { volume: fmt3(mp.deficit_volume_l), mass: fmt3(mp.deficit_kg) }) })), !mp.deficit_kg && (_jsx("span", { className: "ml-auto text-xs font-bold", children: t('production.newProduction.totalUsed', { value: fmt3(totalUsed) }) }))] }), _jsx("div", { className: "p-3 space-y-3", children: mp.lots.map((lot, lotIdx) => {
                            const stock = stocks.find(s => s.id === lot.stock_id);
                            const isLocked = readOnly || lot.locked;
                            const usedStockIds = mp.lots.filter((_, li) => li !== lotIdx).map(l => l.stock_id).filter(Boolean);
                            const availableStocks = stocks.filter(s => s.mp_code === mp.mp_code && !usedStockIds.includes(s.id) && (s.current_stock || 0) > 0);
                            const lotRowKey = `${mp.mp_code}-lot-${lotIdx}`;
                            return (_jsxs("div", { className: "grid grid-cols-12 gap-2 items-start", children: [_jsxs("div", { className: "col-span-4", children: [_jsx("label", { className: "text-xs text-muted-foreground", children: t('common.lot') }), isLocked ? (_jsx(Input, { value: lot.lot || stock?.lot || t('common.notAvailable'), readOnly: true, className: "h-8 text-xs bg-muted/50" })) : (_jsxs(Select, { value: lot.stock_id || undefined, onValueChange: v => handleLotSelect(idx, lotIdx, v, listSetter, list), children: [_jsx(SelectTrigger, { className: "h-8 text-xs", children: _jsx(SelectValue, { placeholder: t('production.newProduction.selectLot') }) }), _jsx(SelectContent, { children: availableStocks.map(s => (_jsx(SelectItem, { value: s.id, disabled: !!s.bloqueado, className: s.bloqueado ? 'opacity-50' : undefined, title: s.bloqueado ? 'Este lote está bloqueado e não pode ser utilizado em uma nova produção.' : undefined, children: _jsxs("span", { className: `inline-flex items-center gap-1.5 ${s.bloqueado ? 'text-muted-foreground' : ''}`, children: [s.bloqueado ? _jsx(Lock, { className: "w-3 h-3 shrink-0" }) : null, t('production.newProduction.lotOption', { id: s.entry_id || s.id, lot: s.lot, balance: fmt3(s.current_stock), unit: s.unit }), s.bloqueado ? ' — Bloqueado' : ''] }) }, s.id))) })] }))] }), _jsxs("div", { className: "col-span-3", children: [_jsxs("label", { className: "text-xs text-muted-foreground", children: [t('production.checklist.qtyFiscal'), " (", stock?.unit || 'kg', ")"] }), _jsx(Input, { type: "number", step: "0.001", value: lot.qty_fiscal, readOnly: isLocked, onChange: e => handleQtyFiscalChange(idx, lotIdx, e.target.value, listSetter), className: `h-8 text-xs ${isLocked ? 'bg-muted/50' : ''}` })] }), _jsxs("div", { className: "col-span-3", children: [_jsxs("label", { className: "text-xs text-muted-foreground", children: [t('production.checklist.qtyOperational'), " (kg)"] }), _jsx(Input, { type: "number", step: "0.001", value: lot.qty_operational, readOnly: isLocked, onChange: e => handleQtyOperationalChange(idx, lotIdx, e.target.value, listSetter, maxKg), className: `h-8 text-xs ${isLocked ? 'bg-muted/50' : ''}` })] }), _jsxs("div", { className: "col-span-2 flex items-end justify-end gap-1 h-8", children: [!isLocked && lot.stock_id && (_jsx(Button, { variant: "ghost", size: "sm", onClick: () => removeLot(idx, lotIdx, listSetter), className: "h-8 text-xs text-red-500", children: _jsx(X, { className: "w-3 h-3" }) })), !isLocked && !hideAddLot && lotIdx === mp.lots.length - 1 && (_jsx(Button, { variant: "outline", size: "sm", onClick: () => addLot(idx, listSetter), className: "h-8 text-xs", children: t('production.newProduction.addLot') }))] })] }, lotRowKey));
                        }) })] }, mp.mp_code || idx));
        }) }));
    if (isComplementMode ? complementLoading : loading) {
        return _jsx("div", { className: "flex items-center justify-center h-64", children: _jsx("div", { className: "w-8 h-8 border-4 border-border border-t-[#2575D1] rounded-full animate-spin" }) });
    }
    const canSave = isComplementMode
        ? complementCanSave
        : massOk && (!complementPackaging || !!complementContainerId);
    const saveHandler = () => runSubmit(isComplementMode ? saveComplement : save);
    const saveLabel = isComplementMode
        ? t('production.fractional.finalizeComplement')
        : t('production.newProduction.registerOrder');
    const overlayLabel = isComplementMode
        ? t('production.fractional.finalizingComplement')
        : t('production.newProduction.registeringOp');
    return (_jsxs("div", { className: "h-full min-h-0 overflow-y-auto", children: [_jsxs("div", { className: "mb-6", children: [_jsx("h1", { className: "text-2xl font-bold", children: isComplementMode ? t('production.fractional.complementTitle') : t('production.newTitle') }), _jsx("p", { className: "text-sm text-muted-foreground", children: isComplementMode ? t('production.fractional.complementSubtitle') : t('production.newProduction.subtitle') }), isComplementMode && complementProduction && (_jsxs("p", { className: "text-sm font-semibold mt-1", style: { color: '#2575D1' }, children: [complementProduction.op_number, " \u00B7 ", complementProduction.product] }))] }), _jsxs("div", { className: "bg-card rounded-xl shadow-sm border border-border p-6 relative", children: [_jsx(LoadingOverlay, { visible: saving || submitBusy, label: overlayLabel }), _jsx("h3", { className: "text-sm font-semibold mb-4", children: isComplementMode ? t('production.fractional.lockedFields') : t('production.newProduction.dataSection') }), _jsxs("div", { className: "grid grid-cols-3 gap-4 mb-4", children: [_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('production.fields.date'), " *"] }), _jsx(Input, { type: "date", value: form.date, readOnly: isComplementMode, onChange: e => setForm({ ...form, date: e.target.value }), className: isComplementMode ? 'bg-muted/50' : '' })] }), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('production.newProduction.finishedProduct'), " *"] }), isComplementMode ? (_jsx(Input, { value: form.product, readOnly: true, className: "bg-muted/50" })) : (_jsx(ProductCombobox, { value: form.product, onChange: handleProductSelect, options: productOptions, placeholder: t('common.selectOption') }))] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('common.client') }), _jsx(Input, { value: form.client, readOnly: true, className: "bg-muted/50" })] })] }), _jsxs("div", { className: "grid grid-cols-3 gap-4 mb-4", children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.fields.recipeRevision') }), isComplementMode ? (_jsx(Input, { value: form.recipe_revision, readOnly: true, className: "bg-muted/50" })) : (_jsxs(Select, { value: form.recipe_id || undefined, onValueChange: handleRevisionSelect, disabled: !form.product, children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, { placeholder: t('common.selectOption') }) }), _jsx(SelectContent, { children: productRevisions.map((rev) => (_jsx(SelectItem, { value: rev.id, children: rev.revision || `Revisão ${String(getRevisionNumber(rev)).padStart(2, '0')}` }, rev.id))) })] }))] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.newProduction.linkedOrder') }), isComplementMode ? (_jsx(Input, { value: form.client_order || t('common.notAvailable'), readOnly: true, className: "bg-muted/50" })) : (_jsxs(Select, { value: form.order_id, onValueChange: v => {
                                            const o = orders.find(ord => ord.id === v);
                                            setForm(prev => ({ ...prev, order_id: v, client_order: o?.client_order || '', volume_pending: o?.volume_pending || 0 }));
                                        }, children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, { placeholder: t('common.selectOption') }) }), _jsx(SelectContent, { children: orders.filter(o => orderMatchesSelectedProduct(o.product, form.product, recipes)).map(o => (_jsxs(SelectItem, { value: o.id, children: [o.order_number, " - ", o.product] }, o.id))) })] }))] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.newProduction.clientOrderShort') }), _jsx(Input, { value: form.client_order, readOnly: true, className: "bg-muted/50" })] })] }), _jsxs("div", { className: "grid grid-cols-3 gap-4 mb-4", children: [!isComplementMode && (_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.newProduction.pendingVolume') }), _jsx(Input, { value: form.volume_pending || t('common.notAvailable'), readOnly: true, className: "bg-muted/50" })] })), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.fields.priority') }), isComplementMode ? (_jsx(Input, { value: translatePriority(form.priority), readOnly: true, className: "bg-muted/50" })) : (_jsxs(Select, { value: form.priority, onValueChange: v => setForm({ ...form, priority: v }), children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, {}) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "Baixa", children: translatePriority('Baixa') }), _jsx(SelectItem, { value: "M\u00E9dia", children: translatePriority('Média') }), _jsx(SelectItem, { value: "Alta", children: translatePriority('Alta') })] })] }))] }), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground", children: [t('production.newProduction.opVolume'), " *"] }), _jsx(Input, { type: "number", value: form.volume, readOnly: isComplementMode, onChange: e => handleVolumeChange(e.target.value), className: isComplementMode ? 'bg-muted/50' : '' })] })] }), _jsxs("div", { className: "grid grid-cols-3 gap-4 mb-6", children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.newProduction.density') }), _jsx(Input, { type: "number", step: "0.001", value: form.density, readOnly: isComplementMode, onChange: e => handleDensityChange(e.target.value), className: isComplementMode ? 'bg-muted/50' : '' })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.newProduction.massCalculated') }), _jsx(Input, { type: "number", step: "0.001", min: "0", value: form.mass || '', readOnly: isComplementMode, onChange: e => handleMassChange(e.target.value), className: isComplementMode ? 'bg-muted/50' : '' })] }), _jsxs("div", { children: [_jsxs("div", { className: "flex items-center justify-between gap-2 mb-1", children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('production.newProduction.destinationPackaging') }), !isComplementMode && (_jsxs("div", { className: "flex items-center gap-2", children: [_jsx("span", { className: "text-[10px] text-muted-foreground whitespace-nowrap", children: t('production.complementPackaging.toggle') }), _jsx(Switch, { checked: complementPackaging, disabled: !form.product, onCheckedChange: (v) => {
                                                            setComplementPackaging(v);
                                                            setComplementContainerId('');
                                                            setForm((prev) => ({ ...prev, packaging_type: '' }));
                                                        } })] }))] }), isComplementMode ? (_jsx(Input, { value: form.packaging_type, readOnly: true, className: "bg-muted/50", placeholder: t('production.newProduction.packagingPlaceholder') })) : complementPackaging ? (_jsxs(Select, { value: complementContainerId || undefined, onValueChange: (id) => {
                                            setComplementContainerId(id);
                                            const c = (containers || []).find((x) => x.id === id);
                                            setForm((prev) => ({ ...prev, packaging_type: c ? containerLabel(c) : '' }));
                                        }, children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, { placeholder: t('production.complementPackaging.selectPlaceholder') }) }), _jsx(SelectContent, { children: fractionalContainersForProduct.length === 0 ? (_jsx(SelectItem, { value: "__none", disabled: true, children: t('production.complementPackaging.empty') })) : (fractionalContainersForProduct.map((c) => (_jsxs(SelectItem, { value: c.id, children: [containerLabel(c), " \u00B7 ", fmtVolume(containerDisplayVolume(c, productionsList), 'L', i18n.language)] }, c.id)))) })] })) : (_jsx(Combobox, { value: form.packaging_type, onValueChange: v => setForm({ ...form, packaging_type: v }), options: packagingOptions, placeholder: t('production.newProduction.packagingPlaceholder') })), complementPackaging && selectedComplementContainer && (_jsxs("p", { className: "text-xs text-muted-foreground mt-1.5", children: [t('production.complementPackaging.currentVolume'), ":", ' ', _jsx("span", { className: "font-semibold text-foreground", children: fmtVolume(containerDisplayVolume(selectedComplementContainer, productionsList), 'L', i18n.language) })] }))] })] }), !isComplementMode && (_jsxs("div", { className: "flex items-center justify-between mb-6 p-4 border rounded-lg bg-muted/30", children: [_jsxs("div", { children: [_jsx("p", { className: "text-sm font-medium", children: t('production.fractional.toggle') }), _jsx("p", { className: "text-xs text-muted-foreground mt-0.5", children: t('production.fractional.toggleHelp') })] }), _jsx(Switch, { checked: fractionalSupply, onCheckedChange: setFractionalSupply })] })), !isComplementMode && (_jsxs("div", { className: "mb-6", children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground", children: t('common.notes') }), _jsx("textarea", { className: "w-full mt-1 min-h-[60px] rounded-md border border-input bg-transparent dark:bg-background px-3 py-2 text-sm text-foreground shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring", rows: 2, value: form.observations, onChange: e => setForm({ ...form, observations: e.target.value }) })] })), mpList.length > 0 && (_jsxs("div", { className: "mt-6", children: [_jsx("h3", { className: "text-sm font-semibold mb-3", children: t('production.newProduction.rawMaterialAllocation') }), !isComplementMode && (_jsx("p", { className: "text-xs text-muted-foreground mb-3", children: t('production.newProduction.rawMaterialAllocationHelp') })), renderLotRows(mpList, setMpList, { readOnly: isComplementMode }), !isComplementMode && (_jsxs("div", { className: "mt-4 border rounded-lg px-4 py-3 flex items-center gap-2 text-sm flex-wrap bg-green-50 border-green-500", children: [_jsx("span", { children: t('production.newProduction.operationSummary', { operation: fmt3(totalOperationQty), required: fmt3(totalNeeded) }) }), massOk ? (_jsx("span", { className: "ml-auto flex items-center gap-1 font-semibold text-green-700", children: t('production.newProduction.balanceOk') })) : fractionalSupply && totalOperationQty > 0 && totalOperationQty <= totalNeeded ? (_jsx("span", { className: "ml-auto flex items-center gap-1 font-semibold text-amber-600", children: t('production.fractional.pendingBalance', { volume: fmt3(pendingVolumeL), mass: fmt3(Math.abs(massDiff)) }) })) : (_jsx("span", { className: "ml-auto flex items-center gap-1 font-semibold text-amber-600", children: t('production.newProduction.difference', { value: fmt3(Math.abs(massDiff)) }) }))] }))] })), isComplementMode && deficitMpList.length > 0 && (_jsxs("div", { className: "mt-6", children: [_jsx("h3", { className: "text-sm font-semibold mb-3", children: t('production.fractional.newLotsSection') }), renderLotRows(deficitMpList, setDeficitMpList, { maxKgByMp: true, hideAddLot: true })] })), _jsxs("div", { className: "flex justify-end gap-3 mt-6 pt-4 border-t", children: [!isComplementMode && (_jsx(Button, { variant: "outline", onClick: () => { setForm({ ...form, product: '', client: '', volume: 0, mass: 0 }); setMpList([]); setFractionalSupply(false); }, disabled: saving || submitBusy, children: t('buttons.clear') })), isComplementMode && (_jsx(Button, { variant: "outline", onClick: () => navigate('/producoes'), disabled: saving || submitBusy, children: t('buttons.cancel') })), _jsx(Button, { onClick: saveHandler, disabled: !canSave || saving || submitBusy, style: { background: canSave ? '#2575D1' : '#94a3b8' }, className: "text-white hover:opacity-90", children: saving || submitBusy ? _jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), " ", t('production.newProduction.registering')] }) : saveLabel })] })] })] }));
}
