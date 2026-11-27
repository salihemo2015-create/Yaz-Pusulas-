import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, BookOpen, ChevronDown, GraduationCap, KeyRound, ShieldCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ApiError, apiRequest } from '../../services/api';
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
  const { systemStatus } = useAuth();
  const [imgError, setImgError] = useState(false);

  const dbLabel =
    systemStatus?.dataSource === 'supabase'
      ? 'Supabase PostgreSQL'
      : 'Supabase Bağlantısı Yapılandırılmadı';

  // Bottom-left ("sol altta") teacher registration/entry shows ONLY while Ahmet Hoca has not registered yet.
  const showTeacherSetupShortcut = Boolean(systemStatus && !systemStatus.teacherBootstrapped);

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
            <span>Veri Kaynağı: {dbLabel}</span>
            <div className="flex items-center gap-3">
              <Link to="/demo" className="font-medium text-teal-700 hover:underline dark:text-teal-400">
                Canlı Demo
              </Link>
              <Link to="/sistem-durumu" className="font-medium text-sky-700 hover:underline dark:text-sky-400">
                Sistem Durumu
              </Link>
            </div>
          </div>

          {showTeacherSetupShortcut && (
            <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-3.5 dark:border-sky-900/60 dark:bg-sky-950/30">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-slate-100">
                <GraduationCap className="h-4 w-4 text-sky-700 dark:text-sky-400" />
                <span>Ahmet Hoca Öğretmen Girişi</span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                Ahmet Hoca henüz giriş yapmadı. Öğretmen Gmail adresi ve şifresiyle giriş yaptıktan sonra bu kısayol güvenlik gereği gizlenir.
              </p>
              <Link
                to="/ogretmen-girisi"
                className="mt-2.5 inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Ahmet Hoca Girişi</span>
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Right Form Panel */}
      <div className="flex flex-col justify-center px-4 py-10 sm:px-8 lg:col-span-7 lg:px-16">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-6 flex items-center justify-between lg:hidden">
            <Link to="/giris">
              <BrandLogo />
            </Link>
            <div className="flex items-center gap-3 text-xs font-medium">
              <Link to="/demo" className="text-teal-700 dark:text-teal-400">
                Canlı Demo
              </Link>
              <Link to="/sistem-durumu" className="text-sky-700 dark:text-sky-400">
                Sistem Durumu
              </Link>
            </div>
          </div>

          <h1 className="font-editorial text-2xl font-semibold text-slate-900 sm:text-3xl dark:text-slate-50">
            {title}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">{subtitle}</p>

          <div className="mt-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            {children}
          </div>

          {showTeacherSetupShortcut && (
            <div className="mt-4 rounded-lg border border-sky-200 bg-sky-50/70 p-3 text-xs lg:hidden dark:border-sky-900/60 dark:bg-sky-950/30">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-slate-800 dark:text-slate-200">Ahmet Hoca Öğretmen Girişi</span>
                <Link to="/ogretmen-girisi" className="font-semibold text-sky-700 hover:underline dark:text-sky-400">
                  Öğretmen Girişi →
                </Link>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { login, systemStatus } = useAuth();
  const navigate = useNavigate();
  const [publicClasses, setPublicClasses] = useState<PublicClassOption[]>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [accountNotFound, setAccountNotFound] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiRequest<{ classes: PublicClassOption[] }>('/api/auth/public-classes')
      .then((res) => setPublicClasses(res.classes))
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setAccountNotFound(false);
    setSubmitting(true);
    try {
      const user = await login(email, password, selectedClassId || undefined);
      navigate(user.role === 'teacher' || user.role === 'admin' ? '/ogretmen' : '/ogrenci');
    } catch (err) {
      if (err instanceof ApiError) {
        const payload = err.data as { code?: string } | undefined;
        if (err.status === 404 || payload?.code === 'ACCOUNT_NOT_FOUND') {
          setAccountNotFound(true);
          setError('Bu hesap yok. Lütfen önce kayıt olun (hesap açın).');
          return;
        }
      }
      setError(err instanceof Error ? err.message : 'Oturum açılamadı.');
    } finally {
      setSubmitting(false);
    }
  };

  const registerHref = email.trim()
    ? `/kayit?email=${encodeURIComponent(email.trim())}`
    : '/kayit';

  return (
    <AuthSplitLayout
      title="Oturum Aç"
      subtitle="Öğrenci veya öğretmen hesabınızla kendi sınıfınızdan YazıPusulası oturumunuzu başlatın."
    >
      {systemStatus && systemStatus.dataSource === 'unconfigured' && (
        <div className="mb-5">
          <AlertBanner variant="warning" title="Supabase Bağlantısı Yapılandırılmadı">
            Kalıcı veritabanı ve kimlik doğrulama için Supabase ortam değişkenlerini tanımlayın.{' '}
            <Link to="/sistem-durumu" className="font-semibold underline">
              Sistem Durumunu İncele
            </Link>
          </AlertBanner>
        </div>
      )}

      {error && (
        <div className="mb-4 space-y-2">
          <AlertBanner variant={accountNotFound ? 'warning' : 'error'}>
            <div>{error}</div>
            {accountNotFound && (
              <div className="mt-2">
                <Link
                  to={registerHref}
                  className="inline-flex items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
                >
                  <UserPlus className="h-3.5 w-3.5" />
                  <span>Bu E-posta ile Hesap Aç</span>
                </Link>
              </div>
            )}
          </AlertBanner>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {publicClasses.length > 0 && (
          <div>
            <label htmlFor="login-class" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Sınıfınız (Kendi Sınıfınızdan Giriş)
            </label>
            <select
              id="login-class"
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">Sınıfımı Otomatik Algıla (Tüm Sınıflar)</option>
              {publicClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label htmlFor="login-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Gmail / E-posta Adresi
          </label>
          <input
            id="login-email"
            type="email"
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value);
              if (accountNotFound) setAccountNotFound(false);
            }}
            placeholder="ornek@gmail.com"
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label htmlFor="login-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Şifre
            </label>
            <Link to="/sifremi-unuttum" className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-400">
              Şifremi Unuttum
            </Link>
          </div>
          <input
            id="login-password"
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Şifreniz"
            className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
        >
          <span>{submitting ? 'Oturum Açılıyor...' : 'Oturum Aç'}</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </form>

      <div className="mt-5 border-t border-slate-200 pt-4 text-center text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
        Hesabın yok mu?{' '}
        <Link to={registerHref} className="font-semibold text-sky-700 hover:underline dark:text-sky-400">
          Hesap Aç
        </Link>
      </div>
    </AuthSplitLayout>
  );
}

interface PublicClassOption {
  id: string;
  name: string;
  gradeLevel: string;
}

const DEFAULT_SECTION_PRESETS = ['8-A', '8-B', '8-C', '7-A', '7-B', '6-A'];

export function RegisterPage() {
  const { registerStudent } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [publicClasses, setPublicClasses] = useState<PublicClassOption[]>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [fullName, setFullName] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [gradeLevel, setGradeLevel] = useState('8-A');
  const [email, setEmail] = useState(params.get('email') || '');
  const [password, setPassword] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [showJoinCode, setShowJoinCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiRequest<{ classes: PublicClassOption[] }>('/api/auth/public-classes')
      .then((res) => {
        setPublicClasses(res.classes);
        if (res.classes.length > 0) {
          setSelectedClassId(res.classes[0].id);
          setGradeLevel(res.classes[0].name);
        }
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await registerStudent({
        fullName,
        email,
        password,
        studentNumber,
        gradeLevel,
        classId: selectedClassId && selectedClassId !== 'custom' ? selectedClassId : undefined,
        joinCode: joinCode.trim() || undefined,
      });
      navigate('/ogrenci');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Hesap açılamadı.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      title="Hesap Aç"
      subtitle="Gerçek adınız, okul numaranız, sınıfınız, Gmail/e-posta ve şifrenizle öğrenci hesabınızı oluşturun."
    >
      {error && (
        <div className="mb-4">
          <AlertBanner variant="error">{error}</AlertBanner>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label htmlFor="reg-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Gerçek Ad ve Soyad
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
            <label htmlFor="reg-number" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Okul Numarası
            </label>
            <input
              id="reg-number"
              type="text"
              required
              value={studentNumber}
              onChange={(e) => setStudentNumber(e.target.value)}
              placeholder="Örn. 412"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="reg-grade" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Sınıf
            </label>
            {publicClasses.length > 0 ? (
              <div className="mt-1 space-y-2">
                <select
                  id="reg-class-select"
                  aria-label="Sınıf Seçimi"
                  value={selectedClassId || 'custom'}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSelectedClassId(val);
                    const found = publicClasses.find((c) => c.id === val);
                    if (found) setGradeLevel(found.name);
                    else if (val === 'custom') setGradeLevel('');
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  {publicClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                  <option value="custom">Diğer / Sınıfımı Yazacağım</option>
                </select>
                {selectedClassId === 'custom' && (
                  <input
                    id="reg-grade"
                    type="text"
                    required
                    value={gradeLevel}
                    onChange={(e) => setGradeLevel(e.target.value)}
                    placeholder="Örn. 8-B"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                )}
              </div>
            ) : (
              <div className="mt-1 space-y-1.5">
                <input
                  id="reg-grade"
                  type="text"
                  required
                  value={gradeLevel}
                  onChange={(e) => setGradeLevel(e.target.value)}
                  placeholder="Örn. 8-A"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <div className="flex flex-wrap gap-1">
                  {DEFAULT_SECTION_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setGradeLevel(preset)}
                      className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${
                        gradeLevel === preset
                          ? 'border-sky-600 bg-sky-50 text-sky-700 dark:border-sky-500 dark:bg-sky-950/40 dark:text-sky-300'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>

        <div>
          <label htmlFor="reg-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Gmail / E-posta Adresi
          </label>
          <input
            id="reg-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ornek@gmail.com"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div>
          <label htmlFor="reg-password" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Şifre (En az 8 karakter)
          </label>
          <input
            id="reg-password"
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="En az 8 karakterli şifre"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>

        <div className="pt-0.5">
          <button
            type="button"
            onClick={() => setShowJoinCode((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
          >
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showJoinCode ? 'rotate-180' : ''}`} />
            <span>Öğretmen davet kodum var (isteğe bağlı)</span>
          </button>
          {showJoinCode && (
            <div className="mt-2">
              <input
                id="reg-code"
                type="text"
                value={joinCode}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                placeholder="YP-XXXXXX (Boş bırakabilirsiniz)"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono-tabular text-sm uppercase dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
        >
          <UserPlus className="h-4 w-4" />
          <span>{submitting ? 'Hesap Açılıyor...' : 'Hesap Aç'}</span>
        </button>
      </form>

      <div className="mt-5 border-t border-slate-200 pt-4 text-center text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
        Zaten hesabın var mı?{' '}
        <Link to="/giris" className="font-semibold text-sky-700 hover:underline dark:text-sky-400">
          Oturum Aç
        </Link>
      </div>
    </AuthSplitLayout>
  );
}

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResultMsg(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email }),
      });
      setResultMsg(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'İşlem başarısız oldu.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      title="Şifremi Unuttum"
      subtitle="Supabase Auth üzerinden kayıtlı e-posta adresinize sıfırlama bağlantısı gönderin."
    >
      {error && (
        <div className="mb-4">
          <AlertBanner variant="error">{error}</AlertBanner>
        </div>
      )}
      {resultMsg && (
        <div className="mb-4">
          <AlertBanner variant="success">{resultMsg}</AlertBanner>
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
          disabled={submitting}
          className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
        >
          <KeyRound className="h-4 w-4" />
          <span>{submitting ? 'Gönderiliyor...' : 'Sıfırlama Bağlantısı Gönder'}</span>
        </button>
      </form>
      <div className="mt-4 text-center text-xs">
        <Link to="/giris" className="text-sky-700 hover:underline dark:text-sky-400">
          Oturum Açma Ekranına Dön
        </Link>
      </div>
    </AuthSplitLayout>
  );
}

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [accessToken, setAccessToken] = useState(params.get('token') || '');
  const [code, setCode] = useState(params.get('code') || '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const hash = window.location.hash.replace(/^#/, '');
    if (hash) {
      const hashParams = new URLSearchParams(hash);
      const hashAccessToken = hashParams.get('access_token');
      if (hashAccessToken) {
        setAccessToken(hashAccessToken);
      }
    }
  }, []);

  const hasUrlRecovery = Boolean(accessToken || code);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          accessToken: accessToken || undefined,
          code: code || undefined,
          password,
        }),
      });
      setSuccess(res.message);
      setTimeout(() => navigate('/giris'), 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Şifre güncellenemedi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      title="Yeni Şifre Belirle"
      subtitle="E-postanızdaki Supabase kurtarma bağlantısı üzerinden yeni şifrenizi oluşturun."
    >
      {error && (
        <div className="mb-4">
          <AlertBanner variant="error">{error}</AlertBanner>
        </div>
      )}
      {success && (
        <div className="mb-4">
          <AlertBanner variant="success">{success}</AlertBanner>
        </div>
      )}

      {!hasUrlRecovery && (
        <div className="mb-4">
          <AlertBanner variant="info">
            E-posta kutunuzdaki şifre sıfırlama bağlantısına tıkladığınızda bu ekran otomatik olarak doğrulanır.
          </AlertBanner>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        {!hasUrlRecovery && (
          <div>
            <label htmlFor="reset-token" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Kurtarma Belirteci veya Kodu
            </label>
            <input
              id="reset-token"
              type="text"
              required
              value={accessToken || code}
              onChange={(e) => {
                setAccessToken(e.target.value);
                setCode('');
              }}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 font-mono-tabular text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
        )}
        <div>
          <label htmlFor="reset-pass" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Yeni Şifre (En az 8 karakter)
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
          disabled={submitting}
          className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
        >
          {submitting ? 'Güncelleniyor...' : 'Şifreyi Güncelle'}
        </button>
      </form>
    </AuthSplitLayout>
  );
}

export function TeacherLoginPage() {
  const { teacherLogin, teacherResetPassword, systemStatus } = useAuth();
  const navigate = useNavigate();

  // Only 2 login variables: Gmail + Password (NO registration form)
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Teacher security password renewal panel
  const [showReset, setShowReset] = useState(false);
  const [resetEmail, setResetEmail] = useState('');
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [resetMsg, setResetMsg] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await teacherLogin(email, password);
      navigate('/ogretmen');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Öğretmen girişi yapılamadı.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResetMsg(null);
    setResetting(true);
    try {
      const res = await teacherResetPassword({
        email: resetEmail || email,
        bootstrapSecret,
        newPassword,
      });
      setResetMsg(res.message);
      setTimeout(() => navigate('/ogretmen'), 900);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Güvenlik şifresi yenilenemedi.');
    } finally {
      setResetting(false);
    }
  };

  const supabaseNotReady = Boolean(systemStatus && systemStatus.dataSource !== 'supabase');

  return (
    <AuthSplitLayout
      title="Ahmet Hoca — Öğretmen Girişi"
      subtitle="Öğretmen paneline giriş yapmak için yalnızca yetkili Gmail adresinizi ve şifrenizi girin."
    >
      {supabaseNotReady && (
        <div className="mb-4">
          <AlertBanner variant="error" title="Supabase Veritabanı Hazır Değil">
            Veritabanı tabloları henüz tamamlanmamış.{' '}
            <Link to="/sistem-durumu" className="font-semibold underline">
              Sistem Durumu ekranından kurulum SQL&apos;ini kopyalayın
            </Link>
            .
          </AlertBanner>
        </div>
      )}

      {error && (
        <div className="mb-4">
          <AlertBanner variant="error">{error}</AlertBanner>
        </div>
      )}

      {resetMsg && (
        <div className="mb-4">
          <AlertBanner variant="success">{resetMsg}</AlertBanner>
        </div>
      )}

      {!showReset ? (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="teacher-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Gmail / E-posta Adresi
            </label>
            <input
              id="teacher-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ahmet@gmail.com"
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="teacher-pass" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Şifre
            </label>
            <input
              id="teacher-pass"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Öğretmen şifreniz (en az 8 karakter)"
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>{submitting ? 'Giriş Yapılıyor...' : 'Oturum Aç'}</span>
          </button>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3 text-xs dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setResetEmail(email);
                setShowReset(true);
                setError(null);
              }}
              className="inline-flex items-center gap-1 font-medium text-sky-700 hover:underline dark:text-sky-400"
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span>Güvenlik şifresini yenile</span>
            </button>
            <Link to="/giris" className="text-slate-500 hover:text-slate-800 dark:text-slate-400">
              Öğrenci Girişi →
            </Link>
          </div>
        </form>
      ) : (
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            Öğretmen güvenlik şifrenizi yenilemek için yetkili Gmail adresinizi, sunucu güvenlik anahtarınızı (<code className="font-mono-tabular">TEACHER_BOOTSTRAP_SECRET</code>) ve yeni şifrenizi girin.
          </div>

          <div>
            <label htmlFor="tr-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Öğretmen Gmail Adresi
            </label>
            <input
              id="tr-email"
              type="email"
              required
              value={resetEmail}
              onChange={(e) => setResetEmail(e.target.value)}
              placeholder="ahmet@gmail.com"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="tr-secret" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Öğretmen Güvenlik Anahtarı (TEACHER_BOOTSTRAP_SECRET)
            </label>
            <input
              id="tr-secret"
              type="password"
              required
              value={bootstrapSecret}
              onChange={(e) => setBootstrapSecret(e.target.value)}
              placeholder="Sunucudaki güvenlik anahtarı"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="tr-newpass" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Yeni Güvenlik Şifresi (En az 8 karakter)
            </label>
            <input
              id="tr-newpass"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Yeni öğretmen şifreniz"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <button
            type="submit"
            disabled={resetting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
          >
            <KeyRound className="h-4 w-4" />
            <span>{resetting ? 'Yenileniyor...' : 'Yeni Şifreyi Kaydet ve Giriş Yap'}</span>
          </button>

          <div className="text-center text-xs">
            <button
              type="button"
              onClick={() => {
                setShowReset(false);
                setError(null);
              }}
              className="text-slate-600 hover:underline dark:text-slate-400"
            >
              2 Alanlı Girişe Geri Dön
            </button>
          </div>
        </form>
      )}
    </AuthSplitLayout>
  );
}

export const InitialTeacherSetupPage = TeacherLoginPage;

