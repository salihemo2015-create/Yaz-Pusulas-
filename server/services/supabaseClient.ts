import { createClient, type SupabaseClient } from '@supabase/supabase-js';

let cachedAdmin: SupabaseClient | null = null;
let cachedAnon: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(
    process.env.SUPABASE_URL?.trim() &&
      process.env.SUPABASE_ANON_KEY?.trim() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  );
}

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedAdmin) {
    cachedAdmin = createClient(
      process.env.SUPABASE_URL!.trim(),
      process.env.SUPABASE_SERVICE_ROLE_KEY!.trim(),
      { auth: { autoRefreshToken: false, persistSession: false } }
    );
  }
  return cachedAdmin;
}

export function getSupabaseAnon(): SupabaseClient | null {
  if (!process.env.SUPABASE_URL?.trim() || !process.env.SUPABASE_ANON_KEY?.trim()) return null;
  if (!cachedAnon) {
    cachedAnon = createClient(
      process.env.SUPABASE_URL.trim(),
      process.env.SUPABASE_ANON_KEY.trim(),
      { auth: { autoRefreshToken: false, persistSession: false } }
    );
  }
  return cachedAnon;
}

export async function checkSupabaseHealth(): Promise<{ configured: boolean; reachable: boolean }> {
  const configured = isSupabaseConfigured();
  if (!configured) return { configured: false, reachable: false };
  try {
    const admin = getSupabaseAdmin();
    if (!admin) return { configured, reachable: false };
    const { error } = await admin.from('profiles').select('id').limit(1);
    return { configured: true, reachable: !error };
  } catch {
    return { configured: true, reachable: false };
  }
}
