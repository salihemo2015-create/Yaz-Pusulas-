import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  GraduationCap,
  KeyRound,
  MailCheck,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { ApiError, apiRequest } from '../../services/api';
import { ALLOWED_CLASS_NAMES } from '../../shared/validation';
import { AlertBanner, BrandLogo } from '../../components/ui/Primitives';

const AUTH_SHOWCASE_IMG = '/src/assets/images/auth_editorial_study_1795540915752.jpg';

interface PublicClassOption {
  id: string;
  name: string;
  gradeLevel: string;
  registrationsPaused?: boolean;
}

function AuthSplitLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  const { bootstrapStatus } = useAuth();
  const [imgError, setImgError] = useState(false);

  const dbLabel =
    bootstrapStatus === null
      ? 'Bağlantı denetleniyor...'
      : bootstrapStatus.dataSource === 'supabase'
        ? 'Supabase PostgreSQL'
        : 'Supabase Bağlantısı Yapılandırılmadı';

  // Bottom-left ("sol altta") teacher entry shows ONLY while Ahmet Hoca has not registered yet.
  const showTeacherSetupShortcut = Boolean(bootstrapStatus && !bootstrapStatus.teacherBootstrapped);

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
            6-A, 6-B ve 6-C sınıflarına özel haftalık teslim takvimi, A4 belge düzeni, altı düşünceyi geliştirme yolu analizi ve öğretmen onaylı değerlendirme tek çatı altında.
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
            <span>6. Sınıf · 6-A / 6-B / 6-C</span>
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
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              6-A · 6-B · 6-C
            </span>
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
  const { login, bootstrapStatus } = useAuth();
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
      {bootstrapStatus && bootstrapStatus.dataSource === 'unconfigured' && (
        <div className="mb-5">
          <AlertBanner variant="warning" title="Veritabanı Bağlantısı Yapılandırılmadı">
            Kalıcı veritabanı ve kimlik doğrulama için Supabase ortam değişkenlerinin sunucuda tanımlanması gerekmektedir.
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
              Sınıfınız (6-A / 6-B / 6-C)
            </label>
            <select
              id="login-class"
              value={selectedClassId}
              onChange={(e) => setSelectedClassId(e.target.value)}
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            >
              <option value="">Sınıfımı Otomatik Algıla (Tüm 6. Sınıflar)</option>
              {publicClasses.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.gradeLevel})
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

export function RegisterPage() {
  const { registerStudent } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();

  const [publicClasses, setPublicClasses] = useState<PublicClassOption[]>([]);
  const [selectedClassId, setSelectedClassId] = useState('');
  const [fullName, setFullName] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [gradeLevel, setGradeLevel] = useState<string>('6-A');
  const [email, setEmail] = useState(params.get('email') || '');
  const [password, setPassword] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [showJoinCode, setShowJoinCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    apiRequest<{ classes: PublicClassOption[] }>('/api/auth/public-classes')
      .then((res) => {
        const filtered = (res.classes || []).filter((c) =>
          (ALLOWED_CLASS_NAMES as readonly string[]).includes(c.name)
        );
        setPublicClasses(filtered);
        if (filtered.length > 0) {
          const firstOpen = filtered.find((c) => !c.registrationsPaused) || filtered[0];
          setSelectedClassId(firstOpen.id);
          setGradeLevel(firstOpen.name);
        }
      })
      .catch(() => {});
  }, []);

  const selectedClass = publicClasses.find((c) => c.id === selectedClassId || c.name === gradeLevel);
  const isSelectedPaused = Boolean(selectedClass?.registrationsPaused);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (isSelectedPaused) {
      setError(`${gradeLevel} sınıfına yeni öğrenci kayıtları öğretmen tarafından geçici olarak duraklatılmıştır.`);
      return;
    }
    setSubmitting(true);
    try {
      await registerStudent({
        fullName,
        email,
        password,
        studentNumber,
        gradeLevel,
        classId: selectedClassId || undefined,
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
      subtitle="Gerçek adınız, okul numaranız, 6. sınıf şubeniz (6-A, 6-B veya 6-C), Gmail/e-posta ve şifrenizle öğrenci hesabınızı oluşturun."
    >
      {error && (
        <div className="mb-4">
          <AlertBanner variant="error">{error}</AlertBanner>
        </div>
      )}

      {isSelectedPaused && (
        <div className="mb-4">
          <AlertBanner variant="warning">
            {gradeLevel} sınıfı için yeni kayıtlar öğretmen tarafından geçici olarak duraklatılmıştır.
          </AlertBanner>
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
            <label htmlFor="reg-class-select" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Sınıf Şubesi (6. Sınıf)
            </label>
            {publicClasses.length > 0 ? (
              <select
                id="reg-class-select"
                aria-label="Sınıf Seçimi"
                value={selectedClassId}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedClassId(val);
                  const found = publicClasses.find((c) => c.id === val);
                  if (found) setGradeLevel(found.name);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {publicClasses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.registrationsPaused ? '(Kayıtlar Duraklatıldı)' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <select
                id="reg-class-select"
                aria-label="Sınıf Seçimi"
                value={gradeLevel}
                onChange={(e) => setGradeLevel(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              >
                {ALLOWED_CLASS_NAMES.map((cls) => (
                  <option key={cls} value={cls}>
                    {cls} (6. Sınıf)
                  </option>
                ))}
              </select>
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
          disabled={submitting || isSelectedPaused}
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
  const navigate = useNavigate();
  const [step, setStep] = useState<'request' | 'verify'>('request');
  const [email, setEmail] = useState('');
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResultMsg(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: email.trim() }),
      });
      setResultMsg(
        res.message || 'E-posta adresinize 6 haneli doğrulama kodu gönderildi. Lütfen gelen kutunuzu kontrol edin.'
      );
      setStep('verify');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Doğrulama kodu gönderilemedi.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtpAndReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResultMsg(null);
    setSubmitting(true);
    try {
      const cleanToken = token.replace(/\D/g, '').slice(0, 6);
      if (cleanToken.length !== 6) {
        setError('Lütfen e-postanıza gelen 6 haneli sayısal doğrulama kodunu eksiksiz girin.');
        return;
      }
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          token: cleanToken,
          password,
        }),
      });
      setResultMsg(res.message || 'Şifreniz başarıyla güncellendi.');
      setTimeout(() => navigate('/giris'), 1400);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Kod doğrulanamadı veya şifre güncellenemedi.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthSplitLayout
      title="Şifremi Unuttum (6 Haneli Kod)"
      subtitle={
        step === 'request'
          ? 'Kayıtlı e-posta adresinize 6 haneli doğrulama kodu gönderin.'
          : 'E-postanıza gelen 6 haneli doğrulama kodunu ve yeni şifrenizi girin.'
      }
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

      {step === 'request' ? (
        <form onSubmit={handleRequestOtp} className="space-y-4">
          <div>
            <label htmlFor="forgot-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Kayıtlı Gmail / E-posta Adresi
            </label>
            <input
              id="forgot-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ornek@gmail.com"
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
          >
            <MailCheck className="h-4 w-4" />
            <span>{submitting ? 'Kod Gönderiliyor...' : '6 Haneli Doğrulama Kodu Gönder'}</span>
          </button>

          <div className="text-center">
            <button
              type="button"
              onClick={() => setStep('verify')}
              className="text-xs font-medium text-slate-600 hover:underline dark:text-slate-400"
            >
              Zaten 6 haneli kodum var →
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={handleVerifyOtpAndReset} className="space-y-4">
          <div>
            <label htmlFor="otp-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Kayıtlı E-posta Adresi
            </label>
            <input
              id="otp-email"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ornek@gmail.com"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="otp-code" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              6 Haneli Doğrulama Kodu
            </label>
            <input
              id="otp-code"
              type="text"
              inputMode="numeric"
              pattern="\d{6}"
              maxLength={6}
              required
              value={token}
              onChange={(e) => setToken(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-center font-mono-tabular text-lg font-semibold tracking-[0.35em] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="otp-newpass" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
              Yeni Şifre (En az 8 karakter)
            </label>
            <input
              id="otp-newpass"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="En az 8 karakterli yeni şifre"
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{submitting ? 'Doğrulanıyor...' : 'Kodu Doğrula ve Şifreyi Güncelle'}</span>
          </button>

          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => setStep('request')}
              className="font-medium text-sky-700 hover:underline dark:text-sky-400"
            >
              ← Yeni Kod İste
            </button>
            <Link to="/giris" className="text-slate-600 hover:underline dark:text-slate-400">
              Giriş Ekranı
            </Link>
          </div>
        </form>
      )}

      <div className="mt-4 border-t border-slate-200 pt-3 text-center text-xs dark:border-slate-800">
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
  const [email, setEmail] = useState(params.get('email') || '');
  const [token, setToken] = useState((params.get('token') || '').replace(/\D/g, '').slice(0, 6));
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanToken = token.replace(/\D/g, '').slice(0, 6);
    if (cleanToken.length !== 6) {
      setError('Lütfen e-postanıza gelen 6 haneli doğrulama kodunu girin.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          email: email.trim(),
          token: cleanToken,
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
      subtitle="E-postanıza gönderilen 6 haneli doğrulama kodu ile yeni şifrenizi oluşturun."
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

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="reset-email" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            Kayıtlı E-posta Adresi
          </label>
          <input
            id="reset-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="ornek@gmail.com"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
        <div>
          <label htmlFor="reset-token" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
            6 Haneli Doğrulama Kodu
          </label>
          <input
            id="reset-token"
            type="text"
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            required
            value={token}
            onChange={(e) => setToken(e.target.value.replace(/\D/g, '').slice(0, 6))}
            placeholder="123456"
            className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-center font-mono-tabular text-lg font-semibold tracking-[0.35em] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
          />
        </div>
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
          {submitting ? 'Güncelleniyor...' : 'Kodu Doğrula ve Şifreyi Güncelle'}
        </button>
      </form>

      <div className="mt-4 text-center text-xs">
        <Link to="/sifremi-unuttum" className="text-sky-700 hover:underline dark:text-sky-400">
          Yeni 6 Haneli Kod İste
        </Link>
      </div>
    </AuthSplitLayout>
  );
}

export function TeacherLoginPage() {
  const { teacherLogin, teacherResetPassword, bootstrapStatus } = useAuth();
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

  const supabaseNotReady = Boolean(bootstrapStatus && bootstrapStatus.dataSource !== 'supabase');

  return (
    <AuthSplitLayout
      title="Ahmet Hoca — Öğretmen Girişi"
      subtitle="Öğretmen paneline giriş yapmak için yalnızca yetkili Gmail adresinizi ve şifrenizi girin."
    >
      {supabaseNotReady && (
        <div className="mb-4">
          <AlertBanner variant="error" title="Supabase Veritabanı Hazır Değil">
            Veritabanı tabloları veya ortam değişkenleri henüz tamamlanmamış. Giriş sonrası öğretmen panelindeki Sistem ve Kurulum ekranından kontrolleri yapabilirsiniz.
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
