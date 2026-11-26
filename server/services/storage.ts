import crypto from 'node:crypto';
import { createSupabaseUserClient, requireSupabaseAdmin } from './supabaseClient';

const BUCKET_NAME = 'submission-files';

export async function storePrivateSubmissionFile(params: {
  studentId: string;
  submissionId: string;
  pageNumber: 1 | 2;
  cleanBuffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png';
  accessToken?: string;
}): Promise<{ filePath: string; storageMode: 'supabase' }> {
  const ext = params.mimeType === 'image/png' ? 'png' : 'jpg';
  const safeName = `page-${params.pageNumber}-${crypto.randomUUID()}.${ext}`;
  const relativePath = `${params.studentId}/${params.submissionId}/${safeName}`;

  const client = params.accessToken ? createSupabaseUserClient(params.accessToken) : requireSupabaseAdmin();
  const { error } = await client.storage.from(BUCKET_NAME).upload(relativePath, params.cleanBuffer, {
    contentType: params.mimeType,
    upsert: true,
  });

  if (error) {
    throw new Error(`Supabase Storage yükleme hatası: ${error.message}`);
  }

  return { filePath: relativePath, storageMode: 'supabase' };
}

export async function getSignedFileUrl(params: {
  fileId: string;
  filePath: string;
  accessToken?: string;
}): Promise<string> {
  const client = params.accessToken ? createSupabaseUserClient(params.accessToken) : requireSupabaseAdmin();
  const { data, error } = await client.storage.from(BUCKET_NAME).createSignedUrl(params.filePath, 300);

  if (error || !data?.signedUrl) {
    throw new Error(`İmzalı fotoğraf bağlantısı oluşturulamadı: ${error?.message || 'Bilinmeyen hata'}`);
  }

  return data.signedUrl;
}

export async function readPrivateFileBuffer(filePath: string, accessToken?: string): Promise<Buffer> {
  const client = accessToken ? createSupabaseUserClient(accessToken) : requireSupabaseAdmin();
  const { data, error } = await client.storage.from(BUCKET_NAME).download(filePath);

  if (error || !data) {
    throw new Error(`Private Storage dosyası okunamadı: ${error?.message || 'Dosya bulunamadı'}`);
  }

  const arrayBuf = await data.arrayBuffer();
  return Buffer.from(arrayBuf);
}
