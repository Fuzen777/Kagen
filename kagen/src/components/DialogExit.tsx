import { cloneElement, useEffect, useState, type ReactElement } from "react";

/** A little longer than the slowest closing animation, a sheet sliding out. */
const EXIT_MS = 240;

/**
 * Keeps a dialog on screen while it closes. Put `{isOpen && <SomeDialog open … />}` in it: once that is gone, the last
 * dialog stays for a moment with `open` turned off, so it can animate out instead of vanishing.
 */
export function DialogExit({
  children,
}: {
  children: ReactElement<{ open?: boolean }> | false | null | undefined | "" | 0;
}) {
  const [last, setLast] = useState<ReactElement<{ open?: boolean }> | null>(null);
  const current = children || null;
  if (current && current !== last) setLast(current);

  useEffect(() => {
    if (current || !last) return;
    const timer = window.setTimeout(() => setLast(null), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [current, last]);

  if (current) return current;
  return last && cloneElement(last, { open: false });
}
