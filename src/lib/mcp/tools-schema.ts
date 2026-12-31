// Definición completa de las herramientas MCP de FinanzasPro (CRUD total sobre todas las entidades)

// Anotaciones estándar de comportamiento MCP (spec 2025-03-26) para que clientes como Gemini
// conozcan el nivel de riesgo real y no muestren confirmaciones innecesarias.
export interface McpToolAnnotations {
  title?: string;
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export interface McpToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: McpToolAnnotations;
}

export const MCP_TOOLS: McpToolDefinition[] = [
  // ---------------------------------------------------------------------------
  // 1. CONTEXTO Y RESUMEN
  // ---------------------------------------------------------------------------
  {
    name: "finanzas_context",
    description:
      "Consulta el catálogo actual del usuario en FinanzasPro: perfil, cuentas activas con saldos, categorías, subcategorías, etiquetas, patrimonio neto, cuentas por cobrar, tipos de cambio, reglas activas y últimos movimientos. Úsala para consultar nombres/IDs exactos o saldos.",
    annotations: {
      title: "Consultar contexto financiero",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_summary",
    description:
      "Consulta el resumen financiero del mes/ciclo actual o de un rango de fechas: patrimonio neto, cuentas por cobrar, ingresos totales, gastos totales, balance neto, saldos por cuenta y desglose por categoría y naturaleza.",
    annotations: {
      title: "Consultar resumen financiero",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "Fecha inicio opcional en formato YYYY-MM-DD." },
        to: { type: "string", description: "Fecha fin opcional en formato YYYY-MM-DD." },
      },
      additionalProperties: false,
    },
  },

  // ---------------------------------------------------------------------------
  // 2. MOVIMIENTOS / TRANSACCIONES (Ingesta IA + CRUD completo)
  // ---------------------------------------------------------------------------
  {
    name: "finanzas_ingest",
    description:
      "Registra (o simula con dry_run=true) gastos, ingresos o transferencias desde texto en lenguaje natural en español mediante el parser inteligente y reglas automáticas.",
    annotations: {
      title: "Registrar movimiento desde texto",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        text: {
          type: "string",
          description:
            "Descripción natural en español del movimiento (ej. 'Hoy gasté 5600 en café en Mercado Pago' o 'Transferencia de 50000 ARS desde Banco Galicia hacia Mercado Pago').",
        },
        dry_run: {
          type: "boolean",
          description: "Si es true, solo interpreta y simula sin guardar. Por defecto false.",
          default: false,
        },
        auto_apply_rules: {
          type: "boolean",
          description: "Aplica automáticamente las reglas del usuario (por defecto true).",
          default: true,
        },
        default_account: {
          type: "string",
          description: "Nombre o ID de cuenta por defecto si el texto no menciona ninguna.",
        },
        account_id: {
          type: "string",
          description: "ID o nombre exacto de cuenta origen para forzarla sobre el parser.",
        },
        to_account_id: {
          type: "string",
          description: "ID o nombre exacto de cuenta destino para forzar en transferencias.",
        },
        type: {
          type: "string",
          enum: ["expense", "income", "transfer"],
          description: "Sobrescribe explícitamente el tipo de movimiento.",
        },
        category_id: { type: "string", description: "ID de categoría para forzar sobre el parser." },
        subcategory_id: { type: "string", description: "ID de subcategoría para forzar sobre el parser." },
        force_account: {
          type: "boolean",
          description: "Si es true junto a default_account/account_id, ignora menciones ambiguas en el texto.",
          default: false,
        },
        external_ref: { type: "string", description: "Referencia única opcional para idempotencia." },
        date: { type: "string", description: "Fecha ISO opcional (ej. '2026-12-10')." },
      },
      required: ["text"],
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_list_transactions",
    description:
      "Lista y busca movimientos (transacciones) con filtros avanzados por fecha, cuenta, categoría, subcategoría, etiqueta, tipo, estado, monto o texto libre. Devuelve cada movimiento con nombres legibles de cuenta, categoría, subcategoría y etiquetas.",
    annotations: {
      title: "Listar movimientos",
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        from: { type: "string", description: "Fecha inicio ISO o YYYY-MM-DD." },
        to: { type: "string", description: "Fecha fin ISO o YYYY-MM-DD." },
        account: { type: "string", description: "ID o nombre de cuenta (busca en origen y destino)." },
        category: { type: "string", description: "ID o nombre de categoría." },
        subcategory: { type: "string", description: "ID o nombre de subcategoría." },
        tag: { type: "string", description: "ID o nombre de etiqueta." },
        type: { type: "string", enum: ["income", "expense", "transfer"] },
        status: { type: "string", enum: ["posted", "planned", "reconciled"] },
        search: { type: "string", description: "Texto a buscar en descripción, comercio o notas." },
        min_amount: { type: "number", description: "Monto mínimo." },
        max_amount: { type: "number", description: "Monto máximo." },
        limit: { type: "number", description: "Cantidad máxima de resultados (1 a 200, por defecto 50)." },
        offset: { type: "number", description: "Desplazamiento para paginación (por defecto 0)." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_create_transaction",
    description:
      "Crea un movimiento estructurado exacto (ingreso, gasto o transferencia) especificando campos puntuales. Acepta tanto IDs como nombres para cuentas, categorías, subcategorías y etiquetas, y recalcula automáticamente los saldos.",
    annotations: {
      title: "Crear movimiento",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["income", "expense", "transfer"], description: "Tipo de movimiento." },
        amount: { type: "number", description: "Monto positivo mayor a 0." },
        account: { type: "string", description: "ID o nombre de la cuenta origen." },
        to_account: { type: "string", description: "ID o nombre de la cuenta destino (requerido para transferencias)." },
        category: { type: "string", description: "ID o nombre de la categoría (para gastos/ingresos)." },
        subcategory: { type: "string", description: "ID o nombre de la subcategoría." },
        currency: { type: "string", description: "Código de moneda (ej. 'ARS', 'USD'). Si se omite, usa la moneda de la cuenta." },
        exchange_rate_to_base: { type: "number", description: "Tipo de cambio hacia la moneda base (por defecto 1)." },
        description: { type: "string", description: "Descripción del movimiento." },
        merchant: { type: "string", description: "Nombre del comercio o contraparte." },
        notes: { type: "string", description: "Notas adicionales." },
        date: { type: "string", description: "Fecha ISO o YYYY-MM-DD (por defecto ahora)." },
        status: { type: "string", enum: ["posted", "planned", "reconciled"], description: "Estado (por defecto 'posted')." },
        tags: {
          type: "array",
          items: { type: "string" },
          description: "Lista de IDs o nombres de etiquetas a asociar.",
        },
        external_ref: { type: "string", description: "Referencia única opcional para idempotencia." },
        auto_apply_rules: { type: "boolean", description: "Aplicar reglas automáticas (por defecto false en creación estructurada)." },
      },
      required: ["type", "amount", "account"],
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_update_transaction",
    description:
      "Modifica cualquier campo de un movimiento existente por su ID (monto, tipo, fecha, cuenta origen/destino, categoría, subcategoría, descripción, comercio, notas, estado, moneda o etiquetas). Recalcula los saldos automáticamente.",
    annotations: {
      title: "Modificar movimiento",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID del movimiento a modificar." },
        type: { type: "string", enum: ["income", "expense", "transfer"] },
        amount: { type: "number", description: "Nuevo monto mayor a 0." },
        account: { type: "string", description: "Nuevo ID o nombre de cuenta origen." },
        to_account: {
          type: ["string", "null"],
          description: "Nuevo ID o nombre de cuenta destino (o null para quitar).",
        },
        category: {
          type: ["string", "null"],
          description: "Nuevo ID o nombre de categoría (o null para quitar).",
        },
        subcategory: {
          type: ["string", "null"],
          description: "Nuevo ID o nombre de subcategoría (o null para quitar).",
        },
        currency: { type: "string" },
        exchange_rate_to_base: { type: "number" },
        description: { type: "string" },
        merchant: { type: ["string", "null"] },
        notes: { type: ["string", "null"] },
        date: { type: "string", description: "Nueva fecha ISO o YYYY-MM-DD." },
        status: { type: "string", enum: ["posted", "planned", "reconciled"] },
        tags: {
          type: "array",
          items: { type: "string" },
          description: "Si se envía, reemplaza las etiquetas del movimiento por esta lista (IDs o nombres).",
        },
      },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_delete_transaction",
    description:
      "Elimina uno o varios movimientos por ID y recalcula automáticamente los saldos de las cuentas afectadas.",
    annotations: {
      title: "Eliminar movimiento",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        id: { type: "string", description: "UUID del movimiento a eliminar." },
        ids: {
          type: "array",
          items: { type: "string" },
          description: "Lista de UUIDs para eliminación en lote.",
        },
      },
      additionalProperties: false,
    },
  },

  // ---------------------------------------------------------------------------
  // 3. CUENTAS E INVERSIONES
  // ---------------------------------------------------------------------------
  {
    name: "finanzas_manage_account",
    description:
      "Gestiona cuentas financieras (bancos, billeteras, efectivo, tarjetas de crédito, inversiones, cuentas por cobrar 'receivable'): listar, crear, modificar, ajustar saldo real, archivar/desarchivar o eliminar.",
    annotations: {
      title: "Gestionar cuentas",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["list", "create", "update", "adjust_balance", "archive", "delete"],
          description: "Operación a realizar.",
        },
        id: { type: "string", description: "ID o nombre de la cuenta (requerido para update, adjust_balance, archive, delete)." },
        include_archived: { type: "boolean", description: "Para list: incluir cuentas archivadas (por defecto false)." },
        name: { type: "string", description: "Nombre de la cuenta." },
        account_type: {
          type: "string",
          enum: ["bank", "wallet", "cash", "credit_card", "investment", "receivable", "other"],
        },
        currency: { type: "string", description: "Moneda (ej. 'ARS', 'USD')." },
        initial_balance: { type: "number", description: "Saldo inicial de la cuenta." },
        target_balance: {
          type: "number",
          description: "Para action='adjust_balance': saldo real deseado al que se ajustará la cuenta.",
        },
        credit_limit: { type: ["number", "null"] },
        closing_day: { type: ["number", "null"], description: "Día de cierre de tarjeta (1-31)." },
        due_day: { type: ["number", "null"], description: "Día de vencimiento de tarjeta (1-31)." },
        color: { type: "string" },
        icon: { type: "string" },
        include_in_net_worth: { type: "boolean" },
        is_archived: { type: "boolean", description: "Para archive/update: true para archivar, false para reactivar." },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_manage_investment",
    description:
      "Gestiona tenencias/activos de inversión (acciones, CEDEARs, bonos, ETFs, cripto, FCI, plazos fijos): listar, crear, actualizar, actualizar valor de cuotaparte/precio sin crear income (update_price), registrar rescate total o parcial acreditando efectivo en el broker sin inflar ingresos operativos (redeem), registrar renta/cupón explícito separado del flujo operativo (register_yield) o eliminar. Para retirar efectivo del broker al banco usá finanzas_create_transaction con type='transfer'.",
    annotations: {
      title: "Gestionar inversiones",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: ["list", "create", "update", "update_price", "redeem", "register_yield", "delete"],
        },
        id: { type: "string", description: "UUID del activo (para update/update_price/redeem/register_yield/delete)." },
        account: { type: "string", description: "ID o nombre de la cuenta de inversión." },
        symbol: { type: "string", description: "Ticker o símbolo (ej. 'PRCPPEB', 'CNXPOPA', 'AAPL', 'BTC')." },
        asset_name: { type: "string", description: "Nombre completo del activo." },
        asset_type: {
          type: "string",
          enum: ["stock", "cedear", "bond", "etf", "crypto", "fci", "plazo_fijo", "other"],
        },
        quantity: { type: "number" },
        avg_buy_price: { type: "number", description: "Precio promedio de compra (acepta hasta 4-6 decimales para FCI)." },
        current_price: { type: "number", description: "Precio actual o valor de cuotaparte (acepta hasta 4-6 decimales)." },
        currency: { type: "string" },
        redeem_quantity: { type: "number", description: "Para action='redeem': cantidad de cuotapartes/unidades a rescatar." },
        full_redemption: { type: "boolean", description: "Para action='redeem': true para rescate total y cierre del holding." },
        unit_price: { type: "number", description: "Para action='redeem': precio unitario de rescate (si difiere de current_price)." },
        proceeds_amount: { type: "number", description: "Para action='redeem': monto neto acreditado en el broker (opcional, por defecto redeem_quantity * unit_price)." },
        amount: { type: "number", description: "Para action='register_yield': monto cobrado de renta o cupón." },
        date: { type: "string", description: "Fecha ISO o YYYY-MM-DD opcional para redeem/register_yield." },
        description: { type: "string", description: "Descripción opcional para el movimiento de redeem o register_yield." },
        notes: { type: "string", description: "Notas opcionales." },
        tags: { type: "array", items: { type: "string" }, description: "Etiquetas adicionales opcionales para register_yield." },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },

  // ---------------------------------------------------------------------------
  // 4. CATEGORÍAS, SUBCATEGORÍAS, ETIQUETAS Y PLANTILLAS
  // ---------------------------------------------------------------------------
  {
    name: "finanzas_manage_category",
    description:
      "Gestiona el catálogo jerárquico de categorías y subcategorías: listar, crear, modificar, ocultar o eliminar categorías y subcategorías.",
    annotations: {
      title: "Gestionar categorías",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "list",
            "create_category",
            "update_category",
            "delete_category",
            "create_subcategory",
            "update_subcategory",
            "delete_subcategory",
          ],
        },
        id: { type: "string", description: "ID (o nombre) de la categoría o subcategoría a modificar/eliminar." },
        category: { type: "string", description: "ID o nombre de la categoría padre (para crear/mover subcategoría)." },
        name: { type: "string", description: "Nombre de la categoría o subcategoría." },
        nature: { type: "string", enum: ["need", "want", "must"], description: "Naturaleza del gasto (Necesito/Quiero/Debo)." },
        flow_type: { type: "string", enum: ["expense", "income", "both"] },
        icon: { type: "string" },
        color: { type: ["string", "null"] },
        is_hidden: { type: "boolean" },
        sort_order: { type: "number" },
        include_hidden: { type: "boolean", description: "Para list: incluir ocultas." },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_manage_tag",
    description: "Gestiona etiquetas (tags): listar, crear, renombrar/cambiar color o eliminar.",
    annotations: {
      title: "Gestionar etiquetas",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "update", "delete"] },
        id: { type: "string", description: "ID o nombre de la etiqueta (para update/delete)." },
        name: { type: "string", description: "Nombre de la etiqueta." },
        color: { type: "string", description: "Color hexadecimal (ej. '#8b5cf6')." },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_manage_template",
    description: "Gestiona plantillas rápidas de movimientos: listar, crear, modificar o eliminar.",
    annotations: {
      title: "Gestionar plantillas",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "update", "delete"] },
        id: { type: "string", description: "UUID de la plantilla (para update/delete)." },
        name: { type: "string" },
        type: { type: "string", enum: ["income", "expense", "transfer"] },
        account: { type: ["string", "null"], description: "ID o nombre de cuenta origen." },
        to_account: { type: ["string", "null"], description: "ID o nombre de cuenta destino." },
        category: { type: ["string", "null"], description: "ID o nombre de categoría." },
        subcategory: { type: ["string", "null"], description: "ID o nombre de subcategoría." },
        amount: { type: ["number", "null"] },
        description: { type: ["string", "null"] },
        merchant: { type: ["string", "null"] },
        tags: { type: "array", items: { type: "string" }, description: "IDs o nombres de etiquetas." },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },

  // ---------------------------------------------------------------------------
  // 5. PLANIFICACIÓN: PRESUPUESTOS, PAGOS PROGRAMADOS, DEUDAS, METAS, COMPRAS
  // ---------------------------------------------------------------------------
  {
    name: "finanzas_manage_budget",
    description:
      "Gestiona presupuestos periódicos (semanal, mensual o anual): listar (con gasto actual y porcentaje consumido), crear, modificar o eliminar.",
    annotations: {
      title: "Gestionar presupuestos",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "update", "delete"] },
        id: { type: "string", description: "UUID del presupuesto (para update/delete)." },
        name: { type: "string" },
        category: { type: ["string", "null"], description: "ID o nombre de categoría." },
        subcategory: { type: ["string", "null"], description: "ID o nombre de subcategoría." },
        account: { type: ["string", "null"], description: "ID o nombre de cuenta opcional." },
        amount_limit: { type: "number", description: "Límite del presupuesto (> 0)." },
        currency: { type: "string" },
        period: { type: "string", enum: ["weekly", "monthly", "yearly"] },
        alert_threshold_pct: { type: "number", description: "Porcentaje de alerta (1 a 100)." },
        is_active: { type: "boolean" },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_manage_planned_payment",
    description:
      "Gestiona pagos y cobros programados/recurrentes (alquiler, suscripciones, sueldo, servicios): listar, crear, modificar, eliminar o ejecutar (registra la transacción real y avanza la próxima fecha de vencimiento).",
    annotations: {
      title: "Gestionar pagos programados",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "update", "delete", "execute"] },
        id: { type: "string", description: "UUID del pago programado (para update/delete/execute)." },
        title: { type: "string" },
        account: { type: "string", description: "ID o nombre de cuenta origen." },
        to_account: { type: ["string", "null"], description: "ID o nombre de cuenta destino (para transferencias)." },
        category: { type: ["string", "null"], description: "ID o nombre de categoría." },
        subcategory: { type: ["string", "null"], description: "ID o nombre de subcategoría." },
        amount: { type: "number" },
        currency: { type: "string" },
        type: { type: "string", enum: ["income", "expense", "transfer"] },
        frequency: { type: "string", enum: ["once", "daily", "weekly", "biweekly", "monthly", "yearly"] },
        next_due_date: { type: "string", description: "Fecha de próximo vencimiento YYYY-MM-DD." },
        end_date: { type: ["string", "null"], description: "Fecha fin opcional YYYY-MM-DD." },
        auto_post: { type: "boolean" },
        is_active: { type: "boolean" },
        notes: { type: ["string", "null"] },
        execution_date: { type: "string", description: "Para action='execute': fecha real opcional de registro." },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_manage_debt",
    description:
      "Gestiona deudas y préstamos con terceros (dinero prestado 'lent' o pedido 'borrowed'): listar (con pagos), crear, modificar, eliminar o registrar un pago/cobro parcial o total (opcionalmente creando el movimiento en una cuenta).",
    annotations: {
      title: "Gestionar deudas y préstamos",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "update", "delete", "register_payment"] },
        id: { type: "string", description: "UUID de la deuda (para update/delete/register_payment)." },
        direction: { type: "string", enum: ["lent", "borrowed"], description: "'lent' (presté) o 'borrowed' (me prestaron)." },
        counterparty_name: { type: "string", description: "Nombre de la persona o entidad." },
        original_amount: { type: "number" },
        remaining_amount: { type: "number" },
        currency: { type: "string" },
        due_date: { type: ["string", "null"], description: "Fecha de vencimiento YYYY-MM-DD." },
        status: { type: "string", enum: ["active", "settled"] },
        notes: { type: ["string", "null"] },
        payment_amount: { type: "number", description: "Para action='register_payment': monto abonado/cobrado." },
        payment_date: { type: "string", description: "Para action='register_payment': fecha ISO o YYYY-MM-DD." },
        account: {
          type: "string",
          description: "Para action='register_payment': si se indica ID o nombre de cuenta, crea automáticamente el movimiento financiero asociado.",
        },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_manage_goal",
    description:
      "Gestiona metas de ahorro: listar, crear, modificar, eliminar o registrar un aporte (contribute) actualizando el avance de la meta.",
    annotations: {
      title: "Gestionar metas de ahorro",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "update", "delete", "contribute"] },
        id: { type: "string", description: "UUID de la meta (para update/delete/contribute)." },
        name: { type: "string" },
        target_amount: { type: "number" },
        current_amount: { type: "number" },
        currency: { type: "string" },
        target_date: { type: ["string", "null"], description: "Fecha objetivo YYYY-MM-DD." },
        linked_account: { type: ["string", "null"], description: "ID o nombre de cuenta vinculada." },
        status: { type: "string", enum: ["active", "paused", "completed"] },
        color: { type: "string" },
        icon: { type: "string" },
        contribution_amount: { type: "number", description: "Para action='contribute': monto a aportar." },
        notes: { type: ["string", "null"], description: "Nota opcional para el aporte." },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_manage_shopping_list",
    description:
      "Gestiona listas de compras y sus ítems: listar listas con sus ítems, crear/editar/eliminar listas, agregar/editar/eliminar ítems o marcar un ítem como comprado (opcionalmente creando el gasto en una cuenta).",
    annotations: {
      title: "Gestionar listas de compras",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: {
          type: "string",
          enum: [
            "list",
            "create_list",
            "update_list",
            "delete_list",
            "add_item",
            "update_item",
            "delete_item",
            "mark_purchased",
          ],
        },
        list_id: { type: "string", description: "UUID (o nombre) de la lista de compras." },
        item_id: { type: "string", description: "UUID del ítem (para update_item/delete_item/mark_purchased)." },
        name: { type: "string", description: "Nombre de la lista o del ítem." },
        description: { type: ["string", "null"], description: "Descripción de la lista." },
        is_archived: { type: "boolean" },
        include_archived: { type: "boolean", description: "Para list: incluir listas archivadas." },
        estimated_price: { type: "number", description: "Precio estimado (o real al comprar)." },
        currency: { type: "string" },
        priority: { type: "string", enum: ["low", "medium", "high"] },
        category: { type: ["string", "null"], description: "ID o nombre de categoría del ítem." },
        is_purchased: { type: "boolean" },
        notes: { type: ["string", "null"] },
        account: {
          type: "string",
          description: "Para mark_purchased: si se indica ID o nombre de cuenta, registra automáticamente el gasto.",
        },
        actual_price: {
          type: "number",
          description: "Para mark_purchased: precio real pagado (si difiere del estimado).",
        },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },

  // ---------------------------------------------------------------------------
  // 6. AUTOMATIZACIONES, TIPOS DE CAMBIO Y PERFIL
  // ---------------------------------------------------------------------------
  {
    name: "finanzas_manage_automation_rule",
    description:
      "Gestiona reglas de automatización para categorizar, etiquetar o transformar movimientos automáticamente al crearlos, importarlos o ingerirlos por IA.",
    annotations: {
      title: "Gestionar reglas de automatización",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "create", "update", "delete"] },
        id: { type: "string", description: "UUID de la regla (para update/delete)." },
        name: { type: "string" },
        priority: { type: "number", description: "Menor número = se evalúa primero." },
        is_active: { type: "boolean" },
        trigger_event: { type: "string", enum: ["on_create", "on_import", "on_ai_ingest"] },
        conditions_json: {
          type: "object",
          description: "Condiciones: text_contains, text_regex, text_equals, min_amount, max_amount, type, account_id.",
        },
        actions_json: {
          type: "object",
          description: "Acciones: set_category_id, set_subcategory_id, add_tag_ids, add_tag_names, set_type, set_to_account_id, set_status, set_merchant.",
        },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_manage_exchange_rate",
    description:
      "Gestiona tipos de cambio configurados por el usuario (ej. USD -> ARS): listar, crear/actualizar (upsert) o eliminar.",
    annotations: {
      title: "Gestionar tipos de cambio",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["list", "upsert", "delete"] },
        id: { type: "string", description: "UUID opcional para delete." },
        from_currency: { type: "string", description: "Moneda origen (ej. 'USD')." },
        to_currency: { type: "string", description: "Moneda destino (ej. 'ARS')." },
        rate: { type: "number", description: "Cotización numérica mayor a 0." },
        source: { type: "string", description: "Origen de la cotización (ej. 'manual', 'mep', 'oficial')." },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
  {
    name: "finanzas_manage_profile",
    description:
      "Consulta o actualiza la configuración del perfil del usuario (nombre, moneda base, día de inicio del ciclo financiero, zona horaria, ocultar montos, tema).",
    annotations: {
      title: "Gestionar perfil",
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    inputSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: ["get", "update"] },
        full_name: { type: ["string", "null"] },
        base_currency: { type: "string", description: "Moneda base (ej. 'ARS', 'USD')." },
        financial_cycle_start_day: { type: "number", description: "Día de inicio del ciclo financiero (1 a 28)." },
        hide_amounts: { type: "boolean" },
        timezone: { type: "string", description: "Zona horaria IANA (ej. 'America/Argentina/Buenos_Aires')." },
        theme: { type: "string", enum: ["dark", "light", "system"] },
      },
      required: ["action"],
      additionalProperties: false,
    },
  },
];
