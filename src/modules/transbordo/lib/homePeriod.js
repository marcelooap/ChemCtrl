/** Períodos usados pelos indicadores de transbordo da Home. */

export const toDateKey = (d) => {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
};

/** Semana operacional: Segunda a Sábado (domingo cai na semana que termina no sábado anterior). */
export const getWeekRangeMonSat = (ref = new Date()) => {
  const d = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate());
  const day = d.getDay(); // 0=Dom ... 6=Sáb
  const daysSinceMonday = day === 0 ? 6 : day - 1;
  const monday = new Date(d);
  monday.setDate(d.getDate() - daysSinceMonday);
  const saturday = new Date(monday);
  saturday.setDate(monday.getDate() + 5);
  return { monday, saturday };
};

/** Âncora da meta mensal: outubro do ano corrente se já estamos em out–dez; senão out do ano anterior. */
export const getVolumeGoalAnchorYear = (ref = new Date()) =>
  ref.getMonth() >= 9 ? ref.getFullYear() : ref.getFullYear() - 1;

/**
 * Data mais antiga lida pelos indicadores de transbordo da Home (meta desde
 * outubro, mês, semana operacional e dia). A semana pode começar no mês anterior.
 * @returns {string} YYYY-MM-DD
 */
export const getHomeTransbordosStartKey = (ref = new Date()) => {
  const goalStart = `${getVolumeGoalAnchorYear(ref)}-10-01`;
  const weekStart = toDateKey(getWeekRangeMonSat(ref).monday);
  return weekStart < goalStart ? weekStart : goalStart;
};
