import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, setInMemoryAuthToken } from '../services/api';
import {
  getExistingPushSubscription,
  getNotificationPermissionState,
  serializePushSubscription,
  unsubscribeBrowserFromPush,
} from '../services/pushClient';
import type { BootstrapStatus, Profile, SystemStatus, ThemeMode, UserPreferences } from '../shared/types';

const DEFAULT_PREFERENCES: UserPreferences = {
  theme: 'system',
  pushEnabled: false,
  assignmentReminders: true,
  resultNotifications: true,
  teacherAnnouncements: true,
  fontScale: 'normal',
  highContrast: false,
  reducedMotion: false,
};

function readStoredPreferences(): UserPreferences {
  try {
    const raw = window.localStorage.getItem('yp_preferences');
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<UserPreferences>;
      return {
        theme:
          parsed.theme === 'light' || parsed.theme === 'dark' || parsed.theme === 'system'
            ? parsed.theme
            : DEFAULT_PREFERENCES.theme,
        pushEnabled: Boolean(parsed.pushEnabled),
        assignmentReminders: parsed.assignmentReminders ?? true,
        resultNotifications: parsed.resultNotifications ?? true,
        teacherAnnouncements: parsed.teacherAnnouncements ?? true,
        fontScale: parsed.fontScale === 'large' ? 'large' : 'normal',
        highContrast: Boolean(parsed.highContrast),
        reducedMotion: Boolean(parsed.reducedMotion),
      };
    }
    const legacyTheme = window.localStorage.getItem('yp_theme');
    if (legacyTheme === 'dark' || legacyTheme === 'light') {
      return { ...DEFAULT_PREFERENCES, theme: legacyTheme };
    }
  } catch {
    // ignore storage failures
  }
  return DEFAULT_PREFERENCES;
}

