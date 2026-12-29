import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2, Loader2, ChevronDown } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Badge } from '@shared/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@shared/components/ui/collapsible';
import { createSupabaseEntities } from '@industrializacao/api/supabaseClient';
import { zeroOutTankaStock } from '@industrializacao/lib/tankUtils';
import { PACKAGING_TYPES, isUnitPackagingType, suggestPackageQty, formatAggregatedContainerLabel, } from '@industrializacao/lib/packagingTypes';
import { applyEnvasePlacaAutofill, lookupEnvasePackagingByPlaca, normalizePlacaKey, } from '@industrializacao/lib/envasePlacaLookup';
import { useInternalAuth } from '@/lib/InternalAuthContext';
import { useToast } from '@shared/components/ui/use-toast';
import { fmtVolume, fmtMass } from '@/i18n/formatters';
import { translatePackagingType } from '@/i18n/domainMaps';
import { ensureContainerHasOrigin, dominantLotFromOrigins, upsertOriginFromSlice, } from '@industrializacao/lib/containerOrigins';
import { containerDisplayVolume } from '@industrializacao/lib/fractionalSupply';
import OperationalChecklistModal from '@industrializacao/components/checklists/OperationalChecklistModal';
import { CHECKLIST_ETAPAS } from '@industrializacao/lib/checklists/operationalChecklistConfig';
import { loadRecipeForProduction } from '@industrializacao/lib/checklists/loadRecipeForProduction';
import { loadEnvaseEvidence, isEnvaseVolumeComplete, productionHasRegisteredEnvase, finalizeProductionAfterEnvase, } from '@industrializacao/lib/envaseCompletion';
import { useSubmitGuard } from '@industrializacao/hooks/useSubmitGuard';
import { normProdutoKey } from '@transbordo/lib/cadastroProdutosCentral';
import { syncSaidaVolumeDoContainer } from '@transbordo/lib/saidaIndContainer';
import { comCompensacao } from '@shared/lib/compensacao';
import { vasilhamesComDesfazer } from '@industrializacao/lib/vasilhamesCompensacao';
import { IND_OPERATIONAL_LIST_LIMIT } from '@industrializacao/lib/containerTransferIndex';
const supabase = createSupabaseEntities();
const applyTankagemDefaults = (c) => ({
    ...c,
    barril: c.barril || '-',
    tare: c.tare !== '' && c.tare != null ? String(c.tare) : '0',
    seals: c.seals || '-',
    sling: c.sling || '-',
    gps: c.gps || '-',
});
const newContainer = (preferredType, opVolume) => {
    const type = PACKAGING_TYPES.includes(preferredType) ? preferredType : 'Tambor 200 L';
    const unit = isUnitPackagingType(type);
    const volume = (type === 'Tankagem' || unit) && opVolume ? String(opVolume) : '';
    const c = {
        number: '',
        barril: '',
        type,
        volume,
        tare: '',
        seals: '',
        sling: '',
        gps: '',
        min_test_date: '',
        package_qty: unit ? String(suggestPackageQty(type, volume)) : '',
    };
    return type === 'Tankagem' ? applyTankagemDefaults(c) : c;
};
const isTankagemType = (type) => type === 'Tankagem';
const isContentorType = (type) => type === 'Contentor';
const isTankContainerType = (type) => String(type || '').toLowerCase().includes('tank');
const normTankKey = (value) => String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toUpperCase();
const sameTankProduct = (a, b) => {
    const left = normProdutoKey(a);
    const right = normProdutoKey(b);
    return Boolean(left && right && left === right);
};
const parsePackageQty = (value) => {
    const qty = parseInt(value, 10);
    return Number.isFinite(qty) && qty >= 1 ? qty : 0;
};
/**
 * Ao envasar produto diferente na mesma tanka, zera o volume do produto anterior
 * (substitui). Mantém o registro histórico com volume 0.
 */
