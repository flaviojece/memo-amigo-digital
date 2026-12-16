-- Lembretes gerados pelo servidor
--
-- Antes: o celular de quem cadastrava o remédio agendava os avisos (30 min
-- antes) só para os próximos 30 dias; depois disso paravam de chegar. A consulta
-- só tinha o aviso de 1 dia antes.
--
-- Agora: a cada minuto o process-notifications chama gerar_lembretes(), que lê
-- os remédios e consultas do momento e cria os avisos que vencem agora:
--   * remédio: 10 minutos antes de cada horário (sem prazo de validade);
--   * consulta/compromisso: 1 dia antes e 1 hora antes.
-- Remédio editado, pausado ou apagado passa a valer no minuto seguinte.

-- Momento do evento a que o aviso se refere (horário da dose ou da consulta).
-- O botão "Tomei" usa este horário, que é o mesmo que o registro de doses
-- perdidas procura em medication_logs.
alter table public.notification_schedules
  add column if not exists event_time timestamptz;

-- Um aviso por item, tipo e horário: chamar a função duas vezes não duplica.
create unique index if not exists notification_schedules_lembrete_unico
  on public.notification_schedules (type, coalesce(medication_id, appointment_id), scheduled_for)
  where event_time is not null;

-- Os avisos de remédio/consulta que o celular agendou e ainda não saíram seriam
-- enviados junto com os novos (aviso em dobro, 30 e 10 min antes): saem da fila.
delete from public.notification_schedules
 where coalesce(sent, false) = false
   and event_time is null
   and scheduled_for > now();

create or replace function public.gerar_lembretes(_agora timestamptz default now())
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  fuso constant text := 'America/Sao_Paulo';
  -- O cron roda de minuto em minuto; a folga de 5 minutos cobre atrasos dele.
  inicio timestamptz := _agora - interval '5 minutes';
  fim timestamptz := _agora + interval '1 minute';
  hoje date := (_agora at time zone fuso)::date;
  criados integer := 0;
  n integer;
begin
  if not public.is_trusted_caller() then
    raise exception 'Apenas o agendador pode executar esta função';
  end if;

  -- Remédios: 10 minutos antes de cada horário.
  with doses as (
    select m.id as medication_id,
           m.user_id,
           m.name,
           m.dosage,
           t.horario,
           ((dia::text || ' ' || t.horario)::timestamp at time zone fuso) as momento
      from public.medications m
      cross join lateral jsonb_array_elements_text(
        case when jsonb_typeof(m.times) = 'array' then m.times else '[]'::jsonb end
      ) as t(horario)
      cross join (values (hoje), (hoje + 1)) as dias(dia)
     where coalesce(m.active, true)
       and t.horario ~ '^\d{1,2}:\d{2}(:\d{2})?$'
       and m.start_date::date <= dia
       and (m.end_date is null or m.end_date::date >= dia)
  )
  insert into public.notification_schedules
    (user_id, type, medication_id, scheduled_for, event_time, title, body, click_action)
  select d.user_id,
         'medication',
         d.medication_id,
         d.momento - interval '10 minutes',
         d.momento,
         '💊 Hora do remédio',
         d.name
           || coalesce(' (' || nullif(trim(d.dosage), '') || ')', '')
           || ' às ' || to_char(d.momento at time zone fuso, 'HH24:MI')
           || '. Faltam 10 minutos.',
         '/patient/meds'
    from doses d
   where d.momento - interval '10 minutes' between inicio and fim
     and not exists (
       select 1 from public.medication_logs l
        where l.medication_id = d.medication_id
          and l.scheduled_time = d.momento
          and l.status = 'taken'
     )
  on conflict do nothing;
  get diagnostics n = row_count;
  criados := criados + n;

  -- Consultas e compromissos: 1 dia antes e 1 hora antes.
  insert into public.notification_schedules
    (user_id, type, appointment_id, scheduled_for, event_time, title, body, click_action)
  select a.user_id,
         'appointment',
         a.id,
         a.date - v.antes,
         a.date,
         v.titulo,
         a.doctor_name
           || coalesce(' – ' || nullif(trim(a.specialty), ''), '')
           || v.quando || to_char(a.date at time zone fuso, 'HH24:MI')
           || coalesce('. Local: ' || nullif(trim(a.location), ''), '')
           || '.',
         '/patient/appointments'
    from public.appointments a
    cross join (values
      (interval '1 day',  '📅 Compromisso amanhã', ', amanhã às '),
      (interval '1 hour', '📅 Compromisso em 1 hora', ', hoje às ')
    ) as v(antes, titulo, quando)
   where coalesce(a.status, 'scheduled') = 'scheduled'
     and a.date - v.antes between inicio and fim
  on conflict do nothing;
  get diagnostics n = row_count;
  criados := criados + n;

  return criados;
end;
$$;

grant execute on function public.gerar_lembretes(timestamptz) to authenticated, service_role;
revoke execute on function public.gerar_lembretes(timestamptz) from public, anon;
