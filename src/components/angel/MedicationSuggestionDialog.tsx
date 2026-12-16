import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { medicationSchema, MedicationFormData } from "@/lib/validations/medications";
import { useSuggestions } from "@/hooks/useSuggestions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { MedicationScheduleFields } from "@/components/medications/MedicationScheduleFields";

interface MedicationSuggestionDialogProps {
  patientId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function MedicationSuggestionDialog({ patientId, open, onOpenChange }: MedicationSuggestionDialogProps) {
  const { createSuggestion } = useSuggestions();
  const [isLoading, setIsLoading] = useState(false);
  const [times, setTimes] = useState<string[]>(["08:00"]);

  const { register, handleSubmit, formState: { errors }, reset, setValue, watch } = useForm<MedicationFormData>({
    resolver: zodResolver(medicationSchema),
    defaultValues: {
      frequency: "daily",
      start_date: new Date().toISOString().slice(0, 10),
      end_date: "",
      times: ["08:00"],
      active: true
    }
  });

  // Mantém os horários no formulário para a validação
  useEffect(() => {
    setValue("times", times, { shouldValidate: false });
  }, [times, setValue]);

  const onSubmit = async (data: MedicationFormData) => {
    setIsLoading(true);

    const success = await createSuggestion({
      patientId,
      type: 'medication_create',
      suggestionData: {
        name: data.name,
        dosage: data.dosage,
        frequency: data.frequency,
        start_date: data.start_date,
        end_date: data.end_date || null,
        times: times,
        notes: data.notes,
      },
    });

    setIsLoading(false);

    if (success) {
      reset();
      setTimes(["08:00"]);
      onOpenChange(false);
    }
  };




  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-2xl">Sugerir Novo Medicamento</DialogTitle>
          <DialogDescription>
            Preencha os dados do medicamento que deseja sugerir ao paciente.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
          <div>
            <Label htmlFor="name" className="text-base">Nome do Medicamento *</Label>
            <Input
              id="name"
              {...register("name")}
              placeholder="Ex: Losartana"
              className="text-base mt-2"
            />
            {errors.name && (
              <p className="text-destructive text-sm mt-1">{errors.name.message}</p>
            )}
          </div>

          <div>
            <Label htmlFor="dosage" className="text-base">Dosagem</Label>
            <Input
              id="dosage"
              {...register("dosage")}
              placeholder="Ex: 50mg"
              className="text-base mt-2"
            />
            {errors.dosage && (
              <p className="text-destructive text-sm mt-1">{errors.dosage.message}</p>
            )}
          </div>

          <MedicationScheduleFields
            frequency={watch("frequency") ?? ""}
            onFrequencyChange={(v) => setValue("frequency", v, { shouldValidate: true })}
            times={times}
            onTimesChange={setTimes}
            startDate={register("start_date")}
            endDate={watch("end_date") ?? ""}
            onEndDateChange={(v) => setValue("end_date", v)}
            errors={{
              frequency: errors.frequency?.message,
              start_date: errors.start_date?.message,
              end_date: errors.end_date?.message,
              times: errors.times?.message,
            }}
          />

          <div>
            <Label htmlFor="notes" className="text-base">Observações</Label>
            <Textarea
              id="notes"
              {...register("notes")}
              placeholder="Ex: Tomar com água, após refeição..."
              className="text-base mt-2 min-h-[100px]"
            />
            {errors.notes && (
              <p className="text-destructive text-sm mt-1">{errors.notes.message}</p>
            )}
          </div>

          <div className="flex flex-col-reverse gap-3 pt-4 min-[430px]:flex-row">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="flex-1 text-base"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              disabled={isLoading}
              className="flex-1 text-base"
            >
              {isLoading ? "Enviando..." : "Enviar Sugestão"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
