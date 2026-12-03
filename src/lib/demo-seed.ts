import type { Category, FinanceDataset, Subcategory } from "@/types/finance";
import { DEFAULT_CATEGORY_TREE } from "@/lib/catalog/default-categories";

// Genera categorías y subcategorías demo desde el árbol oficial estilo Wallet by BudgetBakers
export function buildDefaultCategoriesForUser(userId: string): {
  categories: Category[];
  subcategories: Subcategory[];
} {
  const categories: Category[] = [];
  const subcategories: Subcategory[] = [];

  for (const cat of DEFAULT_CATEGORY_TREE) {
    categories.push({
      id: cat.slug,
      user_id: userId,
      name: cat.name,
      nature: cat.nature,
      flow_type: cat.flow_type,
      icon: cat.icon,
      color: cat.color,
      is_hidden: false,
      sort_order: cat.sort_order,
    });
    for (const sub of cat.subcategories) {
      subcategories.push({
        id: sub.slug,
        user_id: userId,
        category_id: cat.slug,
        name: sub.name,
        icon: cat.icon,
        color: cat.color,
        is_hidden: false,
      });
    }
  }

  return { categories, subcategories };
}

// Genera un conjunto de datos realista para Modo Demo interactivo con el catálogo completo Wallet
export function createDemoDataset(): FinanceDataset {
  const userId = "demo-user-0001";
  const now = new Date();
  const daysAgo = (d: number) => {
    const dt = new Date(now);
    dt.setDate(dt.getDate() - d);
    return dt.toISOString();
  };
  const daysFromNowDate = (d: number) => {
    const dt = new Date(now);
    dt.setDate(dt.getDate() + d);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  };

  const { categories, subcategories } = buildDefaultCategoriesForUser(userId);

  return {
    profile: {
      id: userId,
      full_name: "Usuario Demo",
      base_currency: "ARS",
      financial_cycle_start_day: 1,
      hide_amounts: false,
      timezone: "America/Argentina/Buenos_Aires",
      theme: "dark",
    },
    accounts: [
      { id: "acc-galicia", user_id: userId, name: "Banco Galicia", account_type: "bank", currency: "ARS", initial_balance: 520000, current_balance: 785400, credit_limit: null, closing_day: null, due_day: null, color: "#f97316", icon: "landmark", is_archived: false, include_in_net_worth: true, created_at: daysAgo(90) },
      { id: "acc-mp", user_id: userId, name: "Mercado Pago", account_type: "wallet", currency: "ARS", initial_balance: 140000, current_balance: 238500, credit_limit: null, closing_day: null, due_day: null, color: "#0ea5e9", icon: "smartphone", is_archived: false, include_in_net_worth: true, created_at: daysAgo(90) },
      { id: "acc-cash", user_id: userId, name: "Efectivo", account_type: "cash", currency: "ARS", initial_balance: 45000, current_balance: 62000, credit_limit: null, closing_day: null, due_day: null, color: "#10b981", icon: "banknote", is_archived: false, include_in_net_worth: true, created_at: daysAgo(90) },
      { id: "acc-visa", user_id: userId, name: "Visa Galicia Crédito", account_type: "credit_card", currency: "ARS", initial_balance: 0, current_balance: -184300, credit_limit: 1200000, closing_day: 24, due_day: 6, color: "#6366f1", icon: "credit-card", is_archived: false, include_in_net_worth: true, created_at: daysAgo(90) },
      { id: "acc-inv", user_id: userId, name: "Portfolio Inversiones USD", account_type: "investment", currency: "USD", initial_balance: 1850, current_balance: 2340, credit_limit: null, closing_day: null, due_day: null, color: "#a855f7", icon: "trending-up", is_archived: false, include_in_net_worth: true, created_at: daysAgo(90) },
    ],
    holdings: [
      { id: "hold-1", user_id: userId, account_id: "acc-inv", symbol: "SPY", asset_name: "SPDR S&P 500 ETF (CEDEAR)", asset_type: "cedear", quantity: 2.5, avg_buy_price: 510, current_price: 592, currency: "USD", updated_at: daysAgo(0) },
      { id: "hold-2", user_id: userId, account_id: "acc-inv", symbol: "BTC", asset_name: "Bitcoin", asset_type: "crypto", quantity: 0.009, avg_buy_price: 68000, current_price: 95500, currency: "USD", updated_at: daysAgo(0) },
    ],
    categories,
    subcategories,
    tags: [
      { id: "tag-reembolso", user_id: userId, name: "reembolso", color: "#06b6d4" },
      { id: "tag-familia", user_id: userId, name: "familia", color: "#ec4899" },
      { id: "tag-cuotas", user_id: userId, name: "cuotas", color: "#f59e0b" },
      { id: "tag-debin", user_id: userId, name: "debin", color: "#6366f1" },
      { id: "tag-regalo", user_id: userId, name: "regalo", color: "#a855f7" },
      { id: "tag-facultad", user_id: userId, name: "facultad", color: "#3b82f6" },
      { id: "tag-maquetas", user_id: userId, name: "maquetas", color: "#14b8a6" },
    ],
    templates: [
      { id: "tpl-1", user_id: userId, name: "Café de la mañana", account_id: "acc-mp", to_account_id: null, category_id: "cat-comida", subcategory_id: "sub-comida-bar", amount: 4800, type: "expense", description: "Café + medialunas", merchant: "Cafetería", tag_ids: [] },
      { id: "tpl-2", user_id: userId, name: "Recarga Mercado Pago", account_id: "acc-galicia", to_account_id: "acc-mp", category_id: null, subcategory_id: null, amount: 100000, type: "transfer", description: "DEBIN recarga MP", merchant: "Mercado Pago", tag_ids: ["tag-debin"] },
      { id: "tpl-3", user_id: userId, name: "Materiales maqueta", account_id: "acc-mp", to_account_id: null, category_id: "cat-vida", subcategory_id: "sub-vida-educacion", amount: 18500, type: "expense", description: "Cartón, pegamento y corte láser", merchant: "Librería Facultad", tag_ids: ["tag-facultad", "tag-maquetas"] },
    ],
    transactions: [
      { id: "tx-1", user_id: userId, account_id: "acc-galicia", to_account_id: null, category_id: "cat-ingreso", subcategory_id: "sub-ing-salario", amount: 1450000, currency: "ARS", exchange_rate_to_base: 1, type: "income", description: "Acreditación de sueldo mensual", merchant: "Tech Studio SRL", notes: "Sueldo neto depositado", transaction_date: daysAgo(18), status: "reconciled", linked_transaction_id: null, source: "manual", external_ref: null, tag_ids: [], created_at: daysAgo(18) },
      { id: "tx-2", user_id: userId, account_id: "acc-galicia", to_account_id: null, category_id: "cat-vivienda", subcategory_id: "sub-vivienda-alquiler", amount: 420000, currency: "ARS", exchange_rate_to_base: 1, type: "expense", description: "Alquiler departamento + expensas", merchant: "Inmobiliaria Central", notes: null, transaction_date: daysAgo(16), status: "reconciled", linked_transaction_id: null, source: "automation", external_ref: null, tag_ids: [], created_at: daysAgo(16) },
      { id: "tx-3", user_id: userId, account_id: "acc-mp", to_account_id: null, category_id: "cat-comida", subcategory_id: "sub-comida-comestibles", amount: 94500, currency: "ARS", exchange_rate_to_base: 1, type: "expense", description: "Compra semanal Supermercado Coto", merchant: "Coto Digital", notes: null, transaction_date: daysAgo(11), status: "posted", linked_transaction_id: null, source: "csv_import", external_ref: null, tag_ids: ["tag-familia"], created_at: daysAgo(11) },
      { id: "tx-4", user_id: userId, account_id: "acc-galicia", to_account_id: "acc-mp", category_id: null, subcategory_id: null, amount: 200000, currency: "ARS", exchange_rate_to_base: 1, type: "transfer", description: "DEBIN recarga cuenta propia Mercado Pago", merchant: "Mercado Pago", notes: "Transferencia interna sin doble conteo", transaction_date: daysAgo(9), status: "reconciled", linked_transaction_id: null, source: "automation", external_ref: null, tag_ids: ["tag-debin"], created_at: daysAgo(9) },
      { id: "tx-5", user_id: userId, account_id: "acc-visa", to_account_id: null, category_id: "cat-vida", subcategory_id: "sub-vida-streaming", amount: 24800, currency: "ARS", exchange_rate_to_base: 1, type: "expense", description: "Spotify + YouTube Premium + Netflix", merchant: "Suscripciones Digitales", notes: null, transaction_date: daysAgo(7), status: "posted", linked_transaction_id: null, source: "automation", external_ref: null, tag_ids: [], created_at: daysAgo(7) },
      { id: "tx-6", user_id: userId, account_id: "acc-visa", to_account_id: null, category_id: "cat-vehiculo", subcategory_id: "sub-vehiculo-combustible", amount: 58000, currency: "ARS", exchange_rate_to_base: 1, type: "expense", description: "Carga tanque completo YPF Infinia", merchant: "YPF", notes: null, transaction_date: daysAgo(5), status: "posted", linked_transaction_id: null, source: "manual", external_ref: null, tag_ids: [], created_at: daysAgo(5) },
      { id: "tx-7", user_id: userId, account_id: "acc-mp", to_account_id: null, category_id: "cat-ingreso", subcategory_id: "sub-ing-salario", amount: 185000, currency: "ARS", exchange_rate_to_base: 1, type: "income", description: "Consultoría automatización n8n", merchant: "Cliente Estudio Norte", notes: null, transaction_date: daysAgo(4), status: "posted", linked_transaction_id: null, source: "manual", external_ref: null, tag_ids: [], created_at: daysAgo(4) },
      { id: "tx-8", user_id: userId, account_id: "acc-galicia", to_account_id: null, category_id: "cat-compras", subcategory_id: "sub-compras-regalos", amount: 19900, currency: "ARS", exchange_rate_to_base: 1, type: "expense", description: "Regalo de ropa para Edu en Uni*locas mayorista", merchant: "Uni*locas mayorista", notes: "Ingerido vía API IA", transaction_date: daysAgo(2), status: "posted", linked_transaction_id: null, source: "ai_api", external_ref: "ai-demo-001", tag_ids: ["tag-regalo", "tag-familia"], created_at: daysAgo(2) },
      { id: "tx-9", user_id: userId, account_id: "acc-mp", to_account_id: null, category_id: "cat-comida", subcategory_id: "sub-comida-restaurante", amount: 31200, currency: "ARS", exchange_rate_to_base: 1, type: "expense", description: "Cena con amigos en pizzería", merchant: "Güerrín", notes: null, transaction_date: daysAgo(1), status: "posted", linked_transaction_id: null, source: "manual", external_ref: null, tag_ids: [], created_at: daysAgo(1) },
      { id: "tx-10", user_id: userId, account_id: "acc-galicia", to_account_id: null, category_id: "cat-financieros", subcategory_id: "sub-fin-cargos", amount: 45000, currency: "ARS", exchange_rate_to_base: 1, type: "expense", description: "DEBIN enviado a billetera Mercado Pago", merchant: "DEBIN Mercado Pago", notes: "Detectable como transferencia propia", transaction_date: daysAgo(1), status: "posted", linked_transaction_id: null, source: "csv_import", external_ref: null, tag_ids: ["tag-debin"], created_at: daysAgo(1) },
      { id: "tx-11", user_id: userId, account_id: "acc-mp", to_account_id: null, category_id: "cat-ingreso", subcategory_id: "sub-ing-reembolsos", amount: 45000, currency: "ARS", exchange_rate_to_base: 1, type: "income", description: "Ingreso de dinero DEBIN desde Banco Galicia", merchant: "Banco Galicia", notes: "Par espejo de DEBIN", transaction_date: daysAgo(1), status: "posted", linked_transaction_id: null, source: "csv_import", external_ref: null, tag_ids: ["tag-debin"], created_at: daysAgo(1) },
    ],
    budgets: [
      { id: "bud-1", user_id: userId, name: "Comida y bebidas", category_id: "cat-comida", subcategory_id: null, account_id: null, amount_limit: 220000, currency: "ARS", period: "monthly", alert_threshold_pct: 80, is_active: true },
      { id: "bud-2", user_id: userId, name: "Vida y entretenimiento", category_id: "cat-vida", subcategory_id: null, account_id: null, amount_limit: 120000, currency: "ARS", period: "monthly", alert_threshold_pct: 80, is_active: true },
      { id: "bud-3", user_id: userId, name: "Compras y regalos", category_id: "cat-compras", subcategory_id: null, account_id: null, amount_limit: 90000, currency: "ARS", period: "monthly", alert_threshold_pct: 75, is_active: true },
    ],
    plannedPayments: [
      { id: "pp-1", user_id: userId, title: "Internet Fibra 300MB", account_id: "acc-visa", to_account_id: null, category_id: "cat-comunicacion", subcategory_id: "sub-com-internet", amount: 36500, currency: "ARS", type: "expense", frequency: "monthly", next_due_date: daysFromNowDate(3), end_date: null, auto_post: true, is_active: true, notes: "Débito automático", last_posted_at: null },
      { id: "pp-2", user_id: userId, title: "Pago Resumen Visa Galicia", account_id: "acc-galicia", to_account_id: "acc-visa", category_id: null, subcategory_id: null, amount: 184300, currency: "ARS", type: "transfer", frequency: "monthly", next_due_date: daysFromNowDate(6), end_date: null, auto_post: false, is_active: true, notes: "Vencimiento tarjeta", last_posted_at: null },
      { id: "pp-3", user_id: userId, title: "Sueldo próximo mes", account_id: "acc-galicia", to_account_id: null, category_id: "cat-ingreso", subcategory_id: "sub-ing-salario", amount: 1450000, currency: "ARS", type: "income", frequency: "monthly", next_due_date: daysFromNowDate(14), end_date: null, auto_post: false, is_active: true, notes: null, last_posted_at: null },
      { id: "pp-4", user_id: userId, title: "Alquiler + Expensas", account_id: "acc-galicia", to_account_id: null, category_id: "cat-vivienda", subcategory_id: "sub-vivienda-alquiler", amount: 425000, currency: "ARS", type: "expense", frequency: "monthly", next_due_date: daysFromNowDate(16), end_date: null, auto_post: false, is_active: true, notes: null, last_posted_at: null },
    ],
    debts: [
      { id: "debt-1", user_id: userId, direction: "lent", counterparty_name: "Martín Gómez", original_amount: 60000, remaining_amount: 35000, currency: "ARS", due_date: daysFromNowDate(10), status: "active", notes: "Entradas recital compartidas", payments: [{ id: "dp-1", debt_id: "debt-1", transaction_id: null, amount: 25000, payment_date: daysAgo(6), notes: "Primer pago por MP" }], created_at: daysAgo(15) },
      { id: "debt-2", user_id: userId, direction: "borrowed", counterparty_name: "Sofía (Hermana)", original_amount: 40000, remaining_amount: 40000, currency: "ARS", due_date: daysFromNowDate(12), status: "active", notes: "Compra regalo aniversario papás", payments: [], created_at: daysAgo(5) },
    ],
    goals: [
      { id: "goal-1", user_id: userId, name: "Fondo de Emergencia (6 meses)", target_amount: 3000000, current_amount: 1680000, currency: "ARS", target_date: daysFromNowDate(180), linked_account_id: "acc-inv", status: "active", color: "#10b981", icon: "shield", created_at: daysAgo(60) },
      { id: "goal-2", user_id: userId, name: "Viaje a Patagonia", target_amount: 1200000, current_amount: 480000, currency: "ARS", target_date: daysFromNowDate(120), linked_account_id: "acc-mp", status: "active", color: "#0ea5e9", icon: "plane", created_at: daysAgo(30) },
    ],
    shoppingLists: [
      { id: "sl-1", user_id: userId, name: "Equipamiento Escritorio", description: "Compras planificadas para home office", is_archived: false, created_at: daysAgo(10) },
    ],
    shoppingListItems: [
      { id: "sli-1", user_id: userId, shopping_list_id: "sl-1", name: "Brazo articulado para monitor", estimated_price: 54000, currency: "ARS", priority: "high", category_id: "cat-compras", is_purchased: false, purchased_transaction_id: null, notes: "Comparar en Mercado Libre" },
      { id: "sli-2", user_id: userId, shopping_list_id: "sl-1", name: "Teclado mecánico compacto", estimated_price: 89000, currency: "ARS", priority: "medium", category_id: "cat-compras", is_purchased: false, purchased_transaction_id: null, notes: null },
    ],
    automationRules: [
      { id: "rule-1", user_id: userId, name: "Auto-categorizar Supermercados", priority: 1, is_active: true, trigger_event: "on_create", conditions_json: { text_contains: "coto, carrefour, dia, jumbo, disco" }, actions_json: { set_category_id: "cat-comida", set_subcategory_id: "sub-comida-comestibles", add_tag_ids: ["tag-familia"] }, match_count: 14, created_at: daysAgo(45) },
      { id: "rule-2", user_id: userId, name: "Combustible YPF / Shell", priority: 2, is_active: true, trigger_event: "on_import", conditions_json: { text_regex: "(ypf|shell|axion)" }, actions_json: { set_category_id: "cat-vehiculo", set_subcategory_id: "sub-vehiculo-combustible" }, match_count: 6, created_at: daysAgo(30) },
      { id: "rule-3", user_id: userId, name: "Regalos desde IA", priority: 3, is_active: true, trigger_event: "on_ai_ingest", conditions_json: { text_contains: "regalo, cumpleaños" }, actions_json: { set_category_id: "cat-compras", set_subcategory_id: "sub-compras-regalos", add_tag_ids: ["tag-regalo"] }, match_count: 3, created_at: daysAgo(15) },
    ],
    apiKeys: [
      { id: "key-demo-1", user_id: userId, name: "Agente IA Telegram / n8n (Demo)", key_prefix: "fp_live_9a4f", scopes: ["read:context", "read:summary", "read:transactions", "write:transactions", "ai:ingest"], last_used_at: daysAgo(2), is_active: true, created_at: daysAgo(20) },
    ],
    aiLogs: [
      { id: "log-1", user_id: userId, api_key_id: "key-demo-1", endpoint: "/api/v1/ai/ingest", raw_text: "Ayer gasté 19900 en Uni*locas mayorista con Galicia por un regalo de ropa para Edu", request_payload: { text: "Ayer gasté 19900 en Uni*locas mayorista con Galicia por un regalo de ropa para Edu", auto_apply_rules: true, dry_run: false }, parsed_result: { type: "expense", amount: 19900, currency: "ARS", account_name: "Banco Galicia", category_name: "Compras", subcategory_name: "Regalos, alegrías", merchant: "Uni*locas mayorista" }, created_transaction_id: "tx-8", status: "success", error_message: null, created_at: daysAgo(2) },
    ],
    exchangeRates: [
      { id: "fx-1", user_id: userId, from_currency: "USD", to_currency: "ARS", rate: 1180, source: "manual", updated_at: daysAgo(0) },
      { id: "fx-2", user_id: userId, from_currency: "EUR", to_currency: "ARS", rate: 1270, source: "manual", updated_at: daysAgo(0) },
    ],
  };
}