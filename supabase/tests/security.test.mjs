// Testes de segurança do banco (RLS e funções) — rodam em Postgres embutido.
// Uso: npm run test:db
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDatabase, createUser, asUser, asService, errorOf } from './harness.mjs';

let db;
let patient;
let angel;
let attacker;
let admin;
let victimInviteId;
let attackerInviteId;
let medicationId;

before(async () => {
  db = await createDatabase();
  patient = await createUser(db, 'paciente@exemplo.com', 'Paciente');
  angel = await createUser(db, 'anjo@exemplo.com', 'Anjo');
  attacker = await createUser(db, 'atacante@exemplo.com', 'Atacante');
  admin = await createUser(db, 'admin@exemplo.com', 'Admin');
  await db.query(`insert into public.user_roles (user_id, role) values ($1, 'admin') on conflict do nothing`, [admin.id]);

  await db.query(
    `insert into public.guardian_relationships (patient_id, guardian_id, status) values ($1, $2, 'active')`,
    [patient.id, angel.id],
  );
  const victimInvite = await db.query(
    `insert into public.guardian_invitations (patient_id, invited_email) values ($1, 'outro@exemplo.com') returning id`,
    [patient.id],
  );
  victimInviteId = victimInvite.rows[0].id;
  // O atacante convida o próprio e-mail a partir de uma 2ª conta (aqui: o próprio atacante como "paciente").
  const attackerInvite = await db.query(
    `insert into public.guardian_invitations (patient_id, invited_email) values ($1, $2) returning id`,
    [attacker.id, attacker.email],
  );
  attackerInviteId = attackerInvite.rows[0].id;

  const med = await db.query(
    `insert into public.medications (user_id, name, frequency, start_date, times, stock_quantity)
     values ($1, 'Losartana', 'diario', now(), '["08:00"]', 30) returning id`,
    [patient.id],
  );
  medicationId = med.rows[0].id;
  await db.query(
    `insert into public.location_sharing_settings (user_id, is_sharing) values ($1, false)
     on conflict (user_id) do update set is_sharing = false`,
    [patient.id],
  );
  await db.query(
    `insert into public.location_history (user_id, latitude, longitude) values ($1, -23.5, -46.6)`,
    [patient.id],
  );
});

const patientIdOf = async (inviteId) =>
  (await db.query('select patient_id, status from public.guardian_invitations where id = $1', [inviteId])).rows[0];

// ---------- C1: sequestro de paciente pelo convite ----------

test('C1: convidado não consegue trocar o paciente do convite', async () => {
  await errorOf(() =>
    asUser(db, attacker, (tx) =>
      tx.query(`update public.guardian_invitations set patient_id = $1 where id = $2`, [patient.id, attackerInviteId]),
    ),
  );
  const row = await patientIdOf(attackerInviteId);
  assert.equal(row.patient_id, attacker.id, 'patient_id do convite foi alterado pelo convidado');
});

test('C1: convidado não consegue marcar o convite como aceito pela API', async () => {
  const angelInvite = await db.query(
    `insert into public.guardian_invitations (patient_id, invited_email) values ($1, $2) returning id`,
    [patient.id, attacker.email],
  );
  const id = angelInvite.rows[0].id;
  await errorOf(() =>
    asUser(db, attacker, (tx) =>
      tx.query(`update public.guardian_invitations set status = 'accepted', guardian_id = $1 where id = $2`, [attacker.id, id]),
    ),
  );
  assert.equal((await patientIdOf(id)).status, 'pending');
});

test('Convidado continua conseguindo recusar o próprio convite', async () => {
  const invite = await db.query(
    `insert into public.guardian_invitations (patient_id, invited_email) values ($1, $2) returning id`,
    [patient.id, angel.email],
  );
  const id = invite.rows[0].id;
  await asUser(db, angel, (tx) =>
    tx.query(`update public.guardian_invitations set status = 'declined', responded_at = now() where id = $1`, [id]),
  );
  assert.equal((await patientIdOf(id)).status, 'declined');
});

test('Paciente continua conseguindo revogar o próprio convite', async () => {
  await asUser(db, patient, (tx) =>
    tx.query(`update public.guardian_invitations set status = 'revoked' where id = $1`, [victimInviteId]),
  );
  assert.equal((await patientIdOf(victimInviteId)).status, 'revoked');
});

