"use client";

import React, { useMemo, useState } from "react";
import Papa from "papaparse";
import * as XLSX from "xlsx";
import { AlertTriangle, CheckCircle2, FileSpreadsheet, Sparkles, Upload } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { CategoryIcon } from "@/components/ui/CategoryIcon";
import { applyAutomationRules } from "@/lib/automation/rules-engine";
import { formatCurrency, formatDateInput, normalizeText } from "@/lib/utils/format";
import type { Transaction, TransactionType } from "@/types/finance";

interface ColumnMapping {
  date: string;
  amount: string;
  description: string;
  merchant: string;
  category: string;
  subcategory: string;
  type: string;
  tags: string;
  toAccount: string;
}

// Parsea montos en formato argentino/europeo o estadounidense
function parseFlexibleNumber(raw: unknown): number {
  if (typeof raw === "number") return raw;
  const str = String(raw || "")
    .replace(/[$€£\s]/g, "")
    .replace(/ARS|USD|EUR/gi, "")
    .trim();
  if (!str) return NaN;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(str)) {
    return Number(str.replace(/\./g, "").replace(",", "."));
  }
  if (/^-?\d+,\d+$/.test(str)) {
    return Number(str.replace(",", "."));
  }
  return Number(str.replace(/,/g, ""));
}

function parseFlexibleDate(raw: unknown): string {
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) return raw.toISOString();
  const s = String(raw || "").trim();
  if (!s) return new Date().toISOString();
  const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})$/);
  if (dmy) {
    const year = Number(dmy[3]) < 100 ? 2000 + Number(dmy[3]) : Number(dmy[3]);
    const dt = new Date(year, Number(dmy[2]) - 1, Number(dmy[1]), 12, 0, 0);
    if (!Number.isNaN(dt.getTime())) return dt.toISOString();
  }
  const parsed = new Date(s);
  return Number.isNaN(parsed.getTime()) ? new Date().toISOString() : parsed.toISOString();
}

