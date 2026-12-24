import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

export interface AuthSessionSummary {
  userId: string;
  email: string;
  displayName: string;
  accessToken: string;
}

const supabaseUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const supabaseAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

let supabaseClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured) return null;
  if (!supabaseClient) {
    supabaseClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return supabaseClient;
}

function summarize(session: Session | null): AuthSessionSummary | null {
  if (!session?.user) return null;
  const metaName =
    typeof session.user.user_metadata?.display_name === 'string'
      ? session.user.user_metadata.display_name
      : session.user.email?.split('@')[0] ?? 'Student';
  return {
    userId: session.user.id,
    email: session.user.email ?? '',
    displayName: metaName,
    accessToken: session.access_token,
  };
}

export async function getCurrentAuthSession(): Promise<AuthSessionSummary | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getSession();
  return summarize(data.session);
}

export async function signInWithEmail(email: string, password: string): Promise<AuthSessionSummary> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured. Run in OFFLINE=true guest mode or set VITE_SUPABASE_* env vars.');
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(error?.message ?? 'Sign in failed.');
  const summary = summarize(data.session);
  if (!summary) throw new Error('Missing session after sign in.');
  return summary;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string
): Promise<{ session: AuthSessionSummary | null; needsEmailConfirm: boolean }> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: {
      data: { display_name: displayName },
    },
  });
  if (error) throw new Error(error.message);
  return {
    session: summarize(data.session),
    needsEmailConfirm: !data.session,
  };
}

export async function signOutSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
}
