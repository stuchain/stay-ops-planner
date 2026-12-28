import { useSyncExternalStore } from "react";

/** Phones: the same 760 px line as the `phone:` variant in theme.css. */
const QUERY = "(width < 760px)";

function subscribe(onChange: () => void) {
  const list = window.matchMedia?.(QUERY);
  list?.addEventListener("change", onChange);
  return () => list?.removeEventListener("change", onChange);
}

const narrowNow = () => window.matchMedia?.(QUERY).matches ?? false;

/** True on a phone-sized screen. The server and the first paint assume a wide screen. */
export function useNarrowScreen(): boolean {
  return useSyncExternalStore(subscribe, narrowNow, () => false);
}

/**
 * Pixels for a width that should grow with the text size (Settings): `px` at normal size, more for large letters.
 * On a phone only; on a wider screen `wide` is returned as it is.
 */
export function usePhoneWidth(px: number, wide: number): number {
  const narrow = useNarrowScreen();
  const scale = useSyncExternalStore(
    subscribe,
    () => parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1,
    () => 1,
  );
  return narrow ? Math.round(px * scale) : wide;
}
