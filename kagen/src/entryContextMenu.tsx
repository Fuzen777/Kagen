import type { ReactContextMenuEntry } from "@fuzen/ui/react";
import {
  ArrowLeftRight,
  ArrowRight,
  Ban,
  Bell,
  BookmarkPlus,
  Calendar,
  CalendarArrowDown,
  CalendarArrowUp,
  CalendarCheck,
  CircleCheck,
  CircleStop,
  Copy,
  PauseCircle,
  Pencil,
  PlayCircle,
  Repeat,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { todayIso } from "./format.ts";
import { canResume } from "./pauseHelpers.ts";
import { canPayEarly, canPayLate, confirmLabel, earlyLabel, lateLabel } from "./paymentHelpers.ts";
import { isTransferKind } from "./savingsHelpers.ts";
import type { OccurrenceView } from "./types.ts";

export interface EntryContextMenuHandlers {
  onEdit: (occ: OccurrenceView) => void;
  onEditThisPeriod: (occ: OccurrenceView) => void;
  onEditForward: (occ: OccurrenceView) => void;
  onEditCancelReminder: (occ: OccurrenceView) => void;
  onDuplicate: (occ: OccurrenceView) => void;
  onSaveAsTemplate: (occ: OccurrenceView) => void;
  onToggleSkip: (occ: OccurrenceView, skipped: boolean) => void;
  onPayEarly: (occ: OccurrenceView) => void;
  onPayLate: (occ: OccurrenceView) => void;
  onConfirmToday: (occ: OccurrenceView) => void;
  onConfirmOnDate: (occ: OccurrenceView) => void;
  /** Whether the rule can be stopped, or was and can go on. */
  planState: (occ: OccurrenceView) => "renewing" | "stopped" | "over";
  onChangePlan: (occ: OccurrenceView) => void;
  onStop: (occ: OccurrenceView) => void;
  onKeepRenewing: (occ: OccurrenceView) => void;
  onPause: (occ: OccurrenceView) => void;
  /** Leaves this payment out and moves the remaining instalments back. */
  onPausePeriod: (occ: OccurrenceView) => void;
  onResume: (occ: OccurrenceView) => void;
  onResetOverride: (occ: OccurrenceView) => void;
  onDelete: (occ: OccurrenceView) => void;
}

/**
 * Builds the shared Kagen entry right-click menu (Menu Style A — Comfortable).
 */
export function buildEntryContextMenu(
  occ: OccurrenceView,
  handlers: EntryContextMenuHandlers,
): ReactContextMenuEntry[] {
  const isRecurring = occ.schedule === "recurring" || occ.schedule === "instalment";
  const resumable = canResume(occ, todayIso());
  const payment: ReactContextMenuEntry[] = [];
  if (occ.confirmation) {
    payment.push(
      {
        id: "confirm-today",
        label: `${confirmLabel(occ.kind)} Today`,
        icon: <CircleCheck size={15} />,
        onSelect: () => handlers.onConfirmToday(occ),
      },
      {
        id: "confirm-on-date",
        label: "Confirm on Date…",
        icon: <CalendarCheck size={15} />,
        onSelect: () => handlers.onConfirmOnDate(occ),
      },
    );
  }
  if (canPayEarly(occ, todayIso())) {
    payment.push({
      id: "pay-early",
      label: `${earlyLabel(occ.kind)}…`,
      icon: <CalendarArrowDown size={15} />,
      onSelect: () => handlers.onPayEarly(occ),
    });
  }
  if (canPayLate(occ)) {
    payment.push({
      id: "pay-late",
      label: `${lateLabel(occ.kind)}…`,
      icon: <CalendarArrowUp size={15} />,
      onSelect: () => handlers.onPayLate(occ),
    });
  }

  if (!isRecurring) {
    return [
      {
        id: "edit",
        label: "Edit Entry…",
        icon: <Pencil size={15} />,
        onSelect: () => handlers.onEdit(occ),
      },
      ...payment,
      {
        id: "pause-toggle",
        label: occ.paused ? "Unpause Entry" : "Pause Entry",
        icon: occ.paused ? <PlayCircle size={15} /> : <PauseCircle size={15} />,
        onSelect: () => (occ.paused ? handlers.onResume(occ) : handlers.onPause(occ)),
      },
      {
        id: "duplicate",
        label: "Duplicate & Edit…",
        icon: <Copy size={15} />,
        onSelect: () => handlers.onDuplicate(occ),
      },
      {
        id: "save-template",
        label: "Save as Template…",
        icon: <BookmarkPlus size={15} />,
        onSelect: () => handlers.onSaveAsTemplate(occ),
      },
      { type: "separator", id: "sep-del" },
      {
        id: "delete",
        label: "Delete Entry…",
        icon: <Trash2 size={15} />,
        danger: true,
        onSelect: () => handlers.onDelete(occ),
      },
    ];
  }

  const plan: ReactContextMenuEntry[] = [];
  if (occ.schedule === "recurring") {
    const state = handlers.planState(occ);
    if (state === "renewing" && occ.kind === "expense") {
      plan.push({
        id: "change-plan",
        label: "Change Plan…",
        icon: <ArrowLeftRight size={15} />,
        onSelect: () => handlers.onChangePlan(occ),
      });
    }
    if (state === "renewing") {
      plan.push({
        id: "stop",
        label: "Stop…",
        icon: <CircleStop size={15} />,
        onSelect: () => handlers.onStop(occ),
      });
    } else if (state === "stopped") {
      plan.push({
        id: "keep-renewing",
        label: "Keep Renewing",
        icon: <Repeat size={15} />,
        onSelect: () => handlers.onKeepRenewing(occ),
      });
    }
  }

  const items: ReactContextMenuEntry[] = [
    { type: "heading", id: "head-period", label: "This Period" },
    ...payment,
    {
      id: "skip",
      label: occ.skipped ? "Unskip This Period" : "Skip This Period",
      icon: occ.skipped ? <RotateCcw size={15} /> : <Ban size={15} />,
      onSelect: () => handlers.onToggleSkip(occ, !occ.skipped),
    },
    ...(occ.schedule === "instalment" && !occ.paused && !occ.dueDate
      ? [
          {
            id: "pause-period",
            label: "Pause This Period",
            icon: <PauseCircle size={15} />,
            onSelect: () => handlers.onPausePeriod(occ),
          } satisfies ReactContextMenuEntry,
        ]
      : []),
    {
      id: "edit-period",
      label: "Edit This Period Only…",
      icon: <Calendar size={15} />,
      onSelect: () => handlers.onEditThisPeriod(occ),
    },
  ];

  if (occ.overridden) {
    items.push({
      id: "reset-override",
      label: "Reset Period Override",
      icon: <RotateCcw size={15} />,
      onSelect: () => handlers.onResetOverride(occ),
    });
  }

  items.push(
    { type: "separator", id: "sep-rule" },
    { type: "heading", id: "head-rule", label: "Rule" },
    {
      id: "edit-forward",
      label: "Edit From This Period Onward…",
      icon: <ArrowRight size={15} />,
      onSelect: () => handlers.onEditForward(occ),
    },
    ...plan,
    {
      id: "pause-rule",
      label: resumable ? "Resume Now" : "Pause Rule…",
      icon: resumable ? <PlayCircle size={15} /> : <PauseCircle size={15} />,
      onSelect: () => (resumable ? handlers.onResume(occ) : handlers.onPause(occ)),
    },
    ...(occ.schedule === "recurring" && !isTransferKind(occ.kind)
      ? [
          {
            id: "cancel-reminder",
            label: occ.hasCancelReminder
              ? "Edit Cancel Reminder…"
              : "Set Cancel Reminder…",
            icon: <Bell size={15} />,
            onSelect: () => handlers.onEditCancelReminder(occ),
          } satisfies ReactContextMenuEntry,
        ]
      : []),
    {
      id: "edit",
      label: "Edit Entry…",
      icon: <Pencil size={15} />,
      onSelect: () => handlers.onEdit(occ),
    },
    {
      id: "duplicate",
      label: "Duplicate & Edit…",
      icon: <Copy size={15} />,
      onSelect: () => handlers.onDuplicate(occ),
    },
    {
      id: "save-template",
      label: "Save as Template…",
      icon: <BookmarkPlus size={15} />,
      onSelect: () => handlers.onSaveAsTemplate(occ),
    },
    { type: "separator", id: "sep-del" },
    {
      id: "delete",
      label: "Delete Rule…",
      icon: <Trash2 size={15} />,
      danger: true,
      onSelect: () => handlers.onDelete(occ),
    },
  );

  return items;
}
