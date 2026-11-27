import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Camera,
  CheckCircle2,
  FileText,
  Image as ImageIcon,
  MessageSquareText,
  RotateCw,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../services/api';
import {
  countParagraphsOrStanzas,
  countTurkishWords,
  DEFAULT_RUBRICS,
  DEFAULT_TYPE_CRITERIA,
} from '../../shared/validation';
import type {
  EvaluationRecord,
  OcrResult,
  WeeklyPodiumData,
  WritingType,
  WritingTypeCriteria,
} from '../../shared/types';
import { AlertBanner, BrandLogo, PageHeader, StatTile } from '../../components/ui/Primitives';
import { EvaluationBreakdown } from '../../components/evaluation/EvaluationBreakdown';
import { WeeklyPodiumSection } from '../../components/evaluation/WeeklyPodiumSection';
import { WritingTypeCriteriaPanel } from '../../components/writing/WritingTypeCriteriaPanel';
import { CameraCaptureModal } from '../../components/writing/CameraCaptureModal';
import { GeminiChatDrawer } from '../../components/ai/GeminiChatDrawer';

const DEMO_SAMPLES: Record<
  WritingType,
  { assignmentTitle: string; title: string; body: string }
> = {
  dusunce: {
    assignmentTitle: 'Eleştirel Düşünme ve Bilgi Okuryazarlığı',
    title: 'Bilgi Denizinde Pusula: Eleştirel Düşünme',
    body: [
      'Eleştirel düşünme, karşılaştığımız iddiaları hemen kabul etmek yerine kanıtları sorgulayarak akıl süzgecinden geçirme becerisidir. Bilgi akışının hızlandığı çağımızda her bireyin bu beceriyi geliştirmesi zorunludur. Çünkü doğrulanmamış bilgiler, tıpkı bulanık bir nehir suyu gibi zihnimizi kirleterek yanlış kararlar almamıza yol açabilir.',
      'Örneğin sosyal medyada paylaşılan bir sağlık haberini kaynağını araştırmadan paylaşmak, çevremizdeki insanların yanılmasına neden olabilir. Araştırmacı okuma ile yüzeysel taramayı karşılaştırdığımızda, kaynak kontrolü yapan kişilerin yanılgıya düşme oranının çok daha düşük olduğunu görürüz. Ünlü filozof Bertrand Russell da aklın özgürleşmesinin ancak soru sormakla mümkün olacağını belirtmiştir.',
      'Nitekim uluslararası medya okuryazarlığı raporlarına göre gençlerin yüzde altmış ikisi bir haberin reklam mı yoksa gerçek haber mi olduğunu ilk bakışta ayırt etmekte zorlanmaktadır. Günde en az üç farklı kaynaktan karşılaştırma yapan okuyucularda ise doğru çıkarım oranı yüzde seksen beşe çıkmaktadır. Okumayı bir alışkanlık haline getiren öğrenciler, yalnızca sınavlarda değil günlük yaşamın her probleminde daha soğukkanlı ve tutarlı çözümler üretebilmektedir.',
      'Sonuç olarak eleştirel düşünme, yalnızca okul sıralarında değil hayatın her anında yolumuzu aydınlatan en güvenilir ışıktır. Her birey okuduğu satırların ardındaki niyeti, dayanağı ve kanıtı sorguladığında toplumun ortak aklı da güçlenir. Bilgi kirliliğine karşı en sağlam kalkanımız, merakla birleşen bilinçli okumadır.',
    ].join('\n\n'),
  },
  hikaye: {
    assignmentTitle: 'Sabır ve Emek Üzerine Bir Öykü',
    title: 'Eski İskelenin Feneri',
    body: [
      'Kasabanın kuzey ucundaki tahta iskele, sonbahar rüzgârları başladığında denizin hırçın dalgalarıyla inlerdi. Çocukluğumdan beri her akşamüstü oraya yürür, fener bekçisi Salih Usta’nın bakır lambasını yakışını izlerdim. Lambanın sarı ışığı suyun üzerinde titrek bir yol çizer, sanki kaybolan teknelere evin yolunu fısıldardı.',
      'Bir ekim akşamı gökyüzü kurşun rengine büründüğünde fenerin camı sert bir rüzgârla çatladı. Salih Usta yaşlı elleriyle titreyen alevi rüzgârdan korumaya çalışırken ben de koşup atölyeden yedek fitil ve kalın cam parçasını getirdim. İkimiz de tek kelime etmeden omuz omuza çalıştık; rüzgâr uğuldarken fenerin ışığı sönmesin diye zamanla yarıştık.',
      'Cam yerine oturduğunda koyu karanlığın içinde beliren küçük bir balıkçı teknesi düdük çalarak bize selam verdi. Salih Usta alnındaki teri silerken gülümsedi ve “Işık büyük olduğu için değil, zamanında yakıldığı için yol gösterir” dedi. O gece anladım ki gerçek emek, kimsenin görmediği anlarda bile sorumluluğu elden bırakmamaktır.',
    ].join('\n\n'),
  },
  siir: {
    assignmentTitle: 'Zaman, Emek ve Kelimeler',
    title: 'Zaman ve Kelimeler',
    body: [
      'Sessiz bir defterin beyaz yüzünde\nBirikir usulca günlerin izi\nBir kalem dokunur sabah serinde\nAydınlatır birden iç dünyamızı',
      'Kimi söz bir nehir gibi durulur\nKimi dize taşır dağların sesin\nSabırla örülen cümle kurulur\nBırakır yarında en temiz nefesin',
      'Zaman bir rüzgârdır geçer yanından\nGeriye yazdığın hakikat kalır\nİnsan kendi yolun kurar anından\nOkudukça gönül yeniden doğar',
    ].join('\n\n'),
  },
};

