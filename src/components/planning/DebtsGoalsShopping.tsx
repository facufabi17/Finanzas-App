"use client";

import React, { useState } from "react";
import { Check, HandCoins, Plus, ShoppingCart, Target, Trash2 } from "lucide-react";
import { useFinance } from "@/context/FinanceContext";
import { formatCurrency, formatDateInput, formatShortDate } from "@/lib/utils/format";
import type { DebtDirection, ShoppingPriority } from "@/types/finance";

export function DebtsSection() {
  const { data, saveDebt, registerDebtPayment, deleteDebt } = useFinance();
  const [direction, setDirection] = useState<DebtDirection>("lent");
  const [counterparty, setCounterparty] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState(formatDateInput());
  const [notes, setNotes] = useState("");
  const [payInputs, setPayInputs] = useState<Record<string, string>>({});

  const hide = data.profile.hide_amounts;
  const activeAccounts = data.accounts.filter((a) => !a.is_archived);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(amount);
    if (!counterparty.trim() || !num) return;
    await saveDebt({
      direction,
      counterparty_name: counterparty.trim(),
      original_amount: num,
      remaining_amount: num,
      currency: data.profile.base_currency,
      due_date: dueDate || null,
      status: "active",
      notes: notes.trim() || null,
    });
    setCounterparty("");
    setAmount("");
    setNotes("");
  };

  return (
    <div className="space-y-5">
      <form onSubmit={handleAdd} className="fp-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs items-end">
        <div>
          <label className="text-slate-400 block mb-1">Tipo</label>
          <select value={direction} onChange={(e) => setDirection(e.target.value as DebtDirection)} className="fp-input w-full">
            <option value="lent">Presté dinero (me deben)</option>
            <option value="borrowed">Pedí dinero (debo)</option>
          </select>
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Persona / Entidad</label>
          <input required value={counterparty} onChange={(e) => setCounterparty(e.target.value)} placeholder="Ej. Martín" className="fp-input w-full" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Monto</label>
          <input required type="number" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="50000" className="fp-input w-full" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Vencimiento</label>
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="fp-input w-full" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Nota</label>
          <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Motivo" className="fp-input w-full" />
        </div>
        <button type="submit" className="rounded-xl bg-emerald-500 py-2.5 font-bold text-slate-950 hover:bg-emerald-400">
          Registrar deuda
        </button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {data.debts.map((d) => {
          const paid = d.original_amount - d.remaining_amount;
          const pct = Math.min(100, Math.round((paid / d.original_amount) * 100));
          return (
            <div key={d.id} className="fp-card p-5 space-y-3">
              <div className="flex items-start justify-between">
                <div>
                  <span
                    className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                      d.direction === "lent" ? "bg-emerald-500/15 text-emerald-400" : "bg-rose-500/15 text-rose-400"
                    }`}
                  >
                    <HandCoins className="h-3 w-3" />
                    {d.direction === "lent" ? "Me deben" : "Debo"} · {d.status === "settled" ? "Saldada" : "Activa"}
                  </span>
                  <h3 className="font-bold text-base mt-1">{d.counterparty_name}</h3>
                  {d.notes && <p className="text-xs text-slate-400">{d.notes}</p>}
                </div>
                <button onClick={() => void deleteDebt(d.id)} className="text-slate-500 hover:text-rose-400 p-1">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-400">Restante</span>
                  <span className="font-bold">{formatCurrency(d.remaining_amount, d.currency, hide)} / {formatCurrency(d.original_amount, d.currency, hide)}</span>
                </div>
                <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${pct}%` }} />
                </div>
                {d.due_date && <p className="text-[11px] text-slate-400">Vence: {formatShortDate(d.due_date)}</p>}
              </div>

              {d.status === "active" && (
                <div className="flex gap-2 pt-2 border-t border-slate-800">
                  <input
                    type="number"
                    step="any"
                    placeholder="Pago parcial"
                    value={payInputs[d.id] || ""}
                    onChange={(e) => setPayInputs((prev) => ({ ...prev, [d.id]: e.target.value }))}
                    className="fp-input flex-1 text-xs"
                  />
                  <button
                    onClick={async () => {
                      const amt = Number(payInputs[d.id]) || d.remaining_amount;
                      await registerDebtPayment(d.id, amt, activeAccounts[0]?.id);
                      setPayInputs((prev) => ({ ...prev, [d.id]: "" }));
                    }}
                    className="rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    Registrar pago
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function GoalsSection() {
  const { data, saveGoal, contributeToGoal, deleteGoal } = useFinance();
  const [name, setName] = useState("");
  const [target, setTarget] = useState("");
  const [current, setCurrent] = useState("0");
  const [targetDate, setTargetDate] = useState("");
  const [contrib, setContrib] = useState<Record<string, string>>({});

  const hide = data.profile.hide_amounts;

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const tNum = Number(target);
    if (!name.trim() || !tNum) return;
    await saveGoal({
      name: name.trim(),
      target_amount: tNum,
      current_amount: Number(current) || 0,
      currency: data.profile.base_currency,
      target_date: targetDate || null,
      linked_account_id: null,
      status: "active",
      color: "#10b981",
      icon: "target",
    });
    setName("");
    setTarget("");
    setCurrent("0");
  };

  return (
    <div className="space-y-5">
      <form onSubmit={handleAdd} className="fp-card p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs items-end">
        <div>
          <label className="text-slate-400 block mb-1">Nombre de la meta</label>
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Viaje / Auto / Fondo" className="fp-input w-full" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Objetivo</label>
          <input required type="number" step="any" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="1500000" className="fp-input w-full" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Ahorrado hoy</label>
          <input type="number" step="any" value={current} onChange={(e) => setCurrent(e.target.value)} className="fp-input w-full" />
        </div>
        <div>
          <label className="text-slate-400 block mb-1">Fecha meta</label>
          <input type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} className="fp-input w-full" />
        </div>
        <button type="submit" className="rounded-xl bg-emerald-500 py-2.5 font-bold text-slate-950 hover:bg-emerald-400">
          Crear meta
        </button>
      </form>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {data.goals.map((g) => {
          const pct = Math.min(100, Math.round((g.current_amount / g.target_amount) * 100));
          return (
            <div key={g.id} className="fp-card p-5 space-y-3">
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-2">
                  <Target className="h-5 w-5 text-emerald-400" />
                  <div>
                    <h3 className="font-bold text-sm">{g.name}</h3>
                    <p className="text-[11px] text-slate-400">
                      Estado: {g.status === "completed" ? "Completada" : "Activa"}
                      {g.target_date ? ` · Meta: ${formatShortDate(g.target_date)}` : ""}
                    </p>
                  </div>
                </div>
                <button onClick={() => void deleteGoal(g.id)} className="text-slate-500 hover:text-rose-400 p-1">
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="font-bold text-emerald-400">{pct}%</span>
                  <span>
                    {formatCurrency(g.current_amount, g.currency, hide)} / {formatCurrency(g.target_amount, g.currency, hide)}
                  </span>
                </div>
                <div className="h-2.5 rounded-full bg-slate-800 overflow-hidden">
                  <div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${pct}%` }} />
                </div>
              </div>

              <div className="flex gap-2 pt-2 border-t border-slate-800">
                <input
                  type="number"
                  step="any"
                  placeholder="Aportar monto"
                  value={contrib[g.id] || ""}
                  onChange={(e) => setContrib((prev) => ({ ...prev, [g.id]: e.target.value }))}
                  className="fp-input flex-1 text-xs"
                />
                <button
                  onClick={async () => {
                    const amt = Number(contrib[g.id]);
                    if (amt > 0) {
                      await contributeToGoal(g.id, amt);
                      setContrib((prev) => ({ ...prev, [g.id]: "" }));
                    }
                  }}
                  className="rounded-xl bg-emerald-500 px-3 py-2 text-xs font-bold text-slate-950"
                >
                  + Aportar
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ShoppingListsSection() {
  const { data, saveShoppingList, saveShoppingItem, purchaseShoppingItem, deleteShoppingItem } = useFinance();
  const [listName, setListName] = useState("");
  const [selectedListId, setSelectedListId] = useState(data.shoppingLists[0]?.id || "");
  const [itemName, setItemName] = useState("");
  const [price, setPrice] = useState("");
  const [priority, setPriority] = useState<ShoppingPriority>("medium");
  const [buyAccountId, setBuyAccountId] = useState(data.accounts[0]?.id || "");

  const hide = data.profile.hide_amounts;
  const activeListId = selectedListId || data.shoppingLists[0]?.id || "";
  const items = data.shoppingListItems.filter((i) => i.shopping_list_id === activeListId);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="flex flex-wrap gap-2 flex-1">
          {data.shoppingLists.map((l) => (
            <button
              key={l.id}
              onClick={() => setSelectedListId(l.id)}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold border ${
                l.id === activeListId
                  ? "bg-emerald-500/15 border-emerald-500 text-emerald-400"
                  : "border-slate-700 text-slate-400"
              }`}
            >
              {l.name}
            </button>
          ))}
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!listName.trim()) return;
            await saveShoppingList(listName.trim());
            setListName("");
          }}
          className="flex gap-2 text-xs"
        >
          <input value={listName} onChange={(e) => setListName(e.target.value)} placeholder="Nueva lista..." className="fp-input" />
          <button type="submit" className="rounded-xl bg-slate-800 px-3 py-2 font-semibold hover:bg-emerald-500 hover:text-slate-950">
            <Plus className="h-4 w-4" />
          </button>
        </form>
      </div>

      {activeListId && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!itemName.trim()) return;
            await saveShoppingItem({
              shopping_list_id: activeListId,
              name: itemName.trim(),
              estimated_price: Number(price) || 0,
              currency: data.profile.base_currency,
              priority,
              category_id: data.categories.find((c) => c.flow_type === "expense")?.id || null,
              notes: null,
            });
            setItemName("");
            setPrice("");
          }}
          className="fp-card p-4 grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs items-end"
        >
          <div>
            <label className="text-slate-400 block mb-1">Ítem a comprar</label>
            <input required value={itemName} onChange={(e) => setItemName(e.target.value)} placeholder="Ej. Monitor, Auriculares..." className="fp-input w-full" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Precio estimado</label>
            <input type="number" step="any" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="50000" className="fp-input w-full" />
          </div>
          <div>
            <label className="text-slate-400 block mb-1">Prioridad</label>
            <select value={priority} onChange={(e) => setPriority(e.target.value as ShoppingPriority)} className="fp-input w-full">
              <option value="high">Alta</option>
              <option value="medium">Media</option>
              <option value="low">Baja</option>
            </select>
          </div>
          <button type="submit" className="rounded-xl bg-emerald-500 py-2.5 font-bold text-slate-950">
            Agregar ítem
          </button>
        </form>
      )}

      <div className="fp-card p-4 space-y-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold flex items-center gap-1.5">
            <ShoppingCart className="h-4 w-4 text-emerald-400" /> Ítems ({items.length})
          </span>
          <select value={buyAccountId} onChange={(e) => setBuyAccountId(e.target.value)} className="fp-input py-1">
            {data.accounts.filter((a) => !a.is_archived).map((a) => (
              <option key={a.id} value={a.id}>Pagar con: {a.name}</option>
            ))}
          </select>
        </div>

        <div className="divide-y divide-slate-800/70">
          {items.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-3 py-2.5 text-xs">
              <div className={item.is_purchased ? "line-through opacity-50" : ""}>
                <p className="font-semibold text-sm">{item.name}</p>
                <p className="text-slate-400">
                  Estimado: {formatCurrency(item.estimated_price, item.currency, hide)} · Prioridad {item.priority}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {!item.is_purchased ? (
                  <button
                    onClick={() => void purchaseShoppingItem(item.id, buyAccountId || data.accounts[0]?.id)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1.5 font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    <Check className="h-3.5 w-3.5" /> Comprar → Gasto
                  </button>
                ) : (
                  <span className="text-emerald-400 font-semibold">Comprado</span>
                )}
                <button onClick={() => void deleteShoppingItem(item.id)} className="text-slate-500 hover:text-rose-400 p-1">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
