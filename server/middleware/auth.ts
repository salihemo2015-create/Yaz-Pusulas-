import type { NextFunction, Request, Response } from 'express';
import {
  getSupabaseAdmin,
  getSupabaseAnon,
  isMissingColumnError,
  isSupabaseConfigured,
  logActivity,
  SupabaseUnavailableError,
} from '../services/supabaseClient';
import type { Profile, UserRole } from '../../src/shared/types';

export function isAhmetHoca(user: Pick<Profile, 'role' | 'email'> | null | undefined): boolean {
  if (!user) return false;
  if (user.role !== 'teacher' && user.role !== 'admin') return false;
  const configuredEmail = process.env.INITIAL_TEACHER_EMAIL?.trim().toLowerCase();
  if (configuredEmail) {
    return (user.email || '').trim().toLowerCase() === configuredEmail;
  }
  return true;
}

export const ACCESS_COOKIE_NAME = 'yp_sb_access';
export const REFRESH_COOKIE_NAME = 'yp_sb_refresh';

export interface AuthenticatedRequest extends Request {
  user?: Profile;
  accessToken?: string;
}

const COOKIE_BASE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: 'none' as const,
  partitioned: true,
  path: '/',
};

export function setSupabaseSessionCookies(res: Response, accessToken: string, refreshToken?: string | null) {
  res.cookie(ACCESS_COOKIE_NAME, accessToken, {
    ...COOKIE_BASE_OPTIONS,
    maxAge: 60 * 60 * 1000, // 1 hour access cookie
  });
  if (refreshToken) {
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      ...COOKIE_BASE_OPTIONS,
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days refresh cookie
    });
  }
}

export function clearSupabaseSessionCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE_NAME, COOKIE_BASE_OPTIONS);
  res.clearCookie(REFRESH_COOKIE_NAME, COOKIE_BASE_OPTIONS);
  // Also clear legacy cookie name if present in browser
  res.clearCookie('yp_session', COOKIE_BASE_OPTIONS);
}

export function csrfProtection(req: Request, res: Response, next: NextFunction) {
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  if (safeMethods.has(req.method)) {
    next();
    return;
  }

  const hasCustomHeader = req.get('x-requested-with') === 'Yazipusulasi-Client';
  const hasBearer = (req.get('authorization') || '').startsWith('Bearer ');
  if (hasCustomHeader || hasBearer) {
    next();
    return;
  }

  const origin = req.get('origin');
  const host = req.get('x-forwarded-host') || req.get('host');
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
      // fall through to 403
    }
  }

  res.status(403).json({ error: 'Güvenlik doğrulaması başarısız (CSRF koruması).' });
}

export async function loadUserProfile(userId: string): Promise<Profile | null> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    throw new SupabaseUnavailableError();
  }

  let { data: prof, error } = await admin
    .from('profiles')
    .select('id, full_name, email, grade_level, student_number, role, is_active, created_at, updated_at')
    .eq('id', userId)
    .maybeSingle();

  if (error && isMissingColumnError(error, 'student_number')) {
    const fallbackRes = await admin
      .from('profiles')
      .select('id, full_name, email, grade_level, role, is_active, created_at, updated_at')
      .eq('id', userId)
      .maybeSingle();
    error = fallbackRes.error;
    prof = fallbackRes.data ? { ...fallbackRes.data, student_number: null } : null;
  }

  if (error) {
    throw new Error(`Profil okunamadı: ${error.message}`);
  }
  if (!prof || !prof.is_active) return null;

  let studentNumber: string | null = prof.student_number ? String(prof.student_number) : null;
  if (!studentNumber && prof.role === 'student') {
    const { data: authUserRes } = await admin.auth.admin.getUserById(userId).catch(() => ({ data: { user: null } }));
    const metaNum = authUserRes?.user?.user_metadata?.student_number;
    if (typeof metaNum === 'string' && metaNum.trim()) {
      studentNumber = metaNum.trim();
    }
  }

  let classId: string | null = null;
  let className: string | null = null;
  let gradeLevel: string | null = prof.grade_level ?? null;

  if (prof.role === 'student') {
    const { data: membership } = await admin
      .from('class_memberships')
      .select('class_id, classes(name, grade_level)')
      .eq('student_id', prof.id)
      .eq('status', 'active')
      .limit(1)
      .maybeSingle();

    if (membership) {
      classId = membership.class_id;
      const cls = Array.isArray(membership.classes) ? membership.classes[0] : membership.classes;
      if (cls) {
        className = cls.name ?? null;
        if (!gradeLevel) gradeLevel = cls.grade_level ?? null;
      }
    }
  }

  return {
    id: prof.id,
    fullName: prof.full_name,
    email: prof.email,
    role: prof.role as UserRole,
    isActive: Boolean(prof.is_active),
    canUseAiTools: isAhmetHoca({ role: prof.role as UserRole, email: prof.email }),
    classId,
    className,
    gradeLevel,
    studentNumber,
    createdAt: prof.created_at,
    updatedAt: prof.updated_at,
  };
}

