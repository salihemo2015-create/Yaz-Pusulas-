import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bell, Camera, PenLine } from 'lucide-react';
import { useAuth } from '../../contexts/AuthContext';
import { apiRequest } from '../../services/api';
import { formatTurkishDateTime, WRITING_TYPE_LABELS } from '../../shared/validation';
import type { Assignment, NotificationItem, WeeklyPodiumData, WritingType } from '../../shared/types';
import {
  CountdownTimer,
  EmptyState,
  LoadingState,
  PageHeader,
  StatTile,
  StatusIndicator,
} from '../../components/ui/Primitives';
import { ProgressCharts } from '../../components/charts/ProgressCharts';
import { WeeklyPodiumSection } from '../../components/evaluation/WeeklyPodiumSection';

interface AssignmentWithSub extends Assignment {
  mySubmission: {
    id: string;
    submissionStatus: string;
    wordCount: number;
    submittedAt: string | null;
  } | null;
}

export function StudentDashboardPage() {
  const { user, systemStatus } = useAuth();
  const [assignments, setAssignments] = useState<AssignmentWithSub[]>([]);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [analytics, setAnalytics] = useState<{
    stats: {
      totalAssigned: number;
      completedCount: number;
      pendingCount: number;
      submissionRate: number;
      averageScore: number | null;
    };
    history: Array<{
      assignmentId: string;
      assignmentTitle: string;
      writingType: WritingType;
      submissionId: string;
      finalScore: number | null;
      wordCount: number;
      thinkingMethodsUsedCount: number;
      comment: string;
    }>;
  } | null>(null);
  const [podium, setPodium] = useState<WeeklyPodiumData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest<{ assignments: AssignmentWithSub[] }>('/api/assignments'),
      apiRequest<{ notifications: NotificationItem[] }>('/api/notifications'),
      apiRequest<typeof analytics>('/api/reports/student/analytics'),
      apiRequest<{ podium: WeeklyPodiumData | null }>('/api/reports/weekly-podium').catch(() => ({ podium: null })),
    ])
      .then(([aRes, nRes, anRes, podRes]) => {
        if (!active) return;
        setAssignments(aRes.assignments);
        setNotifications(nRes.notifications.filter((n) => !n.isRead).slice(0, 4));
        setAnalytics(anRes);
        setPodium(podRes.podium);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <LoadingState label="Öğrenci paneli yükleniyor..." />;

  const activeAssignment = assignments.find((a) => a.status === 'published') || assignments[0] || null;
  const latestEvaluated = analytics?.history.slice().reverse().find((h) => h.finalScore !== null) || null;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Merhaba, ${user?.fullName || 'Öğrenci'}`}
        subtitle={`${user?.className || 'Sınıfınız'} · Haftalık yazı çalışmalarınız ve gelişim özetiniz`}
        action={
          activeAssignment ? (
            <Link
              to={`/ogrenci/yaz/${activeAssignment.id}`}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500"
            >
              <PenLine className="h-4 w-4" />
              <span>Yazıya Başla</span>
            </Link>
          ) : null
        }
      />

      {/* Top KPI Row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile
          label="Ortalama Puan"
          value={analytics?.stats.averageScore !== null && analytics?.stats.averageScore !== undefined ? analytics.stats.averageScore : '—'}
          hint="Onaylanan çalışmalar"
        />
        <StatTile
          label="Tamamlanan Ödev"
          value={analytics?.stats.completedCount ?? 0}
          hint={`Toplam ${analytics?.stats.totalAssigned ?? 0} ödevden`}
        />
        <StatTile
          label="Teslim Başarısı"
          value={`%${analytics?.stats.submissionRate ?? 0}`}
          hint={`${analytics?.stats.pendingCount ?? 0} bekleyen ödev`}
        />
        <StatTile
          label="Son Değerlendirme"
          value={latestEvaluated ? `${latestEvaluated.finalScore} / 100` : '—'}
          hint={latestEvaluated ? latestEvaluated.assignmentTitle : 'Henüz açıklanmadı'}
        />
      </div>

      {/* Active Assignment Hero + Unread Notifications */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-8">
          {activeAssignment ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  Aktif Haftalık Ödev · {WRITING_TYPE_LABELS[activeAssignment.writingType]} · En az {activeAssignment.minimumWords} kelime
                </span>
                <CountdownTimer
                  deadlineAt={activeAssignment.deadlineAt}
                  serverTimeUtc={systemStatus?.serverTimeUtc}
                />
              </div>

              <h2 className="mt-3 font-editorial text-2xl font-semibold text-slate-900 dark:text-slate-50">
                {activeAssignment.title}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-slate-600 dark:text-slate-300">
                {activeAssignment.description}
              </p>

              <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-slate-100 pt-4 text-xs text-slate-600 dark:border-slate-800 dark:text-slate-400">
                <span>Son Teslim: {formatTurkishDateTime(activeAssignment.deadlineAt)}</span>
                <span>·</span>
                {activeAssignment.mySubmission ? (
                  <StatusIndicator status={activeAssignment.mySubmission.submissionStatus} />
                ) : (
                  <span>Henüz taslak oluşturulmadı</span>
                )}
              </div>

              <div className="mt-5 flex flex-wrap gap-3">
                <Link
                  to={`/ogrenci/yaz/${activeAssignment.id}`}
                  className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-sky-600"
                >
                  <PenLine className="h-3.5 w-3.5" />
                  <span>A4 Editörde Yaz</span>
                </Link>
                <Link
                  to={`/ogrenci/fotograf/${activeAssignment.id}`}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>El Yazısı Fotoğrafı Yükle</span>
                </Link>
                <Link
                  to={`/ogrenci/odevler/${activeAssignment.id}`}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-sky-700 hover:underline dark:text-sky-400"
                >
                  <span>Ödev Detayı</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ) : (
            <EmptyState
              title="Aktif haftalık ödev bulunmuyor"
              description="Öğretmeniniz yeni bir haftalık yazı konusu yayınladığında burada geri sayımla birlikte görünecektir."
            />
          )}
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-4 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
              <Bell className="h-4 w-4 text-sky-600" />
              <span>Okunmamış Bildirimler</span>
            </h3>
            <Link to="/bildirimler" className="text-xs font-medium text-sky-700 hover:underline dark:text-sky-400">
              Tümü
            </Link>
          </div>

          {notifications.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">Okunmamış yeni bildiriminiz yok.</p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
              {notifications.map((n) => (
                <div key={n.id} className="py-2.5">
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">{n.title}</div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Personal Progress Charts */}
      {analytics && <ProgressCharts data={analytics.history} />}

      {/* Haftanın Birincileri, İkincileri ve Üçüncüleri */}
      <WeeklyPodiumSection podium={podium} />
    </div>
  );
}
