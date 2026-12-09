import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createDemoDataset } from "@/lib/demo-seed";
import {
  parseNaturalLanguageTransaction,
  type ParserCatalog,
} from "@/lib/ai-parser/natural-language";
import { computeAccountBreakdown } from "@/lib/utils/format";
import type { Account, Transaction } from "@/types/finance";

// Construye un catálogo realista que incluye las cuentas del usuario en producción
function buildTestCatalog(): ParserCatalog {
  const demo = createDemoDataset();
  const patagoniaCard: Account = {
    id: "acc-paragonia-mc",
    user_id: demo.profile.id,
    name: "Tarjeta Paragonia MasterdCard",
    account_type: "credit_card",
    currency: "ARS",
    initial_balance: 0,
    current_balance: 0,
    credit_limit: 2000000,
    closing_day: 25,
    due_day: 5,
    color: "#6366f1",
    icon: "credit-card",
    is_archived: false,
    include_in_net_worth: true,
    created_at: new Date().toISOString(),
  };

  return {
    accounts: [...demo.accounts, patagoniaCard],
    categories: demo.categories,
    subcategories: demo.subcategories,
    tags: demo.tags,
    baseCurrency: "ARS",
    timezone: "America/Argentina/Buenos_Aires",
  };
}

describe("parseNaturalLanguageTransaction — detección de cuentas sin falsos positivos", () => {
  const catalog = buildTestCatalog();

  it("no confunde 'supermercado' ni 'comp.' con 'Mercado Pago' y elige 'Tarjeta Paragonia MasterdCard'", () => {
    const res = parseNaturalLanguageTransaction(
      "Pagué 4200 ARS en supermercado SUPERSAPO (comp. 946622) con Tarjeta Paragonia MasterdCard. Categoría Comida y bebidas, subcategoría Comestibles.",
      catalog,
      "Tarjeta Paragonia MasterdCard"
    );

    assert.equal(res.primary.type, "expense");
    assert.equal(res.primary.amount, 4200);
    assert.equal(res.primary.currency, "ARS");
    assert.equal(res.primary.account_name, "Tarjeta Paragonia MasterdCard");
    assert.equal(res.primary.account_id, "acc-paragonia-mc");
    assert.equal(res.primary.category_name, "Comida y bebidas");
    assert.equal(res.primary.subcategory_name, "Comestibles");
  });

  it("funciona igual sin default_account cuando el nombre de la cuenta está en el texto", () => {
    const res = parseNaturalLanguageTransaction(
      "Pagué 4200 ARS en supermercado SUPERSAPO (comp. 946622) con Tarjeta Paragonia MasterdCard.",
      catalog
    );

    assert.equal(res.primary.account_name, "Tarjeta Paragonia MasterdCard");
    assert.equal(res.primary.category_name, "Comida y bebidas");
    assert.equal(res.primary.subcategory_name, "Comestibles");
  });

  it("no confunde comercio 'MERPAGO*RUBENDARIOMOR' con la cuenta 'Mercado Pago'", () => {
    const withExplicitCard = parseNaturalLanguageTransaction(
      "Pagué 8500 ARS en MERPAGO*RUBENDARIOMOR con Tarjeta Paragonia MasterdCard",
      catalog
    );
    assert.equal(withExplicitCard.primary.account_name, "Tarjeta Paragonia MasterdCard");
    assert.equal(withExplicitCard.primary.amount, 8500);

    const withDefaultOnly = parseNaturalLanguageTransaction(
      "Gasto de 15000 ARS en MERPAGO*RUBENDARIOMOR",
      catalog,
      "Tarjeta Paragonia MasterdCard"
    );
    assert.equal(withDefaultOnly.primary.account_name, "Tarjeta Paragonia MasterdCard");
    assert.equal(withDefaultOnly.primary.amount, 15000);
  });

  it("respeta forceAccountId y forceAccount por encima de cualquier mención en el texto", () => {
    const resById = parseNaturalLanguageTransaction(
      "Pagué 5000 en Mercado Pago por cuotas",
      catalog,
      { forceAccountId: "acc-paragonia-mc" }
    );
    assert.equal(resById.primary.account_id, "acc-paragonia-mc");

    const resByFlag = parseNaturalLanguageTransaction(
      "Pagué 5000 en Mercado Pago por cuotas",
      catalog,
      { defaultAccountHint: "Tarjeta Paragonia MasterdCard", forceAccount: true }
    );
    assert.equal(resByFlag.primary.account_name, "Tarjeta Paragonia MasterdCard");
  });
});

