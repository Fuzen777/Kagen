import { useId, type ReactNode } from "react";

interface Props {
  name: string;
  title: string;
  description: ReactNode;
  isSelected: boolean;
  onSelect: () => void;
  /** Controls that belong to this choice. Using them selects it. */
  children?: ReactNode;
}

/** One choice of a few that each need a line of explanation. */
export function RadioCard({ name, title, description, isSelected, onSelect, children }: Props) {
  const id = useId();
  return (
    <div
      onClick={onSelect}
      className={`flex cursor-pointer items-start gap-2.5 rounded-lg border px-3 py-2.5 text-xs ${
        isSelected
          ? "border-[var(--kg-sig-fill)] bg-[var(--kg-sig-soft)]"
          : "border-[var(--kg-border)] hover:bg-[var(--kg-control)]"
      }`}
    >
      <input
        type="radio"
        name={name}
        id={id}
        checked={isSelected}
        onChange={onSelect}
        className="mt-0.5 accent-[var(--kg-sig-fill)]"
      />
      <div className="min-w-0 flex-1 space-y-2">
        <label htmlFor={id} className="block cursor-pointer">
          <span className="block font-medium text-[var(--kg-text-1)]">{title}</span>
          <span className="block text-[var(--kg-text-2)]">{description}</span>
        </label>
        {children}
      </div>
    </div>
  );
}
