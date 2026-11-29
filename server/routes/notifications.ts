import { Router } from 'express';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../middleware/auth';
import {
  createNotification,
  createSupabaseUserClient,
  logActivity,
  requireSupabaseAdmin,
  SupabaseUnavailableError,
} from '../services/supabaseClient';
import {
  getWebPushPublicKey,
  isWebPushConfigured,
  sendSanitizedWebPushToUser,
} from '../services/pushService';
import { PushSubscriptionSchema, TeacherAnnouncementSchema } from '../../src/shared/validation';

const router = Router();

router.get('/push-config', requireAuth, (_req: AuthenticatedRequest, res) => {
  res.json({
    configured: isWebPushConfigured(),
    publicKey: getWebPushPublicKey(),
  });
});

router.post('/push-subscriptions', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = PushSubscriptionSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz push aboneliği verisi.' });
      return;
    }

    const admin = requireSupabaseAdmin();
    const { endpoint, keys } = parsed.data;
    const nowIso = new Date().toISOString();

    const { error } = await admin.from('push_subscriptions').upsert(
      {
        user_id: req.user!.id,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        user_agent: (req.get('user-agent') || '').slice(0, 250) || null,
        last_seen_at: nowIso,
      },
      { onConflict: 'endpoint' }
    );

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }

    await admin.from('user_preferences').upsert(
      {
        user_id: req.user!.id,
        push_enabled: true,
      },
      { onConflict: 'user_id' }
    );

    res.json({ ok: true });
  } catch (err) {
    if (err instanceof SupabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Push aboneliği kaydedilemedi.' });
  }
});

router.delete('/push-subscriptions', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const admin = requireSupabaseAdmin();
    const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint.trim() : '';

    if (endpoint) {
      await admin
        .from('push_subscriptions')
        .delete()
        .eq('user_id', req.user!.id)
        .eq('endpoint', endpoint);
    } else {
      await admin.from('push_subscriptions').delete().eq('user_id', req.user!.id);
    }

    await admin
      .from('user_preferences')
      .upsert({ user_id: req.user!.id, push_enabled: false }, { onConflict: 'user_id' });

    res.json({ ok: true });
  } catch (err) {
    if (err instanceof SupabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Push aboneliği kaldırılamadı.' });
  }
});

router.post('/push-test', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    if (!isWebPushConfigured()) {
      res.status(400).json({
        error: 'Sunucuda Web Push VAPID anahtarları (WEB_PUSH_PUBLIC_KEY / WEB_PUSH_PRIVATE_KEY) tanımlanmamış.',
      });
      return;
    }

    const result = await sendSanitizedWebPushToUser(
      req.user!.id,
      {
        title: 'YazıPusulası Test Bildirimi',
        body: 'Arka plan tarayıcı bildirimleriniz başarıyla çalışıyor.',
        url: '/profil',
        tag: 'yp-push-test',
      },
      { forceTest: true }
    );

    if (result.sent === 0) {
      res.status(400).json({
        error:
          result.skippedReason === 'no_subscriptions'
            ? 'Bu tarayıcı için aktif bildirim aboneliği bulunamadı. Önce bildirim iznini etkinleştirin.'
            : 'Test bildirimi gönderilemedi.',
      });
      return;
    }

    res.json({ ok: true, sent: result.sent, removedExpired: result.removedExpired });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Test bildirimi gönderilemedi.' });
  }
});

router.post('/announce', requireAuth, requireRole('teacher', 'admin'), async (req: AuthenticatedRequest, res) => {
  try {
    const parsed = TeacherAnnouncementSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Geçersiz duyuru verisi.' });
      return;
    }

    const admin = requireSupabaseAdmin();
    const { targetClass, title, message } = parsed.data;

    let classQuery = admin
      .from('classes')
      .select('id, name')
      .eq('teacher_id', req.user!.id);

    if (targetClass !== 'all') {
      classQuery = classQuery.eq('name', targetClass);
    }

    const { data: targetClasses, error: clsErr } = await classQuery;
    if (clsErr) {
      res.status(500).json({ error: clsErr.message });
      return;
    }

    const classIds = (targetClasses ?? []).map((c) => c.id);
    if (classIds.length === 0) {
      res.status(404).json({ error: 'Hedef sınıf bulunamadı.' });
      return;
    }

    const { data: memberships } = await admin
      .from('class_memberships')
      .select('student_id')
      .in('class_id', classIds)
      .eq('status', 'active');

    const studentIds = Array.from(new Set((memberships ?? []).map((m) => String(m.student_id))));

    await Promise.all(
      studentIds.map((studentId) =>
        createNotification(
          studentId,
          `Öğretmen Duyurusu: ${title}`,
          message,
          'teacher_announcement',
          '/bildirimler',
          {
            pushTitle: 'Yeni Öğretmen Duyurusu',
            pushBody: title,
            category: 'announcement',
          }
        )
      )
    );

    await logActivity(req.user!.id, 'teacher_announcement_sent', 'class', targetClass, {
      recipientCount: studentIds.length,
      title,
    });

    res.json({ ok: true, recipientCount: studentIds.length });
  } catch (err) {
    if (err instanceof SupabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Duyuru gönderilemedi.' });
  }
});

router.get('/', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userClient = createSupabaseUserClient(req.accessToken!);
    const { data: rows, error } = await userClient
      .from('notifications')
      .select('*')
      .eq('user_id', req.user!.id)
      .order('created_at', { ascending: false })
      .limit(60);

    if (error) {
      res.status(500).json({ error: error.message });
      return;
    }

    const unreadCount = (rows ?? []).filter((r) => !r.is_read).length;

    res.json({
      unreadCount,
      notifications: (rows ?? []).map((r) => ({
        id: String(r.id),
        userId: String(r.user_id),
        title: String(r.title),
        message: String(r.message),
        type: String(r.type),
        linkUrl: r.link_url ? String(r.link_url) : null,
        isRead: Boolean(r.is_read),
        createdAt: String(r.created_at),
      })),
    });
  } catch (err) {
    if (err instanceof SupabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: err instanceof Error ? err.message : 'Bildirimler yüklenemedi.' });
  }
});

router.post('/:id/read', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userClient = createSupabaseUserClient(req.accessToken!);
    const { error } = await userClient
      .from('notifications')
      .update({ is_read: true })
      .eq('id', req.params.id)
      .eq('user_id', req.user!.id);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof SupabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Bildirim güncellenemedi.' });
  }
});

router.post('/read-all', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const userClient = createSupabaseUserClient(req.accessToken!);
    const { error } = await userClient
      .from('notifications')
      .update({ is_read: true })
      .eq('user_id', req.user!.id);

    if (error) {
      res.status(400).json({ error: error.message });
      return;
    }
    res.json({ ok: true });
  } catch (err) {
    if (err instanceof SupabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(500).json({ error: 'Bildirimler güncellenemedi.' });
  }
});

export default router;
