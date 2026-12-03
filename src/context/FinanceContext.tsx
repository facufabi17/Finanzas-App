"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type {
  Account,
  AiIngestionLog,
  ApiKeyRecord,
  ApiKeyScope,
  AutomationRule,
  Budget,
  Category,
  Debt,
  ExchangeRate,
  FinanceDataset,
  Goal,
  InvestmentHolding,
  PlannedPayment,
  Profile,
  ShoppingListItem,
  Subcategory,
  Tag,
  Transaction,
  TransactionSource,
  TransactionTemplate,
} from "@/types/finance";
import { createDemoDataset } from "@/lib/demo-seed";
import { createSupabaseBrowserClient } from "@/lib/supabase/client";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { fetchUserDatasetFromSupabase, recalculateBalancesLocally } from "@/lib/supabase/repository";
import { loadDemoStorage, saveDemoStorage, supabaseDeleteRecord, supabaseUpsertRecord } from "@/lib/supabase/crud-helper";
import { applyAutomationRules } from "@/lib/automation/rules-engine";
import { computeNextDueDate } from "@/lib/automation/planned-engine";
import { parseNaturalLanguageTransaction } from "@/lib/ai-parser/natural-language";
import { createId } from "@/lib/utils/format";

export interface QuickAddPrefill {
  type?: Transaction["type"];
  account_id?: string;
  to_account_id?: string | null;
  category_id?: string | null;
  subcategory_id?: string | null;
  amount?: number;
  description?: string;
  merchant?: string | null;
  tag_ids?: string[];
  editTransaction?: Transaction | null;
}

export interface FinanceContextValue {
  data: FinanceDataset;
  loading: boolean;
  mode: "supabase" | "demo";
  userEmail: string | null;
  supabaseConfigured: boolean;
  quickAddOpen: boolean;
  quickAddPrefill: QuickAddPrefill | null;
  openQuickAdd: (prefill?: QuickAddPrefill) => void;
  closeQuickAdd: () => void;
  refreshData: () => Promise<void>;
  resetDemoData: () => void;
  signOut: () => Promise<void>;
  updateProfile: (patch: Partial<Profile>) => Promise<void>;
  toggleHideAmounts: () => Promise<void>;
  toggleTheme: () => Promise<void>;
  addTransaction: (tx: Omit<Transaction, "id" | "user_id" | "created_at"> & { applyRules?: boolean }) => Promise<{ transaction: Transaction; matchedRules: string[] }>;
  addTransactionsBulk: (list: Array<Omit<Transaction, "id" | "user_id" | "created_at">>, applyRules?: boolean) => Promise<number>;
  updateTransaction: (id: string, patch: Partial<Transaction>) => Promise<void>;
  deleteTransaction: (id: string) => Promise<void>;
  linkAsTransferPair: (outgoingId: string, incomingId: string) => Promise<void>;
  saveAccount: (acc: Omit<Account, "id" | "user_id" | "created_at" | "current_balance"> & { id?: string }) => Promise<void>;
  deleteAccount: (id: string) => Promise<void>;
  saveHolding: (h: Omit<InvestmentHolding, "id" | "user_id" | "updated_at"> & { id?: string }) => Promise<void>;
  deleteHolding: (id: string) => Promise<void>;
  saveCategory: (cat: Omit<Category, "id" | "user_id"> & { id?: string }) => Promise<void>;
  deleteCategory: (id: string) => Promise<void>;
  saveSubcategory: (sub: Omit<Subcategory, "id" | "user_id"> & { id?: string }) => Promise<void>;
  deleteSubcategory: (id: string) => Promise<void>;
  saveTag: (tag: Omit<Tag, "id" | "user_id"> & { id?: string }) => Promise<void>;
  deleteTag: (id: string) => Promise<void>;
  saveTemplate: (tpl: Omit<TransactionTemplate, "id" | "user_id"> & { id?: string }) => Promise<void>;
  deleteTemplate: (id: string) => Promise<void>;
  saveExchangeRate: (rate: Omit<ExchangeRate, "id" | "user_id" | "updated_at"> & { id?: string }) => Promise<void>;
  saveBudget: (b: Omit<Budget, "id" | "user_id"> & { id?: string }) => Promise<void>;
  deleteBudget: (id: string) => Promise<void>;
  savePlannedPayment: (p: Omit<PlannedPayment, "id" | "user_id" | "last_posted_at"> & { id?: string }) => Promise<void>;
  deletePlannedPayment: (id: string) => Promise<void>;
  postPlannedPaymentNow: (id: string) => Promise<void>;
  saveDebt: (d: Omit<Debt, "id" | "user_id" | "created_at" | "payments"> & { id?: string }) => Promise<void>;
  registerDebtPayment: (debtId: string, amount: number, accountId?: string, notes?: string) => Promise<void>;
  deleteDebt: (id: string) => Promise<void>;
  saveGoal: (g: Omit<Goal, "id" | "user_id" | "created_at"> & { id?: string }) => Promise<void>;
  contributeToGoal: (goalId: string, amount: number) => Promise<void>;
  deleteGoal: (id: string) => Promise<void>;
  saveShoppingList: (name: string, description?: string) => Promise<void>;
  saveShoppingItem: (item: Omit<ShoppingListItem, "id" | "user_id" | "is_purchased" | "purchased_transaction_id"> & { id?: string }) => Promise<void>;
  purchaseShoppingItem: (itemId: string, accountId: string, actualPrice?: number) => Promise<void>;
  deleteShoppingItem: (id: string) => Promise<void>;
  saveAutomationRule: (r: Omit<AutomationRule, "id" | "user_id" | "created_at" | "match_count"> & { id?: string }) => Promise<void>;
  deleteAutomationRule: (id: string) => Promise<void>;
  createApiKey: (name: string, scopes: ApiKeyScope[]) => Promise<{ record: ApiKeyRecord; rawKey: string }>;
  revokeApiKey: (id: string) => Promise<void>;
  testAiIngest: (payload: { text: string; default_account?: string; auto_apply_rules?: boolean; dry_run?: boolean }) => Promise<Record<string, unknown>>;
}

