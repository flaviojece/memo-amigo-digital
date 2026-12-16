import { useEffect, useState } from "react";
import type { UseFormRegisterReturn } from "react-hook-form";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { frequencyOptions } from "@/lib/frequencyTranslations";
import { dosesPorDia, horariosPorFrequencia } from "@/lib/medicationTimes";

interface MedicationScheduleFieldsProps {
  frequency: string;
  onFrequencyChange: (value: string) => void;
  times: string[];
  onTimesChange: (times: string[]) => void;
  startDate: UseFormRegisterReturn;
  /** "" quando não há término (uso contínuo). */
  endDate: string;
  onEndDateChange: (value: string) => void;
  errors: { frequency?: string; start_date?: string; end_date?: string; times?: string };
  /** Tamanho de letra da tela do paciente (maior). */
  senior?: boolean;
}

/**
 * Frequência, datas, uso contínuo e horários — o mesmo bloco nos formulários
 * do paciente e nas sugestões do anjo.
 *
 * Ao escolher "2x/3x/4x ao dia", os demais horários são calculados a partir
 * do primeiro (intervalos iguais em 24 h) e continuam editáveis.
 */
export function MedicationScheduleFields({
  frequency,
  onFrequencyChange,
  times,
  onTimesChange,
  startDate,
  endDate,
  onEndDateChange,
  errors,
  senior = false,
}: MedicationScheduleFieldsProps) {
  const label = senior ? "text-senior-base" : "text-base";
  const ajuda = senior ? "text-senior-xs" : "text-sm";
  const erro = senior ? "text-destructive text-senior-sm mt-2" : "text-destructive text-sm mt-1";
  const espaco = senior ? "mt-3" : "mt-2";

  // Uso contínuo = sem data de término. Ao carregar um remédio com término, desliga.
  const [continuo, setContinuo] = useState(!endDate);
  useEffect(() => {
    if (endDate) setContinuo(false);
  }, [endDate]);

  const automatico = (dosesPorDia(frequency) ?? 1) > 1;

  const trocarFrequencia = (valor: string) => {
    onFrequencyChange(valor);
    onTimesChange(horariosPorFrequencia(valor, times[0] || "08:00"));
  };

  const trocarHorario = (indice: number, valor: string) => {
    if (indice === 0 && automatico) {
      onTimesChange(horariosPorFrequencia(frequency, valor));
      return;
    }
    onTimesChange(times.map((t, i) => (i === indice ? valor : t)));
  };

  const trocarContinuo = (ligado: boolean) => {
    setContinuo(ligado);
    if (ligado) onEndDateChange("");
  };

  return (
    <>
      <div>
        <Label htmlFor="frequency" className={label}>Frequência *</Label>
        <Select value={frequency || undefined} onValueChange={trocarFrequencia}>
          <SelectTrigger id="frequency" className={espaco}>
            <SelectValue placeholder="Selecione a frequência" />
          </SelectTrigger>
          <SelectContent>
            {frequencyOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {errors.frequency && <p className={erro}>{errors.frequency}</p>}
      </div>

      <div>
        <Label htmlFor="start_date" className={label}>Data de Início *</Label>
        <Input id="start_date" type="date" {...startDate} className={espaco} />
        {errors.start_date && <p className={erro}>{errors.start_date}</p>}
      </div>

      <div className="rounded-lg border-2 border-border p-4 space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div>
            <Label htmlFor="uso-continuo" className={label}>Uso contínuo</Label>
            <p className={`${ajuda} text-muted-foreground mt-1`}>
              {continuo
                ? "Lembra todos os dias, até o remédio ser suspenso."
                : "Lembra até a data de término."}
            </p>
          </div>
          <Switch id="uso-continuo" checked={continuo} onCheckedChange={trocarContinuo} />
        </div>
        {!continuo && (
          <div>
            <Label htmlFor="end_date" className={label}>Data de Término</Label>
            <Input
              id="end_date"
              type="date"
              value={endDate}
              onChange={(e) => onEndDateChange(e.target.value)}
              className={espaco}
            />
            {errors.end_date && <p className={erro}>{errors.end_date}</p>}
          </div>
        )}
      </div>

      <div>
        <div className="flex flex-col gap-2 mb-2 min-[430px]:flex-row min-[430px]:items-center min-[430px]:justify-between">
          <Label className={label}>Horários *</Label>
          <Button
            type="button"
            onClick={() => onTimesChange([...times, "12:00"])}
            variant="outline"
            className="w-full min-[430px]:w-auto"
          >
            <Plus className="w-4 h-4 mr-1" />
            Adicionar Horário
          </Button>
        </div>
        {automatico && (
          <p className={`${ajuda} text-muted-foreground mb-2`}>
            Escolha o primeiro horário: os outros são calculados sozinhos. Você pode ajustar qualquer um.
          </p>
        )}
        <div className="space-y-2">
          {times.map((time, index) => (
            <div key={index} className="flex gap-2">
              <Input
                type="time"
                aria-label={`Horário ${index + 1}`}
                value={time}
                onChange={(e) => trocarHorario(index, e.target.value)}
                className={senior ? "text-senior-base" : "text-base"}
              />
              {times.length > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label={`Remover horário ${index + 1}`}
                  onClick={() => onTimesChange(times.filter((_, i) => i !== index))}
                >
                  <X className="w-4 h-4" />
                </Button>
              )}
            </div>
          ))}
        </div>
        {errors.times && <p className={erro}>{errors.times}</p>}
      </div>
    </>
  );
}
