import { createBrowserClient } from "@supabase/ssr";
import { isSupabaseConfigured } from "./config";

// Cliente de Supabase para componentes de cliente (browser)
export function createSupabaseBrowserClient() {
  if (!isSupabaseConfigured()) {
    return null;
  }
  return createBrowserClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
}
