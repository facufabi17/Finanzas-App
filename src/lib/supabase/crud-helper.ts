import type { FinanceDataset } from "@/types/finance";
import { createSupabaseBrowserClient } from "./client";

export const DEMO_STORAGE_KEY = "finanzaspro_demo_dataset_v1";

// Guarda el dataset de demo de forma segura en localStorage
export function saveDemoStorage(dataset: FinanceDataset): void {
  try {
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(dataset));
  } catch {
    // Ignora error en modo incógnito o sin cuota
  }
}

// Lee el dataset de demo desde localStorage si existe
export function loadDemoStorage(): FinanceDataset | null {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as FinanceDataset;
    return parsed && Array.isArray(parsed.accounts) ? parsed : null;
  } catch {
    return null;
  }
}

// Helper genérico para insertar o actualizar un registro en Supabase
export async function supabaseUpsertRecord(
  table: string,
  userId: string,
  payload: Record<string, unknown> & { id?: string }
): Promise<void> {
  const supabase = createSupabaseBrowserClient();
  if (!supabase) return;
  if (payload.id) {
    const { id, ...rest } = payload;
    await supabase.from(table).update(rest).eq("id", id);
  } else {
    await supabase.from(table).insert({ ...payload, user_id: userId });
  }
}

// Helper genérico para eliminar un registro por ID en Supabase
export async function supabaseDeleteRecord(table: string, id: string): Promise<void> {
  const supabase = createSupabaseBrowserClient();
  if (!supabase) return;
  await supabase.from(table).delete().eq("id", id);
}