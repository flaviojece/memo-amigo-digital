import { describe, it, expect } from "vitest";
import { useState } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { MedicationScheduleFields } from "../MedicationScheduleFields";

function Formulario({ frequencia = "2x_day", termino = "" }: { frequencia?: string; termino?: string }) {
  const [times, setTimes] = useState<string[]>(["08:00", "20:00"]);
  const [endDate, setEndDate] = useState(termino);
  return (
    <>
      <MedicationScheduleFields
        frequency={frequencia}
        onFrequencyChange={() => undefined}
        times={times}
        onTimesChange={setTimes}
        startDate={{ name: "start_date", onChange: async () => undefined, onBlur: async () => undefined, ref: () => undefined }}
        endDate={endDate}
        onEndDateChange={setEndDate}
        errors={{}}
      />
      <output data-testid="termino">{endDate}</output>
    </>
  );
}

const horario = (n: number) => screen.getByLabelText(`Horário ${n}`) as HTMLInputElement;

describe("MedicationScheduleFields", () => {
  it("2x ao dia: mudar o primeiro horário recalcula o segundo (12 h depois)", () => {
    render(<Formulario />);
    fireEvent.change(horario(1), { target: { value: "07:30" } });
    expect(horario(1).value).toBe("07:30");
    expect(horario(2).value).toBe("19:30");
  });

  it("o segundo horário pode ser ajustado à mão", () => {
    render(<Formulario />);
    fireEvent.change(horario(2), { target: { value: "21:00" } });
    expect(horario(1).value).toBe("08:00");
    expect(horario(2).value).toBe("21:00");
  });

  it("uso contínuo vem ligado quando não há término e esconde a data", () => {
    render(<Formulario />);
    expect(screen.getByRole("switch", { name: "Uso contínuo" })).toHaveAttribute("aria-checked", "true");
    expect(screen.queryByLabelText("Data de Término")).toBeNull();
  });

  it("ligar uso contínuo apaga a data de término", () => {
    render(<Formulario termino="2027-01-31" />);
    const chave = screen.getByRole("switch", { name: "Uso contínuo" });
    expect(chave).toHaveAttribute("aria-checked", "false");
    expect(screen.getByLabelText("Data de Término")).toBeInTheDocument();
    fireEvent.click(chave);
    expect(screen.getByTestId("termino").textContent).toBe("");
    expect(screen.queryByLabelText("Data de Término")).toBeNull();
  });
});
