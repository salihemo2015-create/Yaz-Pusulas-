import { Router } from 'express';
import { requireAuth, type AuthenticatedRequest } from '../middleware/auth';
import { createSupabaseUserClient, SupabaseUnavailableError } from '../services/supabaseClient';

const router = Router();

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
