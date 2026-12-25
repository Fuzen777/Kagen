export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function fmtMoney(minor: number, currency = "EUR"): string {
  const value = minor / 100;
  try {
    return new Intl.NumberFormat("en-IE", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    const sign = value < 0 ? "-" : "";
    return `${sign}${currency} ${Math.abs(value).toFixed(2)}`;
  }
}

export function minorToInput(minor: number): string {
  return (minor / 100).toFixed(2);
}

export function inputToMinor(raw: string): number {
  const normalized = raw.replace(",", ".").trim();
  if (!normalized) return 0;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return 0;
  return Math.round(parsed * 100);
}

export interface BalanceTone {
  label: string;
  textClass: string;
  bgColor: string;
  color: string;
}

export function balanceTone(minor: number, overdraftLimitMinor: number): BalanceTone {
  if (minor >= 0) {
    return {
      label: "Healthy",
      textClass: "text-[var(--kg-green)]",
      bgColor: "rgba(5, 223, 114, 0.14)",
      color: "var(--kg-green)",
    };
  }
  if (minor >= overdraftLimitMinor) {
    return {
      label: "Allowed Overdraft",
      textClass: "text-[var(--kg-amber)]",
      bgColor: "rgba(255, 185, 0, 0.14)",
      color: "var(--kg-amber)",
    };
  }
  return {
    label: "Over Limit",
    textClass: "text-[var(--kg-red)]",
    bgColor: "rgba(255, 100, 103, 0.16)",
    color: "var(--kg-red)",
  };
}