describe("parseNaturalLanguageTransaction — prioridad de categorías explícitas vs keywords", () => {
  const catalog = buildTestCatalog();

  it("prioriza categoría y subcategoría explícitas sobre '(Spotify)' en impuestos IIBB", () => {
    const res = parseNaturalLanguageTransaction(
      "Gasto de 126.44 ARS por IIBB Percepción Chaco 5.50% (Spotify) en Tarjeta Paragonia MasterdCard. Categoría Gastos financieros, subcategoría Impuestos.",
      catalog
    );

    assert.equal(res.primary.type, "expense");
    assert.equal(res.primary.amount, 126.44);
    assert.equal(res.primary.account_name, "Tarjeta Paragonia MasterdCard");
    assert.equal(res.primary.category_name, "Gastos financieros");
    assert.equal(res.primary.subcategory_name, "Impuestos");
  });

  it("clasifica 'IIBB Percepción Chaco 5.50% (Spotify)' como Impuestos incluso sin directiva explícita", () => {
    const res = parseNaturalLanguageTransaction(
      "Gasto de 126.44 ARS por IIBB Percepción Chaco 5.50% (Spotify) en Tarjeta Paragonia MasterdCard",
      catalog
    );

    assert.equal(res.primary.account_name, "Tarjeta Paragonia MasterdCard");
    assert.equal(res.primary.category_name, "Gastos financieros");
    assert.equal(res.primary.subcategory_name, "Impuestos");
  });

  it("prioriza categoría explícita aunque contradiga una keyword fuerte de comercio (ej. Spotify -> Regalos)", () => {
    const res = parseNaturalLanguageTransaction(
      "Pagué 5000 ARS en Spotify con Mercado Pago. Categoría Compras, subcategoría Regalos, alegrías.",
      catalog
    );

    assert.equal(res.primary.account_name, "Mercado Pago");
    assert.equal(res.primary.category_name, "Compras");
    assert.equal(res.primary.subcategory_name, "Regalos, alegrías");
  });
});

describe("parseNaturalLanguageTransaction — regresión de casos habituales", () => {
  const catalog = buildTestCatalog();

  it("detecta correctamente un café en Mercado Pago", () => {
    const res = parseNaturalLanguageTransaction(
      "Hoy gasté 5600 en un café en Mercado Pago",
      catalog
    );

    assert.equal(res.primary.type, "expense");
    assert.equal(res.primary.amount, 5600);
    assert.equal(res.primary.account_name, "Mercado Pago");
    assert.equal(res.primary.category_name, "Comida y bebidas");
    assert.equal(res.primary.subcategory_name, "Bar, cafetería");
  });

  it("detecta alias 'MP' aislado como Mercado Pago y 'Galicia' como Banco Galicia", () => {
    const mpRes = parseNaturalLanguageTransaction(
      "Pagué 3200 de café con MP",
      catalog
    );
    assert.equal(mpRes.primary.account_name, "Mercado Pago");

    const galiciaRes = parseNaturalLanguageTransaction(
      "Ayer gasté 19900 en Uni*locas mayorista con Galicia por un regalo de ropa para Edu",
      catalog
    );
    assert.equal(galiciaRes.primary.account_name, "Banco Galicia");
    assert.equal(galiciaRes.primary.amount, 19900);
    assert.equal(galiciaRes.primary.category_name, "Compras");
  });

  it("detecta transferencia entre dos cuentas propias", () => {
    const res = parseNaturalLanguageTransaction(
      "Pasé 50000 de Banco Galicia a Mercado Pago",
      catalog
    );

    assert.equal(res.primary.type, "transfer");
    assert.equal(res.primary.amount, 50000);
    assert.equal(res.primary.account_name, "Banco Galicia");
    assert.equal(res.primary.to_account_name, "Mercado Pago");
  });

  it("separa frases compuestas ingreso + gasto", () => {
    const res = parseNaturalLanguageTransaction(
      "Me transfirieron 5000 en Mercado Pago para comida del perro y se los pagué a Rodolfo",
      catalog
    );

    assert.equal(res.primary.type, "income");
    assert.equal(res.primary.amount, 5000);
    assert.equal(res.primary.account_name, "Mercado Pago");
    assert.equal(res.additional_movements.length, 1);
    assert.equal(res.additional_movements[0].type, "expense");
    assert.equal(res.additional_movements[0].amount, 5000);
  });
});

