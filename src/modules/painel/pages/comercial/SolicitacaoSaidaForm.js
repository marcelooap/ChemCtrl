import { jsx as _jsx, jsxs as _jsxs, Fragment as _Fragment } from "react/jsx-runtime";
import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import SaidaForm from '@transbordo/pages/SaidaForm';
import AgendamentoPosSaidaModal from '@painel/components/comercial/AgendamentoPosSaidaModal';
import { MODULO_SAIDA_PAINEL } from '@transbordo/lib/saidaOrigem';
import { isSaidaExpedida, listSaidaIdsExpedidas } from '@transbordo/lib/saidaExpedicao';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, } from '@shared/components/ui/alert-dialog';
const BASE_PATH = '/painel/comercial/solicitacoes-saida';
/** Formulário nova/editar solicitação de saída (Painel Comercial). */
export default function SolicitacaoSaidaForm() {
    const { id } = useParams();
    const navigate = useNavigate();
    const [confirmAgendarSaida, setConfirmAgendarSaida] = useState(null);
    const [saidaParaAgendar, setSaidaParaAgendar] = useState(null);
    const [skipBusy, setSkipBusy] = useState(false);
    // Verifica expedição em paralelo com o carregamento do formulário —
    // não bloqueia a abertura da tela.
    useEffect(() => {
        if (!id)
            return undefined;
        let cancelled = false;
        (async () => {
            try {
                const expedidasIds = await listSaidaIdsExpedidas();
                if (cancelled)
                    return;
                if (isSaidaExpedida(id, expedidasIds)) {
                    navigate(BASE_PATH, { replace: true });
                }
            }
            catch (err) {
                console.error('[Painel] Falha ao verificar expedição da saída:', err);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [id, navigate]);
    const handleCreateSuccess = (saida) => {
        if (!saida?.id)
            return;
        setConfirmAgendarSaida(saida);
    };
    const handleAgendarAgora = () => {
        if (!confirmAgendarSaida)
            return;
        setSaidaParaAgendar(confirmAgendarSaida);
        setConfirmAgendarSaida(null);
    };
    const handleAdiarAgendamento = () => {
        if (!confirmAgendarSaida?.id || skipBusy)
            return;
        setSkipBusy(true);
        setConfirmAgendarSaida(null);
        setSkipBusy(false);
        // Sem agendamento: data_programada permanece vazia → listas mostram "Aguardando".
        navigate(BASE_PATH);
    };
    return (_jsxs(_Fragment, { children: [_jsx(SaidaForm, { basePath: BASE_PATH, enableMultiOrigem: true, moduloOrigem: MODULO_SAIDA_PAINEL, onCreateSuccess: handleCreateSuccess, enableAgendamentoEdit: !!id }), _jsx(AlertDialog, { open: !!confirmAgendarSaida, onOpenChange: (open) => {
                    // Escolha obrigatória: só fecha via Sim/Não.
                    if (!open)
                        return;
                }, children: _jsxs(AlertDialogContent, { onEscapeKeyDown: (e) => e.preventDefault(), onPointerDownOutside: (e) => e.preventDefault(), onInteractOutside: (e) => e.preventDefault(), children: [_jsxs(AlertDialogHeader, { children: [_jsx(AlertDialogTitle, { children: "Deseja realizar o agendamento agora?" }), _jsxs(AlertDialogDescription, { children: ["A solicita\u00E7\u00E3o ", confirmAgendarSaida?.codigo || '', " j\u00E1 foi registrada. Voc\u00EA pode agendar o carregamento agora ou deixar como pendente."] })] }), _jsxs(AlertDialogFooter, { children: [_jsx(AlertDialogCancel, { disabled: skipBusy, onClick: (e) => {
                                        e.preventDefault();
                                        handleAdiarAgendamento();
                                    }, children: "N\u00E3o" }), _jsx(AlertDialogAction, { disabled: skipBusy, onClick: (e) => {
                                        e.preventDefault();
                                        handleAgendarAgora();
                                    }, children: "Sim" })] })] }) }), _jsx(AgendamentoPosSaidaModal, { open: !!saidaParaAgendar, saida: saidaParaAgendar, onScheduled: () => navigate(BASE_PATH) })] }));
}
