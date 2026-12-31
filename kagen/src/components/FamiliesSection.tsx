import { useState } from "react";
import { ColorPickerPopover, ConfirmDialog, useContextMenu } from "@fuzen/ui/react";
import { ChevronDown, Plus, RotateCcw, Trash2 } from "lucide-react";
import { UNSORTED_FAMILY, countInFamily } from "../families.ts";
import {
  CATEGORY_COLOR_PRESETS,
  DEFAULT_NEUTRAL_CATEGORY_COLOR,
  normalizeCategoryColorForTheme,
} from "../icons.tsx";
import { PHONE_LAYOUT_BELOW } from "../mobileLayout.ts";
import type { Category, CategoryFamily } from "../types.ts";

const NEW_FAMILY_COLOR = "#149e90";

function FamilyDot({ color, size = 12 }: { color: string; size?: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-block shrink-0 rounded-full"
      style={{ width: size, height: size, backgroundColor: normalizeCategoryColorForTheme(color) }}
    />
  );
}

interface FamilyButtonProps {
  family: CategoryFamily | undefined;
  families: readonly CategoryFamily[];
  onPick: (family: CategoryFamily) => void;
  ariaLabel: string;
  className?: string;
}

/** Shows a category's family and opens a menu to move it to another one. */
export function FamilyButton({ family, families, onPick, ariaLabel, className = "h-8" }: FamilyButtonProps) {
  const { openContextMenu } = useContextMenu();
  return (
    <button
      type="button"
      data-tooltip="Change Family"
      aria-label={ariaLabel}
      aria-haspopup="menu"
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        openContextMenu(
          { x: box.left, y: box.bottom + 4 },
          families.map((item) => ({
            id: item.id,
            label: item.name,
            icon: <FamilyDot color={item.color} />,
            checked: item.id === family?.id,
            onSelect: () => onPick(item),
          })),
          { ariaLabel: "Families" },
        );
      }}
      className={`kg-focus inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-2 text-xs text-[var(--kg-text-2)] sm:w-28 hover:border-[var(--kg-accent)] hover:text-[var(--kg-text-1)] ${className}`}
    >
      <FamilyDot color={family?.color ?? DEFAULT_NEUTRAL_CATEGORY_COLOR} />
      <span className="hidden min-w-0 flex-1 truncate text-left sm:inline">{family?.name}</span>
      <ChevronDown size={12} className="shrink-0 text-[var(--kg-text-3)]" />
    </button>
  );
}

interface Props {
  families: readonly CategoryFamily[];
  categories: readonly Category[];
  onUpsert: (family: CategoryFamily) => Promise<void>;
  onDelete: (family: CategoryFamily) => Promise<void>;
  onReset: () => Promise<void>;
}

