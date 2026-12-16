import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.81.1';
import { isAuthorizedCron, signMedicationAction } from '../_shared/auth.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }
  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    if (!(await isAuthorizedCron(req, supabase))) {
      return new Response(JSON.stringify({ error: 'Não autorizado' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    console.log('🔔 Processing scheduled notifications...');

    // Cria os lembretes que vencem agora (remédio 10 min antes; consulta 1 dia
    // e 1 hora antes) a partir dos cadastros atuais. Se falhar, os avisos já
    // na fila ainda saem.
    const { data: criados, error: erroLembretes } = await supabase.rpc('gerar_lembretes');
    if (erroLembretes) {
      console.error('[process-notifications] falha ao gerar lembretes:', erroLembretes.message);
    } else {
      console.log(`🗓️ Lembretes criados agora: ${criados ?? 0}`);
    }

    // Buscar notificações pendentes (até 1 minuto à frente: o cron roda a cada minuto)
    const now = new Date();
    const oneMinuteAhead = new Date(now.getTime() + 60000);

    const { data: notifications, error: fetchError } = await supabase
      .from('notification_schedules')
      .select('*')
      .eq('sent', false)
      .lte('scheduled_for', oneMinuteAhead.toISOString())
      .limit(50);

    if (fetchError) throw fetchError;

    console.log(`📬 Found ${notifications?.length || 0} pending notifications`);

    if (!notifications || notifications.length === 0) {
      return new Response(
        JSON.stringify({ processed: 0, message: 'No pending notifications' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    let processed = 0;

    // Processar cada notificação
    for (const notification of notifications) {
      try {
        console.log(`📤 Processing notification: ${notification.title}`);
        console.log(`Body: ${notification.body}`);

        // 1. Buscar subscrições do usuário
        const { data: subscriptions } = await supabase
          .from('push_subscriptions')
          .select('*')
          .eq('user_id', notification.user_id);
        
        if (!subscriptions || subscriptions.length === 0) {
          console.log(`⚠️ No push subscriptions for user ${notification.user_id}`);
          
          // Marcar como enviada mesmo sem subscrições (evitar reprocessamento)
          await supabase
            .from('notification_schedules')
            .update({ sent: true, sent_at: new Date().toISOString() })
            .eq('id', notification.id);
          
          continue;
        }
        
        // 2. Preparar payload da notificação
        const isMedication = notification.type === 'medication';
        // Horário da dose (event_time): é o que o registro de doses perdidas
        // procura. Avisos antigos, sem event_time, usam o horário do aviso.
        const doseTime = notification.event_time ?? notification.scheduled_for;
        const actionToken = isMedication && notification.medication_id
          ? await signMedicationAction(supabase, {
              userId: notification.user_id,
              medicationId: notification.medication_id,
              scheduledTime: doseTime,
            })
          : null;
        if (isMedication && !actionToken) {
          console.warn('[process-notifications] segredo do botão "Tomei" indisponível: notificação sai sem o botão');
        }
        const payload = {
          title: notification.title,
          body: notification.body,
          icon: notification.icon || '/icon-192.png',
          badge: '/icon-192.png',
          data: {
            type: notification.type,
            medicationId: notification.medication_id,
            appointmentId: notification.appointment_id,
            scheduledTime: doseTime,
            userId: notification.user_id,
            actionToken,
            clickAction: notification.click_action || (isMedication ? '/patient/meds' : '/patient/appointments'),
          },
          vibrate: [200, 100, 200],
          requireInteraction: isMedication, // Medicamento requer ação
          actions: isMedication && actionToken ? [
            { action: 'mark_taken', title: '✅ Tomei' },
            { action: 'snooze', title: '⏰ Adiar 10min' }
          ] : undefined,
        };
        
        // 3. Importar e usar função real de envio de Web Push
        const { sendWebPush } = await import('../_shared/webPush.ts');
        
        // 4. Enviar para todas as subscrições do usuário
        let sentCount = 0;
        for (const sub of subscriptions) {
          console.log(`📨 Enviando para dispositivo: ${sub.endpoint.substring(0, 50)}...`);
          
          const sent = await sendWebPush(sub, payload);
          
          if (sent) {
            sentCount++;
            // Atualizar last_used_at
            await supabase
              .from('push_subscriptions')
              .update({ last_used_at: new Date().toISOString() })
              .eq('id', sub.id);
          }
        }
        
        console.log(`✅ Enviado para ${sentCount}/${subscriptions.length} dispositivos`);
        
        // 4. Marcar notificação como enviada
        const { error: updateError } = await supabase
          .from('notification_schedules')
          .update({
            sent: true,
            sent_at: new Date().toISOString()
          })
          .eq('id', notification.id);

        if (updateError) {
          console.error(`Error updating notification ${notification.id}:`, updateError);
        } else {
          processed++;
        }

      } catch (error) {
        console.error(`Error processing notification ${notification.id}:`, error);
      }
    }

    console.log(`✅ Processed ${processed}/${notifications.length} notifications`);

    return new Response(
      JSON.stringify({ 
        processed, 
        total: notifications.length,
        message: `Processed ${processed} notifications` 
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('❌ Error processing notifications:', error);
    return new Response(
      JSON.stringify({ error: error instanceof Error ? error.message : 'Erro inesperado' }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
    );
  }
});