function resolveEffectiveTheme(mode: ThemeMode): 'light' | 'dark' {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

interface AuthContextValue {
  user: Profile | null;
  bootstrapStatus: BootstrapStatus | null;
  systemStatus: SystemStatus | null;
  preferences: UserPreferences;
  unreadCount: number;
  loading: boolean;
  theme: 'light' | 'dark';
  themeMode: ThemeMode;
  toggleTheme: () => void;
  setThemeMode: (mode: ThemeMode) => Promise<void>;
  updatePreferences: (patch: Partial<UserPreferences>) => Promise<UserPreferences>;
  refreshBootstrapStatus: () => Promise<BootstrapStatus | null>;
  refreshSystemStatus: () => Promise<SystemStatus | null>;
  refreshMe: () => Promise<Profile | null>;
  refreshNotifications: () => Promise<void>;
  login: (email: string, password: string, classId?: string) => Promise<Profile>;
  teacherLogin: (email: string, password: string) => Promise<Profile>;
  teacherResetPassword: (payload: {
    email: string;
    bootstrapSecret: string;
    newPassword: string;
  }) => Promise<{ profile: Profile; message: string }>;
  registerStudent: (payload: {
    fullName: string;
    email: string;
    password: string;
    studentNumber: string;
    gradeLevel: string;
    classId?: string;
    joinCode?: string;
  }) => Promise<Profile>;
  bootstrapTeacher: (payload: {
    fullName: string;
    email: string;
    password: string;
    className: string;
    gradeLevel: string;
    bootstrapSecret: string;
  }) => Promise<Profile>;
  resetAllUsers: (bootstrapSecret: string) => Promise<{ deletedUsers: number; message: string }>;
  logout: () => Promise<void>;
  setUser: React.Dispatch<React.SetStateAction<Profile | null>>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null);
  const [bootstrapStatus, setBootstrapStatus] = useState<BootstrapStatus | null>(null);
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences>(readStoredPreferences);
  const [effectiveTheme, setEffectiveTheme] = useState<'light' | 'dark'>(() =>
    resolveEffectiveTheme(readStoredPreferences().theme)
  );
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const applyDomPreferences = () => {
      const resolved = resolveEffectiveTheme(preferences.theme);
      setEffectiveTheme(resolved);
      const root = document.documentElement;
      root.classList.toggle('dark', resolved === 'dark');
      root.classList.toggle('a11y-large-text', preferences.fontScale === 'large');
      root.classList.toggle('a11y-high-contrast', Boolean(preferences.highContrast));
      root.classList.toggle('a11y-reduce-motion', Boolean(preferences.reducedMotion));
    };

    applyDomPreferences();

    try {
      window.localStorage.setItem('yp_preferences', JSON.stringify(preferences));
      window.localStorage.setItem('yp_theme', resolveEffectiveTheme(preferences.theme));
    } catch {
      // ignore storage failures
    }

    if (preferences.theme !== 'system' || typeof window.matchMedia !== 'function') {
      return;
    }

    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const listener = () => applyDomPreferences();
    mq.addEventListener('change', listener);
    return () => mq.removeEventListener('change', listener);
  }, [preferences]);

  const refreshBootstrapStatus = useCallback(async () => {
    try {
      const status = await apiRequest<BootstrapStatus>('/api/system/bootstrap-status');
      setBootstrapStatus(status);
      return status;
    } catch {
      return null;
    }
  }, []);

  const refreshSystemStatus = useCallback(async () => {
    try {
      const status = await apiRequest<SystemStatus>('/api/system/status');
      setSystemStatus(status);
      return status;
    } catch {
      setSystemStatus(null);
      return null;
    }
  }, []);

  const syncServerPreferences = useCallback(async () => {
    try {
      const data = await apiRequest<{ preferences: UserPreferences }>('/api/auth/preferences');
      if (data?.preferences) {
        setPreferences(data.preferences);
      }
    } catch {
      // keep local preferences if unavailable
    }
  }, []);

  const syncExistingPushSubscription = useCallback(async () => {
    try {
      if (getNotificationPermissionState() !== 'granted') return;
      const sub = await getExistingPushSubscription();
      if (!sub) return;
      const serialized = serializePushSubscription(sub);
      if (!serialized) return;
      await apiRequest('/api/notifications/push-subscriptions', {
        method: 'POST',
        body: JSON.stringify(serialized),
      });
    } catch {
      // non-fatal background sync
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const data = await apiRequest<{ unreadCount: number }>('/api/notifications');
      setUnreadCount(data.unreadCount);
    } catch {
      // unauthenticated or offline
    }
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      const res = await apiRequest<{ user: Profile | null }>('/api/auth/me');
      setUser(res.user);
      return res.user;
    } catch {
      setUser(null);
      return null;
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const [, currentUser] = await Promise.all([refreshBootstrapStatus(), refreshMe()]);
      if (!active) return;
      if (currentUser) {
        await syncServerPreferences();
        if (currentUser.role === 'teacher' || currentUser.role === 'admin') {
          await refreshSystemStatus();
        }
        void syncExistingPushSubscription();
      } else {
        setSystemStatus(null);
      }
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [refreshBootstrapStatus, refreshMe, refreshSystemStatus, syncServerPreferences, syncExistingPushSubscription]);

  useEffect(() => {
    if (!user) {
      setUnreadCount(0);
      return;
    }
    void refreshNotifications();
    const timer = setInterval(() => {
      void refreshNotifications();
    }, 30_000);
    return () => clearInterval(timer);
  }, [user, refreshNotifications]);

  const updatePreferences = useCallback(
    async (patch: Partial<UserPreferences>): Promise<UserPreferences> => {
      const optimistic: UserPreferences = {
        ...preferences,
        ...patch,
      };
      setPreferences(optimistic);

      if (!user) {
        return optimistic;
      }

      const res = await apiRequest<{ preferences: UserPreferences }>('/api/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      if (res?.preferences) {
        setPreferences(res.preferences);
        return res.preferences;
      }
      return optimistic;
    },
    [preferences, user]
  );

  const setThemeMode = useCallback(
    async (mode: ThemeMode) => {
      await updatePreferences({ theme: mode });
    },
    [updatePreferences]
  );

  const toggleTheme = useCallback(() => {
    const nextMode: ThemeMode = effectiveTheme === 'dark' ? 'light' : 'dark';
    void updatePreferences({ theme: nextMode });
  }, [effectiveTheme, updatePreferences]);

  const login = useCallback(
    async (email: string, password: string, classId?: string) => {
      const res = await apiRequest<{ token: string; user: Profile }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, ...(classId ? { classId } : {}) }),
      });
      setInMemoryAuthToken(res.token);
      setUser(res.user);
      setSystemStatus(null);
      await syncServerPreferences();
      void syncExistingPushSubscription();
      return res.user;
    },
    [syncExistingPushSubscription, syncServerPreferences]
  );

  const teacherLogin = useCallback(
    async (email: string, password: string) => {
      const res = await apiRequest<{ token: string; user: Profile }>('/api/auth/teacher-login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setInMemoryAuthToken(res.token);
      setUser(res.user);
      await Promise.all([refreshBootstrapStatus(), refreshSystemStatus(), syncServerPreferences()]);
      void syncExistingPushSubscription();
      return res.user;
    },
    [refreshBootstrapStatus, refreshSystemStatus, syncExistingPushSubscription, syncServerPreferences]
  );

  const teacherResetPassword = useCallback(
    async (payload: { email: string; bootstrapSecret: string; newPassword: string }) => {
      const res = await apiRequest<{ token: string; user: Profile; message: string }>(
        '/api/auth/teacher-reset-password',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      setInMemoryAuthToken(res.token);
      setUser(res.user);
      await Promise.all([refreshBootstrapStatus(), refreshSystemStatus(), syncServerPreferences()]);
      return { profile: res.user, message: res.message };
    },
    [refreshBootstrapStatus, refreshSystemStatus, syncServerPreferences]
  );

  const registerStudent = useCallback(
    async (payload: {
      fullName: string;
      email: string;
      password: string;
      studentNumber: string;
      gradeLevel: string;
      classId?: string;
      joinCode?: string;
    }) => {
      const res = await apiRequest<{ token: string; user: Profile }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setInMemoryAuthToken(res.token);
      setUser(res.user);
      setSystemStatus(null);
      await Promise.all([refreshBootstrapStatus(), syncServerPreferences()]);
      void syncExistingPushSubscription();
      return res.user;
    },
    [refreshBootstrapStatus, syncExistingPushSubscription, syncServerPreferences]
  );

  const bootstrapTeacher = useCallback(
    async (payload: {
      fullName: string;
      email: string;
      password: string;
      className: string;
      gradeLevel: string;
      bootstrapSecret: string;
    }) => {
      const res = await apiRequest<{ token: string; user: Profile }>('/api/auth/bootstrap-teacher', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setInMemoryAuthToken(res.token);
      setUser(res.user);
      await Promise.all([refreshBootstrapStatus(), refreshSystemStatus(), syncServerPreferences()]);
      return res.user;
    },
    [refreshBootstrapStatus, refreshSystemStatus, syncServerPreferences]
  );

  const resetAllUsers = useCallback(
    async (bootstrapSecret: string) => {
      const res = await apiRequest<{ ok: boolean; deletedUsers: number; message: string }>('/api/auth/reset-users', {
        method: 'POST',
        body: JSON.stringify({ bootstrapSecret }),
      });
      setInMemoryAuthToken(null);
      setUser(null);
      setSystemStatus(null);
      setUnreadCount(0);
      await refreshBootstrapStatus();
      return { deletedUsers: res.deletedUsers, message: res.message };
    },
    [refreshBootstrapStatus]
  );

  const logout = useCallback(async () => {
    const pushEndpoint = await unsubscribeBrowserFromPush().catch(() => null);
    try {
      await apiRequest('/api/auth/logout', {
        method: 'POST',
        body: JSON.stringify(pushEndpoint ? { pushEndpoint } : {}),
      });
    } finally {
      setInMemoryAuthToken(null);
      setUser(null);
      setSystemStatus(null);
      setUnreadCount(0);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        bootstrapStatus,
        systemStatus,
        preferences,
        unreadCount,
        loading,
        theme: effectiveTheme,
        themeMode: preferences.theme,
        toggleTheme,
        setThemeMode,
        updatePreferences,
        refreshBootstrapStatus,
        refreshSystemStatus,
        refreshMe,
        refreshNotifications,
        login,
        teacherLogin,
        teacherResetPassword,
        registerStudent,
        bootstrapTeacher,
        resetAllUsers,
        logout,
        setUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
