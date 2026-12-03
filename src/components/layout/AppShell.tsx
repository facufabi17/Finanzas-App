"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  BarChart3,
  Bot,
  CalendarClock,
  Eye,
  EyeOff,
  LayoutDashboard,
  ListOrdered,
  LogIn,
  LogOut,
  Moon,
  Plus,
  Settings,
  Sun,
  Wallet,
} from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { QuickAddModal } from "@/components/transactions/QuickAddModal";
import { cn } from "@/lib/utils/format";

const NAV_ITEMS = [
  { href: "/", label: "Inicio", icon: LayoutDashboard },
  { href: "/transactions", label: "Registros", icon: ListOrdered },
  { href: "/accounts", label: "Cuentas", icon: Wallet },
  { href: "/analytics", label: "Estadísticas", icon: BarChart3 },
  { href: "/planning", label: "Planificación", icon: CalendarClock },
  { href: "/automations", label: "IA & Reglas", icon: Bot },
  { href: "/settings", label: "Ajustes", icon: Settings },
];

const MOBILE_TABS = [
  { href: "/", label: "Inicio", icon: LayoutDashboard },
  { href: "/transactions", label: "Registros", icon: ListOrdered },
  { href: "/accounts", label: "Cuentas", icon: Wallet },
  { href: "/planning", label: "Plan", icon: CalendarClock },
  { href: "/automations", label: "IA", icon: Bot },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { data, mode, userEmail, openQuickAdd, toggleHideAmounts, toggleTheme, signOut } = useFinance();

  // En /login mostramos vista limpia sin sidebar ni barra móvil
  if (pathname === "/login") {
    return <>{children}</>;
  }

  return (
    <div className="min-h-screen flex flex-col lg:flex-row">
      {/* Sidebar fijo en escritorio */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0d1321] px-4 py-5 z-30">
        <div className="flex items-center gap-3 px-2 mb-6">
          <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center text-slate-950 font-black shadow-lg shadow-emerald-500/20">
            F$
          </div>
          <div>
            <p className="font-bold tracking-tight text-base leading-none">FinanzasPro</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
              {mode === "supabase" ? "Nube Supabase" : "Modo Demo Local"}
            </p>
          </div>
        </div>

        <button
          onClick={() => openQuickAdd()}
          className="mb-5 flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-slate-950 shadow-lg shadow-emerald-500/20 hover:bg-emerald-400 transition active:scale-[0.98]"
        >
          <Plus className="h-4 w-4 stroke-[2.5]" />
          Nuevo movimiento
        </button>

        <nav className="flex-1 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition",
                  active
                    ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25"
                    : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/60 hover:text-slate-900 dark:hover:text-slate-100"
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="pt-4 mt-4 border-t border-slate-200 dark:border-slate-800/80 space-y-2">
          <div className="flex items-center justify-between px-2">
            <button
              onClick={toggleHideAmounts}
              className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 hover:text-emerald-500"
              title="Ocultar o mostrar montos"
            >
              {data.profile.hide_amounts ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              {data.profile.hide_amounts ? "Ocultos" : "Visibles"}
            </button>
            <button
              onClick={toggleTheme}
              className="rounded-lg p-1.5 text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="Cambiar tema claro/oscuro"
            >
              {data.profile.theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
          </div>
          <div className="flex items-center justify-between rounded-xl bg-slate-100 dark:bg-slate-900/80 px-3 py-2 text-xs">
            <span className="truncate max-w-[140px] text-slate-600 dark:text-slate-300">{userEmail}</span>
            {mode === "supabase" ? (
              <button onClick={signOut} className="text-rose-400 hover:text-rose-300" title="Cerrar sesión">
                <LogOut className="h-4 w-4" />
              </button>
            ) : (
              <Link href="/login" className="text-emerald-500 hover:text-emerald-400" title="Iniciar sesión">
                <LogIn className="h-4 w-4" />
              </Link>
            )}
          </div>
        </div>
      </aside>

      {/* Contenedor principal */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* Header compacto móvil */}
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-slate-200 dark:border-slate-800/80 bg-white/90 dark:bg-[#090d16]/90 backdrop-blur px-4 py-3">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="h-8 w-8 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center text-slate-950 font-black text-xs">
              F$
            </div>
            <div>
              <p className="font-bold text-sm leading-none">FinanzasPro</p>
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                {mode === "supabase" ? "Sincronizado" : "Modo Demo"}
              </p>
            </div>
          </Link>

          <div className="flex items-center gap-1.5">
            <button
              onClick={toggleHideAmounts}
              className="rounded-xl p-2 text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Alternar visibilidad de montos"
            >
              {data.profile.hide_amounts ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
            <button
              onClick={toggleTheme}
              className="rounded-xl p-2 text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Cambiar tema"
            >
              {data.profile.theme === "light" ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
            </button>
            <Link
              href="/analytics"
              className="rounded-xl p-2 text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Estadísticas"
            >
              <BarChart3 className="h-4 w-4" />
            </Link>
            <Link
              href="/settings"
              className="rounded-xl p-2 text-slate-500 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Ajustes"
            >
              <Settings className="h-4 w-4" />
            </Link>
          </div>
        </header>

        {/* Banner discreto si está en Modo Demo */}
        {mode === "demo" && (
          <div className="bg-emerald-500/10 border-b border-emerald-500/20 px-4 py-1.5 text-xs text-emerald-700 dark:text-emerald-300 flex items-center justify-between gap-2">
            <span>
              Estás explorando el <strong>Modo Demo interactivo</strong> (cambios guardados en este navegador).
            </span>
            <Link href="/login" className="underline font-semibold whitespace-nowrap hover:text-emerald-400">
              Conectar cuenta
            </Link>
          </div>
        )}

        <main className="flex-1 px-4 py-5 pb-28 lg:pb-10 lg:px-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>

      {/* Botón flotante "+" móvil para registrar movimientos en 2 clics */}
      <button
        onClick={() => openQuickAdd()}
        className="lg:hidden fixed right-4 bottom-20 z-40 h-14 w-14 rounded-full bg-emerald-500 text-slate-950 shadow-xl shadow-emerald-500/35 flex items-center justify-center active:scale-95 transition hover:bg-emerald-400"
        aria-label="Nuevo movimiento rápido"
      >
        <Plus className="h-7 w-7 stroke-[2.5]" />
      </button>

      {/* Barra inferior fija de navegación PWA en móvil */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0d1321]/95 backdrop-blur px-2 py-1.5">
        <div className="grid grid-cols-5 gap-1">
          {MOBILE_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = pathname === tab.href;
            return (
              <Link
                key={tab.href}
                href={tab.href}
                className={cn(
                  "flex flex-col items-center justify-center py-1 rounded-xl text-[11px] font-medium transition",
                  active ? "text-emerald-500" : "text-slate-500 dark:text-slate-400"
                )}
              >
                <Icon className="h-5 w-5 mb-0.5" />
                <span>{tab.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Modal global de registro rápido en 2 clics */}
      <QuickAddModal />
    </div>
  );
}