export async function resolveAuthFromRequest(
  req: Request,
  res?: Response
): Promise<{ user: Profile; accessToken: string } | null> {
  if (!isSupabaseConfigured()) {
    throw new SupabaseUnavailableError();
  }

  const admin = getSupabaseAdmin()!;
  const anon = getSupabaseAnon()!;

  const authHeader = req.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const cookieAccess = typeof req.cookies?.[ACCESS_COOKIE_NAME] === 'string' ? req.cookies[ACCESS_COOKIE_NAME] : null;
  const cookieRefresh = typeof req.cookies?.[REFRESH_COOKIE_NAME] === 'string' ? req.cookies[REFRESH_COOKIE_NAME] : null;

  let activeToken = bearerToken || cookieAccess;

  if (activeToken) {
    const { data, error } = await admin.auth.getUser(activeToken);
    if (!error && data.user) {
      const profile = await loadUserProfile(data.user.id);
      if (!profile) return null;
      return { user: profile, accessToken: activeToken };
    }
  }

  // Attempt transparent Supabase session refresh if refresh cookie exists
  if (cookieRefresh) {
    const { data: refreshed, error: refreshErr } = await anon.auth.refreshSession({
      refresh_token: cookieRefresh,
    });
    if (!refreshErr && refreshed.session && refreshed.user) {
      activeToken = refreshed.session.access_token;
      if (res) {
        setSupabaseSessionCookies(res, refreshed.session.access_token, refreshed.session.refresh_token);
      }
      const profile = await loadUserProfile(refreshed.user.id);
      if (!profile) return null;
      return { user: profile, accessToken: activeToken };
    }
  }

  return null;
}

export async function resolveUserFromRequest(req: Request, res?: Response): Promise<Profile | null> {
  const auth = await resolveAuthFromRequest(req, res);
  return auth?.user ?? null;
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const auth = await resolveAuthFromRequest(req, res);
    if (!auth) {
      res.status(401).json({ error: 'Bu işlem için oturum açmanız gerekiyor.' });
      return;
    }
    req.user = auth.user;
    req.accessToken = auth.accessToken;
    next();
  } catch (err) {
    if (err instanceof SupabaseUnavailableError) {
      res.status(503).json({ error: err.message });
      return;
    }
    res.status(401).json({ error: 'Oturum doğrulanamadı.' });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Oturum açmanız gerekiyor.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      void logActivity(req.user.id, 'unauthorized_role_access_attempt', 'route', req.originalUrl, {
        role: req.user.role,
        method: req.method,
        requiredRoles: roles,
      });
      res.status(403).json({ error: 'Bu işlem için yetkiniz bulunmuyor.' });
      return;
    }
    next();
  };
}

export function requireAhmetHoca(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    res.status(401).json({ error: 'Bu yapay zekâ aracı için oturum açmanız gerekiyor.' });
    return;
  }
  if (!isAhmetHoca(req.user)) {
    void logActivity(req.user.id, 'unauthorized_ai_access_attempt', 'route', req.originalUrl, {
      role: req.user.role,
      method: req.method,
    });
    res.status(403).json({
      error: 'Yapay zekâ sohbeti ve canlı demo araçlarına yalnızca yetkili öğretmen (Ahmet Hoca) erişebilir.',
    });
    return;
  }
  next();
}

