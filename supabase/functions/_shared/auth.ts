import { createClient, type SupabaseClient, type User } from 'jsr:@supabase/supabase-js@2';

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

export function serviceClient(): SupabaseClient {
  return createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

/**
 * Identifica o usuário que está chamando a função a partir do JWT
 * enviado no header Authorization. Nunca confie em IDs vindos do body.
 */
export async function getCallerUser(req: Request, admin: SupabaseClient): Promise<User | null> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice('Bearer '.length);
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return null;
  return data.user;
}

/** Escapa texto para inserir com segurança em HTML de e-mail. */
export function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * Funções chamadas pelo cron exigem o header `x-cron-secret`.
 * Enquanto o segredo CRON_SECRET não estiver configurado, a chamada passa
 * com aviso no log, para não derrubar os lembretes durante a implantação.
 */
export function isAuthorizedCron(req: Request): boolean {
  const expected = Deno.env.get('CRON_SECRET');
  if (!expected) {
    console.warn('[cron] CRON_SECRET não configurado: chamada aceita sem verificação');
    return true;
  }
  return timingSafeEqual(req.headers.get('x-cron-secret') ?? '', expected);
}

// ---------------------------------------------------------------------
// Token de ação assinado (HMAC): permite que o botão "Tomei" da notificação
// funcione sem sessão, valendo só para aquele remédio, naquele horário,
// daquele usuário, e por tempo limitado.
// ---------------------------------------------------------------------
const ACTION_TOKEN_TTL_MS = 24 * 60 * 60 * 1000;

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message));
  return Array.from(new Uint8Array(signature)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface MedicationAction {
  userId: string;
  medicationId: string;
  scheduledTime: string;
}

function actionMessage(action: MedicationAction, expiresAt: number): string {
  return `mark_taken|${action.userId}|${action.medicationId}|${action.scheduledTime}|${expiresAt}`;
}

/** Gera `<expiraEm>.<assinatura>`, ou null se ACTION_TOKEN_SECRET não estiver configurado. */
export async function signMedicationAction(action: MedicationAction): Promise<string | null> {
  const secret = Deno.env.get('ACTION_TOKEN_SECRET');
  if (!secret) return null;
  const expiresAt = Date.now() + ACTION_TOKEN_TTL_MS;
  return `${expiresAt}.${await hmacHex(secret, actionMessage(action, expiresAt))}`;
}

export async function verifyMedicationAction(action: MedicationAction, token: unknown): Promise<boolean> {
  const secret = Deno.env.get('ACTION_TOKEN_SECRET');
  if (!secret || typeof token !== 'string') return false;
  const [expiresRaw, signature] = token.split('.');
  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now() || !signature) return false;
  return timingSafeEqual(signature, await hmacHex(secret, actionMessage(action, expiresAt)));
}

/** Verifica se `guardianId` é anjo ativo de `patientId`. */
export async function isGuardianOf(admin: SupabaseClient, guardianId: string, patientId: string) {
  const { data, error } = await admin.rpc('is_guardian_of', {
    _guardian_id: guardianId,
    _patient_id: patientId,
  });
  return !error && !!data;
}