const DEMO_PODIUM_SAMPLE: WeeklyPodiumData = {
  assignmentId: 'demo-week',
  assignmentTitle: 'Örnek Haftalık Sıralama (8-A Türkçe)',
  className: 'Örnek Sınıf',
  writingType: 'dusunce',
  showStudentNames: true,
  firsts: [
    {
      rank: 1,
      submissionId: 'demo-1',
      studentId: 's1',
      displayName: 'Zeynep Kaya',
      title: 'Bilgi Denizinde Pusula',
      wordCount: 284,
      aiScore: 94,
      teacherScore: 95,
      finalScore: 95,
      approved: true,
      published: true,
    },
  ],
  seconds: [
    {
      rank: 2,
      submissionId: 'demo-2',
      studentId: 's2',
      displayName: 'Emirhan Demir',
      title: 'Zaman ve Kelimeler',
      wordCount: 262,
      aiScore: 88,
      teacherScore: 89,
      finalScore: 89,
      approved: true,
      published: true,
    },
  ],
  thirds: [
    {
      rank: 3,
      submissionId: 'demo-3',
      studentId: 's3',
      displayName: 'Elif Şahin',
      title: 'Eski İskelenin Feneri',
      wordCount: 256,
      aiScore: 83,
      teacherScore: 84,
      finalScore: 84,
      approved: true,
      published: true,
    },
  ],
};