// Importador paso a paso CSV (PapaParse) y Excel .xlsx/.xls (SheetJS) con categoría + subcategoría, reglas y duplicados
export function CsvXlsxImporter() {
  const { data, addTransactionsBulk } = useFinance();
  const activeAccounts = data.accounts.filter((a) => !a.is_archived);
  const visibleCategories = useMemo(
    () => data.categories.filter((c) => !c.is_hidden).sort((a, b) => a.sort_order - b.sort_order),
    [data.categories]
  );

  const [fileName, setFileName] = useState("");
  const [headers, setHeaders] = useState<string[]>([]);
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [targetAccountId, setTargetAccountId] = useState(activeAccounts[0]?.id || "");
  const [defaultCategoryId, setDefaultCategoryId] = useState("");
  const [defaultSubcategoryId, setDefaultSubcategoryId] = useState("");
  const [rowOverrides, setRowOverrides] = useState<Record<number, { category_id: string | null; subcategory_id: string | null }>>({});
  const [applyRules, setApplyRules] = useState(true);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [mapping, setMapping] = useState<ColumnMapping>({
    date: "",
    amount: "",
    description: "",
    merchant: "",
    category: "",
    subcategory: "",
    type: "",
    tags: "",
    toAccount: "",
  });
  const [importing, setImporting] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  const autoGuessMapping = (cols: string[]): ColumnMapping => {
    const pick = (hints: string[]) =>
      cols.find((c) => hints.some((h) => normalizeText(c).includes(h))) || "";
    return {
      date: pick(["fecha", "date", "dia", "time"]),
      amount: pick(["monto", "importe", "amount", "valor", "total"]),
      description: pick(["descripcion", "detalle", "concepto", "description"]),
      merchant: pick(["comercio", "merchant", "beneficiario", "destinatario"]),
      category: pick(["categoria", "category", "rubro"]),
      subcategory: pick(["subcategoria", "subcategory", "subrubro"]),
      type: pick(["tipo", "type", "movimiento"]),
      tags: pick(["etiqueta", "tag"]),
      toAccount: pick(["cuenta destino", "destino", "to_account"]),
    };
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setResultMsg(null);
    setRowOverrides({});

    const ext = file.name.split(".").pop()?.toLowerCase();
    if (ext === "xlsx" || ext === "xls") {
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: "array", cellDates: true });
      const sheet = wb.Sheets[wb.SheetNames[0]];
      const json = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
      const cols = json.length > 0 ? Object.keys(json[0]) : [];
      setHeaders(cols);
      setRows(json);
      setMapping(autoGuessMapping(cols));
    } else {
      Papa.parse<Record<string, unknown>>(file, {
        header: true,
        skipEmptyLines: true,
        complete: (res) => {
          const cols = res.meta.fields || (res.data[0] ? Object.keys(res.data[0]) : []);
          setHeaders(cols);
          setRows(res.data);
          setMapping(autoGuessMapping(cols));
        },
      });
    }
  };

  const defaultCatObj = visibleCategories.find((c) => c.id === defaultCategoryId) || null;
  const defaultSubs = data.subcategories.filter((s) => s.category_id === defaultCategoryId && !s.is_hidden);

  // Previsualización con resolución de categoría + subcategoría, reglas y duplicados
  const preview = useMemo(() => {
    if (!rows.length || !mapping.amount) return [];
    const targetAcc = activeAccounts.find((a) => a.id === targetAccountId);

    return rows.slice(0, 150).map((row, idx) => {
      const rawAmt = parseFlexibleNumber(row[mapping.amount]);
      const rawType = mapping.type ? normalizeText(String(row[mapping.type] || "")) : "";
      let type: TransactionType = rawAmt < 0 ? "expense" : "income";
      if (rawType.includes("gasto") || rawType.includes("egreso") || rawType.includes("debit") || rawType.includes("expense")) {
        type = "expense";
      } else if (rawType.includes("ingreso") || rawType.includes("credit") || rawType.includes("income")) {
        type = "income";
      } else if (rawType.includes("transf")) {
        type = "transfer";
      } else if (rawAmt > 0 && !mapping.type) {
        const dNorm = normalizeText(String(row[mapping.description] || ""));
        type = dNorm.includes("sueldo") || dNorm.includes("acreditacion") || dNorm.includes("ingreso") || dNorm.includes("beca")
          ? "income"
          : "expense";
      }

      const amount = Math.abs(rawAmt || 0);
      const dateIso = parseFlexibleDate(mapping.date ? row[mapping.date] : undefined);
      const description = String(row[mapping.description] || "Movimiento importado").trim();
      const merchant = mapping.merchant && row[mapping.merchant] ? String(row[mapping.merchant]).trim() : null;
      let toAccountId: string | null = null;
      if (type === "transfer" && mapping.toAccount && row[mapping.toAccount]) {
        const destNorm = normalizeText(String(row[mapping.toAccount]));
        toAccountId =
          activeAccounts.find((a) => a.id !== targetAccountId && normalizeText(a.name) === destNorm)?.id ||
          activeAccounts.find((a) => a.id !== targetAccountId && normalizeText(a.name).includes(destNorm))?.id ||
          null;
      }

      let catId: string | null = defaultCategoryId || null;
      let subId: string | null = defaultCategoryId ? defaultSubcategoryId || null : null;

      if (mapping.category && row[mapping.category]) {
        const rawCat = String(row[mapping.category]).trim();
        const [catPart, subPartFromSplit] = rawCat.split(/\s*[>›/]\s*/);
        const catNorm = normalizeText(catPart);
        const matchedCat = visibleCategories.find((c) => normalizeText(c.name) === catNorm)
          || visibleCategories.find((c) => normalizeText(c.name).includes(catNorm));
        if (matchedCat) {
          catId = matchedCat.id;
          subId = null;
          if (subPartFromSplit) {
            const sn = normalizeText(subPartFromSplit);
            subId = data.subcategories.find((s) => s.category_id === matchedCat.id && normalizeText(s.name).includes(sn))?.id || null;
          }
        } else {
          // Si la columna Categoría del CSV en realidad contiene el nombre de una subcategoría (típico de Wallet)
          const matchedSub = data.subcategories.find((s) => normalizeText(s.name) === catNorm || normalizeText(s.name).includes(catNorm));
          if (matchedSub) {
            catId = matchedSub.category_id;
            subId = matchedSub.id;
          }
        }
      }

      if (mapping.subcategory && row[mapping.subcategory]) {
        const subNorm = normalizeText(String(row[mapping.subcategory]));
        const matchedSub = data.subcategories.find(
          (s) => (!catId || s.category_id === catId) && (normalizeText(s.name) === subNorm || normalizeText(s.name).includes(subNorm))
        );
        if (matchedSub) {
          catId = matchedSub.category_id;
          subId = matchedSub.id;
        }
      }

      const tagIds: string[] = [];
      if (mapping.tags && row[mapping.tags]) {
        const parts = String(row[mapping.tags]).split(/[,;]+/).map(normalizeText);
        for (const p of parts) {
          const found = data.tags.find((t) => normalizeText(t.name) === p);
          if (found) tagIds.push(found.id);
        }
      }

      let matchedRules: string[] = [];
      if (applyRules && targetAcc) {
        const res = applyAutomationRules(
          { account_id: targetAcc.id, category_id: catId, subcategory_id: subId, amount, type, description, tag_ids: tagIds },
          data.automationRules,
          "on_import",
          data.tags
        );
        catId = res.candidate.category_id ?? catId;
        subId = res.candidate.subcategory_id ?? subId;
        type = res.candidate.type;
        matchedRules = res.matchedRuleNames;
      }

      // Respeta edición manual por fila si el usuario la ajustó en la vista previa
      if (rowOverrides[idx]) {
        catId = rowOverrides[idx].category_id;
        subId = rowOverrides[idx].subcategory_id;
      }

      const dayKey = formatDateInput(dateIso);
      const isDuplicate = data.transactions.some(
        (existing) =>
          existing.account_id === targetAccountId &&
          formatDateInput(existing.transaction_date) === dayKey &&
          Math.abs(existing.amount - amount) < 0.05
      );

      const candidate: Omit<Transaction, "id" | "user_id" | "created_at"> = {
        account_id: targetAccountId,
        to_account_id: type === "transfer" ? toAccountId : null,
        category_id: type === "transfer" ? null : catId,
        subcategory_id: type === "transfer" ? null : subId,
        amount,
        currency: targetAcc?.currency || data.profile.base_currency,
        exchange_rate_to_base: 1,
        type,
        description,
        merchant,
        notes: `Importado de ${fileName}`,
        transaction_date: dateIso,
        status: "posted",
        linked_transaction_id: null,
        source: "csv_import",
        external_ref: null,
        tag_ids: tagIds,
      };

      return { idx, candidate, matchedRules, isDuplicate, valid: amount > 0 };
    });
  }, [activeAccounts, applyRules, data.automationRules, data.profile.base_currency, data.subcategories, data.tags, data.transactions, defaultCategoryId, defaultSubcategoryId, fileName, mapping, rowOverrides, rows, targetAccountId, visibleCategories]);

  const validToImport = preview.filter((p) => p.valid && (!skipDuplicates || !p.isDuplicate));
  const duplicateCount = preview.filter((p) => p.isDuplicate).length;

  const handleConfirmImport = async () => {
    if (!validToImport.length) return;
    setImporting(true);
    try {
      const count = await addTransactionsBulk(
        validToImport.map((p) => p.candidate),
        false // Las reglas ya fueron aplicadas y revisadas en la vista previa
      );
      setResultMsg(`Se importaron ${count} movimientos correctamente con sus categorías y subcategorías.`);
      setRows([]);
      setHeaders([]);
      setFileName("");
      setRowOverrides({});
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="fp-card p-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-base flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5 text-emerald-400" />
            Importador CSV / Excel (.xlsx, .xls)
          </h2>
          <p className="text-xs text-slate-400">
            Mapeá columnas (incluyendo Categoría y Subcategoría), evitá duplicados y aplicá reglas automáticas.
          </p>
        </div>
        <select
          value={targetAccountId}
          onChange={(e) => setTargetAccountId(e.target.value)}
          className="fp-input text-xs"
        >
          {activeAccounts.map((a) => (
            <option key={a.id} value={a.id}>
              Cuenta destino: {a.name} ({a.currency})
            </option>
          ))}
        </select>
      </div>

      {/* Categoría y subcategoría por defecto con ícono y color */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
        <div>
          <label className="text-slate-400 flex items-center gap-1.5 mb-1">
            {defaultCatObj && (
              <span className="h-4 w-4 rounded flex items-center justify-center text-white" style={{ backgroundColor: defaultCatObj.color }}>
                <CategoryIcon name={defaultCatObj.icon} className="h-2.5 w-2.5" />
              </span>
            )}
            Categoría por defecto (para filas sin categoría)
          </label>
          <select
            value={defaultCategoryId}
            onChange={(e) => {
              setDefaultCategoryId(e.target.value);
              setDefaultSubcategoryId("");
            }}
            className="fp-input w-full"
          >
            <option value="">Sin categoría por defecto</option>
            {visibleCategories.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Subcategoría por defecto (opcional)</label>
          <select
            value={defaultSubcategoryId}
            onChange={(e) => setDefaultSubcategoryId(e.target.value)}
            disabled={!defaultCategoryId || defaultSubs.length === 0}
            className="fp-input w-full disabled:opacity-50"
          >
            <option value="">General</option>
            {defaultSubs.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </div>
      </div>

      <label className="flex flex-col items-center justify-center border-2 border-dashed border-slate-700 hover:border-emerald-500/60 rounded-2xl p-6 cursor-pointer transition bg-slate-900/30">
        <Upload className="h-7 w-7 text-emerald-400 mb-2" />
        <span className="text-sm font-semibold">
          {fileName ? `Archivo cargado: ${fileName} (${rows.length} filas)` : "Elegir archivo CSV o Excel (.xlsx / .xls)"}
        </span>
        <span className="text-xs text-slate-400 mt-1">
          Soporta extractos bancarios, Mercado Pago y exportaciones de Wallet by BudgetBakers
        </span>
        <input type="file" accept=".csv,.xlsx,.xls" onChange={handleFile} className="hidden" />
      </label>

      {resultMsg && (
        <div className="rounded-xl bg-emerald-500/15 border border-emerald-500/30 px-4 py-3 text-xs text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {resultMsg}
        </div>
      )}

      {headers.length > 0 && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 text-xs">
            {(
              [
                ["date", "Fecha"],
                ["type", "Tipo"],
                ["amount", "Monto *"],
                ["description", "Descripción"],
                ["merchant", "Comercio"],
                ["category", "Categoría"],
                ["subcategory", "Subcategoría"],
                ["tags", "Etiquetas"],
                ["toAccount", "Cuenta destino (Transf.)"],
              ] as const
            ).map(([field, label]) => (
              <div key={field}>
                <label className="text-slate-400 block mb-1">{label}</label>
                <select
                  value={mapping[field]}
                  onChange={(e) => setMapping((prev) => ({ ...prev, [field]: e.target.value }))}
                  className="fp-input w-full"
                >
                  <option value="">-- Ignorar --</option>
                  {headers.map((h) => (
                    <option key={h} value={h}>{h}</option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={applyRules} onChange={(e) => setApplyRules(e.target.checked)} className="accent-emerald-500" />
                <Sparkles className="h-3.5 w-3.5 text-emerald-400" /> Aplicar reglas automáticas
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={skipDuplicates} onChange={(e) => setSkipDuplicates(e.target.checked)} className="accent-emerald-500" />
                Omitir duplicados ({duplicateCount})
              </label>
            </div>
            <button
              onClick={handleConfirmImport}
              disabled={importing || validToImport.length === 0}
              className="rounded-xl bg-emerald-500 px-4 py-2 font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
            >
              {importing ? "Importando..." : `Importar ${validToImport.length} movimientos`}
            </button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-900/80 text-slate-400">
                <tr>
                  <th className="px-3 py-2">Fecha</th>
                  <th className="px-3 py-2">Descripción</th>
                  <th className="px-3 py-2">Categoría</th>
                  <th className="px-3 py-2">Subcategoría</th>
                  <th className="px-3 py-2 text-right">Monto</th>
                  <th className="px-3 py-2">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {preview.slice(0, 20).map((p) => {
                  const rowCat = visibleCategories.find((c) => c.id === p.candidate.category_id);
                  const rowSubs = data.subcategories.filter((s) => s.category_id === p.candidate.category_id && !s.is_hidden);
                  return (
                    <tr key={p.idx} className={p.isDuplicate ? "opacity-50" : ""}>
                      <td className="px-3 py-2 whitespace-nowrap">{p.candidate.transaction_date.slice(0, 10)}</td>
                      <td className="px-3 py-2 max-w-[200px] truncate">{p.candidate.description}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-1.5">
                          {rowCat && (
                            <span className="h-5 w-5 rounded flex items-center justify-center text-white shrink-0" style={{ backgroundColor: rowCat.color }}>
                              <CategoryIcon name={rowCat.icon} className="h-3 w-3" />
                            </span>
                          )}
                          <select
                            value={p.candidate.category_id || ""}
                            onChange={(e) =>
                              setRowOverrides((prev) => ({
                                ...prev,
                                [p.idx]: { category_id: e.target.value || null, subcategory_id: null },
                              }))
                            }
                            className="fp-input py-1 px-2 text-[11px] max-w-[140px]"
                          >
                            <option value="">Sin categoría</option>
                            {visibleCategories.map((c) => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <select
                          value={p.candidate.subcategory_id || ""}
                          disabled={!p.candidate.category_id || rowSubs.length === 0}
                          onChange={(e) =>
                            setRowOverrides((prev) => ({
                              ...prev,
                              [p.idx]: { category_id: p.candidate.category_id, subcategory_id: e.target.value || null },
                            }))
                          }
                          className="fp-input py-1 px-2 text-[11px] max-w-[150px] disabled:opacity-40"
                        >
                          <option value="">General</option>
                          {rowSubs.map((s) => (
                            <option key={s.id} value={s.id}>{s.name}</option>
                          ))}
                        </select>
                      </td>
                      <td className="px-3 py-2 text-right font-semibold whitespace-nowrap">
                        {formatCurrency(p.candidate.amount, p.candidate.currency, data.profile.hide_amounts)}
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        {p.isDuplicate ? (
                          <span className="inline-flex items-center gap-1 text-amber-400">
                            <AlertTriangle className="h-3 w-3" /> Duplicado
                          </span>
                        ) : p.matchedRules.length > 0 ? (
                          <span className="text-emerald-400">Regla: {p.matchedRules[0]}</span>
                        ) : (
                          <span className="text-slate-400">Listo</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}