const FinanceContext = createContext<FinanceContextValue | null>(null);

export function FinanceProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<FinanceDataset>(() => createDemoDataset());
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState<"supabase" | "demo">("demo");
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddPrefill, setQuickAddPrefill] = useState<QuickAddPrefill | null>(null);
  const supabaseConfigured = isSupabaseConfigured();

  const updateDemo = useCallback((updater: (prev: FinanceDataset) => FinanceDataset) => {
    setData((prev) => {
      const next = updater(prev);
      saveDemoStorage(next);
      return next;
    });
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", data.profile.theme !== "light");
  }, [data.profile.theme]);

  const refreshData = useCallback(async () => {
    setLoading(true);
    const supabase = createSupabaseBrowserClient();
    if (supabase) {
      const { data: userRes } = await supabase.auth.getUser();
      if (userRes?.user) {
        setMode("supabase");
        setUserEmail(userRes.user.email || null);
        setData(await fetchUserDatasetFromSupabase(supabase, userRes.user.id, userRes.user.email));
        setLoading(false);
        return;
      }
    }

    setMode("demo");
    setUserEmail("demo@finanzaspro.app");
    const saved = loadDemoStorage();
    if (saved) {
      setData({ ...saved, accounts: recalculateBalancesLocally(saved.accounts, saved.transactions || []) });
    } else {
      const seeded = createDemoDataset();
      seeded.accounts = recalculateBalancesLocally(seeded.accounts, seeded.transactions);
      saveDemoStorage(seeded);
      setData(seeded);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void refreshData(); }, [refreshData]);

  useEffect(() => {
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("quickAdd") === "1") {
      setQuickAddOpen(true);
    }
  }, []);

  const resetDemoData = useCallback(() => {
    const fresh = createDemoDataset();
    fresh.accounts = recalculateBalancesLocally(fresh.accounts, fresh.transactions);
    saveDemoStorage(fresh);
    setData(fresh);
  }, []);

  const signOut = useCallback(async () => {
    await createSupabaseBrowserClient()?.auth.signOut();
    window.location.href = "/login";
  }, []);

  const openQuickAdd = useCallback((prefill?: QuickAddPrefill) => {
    setQuickAddPrefill(prefill || null);
    setQuickAddOpen(true);
  }, []);

  const closeQuickAdd = useCallback(() => {
    setQuickAddOpen(false);
    setQuickAddPrefill(null);
  }, []);

  const updateProfile = useCallback(async (patch: Partial<Profile>) => {
    if (mode === "supabase") {
      await createSupabaseBrowserClient()?.from("profiles").update(patch).eq("id", data.profile.id);
      setData((prev) => ({ ...prev, profile: { ...prev.profile, ...patch } }));
    } else {
      updateDemo((prev) => ({ ...prev, profile: { ...prev.profile, ...patch } }));
    }
  }, [data.profile.id, mode, updateDemo]);

  const toggleHideAmounts = useCallback(() => updateProfile({ hide_amounts: !data.profile.hide_amounts }), [data.profile.hide_amounts, updateProfile]);
  const toggleTheme = useCallback(() => updateProfile({ theme: data.profile.theme === "light" ? "dark" : "light" }), [data.profile.theme, updateProfile]);

  const addTransaction = useCallback(async (input: Omit<Transaction, "id" | "user_id" | "created_at"> & { applyRules?: boolean }) => {
    const trigger = input.source === "csv_import" ? "on_import" : input.source === "ai_api" ? "on_ai_ingest" : "on_create";
    let cand = { ...input };
    let matchedRules: string[] = [];

    if (input.applyRules !== false && data.automationRules.length > 0) {
      const res = applyAutomationRules(cand, data.automationRules, trigger, data.tags);
      cand = {
        ...cand,
        ...res.candidate,
        to_account_id: res.candidate.to_account_id ?? cand.to_account_id,
        category_id: res.candidate.category_id ?? cand.category_id,
        subcategory_id: res.candidate.subcategory_id ?? cand.subcategory_id,
        merchant: res.candidate.merchant ?? cand.merchant,
        status: res.candidate.status || cand.status,
        tag_ids: res.candidate.tag_ids || [],
      };
      matchedRules = res.matchedRuleNames;
    }

    if (mode === "supabase") {
      const supabase = createSupabaseBrowserClient()!;
      const { data: inserted, error } = await supabase.from("transactions").insert({
        user_id: data.profile.id, account_id: cand.account_id,
        to_account_id: cand.type === "transfer" ? cand.to_account_id : null,
        category_id: cand.type === "transfer" ? null : cand.category_id,
        subcategory_id: cand.type === "transfer" ? null : cand.subcategory_id,
        amount: cand.amount, currency: cand.currency, exchange_rate_to_base: cand.exchange_rate_to_base || 1,
        type: cand.type, description: cand.description, merchant: cand.merchant, notes: cand.notes,
        transaction_date: cand.transaction_date, status: cand.status,
        linked_transaction_id: cand.linked_transaction_id, source: cand.source, external_ref: cand.external_ref,
      }).select("*").single();
      if (error || !inserted) throw new Error(error?.message || "Error al guardar movimiento");
      if (cand.tag_ids.length) {
        await supabase.from("transaction_tags").insert(cand.tag_ids.map((tid) => ({ transaction_id: inserted.id, tag_id: tid, user_id: data.profile.id })));
      }
      await refreshData();
      return { transaction: { ...inserted, amount: Number(inserted.amount), tag_ids: cand.tag_ids } as Transaction, matchedRules };
    }

    const newTx: Transaction = {
      ...cand, id: createId(), user_id: data.profile.id,
      to_account_id: cand.type === "transfer" ? cand.to_account_id : null,
      category_id: cand.type === "transfer" ? null : cand.category_id,
      subcategory_id: cand.type === "transfer" ? null : cand.subcategory_id,
      created_at: new Date().toISOString(),
    };
    updateDemo((prev) => {
      const nextTx = [newTx, ...prev.transactions];
      return { ...prev, transactions: nextTx, accounts: recalculateBalancesLocally(prev.accounts, nextTx) };
    });
    return { transaction: newTx, matchedRules };
  }, [data.automationRules, data.profile.id, data.tags, mode, refreshData, updateDemo]);

  const addTransactionsBulk = useCallback(async (list: Array<Omit<Transaction, "id" | "user_id" | "created_at">>, applyRules = true) => {
    if (!list.length) return 0;
    const processed: Transaction[] = list.map((item) => {
      let cand = { ...item };
      if (applyRules && data.automationRules.length) {
        const res = applyAutomationRules(cand, data.automationRules, "on_import", data.tags);
        cand = { ...cand, ...res.candidate, to_account_id: res.candidate.to_account_id ?? cand.to_account_id, category_id: res.candidate.category_id ?? cand.category_id, subcategory_id: res.candidate.subcategory_id ?? cand.subcategory_id, tag_ids: res.candidate.tag_ids || [] };
      }
      return { ...cand, id: createId(), user_id: data.profile.id, created_at: new Date().toISOString() };
    });

    if (mode === "supabase") {
      await createSupabaseBrowserClient()!.from("transactions").insert(processed.map((t) => ({
        user_id: data.profile.id, account_id: t.account_id, to_account_id: t.type === "transfer" ? t.to_account_id : null,
        category_id: t.type === "transfer" ? null : t.category_id, subcategory_id: t.type === "transfer" ? null : t.subcategory_id,
        amount: t.amount, currency: t.currency, exchange_rate_to_base: t.exchange_rate_to_base || 1,
        type: t.type, description: t.description, merchant: t.merchant, notes: t.notes,
        transaction_date: t.transaction_date, status: t.status, source: "csv_import" as TransactionSource, external_ref: t.external_ref,
      })));
      await refreshData();
      return processed.length;
    }

    updateDemo((prev) => {
      const nextTx = [...processed, ...prev.transactions];
      return { ...prev, transactions: nextTx, accounts: recalculateBalancesLocally(prev.accounts, nextTx) };
    });
    return processed.length;
  }, [data.automationRules, data.profile.id, data.tags, mode, refreshData, updateDemo]);
  const updateTransaction = useCallback(async (id: string, patch: Partial<Transaction>) => {
    if (mode === "supabase") {
      const supabase = createSupabaseBrowserClient()!;
      const { tag_ids, ...dbPatch } = patch;
      await supabase.from("transactions").update(dbPatch).eq("id", id);
      if (tag_ids) {
        await supabase.from("transaction_tags").delete().eq("transaction_id", id);
        if (tag_ids.length) await supabase.from("transaction_tags").insert(tag_ids.map((tid) => ({ transaction_id: id, tag_id: tid, user_id: data.profile.id })));
      }
      await refreshData();
      return;
    }
    updateDemo((prev) => {
      const nextTx = prev.transactions.map((t) => (t.id === id ? { ...t, ...patch } : t));
      return { ...prev, transactions: nextTx, accounts: recalculateBalancesLocally(prev.accounts, nextTx) };
    });
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const deleteTransaction = useCallback(async (id: string) => {
    if (mode === "supabase") { await supabaseDeleteRecord("transactions", id); await refreshData(); return; }
    updateDemo((prev) => {
      const nextTx = prev.transactions.filter((t) => t.id !== id);
      return { ...prev, transactions: nextTx, accounts: recalculateBalancesLocally(prev.accounts, nextTx) };
    });
  }, [mode, refreshData, updateDemo]);

  const linkAsTransferPair = useCallback(async (outgoingId: string, incomingId: string) => {
    const outTx = data.transactions.find((t) => t.id === outgoingId);
    const inTx = data.transactions.find((t) => t.id === incomingId);
    if (!outTx || !inTx) return;
    if (mode === "supabase") {
      const supabase = createSupabaseBrowserClient()!;
      await supabase.from("transactions").update({ type: "transfer", to_account_id: inTx.account_id, category_id: null, subcategory_id: null, status: "reconciled" }).eq("id", outgoingId);
      await supabase.from("transactions").delete().eq("id", incomingId);
      await refreshData();
      return;
    }
    updateDemo((prev) => {
      const nextTx = prev.transactions.filter((t) => t.id !== incomingId).map((t) =>
        t.id === outgoingId ? { ...t, type: "transfer" as const, to_account_id: inTx.account_id, category_id: null, subcategory_id: null, status: "reconciled" as const } : t
      );
      return { ...prev, transactions: nextTx, accounts: recalculateBalancesLocally(prev.accounts, nextTx) };
    });
  }, [data.transactions, mode, refreshData, updateDemo]);

  const saveAccount = useCallback(async (acc: Omit<Account, "id" | "user_id" | "created_at" | "current_balance"> & { id?: string }) => {
    if (mode === "supabase") { await supabaseUpsertRecord("accounts", data.profile.id, { ...acc, ...(acc.id ? {} : { current_balance: acc.initial_balance }) }); await refreshData(); return; }
    updateDemo((prev) => {
      const list = acc.id ? prev.accounts.map((a) => (a.id === acc.id ? { ...a, ...acc } : a)) : [...prev.accounts, { ...acc, id: createId(), user_id: prev.profile.id, current_balance: acc.initial_balance, created_at: new Date().toISOString() }];
      return { ...prev, accounts: recalculateBalancesLocally(list, prev.transactions) };
    });
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const deleteAccount = useCallback(async (id: string) => {
    if (mode === "supabase") { await supabaseDeleteRecord("accounts", id); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, accounts: prev.accounts.filter((a) => a.id !== id), transactions: prev.transactions.filter((t) => t.account_id !== id) }));
  }, [mode, refreshData, updateDemo]);

  const saveHolding = useCallback(async (h: Omit<InvestmentHolding, "id" | "user_id" | "updated_at"> & { id?: string }) => {
    if (mode === "supabase") { await supabaseUpsertRecord("investment_holdings", data.profile.id, h); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, holdings: h.id ? prev.holdings.map((x) => (x.id === h.id ? { ...x, ...h, updated_at: new Date().toISOString() } : x)) : [...prev.holdings, { ...h, id: createId(), user_id: prev.profile.id, updated_at: new Date().toISOString() }] }));
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const deleteHolding = useCallback(async (id: string) => {
    if (mode === "supabase") { await supabaseDeleteRecord("investment_holdings", id); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, holdings: prev.holdings.filter((x) => x.id !== id) }));
  }, [mode, refreshData, updateDemo]);

  const saveCategory = useCallback(async (cat: Omit<Category, "id" | "user_id"> & { id?: string }) => {
    if (mode === "supabase") { await supabaseUpsertRecord("categories", data.profile.id, cat); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, categories: cat.id ? prev.categories.map((c) => (c.id === cat.id ? { ...c, ...cat } : c)) : [...prev.categories, { ...cat, id: createId(), user_id: prev.profile.id }] }));
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const deleteCategory = useCallback(async (id: string) => {
    if (mode === "supabase") { await supabaseDeleteRecord("categories", id); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, categories: prev.categories.filter((c) => c.id !== id), subcategories: prev.subcategories.filter((s) => s.category_id !== id) }));
  }, [mode, refreshData, updateDemo]);

  const saveSubcategory = useCallback(async (sub: Omit<Subcategory, "id" | "user_id"> & { id?: string }) => {
    if (mode === "supabase") { await supabaseUpsertRecord("subcategories", data.profile.id, sub); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, subcategories: sub.id ? prev.subcategories.map((s) => (s.id === sub.id ? { ...s, ...sub } : s)) : [...prev.subcategories, { ...sub, id: createId(), user_id: prev.profile.id }] }));
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const deleteSubcategory = useCallback(async (id: string) => {
    if (mode === "supabase") { await supabaseDeleteRecord("subcategories", id); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, subcategories: prev.subcategories.filter((s) => s.id !== id) }));
  }, [mode, refreshData, updateDemo]);

  const saveTag = useCallback(async (tag: Omit<Tag, "id" | "user_id"> & { id?: string }) => {
    if (mode === "supabase") { await supabaseUpsertRecord("tags", data.profile.id, tag); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, tags: tag.id ? prev.tags.map((t) => (t.id === tag.id ? { ...t, ...tag } : t)) : [...prev.tags, { ...tag, id: createId(), user_id: prev.profile.id }] }));
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const deleteTag = useCallback(async (id: string) => {
    if (mode === "supabase") { await supabaseDeleteRecord("tags", id); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, tags: prev.tags.filter((t) => t.id !== id) }));
  }, [mode, refreshData, updateDemo]);

  const saveTemplate = useCallback(async (tpl: Omit<TransactionTemplate, "id" | "user_id"> & { id?: string }) => {
    if (mode === "supabase") { await supabaseUpsertRecord("templates", data.profile.id, tpl); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, templates: tpl.id ? prev.templates.map((t) => (t.id === tpl.id ? { ...t, ...tpl } : t)) : [...prev.templates, { ...tpl, id: createId(), user_id: prev.profile.id }] }));
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const deleteTemplate = useCallback(async (id: string) => {
    if (mode === "supabase") { await supabaseDeleteRecord("templates", id); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, templates: prev.templates.filter((t) => t.id !== id) }));
  }, [mode, refreshData, updateDemo]);

  const saveExchangeRate = useCallback(async (rate: Omit<ExchangeRate, "id" | "user_id" | "updated_at"> & { id?: string }) => {
    if (mode === "supabase") {
      await createSupabaseBrowserClient()?.from("exchange_rates").upsert({ user_id: data.profile.id, from_currency: rate.from_currency.toUpperCase(), to_currency: rate.to_currency.toUpperCase(), rate: rate.rate, source: rate.source, updated_at: new Date().toISOString() }, { onConflict: "user_id,from_currency,to_currency" });
      await refreshData();
      return;
    }
    updateDemo((prev) => {
      const ex = prev.exchangeRates.find((r) => r.from_currency.toUpperCase() === rate.from_currency.toUpperCase() && r.to_currency.toUpperCase() === rate.to_currency.toUpperCase());
      return {
        ...prev,
        exchangeRates: ex
          ? prev.exchangeRates.map((r) => (r.id === ex.id ? { ...r, rate: rate.rate, updated_at: new Date().toISOString() } : r))
          : [...prev.exchangeRates, { ...rate, from_currency: rate.from_currency.toUpperCase(), to_currency: rate.to_currency.toUpperCase(), id: createId(), user_id: prev.profile.id, updated_at: new Date().toISOString() }],
      };
    });
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const saveBudget = useCallback(async (b: Omit<Budget, "id" | "user_id"> & { id?: string }) => {
    if (mode === "supabase") { await supabaseUpsertRecord("budgets", data.profile.id, b); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, budgets: b.id ? prev.budgets.map((x) => (x.id === b.id ? { ...x, ...b } : x)) : [...prev.budgets, { ...b, id: createId(), user_id: prev.profile.id }] }));
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const deleteBudget = useCallback(async (id: string) => {
    if (mode === "supabase") { await supabaseDeleteRecord("budgets", id); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, budgets: prev.budgets.filter((x) => x.id !== id) }));
  }, [mode, refreshData, updateDemo]);

  const savePlannedPayment = useCallback(async (p: Omit<PlannedPayment, "id" | "user_id" | "last_posted_at"> & { id?: string }) => {
    if (mode === "supabase") { await supabaseUpsertRecord("planned_payments", data.profile.id, p); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, plannedPayments: p.id ? prev.plannedPayments.map((x) => (x.id === p.id ? { ...x, ...p } : x)) : [...prev.plannedPayments, { ...p, id: createId(), user_id: prev.profile.id, last_posted_at: null }] }));
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const deletePlannedPayment = useCallback(async (id: string) => {
    if (mode === "supabase") { await supabaseDeleteRecord("planned_payments", id); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, plannedPayments: prev.plannedPayments.filter((x) => x.id !== id) }));
  }, [mode, refreshData, updateDemo]);

  const postPlannedPaymentNow = useCallback(async (id: string) => {
    const pp = data.plannedPayments.find((x) => x.id === id);
    if (!pp) return;
    await addTransaction({
      account_id: pp.account_id, to_account_id: pp.to_account_id, category_id: pp.category_id, subcategory_id: pp.subcategory_id,
      amount: pp.amount, currency: pp.currency, exchange_rate_to_base: 1, type: pp.type, description: pp.title, merchant: pp.title,
      notes: pp.notes || "Confirmado desde pagos planificados", transaction_date: new Date().toISOString(), status: "posted",
      linked_transaction_id: null, source: "automation", external_ref: null, tag_ids: [],
    });
    const nextDue = computeNextDueDate(pp.next_due_date, pp.frequency);
    const active = pp.frequency !== "once";
    if (mode === "supabase") {
      await createSupabaseBrowserClient()?.from("planned_payments").update({ next_due_date: nextDue, is_active: active, last_posted_at: new Date().toISOString() }).eq("id", id);
      await refreshData();
      return;
    }
    updateDemo((prev) => ({ ...prev, plannedPayments: prev.plannedPayments.map((x) => (x.id === id ? { ...x, next_due_date: nextDue, is_active: active, last_posted_at: new Date().toISOString() } : x)) }));
  }, [addTransaction, data.plannedPayments, mode, refreshData, updateDemo]);

  const saveDebt = useCallback(async (d: Omit<Debt, "id" | "user_id" | "created_at" | "payments"> & { id?: string }) => {
    if (mode === "supabase") { await supabaseUpsertRecord("debts", data.profile.id, d); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, debts: d.id ? prev.debts.map((x) => (x.id === d.id ? { ...x, ...d } : x)) : [{ ...d, id: createId(), user_id: prev.profile.id, payments: [], created_at: new Date().toISOString() }, ...prev.debts] }));
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const registerDebtPayment = useCallback(async (debtId: string, amount: number, accountId?: string, notes?: string) => {
    const debt = data.debts.find((d) => d.id === debtId);
    if (!debt || amount <= 0) return;
    let txId: string | null = null;
    if (accountId) {
      const { transaction } = await addTransaction({
        account_id: accountId, to_account_id: null, category_id: null, subcategory_id: null, amount, currency: debt.currency,
        exchange_rate_to_base: 1, type: debt.direction === "lent" ? "income" : "expense",
        description: `${debt.direction === "lent" ? "Cobro deuda" : "Pago deuda"}: ${debt.counterparty_name}`,
        merchant: debt.counterparty_name, notes: notes || null, transaction_date: new Date().toISOString(), status: "posted",
        linked_transaction_id: null, source: "manual", external_ref: null, tag_ids: [], applyRules: false,
      });
      txId = transaction.id;
    }
    const rem = Math.max(0, Math.round((debt.remaining_amount - amount) * 100) / 100);
    const status: Debt["status"] = rem <= 0 ? "settled" : "active";
    if (mode === "supabase") {
      const supabase = createSupabaseBrowserClient()!;
      await supabase.from("debt_payments").insert({ user_id: data.profile.id, debt_id: debtId, transaction_id: txId, amount, notes: notes || null });
      await supabase.from("debts").update({ remaining_amount: rem, status }).eq("id", debtId);
      await refreshData();
      return;
    }
    updateDemo((prev) => ({
      ...prev,
      debts: prev.debts.map((x) => x.id === debtId ? { ...x, remaining_amount: rem, status, payments: [...(x.payments || []), { id: createId(), debt_id: debtId, transaction_id: txId, amount, payment_date: new Date().toISOString(), notes: notes || null }] } : x),
    }));
  }, [addTransaction, data.debts, data.profile.id, mode, refreshData, updateDemo]);

  const deleteDebt = useCallback(async (id: string) => {
    if (mode === "supabase") { await supabaseDeleteRecord("debts", id); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, debts: prev.debts.filter((x) => x.id !== id) }));
  }, [mode, refreshData, updateDemo]);

  const saveGoal = useCallback(async (g: Omit<Goal, "id" | "user_id" | "created_at"> & { id?: string }) => {
    if (mode === "supabase") { await supabaseUpsertRecord("goals", data.profile.id, g); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, goals: g.id ? prev.goals.map((x) => (x.id === g.id ? { ...x, ...g } : x)) : [...prev.goals, { ...g, id: createId(), user_id: prev.profile.id, created_at: new Date().toISOString() }] }));
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const contributeToGoal = useCallback(async (goalId: string, amount: number) => {
    const goal = data.goals.find((g) => g.id === goalId);
    if (!goal || amount <= 0) return;
    const nextAmt = Math.round((goal.current_amount + amount) * 100) / 100;
    const status: Goal["status"] = nextAmt >= goal.target_amount ? "completed" : goal.status;
    if (mode === "supabase") {
      const supabase = createSupabaseBrowserClient()!;
      await supabase.from("goal_contributions").insert({ user_id: data.profile.id, goal_id: goalId, amount });
      await supabase.from("goals").update({ current_amount: nextAmt, status }).eq("id", goalId);
      await refreshData();
      return;
    }
    updateDemo((prev) => ({ ...prev, goals: prev.goals.map((g) => (g.id === goalId ? { ...g, current_amount: nextAmt, status } : g)) }));
  }, [data.goals, data.profile.id, mode, refreshData, updateDemo]);

  const deleteGoal = useCallback(async (id: string) => {
    if (mode === "supabase") { await supabaseDeleteRecord("goals", id); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, goals: prev.goals.filter((x) => x.id !== id) }));
  }, [mode, refreshData, updateDemo]);

  const saveShoppingList = useCallback(async (name: string, description?: string) => {
    if (mode === "supabase") { await supabaseUpsertRecord("shopping_lists", data.profile.id, { name, description: description || null }); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, shoppingLists: [...prev.shoppingLists, { id: createId(), user_id: prev.profile.id, name, description: description || null, is_archived: false, created_at: new Date().toISOString() }] }));
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const saveShoppingItem = useCallback(async (item: Omit<ShoppingListItem, "id" | "user_id" | "is_purchased" | "purchased_transaction_id"> & { id?: string }) => {
    if (mode === "supabase") { await supabaseUpsertRecord("shopping_list_items", data.profile.id, item); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, shoppingListItems: item.id ? prev.shoppingListItems.map((x) => (x.id === item.id ? { ...x, ...item } : x)) : [...prev.shoppingListItems, { ...item, id: createId(), user_id: prev.profile.id, is_purchased: false, purchased_transaction_id: null }] }));
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const purchaseShoppingItem = useCallback(async (itemId: string, accountId: string, actualPrice?: number) => {
    const item = data.shoppingListItems.find((i) => i.id === itemId);
    if (!item) return;
    const { transaction } = await addTransaction({
      account_id: accountId, to_account_id: null, category_id: item.category_id, subcategory_id: null,
      amount: actualPrice && actualPrice > 0 ? actualPrice : item.estimated_price, currency: item.currency,
      exchange_rate_to_base: 1, type: "expense", description: item.name, merchant: null,
      notes: item.notes || "Convertido desde lista de compras", transaction_date: new Date().toISOString(), status: "posted",
      linked_transaction_id: null, source: "manual", external_ref: null, tag_ids: [],
    });
    if (mode === "supabase") {
      await createSupabaseBrowserClient()?.from("shopping_list_items").update({ is_purchased: true, purchased_transaction_id: transaction.id }).eq("id", itemId);
      await refreshData();
      return;
    }
    updateDemo((prev) => ({ ...prev, shoppingListItems: prev.shoppingListItems.map((i) => (i.id === itemId ? { ...i, is_purchased: true, purchased_transaction_id: transaction.id } : i)) }));
  }, [addTransaction, data.shoppingListItems, mode, refreshData, updateDemo]);

  const deleteShoppingItem = useCallback(async (id: string) => {
    if (mode === "supabase") { await supabaseDeleteRecord("shopping_list_items", id); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, shoppingListItems: prev.shoppingListItems.filter((x) => x.id !== id) }));
  }, [mode, refreshData, updateDemo]);

  const saveAutomationRule = useCallback(async (r: Omit<AutomationRule, "id" | "user_id" | "created_at" | "match_count"> & { id?: string }) => {
    if (mode === "supabase") { await supabaseUpsertRecord("automation_rules", data.profile.id, r); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, automationRules: r.id ? prev.automationRules.map((x) => (x.id === r.id ? { ...x, ...r } : x)) : [...prev.automationRules, { ...r, id: createId(), user_id: prev.profile.id, match_count: 0, created_at: new Date().toISOString() }] }));
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const deleteAutomationRule = useCallback(async (id: string) => {
    if (mode === "supabase") { await supabaseDeleteRecord("automation_rules", id); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, automationRules: prev.automationRules.filter((x) => x.id !== id) }));
  }, [mode, refreshData, updateDemo]);

  const createApiKey = useCallback(async (name: string, scopes: ApiKeyScope[]) => {
    if (mode === "supabase") {
      const res = await fetch("/api/internal/api-keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, scopes }) });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || "Error al crear API Key");
      await refreshData();
      return { record: json.apiKey as ApiKeyRecord, rawKey: json.rawKey as string };
    }
    const rawKey = `fp_demo_${createId().replace(/-/g, "")}`;
    const record: ApiKeyRecord = { id: createId(), user_id: data.profile.id, name, key_prefix: rawKey.slice(0, 12), scopes, last_used_at: null, is_active: true, created_at: new Date().toISOString() };
    updateDemo((prev) => ({ ...prev, apiKeys: [record, ...prev.apiKeys] }));
    return { record, rawKey };
  }, [data.profile.id, mode, refreshData, updateDemo]);

  const revokeApiKey = useCallback(async (id: string) => {
    if (mode === "supabase") { await fetch(`/api/internal/api-keys?id=${encodeURIComponent(id)}`, { method: "DELETE" }); await refreshData(); return; }
    updateDemo((prev) => ({ ...prev, apiKeys: prev.apiKeys.map((k) => (k.id === id ? { ...k, is_active: false } : k)) }));
  }, [mode, refreshData, updateDemo]);

  const testAiIngest = useCallback(async (payload: { text: string; default_account?: string; auto_apply_rules?: boolean; dry_run?: boolean }) => {
    const parsed = parseNaturalLanguageTransaction(payload.text, {
      accounts: data.accounts, categories: data.categories, subcategories: data.subcategories, tags: data.tags,
      baseCurrency: data.profile.base_currency, timezone: data.profile.timezone,
    }, payload.default_account);

    const all = [parsed.primary, ...parsed.additional_movements].map((mov) => {
      if (payload.auto_apply_rules === false || !mov.account_id) return { movement: mov, matchedRules: [] as string[] };
      const res = applyAutomationRules({ account_id: mov.account_id, to_account_id: mov.to_account_id, category_id: mov.category_id, subcategory_id: mov.subcategory_id, amount: mov.amount, type: mov.type, description: mov.description, merchant: mov.merchant, notes: mov.notes, tag_ids: mov.tag_ids }, data.automationRules, "on_ai_ingest", data.tags);
      const cat = data.categories.find((c) => c.id === res.candidate.category_id) || null;
      const sub = data.subcategories.find((s) => s.id === res.candidate.subcategory_id) || null;
      return {
        movement: { ...mov, type: res.candidate.type, to_account_id: res.candidate.to_account_id ?? mov.to_account_id, category_id: res.candidate.category_id ?? null, category_name: cat?.name || null, subcategory_id: res.candidate.subcategory_id ?? null, subcategory_name: sub?.name || null, merchant: res.candidate.merchant ?? mov.merchant, tag_ids: res.candidate.tag_ids || [], tag_names: (res.candidate.tag_ids || []).map((tid) => data.tags.find((t) => t.id === tid)?.name).filter(Boolean) as string[] },
        matchedRules: res.matchedRuleNames,
      };
    });

    const createdIds: string[] = [];
    if (!payload.dry_run) {
      for (const item of all) {
        if (item.movement.amount > 0 && item.movement.account_id) {
          const { transaction } = await addTransaction({
            account_id: item.movement.account_id, to_account_id: item.movement.to_account_id, category_id: item.movement.category_id, subcategory_id: item.movement.subcategory_id,
            amount: item.movement.amount, currency: item.movement.currency, exchange_rate_to_base: 1, type: item.movement.type,
            description: item.movement.description, merchant: item.movement.merchant, notes: `Ingesta IA en vivo: "${payload.text}"`,
            transaction_date: item.movement.transaction_date, status: "posted", linked_transaction_id: null, source: "ai_api", external_ref: null, tag_ids: item.movement.tag_ids, applyRules: false,
          });
          createdIds.push(transaction.id);
        }
      }
    }

    const logEntry: AiIngestionLog = {
      id: createId(), user_id: data.profile.id, api_key_id: null, endpoint: "/api/v1/ai/ingest", raw_text: payload.text,
      request_payload: payload, parsed_result: { proposal: all[0].movement, additional: all.slice(1).map((x) => x.movement) },
      created_transaction_id: createdIds[0] || null, status: payload.dry_run ? "dry_run" : createdIds.length ? "success" : "error",
      error_message: parsed.warnings[0] || null, created_at: new Date().toISOString(),
    };
    if (mode === "supabase") {
      await createSupabaseBrowserClient()?.from("ai_ingestion_logs").insert({ user_id: data.profile.id, endpoint: logEntry.endpoint, raw_text: logEntry.raw_text, request_payload: logEntry.request_payload, parsed_result: logEntry.parsed_result, created_transaction_id: logEntry.created_transaction_id, status: logEntry.status, error_message: logEntry.error_message });
      await refreshData();
    } else {
      updateDemo((prev) => ({ ...prev, aiLogs: [logEntry, ...prev.aiLogs] }));
    }

    return { dry_run: Boolean(payload.dry_run), proposal: all[0].movement, additional_proposals: all.slice(1).map((x) => x.movement), matched_rules: all.flatMap((x) => x.matchedRules), created_transaction_ids: createdIds, warnings: parsed.warnings };
  }, [addTransaction, data, mode, refreshData, updateDemo]);

  return (
    <FinanceContext.Provider value={{
      data, loading, mode, userEmail, supabaseConfigured, quickAddOpen, quickAddPrefill, openQuickAdd, closeQuickAdd,
      refreshData, resetDemoData, signOut, updateProfile, toggleHideAmounts, toggleTheme, addTransaction, addTransactionsBulk,
      updateTransaction, deleteTransaction, linkAsTransferPair, saveAccount, deleteAccount, saveHolding, deleteHolding,
      saveCategory, deleteCategory, saveSubcategory, deleteSubcategory, saveTag, deleteTag, saveTemplate, deleteTemplate,
      saveExchangeRate, saveBudget, deleteBudget, savePlannedPayment, deletePlannedPayment, postPlannedPaymentNow, saveDebt,
      registerDebtPayment, deleteDebt, saveGoal, contributeToGoal, deleteGoal, saveShoppingList, saveShoppingItem,
      purchaseShoppingItem, deleteShoppingItem, saveAutomationRule, deleteAutomationRule, createApiKey, revokeApiKey, testAiIngest,
    }}>
      {children}
    </FinanceContext.Provider>
  );
}

export function useFinance() {
  const ctx = useContext(FinanceContext);
  if (!ctx) throw new Error("useFinance debe usarse dentro de FinanceProvider");
  return ctx;
}