export function DemoPage() {
  const { user, systemStatus } = useAuth();
  const [tab, setTab] = useState<'text' | 'ocr'>('text');
  const [chatOpen, setChatOpen] = useState(false);

  // Tab 1: Text evaluation state
  const [writingType, setWritingType] = useState<WritingType>('dusunce');
  const [typeCriteria, setTypeCriteria] = useState<WritingTypeCriteria>({ ...DEFAULT_TYPE_CRITERIA.dusunce });
  const [paperLayoutNote, setPaperLayoutNote] = useState(
    'Kenar boşlukları 10 mm, paragraf başı girintisi mevcut, başlık belirgin.'
  );
  const [assignmentTitle, setAssignmentTitle] = useState(DEMO_SAMPLES.dusunce.assignmentTitle);
  const [essayTitle, setEssayTitle] = useState(DEMO_SAMPLES.dusunce.title);
  const [essayBody, setEssayBody] = useState(DEMO_SAMPLES.dusunce.body);
  const [evalLoading, setEvalLoading] = useState(false);
  const [evalError, setEvalError] = useState<string | null>(null);
  const [evalResponse, setEvalResponse] = useState<{
    modelId: string;
    metrics: {
      wordCount: number;
      paragraphCount: number;
      missingWordsFor250: number;
      eligibleForOfficialAssignment: boolean;
    };
    evaluation: EvaluationRecord;
  } | null>(null);

  // Tab 2: Photo OCR state (Title-first + Camera + Gallery)
  const [ocrEssayTitle, setOcrEssayTitle] = useState('');
  const [images, setImages] = useState<Array<{ previewUrl: string; dataBase64: string; name: string }>>([]);
  const [rotation, setRotation] = useState(0);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<{
    modelId: string;
    ocr: OcrResult;
    strippedExifBytes: number;
  } | null>(null);

  const liveWords = countTurkishWords(essayBody);
  const liveParagraphs = countParagraphsOrStanzas(essayBody, writingType);
  const ocrTitleValid = ocrEssayTitle.trim().length >= 2;

  const loadPreset = (type: WritingType) => {
    setWritingType(type);
    setTypeCriteria({ ...DEFAULT_TYPE_CRITERIA[type] });
    setAssignmentTitle(DEMO_SAMPLES[type].assignmentTitle);
    setEssayTitle(DEMO_SAMPLES[type].title);
    setEssayBody(DEMO_SAMPLES[type].body);
    setEvalResponse(null);
    setEvalError(null);
  };

  const runInstantEvaluation = async (e: React.FormEvent) => {
    e.preventDefault();
    setEvalError(null);
    setEvalLoading(true);
    try {
      const res = await apiRequest<NonNullable<typeof evalResponse> & { ok: boolean }>(
        '/api/demo/evaluate',
        {
          method: 'POST',
          body: JSON.stringify({
            writingType,
            assignmentTitle,
            essayTitle,
            essayBody,
            typeCriteria,
            paperLayoutNote: paperLayoutNote.trim() || undefined,
            rubric: DEFAULT_RUBRICS[writingType],
          }),
        }
      );
      setEvalResponse({
        modelId: res.modelId,
        metrics: res.metrics,
        evaluation: res.evaluation,
      });
    } catch (err) {
      setEvalError(err instanceof Error ? err.message : 'Anlık yapay zekâ okuması başarısız oldu.');
    } finally {
      setEvalLoading(false);
    }
  };

  const readSelectedFiles = async (files: File[]) => {
    if (!ocrTitleValid) {
      setOcrError('Fotoğraf çekmeden veya galeriden seçmeden önce yazının başlığını giriniz.');
      return;
    }
    const limited = files.slice(0, 2);
    if (limited.length === 0) return;
    setOcrError(null);
    setOcrResult(null);

    const readPromises = limited.map(
      (file) =>
        new Promise<{ previewUrl: string; dataBase64: string; name: string }>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = String(reader.result || '');
            resolve({ previewUrl: dataUrl, dataBase64: dataUrl, name: file.name });
          };
          reader.onerror = () => reject(new Error(`${file.name} okunamadı.`));
          reader.readAsDataURL(file);
        })
    );

    try {
      const loaded = await Promise.all(readPromises);
      setImages((prev) => [...prev, ...loaded].slice(0, 2));
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Görsel yüklenemedi.');
    }
  };

  const handleImagePick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    await readSelectedFiles(Array.from(e.target.files || []));
  };

  const runInstantOcr = async () => {
    if (!ocrTitleValid) {
      setOcrError('Önce yazının başlığını en az 2 karakter olarak giriniz.');
      return;
    }
    if (images.length === 0) {
      setOcrError('Önce kamera ile çekim yapın veya galeriden en az 1 sayfa fotoğrafı seçin.');
      return;
    }
    setOcrError(null);
    setOcrLoading(true);
    try {
      const res = await apiRequest<{
        ok: boolean;
        modelId: string;
        ocr: OcrResult;
        strippedExifBytes: number;
      }>('/api/demo/ocr', {
        method: 'POST',
        body: JSON.stringify({
          images: images.map((img, idx) => ({
            dataBase64: img.dataBase64,
            pageNumber: idx === 1 ? 2 : 1,
          })),
        }),
      });
      setOcrResult(res);
    } catch (err) {
      setOcrError(err instanceof Error ? err.message : 'Fotoğraftan yazı okunamadı.');
    } finally {
      setOcrLoading(false);
    }
  };

  const transferOcrToEvaluator = () => {
    if (!ocrResult) return;
    const text =
      ocrResult.ocr.paragraphs.length > 0
        ? ocrResult.ocr.paragraphs.join('\n\n')
        : ocrResult.ocr.rawText;
    setEssayTitle(ocrEssayTitle.trim() || ocrResult.ocr.extractedTitle.trim() || essayTitle);
    if (ocrResult.ocr.formattingObservation?.note) {
      setPaperLayoutNote(ocrResult.ocr.formattingObservation.note);
    }
    setEssayBody(text);
    setEvalResponse(null);
    setTab('text');
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      {/* Top public bar */}
      <header className="border-b border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:px-6">
          <Link to={user ? (user.role === 'teacher' ? '/ogretmen' : '/ogrenci') : '/giris'}>
            <BrandLogo />
          </Link>
          <div className="flex shrink-0 items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setChatOpen(true)}
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-sky-300 bg-sky-50 px-2.5 py-1.5 font-semibold text-sky-900 hover:bg-sky-100 sm:px-3 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200"
            >
              <MessageSquareText className="h-4 w-4 shrink-0 text-sky-700 dark:text-sky-400" />
              <span className="hidden sm:inline">Gemini AI Sohbet</span>
              <span className="sm:hidden">AI Sohbet</span>
            </button>
            <Link
              to="/sistem-durumu"
              className="hidden whitespace-nowrap rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 sm:inline-flex dark:border-slate-700 dark:text-slate-200"
            >
              Sistem Durumu
            </Link>
            <Link
              to={user ? (user.role === 'teacher' ? '/ogretmen' : '/ogrenci') : '/giris'}
              className="whitespace-nowrap rounded-lg bg-slate-900 px-3 py-1.5 font-semibold text-white hover:bg-slate-800 sm:px-3.5 dark:bg-sky-600"
            >
              {user ? 'Panele Dön' : 'Oturum Aç'}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6">
        <PageHeader
          title="Canlı Demo — Anlık Yazı Okuma, Tür Ölçütleri ve Gemini Sohbet"
          subtitle="Şiir, Hikâye veya Düşünce Yazısı seçip kriterleri belirleyin; 100 üzerinden puanlama, puan kırma nedenleri, cetvel ve AI sohbeti anında deneyin."
          action={
            <div className="flex items-center gap-2 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 font-medium ${
                  systemStatus?.geminiConfigured
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {systemStatus?.geminiConfigured
                    ? `Gemini Aktif (${systemStatus.geminiModel})`
                    : 'GEMINI_API_KEY Bekleniyor'}
                </span>
              </span>
            </div>
          }
        />

        {/* Mode Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setTab('text')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
              tab === 'text'
                ? 'bg-slate-900 text-white dark:bg-sky-600'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            <FileText className="h-4 w-4" />
            <span>Anlık Metin Okuma ve Değerlendirme</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('ocr')}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
              tab === 'ocr'
                ? 'bg-slate-900 text-white dark:bg-sky-600'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200'
            }`}
          >
            <Camera className="h-4 w-4" />
            <span>Kamerayla / Galeriden Yazı Okuma (OCR)</span>
          </button>
        </div>

        {tab === 'text' ? (
          <div className="space-y-6">
            {/* Writing Type & Custom Criteria Selector */}
            <WritingTypeCriteriaPanel
              writingType={writingType}
              onChangeWritingType={loadPreset}
              criteria={typeCriteria}
              onChangeCriteria={setTypeCriteria}
              title="1. Yazı Türünü Seçin ve İstenen Kriterleri Belirleyin (Şiir / Hikâye / Düşünce)"
            />

            <form
              onSubmit={runInstantEvaluation}
              className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
                <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  2. Yazı Metni, Başlık (20 puan) ve Kâğıt Düzeni
                </div>

                <div className="flex items-center gap-4 font-mono-tabular text-xs text-slate-600 dark:text-slate-400">
                  <span>
                    Kelime:{' '}
                    <strong className={liveWords >= 250 || writingType === 'siir' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}>
                      {liveWords}
                    </strong>
                    {writingType !== 'siir' && ' / min 250'}
                  </span>
                  <span>
                    {writingType === 'siir' ? 'Kıta' : 'Paragraf'}:{' '}
                    <strong className="text-slate-900 dark:text-slate-100">{liveParagraphs}</strong>
                  </span>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="demo-asg" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Konu / Tema
                  </label>
                  <input
                    id="demo-asg"
                    type="text"
                    value={assignmentTitle}
                    onChange={(e) => setAssignmentTitle(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="demo-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                    Yazı Başlığı (20 Puanlık Ölçüt)
                  </label>
                  <input
                    id="demo-title"
                    type="text"
                    required
                    value={essayTitle}
                    onChange={(e) => setEssayTitle(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="mt-3">
                <label htmlFor="demo-layout-note" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Kâğıt Düzeni / Görünüm Notu (Örn. kâğıt düzeni kötü ise puan kırma nedeni olarak yansır)
                </label>
                <input
                  id="demo-layout-note"
                  type="text"
                  value={paperLayoutNote}
                  onChange={(e) => setPaperLayoutNote(e.target.value)}
                  placeholder="Örn. Kenar boşluğu düzgün veya satırlar eğik / kâğıt düzeni dağınık..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              <div className="mt-4">
                <label htmlFor="demo-body" className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Okunacak ve Değerlendirilecek Metin
                </label>
                <textarea
                  id="demo-body"
                  rows={10}
                  required
                  value={essayBody}
                  onChange={(e) => setEssayBody(e.target.value)}
                  placeholder="Öğrenci yazısını, şiirini veya hikâyesini buraya yazın..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-4 font-editorial text-base leading-relaxed text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
              </div>

              {evalError && (
                <div className="mt-4">
                  <AlertBanner variant="error">{evalError}</AlertBanner>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Her ölçüt 100 üzerinden (%) puanlanır; puan kırılan noktalarda gerekçesi belirtilir.
                </span>
                <button
                  type="submit"
                  disabled={evalLoading}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600 dark:hover:bg-sky-500"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>{evalLoading ? 'Yapay Zekâ Okuyor ve Puanlıyor...' : 'Anlık Oku ve Değerlendir'}</span>
                </button>
              </div>
            </form>

            {evalResponse && (
              <div className="space-y-4">
                <div className="grid gap-4 sm:grid-cols-3">
                  <StatTile label="Kelime Sayısı" value={evalResponse.metrics.wordCount} />
                  <StatTile
                    label={writingType === 'siir' ? 'Kıta Sayısı' : 'Paragraf Sayısı'}
                    value={evalResponse.metrics.paragraphCount}
                  />
                  <StatTile
                    label="250 Kelime Resmî Ödev Şartı"
                    value={evalResponse.metrics.eligibleForOfficialAssignment ? 'Uygun' : `${evalResponse.metrics.missingWordsFor250} eksik`}
                  />
                </div>
                <EvaluationBreakdown evaluation={evalResponse.evaluation} />
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-6">
            {/* Step 1: Title FIRST */}
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <label htmlFor="demo-ocr-title" className="block text-sm font-semibold text-slate-900 dark:text-slate-100">
                1. Adım: Yazının Başlığını Girin (Fotoğraftan Önce Zorunlu)
              </label>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Fotoğraf çekmeden veya galeriden yüklemeden önce yazının başlığını yazın.
              </p>
              <input
                id="demo-ocr-title"
                type="text"
                value={ocrEssayTitle}
                onChange={(e) => setOcrEssayTitle(e.target.value)}
                placeholder="Örn. Okumanın Gücü / Zaman ve Kelimeler"
                className="mt-2.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-600 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
              />
            </div>

            <div className={`rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900 ${!ocrTitleValid ? 'opacity-65' : ''}`}>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    2. Adım: Kamerayla Çek veya Galeriden Yükle (1–2 Sayfa)
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Görsellerden EXIF/konum bilgileri otomatik temizlenir ve Gemini Vision ile Türkçe metne çevrilir.
                  </p>
                </div>

                {images.length > 0 && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setRotation((r) => (r + 90) % 360)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      <RotateCw className="h-3.5 w-3.5" />
                      <span>Önizlemeyi Döndür</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setImages([]);
                        setOcrResult(null);
                      }}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                    >
                      Temizle
                    </button>
                  </div>
                )}
              </div>

              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  disabled={!ocrTitleValid}
                  onClick={() => setCameraModalOpen(true)}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Camera className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                  <span>Kamerayla Çek</span>
                </button>

                <label
                  htmlFor="demo-ocr-gallery"
                  className={`inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-800 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 ${
                    ocrTitleValid ? 'cursor-pointer hover:bg-slate-50' : 'cursor-not-allowed opacity-40'
                  }`}
                >
                  <ImageIcon className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                  <span>Galeriden Yükle</span>
                  <input
                    id="demo-ocr-gallery"
                    type="file"
                    accept="image/jpeg,image/png"
                    multiple
                    disabled={!ocrTitleValid}
                    onChange={handleImagePick}
                    className="sr-only"
                  />
                </label>

                <label
                  htmlFor="demo-ocr-capture"
                  className={`inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs font-medium text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 ${
                    ocrTitleValid ? 'cursor-pointer hover:bg-slate-100' : 'cursor-not-allowed opacity-40'
                  }`}
                >
                  <Upload className="h-4 w-4" />
                  <span>Cihaz Kamerası</span>
                  <input
                    id="demo-ocr-capture"
                    type="file"
                    accept="image/jpeg,image/png"
                    capture="environment"
                    disabled={!ocrTitleValid}
                    onChange={handleImagePick}
                    className="sr-only"
                  />
                </label>
              </div>

              {images.length > 0 && (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  {images.map((img, i) => (
                    <div key={i} className="overflow-hidden rounded-lg border border-slate-200 p-3 dark:border-slate-800">
                      <div className="mb-2 text-xs font-medium text-slate-600 dark:text-slate-400">
                        {i + 1}. Sayfa · {img.name}
                      </div>
                      <img
                        src={img.previewUrl}
                        alt={`${i + 1}. sayfa önizlemesi`}
                        style={{ transform: `rotate(${rotation}deg)` }}
                        className="max-h-72 w-full rounded object-contain transition-transform"
                      />
                    </div>
                  ))}
                </div>
              )}

              {ocrError && (
                <div className="mt-4">
                  <AlertBanner variant="error">{ocrError}</AlertBanner>
                </div>
              )}

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  disabled={ocrLoading || images.length === 0 || !ocrTitleValid}
                  onClick={runInstantOcr}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-sky-600"
                >
                  <Camera className="h-4 w-4" />
                  <span>{ocrLoading ? 'Fotoğraf Okunuyor...' : 'Fotoğraftan Anlık Oku (OCR)'}</span>
                </button>
              </div>
            </div>

            {ocrResult && (
              <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>
                        Metin Okundu · Güven: %{Math.round(ocrResult.ocr.confidence * 100)} · Model: {ocrResult.modelId}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500">
                      EXIF temizliği: {ocrResult.strippedExifBytes} bayt meta veri kaldırıldı ·{' '}
                      {ocrResult.ocr.formattingObservation.note}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={transferOcrToEvaluator}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
                  >
                    <span>Bu Metni AI Değerlendirmesine Aktar</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                <h3 className="font-editorial text-xl font-semibold text-slate-900 dark:text-slate-100">
                  {ocrEssayTitle.trim() || ocrResult.ocr.extractedTitle}
                </h3>

                <div className="whitespace-pre-line font-editorial text-base leading-relaxed text-slate-800 dark:text-slate-200">
                  {ocrResult.ocr.paragraphs.length > 0
                    ? ocrResult.ocr.paragraphs.join('\n\n')
                    : ocrResult.ocr.rawText}
                </div>

                {ocrResult.ocr.readabilityIssues.length > 0 && (
                  <AlertBanner variant="warning" title="Okunabilirlik Notları">
                    <ul className="list-disc pl-4 text-xs">
                      {ocrResult.ocr.readabilityIssues.map((issue: string, idx: number) => (
                        <li key={idx}>{issue}</li>
                      ))}
                    </ul>
                  </AlertBanner>
                )}
              </div>
            )}
          </div>
        )}

        {/* Haftanın Birincileri, İkincileri ve Üçüncüleri (Örnek Kürsü) */}
        <WeeklyPodiumSection podium={DEMO_PODIUM_SAMPLE} isDemoPreview />
      </main>

      <CameraCaptureModal
        open={cameraModalOpen}
        onClose={() => setCameraModalOpen(false)}
        onCapture={(file) => void readSelectedFiles([file])}
      />

      <GeminiChatDrawer
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        apiEndpoint="/api/demo/chat"
        writingContext={{
          writingType,
          assignmentTitle,
          typeCriteria,
          currentDraftSnippet: essayBody,
        }}
      />
    </div>
  );
}