test('Aceite pela edge function (service role) continua funcionando', async () => {
  const invite = await db.query(
    `insert into public.guardian_invitations (patient_id, invited_email) values ($1, 'novo@exemplo.com') returning id`,
    [patient.id],
  );
  const id = invite.rows[0].id;
  await asService(db, (tx) =>
    tx.query(`update public.guardian_invitations set status = 'accepted', guardian_id = $1, responded_at = now() where id = $2`, [angel.id, id]),
  );
  assert.equal((await patientIdOf(id)).status, 'accepted');
});

// ---------- A3: vínculo sem consentimento ----------

test('A3: paciente não cria vínculo com anjo arbitrário', async () => {
  const error = await errorOf(() =>
    asUser(db, attacker, (tx) =>
      tx.query(
        `insert into public.guardian_relationships (patient_id, guardian_id, status) values ($1, $2, 'active')`,
        [attacker.id, angel.id],
      ),
    ),
  );
  assert.ok(error, 'vínculo criado sem convite aceito');
});

test('A3: paciente não troca o anjo de um vínculo existente', async () => {
  await errorOf(() =>
    asUser(db, patient, (tx) =>
      tx.query(`update public.guardian_relationships set guardian_id = $1 where patient_id = $2`, [attacker.id, patient.id]),
    ),
  );
  const { rows } = await db.query(`select guardian_id from public.guardian_relationships where patient_id = $1`, [patient.id]);
  assert.ok(rows.every((r) => r.guardian_id !== attacker.id));
});

test('Paciente continua conseguindo revogar um anjo', async () => {
  const extra = await createUser(db, 'anjo2@exemplo.com');
  const rel = await db.query(
    `insert into public.guardian_relationships (patient_id, guardian_id, status) values ($1, $2, 'active') returning id`,
    [patient.id, extra.id],
  );
  await asUser(db, patient, (tx) =>
    tx.query(`update public.guardian_relationships set status = 'revoked', revoked_at = now(), revoked_by = $1 where id = $2`, [patient.id, rel.rows[0].id]),
  );
  const { rows } = await db.query(`select status from public.guardian_relationships where id = $1`, [rel.rows[0].id]);
  assert.equal(rows[0].status, 'revoked');
});

// ---------- A2: funções expostas ----------

test('A2: anônimo não lê estatísticas, anjos de terceiros nem consultas de amanhã', async () => {
  for (const sql of [
    'select public.get_admin_stats()',
    `select * from public.get_guardians_to_notify('${patient.id}', 'medication_missed')`,
    'select * from public.consultas_de_amanha()',
    'select * from public.registrar_doses_perdidas()',
    `select * from public.get_patients_for_guardian('${angel.id}')`,
  ]) {
    const error = await errorOf(() => asUser(db, null, (tx) => tx.query(sql)));
    assert.ok(error, `anônimo conseguiu executar: ${sql}`);
  }
});

test('A2: usuário comum não lê estatísticas globais', async () => {
  const error = await errorOf(() => asUser(db, attacker, (tx) => tx.query('select public.get_admin_stats()')));
  assert.ok(error);
});

test('A2: admin continua lendo estatísticas', async () => {
  const { rows } = await asUser(db, admin, (tx) => tx.query('select public.get_admin_stats() as s'));
  assert.ok(rows[0].s.total_users >= 4);
});

test('A2: usuário não lê e-mail dos anjos de outro paciente', async () => {
  const result = await errorOf(async () => {
    const { rows } = await asUser(db, attacker, (tx) =>
      tx.query(`select * from public.get_guardians_to_notify($1, 'medication_missed')`, [patient.id]),
    );
    if (rows.length > 0) throw new Error('vazou');
  });
  assert.ok(!result || result.message !== 'vazou', 'e-mails de anjos de terceiros vazaram');
});

test('A2: paciente e service role continuam vendo os próprios anjos', async () => {
  const own = await asUser(db, patient, (tx) =>
    tx.query(`select * from public.get_guardians_to_notify($1, 'medication_missed')`, [patient.id]),
  );
  assert.equal(own.rows.length, 1);
  const svc = await asService(db, (tx) =>
    tx.query(`select * from public.get_guardians_to_notify($1, 'medication_missed')`, [patient.id]),
  );
  assert.equal(svc.rows.length, 1);
});

test('A2: usuário não lista pacientes de outro anjo', async () => {
  const result = await errorOf(async () => {
    const { rows } = await asUser(db, attacker, (tx) =>
      tx.query(`select * from public.get_patients_for_guardian($1)`, [angel.id]),
    );
    if (rows.length > 0) throw new Error('vazou');
  });
  assert.ok(!result || result.message !== 'vazou');
  const own = await asUser(db, angel, (tx) => tx.query(`select * from public.get_patients_for_guardian($1)`, [angel.id]));
  assert.equal(own.rows.length, 1);
});

