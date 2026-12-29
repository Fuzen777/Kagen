import { useState } from "react";
import {
  BackdropPicker,
  setBackdropStrength,
  type Backdrop,
  type BackdropSupport,
} from "@fuzen/ui/tauri/react";
import { readBackdropStrength, saveBackdropStrength } from "../backdrop.ts";

interface Props {
  value: Backdrop;
  support: BackdropSupport;
  onChange: (next: Backdrop) => void;
}

export function WindowTransparencyRow({ value, support, onChange }: Props) {
  const [strength, setStrength] = useState(readBackdropStrength);
  return (
    <div className="kg-transparency-row flex flex-wrap items-center justify-between gap-2 border-t border-[var(--kg-border-soft)] pt-3">
      <div>
        <h3 className="text-xs font-medium text-[var(--kg-text-1)]">Window Transparency</h3>
        <p className="text-xs text-[var(--kg-text-3)]">
          Mica tints the window with your wallpaper. Acrylic blurs what is behind it.
        </p>
      </div>
      <BackdropPicker
        backdrop={value}
        strength={strength}
        support={support}
        onChange={(next) => {
          if (next.strength !== strength) {
            setStrength(next.strength);
            saveBackdropStrength(next.strength);
            setBackdropStrength(next.strength);
          }
          if (next.backdrop !== value) onChange(next.backdrop);
        }}
      />
    </div>
  );
}
