// Lembretes gerados pelo servidor (gerar_lembretes) — rodam em Postgres embutido.
// Uso: npm run test:db
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, createUser, asUser, errorOf } from './harness.mjs';

let db;
let patient;
let medId;

// Horários em Brasília (UTC-3): 08:00 local = 11:00Z.
const gerar = (agoraUtc) =>
  db.query('select public.gerar_lembretes($1::timestamptz) as n', [agoraUtc]).then((r) => r.rows[0].n);

const lembretes = () =>
  db.query(
    `select type, scheduled_for, event_time, title, body, click_action
       from public.notification_schedules where event_time is not null order by scheduled_for`,
  ).then((r) => r.rows);

before(async () => {
  db = await createDatabase();
  patient = await createUser(db, 'paciente@exemplo.com', 'Paciente');
});

beforeEach(async () => {
  await db.query('delete from public.notification_schedules');
  await db.query('delete from public.medication_logs');
  await db.query('delete from public.medications');
  await db.query('delete from public.appointments');
  const med = await db.query(
    `insert into public.medications (user_id, name, dosage, frequency, start_date, times, stock_quantity)
     values ($1, 'Losartana', '50 mg', 'diario', '2026-12-01', '["08:00", "20:30"]', 30) returning id`,
    [patient.id],
  );
  medId = med.rows[0].id;
});

test('remédio: aviso sai 10 minutos antes do horário, no fuso de Brasília', async () => {
  // A função cria o aviso com 1 minuto de antecedência, para ele sair no minuto exato.
  assert.equal(await gerar('2026-12-16T10:48:00Z'), 0, 'ainda é cedo (07:48)');
  assert.equal(await gerar('2026-12-16T10:50:00Z'), 1, '07:50 = 10 min antes das 08:00');
  const [l] = await lembretes();
  assert.equal(l.type, 'medication');
  assert.equal(new Date(l.scheduled_for).toISOString(), '2026-12-16T10:50:00.000Z');
  assert.equal(new Date(l.event_time).toISOString(), '2026-12-16T11:00:00.000Z');
  assert.equal(l.body, 'Losartana (50 mg) às 08:00. Faltam 10 minutos.');
  assert.equal(l.click_action, '/patient/meds');
});

test('remédio: chamar de novo no minuto seguinte não duplica o aviso', async () => {
  await gerar('2026-12-16T10:50:00Z');
  assert.equal(await gerar('2026-12-16T10:51:00Z'), 0);
  assert.equal((await lembretes()).length, 1);
});

test('remédio: continua avisando depois de 30 dias (sem prazo de validade)', async () => {
  assert.equal(await gerar('2027-03-20T10:50:00Z'), 1);
});

test('remédio: dose à noite usa a data local, não a de UTC', async () => {
  // 20:30 em Brasília = 23:30Z; aviso às 20:20 local = 23:20Z (mesmo dia nos dois).
  assert.equal(await gerar('2026-12-16T23:20:00Z'), 1);
  const [l] = await lembretes();
  assert.equal(new Date(l.event_time).toISOString(), '2026-12-16T23:30:00.000Z');
});

test('remédio: dose logo após meia-noite avisa às 23:55 do dia anterior', async () => {
  await db.query(`update public.medications set times = '["00:05"]' where id = $1`, [medId]);
  // 23:55 de 16/12 em Brasília = 02:55Z de 17/12; a dose é 00:05 de 17/12 local.
  assert.equal(await gerar('2026-12-17T02:55:00Z'), 1);
  const [l] = await lembretes();
  assert.equal(new Date(l.event_time).toISOString(), '2026-12-17T03:05:00.000Z');
});

test('remédio inativo, ainda não iniciado ou já encerrado não gera aviso', async () => {
  await db.query('update public.medications set active = false where id = $1', [medId]);
  assert.equal(await gerar('2026-12-16T10:50:00Z'), 0, 'inativo');
  await db.query(`update public.medications set active = true, start_date = '2026-12-20' where id = $1`, [medId]);
  assert.equal(await gerar('2026-12-16T10:50:00Z'), 0, 'não iniciado');
  await db.query(`update public.medications set start_date = '2026-12-01', end_date = '2026-12-10' where id = $1`, [medId]);
  assert.equal(await gerar('2026-12-16T10:50:00Z'), 0, 'encerrado');
});

test('remédio já tomado antes do aviso não gera aviso', async () => {
  await db.query(
    `insert into public.medication_logs (medication_id, user_id, scheduled_time, status, taken_at)
     values ($1, $2, '2026-12-16T11:00:00Z', 'taken', now())`,
    [medId, patient.id],
  );
  assert.equal(await gerar('2026-12-16T10:50:00Z'), 0);
});

test('horário mal formatado no cadastro não derruba os outros avisos', async () => {
  await db.query(`update public.medications set times = '["oito horas", "08:00"]' where id = $1`, [medId]);
  assert.equal(await gerar('2026-12-16T10:50:00Z'), 1);
});

test('consulta: avisos 1 dia antes e 1 hora antes', async () => {
  await db.query(
    `insert into public.appointments (user_id, doctor_name, specialty, date, location)
     values ($1, 'Dra. Ana', 'Cardiologia', '2026-12-18T17:00:00Z', 'Clínica Centro')`,
    [patient.id],
  );
  assert.equal(await gerar('2026-12-17T17:00:00Z'), 1, '1 dia antes');
  assert.equal(await gerar('2026-12-18T16:00:00Z'), 1, '1 hora antes');
  const [dia, hora] = await lembretes();
  assert.equal(dia.title, '📅 Compromisso amanhã');
  assert.equal(dia.body, 'Dra. Ana – Cardiologia, amanhã às 14:00. Local: Clínica Centro.');
  assert.equal(hora.title, '📅 Compromisso em 1 hora');
  assert.equal(hora.body, 'Dra. Ana – Cardiologia, hoje às 14:00. Local: Clínica Centro.');
  assert.equal(hora.click_action, '/patient/appointments');
});