test('A2: has_role e is_guardian_of não servem de oráculo sobre terceiros', async () => {
  const { rows } = await asUser(db, attacker, (tx) =>
    tx.query(`select public.has_role($1, 'admin') as admin, public.is_guardian_of($2, $3) as anjo`, [admin.id, angel.id, patient.id]),
  );
  assert.equal(rows[0].admin, false);
  assert.equal(rows[0].anjo, false);
  const own = await asUser(db, angel, (tx) => tx.query(`select public.is_guardian_of($1, $2) as anjo`, [angel.id, patient.id]));
  assert.equal(own.rows[0].anjo, true);
  const svc = await asService(db, (tx) => tx.query(`select public.is_guardian_of($1, $2) as anjo`, [angel.id, patient.id]));
  assert.equal(svc.rows[0].anjo, true);
});

test('Anjo continua lendo os remédios do paciente (RLS com is_guardian_of)', async () => {
  const { rows } = await asUser(db, angel, (tx) => tx.query(`select id from public.medications where user_id = $1`, [patient.id]));
  assert.equal(rows.length, 1);
  const none = await asUser(db, attacker, (tx) => tx.query(`select id from public.medications where user_id = $1`, [patient.id]));
  assert.equal(none.rows.length, 0);
});

// ---------- A4: admin ----------

test('A4: admin não se cadastra como anjo de um paciente', async () => {
  const error = await errorOf(() =>
    asUser(db, admin, (tx) =>
      tx.query(
        `insert into public.guardian_relationships (patient_id, guardian_id, status) values ($1, $2, 'active')`,
        [patient.id, admin.id],
      ),
    ),
  );
  assert.ok(error, 'admin conseguiu se tornar anjo');
});

test('A4: ninguém apaga o log de auditoria', async () => {
  await db.query(`insert into public.audit_logs (user_id, action_type) values ($1, 'teste')`, [admin.id]);
  await asUser(db, admin, (tx) => tx.query(`delete from public.audit_logs`)).catch(() => {});
  const { rows } = await db.query(`select count(*)::int as n from public.audit_logs`);
  assert.ok(rows[0].n >= 1, 'admin apagou o log de auditoria');
});

// ---------- A5: mapa do admin ----------

test('A5: admin_live_locations funciona e registra auditoria', async () => {
  await asUser(db, admin, (tx) => tx.query('select * from public.admin_live_locations()'));
  const { rows } = await db.query(`select count(*)::int as n from public.audit_logs where action_type = 'admin_viewed_locations'`);
  assert.equal(rows[0].n, 1);
});

// ---------- Médios ----------

test('Histórico de localização some para o anjo quando o compartilhamento está desligado', async () => {
  const { rows } = await asUser(db, angel, (tx) => tx.query(`select id from public.location_history where user_id = $1`, [patient.id]));
  assert.equal(rows.length, 0);
});

test('Migração não escreve em storage.buckets (a ferramenta do Lovable recusa)', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../migrations/20261215120000_fase0_seguranca.sql', import.meta.url), 'utf8');
  const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(code, /storage\.buckets/i);
});

test('Migração segue as regras da ferramenta do Lovable (sem mover função nem revogar de authenticated)', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../migrations/20261215120000_fase0_seguranca.sql', import.meta.url), 'utf8');
  const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n').toLowerCase();
  assert.doesNotMatch(code, /set schema/, 'move função de schema');
  assert.doesNotMatch(code, /on all functions/, 'revogação em bloco de funções');
  for (const stmt of code.split(';')) {
    if (/revoke[\s\S]*on function/.test(stmt)) {
      assert.doesNotMatch(stmt, /\bauthenticated\b/, `revoga de authenticated: ${stmt.trim().slice(0, 120)}`);
    }
  }
});

test('A2: usuário logado não roda funções do cron', async () => {
  for (const sql of [
    'select * from public.consultas_de_amanha()',
    'select * from public.registrar_doses_perdidas()',
    'select public.limpar_historico_localizacao()',
  ]) {
    const error = await errorOf(() => asUser(db, attacker, (tx) => tx.query(sql)));
    assert.ok(error, `usuário logado conseguiu executar: ${sql}`);
  }
});

