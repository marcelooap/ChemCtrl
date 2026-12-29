import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { subscribeToTable } from '@industrializacao/lib/realtime';
import { useRecipes } from '@industrializacao/hooks/useRecipes';
import { useOutletContext } from 'react-router-dom';
import { Plus, Search, Eye, Pencil, Trash2, Loader2 } from 'lucide-react';
import { Button } from '@shared/components/ui/button';
import { Input } from '@shared/components/ui/input';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@shared/components/ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@shared/components/ui/select';
import { useToast } from '@shared/components/ui/use-toast';
import FieldLabel from '@industrializacao/components/transbordo/FieldLabel';
import DestinationBlock from '@industrializacao/components/transbordo/DestinationBlock';
import TransferViewDialog from '@industrializacao/components/transbordo/TransferViewDialog';
import ConfirmDialog from '@industrializacao/components/ConfirmDialog';
import ProductCombobox from '@shared/components/ui/ProductCombobox';
import { fmtDate, fmtNumber } from '@/i18n/formatters';
import { applyProportionalOriginReduction, createOriginsFromSlices, dominantLotFromOrigins, ensureContainerHasOrigin, sliceOriginsForWithdrawal, } from '@industrializacao/lib/containerOrigins';
import { getLatestRecipeForProduct } from '@industrializacao/lib/recipeRevisions';
import { comFatias, conferirTransferAtual, desfazerCriacaoTransfer, fatiasParaDevolver, scaleSlicesForVolume, } from '@industrializacao/lib/transferFatias';
import { vasilhamesComDesfazer } from '@industrializacao/lib/vasilhamesCompensacao';
import { comCompensacao } from '@shared/lib/compensacao';
import { containersOfTransferDestination, IND_OPERATIONAL_LIST_LIMIT, isTransbordoDestination, } from '@industrializacao/lib/containerTransferIndex';
import { usePermissions } from '@industrializacao/lib/rbac/PermissionProvider';
import { useSubmitGuard } from '@industrializacao/hooks/useSubmitGuard';
import { allocateTransbordoCodigo, allocateExpedicaoCodigo, } from '@transbordo/lib/allocateBusinessCodes';
import { splitIndFormPayload } from '@shared/services/transbordosMappers';
import { syncIndValidacoesFromTransfer } from '@industrializacao/lib/persistIndExpedicaoFromValidacao';
import { syncSaidaVolumeDoContainer } from '@transbordo/lib/saidaIndContainer';
const emptyDest = () => ({
    type: 'Transbordo', placa: '', barril: '', volume: 0, mass: 0,
    packaging_type: '', seals: '', sling: '', gps: '', min_test_date: '',
    driver: '', tare: 0, net_weight: 0, gross_weight: 0
});
const emptyOrigin = () => ({ container_id: '', container_number: '', barril_number: '', lot: '', volume_used: 0, remaining_stock: 0 });
const parseArr = (v) => Array.isArray(v) ? v : (typeof v === 'string' ? (() => { try {
    return JSON.parse(v);
}
catch {
    return [];
} })() : []);
const normKey = (v) => (v == null ? '' : String(v)).trim().toLowerCase();
/** Find an open patio row for the same physical tank (placa + barril + product). */
const findExistingPatioContainer = (list, { placa, barril, product, excludeIds = [] }) => {
    const cn = normKey(placa);
    if (!cn)
        return null;
    const bn = normKey(barril);
    const excluded = new Set((excludeIds || []).filter(Boolean));
    return (list || []).find((c) => c.status === 'No Pátio'
        && !excluded.has(c.id)
        && normKey(c.container_number) === cn
        && normKey(c.barril_number) === bn
        && (c.product || '') === (product || '')) || null;
};
const TRANSFER_TYPE_KEYS = {
    Transbordo: 'containers.transferPage.types.transfer',
    Expedição: 'containers.transferPage.types.expedition',
};
const TRANSFER_TYPE_STYLES = {
    Expedição: 'bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300',
    Transbordo: 'bg-orange-100 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300',
};
function TransferTypeBadge({ type, label, na }) {
    if (!type || type === '—') {
        return _jsx("span", { className: "text-sm text-muted-foreground", children: na });
    }
    return (_jsx("span", { className: `inline-flex items-center text-xs font-semibold px-2.5 py-0.5 rounded-full ${TRANSFER_TYPE_STYLES[type] || 'bg-muted text-foreground'}`, children: label }));
}
export default function Transbordo() {
    const { t, i18n } = useTranslation();
    const { user, isReadOnly } = useOutletContext();
    const { hasPermission } = usePermissions();
    const canEdit = !isReadOnly && hasPermission('transfer.edit');
    const canDelete = !isReadOnly && hasPermission('transfer.delete');
    const { data: transfersRaw, loading, reload: load } = useRealtimeEntity('Transfer', () => base44.entities.Transfer.list('-created_date', IND_OPERATIONAL_LIST_LIMIT));
    const transfers = (transfersRaw || []).filter((t) => String(t?.validacao || '').toUpperCase() !== 'PENDENTE' &&
        (!t?.origem_modulo ||
            t.origem_modulo === 'INDUSTRIALIZACAO' ||
            t?._entityTable === '01_expedicao'));
    useEffect(() => {
        const unsub = subscribeToTable('Expedicao', () => {
            load();
        });
        return () => {
            if (typeof unsub === 'function')
                unsub();
        };
    }, [load]);
    const { data: allContainers } = useRealtimeEntity('Container', () => base44.entities.Container.list('-created_date', IND_OPERATIONAL_LIST_LIMIT));
    const { data: recipes } = useRecipes('-created_date', 500);
    const [search, setSearch] = useState('');
    const [startDate, setStartDate] = useState('');
    const [endDate, setEndDate] = useState('');
    const [typeFilter, setTypeFilter] = useState('all');
    const [showForm, setShowForm] = useState(false);
    const [editingTransfer, setEditingTransfer] = useState(null);
    const [viewTransfer, setViewTransfer] = useState(null);
    const [deleteTarget, setDeleteTarget] = useState(null);
    const [deleting, setDeleting] = useState(false);
    const [form, setForm] = useState({
        date: new Date().toISOString().split('T')[0], product: '', client: '',
        observations: '',
        origins: [emptyOrigin()],
        destinations: [emptyDest()]
    });
    const { busy: saving, run: runSave } = useSubmitGuard();
    const { toast } = useToast();
    const isEditing = !!editingTransfer;
    const resetForm = useCallback(() => {
        setEditingTransfer(null);
        setForm({
            date: new Date().toISOString().split('T')[0], product: '', client: '',
            observations: '',
            origins: [emptyOrigin()],
            destinations: [emptyDest()]
        });
    }, []);
    const originVolumeCredit = useCallback((containerId) => {
        if (!editingTransfer || !containerId)
            return 0;
        return parseArr(editingTransfer.origins)
            .filter((o) => o.container_id === containerId)
            .reduce((s, o) => s + (parseFloat(o.volume_used) || 0), 0);
    }, [editingTransfer]);
    const na = t('common.notAvailable');
    const fmt = useCallback((n) => fmtNumber(n || 0, { minimumFractionDigits: 0, maximumFractionDigits: 0 }, i18n.language), [i18n.language]);
    const fmt3 = useCallback((n) => fmtNumber(n || 0, { minimumFractionDigits: 3, maximumFractionDigits: 3 }, i18n.language), [i18n.language]);
    const translateTransferType = useCallback((type) => {
        if (!type || type === '—')
            return na;
        const key = TRANSFER_TYPE_KEYS[type];
        return key ? t(key) : type;
    }, [t, na]);
    const containers = useMemo(() => allContainers.filter(c => c.status === 'No Pátio'), [allContainers]);
    const resolveContainer = useCallback((containerId) => {
        if (!containerId)
            return null;
        return allContainers.find((ct) => ct.id === containerId) || null;
    }, [allContainers]);
    const filtered = transfers.filter(item => {
        const q = search.toLowerCase();
        const dests = parseArr(item.destinations);
        const destinoText = dests.map(d => d.placa || '').join(' ');
        const matchesSearch = !q || [item.product, item.client, item.transfer_number, destinoText].some(v => (v || '').toLowerCase().includes(q));
        const tDate = item.date ? new Date(item.date) : null;
        const matchesStart = !startDate || (tDate && tDate >= new Date(startDate));
        const matchesEnd = !endDate || (tDate && tDate <= new Date(endDate + 'T23:59:59'));
        const tipo = dests.length > 0 ? (dests[0].type || item.destination_type || '') : (item.destination_type || '');
        const matchesType = typeFilter === 'all' || tipo === typeFilter;
        return matchesSearch && matchesStart && matchesEnd && matchesType;
    });
    const stats = useMemo(() => {
        let totalVol = 0, totalMass = 0, expeditions = 0, transbordos = 0;
        filtered.forEach(item => {
            const dests = parseArr(item.destinations);
            const totalVolT = dests.reduce((s, d) => s + (d.volume || 0), 0) || item.volume || 0;
            const tDensity = getLatestRecipeForProduct(recipes, item.product)?.density || 0;
            totalVol += totalVolT;
            totalMass += Math.round(totalVolT * tDensity);
            const tipo = dests.length > 0 ? (dests[0].type || item.destination_type || '') : (item.destination_type || '');
            if (tipo === 'Expedição')
                expeditions++;
            if (tipo === 'Transbordo')
                transbordos++;
        });
        return { totalVol, totalMass, expeditions, transbordos, count: filtered.length };
    }, [filtered, recipes]);
    const productOptions = useMemo(() => {
        const prods = new Set();
        containers.forEach(c => { if (c.product)
            prods.add(c.product); });
        return Array.from(prods).sort();
    }, [containers]);
    const productContainers = useMemo(() => {
        if (!form.product)
            return [];
        const patio = containers.filter((c) => c.product === form.product);
        if (!editingTransfer)
            return patio;
        const originIds = new Set(parseArr(editingTransfer.origins).map((o) => o.container_id).filter(Boolean));
        const extras = allContainers.filter((c) => originIds.has(c.id)
            && c.product === form.product
            && !patio.some((p) => p.id === c.id));
        return [...patio, ...extras];
    }, [containers, allContainers, form.product, editingTransfer]);
    const productDensity = useMemo(() => {
        const recipe = getLatestRecipeForProduct(recipes, form.product);
        return recipe?.density || 0;
    }, [recipes, form.product]);
    const originsVolume = useMemo(() => {
        return form.origins.reduce((s, o) => s + (parseFloat(o.volume_used) || 0), 0);
    }, [form.origins]);
    const handleProductSelect = (product) => {
        if (isEditing)
            return;
        setForm(prev => ({
            ...prev,
            product,
            client: containers.find(c => c.product === product)?.client || '',
            origins: [emptyOrigin()],
            destinations: [emptyDest()]
        }));
    };
    const availableOriginVolume = useCallback((containerId) => {
        const c = resolveContainer(containerId);
        const physical = parseFloat(c?.volume) || 0;
        return physical + originVolumeCredit(containerId);
    }, [resolveContainer, originVolumeCredit]);
    const handleOriginSelect = (idx, containerId) => {
        const c = resolveContainer(containerId) || productContainers.find((ct) => ct.id === containerId);
        if (!c)
            return;
        const available = availableOriginVolume(containerId);
        const origins = [...form.origins];
        origins[idx] = {
            container_id: containerId,
            container_number: c.container_number || '',
            barril_number: c.barril_number || '',
            lot: c.lot || '',
            volume_used: 0,
            remaining_stock: available
        };
        setForm(prev => ({ ...prev, origins }));
    };
    const updateOrigin = (idx, field, value) => {
        const origins = [...form.origins];
        if (field === 'volume_used') {
            const vol = parseFloat(value) || 0;
            const containerId = origins[idx].container_id;
            if (containerId) {
                origins[idx].remaining_stock = availableOriginVolume(containerId) - vol;
            }
            origins[idx].volume_used = vol;
        }
        else {
            origins[idx][field] = value;
        }
        setForm(prev => ({ ...prev, origins }));
    };
    const updateDest = (idx, field, value) => {
        setForm((prev) => {
            const destinations = [...prev.destinations];
            destinations[idx] = { ...destinations[idx], [field]: value };
            let origins = prev.origins;
            // Multi-dest + single origin: keep withdrawn volume aligned with destinations
            if (field === 'volume' && destinations.length > 1 && origins.length === 1 && origins[0].container_id) {
                const destTotal = destinations.reduce((s, d) => s + (parseFloat(d.volume) || 0), 0);
                const containerId = origins[0].container_id;
                const available = availableOriginVolume(containerId);
                origins = [{
                        ...origins[0],
                        volume_used: destTotal,
                        remaining_stock: Math.max(0, available - destTotal),
                    }];
            }
            return { ...prev, destinations, origins };
        });
    };
    const openNew = () => {
        resetForm();
        setShowForm(true);
    };
    const openEdit = (item) => {
        if (!canEdit || !item)
            return;
        setViewTransfer(null);
        setEditingTransfer(item);
        const origins = parseArr(item.origins).map((o) => {
            const c = allContainers.find((ct) => ct.id === o.container_id);
            const withdrawn = parseFloat(o.volume_used) || 0;
            const physical = parseFloat(c?.volume) || 0;
            return {
                container_id: o.container_id || '',
                container_number: o.container_number || c?.container_number || '',
                barril_number: o.barril_number || c?.barril_number || '',
                lot: o.lot || c?.lot || '',
                volume_used: withdrawn,
                remaining_stock: physical,
            };
        });
        const destinations = parseArr(item.destinations).map((d) => ({
            ...emptyDest(),
            ...d,
            volume: parseFloat(d.volume) || 0,
            mass: parseFloat(d.mass) || 0,
            tare: parseFloat(d.tare) || 0,
            net_weight: parseFloat(d.net_weight) || 0,
            gross_weight: parseFloat(d.gross_weight) || 0,
        }));
        setForm({
            date: item.date ? String(item.date).slice(0, 10) : new Date().toISOString().split('T')[0],
            product: item.product || '',
            client: item.client || '',
            observations: item.observations || '',
            origins: origins.length > 0 ? origins : [emptyOrigin()],
            destinations: destinations.length > 0 ? destinations : [emptyDest()],
        });
        setShowForm(true);
    };
    const closeForm = () => {
        if (saving)
            return;
        setShowForm(false);
        resetForm();
    };
    const addDestination = () => {
        setForm(prev => ({ ...prev, destinations: [...prev.destinations, emptyDest()] }));
    };
    const removeDestination = (idx) => {
        setForm(prev => ({ ...prev, destinations: prev.destinations.filter((_, i) => i !== idx) }));
    };
    const reverseTransferEffects = async (db, transfer, containerSnapshot) => {
        const origins = parseArr(transfer.origins);
        const dests = parseArr(transfer.destinations);
        const dens = parseFloat(getLatestRecipeForProduct(recipes, transfer.product)?.density) || 0;
        const operatorName = user?.nome || user?.full_name || user?.email || '';
        const originIds = origins.map((o) => o.container_id).filter(Boolean);
        const list = containerSnapshot || allContainers;
        const createdDests = containersOfTransferDestination(list, transfer, transfers);
        const createdDestIds = new Set(createdDests.map((c) => c.id));
        for (const o of origins) {
            if (!o.container_id)
                continue;
            const withdrawn = parseFloat(o.volume_used) || 0;
            if (withdrawn <= 0)
                continue;
            // Volume é somado sobre o valor atual: sem leitura confirmada, não grava.
            const c = await db.Container.get(o.container_id);
            if (!c) {
                toast({
                    title: `O vasilhame ${o.container_number || ''} de origem não existe mais`,
                    description: `${withdrawn} L não puderam ser devolvidos a ele.`,
                    variant: 'destructive',
                });
                continue;
            }
            const newVolume = (parseFloat(c.volume) || 0) + withdrawn;
            const tare = parseFloat(c.tare) || 0;
            const updates = {
                volume: newVolume,
                status: 'No Pátio',
                departure_date: '',
                is_fractional: false,
            };
            if (dens > 0) {
                updates.net_weight = Math.round(newVolume * dens);
                updates.gross_weight = Math.round(newVolume * dens + tare);
            }
            if (o.lot)
                updates.lot = o.lot;
            await db.Container.update(o.container_id, updates);
            await createOriginsFromSlices(db, o.container_id, fatiasParaDevolver(o, withdrawn), operatorName);
        }
        for (const c of createdDests) {
            await db.ContainerOrigin.deleteMany({ container_id: c.id });
            await db.Container.delete(c.id);
        }
        for (const d of dests) {
            if (!isTransbordoDestination(d))
                continue;
            const destVol = parseFloat(d.volume) || 0;
            if (destVol <= 0)
                continue;
            const wasCreatedHere = createdDests.some((c) => normKey(c.container_number) === normKey(d.placa)
                && normKey(c.barril_number) === normKey(d.barril));
            if (wasCreatedHere)
                continue;
            const patio = findExistingPatioContainer(list, {
                placa: d.placa,
                barril: d.barril,
                product: transfer.product,
                excludeIds: [...createdDestIds, ...originIds],
            });
            if (!patio?.id)
                continue;
            const livePatio = await db.Container.get(patio.id);
            if (!livePatio)
                continue;
            const newVolume = Math.max(0, (parseFloat(livePatio.volume) || 0) - destVol);
            const tare = parseFloat(livePatio.tare) || 0;
            const patioOrigins = await db.ContainerOrigin.filter({ container_id: livePatio.id });
            const remainingOrigins = await applyProportionalOriginReduction(db, patioOrigins, livePatio.id, destVol);
            const updates = {
                volume: newVolume,
                status: newVolume > 0 ? 'No Pátio' : livePatio.status,
            };
            if (dens > 0) {
                updates.net_weight = Math.round(newVolume * dens);
                updates.gross_weight = Math.round(newVolume * dens + tare);
            }
            const dominantLot = dominantLotFromOrigins(remainingOrigins);
            if (dominantLot)
                updates.lot = dominantLot;
            await db.Container.update(livePatio.id, updates);
        }
    };
    const applyTransferEffects = async (db, workingOrigins, dests, transferNumber, formData) => {
        const originSlicesByContainer = {};
        const operatorName = user?.nome || user?.full_name || user?.email || '';
        const density = parseFloat(getLatestRecipeForProduct(recipes, formData.product)?.density) || productDensity || 0;
        for (const o of workingOrigins) {
            if (!o.container_id)
                continue;
            const c = await db.Container.get(o.container_id);
            if (!c) {
                throw new Error(`Vasilhame de origem ${o.container_number || ''} não encontrado.`);
            }
            const physical = parseFloat(c.volume) || 0;
            const withdrawn = parseFloat(o.volume_used) || 0;
            if (withdrawn > physical + 0.51) {
                throw new Error(`Saldo insuficiente em ${c.container_number || 'vasilhame de origem'}: há ${physical} L e foram solicitados ${withdrawn} L.`);
            }
            let newVolume = Math.max(0, physical - withdrawn);
            if (newVolume <= 0.51 || withdrawn >= physical - 0.51) {
                newVolume = 0;
            }
            const updates = { volume: newVolume };
            if (newVolume <= 0.001) {
                updates.status = 'Expedido';
                updates.departure_date = new Date().toISOString().split('T')[0];
                updates.is_fractional = false;
                updates.net_weight = 0;
                updates.gross_weight = Math.round(parseFloat(c.tare) || 0);
            }
            else if (withdrawn > 0) {
                updates.is_fractional = true;
            }
            await ensureContainerHasOrigin(db, c, operatorName);
            const ensured = await db.ContainerOrigin.filter({ container_id: o.container_id });
            originSlicesByContainer[o.container_id] = sliceOriginsForWithdrawal(ensured, withdrawn);
            let remainingOrigins = ensured;
            if (withdrawn > 0) {
                remainingOrigins = await applyProportionalOriginReduction(db, ensured, o.container_id, withdrawn);
            }
            if (newVolume > 0.001) {
                if (density > 0) {
                    const tare = parseFloat(c.tare) || 0;
                    updates.net_weight = Math.round(newVolume * density);
                    updates.gross_weight = Math.round(newVolume * density + tare);
                }
                const dominantLot = dominantLotFromOrigins(remainingOrigins);
                if (dominantLot)
                    updates.lot = dominantLot;
            }
            else {
                const leftover = (remainingOrigins || []).filter((x) => !x._legacy && (parseFloat(x.volume) || 0) > 0.0005);
                for (const row of leftover) {
                    await db.ContainerOrigin.delete(row.id);
                }
            }
            await db.Container.update(o.container_id, updates);
        }
        const allContainersList = await db.Container.list('-created_date', IND_OPERATIONAL_LIST_LIMIT);
        let maxRegId = 0;
        allContainersList.forEach((c) => {
            if (c.registration_id != null && c.registration_id > maxRegId)
                maxRegId = c.registration_id;
        });
        const firstOriginContainer = workingOrigins[0]?.container_id
            ? (allContainersList.find((ct) => ct.id === workingOrigins[0].container_id)
                || resolveContainer(workingOrigins[0].container_id))
            : null;
        const originProductionId = firstOriginContainer?.production_id || '';
        const mergedDestSlices = [];
        for (const o of workingOrigins) {
            const slices = originSlicesByContainer[o.container_id] || [];
            for (const s of slices)
                mergedDestSlices.push({ ...s });
        }
        const mergedByKey = new Map();
        for (const s of mergedDestSlices) {
            const key = `${s.production_id || ''}|${s.op_number || ''}|${s.lot || ''}`;
            const prev = mergedByKey.get(key);
            if (!prev)
                mergedByKey.set(key, { ...s });
            else {
                prev.volume = (parseFloat(prev.volume) || 0) + (parseFloat(s.volume) || 0);
                prev.initial_volume = prev.volume;
            }
        }
        const destOriginSlices = Array.from(mergedByKey.values());
        const originIds = workingOrigins.map((o) => o.container_id).filter(Boolean);
        for (const d of dests) {
            if (!isTransbordoDestination(d))
                continue;
            const destVol = parseFloat(d.volume) || 0;
            const scaledSlices = destOriginSlices.length > 0
                ? scaleSlicesForVolume(destOriginSlices, destVol)
                : [{
                        production_id: originProductionId || null,
                        op_number: firstOriginContainer?.op_number || null,
                        lot: workingOrigins[0]?.lot || null,
                        volume: destVol,
                        initial_volume: destVol,
                    }];
            const existingPatio = findExistingPatioContainer(allContainersList, {
                placa: d.placa,
                barril: d.barril,
                product: formData.product,
                excludeIds: originIds,
            });
            if (existingPatio?.id) {
                await ensureContainerHasOrigin(db, existingPatio, operatorName);
                const existingOrigins = await db.ContainerOrigin.filter({ container_id: existingPatio.id });
                const newVolume = (parseFloat(existingPatio.volume) || 0) + destVol;
                const tare = parseFloat(d.tare) > 0
                    ? parseFloat(d.tare)
                    : (parseFloat(existingPatio.tare) || 0);
                const dens = density > 0
                    ? density
                    : (parseFloat(getLatestRecipeForProduct(recipes, formData.product)?.density) || 0);
                const net_weight = dens > 0
                    ? Math.round(newVolume * dens)
                    : Math.round((parseFloat(existingPatio.net_weight) || 0) + (d.net_weight || 0));
                const gross_weight = net_weight + tare;
                const compositionAfter = [
                    ...(existingOrigins || []),
                    ...scaledSlices,
                ];
                const dominantLot = dominantLotFromOrigins(compositionAfter)
                    || existingPatio.lot
                    || workingOrigins[0]?.lot
                    || '';
                const updates = {
                    volume: newVolume,
                    tare,
                    net_weight,
                    gross_weight,
                    status: 'No Pátio',
                    lot: dominantLot,
                };
                if (d.seals)
                    updates.seals = d.seals;
                if (d.sling)
                    updates.sling = d.sling;
                if (d.gps)
                    updates.gps = d.gps;
                if (d.min_test_date)
                    updates.min_test_date = d.min_test_date;
                if (d.packaging_type)
                    updates.type = d.packaging_type;
                const previousVolume = parseFloat(existingPatio.volume) || 0;
                await db.Container.update(existingPatio.id, updates);
                await createOriginsFromSlices(db, existingPatio.id, scaledSlices, operatorName);
                Object.assign(existingPatio, updates);
                try {
                    await syncSaidaVolumeDoContainer(existingPatio.id, existingPatio, {
                        previousVolume,
                    });
                }
                catch (err) {
                    console.error('[Ind] Falha ao alinhar saídas após top-up no transbordo:', err);
                    toast({
                        title: `Saídas do vasilhame ${existingPatio.container_number || ''} não foram atualizadas`,
                        description: err?.message,
                        variant: 'destructive',
                    });
                }
                continue;
            }
            maxRegId += 1;
            const destLot = dominantLotFromOrigins(scaledSlices)
                || workingOrigins[0]?.lot
                || '';
            const created = await db.Container.create({
                production_id: originProductionId,
                op_number: transferNumber,
                container_number: d.placa || '',
                barril_number: d.barril || '',
                registration_id: maxRegId,
                product: formData.product,
                client: formData.client || '',
                lot: destLot,
                type: d.packaging_type || '',
                volume: destVol,
                tare: parseFloat(d.tare) || 0,
                net_weight: d.net_weight || 0,
                gross_weight: d.gross_weight || 0,
                seals: d.seals || '',
                sling: d.sling || '',
                gps: d.gps || '',
                min_test_date: d.min_test_date || '',
                operator: operatorName,
                status: 'No Pátio',
                is_fractional: false,
            });
            if (created?.id) {
                await createOriginsFromSlices(db, created.id, scaledSlices, operatorName);
                allContainersList.push({ ...created, status: 'No Pátio' });
            }
        }
        return comFatias(workingOrigins, originSlicesByContainer);
    };
    const save = async () => {
        if (!form.product) {
            toast({ title: t('containers.transferPage.messages.selectProduct'), variant: 'destructive' });
            return;
        }
        if (form.origins.length === 0 || !form.origins[0].container_id) {
            toast({ title: t('containers.transferPage.messages.addOrigin'), variant: 'destructive' });
            return;
        }
        if (form.destinations.length === 0) {
            toast({ title: t('containers.transferPage.messages.addDestination'), variant: 'destructive' });
            return;
        }
        await runSave(async () => {
            try {
                const isSingle = form.destinations.length === 1;
                const dests = form.destinations.map(d => {
                    const vol = Math.round(isSingle ? originsVolume : (parseFloat(d.volume) || 0));
                    const mass = Math.round(vol * productDensity);
                    const tare = parseFloat(d.tare) || 0;
                    return {
                        ...d,
                        volume: vol,
                        mass,
                        net_weight: mass,
                        gross_weight: mass + tare,
                    };
                });
                const destTotal = dests.reduce((s, d) => s + (parseFloat(d.volume) || 0), 0);
                if (destTotal <= 0.001) {
                    toast({ title: t('containers.transferPage.messages.invalidDestinationVolume'), variant: 'destructive' });
                    return;
                }
                const workingOrigins = form.origins.map((o) => ({ ...o }));
                if (workingOrigins.length === 1 && workingOrigins[0].container_id) {
                    const available = availableOriginVolume(workingOrigins[0].container_id);
                    workingOrigins[0].volume_used = destTotal;
                    workingOrigins[0].remaining_stock = Math.max(0, available - destTotal);
                }
                else {
                    const originTotal = workingOrigins.reduce((s, o) => s + (parseFloat(o.volume_used) || 0), 0);
                    if (Math.abs(originTotal - destTotal) > 0.51) {
                        toast({ title: t('containers.transferPage.messages.volumeMismatch'), variant: 'destructive' });
                        return;
                    }
                    for (const o of workingOrigins) {
                        if (!o.container_id)
                            continue;
                        const available = availableOriginVolume(o.container_id);
                        o.remaining_stock = Math.max(0, available - (parseFloat(o.volume_used) || 0));
                    }
                }
                const operatorName = user?.nome || user?.full_name || user?.email || '';
                const split = splitIndFormPayload({ origins: workingOrigins, destinations: dests });
                const isPureExpedicao = split.hasExpedicao && !split.hasTransbordo;
                const transferNumber = isEditing
                    ? (editingTransfer.transfer_number || '')
                    : isPureExpedicao
                        ? await allocateExpedicaoCodigo(transfers)
                        : await allocateTransbordoCodigo(transfers);
                if (isEditing) {
                    await conferirTransferAtual(base44.entities.Transfer, editingTransfer);
                    const freshContainers = await base44.entities.Container.list('-created_date', IND_OPERATIONAL_LIST_LIMIT);
                    const transferUpdates = {
                        _entityTable: editingTransfer._entityTable,
                        date: form.date,
                        product: form.product,
                        client: form.client,
                        observations: form.observations,
                        transfer_number: transferNumber,
                        operator: editingTransfer.operator || operatorName,
                        origins: workingOrigins,
                        destinations: dests,
                    };
                    await comCompensacao(async (compensacao) => {
                        const db = vasilhamesComDesfazer(base44.entities, compensacao);
                        await reverseTransferEffects(db, editingTransfer, freshContainers);
                        transferUpdates.origins = await applyTransferEffects(db, workingOrigins, dests, transferNumber, form);
                        await base44.entities.Transfer.update(editingTransfer.id, transferUpdates);
                    });
                    try {
                        await syncIndValidacoesFromTransfer({ ...editingTransfer, ...transferUpdates });
                    }
                    catch (syncErr) {
                        // A validação também se realinha ao ser aberta.
                        console.error('[Ind] Falha ao sincronizar validação da Expedição:', syncErr);
                    }
                }
                else {
                    await comCompensacao(async (compensacao) => {
                        const created = await base44.entities.Transfer.create({
                            ...form,
                            origem_modulo: 'INDUSTRIALIZACAO',
                            transfer_number: transferNumber,
                            operator: operatorName,
                            created_by_id: user?.id ? String(user.id) : null,
                            criado_por_nome: operatorName,
                            date: form.date,
                            origins: workingOrigins,
                            destinations: dests,
                        });
                        if (!created?.id)
                            throw new Error('O transbordo não foi confirmado pelo banco.');
                        compensacao.registrar(`registro ${transferNumber}`, () => desfazerCriacaoTransfer(base44.entities.Transfer, created));
                        const db = vasilhamesComDesfazer(base44.entities, compensacao);
                        const origins = await applyTransferEffects(db, workingOrigins, dests, transferNumber, form);
                        await base44.entities.Transfer.update(created.id, {
                            _entityTable: created._entityTable,
                            origins,
                        });
                    });
                }
                setShowForm(false);
                resetForm();
                load();
                toast({
                    title: t(isEditing
                        ? 'containers.transferPage.messages.updated'
                        : 'containers.transferPage.messages.registered'),
                });
            }
            catch (err) {
                toast({
                    title: t(isEditing
                        ? 'containers.transferPage.messages.updateError'
                        : 'containers.transferPage.messages.registerError'),
                    description: err.message,
                    variant: 'destructive',
                });
            }
        });
    };
    const confirmDelete = async () => {
        if (!deleteTarget || deleting)
            return;
        setDeleting(true);
        try {
            await conferirTransferAtual(base44.entities.Transfer, deleteTarget);
            const freshContainers = await base44.entities.Container.list('-created_date', IND_OPERATIONAL_LIST_LIMIT);
            await comCompensacao(async (compensacao) => {
                const db = vasilhamesComDesfazer(base44.entities, compensacao);
                await reverseTransferEffects(db, deleteTarget, freshContainers);
                await base44.entities.Transfer.delete(deleteTarget.id);
            });
            toast({ title: t('containers.transferPage.messages.deleted') });
            setDeleteTarget(null);
            load();
        }
        catch (err) {
            throw new Error(err?.message || t('containers.transferPage.messages.deleteError'));
        }
        finally {
            setDeleting(false);
        }
    };
    return (_jsxs("div", { className: "flex h-full min-h-0 flex-col overflow-hidden", children: [_jsxs("div", { className: "flex-1 flex flex-col bg-card rounded-xl shadow-sm border border-border overflow-hidden min-h-0", children: [_jsxs("div", { className: "shrink-0 p-4 border-b border-border flex items-center justify-between gap-4", children: [_jsxs("div", { children: [_jsxs("h1", { className: "text-xl font-bold", children: ["\uD83D\uDD04 ", t('containers.transfer.title')] }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('containers.transferPage.subtitle', { filtered: filtered.length, total: transfers.length }) })] }), _jsxs(Button, { onClick: openNew, style: { background: '#2575D1' }, className: "text-white shrink-0 hover:opacity-90", children: [_jsx(Plus, { className: "w-4 h-4 mr-2" }), " ", t('containers.transferPage.newTransfer')] })] }), _jsxs("div", { className: "shrink-0 p-4 border-b border-border flex flex-wrap items-end gap-3", children: [_jsxs("div", { className: "relative flex-1 min-w-[200px]", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { placeholder: t('common.searchPlaceholder'), value: search, onChange: e => setSearch(e.target.value), className: "pl-9" })] }), _jsxs("div", { className: "w-40", children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('containers.transferPage.startDate') }), _jsx(Input, { type: "date", value: startDate, onChange: e => setStartDate(e.target.value) })] }), _jsxs("div", { className: "w-40", children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('containers.transferPage.endDate') }), _jsx(Input, { type: "date", value: endDate, onChange: e => setEndDate(e.target.value) })] }), _jsxs("div", { className: "w-40", children: [_jsx("label", { className: "text-xs font-medium text-muted-foreground mb-1 block", children: t('common.type') }), _jsxs(Select, { value: typeFilter, onValueChange: setTypeFilter, children: [_jsx(SelectTrigger, { children: _jsx(SelectValue, {}) }), _jsxs(SelectContent, { children: [_jsx(SelectItem, { value: "all", children: t('common.all') }), _jsx(SelectItem, { value: "Transbordo", children: t('containers.transferPage.types.transfer') }), _jsx(SelectItem, { value: "Expedi\u00E7\u00E3o", children: t('containers.transferPage.types.expedition') })] })] })] }), (search || startDate || endDate || typeFilter !== 'all') && (_jsx(Button, { onClick: () => { setSearch(''); setStartDate(''); setEndDate(''); setTypeFilter('all'); }, variant: "outline", size: "sm", className: "text-xs", children: t('common.clearFilters') }))] }), _jsx("div", { className: "flex-1 min-h-0 overflow-auto", children: loading ? _jsx("div", { className: "flex items-center justify-center h-32", children: _jsx("div", { className: "w-6 h-6 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" }) }) : filtered.length === 0 ? (_jsx("div", { className: "p-8 text-center text-sm text-muted-foreground", children: t('containers.transferPage.empty') })) : (_jsxs("table", { className: "w-full chemctrl-table", children: [_jsx("thead", { className: "sticky top-0 z-10", children: _jsxs("tr", { className: "border-b border-border bg-muted/50", children: [_jsx("th", { className: "px-4 py-3 text-left", children: t('containers.transferPage.table.record') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('common.type') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('common.date') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('containers.fields.product') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('containers.fields.client') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('quality.fields.lot') }), _jsx("th", { className: "px-4 py-3 text-right", children: t('containers.transferPage.table.totalVolume') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('containers.transferPage.table.destination') }), _jsx("th", { className: "px-4 py-3 text-left", children: t('containers.transferPage.table.driver') }), _jsx("th", { className: "px-4 py-3 text-center", children: t('common.actions') })] }) }), _jsx("tbody", { children: filtered.map((item) => {
                                        const dests = parseArr(item.destinations);
                                        const originsArr = parseArr(item.origins);
                                        const totalVol = dests.reduce((s, d) => s + (d.volume || 0), 0) || item.volume || 0;
                                        const tipo = dests.length > 0 ? (dests[0].type || item.destination_type || '—') : (item.destination_type || '—');
                                        const lotTotals = {};
                                        originsArr.forEach(o => { const k = o.lot || ''; lotTotals[k] = (lotTotals[k] || 0) + (parseFloat(o.volume_used) || 0); });
                                        let majorityLot = '', maxLotVol = -1;
                                        Object.keys(lotTotals).forEach(k => { if (lotTotals[k] > maxLotVol) {
                                            maxLotVol = lotTotals[k];
                                            majorityLot = k;
                                        } });
                                        const lote = majorityLot || na;
                                        const isTransbordo = tipo === 'Transbordo';
                                        const isExpedicao = tipo === 'Expedição';
                                        const motorista = isExpedicao
                                            ? ((dests[0]?.driver || item.driver)?.trim() || '—')
                                            : '-';
                                        let destinoLabel;
                                        if (dests.length === 0) {
                                            destinoLabel = na;
                                        }
                                        else if (isTransbordo && dests.length > 1) {
                                            destinoLabel = t('containers.transferPage.loadUnits', { count: dests.length });
                                        }
                                        else {
                                            destinoLabel = dests.map(d => d.placa || na).filter(Boolean).join(', ');
                                        }
                                        return (_jsxs("tr", { className: "border-b border-border hover:bg-accent/30", children: [_jsx("td", { className: "px-4 py-2.5 font-semibold text-sm", style: { color: '#2575D1' }, children: item.transfer_number || na }), _jsx("td", { className: "px-4 py-2.5", children: _jsx(TransferTypeBadge, { type: tipo, label: translateTransferType(tipo), na: na }) }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: fmtDate(item.date, undefined, i18n.language) }), _jsx("td", { className: "px-4 py-2.5 font-medium text-sm", children: item.product }), _jsx("td", { className: "px-4 py-2.5 text-sm text-muted-foreground", children: item.client }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: lote }), _jsx("td", { className: "px-4 py-2.5 text-right font-medium text-sm", children: fmt(totalVol) }), _jsx("td", { className: "px-4 py-2.5 text-sm font-medium", children: destinoLabel }), _jsx("td", { className: "px-4 py-2.5 text-sm", children: motorista }), _jsx("td", { className: "px-4 py-2.5 text-center", children: _jsxs("div", { className: "flex items-center justify-center gap-1", children: [_jsx("button", { type: "button", onClick: () => setViewTransfer(item), className: "p-1 rounded hover:bg-muted", title: t('buttons.view'), children: _jsx(Eye, { className: "w-3.5 h-3.5 text-muted-foreground" }) }), canEdit && (_jsx("button", { type: "button", onClick: () => openEdit(item), className: "p-1 rounded hover:bg-muted", title: t('buttons.edit'), disabled: saving || deleting, children: _jsx(Pencil, { className: "w-3.5 h-3.5 text-muted-foreground" }) })), canDelete && (_jsx("button", { type: "button", onClick: () => setDeleteTarget(item), className: "p-1 rounded hover:bg-red-50 dark:hover:bg-red-950/40", title: t('buttons.delete'), disabled: deleting || saving, children: _jsx(Trash2, { className: "w-3.5 h-3.5 text-red-500" }) }))] }) })] }, item.id));
                                    }) })] })) }), _jsx("div", { className: "shrink-0 border-t border-border bg-muted/50 px-4 py-1.5", children: _jsxs("div", { className: "flex items-center justify-between text-xs flex-wrap gap-2", children: [_jsxs("div", { className: "flex items-center gap-4", children: [_jsxs("span", { className: "text-muted-foreground", children: [t('containers.transferPage.footer.records'), ": ", _jsx("span", { className: "font-bold", children: stats.count })] }), _jsxs("span", { className: "text-muted-foreground", children: [t('containers.transferPage.footer.totalVolume'), ": ", _jsxs("span", { className: "font-bold", style: { color: '#2575D1' }, children: [fmt(stats.totalVol), " L"] })] })] }), _jsxs("div", { className: "flex items-center gap-4", children: [_jsxs("span", { className: "text-muted-foreground", children: [t('containers.transferPage.footer.transfers'), ": ", _jsx("span", { className: "font-bold text-blue-600", children: stats.transbordos })] }), _jsxs("span", { className: "text-muted-foreground", children: [t('containers.transferPage.footer.expeditions'), ": ", _jsx("span", { className: "font-bold text-green-600", children: stats.expeditions })] })] })] }) })] }), _jsx(Dialog, { open: showForm, onOpenChange: (open) => { if (!open)
                    closeForm(); }, children: _jsxs(DialogContent, { className: "max-w-3xl max-h-[90vh] overflow-y-auto", children: [_jsx(DialogHeader, { children: _jsxs(DialogTitle, { className: "text-base font-semibold", children: [t(isEditing ? 'containers.transferPage.formTitleEdit' : 'containers.transferPage.formTitle'), isEditing && editingTransfer?.transfer_number ? ` — ${editingTransfer.transfer_number}` : ''] }) }), _jsxs("div", { className: "grid gap-5", children: [_jsxs("div", { children: [_jsx("h4", { className: "text-sm font-bold mb-3", style: { color: '#2A5A95' }, children: t('containers.transferPage.generalData') }), _jsxs("div", { className: "grid grid-cols-3 gap-3", children: [_jsxs("div", { children: [_jsx(FieldLabel, { children: t('containers.transferPage.dateRequired') }), _jsx(Input, { type: "date", value: form.date, onChange: e => setForm({ ...form, date: e.target.value }) })] }), _jsxs("div", { children: [_jsx(FieldLabel, { children: t('containers.transferPage.productRequired') }), isEditing ? (_jsx(Input, { value: form.product, readOnly: true, className: "bg-muted/50 text-sm" })) : (_jsx(ProductCombobox, { value: form.product, onChange: handleProductSelect, options: productOptions.map(p => ({ value: p, label: p })), placeholder: t('containers.transferPage.productPlaceholder') }))] }), _jsxs("div", { children: [_jsx(FieldLabel, { children: t('containers.transferPage.clientAuto') }), _jsx(Input, { value: form.client, readOnly: true, className: "bg-muted/50 text-sm", placeholder: t('containers.transferPage.auto') })] })] }), _jsxs("div", { className: "grid grid-cols-3 gap-3 mt-3", children: [_jsxs("div", { className: "col-span-2", children: [_jsx(FieldLabel, { children: t('common.observations') }), _jsx(Input, { value: form.observations, onChange: e => setForm({ ...form, observations: e.target.value }), placeholder: t('common.observations') + '...' })] }), _jsxs("div", { children: [_jsx(FieldLabel, { children: t('containers.transferPage.operatorAuto') }), _jsx(Input, { value: user?.nome || user?.full_name || user?.email || '', readOnly: true, className: "bg-muted/50 text-sm" })] })] })] }), _jsxs("div", { children: [_jsxs("div", { className: "flex items-center justify-between mb-3", children: [_jsx("h4", { className: "text-sm font-bold", style: { color: '#2A5A95' }, children: t('containers.transferPage.originsTitle') }), _jsxs(Button, { variant: "outline", size: "sm", className: "text-xs h-7", onClick: () => setForm(prev => ({ ...prev, origins: [...prev.origins, emptyOrigin()] })), children: [_jsx(Plus, { className: "w-3 h-3 mr-1" }), " ", t('containers.transferPage.addOrigin')] })] }), form.origins.map((o, idx) => (_jsxs("div", { className: "grid grid-cols-4 gap-3 border rounded-lg p-3 mb-2", children: [_jsxs("div", { children: [_jsx(FieldLabel, { children: t('containers.transferPage.container') }), _jsxs(Select, { value: o.container_id, onValueChange: v => handleOriginSelect(idx, v), children: [_jsx(SelectTrigger, { className: "text-sm", children: _jsx(SelectValue, { placeholder: t('containers.transferPage.selectContainer') }) }), _jsx(SelectContent, { children: productContainers.map(c => (_jsxs(SelectItem, { value: c.id, children: [c.container_number || na, " - ", c.barril_number || na] }, c.id))) })] })] }), _jsxs("div", { children: [_jsx(FieldLabel, { children: t('containers.transferPage.lotAuto') }), _jsx(Input, { value: o.lot, readOnly: true, className: "bg-muted/50 text-sm", placeholder: t('containers.transferPage.auto') })] }), _jsxs("div", { children: [_jsx(FieldLabel, { children: t('containers.transferPage.volumeWithdrawn') }), _jsx(Input, { type: "number", value: o.volume_used || '', onChange: e => updateOrigin(idx, 'volume_used', e.target.value), placeholder: "0" })] }), _jsxs("div", { children: [_jsx(FieldLabel, { children: t('containers.transferPage.remainingStock') }), _jsx(Input, { value: fmt3(o.remaining_stock), readOnly: true, className: "bg-muted/50 text-sm font-semibold", style: { color: o.remaining_stock < 0 ? '#EF4444' : '#065F46' } })] })] }, idx))), form.origins.length > 1 && (_jsxs(Button, { variant: "ghost", size: "sm", className: "text-xs text-red-500", onClick: () => setForm(prev => ({ ...prev, origins: prev.origins.slice(0, -1) })), children: [_jsx(Trash2, { className: "w-3 h-3 mr-1" }), " ", t('containers.transferPage.removeLastOrigin')] }))] }), _jsxs("div", { children: [_jsxs("div", { className: "flex items-center justify-between mb-3", children: [_jsx("h4", { className: "text-sm font-bold", style: { color: '#2A5A95' }, children: t('containers.transferPage.destinationTitle') }), _jsxs(Button, { variant: "outline", size: "sm", className: "text-xs h-7", onClick: addDestination, children: [_jsx(Plus, { className: "w-3 h-3 mr-1" }), " ", t('containers.transferPage.addDestination')] })] }), form.destinations.map((d, idx) => (_jsx(DestinationBlock, { dest: d, idx: idx, total: form.destinations.length, originsVolume: originsVolume, productDensity: productDensity, onUpdate: updateDest, onRemove: removeDestination }, idx)))] })] }), _jsxs("div", { className: "flex justify-end gap-2 mt-5 pt-4 border-t border-border", children: [_jsx(Button, { variant: "outline", onClick: closeForm, disabled: saving, children: t('buttons.cancel') }), _jsx(Button, { onClick: save, disabled: saving, style: { background: '#1B5E9C', color: 'white' }, children: saving ? (_jsxs(_Fragment, { children: [_jsx(Loader2, { className: "w-4 h-4 mr-2 animate-spin" }), t(isEditing ? 'containers.transferPage.saving' : 'containers.transferPage.registering')] })) : (t(isEditing ? 'containers.transferPage.save' : 'containers.transferPage.register')) })] })] }) }), viewTransfer && (_jsx(TransferViewDialog, { transfer: viewTransfer, density: getLatestRecipeForProduct(recipes, viewTransfer.product)?.density || 0, recipeCode: getLatestRecipeForProduct(recipes, viewTransfer.product)?.code || '', containers: allContainers, onClose: () => setViewTransfer(null) })), _jsx(ConfirmDialog, { open: !!deleteTarget, onOpenChange: (v) => !v && setDeleteTarget(null), title: t('containers.transferPage.deleteConfirm.title'), message: t('containers.transferPage.deleteConfirm.message', {
                    number: deleteTarget?.transfer_number || '',
                }), confirmLabel: t('buttons.delete'), confirmColor: "#DC2626", onConfirm: confirmDelete })] }));
}
