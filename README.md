# FinanzasPro — Aplicación Web & PWA de Finanzas Personales + API para IA

Aplicación completa de finanzas personales (inspirada en las mejores funciones de *Wallet by BudgetBakers*, sin límites de cuentas ni planes pagos), construida con **Next.js (App Router) + TypeScript + Tailwind CSS + Recharts + Supabase (PostgreSQL, Auth y RLS)**, lista como **PWA instalable** en Android, iOS y escritorio, y equipada con una **API REST `/api/v1/*` segura** para conectar con asistentes de IA, bots de Telegram/WhatsApp, n8n o Make.

---

## Características principales

- **Cuentas ilimitadas e inversiones:** Banco, Billetera Virtual, Efectivo, Tarjetas de Crédito (límite, utilización, cierre, vencimiento y pago de resumen) e Inversiones con seguimiento de tenencias (CEDEARs, Acciones, ETFs, Bonos, Cripto, FCI) y P&L.
- **Dashboard completo (Dark Mode por defecto + Tema Claro):** Patrimonio neto con opción de ocultar montos, ciclo financiero personalizable, evolución de saldo en el tiempo y estructura de gastos por categoría y por naturaleza (**Necesito / Quiero / Debo**).
- **Registros avanzados:** Agrupación por día o por semana con subtotales, buscador instantáneo, filtros por cuenta/categoría/naturaleza/tipo/etiqueta/fechas, exportación CSV/JSON y **detector inteligente de transferencias propias y DEBIN** para evitar doble conteo.
- **Importador CSV y Excel (`.xlsx` / `.xls`):** Paso a paso con PapaParse y SheetJS, mapeo flexible de columnas, detección de posibles duplicados y ejecución previa de reglas automáticas.
- **Planificación y control:** Presupuestos mensuales con alertas por umbral (80%), pagos y cobros recurrentes/planificados (confirmación en 1 clic + pronóstico de saldo a 30/60/90 días), deudas (prestado / pedido con pagos parciales), metas de ahorro y listas de compras con conversión directa a gasto.
- **Motor de automatizaciones:** Reglas configurables por prioridad y evento (`on_create`, `on_import`, `on_ai_ingest`) con condiciones de texto/regex/monto/tipo/cuenta y acciones automáticas.
- **API v1 segura para IA y automatizaciones:** Autenticación con API Keys con hash SHA-256 + scopes granulares y endpoint `/api/v1/ai/ingest` para registrar gastos/ingresos/transferencias en lenguaje natural (con soporte `dry_run`, frases compuestas e idempotencia por `external_ref`).
- **Modo Demo interactivo integrado:** Si todavía no configuraste las claves de Supabase, podés probar toda la aplicación de inmediato con datos realistas persistidos localmente en el navegador.

---

## 1. Configuración paso a paso en Supabase

1. Creá un proyecto gratuito en [https://supabase.com](https://supabase.com).
2. Abrí **SQL Editor → New Query**, copiá el contenido completo de `supabase/schema.sql` y ejecutalo (**Run**).
   - Esto crea todas las tablas, índices, políticas **Row Level Security (RLS)** estrictas por `user_id`, los **triggers automáticos de consistencia de saldos** y el onboarding automático de categorías/etiquetas para cada nuevo usuario.
3. En **Authentication → Providers**, verificá que **Email** esté habilitado.
4. En **Project Settings → API**, copiá:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` key → `SUPABASE_SERVICE_ROLE_KEY` (solo servidor, **nunca** exponer en cliente)
5. Duplicá `.env.example` como `.env.local` y pegá esas tres variables:

```bash
cp .env.example .env.local
npm install
npm run dev
```

Abrí `http://localhost:3000/login` para crear tu cuenta y empezar a sincronizar en Supabase.

---

## 2. Subir a GitHub y desplegar gratis

### Subir a GitHub
```bash
git init
git add .
git commit -m "feat: FinanzasPro PWA con Supabase, automatizaciones y API IA"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/finanzas-pro.git
git push -u origin main
```

### Opción A: Vercel (recomendado para Next.js + API Routes)
1. Ingresá a [https://vercel.com](https://vercel.com) → **Add New Project** → importá tu repositorio de GitHub.
2. En **Environment Variables**, agregá:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `NEXT_PUBLIC_APP_URL` (ej. `https://finanzas-pro.vercel.app`)
3. Hacé clic en **Deploy**. En menos de 2 minutos tendrás tu app HTTPS con PWA y API `/api/v1/*` funcionando gratis.

### Opción B: Cloudflare Pages
1. Ingresá a **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**.
2. Seleccioná el preset **Next.js** (o usando `@cloudflare/next-on-pages` con compatibilidad `nodejs_compat`).
3. Cargá las mismas variables de entorno de Supabase y desplegá.

---

## 3. Instalar la PWA en tu celular y computadora

Una vez desplegada en HTTPS (Vercel / Cloudflare Pages):
- **Android (Chrome / Edge):** Abrí la URL → tocá el banner **“Instalar FinanzasPro”** o menú `⋮` → **Instalar aplicación**.
- **iOS (Safari):** Abrí la URL → tocá el botón **Compartir** (cuadrado con flecha) → **Agregar a pantalla de inicio**.
- **PC / Mac (Chrome / Edge):** Hacé clic en el ícono de instalación en la barra de direcciones.

---

## 4. Contrato rápido de la API v1 (`/api/v1/*`)

Todas las rutas (excepto `/health`) requieren header `Authorization: Bearer <API_KEY>` o `x-api-key: <API_KEY>` generada desde **IA & Reglas → Claves de API**.

| Método | Endpoint | Scope | Descripción |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/health` | Público | Verifica estado del servicio y configuración DB |
| `GET` | `/api/v1/context` | `read:context` | Devuelve cuentas activas, categorías, subcategorías, etiquetas, saldos y movimientos recientes |
| `GET` | `/api/v1/summary` | `read:summary` | Patrimonio neto, flujo de caja del ciclo y desglose por categoría y naturaleza |
| `GET` | `/api/v1/transactions` | `read:transactions` | Consulta movimientos con filtros (`from`, `to`, `account_id`, `category_id`, `type`, `search`) |
| `POST` | `/api/v1/transactions` | `write:transactions` | Crea un movimiento estructurado con reglas automáticas e idempotencia (`external_ref`) |
| `POST` | `/api/v1/ai/ingest` | `ai:ingest` | Interpreta texto en lenguaje natural, aplica reglas, soporta `dry_run: true/false` y registra auditoría |