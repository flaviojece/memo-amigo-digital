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

/**
 * Se o remédio tem dose neste dia — mesma regra do servidor (remedio_no_dia):
 * "quando necessário" nunca; semanal no dia da semana do início; mensal no
 * dia do mês do início (31 vira o último dia em meses curtos); o resto, todo dia.
 */
export function remedioNoDia(frequencia: string, inicio: string, dia: Date): boolean {
  if (frequencia === "as_needed") return false;
  const [a, m, d] = inicio.slice(0, 10).split("-").map(Number);
  if (!a || !m || !d) return true;
  const comeco = new Date(a, m - 1, d);
  if (frequencia === "weekly") return comeco.getDay() === dia.getDay();
  if (frequencia === "monthly") {
    const ultimoDoMes = new Date(dia.getFullYear(), dia.getMonth() + 1, 0).getDate();
    return dia.getDate() === Math.min(d, ultimoDoMes);
  }
  return true;
}
