import { invalidate } from '@industrializacao/lib/queryCache';

/** Registro direto do banco, ignorando o cache de leitura. Use antes de gravar sobre ele. */
export async function lerAtual(entities, entityName, id) {
  invalidate(entityName);
  return entities[entityName].get(id);
}

/** Mesmo conteúdo de MP, independente de vir como array ou texto JSON. */
export function mesmasMateriasPrimas(a, b) {
  const lista = (raw) => {
    let list = raw;
    if (typeof raw === 'string') {
      try {
        list = JSON.parse(raw);
      } catch {
        list = [];
      }
    }
    return (Array.isArray(list) ? list : [])
      .map((mp) => `${mp?.stock_id || ''}|${mp?.mp_code || ''}|${Number(mp?.qty_fiscal) || 0}`)
      .sort()
      .join(';');
  };
  return lista(a) === lista(b);
}
