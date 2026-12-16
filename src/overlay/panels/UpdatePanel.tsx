import { useLayoutEffect, useRef } from "react";
import { ArrowDownToLine, LoaderCircle } from "lucide-react";
import { emitTo } from "@ipc/event";
import { installUpdateNow, postponeUpdate, resizeOverlay } from "../../lib/ipcApi";
import { windowLabel } from "../../lib/windowLabel";
import { t } from "../../i18n";
import styles from "./UpdatePanel.module.css";

const RELEASES = "https://github.com/rayder-dev/drift-browser/releases/tag/v";

export interface UpdateCardPayload {
  version: string;
  installing: boolean;
}

export function UpdatePanel({ payload }: { payload: UpdateCardPayload }) {
  const { version, installing } = payload;
  const rootRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const fit = () => void resizeOverlay(0, Math.ceil(el.offsetHeight)).catch(() => {});
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(el);
    return () => observer.disconnect();
  }, [payload]);

  return (
    <div ref={rootRef} className={styles.root}>
      <section className={styles.card} role="status">
        <div className={styles.title}>
          {installing ? (
            <LoaderCircle className={styles.spinner} size={17} strokeWidth={2.4} aria-hidden />
          ) : (
            <ArrowDownToLine className={styles.icon} size={17} strokeWidth={2.4} aria-hidden />
          )}
          {`Drift ${version} ${installing ? t("is being installed") : t("is ready")}`}
        </div>
        <p className={styles.body}>
          {installing
            ? t("Drift will close and open again in a few seconds.")
            : t("It will be installed when you close the browser, or right now if you restart.")}
        </p>
        {!installing && (
          <div className={styles.actions}>
            <button
              type="button"
              className={styles.link}
              onClick={() => void emitTo(windowLabel(), "open-new-tab", { url: `${RELEASES}${version}` })}
            >
              {t("What’s new")}
            </button>
            <button type="button" className={styles.later} onClick={() => void postponeUpdate().catch(() => {})}>
              {t("Later")}
            </button>
            <button type="button" className={styles.restart} onClick={() => void installUpdateNow().catch(() => {})}>
              {t("Restart")}
            </button>
          </div>
        )}
      </section>
    </div>
  );
}
