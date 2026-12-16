import { describe, it, expect } from "vitest";
import { horariosPorFrequencia, dosesPorDia, remedioNoDia } from "../medicationTimes";

describe("horariosPorFrequencia", () => {
  it("1x ao dia: só o primeiro horário", () => {
    expect(horariosPorFrequencia("daily", "08:00")).toEqual(["08:00"]);
  });

  it("2x ao dia: de 12 em 12 horas", () => {
    expect(horariosPorFrequencia("2x_day", "08:00")).toEqual(["08:00", "20:00"]);
  });

  it("3x ao dia: de 8 em 8 horas", () => {
    expect(horariosPorFrequencia("3x_day", "07:00")).toEqual(["07:00", "15:00", "23:00"]);
  });

  it("4x ao dia: de 6 em 6 horas", () => {
    expect(horariosPorFrequencia("4x_day", "06:00")).toEqual(["06:00", "12:00", "18:00", "00:00"]);
  });

  it("passa da meia-noite sem errar a hora", () => {
    expect(horariosPorFrequencia("2x_day", "22:30")).toEqual(["22:30", "10:30"]);
  });

  it("frequência sem número fixo devolve só o primeiro horário", () => {
    expect(horariosPorFrequencia("weekly", "09:15")).toEqual(["09:15"]);
    expect(dosesPorDia("as_needed")).toBeNull();
  });

  it("horário inválido não quebra: devolve como veio", () => {
    expect(horariosPorFrequencia("3x_day", "")).toEqual([""]);
  });
});

describe("remedioNoDia (mesma regra do servidor)", () => {
  const dia = (iso: string) => {
    const [a, m, d] = iso.split("-").map(Number);
    return new Date(a, m - 1, d);
  };

  it("diário e 2x/3x/4x ao dia: todo dia", () => {
    expect(remedioNoDia("daily", "2026-12-01", dia("2026-12-16"))).toBe(true);
    expect(remedioNoDia("3x_day", "2026-12-01", dia("2026-12-16"))).toBe(true);
  });

  it("quando necessário: nunca", () => {
    expect(remedioNoDia("as_needed", "2026-12-16", dia("2026-12-16"))).toBe(false);
  });

  it("semanal: só no dia da semana do início", () => {
    expect(remedioNoDia("weekly", "2026-12-02", dia("2026-12-16"))).toBe(true);
    expect(remedioNoDia("weekly", "2026-12-02", dia("2026-12-17"))).toBe(false);
  });

  it("mensal: mesmo dia do mês; 31 vira o último dia em fevereiro", () => {
    expect(remedioNoDia("monthly", "2026-11-16", dia("2026-12-16"))).toBe(true);
    expect(remedioNoDia("monthly", "2027-01-31", dia("2027-02-28"))).toBe(true);
    expect(remedioNoDia("monthly", "2027-01-31", dia("2027-02-27"))).toBe(false);
  });

  it("aceita data de início com hora (timestamp)", () => {
    expect(remedioNoDia("weekly", "2026-12-02T00:00:00+00:00", dia("2026-12-09"))).toBe(true);
  });
});