test('consulta cancelada não gera aviso', async () => {
  await db.query(
    `insert into public.appointments (user_id, doctor_name, specialty, date, status)
     values ($1, 'Dra. Ana', 'Cardiologia', '2026-12-18T17:00:00Z', 'cancelled')`,
    [patient.id],
  );
  assert.equal(await gerar('2026-12-18T16:00:00Z'), 0);
});

test('aviso atrasado até 5 minutos ainda sai; mais que isso, não', async () => {
  assert.equal(await gerar('2026-12-16T10:55:00Z'), 1, '5 min de atraso do cron');
  await db.query('delete from public.notification_schedules');
  assert.equal(await gerar('2026-12-16T10:56:00Z'), 0, '6 min: já passou');
});

test('só o agendador executa gerar_lembretes', async () => {
  for (const user of [null, patient]) {
    const error = await errorOf(() => asUser(db, user, (tx) => tx.query('select public.gerar_lembretes()')));
    assert.ok(error, `${user ? 'usuário logado' : 'anônimo'} conseguiu executar`);
  }
});

test('a migração não dispara a regra de cron do Lovable nem revoga de authenticated', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../migrations/20261216120000_lembretes_no_servidor.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /cron\.schedule/i);
  assert.doesNotMatch(sql, /vault\./i);
  assert.doesNotMatch(sql, /revoke[^;]*authenticated/i);
});

// ---------- Frequência (migração 20261216150000) ----------
const noDia = (freq, inicio, dia) =>
  db.query('select public.remedio_no_dia($1, $2::date, $3::date) as ok', [freq, inicio, dia]).then((r) => r.rows[0].ok);

test('regra do dia: diário e 2x/3x/4x ao dia valem todo dia', async () => {
  for (const f of ['daily', '2x_day', '3x_day', '4x_day']) {
    assert.equal(await noDia(f, '2026-12-01', '2026-12-16'), true, f);
  }
});

test('regra do dia: quando necessário nunca lembra', async () => {
  assert.equal(await noDia('as_needed', '2026-12-16', '2026-12-16'), false);
});

test('regra do dia: semanal só no mesmo dia da semana do início', async () => {
  // 2026-12-02 é quarta-feira
  assert.equal(await noDia('weekly', '2026-12-02', '2026-12-16'), true, 'quarta seguinte');
  assert.equal(await noDia('weekly', '2026-12-02', '2026-12-17'), false, 'quinta');
});

test('regra do dia: mensal no mesmo dia do mês; dia 31 vira o último dia do mês curto', async () => {
  assert.equal(await noDia('monthly', '2026-11-16', '2026-12-16'), true);
  assert.equal(await noDia('monthly', '2026-11-16', '2026-12-17'), false);
  assert.equal(await noDia('monthly', '2027-01-31', '2027-02-28'), true, 'fevereiro');
  assert.equal(await noDia('monthly', '2027-01-31', '2027-02-27'), false);
});

test('lembrete semanal só sai no dia certo; quando necessário não sai', async () => {
  // start_date 2026-12-01 (terça). 16/12/2026 é quarta, 15/12 é terça.
  await db.query(`update public.medications set frequency = 'weekly' where id = $1`, [medId]);
  assert.equal(await gerar('2026-12-16T10:50:00Z'), 0, 'quarta: não é dia');
  assert.equal(await gerar('2026-12-15T10:50:00Z'), 1, 'terça: é dia');
  await db.query('delete from public.notification_schedules');
  await db.query(`update public.medications set frequency = 'as_needed' where id = $1`, [medId]);
  assert.equal(await gerar('2026-12-15T10:50:00Z'), 0, 'quando necessário');
});

test('dose perdida: quando necessário nunca vira dose perdida para o anjo', async () => {
  const anjo = await createUser(db, `anjo-${Date.now()}@exemplo.com`, 'Anjo');
  await db.query(
    `insert into public.guardian_relationships (patient_id, guardian_id, status) values ($1, $2, 'active')`,
    [patient.id, anjo.id],
  );
  await db.query(
    `insert into public.guardian_notification_preferences (guardian_id, patient_id, enabled, notify_medication_missed, escalate_after_minutes)
     values ($1, $2, true, true, 1) on conflict do nothing`,
    [anjo.id, patient.id],
  );
  // Todos os horários do dia, para haver sempre uma dose já vencida "agora".
  const todos = JSON.stringify(Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, '0')}:00`));
  await db.query(`update public.medications set frequency = 'as_needed', times = $2 where id = $1`, [medId, todos]);
  const { rows } = await db.query('select * from public.registrar_doses_perdidas()');
  assert.equal(rows.length, 0);
  await db.query(`update public.medications set frequency = 'daily' where id = $1`, [medId]);
  const diario = await db.query('select * from public.registrar_doses_perdidas()');
  assert.ok(diario.rows.length > 0, 'o diário continua gerando dose perdida');
});

test('migração de frequência segue as regras do Lovable', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../migrations/20261216150000_frequencia_nos_lembretes.sql', import.meta.url), 'utf8');
  assert.doesNotMatch(sql, /cron\.schedule/i);
  assert.doesNotMatch(sql, /vault\./i);
  assert.doesNotMatch(sql, /revoke[^;]*authenticated/i);
});
