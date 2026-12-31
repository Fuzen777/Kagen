import { AnimatedNumber } from "@fuzen/ui/react";
import { exactMoneyTooltip, fmtMoney } from "../format.ts";

interface Props {
  minor: number;
  currency: string;
  wholeUnitsOnly: boolean;
  /** Shows "+" or "−" before the amount, for what is saved or drawn. */
  signed?: boolean;
  className?: string;
}

/** A total whose changed digits roll when another period is shown, or when an entry changes it. */
export function RollingMoney({ minor, currency, wholeUnitsOnly, signed = false, className }: Props) {
  const sign = signed ? (minor > 0 ? "+" : minor < 0 ? "−" : "") : "";
  return (
    <span
      className={className}
      data-tooltip={exactMoneyTooltip(minor, currency, wholeUnitsOnly)}
    >
      <AnimatedNumber
        value={minor}
        format={(value) =>
          sign + fmtMoney(signed ? Math.abs(value) : value, currency, wholeUnitsOnly)
        }
      />
    </span>
  );
}
