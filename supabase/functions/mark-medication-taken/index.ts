import {
  corsHeaders,
  getCallerUser,
  jsonResponse,
  serviceClient,
  verifyMedicationAction,
} from '../_shared/auth.ts';
import { notificarAnjos } from '../_shared/notifyGuardians.ts';

/**
 * Registra uma dose como tomada.
 *
 * A identidade do usuário NUNCA vem do corpo da requisição sem prova:
 * - com sessão aberta, o usuário vem do JWT (header Authorization);
 * - pelo botão "Tomei" da notificação, o corpo traz um `action_token`
 *   assinado pelo servidor para aquele usuário, remédio e horário.
 */
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabase = serviceClient();
    const body = await req.json().catch(() => ({}));
    const { medication_id, scheduled_time, user_id, action_token } = body ?? {};

    if (typeof medication_id !== 'string' || typeof scheduled_time !== 'string') {
      return jsonResponse({ error: 'Campos obrigatórios: medication_id, scheduled_time' }, 400);
    }
    if (Number.isNaN(Date.parse(scheduled_time))) {
      return jsonResponse({ error: 'scheduled_time inválido' }, 400);
    }

    let userId: string | null = null;
    const caller = await getCallerUser(req, supabase);
    if (caller) {
      userId = caller.id;
    } else if (
      typeof user_id === 'string' &&
      (await verifyMedicationAction(
        supabase,
        { userId: user_id, medicationId: medication_id, scheduledTime: scheduled_time },
        action_token,
      ))
    ) {
      userId = user_id;
    }

    if (!userId) {
      return jsonResponse({ error: 'Não autorizado' }, 401);
    }

    const { data: medication, error: medError } = await supabase
      .from('medications')
      .select('id, name, user_id')
      .eq('id', medication_id)
      .eq('user_id', userId)
      .maybeSingle();

    if (medError || !medication) {
      return jsonResponse({ error: 'Medicamento não encontrado' }, 404);
    }

    const { data: log, error: insertError } = await supabase
      .from('medication_logs')
      .insert({
        user_id: userId,
        medication_id,
        scheduled_time,
        taken_at: new Date().toISOString(),
        status: 'taken',
        notes: 'Marcado via notificação push',
      })
      .select()
      .single();

    if (insertError) {
      // Dose já registrada para este horário (índice único): não é erro para o usuário.
      if (insertError.code === '23505') {
        return jsonResponse({ success: true, message: 'Esta dose já estava registrada.' });
      }
      console.error('[mark-medication-taken] Erro ao inserir log:', insertError);
      return jsonResponse({ error: 'Não foi possível registrar a dose' }, 500);
    }

    try {
      await notificarAnjos(supabase, userId, 'medication_taken', {
        medicationName: medication.name,
        time: new Date().toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' }),
      });
    } catch (notifyError) {
      console.warn('[mark-medication-taken] Falha ao avisar anjos (não crítico):', notifyError);
    }

    return jsonResponse({
      success: true,
      log,
      message: `Medicação "${medication.name}" registrada com sucesso!`,
    });
  } catch (error) {
    console.error('[mark-medication-taken] Erro inesperado:', error);
    return jsonResponse({ error: 'Erro inesperado' }, 500);
  }
});
