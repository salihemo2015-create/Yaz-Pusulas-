import type { NextFunction, Request, Response } from 'express';
import { getDb } from '../services/db';
import { getSupabaseAdmin, isSupabaseConfigured } from '../services/supabaseClient';
import { verifySessionToken } from '../utils/authCrypto';
import type { Profile, UserRole } from '../../src/shared/types';

export const SESSION_COOKIE_NAME = 'yp_session';

export interface AuthenticatedRequest extends Request {
  user?: Profile;
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE_NAME, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

export function csrfProtection(req: Request, res: Response, next: NextFunction) {
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  if (safeMethods.has(req.method)) {
    next();
    return;
  }

  // Signed file reads or bearer-only requests still pass X-Requested-With in our client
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

export async function resolveUserFromRequest(req: Request): Promise<Profile | null> {
  const authHeader = req.get('authorization');
  const bearerToken = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const cookieToken = typeof req.cookies?.[SESSION_COOKIE_NAME] === 'string' ? req.cookies[SESSION_COOKIE_NAME] : null;
  const token = bearerToken || cookieToken;
  if (!token) return null;

  // 1. Verify HMAC session token
  const payload = verifySessionToken(token);
  if (payload) {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT p.id, p.full_name, p.email, p.role, p.is_active, p.is_demo, p.created_at, p.updated_at,
                cm.class_id, c.name as class_name, c.grade_level
         FROM profiles p
         LEFT JOIN class_memberships cm ON cm.student_id = p.id AND cm.status = 'active'
         LEFT JOIN classes c ON c.id = cm.class_id
         WHERE p.id = ?`
      )
      .get(payload.sub) as
      | {
          id: string;
          full_name: string;
          email: string;
          role: UserRole;
          is_active: number;
          is_demo: number;
          created_at: string;
          updated_at: string;
          class_id: string | null;
          class_name: string | null;
          grade_level: string | null;
        }
      | undefined;

    if (!row || !row.is_active) return null;
    return {
      id: row.id,
      fullName: row.full_name,
      email: row.email,
      role: row.role,
      isActive: Boolean(row.is_active),
      isDemo: Boolean(row.is_demo),
      classId: row.class_id,
      className: row.class_name,
      gradeLevel: row.grade_level,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  // 2. Fallback: verify Supabase Auth JWT if configured
  if (isSupabaseConfigured() && bearerToken) {
    const admin = getSupabaseAdmin();
    if (admin) {
      const { data, error } = await admin.auth.getUser(bearerToken);
      if (!error && data.user) {
        const { data: prof } = await admin
          .from('profiles')
          .select('id, full_name, email, role, is_active, created_at, updated_at')
          .eq('id', data.user.id)
          .single();
        if (prof && prof.is_active) {
          return {
            id: prof.id,
            fullName: prof.full_name,
            email: prof.email,
            role: prof.role as UserRole,
            isActive: prof.is_active,
            createdAt: prof.created_at,
            updatedAt: prof.updated_at,
          };
        }
      }
    }
  }

  return null;
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  try {
    const user = await resolveUserFromRequest(req);
    if (!user) {
      res.status(401).json({ error: 'Bu işlem için oturum açmanız gerekiyor.' });
      return;
    }
    req.user = user;
    next();
  } catch {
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
      res.status(403).json({ error: 'Bu işlem için yetkiniz bulunmuyor.' });
      return;
    }
    next();
  };
}
