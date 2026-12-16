import { useState, useEffect } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Pill } from "lucide-react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { medicationSchema } from "@/lib/validations/medications";
import { useSuggestions } from "@/hooks/useSuggestions";
import { z } from "zod";
import { toast } from "sonner";
import { MedicationScheduleFields } from "@/components/medications/MedicationScheduleFields";

interface Medication {
  id: string;
  name: string;
  dosage?: string;
  frequency: string;
  start_date: string;
  end_date?: string;
  times: string[];
  notes?: string;
  active: boolean;
}

interface MedicationEditSuggestionDialogProps {
  patientId: string;
  medication: Medication | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function MedicationEditSuggestionDialog({
  patientId,
  medication,
  open,
  onOpenChange,
}: MedicationEditSuggestionDialogProps) {
  const [times, setTimes] = useState<string[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const { createSuggestion } = useSuggestions();

  const {
    register,
    handleSubmit,
    formState: { errors },
    reset,
    setValue,
    watch,
  } = useForm<z.infer<typeof medicationSchema>>({
    resolver: zodResolver(medicationSchema),
    defaultValues: {
      name: "",
      dosage: "",
      frequency: "daily",
      start_date: new Date().toISOString().split("T")[0],
      end_date: "",
      notes: "",
      active: true,
    },
  });

  // Pre-populate form when medication changes
  useEffect(() => {
    if (medication && open) {
      reset({
        name: medication.name,
        dosage: medication.dosage || "",
        frequency: medication.frequency,
        start_date: medication.start_date,
        end_date: medication.end_date || "",
        notes: medication.notes || "",
        active: medication.active,
      });
      setTimes(medication.times || []);
    } else if (!open) {
      reset();
      setTimes([]);
    }
  }, [medication, open, reset]);

  // Sync times with form for validation
  useEffect(() => {
    setValue('times', times, { shouldValidate: true });
  }, [times, setValue]);




  const onSubmit = async (data: z.infer<typeof medicationSchema>) => {
    if (!medication) return;
    
    if (times.length === 0) {
      toast.error("Adicione pelo menos um horário para o medicamento");
      return;
    }

    setIsLoading(true);
    try {
      await createSuggestion({
        patientId,
        type: "medication_update",
        suggestionData: {
          name: data.name,
          dosage: data.dosage,
          frequency: data.frequency,
          start_date: data.start_date,
          end_date: data.end_date || null,
          times,
          notes: data.notes,
          active: data.active,
        },
        targetMedicationId: medication.id,
      });

      toast.success("Sugestão de edição enviada com sucesso!");
      onOpenChange(false);
      reset();
      setTimes([]);
    } catch (error) {
      console.error("Error creating suggestion:", error);
      toast.error("Erro ao enviar sugestão. Tente novamente.");
    } finally {
      setIsLoading(false);
    }
  };

  if (!medication) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-senior-xl">
            <Pill className="w-6 h-6 text-secondary" />
            Sugerir Edição de Medicamento
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">
          <div className="space-y-4">
            <div>
              <Label htmlFor="name" className="text-senior-base">
                Nome do Medicamento *
              </Label>
              <Input
                id="name"
                {...register("name")}
                placeholder="Ex: Losartana"
                className="text-senior-base h-12"
              />
              {errors.name && (
                <p className="text-destructive text-senior-sm mt-1">{errors.name.message}</p>
              )}
            </div>

            <div>
              <Label htmlFor="dosage" className="text-senior-base">
                Dosagem
              </Label>
              <Input
                id="dosage"
                {...register("dosage")}
                placeholder="Ex: 50mg"
                className="text-senior-base h-12"
              />
              {errors.dosage && (
                <p className="text-destructive text-senior-sm mt-1">{errors.dosage.message}</p>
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
              }} senior
            />

            <div>
              <Label htmlFor="notes" className="text-senior-base">
                Observações
              </Label>
              <Textarea
                id="notes"
                {...register("notes")}
                placeholder="Ex: Tomar com água, após as refeições"
                className="text-senior-base min-h-24"
              />
            </div>
          </div>

          <div className="flex gap-4 pt-4 border-t">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="flex-1 h-12 text-senior-base"
              disabled={isLoading}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              className="flex-1 h-12 text-senior-base gap-2"
              disabled={isLoading}
            >
              <Pill className="w-4 h-4" />
              {isLoading ? "Enviando..." : "Enviar Sugestão"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
