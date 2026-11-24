import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../services/api';
import { AlertBanner, BrandLogo } from '../../components/ui/Primitives';

const AUTH_SHOWCASE_IMG = '/src/assets/images/auth_editorial_study_1795540915752.jpg';

function AuthSplitLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { systemStatus, demoLogin } = useAuth();
  const navigate = useNavigate();
  const [imgError, setImgError] = useState(false);
  const [demoLoading, setDemoLoading] = useState<'teacher' | 'student' | null>(null);
  const [demoErr, setDemoErr] = useState<string | null>(null);

  const handleDemo = async (role: 'teacher' | 'student') => {
    setDemoErr(null);
    setDemoLoading(role);
    try {
      const u = await demoLogin(role);
      navigate(u.role === 'teacher' ? '/ogretmen' : '/ogrenci');
    } catch (err) {
      setDemoErr(err instanceof Error ? err.message : 'Demo oturumu başlatılamadı.');
    } finally {
      setDemoLoading(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 lg:grid lg:grid-cols-12">
      {/* Left Editorial Panel */}
      <div className="hidden flex-col justify-between border-r border-slate-200 bg-white p-10 lg:col-span-5 lg:flex dark:border-slate-800 dark:bg-slate-900">
        <div>
          <Link to="/giris">
            <BrandLogo />
          </Link>
          <h2 className="mt-8 font-editorial text-3xl font-semibold leading-tight text-slate-900 dark:text-slate-50">
            Türkçe yazı atölyesinde disiplin, geri bildirim ve ölçülebilir gelişim.
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Altı günlük haftalık teslim takvimi, A4 belge düzeni, altı düşünceyi geliştirme yolu analizi ve öğretmen onaylı değerlendirme tek çatı altında.
          </p>
        </div>

        <div className="my-6 overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-800 dark:bg-slate-800">
          {!imgError ? (
            <img
              src={AUTH_SHOWCASE_IMG}
              alt="Türkçe yazı defteri ve pirinç pusula"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="aspect-[4/3] w-full object-cover"
            />
          ) : (
            <div className="flex aspect-[4/3] flex-col items-center justify-center bg-gradient-to-br from-slate-100 to-sky-50 p-6 text-center dark:from-slate-800 dark:to-slate-900">
              <BookOpen className="h-10 w-10 text-sky-700 dark:text-sky-400" />
              <p className="mt-2 font-editorial text-lg font-semibold text-slate-800 dark:text-slate-100">
                YazıPusulası Atölyesi
              </p>
            </div>
          )}
        </div>

        <div className="space-y-3 border-t border-slate-200 pt-5 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Veritabanı: {systemStatus?.mode === 'supabase' ? 'Supabase PostgreSQL' : 'Yerel SQLite (Önizleme)'}</span>
            <Link to="/sistem-durumu" className="font-medium text-sky-700 hover:underline dark:text-sky-400">
              Sistem Durumu
            </Link>
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Hızlı İnceleme (Açıkça İşaretli Demo Modu)
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Örnek sınıf verileriyle öğretmen veya öğrenci panelini hemen deneyebilirsiniz.
            </p>
            {demoErr && <p className="mt-1 text-xs text-rose-600">{demoErr}</p>}
            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                disabled={demoLoading !== null}
                onClick={() => handleDemo('teacher')}
                className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                {demoLoading === 'teacher' ? 'Açılıyor...' : 'Öğretmen Demo'}
              </button>
              <button
                type="button"
                disabled={demoLoading !== null}
                onClick={() => handleDemo('student')}
                className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
              >
                {demoLoading === 'student' ? 'Açılıyor...' : 'Öğrenci Demo'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right Form Panel */}
      <div className="flex flex-col justify-center px-4 py-10 sm:px-8 lg:col-span-7 lg:px-16">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <BrandLogo />
            <Link to="/sistem-durumu" className="text-xs font-medium text-sky-700 dark:text-sky-400">
              Sistem Durumu
            </Link>
          </div>

          <h1 className="font-editorial text-2xl font-semibold text-slate-900 sm:text-3xl dark:text-slate-50">
            {title}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">{subtitle}</p>

          <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            {children}
          </div>

          {/* Mobile Demo Bar */}
          <div className="mt-6 rounded-lg border border-slate-200 bg-white p-4 lg:hidden dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Demo Modu ile Hızlı İnceleme
            </div>
            <div className="mt-2.5 flex gap-2">
              <button
                type="button"
                disabled={demoLoading !== null}
                onClick={() => handleDemo('teacher')}
                className="flex-1 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                Öğretmen Demo
              </button>
              <button
                type="button"
                disabled={demoLoading !== null}
                onClick={() => handleDemo('student')}
                className="flex-1 rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                Öğrenci Demo
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { login, systemStatus } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const user = await login(email, password);
      navigate(user.role === 'teacher' || user.role === 'admin' ? '/ogretmen' : '/ogrenci');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Giriş yapılamadı.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      title="Hesabınıza Giriş Yapın"
      subtitle="Öğrenci veya öğretmen hesabınızla YazıPusulası oturumunuzu başlatın."
    >
      {systemStatus && !systemStatus.teacherBootstrapped && (
        <div className="mb-5">
          <AlertBanner variant="info" title="İlk Kurulum Bekleniyor">
            Henüz gerçek bir öğretmen hesabı oluşturulmamış.{' '}
            <Link to="/kurulum" className="font-semibold underline">
              İlk Öğretmen Kurulumunu Başlat
            </Link>
          </AlertBanner>
        </div>
      )}

      {error && (
        <div className="mb-4">
          <AlertBanner variant="error">{error}</AlertBanner>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            E-posta Adresi
          </label>
          <input
            id="login-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ornek@okul.edu.tr"
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Parola
            </label>
            <Link to="/sifremi-unuttum" className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-400">
              Parolamı Unuttum
            </Link>
          </div>
          <input
            id="login-password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
        >
          <span>{submitting ? 'Giriş Yapılıyor...' : 'Giriş Yap'}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </form>

      <div className="mt-5 border-t border-slate-200 pt-4 text-center text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
        Öğrenci misiniz?{' '}
        <Link to="/kayit" className="font-semibold text-sky-700 hover:underline dark:text-sky-400">
          Sınıf Davet Kodu ile Kayıt Olun
        </Link>
      </div>
    </AuthSplitLayout>
  );
}

export function RegisterPage() {
  const { registerStudent } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [gradeLevel, setGradeLevel] = useState('8. Sınıf');
  const [joinCode, setJoinCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await registerStudent({ fullName, email, password, gradeLevel, joinCode });
      navigate('/ogrenci');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kayıt tamamlanamadı.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      title="Öğrenci Kaydı"
      subtitle="Öğretmeninizin paylaştığı sınıf davet kodunu girerek yazı atölyesine katılın."
    >
      {error && (
        <div className="mb-4">
          <AlertBanner variant="error">{error}</AlertBanner>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Ad ve Soyad
          </label>
          <input
            id="reg-name"
            type="text"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Örn. Zeynep Kaya"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="reg-grade" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Sınıf
            </label>
            <input
              id="reg-grade"
              type="text"
              required
              value={gradeLevel}
              onChange={(e) => setGradeLevel(e.target.value)}
              placeholder="Örn. 8-A"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="reg-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Sınıf Davet Kodu
            </label>
            <input
              id="reg-code"
              type="text"
              required
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              placeholder="YP-XXXXXX"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono-tabular text-sm uppercase dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        </div>

        <div>
          <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            E-posta Adresi
          </label>
          <input
            id="reg-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div>
          <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Parola (En az 8 karakter)
          </label>
          <input
            id="reg-password"
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
        >
          <UserPlus className="h-4 w-4" />
          <span>{submitting ? 'Kaydediliyor...' : 'Öğrenci Hesabı Oluştur'}</span>
        </button>
      </form>

      <div className="mt-5 border-t border-slate-200 pt-4 text-center text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
        Zaten hesabınız var mı?{' '}
        <Link to="/giris" className="font-semibold text-sky-700 hover:underline dark:text-sky-400">
          Giriş Yapın
        </Link>
      </div>
    </AuthSplitLayout>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [previewToken, setPreviewToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResultMsg(null);
    try {
      const res = await apiRequest<{ message: string; previewResetToken?: string }>(
        '/api/auth/forgot-password',
        { method: 'POST', body: JSON.stringify({ email }) }
      );
      setResultMsg(res.message);
      if (res.previewResetToken) setPreviewToken(res.previewResetToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'İşlem başarısız oldu.');
    }
  };

  return (
    <AuthSplitLayout title="Parolamı Unuttum" subtitle="E-posta adresinize sıfırlama bağlantısı oluşturun.">
      {error && <AlertBanner variant="error">{error}</AlertBanner>}
      {resultMsg && (
        <div className="mb-4 space-y-2">
          <AlertBanner variant="success">{resultMsg}</AlertBanner>
          {previewToken && (
            <div className="rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/40 dark:text-sky-200">
              Önizleme sıfırlama kodu:{' '}
              <Link to={`/sifre-sifirla?token=${encodeURIComponent(previewToken)}`} className="font-mono-tabular font-semibold underline">
                Parola Sıfırlama Ekranına Git
              </Link>
            </div>
          )}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="forgot-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Kayıtlı E-posta Adresi
          </label>
          <input
            id="forgot-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
        <button
          type="submit"
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
        >
          <KeyRound className="h-4 w-4" />
          <span>Sıfırlama Bağlantısı Gönder</span>
        </button>
      </form>
      <div className="mt-4 text-center text-xs">
        <Link to="/giris" className="text-sky-700 hover:underline dark:text-sky-400">
          Giriş Ekranına Dön
        </Link>
      </div>
    </AuthSplitLayout>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [token, setToken] = useState(params.get('token') || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token, password }),
      });
      setSuccess(res.message);
      setTimeout(() => navigate('/giris'), 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Parola güncellenemedi.');
    }
  };

  return (
    <AuthSplitLayout title="Yeni Parola Belirle" subtitle="Sıfırlama kodunu ve yeni parolanızı girin.">
      {error && <div className="mb-4"><AlertBanner variant="error">{error}</AlertBanner></div>}
      {success && <div className="mb-4"><AlertBanner variant="success">{success}</AlertBanner></div>}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="reset-token" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Sıfırlama Kodu
          </label>
          <input
            id="reset-token"
            type="text"
            required
            value={token}
            onChange={(e) => setToken(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
        <div>
          <label htmlFor="reset-pass" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Yeni Parola (En az 8 karakter)
          </label>
          <input
            id="reset-pass"
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
        <button
          type="submit"
          className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
        >
          Parolayı Güncelle
        </button>
      </form>
    </AuthSplitLayout>
  );
}

export function InitialTeacherSetupPage() {
  const { bootstrapTeacher, systemStatus } = useAuth();
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('Ahmet Hoca');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [className, setClassName] = useState('8-A Türkçe');
  const [gradeLevel, setGradeLevel] = useState('8. Sınıf');
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await bootstrapTeacher({
        fullName,
        email,
        password,
        className,
        gradeLevel,
        bootstrapSecret: bootstrapSecret || undefined,
      });
      navigate('/ogretmen');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'İlk öğretmen kurulumu tamamlanamadı.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      title="İlk Öğretmen Kurulumu"
      subtitle="Güvenli sunucu kurulumu ile ilk öğretmen hesabınızı ve ilk sınıfınızı oluşturun."
    >
      {systemStatus?.teacherBootstrapped ? (
        <AlertBanner variant="warning" title="Kurulum Tamamlanmış">
          Sistemde zaten kayıtlı bir öğretmen hesabı bulunuyor. Güvenlik gereği bu ekran kilitlenmiştir.{' '}
          <Link to="/giris" className="font-semibold underline">
            Giriş ekranına dön
          </Link>
        </AlertBanner>
      ) : (
        <>
          {error && (
            <div className="mb-4">
              <AlertBanner variant="error">{error}</AlertBanner>
            </div>
          )}
          <form onSubmit={handleSubmit} className="space-y-3.5">
            <div>
              <label htmlFor="boot-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Öğretmen Adı ve Soyadı
              </label>
              <input
                id="boot-name"
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="boot-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                E-posta Adresi
              </label>
              <input
                id="boot-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ahmet@okul.edu.tr"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="boot-pass" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Parola (En az 8 karakter)
              </label>
              <input
                id="boot-pass"
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="boot-class" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  İlk Sınıf Adı
                </label>
                <input
                  id="boot-class"
                  type="text"
                  required
                  value={className}
                  onChange={(e) => setClassName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
              <div>
                <label htmlFor="boot-grade" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Seviye
                </label>
                <input
                  id="boot-grade"
                  type="text"
                  required
                  value={gradeLevel}
                  onChange={(e) => setGradeLevel(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>
            </div>

            <div>
              <label htmlFor="boot-secret" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                Kurulum Gizli Anahtarı (Sunucuda tanımlıysa)
              </label>
              <input
                id="boot-secret"
                type="password"
                value={bootstrapSecret}
                onChange={(e) => setBootstrapSecret(e.target.value)}
                placeholder="TEACHER_BOOTSTRAP_SECRET"
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{submitting ? 'Kuruluyor...' : 'Öğretmen Hesabını Oluştur'}</span>
            </button>
          </form>
        </>
      )}
    </AuthSplitLayout>
  );
}
