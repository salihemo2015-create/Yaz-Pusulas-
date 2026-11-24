import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { getSupabaseAdmin, isSupabaseConfigured } from './supabaseClient';
import { signFileAccessToken } from '../utils/authCrypto';

const PRIVATE_UPLOAD_ROOT = path.resolve(process.cwd(), 'data', 'private_uploads');

function ensurePrivateDir(dir: string) {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export async function storePrivateSubmissionFile(params: {
  studentId: string;
  submissionId: string;
  pageNumber: 1 | 2;
  cleanBuffer: Buffer;
  mimeType: 'image/jpeg' | 'image/png';
}): Promise<{ filePath: string; storageMode: 'supabase' | 'local' }> {
  const ext = params.mimeType === 'image/png' ? 'png' : 'jpg';
  const safeName = `page-${params.pageNumber}-${crypto.randomUUID()}.${ext}`;
  const relativePath = `${params.studentId}/${params.submissionId}/${safeName}`;

  if (isSupabaseConfigured()) {
    const admin = getSupabaseAdmin();
    if (admin) {
      const { error } = await admin.storage
        .from('submission-files')
        .upload(relativePath, params.cleanBuffer, {
          contentType: params.mimeType,
          upsert: true,
        });
      if (!error) {
        return { filePath: relativePath, storageMode: 'supabase' };
      }
      throw new Error(`Supabase Storage yükleme hatası: ${error.message}`);
    }
  }

  ensurePrivateDir(PRIVATE_UPLOAD_ROOT);
  const resolved = path.resolve(PRIVATE_UPLOAD_ROOT, relativePath);
  if (!resolved.startsWith(PRIVATE_UPLOAD_ROOT + path.sep)) {
    throw new Error('Geçersiz dosya yolu.');
  }
  ensurePrivateDir(path.dirname(resolved));
  fs.writeFileSync(resolved, params.cleanBuffer);
  return { filePath: relativePath, storageMode: 'local' };
}

export async function getSignedFileUrl(params: {
  fileId: string;
  filePath: string;
  viewerId: string;
}): Promise<string> {
  if (isSupabaseConfigured()) {
    const admin = getSupabaseAdmin();
    if (admin) {
      const { data, error } = await admin.storage
        .from('submission-files')
        .createSignedUrl(params.filePath, 300);
      if (!error && data?.signedUrl) {
        return data.signedUrl;
      }
    }
  }

  const { exp, sig } = signFileAccessToken(params.fileId, params.viewerId, 300);
  return `/api/files/signed/${encodeURIComponent(params.fileId)}?viewer=${encodeURIComponent(params.viewerId)}&exp=${exp}&sig=${encodeURIComponent(sig)}`;
}

export async function readPrivateFileBuffer(filePath: string): Promise<Buffer> {
  if (isSupabaseConfigured()) {
    const admin = getSupabaseAdmin();
    if (admin) {
      const { data, error } = await admin.storage.from('submission-files').download(filePath);
      if (!error && data) {
        const arrayBuf = await data.arrayBuffer();
        return Buffer.from(arrayBuf);
      }
    }
  }

  const resolved = path.resolve(PRIVATE_UPLOAD_ROOT, filePath);
  if (!resolved.startsWith(PRIVATE_UPLOAD_ROOT + path.sep)) {
    throw new Error('Geçersiz dosya yolu.');
  }
  return fs.readFileSync(resolved);
}
