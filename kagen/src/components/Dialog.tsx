import { useState } from "react";
import { ConfirmDialog, Modal, type ModalProps } from "@fuzen/ui/react";
import { PHONE_LAYOUT_BELOW } from "../mobileLayout.ts";

interface Props extends Omit<ModalProps, "manageTooltips"> {
  /** Something in it would be lost. Closing it any other way than with its own Cancel button asks first. */
  hasChanges?: boolean;
}

/** Every dialog in Kagen. On a phone or in a narrow window, it slides up from the bottom. */
export function Dialog({ hasChanges = false, open, onClose, children, ...rest }: Props) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <Modal
        {...rest}
        open={open}
        // Swiping it down ends up here too, and springs back while the question is open.
        onClose={() => (hasChanges ? setAsking(true) : onClose())}
        sheetBelow={PHONE_LAYOUT_BELOW}
        manageTooltips={false}
      >
        {children}
      </Modal>
      <ConfirmDialog
        open={open && asking}
        onClose={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false);
          onClose();
        }}
        title="Discard Changes?"
        message="What you changed here will be lost."
        cancelLabel="Keep Editing"
        confirmLabel="Discard Changes"
        sheetBelow={PHONE_LAYOUT_BELOW}
        danger
      />
    </>
  );
}
