import { NumberStepper, SegmentedControl } from "@fuzen/ui/react";
import { endingText, type Ends, type ResolvedEnds } from "../planHelpers.ts";

interface Props {
  value: Ends;
  onChange: (next: Ends) => void;
  resolved: ResolvedEnds;
}

/** When a rule ends: never, after a number of payments, or on a date. It always names the last payment. */
export function EndsField({ value, onChange, resolved }: Props) {
  const count = Math.max(1, Math.floor(Number(value.count)) || 1);
  return (
    <div className="space-y-1.5">
      <span className="block text-[var(--kg-text-2)]">Ends</span>
      <SegmentedControl
        ariaLabel="Ends"
        fullWidth
        options={[
          { value: "never", label: "Never" },
          { value: "after", label: "After" },
          { value: "on_date", label: "On a Date" },
        ]}
        value={value.mode}
        onChange={(mode) => onChange({ ...value, mode })}
      />
      {value.mode === "after" && (
        <div className="flex items-center gap-2 text-[var(--kg-text-2)]">
          <NumberStepper
            value={count}
            min={1}
            max={120}
            ariaLabel="Number of Payments"
            onChange={(next) => onChange({ ...value, count: String(next) })}
          />
          <span>{count === 1 ? "payment" : "payments"}</span>
        </div>
      )}
      {value.mode === "on_date" && (
        <input
          type="date"
          aria-label="End Date"
          value={value.date}
          onChange={(event) => onChange({ ...value, date: event.target.value })}
          className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2.5 text-sm tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
        />
      )}
      {resolved.ending && (
        <p
          role="status"
          className="flex items-center gap-2 rounded-lg border border-[var(--kg-border)] px-2.5 py-1.5 tabular-nums text-[var(--kg-text-1)]"
        >
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--kg-green)]" />
          {endingText(resolved.ending)}
        </p>
      )}
      {resolved.error && value.mode !== "never" && (
        <p className="text-[var(--kg-text-3)]">{resolved.error}</p>
      )}
    </div>
  );
}