describe("parseNaturalLanguageTransaction — cuentas 'receivable' (Por cobrar / Terceros)", () => {
  const baseCatalog = buildTestCatalog();
  const mamaReceivable: Account = {
    id: "acc-receivable-mama",
    user_id: "demo",
    name: "Por cobrar - Mamá",
    account_type: "receivable",
    currency: "ARS",
    initial_balance: 0,
    current_balance: 0,
    credit_limit: null,
    closing_day: null,
    due_day: null,
    color: "#8b5cf6",
    icon: "hand-coins",
    is_archived: false,
    include_in_net_worth: false,
    created_at: new Date().toISOString(),
  };
  const eduReceivable: Account = {
    ...mamaReceivable,
    id: "acc-receivable-edu",
    name: "Por cobrar - Edu",
  };
  const catalogWithReceivables: ParserCatalog = {
    ...baseCatalog,
    accounts: [
      ...baseCatalog.accounts.filter((a) => a.account_type !== "credit_card"),
      // Deja una única tarjeta de crédito para probar también "con la tarjeta"
      baseCatalog.accounts.find((a) => a.id === "acc-paragonia-mc")!,
      mamaReceivable,
      eduReceivable,
    ],
  };

  it("interpreta 'Pagué 50000 por mi mamá con la tarjeta' como transfer Tarjeta -> Por cobrar - Mamá", () => {
    const res = parseNaturalLanguageTransaction(
      "Pagué 50000 por mi mamá con la tarjeta",
      catalogWithReceivables
    );

    assert.equal(res.primary.type, "transfer");
    assert.equal(res.primary.amount, 50000);
    assert.equal(res.primary.account_name, "Tarjeta Paragonia MasterdCard");
    assert.equal(res.primary.to_account_name, "Por cobrar - Mamá");
    assert.equal(res.primary.category_id, null);
  });

  it("interpreta 'Mi mamá me devolvió 50000 por Mercado Pago' como transfer Por cobrar - Mamá -> Mercado Pago", () => {
    const res = parseNaturalLanguageTransaction(
      "Mi mamá me devolvió 50000 por Mercado Pago",
      catalogWithReceivables
    );

    assert.equal(res.primary.type, "transfer");
    assert.equal(res.primary.amount, 50000);
    assert.equal(res.primary.account_name, "Por cobrar - Mamá");
    assert.equal(res.primary.to_account_name, "Mercado Pago");
    assert.equal(res.primary.category_id, null);
  });

  it("no convierte un regalo ('regalo para Edu') en cuenta por cobrar aunque exista 'Por cobrar - Edu'", () => {
    const res = parseNaturalLanguageTransaction(
      "Ayer gasté 19900 en Uni*locas mayorista con Galicia por un regalo de ropa para Edu",
      catalogWithReceivables
    );

    assert.equal(res.primary.type, "expense");
    assert.equal(res.primary.account_name, "Banco Galicia");
    assert.equal(res.primary.to_account_id, null);
  });

  it("cierra en saldo 0 al pagar por tercero y recibir el reembolso sin sumar ingresos ni gastos", () => {
    const txs: Transaction[] = [
      {
        id: "tx-1",
        user_id: "demo",
        account_id: "acc-paragonia-mc",
        to_account_id: "acc-receivable-mama",
        category_id: null,
        subcategory_id: null,
        amount: 50000,
        currency: "ARS",
        exchange_rate_to_base: 1,
        type: "transfer",
        description: "Pagué 50000 por mi mamá con la tarjeta",
        merchant: null,
        notes: null,
        transaction_date: new Date().toISOString(),
        status: "posted",
        linked_transaction_id: null,
        source: "ai_api",
        external_ref: null,
        tag_ids: [],
        created_at: new Date().toISOString(),
      },
      {
        id: "tx-2",
        user_id: "demo",
        account_id: "acc-receivable-mama",
        to_account_id: "acc-mp",
        category_id: null,
        subcategory_id: null,
        amount: 50000,
        currency: "ARS",
        exchange_rate_to_base: 1,
        type: "transfer",
        description: "Mi mamá me devolvió 50000 por Mercado Pago",
        merchant: null,
        notes: null,
        transaction_date: new Date().toISOString(),
        status: "posted",
        linked_transaction_id: null,
        source: "ai_api",
        external_ref: null,
        tag_ids: [],
        created_at: new Date().toISOString(),
      },
    ];

    const pending = computeAccountBreakdown(mamaReceivable, [txs[0]]);
    assert.equal(pending.computedBalance, 50000);
    assert.equal(pending.income, 0);
    assert.equal(pending.expense, 0);

    const settled = computeAccountBreakdown(mamaReceivable, txs);
    assert.equal(settled.computedBalance, 0);
    assert.equal(settled.transferIn, 50000);
    assert.equal(settled.transferOut, 50000);
  });

  it("respeta dirección explícita desde cuenta 'receivable' hacia cuenta propia ('Por Cobrar Liliana' -> 'Banco Galicia')", () => {
    const lilianaReceivable: Account = {
      ...mamaReceivable,
      id: "acc-receivable-liliana",
      name: "Por Cobrar Liliana",
    };
    const catalogWithLiliana: ParserCatalog = {
      ...catalogWithReceivables,
      accounts: [...catalogWithReceivables.accounts, lilianaReceivable],
    };

    const res = parseNaturalLanguageTransaction(
      "Transferencia de 254300 ARS desde Por Cobrar Liliana hacia Banco Galicia para saldar cuota universidad UCES",
      catalogWithLiliana
    );

    assert.equal(res.primary.type, "transfer");
    assert.equal(res.primary.amount, 254300);
    assert.equal(res.primary.account_name, "Por Cobrar Liliana");
    assert.equal(res.primary.to_account_name, "Banco Galicia");
    assert.equal(res.primary.category_id, null);

    // También verifica la dirección inversa explícita (cuenta propia -> receivable)
    const reverseRes = parseNaturalLanguageTransaction(
      "Transferencia de 254300 ARS desde Banco Galicia hacia Por Cobrar Liliana por cuota universidad UCES",
      catalogWithLiliana
    );

    assert.equal(reverseRes.primary.type, "transfer");
    assert.equal(reverseRes.primary.account_name, "Banco Galicia");
    assert.equal(reverseRes.primary.to_account_name, "Por Cobrar Liliana");
    assert.equal(reverseRes.primary.category_id, null);
  });
});

