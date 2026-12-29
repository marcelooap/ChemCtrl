/** Ajusta as fatias proporcionalmente para somarem `destVol`. */
export const scaleSlicesForVolume = (slices, destVol) => {
  const slicesTotal = (slices || []).reduce((s, x) => s + (parseFloat(x.volume) || 0), 0);
  if (slicesTotal > 0 && Math.abs(slicesTotal - destVol) > 0.001) {
    const ratio = destVol / slicesTotal;
    return slices.map((x) => {
      const vol = Math.round(((parseFloat(x.volume) || 0) * ratio) * 1000) / 1000;
      return { ...x, volume: vol, initial_volume: vol };
    });
  }
  return slices || [];
};

/**
 * Guarda em cada origem da transferência de quais OPs/lotes saiu o volume.
 * Sem isso, ao desfazer, o volume voltaria ao vasilhame sem a OP de origem.
 */
export function comFatias(origins, slicesByContainer) {
  return (origins || []).map((o) => {
    const slices = slicesByContainer[o.container_id];
    if (!slices?.length) return o;
    return {
      ...o,
      fatias: slices.map(({ production_id, op_number, lot, volume }) => ({
        production_id: production_id || null,
        op_number: op_number || null,
        lot: lot || null,
        volume,
      })),
    };
  });
}

/** Composição a devolver. Transferências antigas não têm fatias: volta só com o lote. */
export function fatiasParaDevolver(origin, volume) {
  if (Array.isArray(origin?.fatias) && origin.fatias.length > 0) {
    return scaleSlicesForVolume(origin.fatias, volume);
  }
  return [
    {
      production_id: null,
      op_number: null,
      lot: origin?.lot || null,
      volume,
      initial_volume: volume,
    },
  ];
}

/** Apaga o registro recém-criado e as expedições que nasceram com ele. */
export async function desfazerCriacaoTransfer(Transfer, created) {
  for (const id of created.expedicoesVinculadas || []) await Transfer.delete(id);
  await Transfer.delete(created.id);
}

/**
 * Confere se a transferência ainda é a que está na tela. Desfazer de novo uma
 * já excluída ou alterada devolveria o volume duas vezes.
 */
export async function conferirTransferAtual(Transfer, vista) {
  const atual = await Transfer.get(vista.id);
  const resumo = (t) => {
    const lista = (v) => (typeof v === 'string' ? JSON.parse(v || '[]') : v || []);
    return JSON.stringify([
      lista(t.origins).map((o) => [o.container_id || '', Number(o.volume_used) || 0]),
      lista(t.destinations).map((d) => [d.type || '', d.placa || '', d.barril || '', Number(d.volume) || 0]),
    ]);
  };
  if (!atual || resumo(atual) !== resumo(vista)) {
    throw new Error(
      'Esta transferência foi alterada ou excluída por outro usuário. Atualize a página. Nada foi gravado.'
    );
  }
}
