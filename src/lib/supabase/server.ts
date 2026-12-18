import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { cookies, headers } from 'next/headers';

function readSupabaseEnv(): { url: string; key: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    throw new Error('Missing Supabase server environment variables');
  }
  return { url, key };
}

/**
 * User-scoped Supabase client. Uses the caller's session cookie, or an
 * Authorization bearer access token when a test or API client sends one.
 * The publishable key is the API key. The service-role key is never read here.
 */
export async function createSupabaseServerClient(): Promise<SupabaseClient> {
  const { url, key } = readSupabaseEnv();
  const headerStore = await headers();
  const authorization = headerStore.get('authorization');

  if (authorization && /^Bearer\s+\S+/i.test(authorization)) {
    return createClient(url, key, {
      global: { headers: { Authorization: authorization } },
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }

  const cookieStore = await cookies();

  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) => {
            cookieStore.set(name, value, options);
          });
        } catch {
          // Server Components cannot always write cookies.
        }
      },
    },
  });
}
