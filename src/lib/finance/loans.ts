import { round2 } from "@/lib/utils/format";

export type LoanRateMode = "tna" | "tem";

export interface LoanInput {
  principal: number;
  installments: number;
  rateMode: LoanRateMode;
  rateValuePct: number; // TNA (%) si rateMode === 'tna', o TEM (%) si rateMode === 'tem'
  ivaPct: number; // IVA sobre intereses (ej. 21%)
  lifeInsurancePct: number; // Seguro de vida mensual sobre saldo de capital (%)
  adminFeeFixed: number; // Gastos administrativos fijos por cuota
  checkTaxPct: number; // Impuesto a los débitos y créditos (ej. 0.6%)
  applyCheckTaxOnDisbursement: boolean;
  applyCheckTaxOnInstallment: boolean;
}

export interface LoanInstallmentRow {
  installmentNumber: number;
  openingBalance: number;
  amortization: number;
  interest: number;
  ivaOnInterest: number;
  insurance: number;
  adminFee: number;
  checkTax: number;
  totalPayment: number;
  closingBalance: number;
}

export interface LoanSimulationSummary {
  monthlyRatePct: number;
  tnaPct: number;
  teaPct: number;
  cftAnnualPct: number;
  netDisbursed: number;
  disbursementCheckTax: number;
  firstInstallment: number;
  averageInstallment: number;
  lastInstallment: number;
  totalPrincipal: number;
  totalInterest: number;
  totalIva: number;
  totalInsuranceAndFees: number;
  totalCheckTax: number;
  totalTaxesAndCharges: number;
  totalPaid: number;
  schedule: LoanInstallmentRow[];
}

export type PrepaymentStrategy = "reduce_term" | "reduce_installment";

export interface PrepaymentInput {
  afterInstallment: number; // Número de cuota pagada tras la cual se adelanta capital
  extraPayment: number; // Monto de capital a adelantar (o >= saldo para cancelación total)
  strategy: PrepaymentStrategy;
}

export interface PrepaymentResult {
  appliedAmount: number;
  isFullPayoff: boolean;
  balanceBefore: number;
  balanceAfter: number;
  originalRemainingInstallments: number;
  newRemainingInstallments: number;
  installmentsSaved: number;
  interestSaved: number;
  ivaSaved: number;
  taxesAndFeesSaved: number;
  totalSavings: number;
  newFirstInstallment: number;
  newSchedule: LoanInstallmentRow[];
}

// Calcula la TIR mensual de un flujo de caja (flujo 0 negativo, cuotas 1..n positivas) mediante bisección robusta
function computeMonthlyIrr(cashFlows: number[]): number {
  const npv = (r: number) =>
    cashFlows.reduce((acc, cf, idx) => acc + cf / Math.pow(1 + r, idx), 0);

  if (cashFlows.length < 2 || cashFlows[0] >= 0) return 0;
  const sumPositive = cashFlows.slice(1).reduce((s, v) => s + v, 0);
  if (sumPositive <= -cashFlows[0]) return 0;

  let low = 0;
  let high = 2.0; // hasta 200% mensual
  while (npv(high) > 0 && high < 20) {
    high *= 2;
  }

  for (let i = 0; i < 80; i++) {
    const mid = (low + high) / 2;
    const val = npv(mid);
    if (Math.abs(val) < 1e-7) return mid;
    if (val > 0) low = mid;
    else high = mid;
  }
  return (low + high) / 2;
}

// Cuota pura francesa (capital + interés)
function frenchPurePayment(principal: number, r: number, n: number): number {
  if (n <= 0 || principal <= 0) return 0;
  if (r <= 0) return principal / n;
  const factor = Math.pow(1 + r, n);
  return (principal * (r * factor)) / (factor - 1);
}

