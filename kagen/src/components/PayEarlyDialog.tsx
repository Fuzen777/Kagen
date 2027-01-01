import { useEffect, useState } from "react";
import { Button } from "@fuzen/ui/react";
import { Dialog } from "./Dialog.tsx";
import { kagenAdapter } from "../adapter.ts";
import { todayIso } from "../format.ts";
import { entryLabel } from "../notificationTargets.ts";
import { dueDateOf, earlyLabel } from "../paymentHelpers.ts";
import { shortDate } from "../periodHelpers.ts";
import type { EarlyPayment, KagenData, OccurrenceView } from "../types.ts";
import { RadioCard } from "./RadioCard.tsx";

interface Props {
  open?: boolean;
  data: KagenData;
  occ: OccurrenceView;
  onPay: (payDate: string, shiftFollowing: boolean) => Promise<void>;
  onClose: () => void;
}

/** Records a payment as made before it is due, and says where it will count. */
export function PayEarlyDialog({ open = true, data, occ, onPay, onClose }: Props) {
  const today = todayIso();
  const [payDate, setPayDate] = useState(today);
  const [shiftFollowing, setShiftFollowing] = useState(false);
  const [preview, setPreview] = useState<EarlyPayment | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const isTooLate = !payDate || payDate > today;

  useEffect(() => {
    if (isTooLate) return;
    let isCurrent = true;
    kagenAdapter.previewEarlyPayment(data, occ.entryId, dueDateOf(occ), payDate).then(
      (next) => {
        if (!isCurrent) return;
        setPreview(next);
        setError(null);
      },
      (err) => {
        if (isCurrent) setError(String(err));
      },
    );
    return () => {
      isCurrent = false;
    };
  }, [data, occ, payDate, isTooLate]);

  const message = isTooLate ? "Pick today or an earlier date." : error;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={`${earlyLabel(occ.kind)}: ${entryLabel(occ)}`}
      subtitle={`Due ${shortDate(preview?.dueDate ?? occ.dueDate ?? occ.date)}`}
      autoFocus={false}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={message !== null || !preview}
            loading={saving}
            onClick={async () => {
              setSaving(true);
              try {
                await onPay(payDate, shiftFollowing && preview?.nextDue != null);
              } catch (err) {
                setError(String(err));
                setSaving(false);
              }
            }}
          >
            {earlyLabel(occ.kind)}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-xs">
        <div className="space-y-1.5">
          <label htmlFor="pay-early-date" className="block font-medium text-[var(--kg-text-2)]">
            Date
          </label>
          <input
            id="pay-early-date"
            type="date"
            value={payDate}
            max={today}
            onChange={(event) => setPayDate(event.target.value)}
            className="h-9 w-full rounded-lg border border-[var(--kg-border)] bg-[var(--kg-control)] px-3 text-sm tabular-nums text-[var(--kg-text-1)] outline-none focus:border-[var(--kg-accent)]"
          />
          {message ? (
            <p role="alert" className="text-[var(--kg-red)]">
              {message}
            </p>
          ) : (
            preview?.changesPeriod && (
              <p role="status" className="text-[var(--kg-text-2)]">
                It will count in {shortDate(preview.countsIn.start)} –{" "}
                {shortDate(preview.countsIn.end)}, when the money moves.
              </p>
            )
          )}
        </div>
        {preview?.nextDue && preview.nextDueIfShifted && (
          <div className="space-y-2">
            <RadioCard
              name="pay-early-scope"
              title="This Payment Only"
              description={`The next one stays due on ${shortDate(preview.nextDue)}.`}
              isSelected={!shiftFollowing}
              onSelect={() => setShiftFollowing(false)}
            />
            <RadioCard
              name="pay-early-scope"
              title="Also Shift Future Payments"
              description={`The next one is due on ${shortDate(preview.nextDueIfShifted)}, and later ones on the same day of the month.`}
              isSelected={shiftFollowing}
              onSelect={() => setShiftFollowing(true)}
            />
          </div>
        )}
      </div>
    </Dialog>
  );
}
