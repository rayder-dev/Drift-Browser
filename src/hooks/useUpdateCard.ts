import { useEffect, useRef, useState } from "react";
import { listen } from "../lib/events";
import { getUpdateState, hideOverlayIf, showOverlay, type UpdateState } from "../lib/ipcApi";
import type { UpdateCardPayload } from "../overlay/panels/UpdatePanel";

const KIND = "update-ready";
const WIDTH = 344;
const HEIGHT = 176;
const SETTLE_MS = 350;

interface Place {
  right: number;
  top: number;
  blocked: boolean;
}

export function useUpdateCard({ right, top, blocked }: Place): void {
  const [state, setState] = useState<UpdateState | null>(null);
  const [openKind, setOpenKind] = useState<string | null>(null);

  useEffect(() => {
    let told = false;
    const unlisten = [
      listen<UpdateState>("update-state", (event) => {
        told = true;
        setState(event.payload);
      }),
      listen<{ kind: string }>("overlay-opened", (event) => setOpenKind(event.payload.kind)),
      listen("overlay-closed", () => setOpenKind(null)),
    ];
    void getUpdateState().then(
      (now) => {
        if (!told) setState(now);
      },
      () => {},
    );
    return () => {
      unlisten.forEach((p) => void p.then((fn) => fn()));
      void hideOverlayIf(KIND).catch(() => {});
    };
  }, []);

  const installing = state?.kind === "installing";
  const version = state?.kind === "installing" || (state?.kind === "ready" && !state.postponed) ? state.version : null;
  const wanted = version !== null && !blocked;
  const free = openKind === null || openKind === KIND;

  const wasWanted = useRef(false);
  useEffect(() => {
    if (wasWanted.current && !wanted) void hideOverlayIf(KIND).catch(() => {});
    wasWanted.current = wanted;
  }, [wanted]);

  const shown = openKind === KIND;
  const shownRef = useRef(shown);
  useEffect(() => {
    shownRef.current = shown;
  }, [shown]);
  useEffect(() => {
    if (!wanted || !free || version === null) return;
    const payload: UpdateCardPayload = { version, installing };
    const rect = { left: Math.max(right - WIDTH - 4, 8), top, width: WIDTH, height: HEIGHT };
    const timer = window.setTimeout(() => void showOverlay(KIND, rect, payload).catch(() => {}), shownRef.current ? 0 : SETTLE_MS);
    return () => window.clearTimeout(timer);
  }, [wanted, free, version, installing, right, top]);
}
