import * as webpush from 'web-push';
import { getSupabaseAdmin } from './supabaseClient';
import { sanitizePushPayload } from '../../src/shared/validation';

let configuredSignature = '';

export function isWebPushConfigured(): boolean {
  return Boolean(
    process.env.WEB_PUSH_PUBLIC_KEY?.trim() &&
      process.env.WEB_PUSH_PRIVATE_KEY?.trim()
  );
}

export function getWebPushPublicKey(): string | null {
  return process.env.WEB_PUSH_PUBLIC_KEY?.trim() || null;
}

function ensureVapidConfigured(): boolean {
  const pub = process.env.WEB_PUSH_PUBLIC_KEY?.trim();
  const priv = process.env.WEB_PUSH_PRIVATE_KEY?.trim();
  if (!pub || !priv) return false;
  const subject = process.env.WEB_PUSH_SUBJECT?.trim() || 'mailto:destek@yazipusulasi.local';
  const sig = `${subject}|${pub}|${priv.slice(0, 8)}`;
  if (configuredSignature !== sig) {
    webpush.setVapidDetails(subject, pub, priv);
    configuredSignature = sig;
  }
  return true;
}

export type PushCategory = 'assignment' | 'result' | 'announcement' | 'general';

export async function sendSanitizedWebPushToUser(
  userId: string,
  payload: { title: string; body: string; url?: string | null; tag?: string | null },
  options?: { category?: PushCategory; forceTest?: boolean }
): Promise<{ sent: number; removedExpired: number; skippedReason?: string }> {
  if (!ensureVapidConfigured()) {
    return { sent: 0, removedExpired: 0, skippedReason: 'vapid_not_configured' };
  }

  const admin = getSupabaseAdmin();
  if (!admin) {
    return { sent: 0, removedExpired: 0, skippedReason: 'supabase_unconfigured' };
  }

  // Respect user's personal notification preferences unless explicitly testing
  if (!options?.forceTest) {
    const { data: pref } = await admin
      .from('user_preferences')
      .select('push_enabled, assignment_reminders, result_notifications, teacher_announcements')
      .eq('user_id', userId)
      .maybeSingle();

    if (pref) {
      if (pref.push_enabled === false) {
        return { sent: 0, removedExpired: 0, skippedReason: 'push_disabled_by_user' };
      }
      const cat = options?.category || 'general';
      if (cat === 'assignment' && pref.assignment_reminders === false) {
        return { sent: 0, removedExpired: 0, skippedReason: 'category_disabled' };
      }
      if (cat === 'result' && pref.result_notifications === false) {
        return { sent: 0, removedExpired: 0, skippedReason: 'category_disabled' };
      }
      if (cat === 'announcement' && pref.teacher_announcements === false) {
        return { sent: 0, removedExpired: 0, skippedReason: 'category_disabled' };
      }
    }
  }

  const { data: subscriptions, error } = await admin
    .from('push_subscriptions')
    .select('id, endpoint, p256dh, auth')
    .eq('user_id', userId);

  if (error || !subscriptions || subscriptions.length === 0) {
    return { sent: 0, removedExpired: 0, skippedReason: 'no_subscriptions' };
  }

  const cleanPayload = JSON.stringify(sanitizePushPayload(payload));
  let sent = 0;
  let removedExpired = 0;

  await Promise.all(
    subscriptions.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: String(sub.endpoint),
            keys: {
              p256dh: String(sub.p256dh),
              auth: String(sub.auth),
            },
          },
          cleanPayload,
          { TTL: 60 * 60 * 12 }
        );
        sent += 1;
      } catch (err: unknown) {
        const statusCode =
          typeof err === 'object' && err !== null && 'statusCode' in err
            ? Number((err as { statusCode?: unknown }).statusCode)
            : 0;
        if (statusCode === 404 || statusCode === 410) {
          await admin.from('push_subscriptions').delete().eq('id', sub.id);
          removedExpired += 1;
        }
      }
    })
  );

  return { sent, removedExpired };
}
