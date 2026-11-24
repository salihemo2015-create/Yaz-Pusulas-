import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import { formatTurkishDateTime, WRITING_TYPE_LABELS } from '../../src/shared/validation';
import type { RankedSubmissionEntry, WritingType } from '../../src/shared/types';

const FONT_REGULAR = '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf';
const FONT_BOLD = '/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf';

function applyFonts(doc: PDFKit.PDFDocument) {
  if (fs.existsSync(FONT_REGULAR)) {
    doc.registerFont('TurkishRegular', FONT_REGULAR);
    doc.font('TurkishRegular');
  }
  if (fs.existsSync(FONT_BOLD)) {
    doc.registerFont('TurkishBold', FONT_BOLD);
  }
}

export function generateAssignmentPdfBuffer(params: {
  assignmentTitle: string;
  className: string;
  writingType: WritingType;
  publishedAt: string | null;
  deadlineAt: string | null;
  rankings: RankedSubmissionEntry[];
  averageScore: number;
  submissionRate: number;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 45 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    applyFonts(doc);

    const useBold = () => (fs.existsSync(FONT_BOLD) ? doc.font('TurkishBold') : doc.font('Helvetica-Bold'));
    const useRegular = () => (fs.existsSync(FONT_REGULAR) ? doc.font('TurkishRegular') : doc.font('Helvetica'));

    useBold().fontSize(18).fillColor('#0F172A').text('YazıPusulası — Haftalık Ödev ve Sıralama Raporu');
    doc.moveDown(0.3);
    useRegular()
      .fontSize(10)
      .fillColor('#475569')
      .text(`Oluşturulma Tarihi (Europe/Istanbul): ${formatTurkishDateTime(new Date().toISOString())}`);
    doc.moveDown(0.8);

    // Summary box
    doc.rect(45, doc.y, 505, 84).stroke('#CBD5E1');
    const boxTop = doc.y + 10;
    useBold().fontSize(12).fillColor('#0F172A').text(params.assignmentTitle, 58, boxTop, { width: 480 });
    useRegular()
      .fontSize(10)
      .fillColor('#334155')
      .text(
        `Sınıf: ${params.className}  |  Tür: ${WRITING_TYPE_LABELS[params.writingType]}  |  Sınıf Ortalaması: ${params.averageScore.toFixed(1)}  |  Teslim Başarısı: %${params.submissionRate.toFixed(0)}`,
        58,
        boxTop + 22,
        { width: 480 }
      )
      .text(
        `Yayınlanma: ${formatTurkishDateTime(params.publishedAt)}  |  Son Teslim: ${formatTurkishDateTime(params.deadlineAt)}`,
        58,
        boxTop + 44,
        { width: 480 }
      );

    doc.y = boxTop + 88;
    doc.moveDown(0.6);

    useBold().fontSize(12).fillColor('#0F172A').text('Sıralama ve Değerlendirme Tablosu');
    doc.moveDown(0.4);

    // Table Header
    const startY = doc.y;
    useBold().fontSize(9).fillColor('#1E293B');
    doc.text('Sıra', 45, startY, { width: 35 });
    doc.text('Öğrenci', 85, startY, { width: 145 });
    doc.text('Yazı Başlığı', 235, startY, { width: 155 });
    doc.text('Kelime', 395, startY, { width: 45, align: 'right' });
    doc.text('AI', 445, startY, { width: 40, align: 'right' });
    doc.text('Nihai Puan', 490, startY, { width: 60, align: 'right' });

    doc.moveTo(45, startY + 14).lineTo(550, startY + 14).stroke('#94A3B8');
    doc.y = startY + 20;

    if (params.rankings.length === 0) {
      useRegular().fontSize(10).fillColor('#64748B').text('Henüz onaylanmış veya sıralanmış teslim bulunmuyor.');
    } else {
      for (const row of params.rankings) {
        if (doc.y > 760) {
          doc.addPage();
          doc.y = 50;
        }
        const rowY = doc.y;
        useRegular().fontSize(9).fillColor('#0F172A');
        doc.text(`${row.rank}.`, 45, rowY, { width: 35 });
        doc.text(row.displayName, 85, rowY, { width: 145 });
        doc.text(row.title || 'Başlıksız', 235, rowY, { width: 155 });
        doc.text(String(row.wordCount), 395, rowY, { width: 45, align: 'right' });
        doc.text(row.aiScore !== null ? String(row.aiScore) : '—', 445, rowY, { width: 40, align: 'right' });
        useBold().text(String(row.finalScore), 490, rowY, { width: 60, align: 'right' });
        doc.moveTo(45, rowY + 16).lineTo(550, rowY + 16).stroke('#E2E8F0');
        doc.y = rowY + 22;
      }
    }

    doc.end();
  });
}

export function generateStudentPdfBuffer(params: {
  studentName: string;
  className: string;
  averageScore: number;
  totalSubmissions: number;
  history: Array<{
    assignmentTitle: string;
    writingType: WritingType;
    submittedAt: string | null;
    wordCount: number;
    aiScore: number | null;
    teacherScore: number | null;
    comment: string;
  }>;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 45 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    applyFonts(doc);
    const useBold = () => (fs.existsSync(FONT_BOLD) ? doc.font('TurkishBold') : doc.font('Helvetica-Bold'));
    const useRegular = () => (fs.existsSync(FONT_REGULAR) ? doc.font('TurkishRegular') : doc.font('Helvetica'));

    useBold().fontSize(18).fillColor('#0F172A').text('YazıPusulası — Öğrenci Gelişim Raporu');
    doc.moveDown(0.3);
    useRegular()
      .fontSize(10)
      .fillColor('#475569')
      .text(`Öğrenci: ${params.studentName}  |  Sınıf: ${params.className}`)
      .text(`Toplam Teslim: ${params.totalSubmissions}  |  Ortalama Puan: ${params.averageScore.toFixed(1)}`)
      .text(`Rapor Tarihi: ${formatTurkishDateTime(new Date().toISOString())}`);
    doc.moveDown(1);

    for (const item of params.history) {
      if (doc.y > 720) {
        doc.addPage();
      }
      useBold().fontSize(11).fillColor('#0F172A').text(item.assignmentTitle);
      useRegular()
        .fontSize(9)
        .fillColor('#334155')
        .text(
          `Tür: ${WRITING_TYPE_LABELS[item.writingType]}  |  Kelime: ${item.wordCount}  |  AI Puanı: ${item.aiScore ?? '—'}  |  Öğretmen Puanı: ${item.teacherScore ?? '—'}  |  Teslim: ${formatTurkishDateTime(item.submittedAt)}`
        );
      if (item.comment) {
        useRegular().fontSize(9).fillColor('#1E293B').text(`Öğretmen Yorumu: ${item.comment}`);
      }
      doc.moveDown(0.6);
      doc.moveTo(45, doc.y).lineTo(550, doc.y).stroke('#E2E8F0');
      doc.moveDown(0.6);
    }

    doc.end();
  });
}
