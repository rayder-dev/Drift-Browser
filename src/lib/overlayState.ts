import { useEffect, useState } from "react";
import { listen } from "./events";

interface OverlayOpenPayload {
  kind: string;
}

interface OverlayOpenPayloadWithPayload {
  kind: string;
  payload?: { tabId?: string };
}

export function useOverlayOpen(kind: string): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const unlistenOpened = listen<OverlayOpenPayload>("overlay-opened", (event) => {
      setOpen(event.payload.kind === kind);
    });
    const unlistenClosed = listen("overlay-closed", () => setOpen(false));
    return () => {
      unlistenOpened.then((fn) => fn());
      unlistenClosed.then((fn) => fn());
    };
  }, [kind]);

  return open;
}

const NOT_A_MENU = new Set(["tab-preview", "update-ready"]);

export function useAnyOverlayOpen(): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const unlistenOpened = listen<OverlayOpenPayload>("overlay-opened", (event) => setOpen(!NOT_A_MENU.has(event.payload.kind)));
    const unlistenClosed = listen("overlay-closed", () => setOpen(false));
    return () => {
      unlistenOpened.then((fn) => fn());
      unlistenClosed.then((fn) => fn());
    };
  }, []);

  return open;
}

export function useTabContextMenuOpenFor(tabId: string): boolean {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const unlistenOpened = listen<OverlayOpenPayloadWithPayload>("overlay-opened", (event) => {
      setOpen(event.payload.kind === "tab-context" && event.payload.payload?.tabId === tabId);
    });
    const unlistenClosed = listen("overlay-closed", () => setOpen(false));
    return () => {
      unlistenOpened.then((fn) => fn());
      unlistenClosed.then((fn) => fn());
    };
  }, [tabId]);

  return open;
}
