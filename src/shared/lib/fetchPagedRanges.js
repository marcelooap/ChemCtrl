/**
 * Paginação por `range` com ondas paralelas.
 *
 * O padrão anterior era sequencial (página 1 → 2 → 3 ...): uma tabela com 3.000 linhas
 * custava 6 round-trips em fila. Aqui a 1ª página continua sozinha (tabelas pequenas
 * seguem com 1 round-trip), e as seguintes saem em ondas de `wave` páginas simultâneas.
 *
 * Mantém exatamente o mesmo resultado da versão sequencial: mesma ordenação, mesmo
 * tamanho de página, mesmo `hardCap`; a primeira página curta encerra a leitura e as
 * páginas posteriores de uma onda (vazias) são descartadas.
 */

/** Páginas simultâneas por onda (respeita o limite de ~6 conexões por origem do navegador). */
export const DEFAULT_PAGE_WAVE = 3;

/**
 * @param {(from: number, size: number) => Promise<any[]>} fetchPage  deve lançar em caso de erro
 * @param {{
 *   start?: number,
 *   batchSize: number,
 *   hardCap: number,
 *   wave?: number,
 *   isAborted?: () => boolean,
 *   onAborted?: () => never,
 * }} options
 * @returns {Promise<any[]>}
 */
export async function fetchPagedRanges(fetchPage, options) {
  const { start = 0, batchSize, hardCap, wave = DEFAULT_PAGE_WAVE, isAborted, onAborted } = options;
  const all = [];

  const checkAbort = () => {
    if (isAborted?.()) onAborted?.();
  };

  checkAbort();
  const firstSize = Math.min(batchSize, hardCap);
  if (firstSize <= 0) return all;
  const firstRows = (await fetchPage(start, firstSize)) || [];
  all.push(...firstRows);
  if (firstRows.length < firstSize) return all;

  let nextFrom = start + firstSize;
  while (all.length < hardCap) {
    checkAbort();
    const plans = [];
    let planned = all.length;
    for (let i = 0; i < wave && planned < hardCap; i += 1) {
      const size = Math.min(batchSize, hardCap - planned);
      plans.push({ from: nextFrom, size });
      nextFrom += size;
      planned += size;
    }
    if (plans.length === 0) break;

    const pages = await Promise.all(plans.map((p) => fetchPage(p.from, p.size)));
    let reachedEnd = false;
    for (let i = 0; i < pages.length; i += 1) {
      const rows = pages[i] || [];
      all.push(...rows);
      if (rows.length < plans[i].size) {
        reachedEnd = true;
        break;
      }
    }
    if (reachedEnd) break;
  }

  return all;
}
