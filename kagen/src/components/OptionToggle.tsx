import type { ReactNode } from "react";

interface Props {
  checked: boolean;
  onChange: (next: boolean) => void;
  /** Takes the amber of a pause or a pending payment while the option is on. */
  icon: ReactNode;
  title: string;
  description: string;
}

/** An on/off option of an entry or a template, with a line that explains it. */
export function OptionToggle({ checked, onChange, icon, title, description }: Props) {
  return (
    <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] px-3 py-2 text-xs hover:border-[var(--kg-amber-border)]">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        className="shrink-0"
      />
      <span
        className="shrink-0"
        style={{ color: checked ? "var(--kg-amber)" : "var(--kg-text-3)" }}
      >
        {icon}
      </span>
      <span className="min-w-0">
        <span className="block font-medium text-[var(--kg-text-1)]">{title}</span>
        <span className="block text-[11px] text-[var(--kg-text-3)]">{description}</span>
      </span>
    </label>
  );
}
