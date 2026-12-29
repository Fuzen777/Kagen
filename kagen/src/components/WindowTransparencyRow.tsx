import {
  BACKDROP_PER_THEME_NOTE,
  BackdropPicker,
  type BackdropChoice,
  type BackdropSupport,
} from "@fuzen/ui/tauri/react";

interface Props {
  /** What the current theme shows. */
  choice: BackdropChoice;
  support: BackdropSupport;
  onChange: (next: BackdropChoice) => void;
}

export function WindowTransparencyRow({ choice, support, onChange }: Props) {
  return (
    <div className="kg-transparency-row flex flex-wrap items-center justify-between gap-2 border-t border-[var(--kg-border-soft)] pt-3">
      <div>
        <h3 className="text-xs font-medium text-[var(--kg-text-1)]">Window Transparency</h3>
        <p className="text-xs text-[var(--kg-text-3)]">
          Mica tints the window with your wallpaper. Acrylic blurs what is behind it.
        </p>
        <p className="text-xs text-[var(--kg-text-3)]">{BACKDROP_PER_THEME_NOTE}</p>
      </div>
      <BackdropPicker {...choice} support={support} onChange={onChange} />
    </div>
  );
}
