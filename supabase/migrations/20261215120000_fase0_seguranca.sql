-- =====================================================================
-- Fase 0 — correções de segurança (auditoria de 15/12/2026)
--
-- C1  convidado trocava o patient_id do convite e virava anjo de qualquer um
-- A2  funções SECURITY DEFINER abertas a anônimos e a terceiros
-- A3  paciente criava vínculo com qualquer guardian_id, sem consentimento
-- A4  admin podia se tornar anjo de qualquer paciente e apagar a auditoria
-- A5  admin_live_locations gravava numa coluna inexistente e sempre falhava
-- +   histórico de localização visível com compartilhamento desligado
-- +   chaves internas (cron e botão "Tomei") geradas pelo próprio banco
--     numa tabela privada: ninguém precisa ver, digitar nem copiar valores
-- +   cron passa a enviar x-cron-secret
--
-- O bucket medication-photos NÃO é alterado aqui (a ferramenta de migração
-- do Lovable recusa escrita em storage.buckets): conferir no painel que ele
-- está privado.
--
-- Testes: supabase/tests/security.test.mjs  (npm run test:db)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Quem é "chamador confiável": a service role (edge functions) ou uma
-- conexão direta ao banco sem JWT (cron, editor SQL). Requisições da API
-- com papel anon/authenticated nunca são confiáveis.
-- ---------------------------------------------------------------------
create or replace function public.is_trusted_caller()
returns boolean
language sql
stable
set search_path = public
as $$
  select coalesce(auth.role(), '') = 'service_role'
      or (coalesce(auth.role(), '') = ''
          and session_user not in ('authenticator', 'anon', 'authenticated'))
$$;

-- Funções internas ficam num schema que a API (PostgREST) não expõe.
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;
grant usage on schema private to service_role;

-- ---------------------------------------------------------------------
-- C1 — convites: o convidado só pode RECUSAR; aceitar é só pela edge
-- function (service role). Nenhum campo de identidade pode mudar.
-- ---------------------------------------------------------------------
drop policy if exists "Invited users can respond to invitations" on public.guardian_invitations;

drop policy if exists "Convidado só recusa o próprio convite" on public.guardian_invitations;
create policy "Convidado só recusa o próprio convite"
  on public.guardian_invitations for update
  to authenticated
  using (
    lower((select auth.jwt() ->> 'email')) = lower(invited_email)
    and status = 'pending'
  )
  with check (
    lower((select auth.jwt() ->> 'email')) = lower(invited_email)
    and status = 'declined'
  );

create or replace function public.guard_invitation_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_trusted_caller() then
    return new;
  end if;

  if new.patient_id is distinct from old.patient_id
     or new.invitation_token is distinct from old.invitation_token
     or new.guardian_id is distinct from old.guardian_id
     or new.invited_email is distinct from old.invited_email then
    raise exception 'Campos de identidade do convite não podem ser alterados';
  end if;

  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    raise exception 'Convites só podem ser aceitos pelo fluxo oficial de aceite';
  end if;

  -- O convidado (que não é o dono) só troca status/responded_at.
  if auth.uid() is distinct from old.patient_id then
    if new.access_level is distinct from old.access_level
       or new.relationship_type is distinct from old.relationship_type
       or new.message is distinct from old.message
       or new.expires_at is distinct from old.expires_at then
      raise exception 'O convidado só pode recusar o convite';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_invitation_update on public.guardian_invitations;
create trigger trg_guard_invitation_update
  before update on public.guardian_invitations
  for each row execute function public.guard_invitation_update();

-- ---------------------------------------------------------------------
-- A3 — vínculos só nascem no aceite do convite (service role).
-- Paciente e anjo não podem trocar quem é quem num vínculo existente.
-- ---------------------------------------------------------------------
drop policy if exists "Patients can create relationships" on public.guardian_relationships;

create or replace function public.guard_relationship_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if public.is_trusted_caller() then
    return new;
  end if;

  if new.patient_id is distinct from old.patient_id
     or new.guardian_id is distinct from old.guardian_id then
    raise exception 'Paciente e anjo de um vínculo não podem ser alterados';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_guard_relationship_update on public.guardian_relationships;
create trigger trg_guard_relationship_update
  before update on public.guardian_relationships
  for each row execute function public.guard_relationship_update();

-- ---------------------------------------------------------------------
-- A4 — admin: só leitura onde precisa; sem escrita em vínculos,
-- convites e configurações de localização; auditoria append-only.
-- ---------------------------------------------------------------------
drop policy if exists "Admins can manage all guardian relationships" on public.guardian_relationships;
drop policy if exists "Admins can manage all guardian invitations" on public.guardian_invitations;
drop policy if exists "Admins can manage all location sharing settings" on public.location_sharing_settings;
drop policy if exists "Admins can insert profiles" on public.profiles;
drop policy if exists "Admins can delete profiles" on public.profiles;
drop policy if exists "Admins can delete old audit logs" on public.audit_logs;

