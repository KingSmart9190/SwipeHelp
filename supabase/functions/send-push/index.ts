// SwipeHelp: send-push
// Sends each new notification to the phones and computers its owner turned notifications on for.
//
// A Database Webhook calls it whenever a row is inserted into public.notifications (see the
// README, "Phone notifications"). It needs these secrets (Edge Functions → Secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY  the key pair; the public half is also in frontend/js/config.js
//   PUSH_WEBHOOK_SECRET                  any long random text; the webhook sends it in x-push-secret
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.
// Deploy it with "Verify JWT" turned off: the webhook secret is checked here instead.
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'npm:@supabase/supabase-js@2';

const env = (name: string) => {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing secret ${name}`);
  return value;
};

webpush.setVapidDetails('https://swipehelp.netlify.app', env('VAPID_PUBLIC_KEY'), env('VAPID_PRIVATE_KEY'));
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

Deno.serve(async req => {
  if (req.method !== 'POST' || req.headers.get('x-push-secret') !== env('PUSH_WEBHOOK_SECRET')) {
    return new Response('Not allowed', { status: 401 });
  }
  const { type, table, record } = await req.json().catch(() => ({}));
  if (type !== 'INSERT' || table !== 'notifications' || !record?.user_id) {
    return new Response('Ignored', { status: 200 });
  }

  const { data: devices, error } = await db.from('push_subscriptions')
    .select('endpoint, p256dh, auth').eq('user_id', record.user_id);
  if (error) return new Response(error.message, { status: 500 });

  /* What the phone shows; tapping it opens the app at the notification */
  const payload = JSON.stringify({
    title: record.title,
    body: record.body || '',
    tag: `note-${record.id}`,
    url: `/?note=${record.id}`,
  });
  let sent = 0;
  await Promise.all((devices || []).map(async d => {
    try {
      await webpush.sendNotification({ endpoint: d.endpoint, keys: { p256dh: d.p256dh, auth: d.auth } }, payload, { TTL: 60 * 60 * 24 });
      sent++;
    } catch (err) {
      /* The browser dropped this subscription (uninstalled, or notifications blocked): forget it */
      const status = (err as { statusCode?: number }).statusCode;
      if (status === 404 || status === 410) await db.from('push_subscriptions').delete().eq('endpoint', d.endpoint);
    }
  }));
  return new Response(JSON.stringify({ sent }), { headers: { 'Content-Type': 'application/json' } });
});
