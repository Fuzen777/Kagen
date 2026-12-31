import { LayoutGrid, LineChart, List, PiggyBank } from "lucide-react";

export type MainTabId = "overview" | "entries" | "savings" | "insights";

/** The main views, in the title bar on a wide window and in the bottom bar on a phone or a narrow one. */
export const MAIN_TABS: readonly { id: MainTabId; label: string; icon: typeof LayoutGrid }[] = [
  { id: "overview", label: "Overview", icon: LayoutGrid },
  { id: "entries", label: "Entries", icon: List },
  { id: "savings", label: "Savings", icon: PiggyBank },
  { id: "insights", label: "Insights", icon: LineChart },
];