drop policy if exists "Admins can view all guardian invitations" on public.guardian_invitations;
create policy "Admins can view all guardian invitations"
  on public.guardian_invitations for select
  to authenticated
  using (public.has_role(auth.uid(), 'admin'));

-- (A retenção de audit_logs, se necessária, deve ser feita por job do banco.)

-- ---------------------------------------------------------------------
-- A5 — admin_live_locations gravava em "details", que não existe.
-- ---------------------------------------------------------------------
create or replace function public.admin_live_locations()
returns table(user_id uuid, full_name text, latitude double precision,
              longitude double precision, updated_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.has_role(auth.uid(), 'admin') then
    raise exception 'Apenas administradores';
  end if;

  insert into public.audit_logs (user_id, action_type, new_data)
  values (auth.uid(), 'admin_viewed_locations', jsonb_build_object('em', now()));

  return query
  select l.user_id, p.full_name, l.latitude, l.longitude, l.updated_at
  from public.live_locations l
  join public.profiles p on p.id = l.user_id
  join public.location_sharing_settings s on s.user_id = l.user_id
  where s.is_sharing;
end;
$$;

-- ---------------------------------------------------------------------
-- A2 — funções usadas pelas policies: só respondem sobre o próprio
-- chamador (ou para a service role). Deixam de ser oráculo.
-- ---------------------------------------------------------------------
create or replace function public.has_role(_user_id uuid, _role app_role)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (public.is_trusted_caller() or _user_id = auth.uid())
     and exists (
       select 1 from public.user_roles
       where user_id = _user_id and role = _role
     )
$$;

create or replace function public.is_guardian_of(_guardian_id uuid, _patient_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select (public.is_trusted_caller() or auth.uid() = _guardian_id or auth.uid() = _patient_id)
     and exists (
       select 1 from public.guardian_relationships
       where guardian_id = _guardian_id
         and patient_id = _patient_id
         and status = 'active'
     )
$$;

-- A2 — funções com corpo longo: o original vai para o schema privado e
-- a versão pública vira um invólucro que checa quem está chamando.
do $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'private' and p.proname = 'get_guardians_to_notify') then
    alter function public.get_guardians_to_notify(uuid, text) set schema private;
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'private' and p.proname = 'get_patients_for_guardian') then
    alter function public.get_patients_for_guardian(uuid) set schema private;
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'private' and p.proname = 'get_admin_stats') then
    alter function public.get_admin_stats() set schema private;
  end if;
end;
$$;

revoke all on all functions in schema private from public, anon, authenticated;
grant execute on all functions in schema private to service_role;

create or replace function public.get_guardians_to_notify(_patient_id uuid, _notification_type text)
returns table(guardian_id uuid, guardian_email text, guardian_name text)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (public.is_trusted_caller()
          or auth.uid() = _patient_id
          or public.is_guardian_of(auth.uid(), _patient_id)) then
    raise exception 'Sem permissão para ver os anjos deste paciente';
  end if;
  return query select * from private.get_guardians_to_notify(_patient_id, _notification_type);
end;
$$;

create or replace function public.get_patients_for_guardian(_guardian_id uuid)
returns table(patient_id uuid, patient_name text, patient_email text,
              relationship_type text, access_level text, created_at timestamptz)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (public.is_trusted_caller() or auth.uid() = _guardian_id) then
    raise exception 'Sem permissão para ver os pacientes deste anjo';
  end if;
  return query select * from private.get_patients_for_guardian(_guardian_id);
end;
$$;

create or replace function public.get_admin_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not (public.is_trusted_caller() or public.has_role(auth.uid(), 'admin')) then
    raise exception 'Apenas administradores';
  end if;
  return private.get_admin_stats();
end;
$$;

-- A2 — permissões de execução: nada de SECURITY DEFINER aberto a anônimo
-- sem necessidade. (O Supabase concede EXECUTE a anon/authenticated por padrão.)
do $$
declare
  fn record;