/** The families themselves: their name, their color, and how many categories each one holds. */
export function FamiliesSection({ families, categories, onUpsert, onDelete, onReset }: Props) {
  const [newName, setNewName] = useState("");
  const [newColor, setNewColor] = useState(NEW_FAMILY_COLOR);
  const [picker, setPicker] = useState<{ target: string; anchor: HTMLElement } | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{ id: string; draft: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const picked = picker && families.find((family) => family.id === picker.target);
  const colorOf = (target: string, saved: string) =>
    picker?.target === target && preview !== null ? preview : saved;
  const togglePicker = (target: string, anchor: HTMLElement) => {
    setPreview(null);
    setPicker((open) => (open?.target === target ? null : { target, anchor }));
  };

  const add = () => {
    if (!newName.trim()) return;
    void onUpsert({ id: "", name: newName, color: newColor, sortOrder: 0, updatedAt: 0 });
    setNewName("");
    setNewColor(NEW_FAMILY_COLOR);
  };
  const saveName = (family: CategoryFamily) => {
    if (renaming?.id !== family.id) return;
    const name = renaming.draft.trim();
    setRenaming(null);
    if (name && name !== family.name) void onUpsert({ ...family, name });
  };

  const colorButton = (target: string, saved: string, label: string) => (
    <button
      type="button"
      data-tooltip="Change Color"
      aria-label={label}
      aria-expanded={picker?.target === target}
      onClick={(event) => togglePicker(target, event.currentTarget)}
      className="kg-focus flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] hover:border-[var(--kg-accent)]"
    >
      <FamilyDot color={colorOf(target, saved)} size={14} />
    </button>
  );

  return (
    <div className="space-y-2 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-page)] p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-medium text-[var(--kg-text-1)]">Families</h3>
        <button
          type="button"
          onClick={() => setConfirmReset(true)}
          className="kg-focus inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
        >
          <RotateCcw size={12} />
          <span>Reset to Default…</span>
        </button>
      </div>

      <ul className="divide-y divide-[var(--kg-border-soft)]">
        {families.map((family) => {
          const count = countInFamily(family.id, categories, families);
          return (
            <li key={family.id} className="flex items-center gap-2 py-1.5">
              {colorButton(family.id, family.color, `Change Color of ${family.name}`)}
              {renaming?.id === family.id ? (
                <input
                  type="text"
                  autoFocus
                  aria-label={`Rename ${family.name}`}
                  value={renaming.draft}
                  onChange={(event) => setRenaming({ id: family.id, draft: event.target.value })}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      saveName(family);
                    } else if (event.key === "Escape") {
                      event.preventDefault();
                      setRenaming(null);
                    }
                  }}
                  onBlur={() => saveName(family)}
                  className="h-8 min-w-0 flex-1 rounded-md border border-[var(--kg-accent)] bg-[var(--kg-control)] px-2 text-[var(--kg-text-1)] outline-none"
                />
              ) : (
                <button
                  type="button"
                  data-tooltip="Click to Rename"
                  onClick={() => {
                    setConfirmDeleteId(null);
                    setRenaming({ id: family.id, draft: family.name });
                  }}
                  className="kg-focus min-w-0 flex-1 cursor-pointer truncate rounded px-1.5 py-1 text-left font-medium text-[var(--kg-text-1)] hover:bg-[var(--kg-control)]"
                >
                  {family.name}
                </button>
              )}
              {confirmDeleteId === family.id ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmDeleteId(null);
                      void onDelete(family);
                    }}
                    className="kg-focus h-8 shrink-0 cursor-pointer rounded-md bg-[var(--kg-red-soft)] px-2.5 font-medium text-[var(--kg-red)] hover:bg-[var(--kg-red-hover)]"
                  >
                    {count > 0 ? `Move ${count} & Delete` : "Delete"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="kg-focus h-8 shrink-0 cursor-pointer rounded-md px-2 text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                  >
                    Keep
                  </button>
                </>
              ) : (
                <>
                  <span className="shrink-0 tabular-nums text-[var(--kg-text-3)]">
                    {count} {count === 1 ? "category" : "categories"}
                  </span>
                  {family.id === UNSORTED_FAMILY ? (
                    <span className="w-8 shrink-0" />
                  ) : (
                    <button
                      type="button"
                      data-tooltip="Delete Family"
                      aria-label={`Delete Family ${family.name}`}
                      onClick={() => {
                        setRenaming(null);
                        setConfirmDeleteId(family.id);
                      }}
                      className="kg-focus flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded text-[var(--kg-text-3)] hover:bg-[var(--kg-red-soft)] hover:text-[var(--kg-red)]"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>

      <div className="flex items-center gap-2">
        {colorButton("new", newColor, "Choose Family Color")}
        <input
          type="text"
          value={newName}
          onChange={(event) => setNewName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
          placeholder="New Family Name…"
          aria-label="New Family Name"
          className="h-8 min-w-0 flex-1 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-[var(--kg-text-1)] placeholder-[var(--kg-text-3)] outline-none focus:border-[var(--kg-accent)]"
        />
        <button
          type="button"
          onClick={add}
          className="kg-focus inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 font-medium text-[var(--kg-text-1)] hover:border-[var(--kg-accent)]"
        >
          <Plus size={13} />
          <span>Add Family</span>
        </button>
      </div>

      {picker && (picker.target === "new" || picked) && (
        <ColorPickerPopover
          anchor={picker.anchor}
          value={picked ? picked.color : newColor}
          presets={CATEGORY_COLOR_PRESETS}
          onPreview={setPreview}
          onCommit={(hex) => {
            setPreview(null);
            if (picked) void onUpsert({ ...picked, color: hex });
            else setNewColor(hex);
          }}
          onClose={() => {
            setPreview(null);
            setPicker(null);
          }}
        />
      )}

      <ConfirmDialog
        sheetBelow={PHONE_LAYOUT_BELOW}
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        onConfirm={async () => {
          await onReset();
          setConfirmReset(false);
        }}
        title="Reset Families?"
        message="Families go back to Money In, Essentials, Lifestyle and Unsorted, with their first names and colors. Families you added are deleted, and each category returns to its default one. Your entries and each category's own color stay as they are."
        confirmLabel="Reset Families"
        danger
      />
    </div>
  );
}
