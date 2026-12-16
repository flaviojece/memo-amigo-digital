import { describe, it, expect } from "vitest";
import { horariosPorFrequencia, dosesPorDia } from "../medicationTimes";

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