begin
  for fn in
    select p.oid::regprocedure as sig, p.proname,
           pg_get_function_result(p.oid) = 'trigger' as is_trigger
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
  loop
    execute format('revoke all on function %s from public, anon, authenticated', fn.sig);
    execute format('grant execute on function %s to service_role', fn.sig);

    if fn.proname in ('has_role', 'is_guardian_of', 'is_system_empty') then
      -- Usadas nas policies (avaliadas também para anon) e na tela de login.
      execute format('grant execute on function %s to anon, authenticated', fn.sig);
    elsif fn.is_trigger
          or fn.proname in ('consultas_de_amanha', 'registrar_doses_perdidas',
                            'limpar_historico_localizacao') then
      -- Gatilhos, e funções só do cron/edge functions: nenhum acesso pela API.
      null;
    else
      -- Demais funções do app: só usuário logado; cada uma confere auth.uid().
      execute format('grant execute on function %s to authenticated', fn.sig);
    end if;
  end loop;
end;
$$;

grant execute on function public.is_trusted_caller() to anon, authenticated, service_role;

-- ---------------------------------------------------------------------
-- Localização: histórico só aparece ao anjo com compartilhamento ligado.
-- ---------------------------------------------------------------------
drop policy if exists "Guardians can view patient location history" on public.location_history;
create policy "Guardians can view patient location history"
  on public.location_history for select
  to authenticated
  using (
    exists (
      select 1
      from public.guardian_relationships gr
      join public.location_sharing_settings lss on lss.user_id = gr.patient_id
      where gr.patient_id = location_history.user_id
        and gr.guardian_id = auth.uid()
        and gr.status = 'active'
        and lss.is_sharing = true
    )
  );

-- ---------------------------------------------------------------------
-- Chaves internas: geradas aqui, dentro do banco, numa tabela do schema
-- privado (a API não enxerga; anon/authenticated sem acesso). Ninguém
-- precisa ver nem digitar os valores. Não usa o Vault porque o agente do
-- Lovable não tem acesso a ele.
-- As edge functions conferem/leem pelas funções abaixo (só service role).
-- ---------------------------------------------------------------------
create table if not exists private.chaves_internas (
  nome text primary key,
  valor text not null,
  criado_em timestamptz not null default now()
);
revoke all on table private.chaves_internas from public, anon, authenticated;

insert into private.chaves_internas (nome, valor)
values
  ('cron_secret',
   replace(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text, '-', '')),
  ('action_token_secret',
   replace(gen_random_uuid()::text || gen_random_uuid()::text || gen_random_uuid()::text, '-', ''))
on conflict (nome) do nothing;

create or replace function public.verify_cron_secret(_secret text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(_secret, '') <> ''
     and exists (
       select 1 from private.chaves_internas
       where nome = 'cron_secret' and valor = _secret
     )
$$;

create or replace function public.get_action_token_secret()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select valor from private.chaves_internas where nome = 'action_token_secret'
$$;

revoke all on function public.verify_cron_secret(text) from public, anon, authenticated;
revoke all on function public.get_action_token_secret() from public, anon, authenticated;
grant execute on function public.verify_cron_secret(text) to service_role;
grant execute on function public.get_action_token_secret() to service_role;

-- ---------------------------------------------------------------------
-- Cron: as edge functions chamadas pelo agendador exigem x-cron-secret,
-- lido da tabela de chaves internas (gerada acima). O job duplicado de 5 em 5 minutos sai.
-- ---------------------------------------------------------------------
do $$
begin
  perform cron.unschedule(jobname)
  from cron.job
  where jobname in ('process-pending-notifications',
                    'process-notifications-every-minute',
                    'check-missed-doses');
end;
$$;

select cron.schedule(
  'process-notifications-every-minute',
  '* * * * *',
  $cron$
  select net.http_post(
    url := 'https://qxuiymmzjptpczodbvmm.supabase.co/functions/v1/process-notifications',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF4dWl5bW16anB0cGN6b2Ridm1tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjMzODk2MzMsImV4cCI6MjA3ODk2NTYzM30.a0AG6fxvpbtL4y-nV0Ie6hyULD7BFJdJ6-aGDwddkNk',
      'x-cron-secret', coalesce((select valor from private.chaves_internas where nome = 'cron_secret'), '')
    ),
    body := '{}'::jsonb
  ) as request_id;
  $cron$
);

select cron.schedule(
  'check-missed-doses',
  '*/10 * * * *',
  $cron$
  select net.http_post(
    url := 'https://qxuiymmzjptpczodbvmm.supabase.co/functions/v1/check-missed-doses',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InF4dWl5bW16anB0cGN6b2Ridm1tIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjMzODk2MzMsImV4cCI6MjA3ODk2NTYzM30.a0AG6fxvpbtL4y-nV0Ie6hyULD7BFJdJ6-aGDwddkNk',
      'x-cron-secret', coalesce((select valor from private.chaves_internas where nome = 'cron_secret'), '')
    ),
    body := '{}'::jsonb
  ) as request_id;
  $cron$
);
