export interface MathEvalResult {
  isExpression: boolean;
  ok: boolean;
  value: number | null;
  minor: number | null;
  error?: string;
}

/**
 * Safely evaluates basic arithmetic expressions (`+`, `-`, `*`, `/`, `( )`) without `eval`.
 * Also accepts `×`, `÷`, Unicode minus `−`, and comma decimal separators.
 */
export function evaluateAmountExpression(
  raw: string,
  opts?: { wholeUnitsOnly?: boolean },
): MathEvalResult {
  const normalized = raw
    .replace(/\s+/g, "")
    .replace(/,/g, ".")
    .replace(/×/g, "*")
    .replace(/÷/g, "/")
    .replace(/−/g, "-");

  if (!normalized) {
    return { isExpression: false, ok: false, value: null, minor: null };
  }

  const isExpression = /[()*/]/.test(normalized) || /[+-]/.test(normalized.slice(1));
  let pos = 0;

  const parseExpr = (): number => {
    let left = parseTerm();
    while (pos < normalized.length && (normalized[pos] === "+" || normalized[pos] === "-")) {
      const op = normalized[pos++];
      const right = parseTerm();
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number => {
    let left = parseFactor();
    while (pos < normalized.length && (normalized[pos] === "*" || normalized[pos] === "/")) {
      const op = normalized[pos++];
      const right = parseFactor();
      if (op === "/" && right === 0) {
        throw new Error("Division by zero");
      }
      left = op === "*" ? left * right : left / right;
    }
    return left;
  };

  const parseFactor = (): number => {
    if (normalized[pos] === "+") {
      pos++;
      return parseFactor();
    }
    if (normalized[pos] === "-") {
      pos++;
      return -parseFactor();
    }
    if (normalized[pos] === "(") {
      pos++;
      const inner = parseExpr();
      if (normalized[pos] !== ")") {
        throw new Error("Unclosed parenthesis");
      }
      pos++;
      return inner;
    }
    const start = pos;
    let seenDot = false;
    while (pos < normalized.length) {
      const ch = normalized[pos];
      if (ch >= "0" && ch <= "9") {
        pos++;
      } else if (ch === "." && !seenDot) {
        seenDot = true;
        pos++;
      } else {
        break;
      }
    }
    if (pos === start || normalized.slice(start, pos) === ".") {
      throw new Error("Invalid number");
    }
    return Number(normalized.slice(start, pos));
  };

  try {
    const value = parseExpr();
    if (pos !== normalized.length || !Number.isFinite(value)) {
      return { isExpression, ok: false, value: null, minor: null, error: "Invalid expression" };
    }
    const rawMinor = opts?.wholeUnitsOnly ? Math.round(value) * 100 : Math.round(value * 100);
    const minor = rawMinor === 0 ? 0 : rawMinor;
    return { isExpression, ok: true, value, minor };
  } catch (err) {
    const error = err instanceof Error ? err.message : "Invalid expression";
    return { isExpression, ok: false, value: null, minor: null, error };
  }
}

export function formatEvaluatedAmount(
  minor: number,
  raw: string,
  wholeUnitsOnly = false,
): string {
  if (wholeUnitsOnly) {
    const whole = Math.round(minor / 100);
    return whole === 0 ? "0" : String(whole);
  }
  const hasSep = raw.includes(".") || raw.includes(",");
  if (minor % 100 === 0 && !hasSep) {
    const whole = minor / 100;
    return whole === 0 ? "0" : String(whole);
  }
  const sep = raw.includes(",") && !raw.includes(".") ? "," : ".";
  return (minor / 100).toFixed(2).replace(".", sep);
}
