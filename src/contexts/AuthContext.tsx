import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiRequest, setInMemoryAuthToken } from '../services/api';
import type { Profile, SystemStatus } from '../shared/types';

interface AuthContextValue {
  user: Profile | null;
  systemStatus: SystemStatus | null;
  unreadCount: number;
  loading: boolean;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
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
  const [systemStatus, setSystemStatus] = useState<SystemStatus | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return window.localStorage.getItem('yp_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('yp_theme', theme);
    } catch {
      // ignore storage failure
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const refreshSystemStatus = useCallback(async () => {
    try {
      const status = await apiRequest<SystemStatus>('/api/system/status');
      setSystemStatus(status);
      return status;
    } catch {
      return null;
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
      await Promise.all([refreshSystemStatus(), refreshMe()]);
      if (active) setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, [refreshSystemStatus, refreshMe]);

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

  const login = useCallback(async (email: string, password: string, classId?: string) => {
    const res = await apiRequest<{ token: string; user: Profile }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password, ...(classId ? { classId } : {}) }),
    });
    setInMemoryAuthToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const teacherLogin = useCallback(
    async (email: string, password: string) => {
      const res = await apiRequest<{ token: string; user: Profile }>('/api/auth/teacher-login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setInMemoryAuthToken(res.token);
      setUser(res.user);
      await refreshSystemStatus();
      return res.user;
    },
    [refreshSystemStatus]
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
      await refreshSystemStatus();
      return { profile: res.user, message: res.message };
    },
    [refreshSystemStatus]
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
      await refreshSystemStatus();
      return res.user;
    },
    [refreshSystemStatus]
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
      await refreshSystemStatus();
      return res.user;
    },
    [refreshSystemStatus]
  );

  const resetAllUsers = useCallback(
    async (bootstrapSecret: string) => {
      const res = await apiRequest<{ ok: boolean; deletedUsers: number; message: string }>('/api/auth/reset-users', {
        method: 'POST',
        body: JSON.stringify({ bootstrapSecret }),
      });
      setInMemoryAuthToken(null);
      setUser(null);
      setUnreadCount(0);
      await refreshSystemStatus();
      return { deletedUsers: res.deletedUsers, message: res.message };
    },
    [refreshSystemStatus]
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } finally {
      setInMemoryAuthToken(null);
      setUser(null);
      setUnreadCount(0);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        systemStatus,
        unreadCount,
        loading,
        theme,
        toggleTheme,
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
