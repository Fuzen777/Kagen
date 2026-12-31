import { useState } from "react";

/**
 * Whether what was typed in an editor differs from what it opened with. A recovered draft always counts: it holds what
 * someone typed before Kagen closed.
 */
export function useHasChanges(fields: unknown, isRecovered = false): boolean {
  const now = JSON.stringify(fields);
  const [first] = useState(now);
  return isRecovered || now !== first;
}