test('Cron (conexão direta) continua rodando as funções agendadas', async () => {
  await db.query('select * from public.consultas_de_amanha()');
  await db.query('select * from public.registrar_doses_perdidas()');
  await db.query('select public.limpar_historico_localizacao()');
});

test('Primeira linha da migração traz o marcador de revisão do cron exigido pelo Lovable', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../migrations/20261215120000_fase0_seguranca.sql', import.meta.url), 'utf8');
  assert.match(sql.split(/\r?\n/)[0], /^-- lovable-cron-fallback-reviewed: \S/);
});

test('Chaves internas são geradas pela própria migração', async () => {
  const { rows } = await db.query(
    `select nome as name, length(valor) as n from private.chaves_internas
     where nome in ('cron_secret', 'action_token_secret') order by nome`,
  );
  assert.deepEqual(rows.map((r) => r.name), ['action_token_secret', 'cron_secret']);
  for (const row of rows) assert.ok(row.n >= 64, `segredo ${row.name} curto demais`);
});

test('Migração não usa o Vault (o agente do Lovable não pode acessá-lo)', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../migrations/20261215120000_fase0_seguranca.sql', import.meta.url), 'utf8');
  const code = sql.split('\n').filter((l) => !l.trim().startsWith('--')).join('\n');
  assert.doesNotMatch(code, /vault\./i);
});

test('Usuários da API não leem a tabela de chaves internas', async () => {
  for (const user of [null, attacker, admin]) {
    const error = await errorOf(() => asUser(db, user, (tx) => tx.query('select * from private.chaves_internas')));
    assert.ok(error, 'usuário da API leu as chaves internas');
  }
});

test('verify_cron_secret confere o segredo e só a service role pode chamar', async () => {
  const { rows: [secret] } = await db.query(`select valor as v from private.chaves_internas where nome = 'cron_secret'`);
  const ok = await asService(db, (tx) => tx.query('select public.verify_cron_secret($1) as ok', [secret.v]));
  assert.equal(ok.rows[0].ok, true);
  const wrong = await asService(db, (tx) => tx.query(`select public.verify_cron_secret('errado') as ok`));
  assert.equal(wrong.rows[0].ok, false);
  for (const user of [null, attacker]) {
    const error = await errorOf(() => asUser(db, user, (tx) => tx.query(`select public.verify_cron_secret('x')`)));
    assert.ok(error, 'usuário da API conseguiu testar o segredo do cron');
  }
});

test('Segredo do botão "Tomei" só é lido pela service role', async () => {
  const svc = await asService(db, (tx) => tx.query('select public.get_action_token_secret() as s'));
  assert.ok(svc.rows[0].s.length >= 64);
  for (const user of [null, attacker]) {
    const error = await errorOf(() => asUser(db, user, (tx) => tx.query('select public.get_action_token_secret()')));
    assert.ok(error, 'usuário da API leu o segredo do botão Tomei');
  }
});

test('Cron envia o segredo x-cron-secret e não há job duplicado de notificações', async () => {
  const { rows } = await db.query(`select jobname, command from cron.job where command ilike '%functions/v1/%'`);
  const names = rows.map((r) => r.jobname).sort();
  assert.deepEqual(names, ['check-missed-doses', 'process-notifications-every-minute']);
  for (const row of rows) assert.match(row.command, /x-cron-secret/);
});

test('Migração pode ser aplicada de novo sem erro (aplicação manual + Lovable)', async () => {
  const { readFileSync } = await import('node:fs');
  const sql = readFileSync(new URL('../migrations/20261215120000_fase0_seguranca.sql', import.meta.url), 'utf8');
  const before = (await db.query(`select nome, valor from private.chaves_internas order by nome`)).rows;
  await db.exec(sql);
  const after = (await db.query(`select nome, valor from private.chaves_internas order by nome`)).rows;
  assert.deepEqual(after, before, 'segredos mudaram ao reaplicar a migração');
});

// ---------- Regressão ----------

test('Paciente continua registrando dose e o estoque é descontado', async () => {
  await asUser(db, patient, (tx) =>
    tx.query(
      `insert into public.medication_logs (medication_id, user_id, scheduled_time, taken_at, status)
       values ($1, $2, now(), now(), 'taken')`,
      [medicationId, patient.id],
    ),
  );
  const { rows } = await db.query(`select stock_quantity from public.medications where id = $1`, [medicationId]);
  assert.equal(rows[0].stock_quantity, 29);
});
