/**
 * Utilitários para horários de operação no formato 24h (HH:MM)
 * e cálculo de duração (hr_final - hr_inicia).
 */

const TIME_HHMM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Formata entrada digitada pelo usuário para HH:MM (somente hora e minuto, 24h).
 */
export function formatTimeHHMMInput(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 4);
  if (digits.length <= 2) return digits;
  return `${digits.slice(0, 2)}:${digits.slice(2)}`;
}

/**
 * Valida se o texto está no formato 24h HH:MM (00:00 até 23:59).
 */
export function isValidTimeHHMM(value) {
  return TIME_HHMM_RE.test(String(value || '').trim());
}

/**
 * Converte HH:MM válido em minutos desde 00:00. Retorna null se inválido.
 */
export function parseTimeHHMMToMinutes(value) {
  const m = TIME_HHMM_RE.exec(String(value || '').trim());
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * Calcula o tempo da operação (hrFinal - hrInicia).
 * Suporta virada de turno (ex.: 23:30 → 00:30 = 1h).
 */
export function computeOperationDuration(hrInicia, hrFinal) {
  const start = parseTimeHHMMToMinutes(hrInicia);
  const end = parseTimeHHMMToMinutes(hrFinal);
  if (start === null || end === null) {
    return { valid: false, minutes: null, label: '' };
  }
  const diff = end >= start ? end - start : end + 24 * 60 - start;
  const hours = Math.floor(diff / 60);
  const mins = diff % 60;
  let label = '';
  if (hours > 0 && mins > 0) {
    label = `${hours}h ${String(mins).padStart(2, '0')}min`;
  } else if (hours > 0) {
    label = `${hours}h`;
  } else {
    label = `${mins}min`;
  }
  return { valid: true, minutes: diff, label };
}
