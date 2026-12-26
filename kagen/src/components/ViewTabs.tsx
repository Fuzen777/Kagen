import { useLayoutEffect, useRef } from "react";
import { LayoutGrid, LineChart, List, PiggyBank } from "lucide-react";

export type MainTabId = "overview" | "entries" | "savings" | "insights";

interface Props {
  current: string;
  onSelect: (id: MainTabId) => void;
  entryCount?: number;
  savingsAlert?: boolean;
}

const MAIN_TABS: readonly { id: MainTabId; label: string; icon: typeof LayoutGrid }[] = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "entries", label: "Entries", icon: List },
  { id: "savings", label: "Savings", icon: PiggyBank },
  { id: "insights", label: "Insights", icon: LineChart },
];

const UNDERLINE_INSET = 10;
const UNDERLINE_WIDTH = 100;

export function ViewTabs({ current, onSelect, entryCount, savingsAlert = false }: Props) {
  const navRef = useRef<HTMLElement | null>(null);
  const lineRef = useRef<HTMLSpanElement | null>(null);
  const placedForRef = useRef<string | null>(null);
  const placedTransformRef = useRef("");

  useLayoutEffect(() => {
    const nav = navRef.current;
    const line = lineRef.current;
    if (!nav || !line) return;

    const place = () => {
      const tab = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!tab) {
        line.style.visibility = "hidden";
        placedForRef.current = null;
        placedTransformRef.current = "";
        return;
      }
      const scaleX = Math.max(0.05, (tab.offsetWidth - 2 * UNDERLINE_INSET) / UNDERLINE_WIDTH);
      const transform = `translateX(${tab.offsetLeft + UNDERLINE_INSET}px) scaleX(${scaleX})`;
      if (placedTransformRef.current === transform) return;
      const shouldGlide = placedForRef.current !== null && placedForRef.current !== current;
      placedForRef.current = current;
      placedTransformRef.current = transform;
      line.style.transition = shouldGlide ? "" : "none";
      line.style.transform = transform;
      line.style.visibility = "visible";
    };

    place();
    const observer = new ResizeObserver(place);
    for (const child of nav.children) {
      observer.observe(child);
    }
    return () => observer.disconnect();
  }, [current, entryCount, savingsAlert]);

  return (
    <nav
      ref={navRef}
      aria-label="Main Views"
      className="relative flex h-full min-w-0 items-center gap-1 pl-2"
    >
      {MAIN_TABS.map((tab) => {
        const Icon = tab.icon;
        const active = current === tab.id;
        return (
          <button
            key={tab.id}
            type="button"
            aria-current={active ? "page" : undefined}
            data-tooltip={tab.label}
            onClick={() => onSelect(tab.id)}
            className={`kg-focus flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors ${
              active
                ? "text-[var(--kg-text-1)]"
                : "text-[var(--kg-text-2)] hover:bg-[var(--kg-control)] hover:text-[var(--kg-text-1)]"
            }`}
          >
            <Icon size={15} className="shrink-0" />
            <span className="hidden sm:inline">{tab.label}</span>
            {tab.id === "entries" && entryCount !== undefined && entryCount > 0 && (
              <span className="rounded-full bg-[var(--kg-control)] px-1.5 py-0.5 text-[10px] font-medium tabular-nums text-[var(--kg-text-2)]">
                {entryCount}
              </span>
            )}
            {tab.id === "savings" && savingsAlert && (
              <span
                aria-label="Savings pool goes negative"
                className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--kg-red)]"
              />
            )}
          </button>
        );
      })}
      <span
        ref={lineRef}
        aria-hidden="true"
        style={{ visibility: "hidden", width: UNDERLINE_WIDTH }}
        className="pointer-events-none absolute bottom-0 left-0 h-0.5 origin-left rounded-full bg-[var(--kg-accent)] transition-transform duration-200 ease-out motion-reduce:transition-none"
      />
    </nav>
  );
}
