import { useSyncExternalStore } from "react";

/** A phone or tablet: its main pointer is a finger. A touch-screen laptop still counts as a computer. */
export function isTouchDevice() {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(pointer: coarse)").matches;
}

const noop = () => () => {};

/** The same, as a hook. Pages are prerendered, so the server's answer is always "no". */
export function useIsTouchDevice() {
  return useSyncExternalStore(noop, isTouchDevice, () => false);
}