// Simula un préstamo con Sistema Francés + IVA sobre intereses + seguro/cargos + impuesto al cheque
export function simulateFrenchLoan(input: LoanInput): LoanSimulationSummary {
  const principal = Math.max(0, Number(input.principal) || 0);
  const n = Math.max(1, Math.min(360, Math.floor(Number(input.installments) || 1)));
  const rateVal = Math.max(0, Number(input.rateValuePct) || 0);
  const r = input.rateMode === "tna" ? rateVal / 100 / 12 : rateVal / 100;

  const ivaRate = Math.max(0, Number(input.ivaPct) || 0) / 100;
  const insRate = Math.max(0, Number(input.lifeInsurancePct) || 0) / 100;
  const adminFee = Math.max(0, Number(input.adminFeeFixed) || 0);
  const checkRate = Math.max(0, Number(input.checkTaxPct) || 0) / 100;

  const disbursementCheckTax = input.applyCheckTaxOnDisbursement
    ? round2(principal * checkRate)
    : 0;
  const netDisbursed = round2(principal - disbursementCheckTax);

  const purePayment = frenchPurePayment(principal, r, n);
  const schedule: LoanInstallmentRow[] = [];

  let balance = principal;
  let totalInterest = 0;
  let totalIva = 0;
  let totalInsuranceAndFees = 0;
  let totalCheckTaxOnInstallments = 0;
  let totalPaid = 0;

  for (let k = 1; k <= n; k++) {
    const openingBalance = round2(balance);
    const interest = round2(balance * r);
    const amortization = k === n ? round2(balance) : round2(Math.min(balance, purePayment - interest));
    const ivaOnInterest = round2(interest * ivaRate);
    const insurance = round2(balance * insRate);
    const fee = round2(adminFee);
    const subtotal = amortization + interest + ivaOnInterest + insurance + fee;
    const checkTax = input.applyCheckTaxOnInstallment ? round2(subtotal * checkRate) : 0;
    const totalPayment = round2(subtotal + checkTax);
    const closingBalance = round2(Math.max(0, balance - amortization));

    schedule.push({
      installmentNumber: k,
      openingBalance,
      amortization,
      interest,
      ivaOnInterest,
      insurance,
      adminFee: fee,
      checkTax,
      totalPayment,
      closingBalance,
    });

    balance = closingBalance;
    totalInterest += interest;
    totalIva += ivaOnInterest;
    totalInsuranceAndFees += insurance + fee;
    totalCheckTaxOnInstallments += checkTax;
    totalPaid += totalPayment;
  }

  const totalCheckTax = round2(disbursementCheckTax + totalCheckTaxOnInstallments);
  const totalTaxesAndCharges = round2(totalIva + totalInsuranceAndFees + totalCheckTax);

  const cashFlows = [-netDisbursed, ...schedule.map((row) => row.totalPayment)];
  const irrMonthly = computeMonthlyIrr(cashFlows);
  const cftAnnualPct = round2((Math.pow(1 + irrMonthly, 12) - 1) * 100);
  const teaPct = round2((Math.pow(1 + r, 12) - 1) * 100);
  const tnaPct = round2(r * 12 * 100);

  return {
    monthlyRatePct: round2(r * 100),
    tnaPct,
    teaPct,
    cftAnnualPct,
    netDisbursed,
    disbursementCheckTax,
    firstInstallment: schedule[0]?.totalPayment || 0,
    averageInstallment: round2(totalPaid / n),
    lastInstallment: schedule[schedule.length - 1]?.totalPayment || 0,
    totalPrincipal: round2(principal),
    totalInterest: round2(totalInterest),
    totalIva: round2(totalIva),
    totalInsuranceAndFees: round2(totalInsuranceAndFees),
    totalCheckTax,
    totalTaxesAndCharges,
    totalPaid: round2(totalPaid),
    schedule,
  };
}

