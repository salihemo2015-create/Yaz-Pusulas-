import React, { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Award,
  BarChart3,
  Bell,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Cpu,
  FileCheck2,
  FileSpreadsheet,
  FolderKanban,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  PenLine,
  ServerCog,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Sun,
  User,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { BrandLogo } from '../ui/Primitives';
import { GeminiChatDrawer } from '../ai/GeminiChatDrawer';

interface NavItem {
  label: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
}

const STUDENT_NAV: NavItem[] = [
  { label: 'Ana Panel', to: '/ogrenci', icon: LayoutDashboard },
  { label: 'Haftalık Ödevler', to: '/ogrenci/odevler', icon: BookOpen },
  { label: 'Teslimlerim', to: '/ogrenci/teslimlerim', icon: FileCheck2 },
  { label: 'Sonuçlarım', to: '/ogrenci/sonuclarim', icon: Award },
  { label: 'Gelişimim', to: '/ogrenci/gelisimim', icon: BarChart3 },
  { label: 'Yazı Geçmişim', to: '/ogrenci/gecmisim', icon: History },
];

const TEACHER_NAV: NavItem[] = [
  { label: 'Öğretmen Paneli', to: '/ogretmen', icon: LayoutDashboard },
  { label: 'Sınıflar ve Kodlar', to: '/ogretmen/siniflar', icon: FolderKanban },
  { label: 'Öğrenciler', to: '/ogretmen/ogrenciler', icon: Users },
  { label: 'Ödev Yönetimi', to: '/ogretmen/odevler', icon: PenLine },
  { label: 'Değerlendirme Kuyruğu', to: '/ogretmen/kuyruk', icon: Cpu },
  { label: 'Sınıf Sıralaması', to: '/ogretmen/siralamalar', icon: Award },
  { label: 'Öğrenci Gelişimi', to: '/ogretmen/ogrenci-gelisimi', icon: BarChart3 },
  { label: 'Raporlar (PDF/CSV)', to: '/ogretmen/raporlar', icon: FileSpreadsheet },
  { label: 'Rubrik Ayarları', to: '/ogretmen/rubrik', icon: SlidersHorizontal },
  { label: 'Yapay Zekâ Ayarları', to: '/ogretmen/yapay-zeka', icon: ShieldCheck },
  { label: 'Genel Ayarlar', to: '/ogretmen/ayarlar', icon: Settings },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, unreadCount, theme, toggleTheme, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);

  const navItems = user?.role === 'teacher' || user?.role === 'admin' ? TEACHER_NAV : STUDENT_NAV;

  const isActivePath = (to: string) => {
    if (to === '/ogrenci' || to === '/ogretmen') {
      return location.pathname === to;
    }
    return location.pathname === to || location.pathname.startsWith(`${to}/`);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/giris');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <div className="flex min-h-screen">
        {/* Desktop Sidebar */}
        <aside
          className={`no-print sticky top-0 hidden h-screen shrink-0 flex-col border-r border-slate-200 bg-white transition-all duration-150 lg:flex dark:border-slate-800 dark:bg-slate-900 ${
            collapsed ? 'w-[72px]' : 'w-[260px]'
          }`}
        >
          <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
            <Link to={user?.role === 'teacher' ? '/ogretmen' : '/ogrenci'} className="overflow-hidden">
              <BrandLogo compact={collapsed} />
            </Link>
            <button
              type="button"
              onClick={() => setCollapsed((c) => !c)}
              aria-label={collapsed ? 'Menüyü genişlet' : 'Menüyü daralt'}
              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100"
            >
              {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
            </button>
          </div>

          <nav className="flex-1 space-y-0.5 overflow-y-auto px-2.5 py-3" aria-label="Ana gezinme">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isActivePath(item.to);
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  title={collapsed ? item.label : undefined}
                  className={`flex items-center gap-3 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-slate-900 text-white dark:bg-sky-600 dark:text-white'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-50'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}

            <div className="my-3 border-t border-slate-200 dark:border-slate-800" />

            <Link
              to="/demo"
              title={collapsed ? 'Canlı Demo (Anlık Okuma)' : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                isActivePath('/demo')
                  ? 'bg-slate-900 text-white dark:bg-sky-600 dark:text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-50'
              }`}
            >
              <Sparkles className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">Canlı Demo (Okuma)</span>}
            </Link>

            <Link
              to="/sistem-durumu"
              title={collapsed ? 'Sistem Durumu ve Kurulum' : undefined}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                isActivePath('/sistem-durumu')
                  ? 'bg-slate-900 text-white dark:bg-sky-600 dark:text-white'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-slate-50'
              }`}
            >
              <ServerCog className="h-4 w-4 shrink-0" />
              {!collapsed && <span className="truncate">Sistem ve Kurulum</span>}
            </Link>
          </nav>

          <div className="border-t border-slate-200 p-3 dark:border-slate-800">
            <button
              type="button"
              onClick={handleLogout}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700 dark:text-slate-300 dark:hover:bg-rose-950/40 dark:hover:text-rose-300"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              {!collapsed && <span>Çıkış Yap</span>}
            </button>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="no-print fixed inset-0 z-50 flex lg:hidden">
            <div className="fixed inset-0 bg-slate-950/50" onClick={() => setMobileOpen(false)} />
            <div className="relative z-10 flex w-72 flex-col bg-white dark:bg-slate-900">
              <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4 dark:border-slate-800">
                <BrandLogo />
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label="Menüyü kapat"
                  className="rounded-md p-2 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="flex-1 space-y-1 overflow-y-auto p-3">
                {navItems.map((item) => {
                  const Icon = item.icon;
                  const active = isActivePath(item.to);
                  return (
                    <Link
                      key={item.to}
                      to={item.to}
                      onClick={() => setMobileOpen(false)}
                      className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium ${
                        active
                          ? 'bg-slate-900 text-white dark:bg-sky-600'
                          : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                      }`}
                    >
                      <Icon className="h-4 w-4 shrink-0" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
                <div className="my-2 border-t border-slate-200 dark:border-slate-800" />
                <Link
                  to="/demo"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <Sparkles className="h-4 w-4 shrink-0" />
                  <span>Canlı Demo (Okuma)</span>
                </Link>
                <Link
                  to="/sistem-durumu"
                  onClick={() => setMobileOpen(false)}
                  className="flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <ServerCog className="h-4 w-4 shrink-0" />
                  <span>Sistem ve Kurulum</span>
                </Link>
              </nav>
              <div className="border-t border-slate-200 p-3 dark:border-slate-800">
                <button
                  type="button"
                  onClick={handleLogout}
                  className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/40"
                >
                  <LogOut className="h-4 w-4 shrink-0" />
                  <span>Çıkış Yap</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Main Viewport */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur sm:px-6 dark:border-slate-800 dark:bg-slate-900/95">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileOpen(true)}
                aria-label="Gezinme menüsünü aç"
                className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="truncate text-sm text-slate-600 dark:text-slate-400">
                <span className="font-medium text-slate-900 dark:text-slate-100">
                  {user?.role === 'teacher' || user?.role === 'admin'
                    ? 'Öğretmen Yönetimi'
                    : `${user?.className || 'Öğrenci Atölyesi'}${user?.studentNumber ? ` · No: ${user.studentNumber}` : ''}`}
                </span>
                <span className="mx-2 text-slate-300 dark:text-slate-700">·</span>
                <span className="hidden sm:inline">Saat Dilimi: Europe/Istanbul</span>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setChatOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-300 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-900 hover:bg-sky-100 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200 dark:hover:bg-sky-900/60"
              >
                <MessageSquareText className="h-4 w-4 text-sky-700 dark:text-sky-400" />
                <span className="hidden sm:inline">Gemini AI Sohbet</span>
                <span className="sm:hidden">AI Sohbet</span>
              </button>

              <button
                type="button"
                onClick={toggleTheme}
                aria-label={theme === 'dark' ? 'Açık temaya geç' : 'Koyu temaya geç'}
                className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
              </button>

              <Link
                to="/bildirimler"
                aria-label={`Bildirimler (${unreadCount} okunmamış)`}
                className="relative rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-sky-600 px-1 font-mono-tabular text-[10px] font-semibold text-white">
                    {unreadCount}
                  </span>
                )}
              </Link>

              <Link
                to="/profil"
                className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
              >
                <User className="h-4 w-4 text-slate-500 dark:text-slate-400" />
                <span className="hidden max-w-[140px] truncate sm:inline">{user?.fullName}</span>
              </Link>
            </div>
          </header>

          <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8">
            {children}
          </main>
        </div>
      </div>

      <GeminiChatDrawer
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        apiEndpoint="/api/evaluations/chat"
      />
    </div>
  );
}
