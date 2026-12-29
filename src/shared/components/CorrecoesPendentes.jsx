import React, { useState } from 'react';
import { Button } from '@shared/components/ui/button';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@shared/components/ui/alert-dialog';
import { useToast } from '@shared/components/ui/use-toast';

const TABELAS = {
  vasilhames: 'Vasilhame',
  Container: 'Vasilhame',
  ContainerOrigin: 'Composição do vasilhame',
  transbordos: 'Transbordo',
  estoque: 'Estoque',
  entradas: 'Entrada',
  saidas: 'Saída',
  filtracoes: 'Filtração',
  materialReservas: 'Reserva',
  Production: 'OP',
};
const ACOES = { criar: 'Criar', alterar: 'Alterar', excluir: 'Excluir' };

const mostrar = (v) => {
  if (v == null || v === '') return 'vazio';
  if (Array.isArray(v)) {
    const itens = v.slice(0, 4).map((i) => {
      const nome = i?.lote || i?.placa || i?.vasilhame_placa || i?.container_number || 'item';
      const qtd = i?.quantidade_l ?? i?.volume_total ?? i?.volume_solicitado ?? i?.volume;
      return qtd == null ? nome : `${nome} (${qtd})`;
    });
    return `${itens.join(', ') || 'sem itens'}${v.length > 4 ? '…' : ''}`;
  }
  if (typeof v === 'object') return 'dados internos';
  return String(v);
};

/**
 * Reparos de dados encontrados pela tela. Nada é gravado até a confirmação.
 * `onAplicar` devolve `{ feitas, falhas }` com o que o banco confirmou.
 */
export default function CorrecoesPendentes({ pendentes = [], onAplicar, disabled = false }) {
  const { toast } = useToast();
  const [aberto, setAberto] = useState(false);
  const [aplicando, setAplicando] = useState(false);

  if (!pendentes.length && !aberto) return null;

  const aplicar = async () => {
    setAplicando(true);
    try {
      const { feitas = 0, falhas = [] } = (await onAplicar()) || {};
      toast(
        falhas.length
          ? {
              title: `${falhas.length} correção(ões) falharam e ${feitas} foram gravadas`,
              description: falhas.slice(0, 3).join(' · '),
              variant: 'destructive',
            }
          : { title: `${feitas} correção(ões) gravadas` }
      );
      setAberto(false);
    } catch (err) {
      toast({
        title: 'Não foi possível concluir as correções',
        description: err?.message || String(err),
        variant: 'destructive',
      });
    } finally {
      setAplicando(false);
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        disabled={disabled}
        onClick={() => setAberto(true)}
        className="gap-2 border-amber-500 text-amber-700 dark:text-amber-300"
      >
        Correções pendentes ({pendentes.length})
      </Button>
      <AlertDialog open={aberto} onOpenChange={(v) => !aplicando && setAberto(v)}>
        <AlertDialogContent className="max-w-2xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Correções pendentes ({pendentes.length})</AlertDialogTitle>
            <AlertDialogDescription>
              O sistema encontrou registros divergentes. Nada foi gravado. Confira a lista antes de
              confirmar; registros alterados nesse intervalo são recalculados na hora de gravar.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-[50vh] space-y-2 overflow-y-auto text-sm">
            {pendentes.map((p) => (
              <li key={`${p.tabela}|${p.id}`} className="rounded-md border p-2">
                <span className="font-medium">
                  {ACOES[p.acao]} · {TABELAS[p.tabela] || p.tabela} {p.rotulo}
                </span>
                {p.campos.map((c) => {
                  const antes = mostrar(c.antes);
                  const depois = mostrar(c.depois);
                  return (
                    <div key={c.campo} className="break-words text-muted-foreground">
                      {c.campo}: {antes === depois ? 'detalhes internos ajustados' : `${antes} → ${depois}`}
                    </div>
                  );
                })}
              </li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={aplicando}>Cancelar</AlertDialogCancel>
            <Button type="button" onClick={aplicar} disabled={aplicando || !pendentes.length}>
              {aplicando ? 'Gravando…' : 'Gravar correções'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
