#!/usr/bin/env node
/**
 * CLI oficial de FinanzasPro para Google Antigravity, agentes IA y automatizaciones locales.
 * Sin dependencias externas (Node.js 18+).
 *
 * Variables de entorno requeridas (en tu sistema o en .env.local):
 *   FINANZAS_API_URL=https://tu-app.vercel.app   (o http://localhost:3000)
 *   FINANZAS_API_KEY=fp_live_...
 *
 * Ejemplos de uso:
 *   node scripts/finanzas-cli.mjs health
 *   node scripts/finanzas-cli.mjs context
 *   node scripts/finanzas-cli.mjs summary
 *   node scripts/finanzas-cli.mjs ingest "Hoy gasté 5600 en un café en Mercado Pago" --dry-run
 *   node scripts/finanzas-cli.mjs ingest "Hoy gasté 5600 en un café en Mercado Pago" --ref "chat-001"
 */

import fs from "fs";
import path from "path";

// Carga opcional de variables desde .env.local si no están definidas en el entorno del shell
function loadEnvLocal() {
  const envPath = path.join(process.cwd(), ".env.local");
  if (!fs.existsSync(envPath)) return;
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.+)\s*$/);
    if (!match) continue;
    const key = match[1];
    const val = match[2].replace(/^["']|["']$/g, "").trim();
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal();

const API_URL = (process.env.FINANZAS_API_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/+$/, "");
const API_KEY = process.env.FINANZAS_API_KEY || "";

const args = process.argv.slice(2);
const command = args[0] || "help";

function getFlag(flagName) {
  const idx = args.indexOf(flagName);
  if (idx === -1) return undefined;
  return args[idx + 1];
}

function hasFlag(flagName) {
  return args.includes(flagName);
}

async function callApi(endpoint, options = {}) {
  if (endpoint !== "/api/v1/health" && !API_KEY) {
    console.error("Error: falta definir FINANZAS_API_KEY en el entorno o en .env.local");
    process.exit(1);
  }
  const headers = {
    "Content-Type": "application/json",
    ...(API_KEY ? { Authorization: `Bearer ${API_KEY}` } : {}),
  };
  const res = await fetch(`${API_URL}${endpoint}`, { ...options, headers });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    console.error(`Error HTTP ${res.status}:`, JSON.stringify(json, null, 2));
    process.exit(1);
  }
  console.log(JSON.stringify(json, null, 2));
}

async function main() {
  if (command === "health") {
    return callApi("/api/v1/health");
  }
  if (command === "context") {
    return callApi("/api/v1/context");
  }
  if (command === "summary") {
    return callApi("/api/v1/summary");
  }
  if (command === "ingest") {
    const text = args[1];
    if (!text || text.startsWith("--")) {
      console.error('Uso: node scripts/finanzas-cli.mjs ingest "Hoy gasté 5600 en un café en Mercado Pago" [--dry-run] [--account "Mercado Pago"] [--ref "id-unico"]');
      process.exit(1);
    }
    const payload = {
      text,
      dry_run: hasFlag("--dry-run"),
      auto_apply_rules: !hasFlag("--no-rules"),
      ...(getFlag("--account") ? { default_account: getFlag("--account") } : {}),
      ...(getFlag("--ref") ? { external_ref: getFlag("--ref") } : {}),
    };
    return callApi("/api/v1/ai/ingest", {
      method: "POST",
      body: JSON.stringify(payload),
    });
  }

  console.log(`FinanzasPro CLI — Conexión desde Google Antigravity
Comandos:
  node scripts/finanzas-cli.mjs health
  node scripts/finanzas-cli.mjs context
  node scripts/finanzas-cli.mjs summary
  node scripts/finanzas-cli.mjs ingest "<texto en español>" [--dry-run] [--account "<cuenta>"] [--ref "<external_ref>"]`);
}

main().catch((err) => {
  console.error("Error ejecutando finanzas-cli:", err);
  process.exit(1);
});