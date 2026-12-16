-- Lembretes e doses perdidas passam a respeitar a frequência do remédio
--
-- Antes, todo remédio era tratado como diário: o "Semanal" e o "Mensal"
-- avisavam todo dia, e o "Quando necessário" avisava e ainda virava "dose
-- perdida" para o anjo todo dia.
--
-- Regra (remedio_no_dia):
--   * as_needed (quando necessário): nunca lembra nem conta como perdida;
--   * weekly (semanal): no mesmo dia da semana da data de início;
--   * monthly (mensal): no mesmo dia do mês da data de início (dia 31 vira o
--     último dia nos meses mais curtos);
--   * demais (diário, 2x, 3x, 4x ao dia): todo dia.
--
-- registrar_doses_perdidas também passa a usar a data de Brasília (antes,
-- das 21h à meia-noite, usava a data de amanhã em UTC e não via as doses da
-- noite) e ignora horário mal formatado em vez de falhar.

create or replace function public.remedio_no_dia(_frequency text, _inicio date, _dia date)
returns boolean
language sql
immutable
set search_path = public
as $$
  select case
    when _frequency = 'as_needed' then false
    when _frequency = 'weekly' then extract(isodow from _dia) = extract(isodow from _inicio)
    when _frequency = 'monthly' then extract(day from _dia) = least(
      extract(day from _inicio),
      extract(day from (date_trunc('month', _dia) + interval '1 month - 1 day'))
    )
    else true
  end;
$$;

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

  -- Remédios: 10 minutos antes de cada horário, nos dias em que há dose.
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
       and public.remedio_no_dia(m.frequency, m.start_date::date, dia)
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

create or replace function public.registrar_doses_perdidas()
returns table (
  patient_id uuid,
  medication_id uuid,
  medication_name text,
  horario text
)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  agora timestamptz := now();
  fuso constant text := 'America/Sao_Paulo';
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not public.is_trusted_caller() then
    raise exception 'Apenas o agendador pode executar esta função';
  end if;
  return query
  with previstas as (
    select
      m.user_id as patient_id,
      m.id as medication_id,
      m.name as medication_name,
      t.horario,
      ((dia::text || ' ' || t.horario)::timestamp at time zone fuso) as momento,
      coalesce(
        (select min(p.escalate_after_minutes)
           from public.guardian_notification_preferences p
          where p.patient_id = m.user_id
            and p.enabled
            and p.notify_medication_missed
            and p.escalate_after_minutes > 0),
        0
      ) as atraso_minutos
    from public.medications m
    cross join lateral jsonb_array_elements_text(
      case when jsonb_typeof(m.times) = 'array' then m.times else '[]'::jsonb end
    ) as t(horario)
    -- ontem também: a janela de 12 h de uma dose da noite passa da meia-noite
    cross join (values (hoje - 1), (hoje)) as dias(dia)
    where m.active
      and t.horario ~ '^\d{1,2}:\d{2}(:\d{2})?$'
      and m.start_date::date <= dia
      and (m.end_date is null or m.end_date::date >= dia)
      and public.remedio_no_dia(m.frequency, m.start_date::date, dia)
  ),
  vencidas as (
    select *
    from previstas
    where atraso_minutos > 0
      and agora >= momento + (atraso_minutos || ' minutes')::interval
      and agora <= momento + interval '12 hours'
      and not exists (
        select 1 from public.medication_logs l
        where l.medication_id = previstas.medication_id
          and l.scheduled_time = previstas.momento
      )
  ),
  inseridas as (
    insert into public.medication_logs
      (medication_id, user_id, scheduled_time, status)
    select v.medication_id, v.patient_id, v.momento, 'missed'
    from vencidas v
    on conflict do nothing
    returning medication_logs.medication_id, medication_logs.user_id, medication_logs.scheduled_time
  )
  select v.patient_id, v.medication_id, v.medication_name, v.horario
  from vencidas v
  join inseridas i
    on i.medication_id = v.medication_id
   and i.scheduled_time = v.momento;
end;
$$;

grant execute on function public.registrar_doses_perdidas() to authenticated, service_role;
revoke execute on function public.registrar_doses_perdidas() from public, anon;