describe("parseNaturalLanguageTransaction — transferencias explícitas 'desde A hacia B' y fallback de categoría", () => {
  const baseCatalog = buildTestCatalog();
  const bancoPatagonia: Account = {
    id: "acc-banco-patagonia",
    user_id: "demo",
    name: "Banco Patagonia",
    account_type: "bank",
    currency: "ARS",
    initial_balance: 0,
    current_balance: 0,
    credit_limit: null,
    closing_day: null,
    due_day: null,
    color: "#0ea5e9",
    icon: "landmark",
    is_archived: false,
    include_in_net_worth: true,
    created_at: new Date().toISOString(),
  };
  const catalogWithPatagonia: ParserCatalog = {
    ...baseCatalog,
    accounts: [...baseCatalog.accounts, bancoPatagonia],
  };

  it("clasifica 'Transferencia de 254300 ARS desde Banco Galicia hacia Banco Patagonia para pago de tarjeta MasterCard' como transfer Galicia -> Patagonia", () => {
    const res = parseNaturalLanguageTransaction(
      "Transferencia de 254300 ARS desde Banco Galicia hacia Banco Patagonia para pago de tarjeta MasterCard",
      catalogWithPatagonia
    );

    assert.equal(res.primary.type, "transfer");
    assert.equal(res.primary.amount, 254300);
    assert.equal(res.primary.account_name, "Banco Galicia");
    assert.equal(res.primary.to_account_name, "Banco Patagonia");
    assert.equal(res.primary.category_id, null);
  });

  it("hace fallback a la categoría 'Otros' (y agrega warning) cuando no hay coincidencia semántica ni por nombre", () => {
    const res = parseNaturalLanguageTransaction(
      "Pagué 12345 ARS por concepto Xyzabc123 con Banco Galicia",
      catalogWithPatagonia
    );

    assert.equal(res.primary.type, "expense");
    assert.equal(res.primary.amount, 12345);
    assert.equal(res.primary.account_name, "Banco Galicia");
    assert.equal(res.primary.category_name, "Otros");
    assert.notEqual(res.primary.category_name, "Comida y bebidas");
    assert.ok(
      res.warnings.some((w) => w.toLowerCase().includes("categoría")),
      "Debe incluir un warning indicando que no se pudo inferir la categoría con certeza"
    );
  });
});
