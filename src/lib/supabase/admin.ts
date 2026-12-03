import { createClient } from "@supabase/supabase-js";
import { isSupabaseAdminConfigured } from "./config";

// Cliente administrativo (Service Role) usado exclusivamente en el backend para /api/v1/*
// donde el acceso se valida con API Key SHA-256 y se filtra estrictamente por user_id.
export function createSupabaseAdminClient() {
  if (!isSupabaseAdminConfigured()) {
    return null;
  }
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    }
  );
}
