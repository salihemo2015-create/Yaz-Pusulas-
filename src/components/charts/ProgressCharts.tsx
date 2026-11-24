import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';

export interface HistoryChartPoint {
  assignmentTitle: string;
  finalScore: number | null;
  wordCount: number;
  thinkingMethodsUsedCount: number;
}

export function ProgressCharts({ data }: { data: HistoryChartPoint[] }) {
  const chartData = data.map((item, index) => ({
    hafta: `${index + 1}. Hafta`,
    konu: item.assignmentTitle,
    puan: item.finalScore ?? 0,
    kelime: item.wordCount,
    yontem: item.thinkingMethodsUsedCount,
  }));

  if (chartData.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
        Gelişim grafiği için en az bir değerlendirilmiş veya kaydedilmiş çalışma gereklidir.
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">Haftalık Puan Gelişimi</h3>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Onaylanan puanların haftalara göre değişimi</p>
        <div className="mt-4 h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="hafta" tick={{ fontSize: 12 }} />
              <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
              <Tooltip />
              <Line
                type="monotone"
                dataKey="puan"
                name="Puan"
                stroke="#0284c7"
                strokeWidth={2.5}
                dot={{ r: 4 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Kelime Sayısı ve Düşünceyi Geliştirme Yolları
        </h3>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Her çalışmada yazılan kelime adedi
        </p>
        <div className="mt-4 h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
              <XAxis dataKey="hafta" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip />
              <Bar dataKey="kelime" name="Kelime Sayısı" fill="#0d9488" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </div>
  );
}
