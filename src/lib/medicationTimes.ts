/** Quantas doses por dia cada frequência tem, quando o número é fixo. */
const DOSES_POR_DIA: Record<string, number> = {
  daily: 1,
  "2x_day": 2,
  "3x_day": 3,
  "4x_day": 4,
};

const MINUTOS_NO_DIA = 24 * 60;

function paraMinutos(horario: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(horario.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

function paraHorario(minutos: number): string {
  const total = ((minutos % MINUTOS_NO_DIA) + MINUTOS_NO_DIA) % MINUTOS_NO_DIA;
  const h = String(Math.floor(total / 60)).padStart(2, "0");
  const m = String(total % 60).padStart(2, "0");
  return `${h}:${m}`;
}

/** Número de doses por dia da frequência, ou null quando não é fixo (semanal, se necessário…). */
export function dosesPorDia(frequencia: string): number | null {
  return DOSES_POR_DIA[frequencia] ?? null;
}

/**
 * Horários do dia a partir do primeiro, distribuídos igualmente em 24 horas.
 * Ex.: 3x ao dia começando às 07:00 → 07:00, 15:00, 23:00.
 * Para frequências sem número fixo, devolve só o primeiro horário.
 */
export function horariosPorFrequencia(frequencia: string, primeiro: string): string[] {
  const inicio = paraMinutos(primeiro);
  if (inicio === null) return [primeiro];
  const doses = dosesPorDia(frequencia) ?? 1;
  const intervalo = MINUTOS_NO_DIA / doses;
  return Array.from({ length: doses }, (_, i) => paraHorario(inicio + Math.round(i * intervalo)));
}
