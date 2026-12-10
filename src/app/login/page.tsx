"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Lock, Mail, Sparkles } from "lucide-react";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";

export default function LoginPage() {
  const router = useRouter();
  const configured = isSupabaseConfigured();
  const [tab, setTab] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: "error" | "ok"; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = createSupabaseBrowserClient();
    if (!supabase) {
      setMessage({
        type: "error",
        text: "Supabase aún no está configurado en .env.local. Podés entrar directamente al Modo Demo o configurar tus claves.",
      });
      return;
    }

    setLoading(true);
    setMessage(null);
    try {
      if (tab === "login") {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        // Respeta el parámetro ?next= si apunta a una ruta interna segura (ej. flujo OAuth /oauth/authorize)
        const nextParam =
          typeof window !== "undefined"
            ? new URLSearchParams(window.location.search).get("next")
            : null;
        const safeNext =
          nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//")
            ? nextParam
            : "/";
        router.push(safeNext);
        router.refresh();
      } else {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: fullName || email.split("@")[0] } },
        });
        if (error) throw error;
        setMessage({
          type: "ok",
          text: "Cuenta creada correctamente. Revisá tu email (si activaste confirmación) o iniciá sesión.",
        });
        setTab("login");
      }
    } catch (err) {
      setMessage({
        type: "error",
        text: err instanceof Error ? err.message : "Error de autenticación",
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[#090d16] text-slate-100">
      <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-[#111827] p-7 shadow-2xl space-y-6">
        <div className="text-center space-y-2">
          <img
            src="/icons/logo-finanzas.svg"
            alt="FinanzasPro"
            className="mx-auto h-14 w-14 rounded-2xl shadow-lg shadow-emerald-500/25"
          />
          <h1 className="text-2xl font-bold tracking-tight">FinanzasPro</h1>
          <p className="text-xs text-slate-400">
            Cuentas ilimitadas, automatizaciones, importador CSV/Excel y API lista para IA.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-900 p-1">
          <button
            type="button"
            onClick={() => setTab("login")}
            className={`rounded-lg py-2 text-xs font-semibold transition ${
              tab === "login" ? "bg-emerald-500 text-slate-950" : "text-slate-400"
            }`}
          >
            Iniciar sesión
          </button>
          <button
            type="button"
            onClick={() => setTab("register")}
            className={`rounded-lg py-2 text-xs font-semibold transition ${
              tab === "register" ? "bg-emerald-500 text-slate-950" : "text-slate-400"
            }`}
          >
            Crear cuenta
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {tab === "register" && (
            <div>
              <label className="text-xs text-slate-400 block mb-1">Nombre</label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Tu nombre"
                className="fp-input w-full"
              />
            </div>
          )}

          <div>
            <label className="text-xs text-slate-400 block mb-1">Correo electrónico</label>
            <div className="relative">
              <Mail className="h-4 w-4 text-slate-500 absolute left-3 top-3" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@email.com"
                className="fp-input w-full pl-9"
              />
            </div>
          </div>

          <div>
            <label className="text-xs text-slate-400 block mb-1">Contraseña</label>
            <div className="relative">
              <Lock className="h-4 w-4 text-slate-500 absolute left-3 top-3" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="fp-input w-full pl-9"
              />
            </div>
          </div>

          {message && (
            <div
              className={`rounded-xl px-3 py-2 text-xs border ${
                message.type === "error"
                  ? "bg-rose-500/15 border-rose-500/30 text-rose-300"
                  : "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
              }`}
            >
              {message.text}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full flex items-center justify-center gap-2 rounded-xl bg-emerald-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
          >
            {loading ? "Procesando..." : tab === "login" ? "Ingresar" : "Registrarme"}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <div className="pt-4 border-t border-slate-800 space-y-2.5">
          {!configured && (
            <p className="text-[11px] text-amber-300/90 text-center">
              Variables de Supabase no detectadas en el entorno. Usá el Modo Demo para probar toda la app ahora mismo.
            </p>
          )}
          <Link
            href="/"
            className="w-full flex items-center justify-center gap-2 rounded-xl border border-slate-700 py-2.5 text-xs font-semibold text-slate-200 hover:bg-slate-800 transition"
          >
            <Sparkles className="h-4 w-4 text-emerald-400" />
            Entrar al Modo Demo interactivo
          </Link>
        </div>
      </div>
    </div>
  );
}