const clearDifferentProductPatioVolumes = async (entities, list, tankaName, product) => {
    if (!tankaName || !product)
        return list;
    const tankKey = normTankKey(tankaName);
    const next = [...(list || [])];
    const jobs = [];
    for (let i = 0; i < next.length; i += 1) {
        const c = next[i];
        if (!isTankContainerType(c.type))
            continue;
        if (c.status !== 'No Pátio')
            continue;
        if (normTankKey(c.container_number) !== tankKey)
            continue;
        if (!(Number(c.volume) > 0))
            continue;
        if (sameTankProduct(c.product, product))
            continue;
        const tare = parseFloat(c.tare) || 0;
        const updates = {
            volume: 0,
            net_weight: 0,
            gross_weight: tare,
            is_fractional: false,
        };
        jobs.push({ idx: i, id: c.id, c, updates });
    }
    if (jobs.length > 0) {
        await Promise.all(jobs.map(async ({ idx, id, c, updates }) => {
            await entities.Container.update(id, updates);
            next[idx] = { ...c, ...updates };
        }));
    }
    return next;
};
export default function EnvaseDialog({ open, onOpenChange, production, recipe: recipeProp, onSave }) {
    const { t, i18n } = useTranslation();
    const lang = i18n.language;
    const isComplement = !!(production?.complement_packaging && production?.complement_container_id);
    const [containers, setContainers] = useState([newContainer()]);
    const [expandedIdx, setExpandedIdx] = useState(0);
    const [complementTarget, setComplementTarget] = useState(null);
    const [complementDisplayVolume, setComplementDisplayVolume] = useState(null);
    const [complementVolume, setComplementVolume] = useState('');
    const [loadingTarget, setLoadingTarget] = useState(false);
    const [saving, setSaving] = useState(false);
    const [recipe, setRecipe] = useState(recipeProp || null);
    const [finishChecklistOpen, setFinishChecklistOpen] = useState(false);
    const [existingEvidence, setExistingEvidence] = useState({ containers: [], origins: [] });
    const [loadingExisting, setLoadingExisting] = useState(false);
    const [placaLookupIdx, setPlacaLookupIdx] = useState(null);
    const { user: internalUser } = useInternalAuth();
    const { toast } = useToast();
    const { busy: submitBusy, run: runSubmit } = useSubmitGuard();
    const placaLookupSeqRef = useRef(0);
    const lastAutofilledPlacaRef = useRef({});
    const placaDebounceRef = useRef({});
    useEffect(() => {
        if (!open)
            return;
        let cancelled = false;
        setContainers([newContainer(production?.packaging_type, production?.volume)]);
        setExpandedIdx(0);
        setComplementVolume(production?.volume != null ? String(production.volume) : '');
        setComplementTarget(null);
        setComplementDisplayVolume(null);
        setFinishChecklistOpen(false);
        setExistingEvidence({ containers: [], origins: [] });
        setPlacaLookupIdx(null);
        placaLookupSeqRef.current += 1;
        lastAutofilledPlacaRef.current = {};
        Object.values(placaDebounceRef.current).forEach((timer) => clearTimeout(timer));
        placaDebounceRef.current = {};
        if (recipeProp) {
            setRecipe(recipeProp);
        }
        else {
            loadRecipeForProduction(production).then((r) => { if (!cancelled)
                setRecipe(r); });
        }
        setLoadingExisting(true);
        loadEnvaseEvidence(supabase, production)
            .then((evidence) => {
            if (!cancelled)
                setExistingEvidence(evidence);
        })
            .catch((err) => {
            if (cancelled)
                return;
            toast({
                title: t('errors.loadFailed'),
                description: err?.message,
                variant: 'destructive',
            });
            onOpenChange(false);
        })
            .finally(() => {
            if (!cancelled)
                setLoadingExisting(false);
        });
        if (isComplement && production?.complement_container_id) {
            setLoadingTarget(true);
            (async () => {
                try {
                    const c = await supabase.Container.get(production.complement_container_id);
                    if (cancelled)
                        return;
                    setComplementTarget(c);
                    let linkedProd = null;
                    if (c?.production_id) {
                        try {
                            linkedProd = await supabase.Production.get(c.production_id);
                        }
                        catch (_e) {
                            linkedProd = null;
                        }
                    }
                    if (cancelled)
                        return;
                    setComplementDisplayVolume(containerDisplayVolume(c, linkedProd ? [linkedProd] : []));
                }
                catch (_err) {
                    if (cancelled)
                        return;
                    toast({
                        title: t('common.error'),
                        description: t('production.complementPackaging.targetLoadError'),
                        variant: 'destructive',
                    });
                }
                finally {
                    if (!cancelled)
                        setLoadingTarget(false);
                }
            })();
        }
        return () => {
            cancelled = true;
            Object.values(placaDebounceRef.current).forEach((timer) => clearTimeout(timer));
            placaDebounceRef.current = {};
        };
        // production?.id identifica a OP; demais campos usados no efeito são estáveis
        // enquanto o diálogo permanece aberto para a mesma OP.
    }, [open, production?.id, isComplement, recipeProp, t, toast]);
    const density = production?.density || 1;
    const alreadyRegistered = productionHasRegisteredEnvase(production, existingEvidence.containers, existingEvidence.origins);
    const fmtRegId = (n) => (n != null ? String(n).padStart(2, '0') : '—');
    const updateContainer = (idx, field, value) => {
        setContainers((prev) => {
            const next = [...prev];
            const current = next[idx];
            let updated = { ...current, [field]: value };
            if (field === 'type') {
                if (value === 'Tankagem' && current.type !== 'Tankagem') {
                    updated = applyTankagemDefaults(updated);
                }
                if (isUnitPackagingType(value)) {
                    const vol = updated.volume || (production?.volume != null ? String(production.volume) : '');
                    updated = {
                        ...updated,
                        number: '',
                        barril: '',
                        volume: vol,
                        package_qty: String(suggestPackageQty(value, vol)),
                    };
                }
                else if (isUnitPackagingType(current.type)) {
                    updated = { ...updated, package_qty: '' };
                }
            }
            if (field === 'volume' && isUnitPackagingType(updated.type)) {
                updated.package_qty = String(suggestPackageQty(updated.type, value));
            }
            next[idx] = updated;
            return next;
        });
    };
    const autofillFromPlaca = useCallback(async (idx, placaValue) => {
        const placaKey = normalizePlacaKey(placaValue);
        if (!placaKey)
            return;
        // Evita sobrescrever edições manuais após o primeiro preenchimento da mesma placa.
        if (lastAutofilledPlacaRef.current[idx] === placaKey)
            return;
        const seq = ++placaLookupSeqRef.current;
        setPlacaLookupIdx(idx);
        try {
            const lookup = await lookupEnvasePackagingByPlaca(placaKey);
            if (seq !== placaLookupSeqRef.current)
                return;
            if (!lookup)
                return;
            setContainers((prev) => {
                const next = [...prev];
                const row = next[idx];
                if (!row)
                    return prev;
                if (normalizePlacaKey(row.number) !== placaKey)
                    return prev;
                if (isUnitPackagingType(row.type) || isTankagemType(row.type))
                    return prev;
                next[idx] = applyEnvasePlacaAutofill(row, lookup);
                lastAutofilledPlacaRef.current[idx] = placaKey;
                return next;
            });
        }
        catch (err) {
            console.warn('[EnvaseDialog] autofill placa:', err);
        }
        finally {
            if (seq === placaLookupSeqRef.current)
                setPlacaLookupIdx(null);
        }
    }, []);
    const handlePlacaChange = (idx, value) => {
        updateContainer(idx, 'number', value);
        const placaKey = normalizePlacaKey(value);
        if (lastAutofilledPlacaRef.current[idx] && lastAutofilledPlacaRef.current[idx] !== placaKey) {
            delete lastAutofilledPlacaRef.current[idx];
        }
        if (placaDebounceRef.current[idx])
            clearTimeout(placaDebounceRef.current[idx]);
        if (!placaKey || placaKey.length < 2)
            return;
        placaDebounceRef.current[idx] = setTimeout(() => {
            autofillFromPlaca(idx, value);
        }, 450);
    };
    const handlePlacaBlur = (idx, value) => {
        if (placaDebounceRef.current[idx]) {
            clearTimeout(placaDebounceRef.current[idx]);
            delete placaDebounceRef.current[idx];
        }
        autofillFromPlaca(idx, value);
    };
    const addRow = () => {
        setContainers((prev) => {
            const next = [...prev, newContainer(production?.packaging_type, production?.volume)];
            setExpandedIdx(next.length - 1);
            return next;
        });
    };
    const removeRow = (idx) => {
        setContainers((prev) => prev.filter((_, i) => i !== idx));
        setExpandedIdx((prev) => {
            if (prev === idx)
                return Math.max(0, idx - 1);
            if (prev > idx)
                return prev - 1;
            return prev;
        });
    };
    const calcNet = (vol) => (parseFloat(vol) || 0) * density;
    const calcGross = (vol, tare) => calcNet(vol) + (parseFloat(tare) || 0);
    const unitWeights = (c) => {
        const qty = parsePackageQty(c.package_qty);
        const totalVol = parseFloat(c.volume) || 0;
        const tare = parseFloat(c.tare) || 0;
        if (qty < 1 || totalVol <= 0) {
            return { qty: 0, unitVol: 0, unitNet: 0, unitGross: 0 };
        }
        const unitVol = totalVol / qty;
        const unitNet = (totalVol * density) / qty;
        return { qty, unitVol, unitNet, unitGross: unitNet + tare };
    };
    const existingVolume = alreadyRegistered
        ? (existingEvidence.containers.reduce((s, c) => s + (parseFloat(c.volume) || 0), 0)
            || existingEvidence.origins.reduce((s, o) => s + (parseFloat(o.volume) || 0), 0))
        : 0;
    const totalVolumeEntered = alreadyRegistered
        ? existingVolume
        : (isComplement
            ? (parseFloat(complementVolume) || 0)
            : containers.reduce((s, c) => s + (parseFloat(c.volume) || 0), 0));
    const opVolume = production?.volume || 0;
    const volumeExceeded = !alreadyRegistered && totalVolumeEntered > opVolume;
    const isContainerValid = (c) => {
        const hasVolume = (parseFloat(c.volume) || 0) > 0;
        if (isTankagemType(c.type)) {
            return c.number.trim() !== '' && hasVolume;
        }
        if (isUnitPackagingType(c.type)) {
            return c.type && hasVolume && c.tare !== '' && parsePackageQty(c.package_qty) >= 1;
        }
        return c.number.trim() !== '' && c.type && hasVolume && c.tare !== '' && c.seals.trim() !== '';
    };
    const allContainersValid = alreadyRegistered
        ? true
        : (isComplement
            ? !!complementTarget
                && complementTarget.status === 'No Pátio'
                && (complementTarget.product || '') === (production?.product || '')
                && totalVolumeEntered > 0
                && !volumeExceeded
            : containers.every(isContainerValid));
    const rowSummaryIdentity = (c) => {
        if (c.number?.trim())
            return c.number.trim();
        if (isUnitPackagingType(c.type))
            return translatePackagingType(c.type);
        return '—';
    };
    const rowSummaryQty = (c) => (isUnitPackagingType(c.type) ? (parsePackageQty(c.package_qty) || 1) : 1);
    /** Envase feito por outra pessoa com o diálogo aberto: não descartar o que foi digitado. */
    const assertEnvaseVisto = () => {
        if (alreadyRegistered)
            return;
        throw new Error('O envase desta OP já foi registrado por outro usuário. Feche e abra novamente para conferir. Nada foi gravado.');
    };
    const handleSaveComplement = async (operatorName) => {
        const evidence = await loadEnvaseEvidence(supabase, production);
        if (productionHasRegisteredEnvase(production, evidence.containers, evidence.origins)) {
            assertEnvaseVisto();
            await finalizeProductionAfterEnvase(supabase, production, {
                operatorName,
                packagingType: complementTarget?.type || production.packaging_type,
            });
            return;
        }
        if (!complementTarget)
            throw new Error(t('production.complementPackaging.targetLoadError'));
        if (complementTarget.status !== 'No Pátio') {
            throw new Error(t('production.complementPackaging.targetUnavailable'));
        }
        if ((complementTarget.product || '') !== (production.product || '')) {
            throw new Error(t('production.complementPackaging.productMismatch'));
        }
        const addVol = parseFloat(complementVolume) || 0;
        if (addVol <= 0)
            throw new Error('Informe o volume a complementar.');
        const alvoAtual = await supabase.Container.get(complementTarget.id);
        if (!alvoAtual
            || alvoAtual.status !== 'No Pátio'
            || Math.abs((parseFloat(alvoAtual.volume) || 0) - (parseFloat(complementTarget.volume) || 0)) > 0.001) {
            throw new Error('O vasilhame foi alterado por outro usuário. Feche e abra novamente. Nada foi gravado.');
        }
        // Use volume apontado when the stored container volume is still the nominal OP volume
        const baseVol = Number.isFinite(complementDisplayVolume)
            ? complementDisplayVolume
            : (parseFloat(complementTarget.volume) || 0);
        const aposGravar = await comCompensacao(async (compensacao) => {
            const db = vasilhamesComDesfazer(supabase, compensacao);
            await ensureContainerHasOrigin(db, { ...complementTarget, volume: baseVol }, operatorName);
            // Align existing origins sum with the corrected physical base before adding complement
            const existingOrigins = await supabase.ContainerOrigin.filter({ container_id: complementTarget.id }) || [];
            if (existingOrigins.length === 1) {
                const only = existingOrigins[0];
                const originVol = parseFloat(only.volume) || 0;
                if (Math.abs(originVol - baseVol) > 0.001) {
                    await db.ContainerOrigin.update(only.id, {
                        volume: baseVol,
                        initial_volume: parseFloat(only.initial_volume) > 0 ? only.initial_volume : baseVol,
                    });
                    only.volume = baseVol;
                }
            }
            const newVolume = baseVol + addVol;
            const tare = parseFloat(complementTarget.tare) || 0;
            const net = calcNet(newVolume);
            const gross = calcGross(newVolume, tare);
            const complementSlice = {
                production_id: production.id,
                op_number: production.op_number,
                lot: production.lot,
                volume: addVol,
                initial_volume: addVol,
                created_date: new Date().toISOString(),
            };
            const compositionAfter = [
                ...existingOrigins,
                complementSlice,
            ];
            const dominantLot = dominantLotFromOrigins(compositionAfter)
                || production.lot
                || complementTarget.lot
                || '';
            const previousVolume = baseVol;
            const resolvedOpNumber = complementTarget.op_number || production.op_number || null;
            const resolvedProductionId = complementTarget.production_id || production.id || null;
            const updatedContainer = {
                ...complementTarget,
                op_number: resolvedOpNumber,
                production_id: resolvedProductionId,
                volume: newVolume,
                net_weight: net,
                gross_weight: gross,
                is_fractional: newVolume > 0.001,
                status: 'No Pátio',
                lot: dominantLot,
            };
            await db.Container.update(complementTarget.id, {
                op_number: resolvedOpNumber,
                production_id: resolvedProductionId,
                volume: newVolume,
                net_weight: net,
                gross_weight: gross,
                is_fractional: newVolume > 0.001,
                status: 'No Pátio',
                lot: dominantLot,
            });
            // Same OP/lote on the same packaging must stay as one composition row
            await upsertOriginFromSlice(db, complementTarget.id, complementSlice, operatorName, existingOrigins);
            await finalizeProductionAfterEnvase(supabase, production, {
                operatorName,
                packagingType: complementTarget.type || production.packaging_type,
            });
            return { updatedContainer, previousVolume };
        });
        try {
            await syncSaidaVolumeDoContainer(complementTarget.id, aposGravar.updatedContainer, {
                previousVolume: aposGravar.previousVolume,
            });
        }
        catch (err) {
            console.error('[Ind] Falha ao alinhar saídas após complementar embalagem:', err);
            toast({
                title: 'Envase salvo, mas as saídas deste vasilhame não foram atualizadas',
                description: err?.message,
                variant: 'destructive',
            });
        }
    };
    const createContainerRecord = async ({ db, payload, volume, tare, netWeight, grossWeight, containerNumber, barrilNumber, registrationId, operatorName }) => {
        const created = await db.Container.create({
            production_id: production.id,
            op_number: production.op_number,
            product: production.product,
            client: production.client,
            lot: production.lot,
            container_number: containerNumber,
            barril_number: barrilNumber,
            registration_id: registrationId,
            type: payload.type,
            volume,
            tare,
            net_weight: netWeight,
            gross_weight: grossWeight,
            seals: payload.seals || null,
            sling: payload.sling || null,
            gps: payload.gps || null,
            min_test_date: payload.min_test_date || null,
            operator: operatorName,
            criado_por_nome: operatorName || null,
            status: 'No Pátio',
            validacao: 'VALIDADO',
            validado_por_nome: operatorName || null,
            validado_em: new Date().toISOString(),
            original_package_qty: isUnitPackagingType(payload.type)
                ? parsePackageQty(payload.package_qty) || suggestPackageQty(payload.type, volume)
                : null,
        });
        if (created?.id) {
            await upsertOriginFromSlice(db, created.id, {
                production_id: production.id,
                op_number: production.op_number,
                lot: production.lot,
                volume,
                initial_volume: volume,
            }, operatorName, []);
        }
    };
    const handleSaveStandard = async (operatorName) => {
        const evidence = await loadEnvaseEvidence(supabase, production);
        if (productionHasRegisteredEnvase(production, evidence.containers, evidence.origins)) {
            assertEnvaseVisto();
            await finalizeProductionAfterEnvase(supabase, production, {
                operatorName,
                packagingType: evidence.containers[0]?.type || containers[0]?.type,
            });
            return;
        }
        await comCompensacao(async (compensacao) => {
            const db = vasilhamesComDesfazer(supabase, compensacao);
            let existing = await supabase.Container.list('-created_date', IND_OPERATIONAL_LIST_LIMIT);
            const maxRegId = existing.reduce((max, c) => Math.max(max, c.registration_id || 0), 0);
            let nextRegId = maxRegId + 1;
            for (const c of containers) {
                if (!c.volume)
                    continue;
                const payload = isTankagemType(c.type) ? applyTankagemDefaults(c) : c;
                if (isUnitPackagingType(payload.type)) {
                    const { qty } = unitWeights(payload);
                    const totalVol = parseFloat(payload.volume) || 0;
                    if (qty < 1 || totalVol <= 0)
                        continue;
                    const tare = parseFloat(payload.tare) || 0;
                    const totalNet = totalVol * density;
                    const totalGross = totalNet + tare * qty;
                    await createContainerRecord({
                        db,
                        payload: {
                            ...payload,
                            seals: null,
                            sling: null,
                            gps: null,
                            min_test_date: null,
                        },
                        volume: totalVol,
                        tare,
                        netWeight: totalNet,
                        grossWeight: totalGross,
                        containerNumber: formatAggregatedContainerLabel(qty, payload.type),
                        barrilNumber: null,
                        registrationId: nextRegId,
                        operatorName,
                    });
                    nextRegId += 1;
                    continue;
                }
                // Tankagem: produto diferente na mesma tanka substitui (não soma).
                if (isTankagemType(payload.type) && payload.number) {
                    existing = await clearDifferentProductPatioVolumes(db, existing, payload.number, production.product);
                }
                const vol = parseFloat(payload.volume) || 0;
                const tare = parseFloat(payload.tare) || 0;
                await createContainerRecord({
                    db,
                    payload,
                    volume: vol,
                    tare,
                    netWeight: calcNet(vol),
                    grossWeight: calcGross(vol, tare),
                    containerNumber: payload.number,
                    barrilNumber: payload.barril || null,
                    registrationId: nextRegId,
                    operatorName,
                });
                nextRegId += 1;
            }
            await finalizeProductionAfterEnvase(supabase, production, {
                operatorName,
                packagingType: containers[0]?.type,
            });
        });
        for (const c of containers) {
            const payload = isTankagemType(c.type) ? applyTankagemDefaults(c) : c;
            if (isTankagemType(payload.type) && payload.number) {
                try {
                    await zeroOutTankaStock(payload.number);
                }
                catch (stockError) {
                    console.error('Erro ao zerar estoque da tanka:', stockError);
                    toast({
                        title: `Envase salvo, mas o estoque de MP da tanka ${payload.number} não foi zerado`,
                        description: stockError?.message,
                        variant: 'destructive',
                    });
                }
            }
        }
    };
    const handleSave = async () => {
        if (alreadyRegistered) {
            setFinishChecklistOpen(true);
            return;
        }
        if (volumeExceeded || !allContainersValid || totalVolumeEntered === 0)
            return;
        setFinishChecklistOpen(true);
    };
    const persistEnvase = () => runSubmit(async () => {
        setSaving(true);
        try {
            const operatorName = internalUser?.nome_completo || internalUser?.nome || '';
            if (isComplement) {
                await handleSaveComplement(operatorName);
            }
            else {
                await handleSaveStandard(operatorName);
            }
            onSave?.();
            onOpenChange(false);
            toast({ title: t('production.envase.saveSuccess') });
        }
        catch (error) {
            toast({ title: t('errors.saveFailed'), description: error?.message, variant: 'destructive' });
            throw error;
        }
        finally {
            setSaving(false);
        }
    });
    const targetLabel = complementTarget
        ? `${complementTarget.container_number || ''}${complementTarget.barril_number ? ` - ${complementTarget.barril_number}` : ''}`
        : '—';
    return (_jsxs(_Fragment, { children: [_jsx(Dialog, { open: open, onOpenChange: (v) => {
                    if (finishChecklistOpen && !v)
                        return;
                    onOpenChange(v);
                }, children: _jsxs(DialogContent, { className: "max-w-3xl max-h-[92vh] flex flex-col overflow-hidden", children: [_jsx(DialogHeader, { className: "flex-shrink-0", children: _jsx(DialogTitle, { className: "text-sm font-bold text-gray-800", children: isComplement
                                    ? t('production.complementPackaging.envaseTitle', { product: production?.product, lot: production?.lot })
                                    : t('production.envase.title', { product: production?.product, lot: production?.lot }) }) }), production && (_jsxs(_Fragment, { children: [_jsxs("div", { className: "flex-1 min-h-0 overflow-y-auto -mx-1 px-1", children: [_jsxs("div", { className: "bg-muted/50 rounded-lg p-4 mb-4", children: [_jsxs("div", { className: "grid grid-cols-4 gap-4 text-sm", children: [_jsxs("div", { children: [_jsx("p", { className: "text-[10px] font-semibold text-gray-400 uppercase tracking-wide", children: t('production.opNumber') }), _jsx("p", { className: "font-bold", style: { color: '#2563EB' }, children: production.op_number })] }), _jsxs("div", { children: [_jsx("p", { className: "text-[10px] font-semibold text-gray-400 uppercase tracking-wide", children: t('common.lot') }), _jsx("p", { className: "font-medium text-foreground", children: production.lot })] }), _jsxs("div", { children: [_jsx("p", { className: "text-[10px] font-semibold text-gray-400 uppercase tracking-wide", children: t('common.volume') }), _jsx("p", { className: "font-medium text-foreground", children: fmtVolume(production.volume, 'L', lang) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-[10px] font-semibold text-gray-400 uppercase tracking-wide", children: t('common.mass') }), _jsx("p", { className: "font-medium text-foreground", children: fmtMass(production.mass, 'kg', lang) })] })] }), _jsx("div", { className: "mt-3 pt-3 border-t border-border grid grid-cols-2 gap-4", children: _jsxs("div", { className: "col-span-2", children: [_jsx("p", { className: "text-[10px] font-semibold text-gray-400 uppercase tracking-wide", children: t('production.envase.destinationPackaging') }), _jsx("p", { className: "text-xs font-medium text-foreground", children: isComplement
                                                                    ? targetLabel
                                                                    : (production.packaging_type ? translatePackagingType(production.packaging_type) : '—') })] }) })] }), loadingExisting ? (_jsx("div", { className: "flex items-center justify-center py-10", children: _jsx(Loader2, { className: "w-6 h-6 animate-spin text-muted-foreground" }) })) : alreadyRegistered ? (_jsxs("div", { className: "border border-border rounded-lg p-4 bg-card space-y-3", children: [_jsx("h4", { className: "text-sm font-semibold", children: t('production.envase.alreadyRegisteredTitle') }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('production.envase.alreadyRegisteredHint') }), !isEnvaseVolumeComplete(production, existingEvidence.containers, existingEvidence.origins) && (_jsx("p", { className: "text-sm font-medium text-amber-600", children: `Volume registrado: ${fmtVolume(existingVolume, 'L', lang)} de ${fmtVolume(opVolume, 'L', lang)}. Confira se falta alguma embalagem antes de finalizar.` })), _jsx("div", { className: "space-y-2", children: (existingEvidence.containers.length > 0
                                                        ? existingEvidence.containers
                                                        : existingEvidence.origins).map((row) => (_jsxs("div", { className: "flex items-center justify-between gap-3 text-sm border border-border rounded-md px-3 py-2", children: [_jsxs("div", { className: "min-w-0", children: [_jsx("p", { className: "font-medium truncate", children: row.container_number || row.op_number || production?.op_number }), row.registration_id != null && (_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.envase.alreadyRegisteredId', {
                                                                            id: fmtRegId(row.registration_id),
                                                                        }) }))] }), _jsx("p", { className: "font-semibold shrink-0", children: fmtVolume(row.volume, 'L', lang) })] }, row.id))) })] })) : isComplement ? (loadingTarget ? (_jsx("div", { className: "flex items-center justify-center py-10", children: _jsx(Loader2, { className: "w-6 h-6 animate-spin text-muted-foreground" }) })) : complementTarget ? (_jsxs("div", { className: "border border-border rounded-lg p-4 bg-card space-y-4", children: [_jsx("h4", { className: "text-sm font-semibold", children: t('production.complementPackaging.envaseSection') }), _jsxs("div", { className: "grid grid-cols-2 lg:grid-cols-3 gap-4 text-sm", children: [_jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.envase.plateNumber') }), _jsx("p", { className: "font-medium", children: complementTarget.container_number || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.envase.barrelNumber') }), _jsx("p", { className: "font-medium", children: complementTarget.barril_number || '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('packaging.fields.type') }), _jsx("p", { className: "font-medium", children: complementTarget.type ? translatePackagingType(complementTarget.type) : '—' })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('production.complementPackaging.currentVolume') }), _jsx("p", { className: "font-semibold", children: fmtVolume(complementDisplayVolume ?? complementTarget.volume, 'L', lang) })] }), _jsxs("div", { children: [_jsx("p", { className: "text-xs text-muted-foreground", children: t('containers.vasilhames.tare') }), _jsx("p", { className: "font-medium", children: complementTarget.tare ?? '—' })] }), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t('production.complementPackaging.addVolume'), " *"] }), _jsx(Input, { type: "number", value: complementVolume, onChange: (e) => setComplementVolume(e.target.value), className: "h-10 text-sm text-right" })] })] })] })) : (_jsx("p", { className: "text-sm text-destructive", children: t('production.complementPackaging.targetLoadError') }))) : (_jsxs(_Fragment, { children: [_jsxs("div", { className: "flex items-center justify-between mb-3", children: [_jsx("h4", { className: "text-sm font-semibold text-foreground", children: t('production.envase.packagedContainers') }), _jsxs(Button, { size: "sm", onClick: addRow, className: "text-white", style: { background: '#2563EB' }, children: [_jsx(Plus, { className: "w-3.5 h-3.5 mr-1" }), " ", t('production.envase.addPackaging')] })] }), _jsx("div", { className: "space-y-3", children: containers.map((c, idx) => {
                                                        const unitMode = isUnitPackagingType(c.type);
                                                        const tankagemMode = isTankagemType(c.type);
                                                        const contentorMode = isContentorType(c.type);
                                                        const showPlate = !unitMode;
                                                        const showBarril = contentorMode;
                                                        const showLogistics = contentorMode;
                                                        const weights = unitMode ? unitWeights(c) : null;
                                                        const tareRequired = !tankagemMode;
                                                        const sealsRequired = contentorMode;
                                                        const isOpen = expandedIdx === idx;
                                                        const qty = rowSummaryQty(c);
                                                        return (_jsx(Collapsible, { open: isOpen, onOpenChange: (openState) => {
                                                                if (openState)
                                                                    setExpandedIdx(idx);
                                                                else if (expandedIdx === idx)
                                                                    setExpandedIdx(-1);
                                                            }, children: _jsxs("div", { className: "border border-border rounded-lg bg-card overflow-hidden", children: [_jsxs("div", { className: "flex items-start gap-2 px-4 py-3", children: [_jsx(CollapsibleTrigger, { asChild: true, children: _jsxs("button", { type: "button", className: "flex flex-1 items-start gap-3 min-w-0 text-left hover:opacity-90", children: [_jsxs("div", { className: "min-w-0 flex-1 space-y-1", children: [_jsx(Badge, { className: "border-transparent text-white shadow-none", style: { background: '#7C3AED' }, children: t('production.envase.packagingBadge', { n: String(idx + 1).padStart(2, '0') }) }), !isOpen && (_jsxs("p", { className: "text-sm text-muted-foreground truncate", children: [_jsx("span", { className: "font-medium text-foreground", children: rowSummaryIdentity(c) }), ' · ', tankagemMode
                                                                                                            ? t('production.envase.summaryVolume', {
                                                                                                                volume: fmtVolume(parseFloat(c.volume) || 0, 'L', lang),
                                                                                                            })
                                                                                                            : t('production.envase.summaryQty', { count: qty })] }))] }), _jsx(ChevronDown, { className: `w-4 h-4 text-muted-foreground shrink-0 mt-0.5 transition-transform ${isOpen ? 'rotate-180' : ''}` })] }) }), containers.length > 1 && (_jsx("button", { type: "button", onClick: () => removeRow(idx), className: "p-1.5 rounded hover:bg-destructive/10 shrink-0 mt-0.5", "aria-label": t('buttons.delete'), children: _jsx(Trash2, { className: "w-4 h-4 text-red-400" }) }))] }), _jsx(CollapsibleContent, { children: _jsx("div", { className: "px-4 pb-4 pt-1 border-t border-border", children: _jsxs("div", { className: "grid grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-3", children: [showPlate && (_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [tankagemMode ? t('production.envase.tanka') : t('production.envase.plateNumber'), " *"] }), _jsxs("div", { className: "relative", children: [_jsx(Input, { value: c.number, onChange: (e) => {
                                                                                                            if (tankagemMode) {
                                                                                                                updateContainer(idx, 'number', e.target.value);
                                                                                                                return;
                                                                                                            }
                                                                                                            handlePlacaChange(idx, e.target.value);
                                                                                                        }, onBlur: (e) => {
                                                                                                            if (!tankagemMode)
                                                                                                                handlePlacaBlur(idx, e.target.value);
                                                                                                        }, className: "h-10 text-sm pr-9", placeholder: tankagemMode ? 'TKA-014' : '151340690 (806547-8)', autoComplete: "off" }), !tankagemMode && placaLookupIdx === idx && (_jsx(Loader2, { className: "absolute right-2.5 top-1/2 -translate-y-1/2 w-4 h-4 animate-spin text-muted-foreground" }))] })] })), showBarril && (_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('production.envase.barrelNumber') }), _jsx(Input, { value: c.barril, onChange: (e) => updateContainer(idx, 'barril', e.target.value), className: "h-10 text-sm", placeholder: t('containers.addTank.barrelPlaceholder') })] })), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t('packaging.fields.type'), " *"] }), _jsxs(Select, { value: c.type, onValueChange: (v) => updateContainer(idx, 'type', v), children: [_jsx(SelectTrigger, { className: "h-10 text-sm", children: _jsx(SelectValue, {}) }), _jsx(SelectContent, { children: PACKAGING_TYPES.map((pt) => (_jsx(SelectItem, { value: pt, children: translatePackagingType(pt) }, pt))) })] })] }), unitMode && (_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t('production.envase.packageQty'), " *"] }), _jsx(Input, { type: "number", min: 1, step: 1, value: c.package_qty, onChange: (e) => updateContainer(idx, 'package_qty', e.target.value), className: "h-10 text-sm text-right" })] })), _jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t('production.packaging.volume'), " *"] }), _jsx(Input, { type: "number", value: c.volume, onChange: (e) => updateContainer(idx, 'volume', e.target.value), className: "h-10 text-sm text-right", placeholder: "25.000" })] }), !tankagemMode && (_jsxs("div", { children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [unitMode ? t('production.envase.tarePerPackage') : t('containers.vasilhames.tare'), tareRequired ? ' *' : ''] }), _jsx(Input, { type: "number", value: c.tare, onChange: (e) => updateContainer(idx, 'tare', e.target.value), className: "h-10 text-sm text-right", placeholder: unitMode ? '60' : '2023' })] })), unitMode && (_jsxs(_Fragment, { children: [_jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('production.envase.netWeightPerPackage') }), _jsx(Input, { readOnly: true, value: weights.qty > 0 ? fmtMass(weights.unitNet, 'kg', lang) : '—', className: "h-10 text-sm text-right bg-muted/40" })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('production.envase.grossWeightPerPackage') }), _jsx(Input, { readOnly: true, value: weights.qty > 0 ? fmtMass(weights.unitGross, 'kg', lang) : '—', className: "h-10 text-sm text-right bg-muted/40" })] }), weights.qty > 0 && (_jsx("div", { className: "col-span-2 lg:col-span-3", children: _jsx("p", { className: "text-xs text-muted-foreground", children: t('production.envase.willCreatePackages', { count: weights.qty }) }) }))] })), showLogistics && (_jsxs(_Fragment, { children: [_jsxs("div", { className: "lg:col-span-2", children: [_jsxs("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: [t('packaging.fields.seals'), sealsRequired ? ' *' : ''] }), _jsx(Input, { value: c.seals, onChange: (e) => updateContainer(idx, 'seals', e.target.value), className: "h-10 text-sm", placeholder: "12345 12345 12345 12345 12345" })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('containers.vasilhames.sling') }), _jsx(Input, { value: c.sling, onChange: (e) => updateContainer(idx, 'sling', e.target.value), className: "h-10 text-sm", placeholder: "7005289-2" })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('containers.vasilhames.gps') }), _jsx(Input, { value: c.gps, onChange: (e) => updateContainer(idx, 'gps', e.target.value), className: "h-10 text-sm", placeholder: "2-35115154" })] }), _jsxs("div", { children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('production.envase.minTestDate') }), _jsx(Input, { type: "date", value: c.min_test_date, onChange: (e) => updateContainer(idx, 'min_test_date', e.target.value), className: "h-10 text-sm" })] })] }))] }) }) })] }) }, idx));
                                                    }) })] })), _jsxs("div", { className: "mt-4 flex items-center justify-between text-sm border rounded-lg px-4 py-2.5", style: { background: volumeExceeded ? '#fef2f2' : '#f0fdf4', borderColor: volumeExceeded ? '#fca5a5' : '#86efac' }, children: [_jsxs("span", { style: { color: volumeExceeded ? '#dc2626' : '#15803d' }, children: [t('production.envase.volumeRegistered'), " ", _jsx("strong", { children: fmtVolume(totalVolumeEntered, 'L', lang) }), " / ", t('production.envase.opVolume'), " ", _jsx("strong", { children: fmtVolume(opVolume, 'L', lang) })] }), volumeExceeded && _jsxs("span", { className: "text-xs font-semibold text-red-600", children: ["\u26A0 ", t('production.envase.volumeExceeded')] })] })] }), _jsxs("div", { className: "flex justify-end gap-2 mt-4 pt-4 border-t flex-shrink-0", children: [_jsx(Button, { variant: "outline", onClick: () => onOpenChange(false), children: t('buttons.cancel') }), _jsx(Button, { onClick: handleSave, disabled: saving || submitBusy || loadingTarget || loadingExisting || !allContainersValid || volumeExceeded || (!alreadyRegistered && totalVolumeEntered === 0), className: "text-white", style: { background: '#1E40AF' }, children: saving || submitBusy ? _jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), " ", t('production.envase.saving')] }) : alreadyRegistered ? t('production.envase.finalizeExisting') : t('production.envase.registerPackaging') })] })] }))] }) }), _jsx(OperationalChecklistModal, { open: finishChecklistOpen, onOpenChange: setFinishChecklistOpen, etapa: CHECKLIST_ETAPAS.FINISH_FILLING, production: production, recipe: recipe, onCompleted: persistEnvase })] }));
}
