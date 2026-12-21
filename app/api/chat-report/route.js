import { createClient } from '@/utils/supabase/server';
import { reportReasons } from '@/src/components/reportReasons';

const cooldown = new Map();
const fail = (status) => Response.json({ sent: false }, { status });

export async function POST(request) {
  if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') return fail(415);
  const input = await request.json().catch(() => null);
  if (!reportReasons.includes(input?.reason) || typeof input.details !== 'string' ||
      input.details.length > 1500 || !['number', 'string'].includes(typeof input.conversationId) ||
      !/^[a-zA-Z0-9-]{1,80}$/.test(input.conversationId)) return fail(400);

  const db = await createClient();
  const { data: { user } } = await db.auth.getUser();
  if (!user) return fail(401);
  const { data: chat } = await db.from('conversations').select('id, match_id')
    .eq('id', input.conversationId).maybeSingle();
  if (!chat) return fail(403);
  const { data: match } = await db.from('user_matches')
    .select('requester_id, target_id').eq('id', chat.match_id).maybeSingle();
  if (!match || ![match.requester_id, match.target_id].includes(user.id)) return fail(403);

  const contact = match.requester_id === user.id ? match.target_id : match.requester_id;
  const { data: profile } = await db.from('profiles').select('full_name').eq('id', contact).maybeSingle();
  const to = process.env.SUPPORT_REPORT_EMAIL;
  const subject = 'IndaSocial | Reporte de seguridad';
  const text = [
    new Date().toISOString(), 'Usuario que reporta: ' + user.id,
    'Contacto: ' + (profile?.full_name || 'Usuario') + ' (' + contact + ')',
    'Conversación: ' + chat.id, 'Match: ' + chat.match_id,
    'Motivo: ' + input.reason, 'Descripción: ' + input.details.trim(),
  ].join('\n');
  if (!to) return fail(503);
  const from = process.env.RESEND_FROM_EMAIL;
  const key = process.env.RESEND_API_KEY;
  if (!from || !key) {
    return Response.json({ sent: false, draft: { to, subject, text } }, { status: 503 });
  }

  const now = Date.now();
  for (const [id, until] of cooldown) if (until <= now) cooldown.delete(id);
  if (cooldown.has(user.id)) return fail(429);
  cooldown.set(user.id, now + 30000);
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok || !(await response.json()).id) return fail(502);
    return Response.json({ sent: true });
  } catch {
    return fail(502);
  }
}
