import { NextRequest } from "next/server";
import type { AuthenticatedApiContext } from "@/lib/api/auth";
import { GET as handleV1Context } from "@/app/api/v1/context/route";
import { POST as handleV1AiIngest } from "@/app/api/v1/ai/ingest/route";
import { GET as handleV1Summary } from "@/app/api/v1/summary/route";
import { errResult, type McpToolResult } from "./resolvers";
import {
  handleCreateTransaction,
  handleDeleteTransaction,
  handleListTransactions,
  handleManageAccount,
  handleManageCategory,
  handleManageInvestment,
  handleManageTag,
  handleManageTemplate,
  handleUpdateTransaction,
} from "./handlers-core";
import {
  handleManageAutomationRule,
  handleManageBudget,
  handleManageDebt,
  handleManageExchangeRate,
  handleManageGoal,
  handleManagePlannedPayment,
  handleManageProfile,
  handleManageShoppingList,
} from "./handlers-planning";

// Invoca un Route Handler interno existente de /api/v1/* y convierte su respuesta al formato MCP
async function runV1RouteHandler(response: Response): Promise<McpToolResult> {
  const rawText = await response.text();
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = { raw_response: rawText };
  }
  return {
    content: [{ type: "text", text: JSON.stringify(parsed, null, 2) }],
    isError: !response.ok,
  };
}

// Despachador central de las 20 herramientas MCP de FinanzasPro
export async function executeMcpTool(
  ctx: AuthenticatedApiContext,
  origin: string,
  bearerToken: string,
  name: string,
  args: Record<string, unknown>
): Promise<McpToolResult> {
  const authHeaders = {
    Authorization: `Bearer ${bearerToken}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };

  try {
    switch (name) {
      case "finanzas_context": {
        const req = new NextRequest(`${origin}/api/v1/context`, {
          method: "GET",
          headers: authHeaders,
        });
        return await runV1RouteHandler(await handleV1Context(req));
      }

      case "finanzas_summary": {
        const params = new URLSearchParams();
        if (args.from) params.set("from", String(args.from));
        if (args.to) params.set("to", String(args.to));
        const qs = params.toString() ? `?${params.toString()}` : "";
        const req = new NextRequest(`${origin}/api/v1/summary${qs}`, {
          method: "GET",
          headers: authHeaders,
        });
        return await runV1RouteHandler(await handleV1Summary(req));
      }

      case "finanzas_ingest": {
        const text = typeof args.text === "string" ? args.text.trim() : "";
        if (!text) return errResult("El parámetro 'text' es obligatorio.");
        const payload = {
          text,
          dry_run: Boolean(args.dry_run),
          auto_apply_rules: args.auto_apply_rules !== false,
          ...(args.default_account ? { default_account: String(args.default_account) } : {}),
          ...(args.account_id ? { account_id: String(args.account_id) } : {}),
          ...(args.to_account_id ? { to_account_id: String(args.to_account_id) } : {}),
          ...(args.type ? { type: String(args.type) } : {}),
          ...(args.category_id ? { category_id: String(args.category_id) } : {}),
          ...(args.subcategory_id ? { subcategory_id: String(args.subcategory_id) } : {}),
          ...(args.force_account === true ? { force_account: true } : {}),
          ...(args.external_ref ? { external_ref: String(args.external_ref) } : {}),
          ...(args.date ? { date: String(args.date) } : {}),
        };
        const req = new NextRequest(`${origin}/api/v1/ai/ingest`, {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify(payload),
        });
        return await runV1RouteHandler(await handleV1AiIngest(req));
      }

      case "finanzas_list_transactions":
        return await handleListTransactions(ctx, args);
      case "finanzas_create_transaction":
        return await handleCreateTransaction(ctx, args);
      case "finanzas_update_transaction":
        return await handleUpdateTransaction(ctx, args);
      case "finanzas_delete_transaction":
        return await handleDeleteTransaction(ctx, args);

      case "finanzas_manage_account":
        return await handleManageAccount(ctx, args);
      case "finanzas_manage_investment":
        return await handleManageInvestment(ctx, args);
      case "finanzas_manage_category":
        return await handleManageCategory(ctx, args);
      case "finanzas_manage_tag":
        return await handleManageTag(ctx, args);
      case "finanzas_manage_template":
        return await handleManageTemplate(ctx, args);

      case "finanzas_manage_budget":
        return await handleManageBudget(ctx, args);
      case "finanzas_manage_planned_payment":
        return await handleManagePlannedPayment(ctx, args);
      case "finanzas_manage_debt":
        return await handleManageDebt(ctx, args);
      case "finanzas_manage_goal":
        return await handleManageGoal(ctx, args);
      case "finanzas_manage_shopping_list":
        return await handleManageShoppingList(ctx, args);

      case "finanzas_manage_automation_rule":
        return await handleManageAutomationRule(ctx, args);
      case "finanzas_manage_exchange_rate":
        return await handleManageExchangeRate(ctx, args);
      case "finanzas_manage_profile":
        return await handleManageProfile(ctx, args);

      default:
        return errResult(`Herramienta MCP desconocida: '${name}'.`);
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return errResult(`Error ejecutando '${name}': ${message}`);
  }
}
