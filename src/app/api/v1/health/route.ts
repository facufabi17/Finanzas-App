import { NextResponse } from "next/server";
import { isSupabaseAdminConfigured, isSupabaseConfigured } from "@/lib/supabase/config";

// Endpoint de verificación de salud y estado del servicio /api/v1
export async function GET() {
  return NextResponse.json({
    status: "ok",
    service: "FinanzasPro API v1",
    version: "1.0.0",
    timestamp: new Date().toISOString(),
    supabase_public_configured: isSupabaseConfigured(),
    supabase_admin_configured: isSupabaseAdminConfigured(),
  });
}
