export interface ChapterItem {
  id: string;
  label: string;
  count?: number;
}

interface Props {
  viewLabel: string;
  chapters: readonly ChapterItem[];
  activeId: string | null;
  onSelect: (chapterId: string) => void;
  /** When true, avoids a nested scroll trap inside a short scrollable sidebar. */
  expandInline?: boolean;
}

export function ChapterSidebar({
  viewLabel,
  chapters,
  activeId,
  onSelect,
  expandInline = false,
}: Props) {
  if (chapters.length === 0) return null;

  return (
    <nav
      aria-label={`${viewLabel} Sections`}
      className={`flex flex-col gap-1 px-2 pb-3 ${
        expandInline ? "shrink-0" : "kg-scroll min-h-0 flex-1 overflow-y-auto"
      }`}
    >
      <h2 className="truncate px-3 pt-1 pb-0.5 text-xs font-semibold text-[var(--kg-text-2)]">
        {viewLabel}
      </h2>
      <ul className="flex flex-col gap-0.5">
        {chapters.map((chapter) => {
          const active = chapter.id === activeId;
          return (
            <li key={chapter.id}>
              <button
                type="button"
                aria-current={active ? "location" : undefined}
                data-tooltip={chapter.label}
                onClick={() => onSelect(chapter.id)}
                className={`kg-focus flex h-7 w-full cursor-pointer items-center gap-2 rounded-md px-3 text-left text-xs transition-colors ${
                  active
                    ? "bg-[var(--kg-control)] font-medium text-[var(--kg-text-1)]"
                    : "text-[var(--kg-text-3)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
                }`}
              >
                <span className="min-w-0 flex-1 truncate">{chapter.label}</span>
                {chapter.count !== undefined && (
                  <span className="shrink-0 text-[11px] font-normal tabular-nums text-[var(--kg-text-3)]">
                    {chapter.count}
                  </span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
