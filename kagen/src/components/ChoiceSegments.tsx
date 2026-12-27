import type { LucideIcon } from "lucide-react";

export interface ChoiceSegment<Id extends string> {
  id: Id;
  label: string;
  icon?: LucideIcon;
  /** Why this choice can't be picked here. Disables it and shows as its tooltip. */
  unavailable?: string;
}

interface Props<Id extends string> {
  label: string;
  value: Id;
  options: readonly ChoiceSegment<Id>[];
  onChange: (next: Id) => void;
}

export function ChoiceSegments<Id extends string>({ label, value, options, onChange }: Props<Id>) {
  return (
    <div
      role="group"
      aria-label={label}
      className="inline-flex gap-0.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-0.5 text-xs"
    >
      {options.map(({ id, label: optionLabel, icon: Icon, unavailable }) => {
        const active = value === id;
        return (
          <span key={id} className="inline-flex" data-tooltip={unavailable}>
            <button
              type="button"
              aria-pressed={active}
              disabled={unavailable !== undefined}
              onClick={() => onChange(id)}
              className={`kg-focus inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-2.5 font-medium disabled:pointer-events-none disabled:opacity-50 ${
                active
                  ? "border border-[var(--kg-accent)] bg-[var(--kg-active)] text-[var(--kg-text-1)]"
                  : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
              }`}
            >
              {Icon && <Icon size={13} />}
              <span>{optionLabel}</span>
            </button>
          </span>
        );
      })}
    </div>
  );
}
