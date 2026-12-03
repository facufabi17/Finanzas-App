"use client";

import React, { useMemo, useState } from "react";
import { Download, RefreshCw, Smartphone, Sparkles, Trash2 } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { CATEGORY_ICON_OPTIONS, DEFAULT_CATEGORY_TREE } from "@/lib/catalog/default-categories";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { normalizeText } from "@/lib/utils/format";
import type { FlowType, TransactionType } from "@/types/finance";

export default function SettingsPage() {
  const {
    data,
    mode,
    refreshData,
    updateProfile,
    saveCategory,
    deleteCategory,
    saveSubcategory,
    deleteSubcategory,
    saveTag,
    deleteTag,
    saveTemplate,
    deleteTemplate,
    saveExchangeRate,
    resetDemoData,
  } = useFinance();

  // Categoría nueva
  const [catName, setCatName] = useState("");
  const [catFlow, setCatFlow] = useState<FlowType>("expense");
  const [catIcon, setCatIcon] = useState("Tag");
  const [catColor, setCatColor] = useState("#10b981");

  // Subcategoría nueva
  const [subParent, setSubParent] = useState("");
  const [subName, setSubName] = useState("");

  // Etiqueta nueva
  const [tagName, setTagName] = useState("");
  const [tagColor, setTagColor] = useState("#8b5cf6");

  // Plantilla rápida nueva
  const [tplName, setTplName] = useState("");
  const [tplType, setTplType] = useState<TransactionType>("expense");
  const [tplAmount, setTplAmount] = useState("");
  const [tplAccount] = useState(data.accounts[0]?.id || "");
  const [tplCat, setTplCat] = useState("");

  // Tipo de cambio manual
  const [fxFrom, setFxFrom] = useState("USD");
  const [fxTo, setFxTo] = useState(data.profile.base_currency);
  const [fxRate, setFxRate] = useState("1200");

  const [seedingWallet, setSeedingWallet] = useState(false);
  const [seedFeedback, setSeedFeedback] = useState<string | null>(null);

  const sortedCategories = useMemo(
    () => [...data.categories].sort((a, b) => a.sort_order - b.sort_order),
    [data.categories]
  );

  // Carga/completa de manera idempotente el árbol completo de 11 categorías Wallet y sus subcategorías
  const handleSeedWalletCatalog = async () => {
    setSeedingWallet(true);
    setSeedFeedback(null);
    try {
      if (mode === "supabase") {
        const supabase = createSupabaseBrowserClient();
        if (supabase) {
          // Primero intenta invocar la función SQL idempotente si ya se corrió migrate_wallet_categories.sql
          const { error: rpcError } = await supabase.rpc("seed_default_categories_for_user", {
            p_user_id: data.profile.id,
          });
          if (!rpcError) {
            await refreshData();
            setSeedFeedback("Catálogo Wallet (11 categorías y todas sus subcategorías) cargado correctamente en Supabase.");
            return;
          }

          // Fallback directo desde cliente usando el token RLS del usuario autenticado
          for (const cat of DEFAULT_CATEGORY_TREE) {
            let catId = data.categories.find(
              (c) => normalizeText(c.name) === normalizeText(cat.name)
            )?.id;

            if (!catId) {
              const { data: insertedCat } = await supabase
                .from("categories")
                .insert({
                  user_id: data.profile.id,
                  name: cat.name,
                  nature: cat.nature,
                  flow_type: cat.flow_type,
                  icon: cat.icon,
                  color: cat.color,
                  sort_order: cat.sort_order,
                })
                .select("id")
                .single();
              catId = insertedCat?.id;
            }

            if (catId) {
              const existingSubNames = new Set(
                data.subcategories
                  .filter((s) => s.category_id === catId)
                  .map((s) => normalizeText(s.name))
              );
              const missingSubs = cat.subcategories.filter(
                (s) => !existingSubNames.has(normalizeText(s.name))
              );
              if (missingSubs.length > 0) {
                await supabase.from("subcategories").insert(
                  missingSubs.map((s) => ({
                    user_id: data.profile.id,
                    category_id: catId,
                    name: s.name,
                    icon: cat.icon,
                    color: cat.color,
                  }))
                );
              }
            }
          }
          await refreshData();
          setSeedFeedback("Catálogo Wallet completado sin modificar tus movimientos existentes.");
          return;
        }
      }

      // Modo Demo
      for (const cat of DEFAULT_CATEGORY_TREE) {
        const existing = data.categories.find((c) => normalizeText(c.name) === normalizeText(cat.name));
        if (!existing) {
          await saveCategory({
            name: cat.name,
            nature: cat.nature,
            flow_type: cat.flow_type,
            icon: cat.icon,
            color: cat.color,
            is_hidden: false,
            sort_order: cat.sort_order,
          });
        }
      }
      setSeedFeedback("Catálogo Wallet verificado en Modo Demo.");
    } finally {
      setSeedingWallet(false);
    }
  };

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `finanzaspro-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Ajustes y Catálogo</h1>
        <p className="text-xs text-slate-400">
          Personalizá tu ciclo financiero, categorías, subcategorías, etiquetas, plantillas y tipos de cambio.
        </p>
      </div>

      {/* Preferencias generales */}
      <section className="fp-card p-5 space-y-4">
        <h2 className="font-bold text-sm">Perfil y preferencias</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          <div>
            <label className="text-slate-400 block mb-1">Moneda base</label>
            <select
              value={data.profile.base_currency}
              onChange={(e) => void updateProfile({ base_currency: e.target.value })}
              className="fp-input w-full"
            >
              <option value="ARS">ARS (Peso Argentino)</option>
              <option value="USD">USD (Dólar)</option>
              <option value="EUR">EUR (Euro)</option>
              <option value="MXN">MXN (Peso Mexicano)</option>
              <option value="CLP">CLP (Peso Chileno)</option>
              <option value="COP">COP (Peso Colombiano)</option>
              <option value="UYU">UYU (Peso Uruguayo)</option>
            </select>
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Día inicio del mes / ciclo (1-28)</label>
            <input
              type="number"
              min={1}
              max={28}
              value={data.profile.financial_cycle_start_day}
              onChange={(e) => void updateProfile({ financial_cycle_start_day: Number(e.target.value) || 1 })}
              className="fp-input w-full"
            />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Zona horaria</label>
            <input
              value={data.profile.timezone}
              onChange={(e) => void updateProfile({ timezone: e.target.value })}
              className="fp-input w-full"
            />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Tema visual</label>
            <select
              value={data.profile.theme}
              onChange={(e) => void updateProfile({ theme: e.target.value as "dark" | "light" })}
              className="fp-input w-full"
            >
              <option value="dark">Modo oscuro (por defecto)</option>
              <option value="light">Modo claro</option>
            </select>
          </div>
        </div>
      </section>

      {/* Categorías y Subcategorías */}
      <section className="fp-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="font-bold text-sm">
              Categorías y Subcategorías ({sortedCategories.length} / {data.subcategories.length})
            </h2>
            <p className="text-[11px] text-slate-400">
              Estructura completa estilo Wallet by BudgetBakers adaptada a Argentina, facultad y familia.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleSeedWalletCatalog()}
            disabled={seedingWallet}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {seedingWallet ? "Cargando..." : "Cargar / completar catálogo Wallet"}
          </button>
        </div>

        {seedFeedback && (
          <p className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-300">
            {seedFeedback}
          </p>
        )}

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!catName.trim()) return;
            await saveCategory({
              name: catName.trim(),
              nature: "need",
              flow_type: catFlow,
              icon: catIcon,
              color: catColor,
              is_hidden: false,
              sort_order: data.categories.length + 1,
            });
            setCatName("");
          }}
          className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs"
        >
          <input required value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="Nueva categoría..." className="fp-input sm:col-span-2" />
          <select value={catFlow} onChange={(e) => setCatFlow(e.target.value as FlowType)} className="fp-input">
            <option value="expense">Gasto</option>
            <option value="income">Ingreso</option>
            <option value="both">Ambos</option>
          </select>
          <select value={catIcon} onChange={(e) => setCatIcon(e.target.value)} className="fp-input">
            {CATEGORY_ICON_OPTIONS.map((ic) => (
              <option key={ic.value} value={ic.value}>{ic.label}</option>
            ))}
          </select>
          <div className="flex gap-2">
            <input type="color" value={catColor} onChange={(e) => setCatColor(e.target.value)} className="h-9 w-11 rounded-lg bg-transparent" />
            <button type="submit" className="flex-1 rounded-xl bg-emerald-500 font-bold text-slate-950">Agregar</button>
          </div>
        </form>

        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const parentId = subParent || sortedCategories[0]?.id;
            const parentObj = sortedCategories.find((c) => c.id === parentId);
            if (!parentId || !subName.trim()) return;
            await saveSubcategory({
              category_id: parentId,
              name: subName.trim(),
              icon: parentObj?.icon || "Tag",
              color: parentObj?.color || null,
              is_hidden: false,
            });
            setSubName("");
          }}
          className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs pt-2 border-t border-slate-800"
        >
          <select value={subParent || sortedCategories[0]?.id || ""} onChange={(e) => setSubParent(e.target.value)} className="fp-input">
            {sortedCategories.map((c) => <option key={c.id} value={c.id}>Padre: {c.name}</option>)}
          </select>
          <input required value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="Nueva subcategoría..." className="fp-input" />
          <button type="submit" className="rounded-xl bg-slate-800 font-semibold hover:bg-emerald-500 hover:text-slate-950">
            + Agregar subcategoría
          </button>
        </form>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2">
          {sortedCategories.map((cat) => {
            const subs = data.subcategories.filter((s) => s.category_id === cat.id);
            return (
              <div key={cat.id} className="rounded-xl border border-slate-800 bg-slate-900/40 p-3.5 text-xs space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2 font-semibold min-w-0">
                    <span
                      className="h-7 w-7 rounded-lg flex items-center justify-center text-white shrink-0"
                      style={{ backgroundColor: cat.color }}
                    >
                      <CategoryIcon name={cat.icon} className="h-4 w-4" />
                    </span>
                    <span className="truncate">{cat.name}</span>
                  </span>
                  <button onClick={() => void deleteCategory(cat.id)} className="text-slate-500 hover:text-rose-400 shrink-0">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                {subs.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {subs.map((s) => (
                      <span
                        key={s.id}
                        className="inline-flex items-center gap-1 rounded-full bg-slate-800/80 border border-slate-700/60 px-2.5 py-0.5 text-[11px]"
                      >
                        <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: cat.color }} />
                        {s.name}
                        <button onClick={() => void deleteSubcategory(s.id)} className="text-slate-500 hover:text-rose-400 ml-0.5">×</button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* Etiquetas y Monedas */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="fp-card p-5 space-y-3 text-xs">
          <h2 className="font-bold text-sm">Etiquetas</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!tagName.trim()) return;
              await saveTag({ name: tagName.trim().toLowerCase(), color: tagColor });
              setTagName("");
            }}
            className="flex gap-2"
          >
            <input required value={tagName} onChange={(e) => setTagName(e.target.value)} placeholder="Ej. vacaciones, maquetas" className="fp-input flex-1" />
            <input type="color" value={tagColor} onChange={(e) => setTagColor(e.target.value)} className="h-9 w-10 rounded bg-transparent" />
            <button type="submit" className="rounded-xl bg-emerald-500 px-3 font-bold text-slate-950">Crear</button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {data.tags.map((t) => (
              <span key={t.id} className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 px-2.5 py-1">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: t.color }} />
                #{t.name}
                <button onClick={() => void deleteTag(t.id)} className="text-slate-500 hover:text-rose-400">×</button>
              </span>
            ))}
          </div>
        </section>

        <section className="fp-card p-5 space-y-3 text-xs">
          <h2 className="font-bold text-sm">Tipos de cambio manuales</h2>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!Number(fxRate)) return;
              await saveExchangeRate({ from_currency: fxFrom, to_currency: fxTo, rate: Number(fxRate), source: "manual" });
            }}
            className="grid grid-cols-4 gap-2"
          >
            <input value={fxFrom} onChange={(e) => setFxFrom(e.target.value)} placeholder="USD" className="fp-input" />
            <input value={fxTo} onChange={(e) => setFxTo(e.target.value)} placeholder="ARS" className="fp-input" />
            <input type="number" step="any" value={fxRate} onChange={(e) => setFxRate(e.target.value)} className="fp-input" />
            <button type="submit" className="rounded-xl bg-emerald-500 font-bold text-slate-950">Guardar</button>
          </form>
          <div className="space-y-1.5">
            {data.exchangeRates.map((r) => (
              <div key={r.id} className="flex justify-between rounded-lg bg-slate-900/60 px-3 py-2">
                <span className="font-semibold">1 {r.from_currency} = {r.rate} {r.to_currency}</span>
                <span className="text-slate-400">{r.source}</span>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Plantillas rápidas */}
      <section className="fp-card p-5 space-y-3 text-xs">
        <h2 className="font-bold text-sm">Plantillas rápidas de movimientos</h2>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!tplName.trim()) return;
            await saveTemplate({
              name: tplName.trim(),
              type: tplType,
              amount: tplAmount ? Number(tplAmount) : null,
              account_id: tplAccount || null,
              to_account_id: null,
              category_id: tplCat || null,
              subcategory_id: null,
              description: tplName.trim(),
              merchant: null,
              tag_ids: [],
            });
            setTplName("");
            setTplAmount("");
          }}
          className="grid grid-cols-1 sm:grid-cols-5 gap-2"
        >
          <input required value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="Nombre plantilla" className="fp-input" />
          <select value={tplType} onChange={(e) => setTplType(e.target.value as TransactionType)} className="fp-input">
            <option value="expense">Gasto</option>
            <option value="income">Ingreso</option>
            <option value="transfer">Transferencia</option>
          </select>
          <input type="number" value={tplAmount} onChange={(e) => setTplAmount(e.target.value)} placeholder="Monto fijo" className="fp-input" />
          <select value={tplCat} onChange={(e) => setTplCat(e.target.value)} className="fp-input">
            <option value="">Categoría</option>
            {sortedCategories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <button type="submit" className="rounded-xl bg-emerald-500 font-bold text-slate-950">Agregar</button>
        </form>
        <div className="flex flex-wrap gap-2">
          {data.templates.map((tpl) => (
            <div key={tpl.id} className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/60 px-3 py-1.5">
              <span className="font-semibold">{tpl.name}</span>
              {tpl.amount ? <span className="text-slate-400">({tpl.amount})</span> : null}
              <button onClick={() => void deleteTemplate(tpl.id)} className="text-slate-500 hover:text-rose-400">×</button>
            </div>
          ))}
        </div>
      </section>

      {/* Exportación + PWA */}
      <section className="fp-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs">
        <div className="space-y-1">
          <h2 className="font-bold text-sm flex items-center gap-2">
            <Smartphone className="h-4 w-4 text-emerald-400" /> Copias de seguridad e instalación PWA
          </h2>
          <p className="text-slate-400">
            En Android (Chrome): Menú ⋮ → “Instalar aplicación”. En iOS (Safari): Compartir → “Agregar a pantalla de inicio”.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button onClick={exportJson} className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950">
            <Download className="h-4 w-4" /> Exportar JSON completo
          </button>
          {mode === "demo" && (
            <button onClick={resetDemoData} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 px-4 py-2 font-semibold hover:bg-slate-800">
              <RefreshCw className="h-4 w-4" /> Restablecer Demo
            </button>
          )}
        </div>
      </section>
    </div>
  );
}