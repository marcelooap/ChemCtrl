import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { base44 } from '@industrializacao/api/base44Client';
import { useRealtimeEntity } from '@industrializacao/hooks/useRealtimeEntity';
import { useQualityResults } from '@industrializacao/hooks/useQualityResults';
import { useQualityTests } from '@industrializacao/hooks/useQualityTests';
import { Search, FileCheck } from 'lucide-react';
import { Input } from '@shared/components/ui/input';
import { Button } from '@shared/components/ui/button';
import ProductionCard from '@industrializacao/components/ProductionCard';
import QualityAnalysisDialog from '@industrializacao/components/qualidade/QualityAnalysisDialog';
import { LIST_PROJECTIONS } from '@shared/lib/pagination';
import { useDebouncedValue } from '@shared/hooks/useDebouncedValue';
export default function ProducoesCQ() {
    const { t } = useTranslation();
    const { data: allProds, loading: prodsLoading } = useRealtimeEntity('Production', () => base44.entities.Production.list('-created_date', 500, {
        select: LIST_PROJECTIONS.Production,
    }));
    const { data: tests } = useQualityTests();
    const { data: results, loading: resultsLoading, reload: load } = useQualityResults();
    const [search, setSearch] = useState('');
    const debouncedSearch = useDebouncedValue(search, 250);
    const [showAnalysis, setShowAnalysis] = useState(false);
    const [selectedProd, setSelectedProd] = useState(null);
    const [searchParams, setSearchParams] = useSearchParams();
    // Aguarda Production + QualityResult: sem results, bypass_qc Finalizado/Envase
    // aparecia como pendente e sumia após o load (flash/flicker).
    const loading = prodsLoading || resultsLoading;
    const analyzedIds = useMemo(() => new Set(results.map((res) => res.production_id)), [results]);
    const productions = useMemo(() => {
        return allProds.filter((p) => p.status === 'Qualidade' ||
            (p.bypass_qc && ['Envase', 'Finalizado'].includes(p.status) && !analyzedIds.has(p.id)));
    }, [allProds, analyzedIds]);
    const testsByProduct = useMemo(() => {
        const map = new Map();
        for (const item of tests) {
            if (item?.product && !map.has(item.product))
                map.set(item.product, item);
        }
        return map;
    }, [tests]);
    const resultsByProductionId = useMemo(() => {
        const map = new Map();
        for (const r of results) {
            if (r?.production_id)
                map.set(r.production_id, r);
        }
        return map;
    }, [results]);
    const openAnalysis = useCallback((prod) => {
        setSelectedProd(prod);
        setShowAnalysis(true);
    }, []);
    useEffect(() => {
        const prodId = searchParams.get('prod');
        if (prodId && !loading && !showAnalysis) {
            const prod = productions.find((p) => p.id === prodId);
            if (prod) {
                openAnalysis(prod);
                searchParams.delete('prod');
                setSearchParams(searchParams, { replace: true });
            }
        }
    }, [searchParams, loading, productions, showAnalysis, openAnalysis, setSearchParams]);
    const selectedTest = selectedProd ? (testsByProduct.get(selectedProd.product) || null) : null;
    const selectedResult = selectedProd ? (resultsByProductionId.get(selectedProd.id) || null) : null;
    const filtered = useMemo(() => {
        const q = debouncedSearch.toLowerCase().trim();
        if (!q)
            return productions;
        return productions.filter((p) => [p.op_number, p.product, p.client].some((v) => (v || '').toLowerCase().includes(q)));
    }, [productions, debouncedSearch]);
    return (_jsxs("div", { children: [_jsxs("div", { className: "flex items-center justify-between mb-6", children: [_jsxs("div", { children: [_jsx("h1", { className: "text-2xl font-bold", children: t('quality.producoesCq.title') }), _jsx("p", { className: "text-sm text-muted-foreground", children: t('quality.producoesCq.subtitle', { count: productions.length }) })] }), _jsxs("div", { className: "relative w-64", children: [_jsx(Search, { className: "absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" }), _jsx(Input, { placeholder: t('common.searchPlaceholder'), value: search, onChange: (e) => setSearch(e.target.value), className: "pl-9" })] })] }), loading ? (_jsx("div", { className: "flex items-center justify-center h-32", children: _jsx("div", { className: "w-6 h-6 border-2 border-border border-t-[#2575D1] rounded-full animate-spin" }) })) : (_jsx("div", { className: "grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4", children: filtered.map((prod) => (_jsx(ProductionCard, { prod: prod, children: _jsxs(Button, { onClick: () => openAnalysis(prod), className: "w-full text-white", style: { background: '#1e40af' }, children: [_jsx(FileCheck, { className: "w-3.5 h-3.5 mr-1.5" }), " ", t('quality.producoesCq.analyze')] }) }, prod.id))) })), filtered.length === 0 && !loading && (_jsx("div", { className: "text-center py-16 text-muted-foreground", children: _jsx("p", { className: "text-lg font-medium mb-1", children: t('quality.producoesCq.empty') }) })), _jsx(QualityAnalysisDialog, { open: showAnalysis, onOpenChange: setShowAnalysis, production: selectedProd, qualityTest: selectedTest, existingResult: selectedResult, onSaved: load })] }));
}