// Simula un adelanto de capital o cancelación anticipada luego de la cuota N
export function simulateLoanPrepayment(
  input: LoanInput,
  base: LoanSimulationSummary,
  prep: PrepaymentInput
): PrepaymentResult {
  const after = Math.max(0, Math.min(base.schedule.length - 1, Math.floor(prep.afterInstallment)));
  const balanceBefore = after === 0 ? input.principal : base.schedule[after - 1].closingBalance;
  const appliedAmount = round2(Math.min(balanceBefore, Math.max(0, Number(prep.extraPayment) || 0)));
  const balanceAfter = round2(Math.max(0, balanceBefore - appliedAmount));
  const isFullPayoff = balanceAfter <= 0.01;

  const remainingBaseRows = base.schedule.slice(after);
  const origRemInterest = remainingBaseRows.reduce((s, r) => s + r.interest, 0);
  const origRemIva = remainingBaseRows.reduce((s, r) => s + r.ivaOnInterest, 0);
  const origRemExtras = remainingBaseRows.reduce((s, r) => s + r.insurance + r.adminFee + r.checkTax, 0);

  if (isFullPayoff) {
    const totalSavings = round2(origRemInterest + origRemIva + origRemExtras);
    return {
      appliedAmount,
      isFullPayoff: true,
      balanceBefore,
      balanceAfter: 0,
      originalRemainingInstallments: remainingBaseRows.length,
      newRemainingInstallments: 0,
      installmentsSaved: remainingBaseRows.length,
      interestSaved: round2(origRemInterest),
      ivaSaved: round2(origRemIva),
      taxesAndFeesSaved: round2(origRemExtras),
      totalSavings,
      newFirstInstallment: 0,
      newSchedule: [],
    };
  }

  const r = input.rateMode === "tna" ? input.rateValuePct / 100 / 12 : input.rateValuePct / 100;
  const ivaRate = Math.max(0, input.ivaPct) / 100;
  const insRate = Math.max(0, input.lifeInsurancePct) / 100;
  const adminFee = Math.max(0, input.adminFeeFixed);
  const checkRate = Math.max(0, input.checkTaxPct) / 100;

  let newTerm = remainingBaseRows.length;
  let purePayment = frenchPurePayment(balanceAfter, r, newTerm);

  if (prep.strategy === "reduce_term") {
    // Mantiene la cuota pura original (capital + interés) y reduce la cantidad de cuotas
    const originalPure = frenchPurePayment(input.principal, r, input.installments);
    if (r > 0 && originalPure > balanceAfter * r) {
      newTerm = Math.max(1, Math.ceil(-Math.log(1 - (balanceAfter * r) / originalPure) / Math.log(1 + r)));
      purePayment = originalPure;
    } else if (r === 0 && originalPure > 0) {
      newTerm = Math.max(1, Math.ceil(balanceAfter / originalPure));
      purePayment = originalPure;
    }
  }

  const newSchedule: LoanInstallmentRow[] = [];
  let bal = balanceAfter;
  let newInterest = 0;
  let newIva = 0;
  let newExtras = 0;

  for (let i = 1; i <= newTerm && bal > 0.01; i++) {
    const openingBalance = round2(bal);
    const interest = round2(bal * r);
    const isLast = i === newTerm || bal <= purePayment - interest + 0.05;
    const amortization = isLast ? round2(bal) : round2(Math.min(bal, purePayment - interest));
    const ivaOnInterest = round2(interest * ivaRate);
    const insurance = round2(bal * insRate);
    const fee = round2(adminFee);
    const subtotal = amortization + interest + ivaOnInterest + insurance + fee;
    const checkTax = input.applyCheckTaxOnInstallment ? round2(subtotal * checkRate) : 0;
    const totalPayment = round2(subtotal + checkTax);
    const closingBalance = round2(Math.max(0, bal - amortization));

    newSchedule.push({
      installmentNumber: after + i,
      openingBalance,
      amortization,
      interest,
      ivaOnInterest,
      insurance,
      adminFee: fee,
      checkTax,
      totalPayment,
      closingBalance,
    });

    bal = closingBalance;
    newInterest += interest;
    newIva += ivaOnInterest;
    newExtras += insurance + fee + checkTax;
  }

  const interestSaved = round2(Math.max(0, origRemInterest - newInterest));
  const ivaSaved = round2(Math.max(0, origRemIva - newIva));
  const taxesAndFeesSaved = round2(Math.max(0, origRemExtras - newExtras));

  return {
    appliedAmount,
    isFullPayoff: false,
    balanceBefore,
    balanceAfter,
    originalRemainingInstallments: remainingBaseRows.length,
    newRemainingInstallments: newSchedule.length,
    installmentsSaved: Math.max(0, remainingBaseRows.length - newSchedule.length),
    interestSaved,
    ivaSaved,
    taxesAndFeesSaved,
    totalSavings: round2(interestSaved + ivaSaved + taxesAndFeesSaved),
    newFirstInstallment: newSchedule[0]?.totalPayment || 0,
    newSchedule,
  };
}
