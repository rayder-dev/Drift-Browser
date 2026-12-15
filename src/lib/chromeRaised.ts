import { setChromeRaised } from "./ipcApi";

let holders = 0;

// Puts the browser's interface above the page until the returned function is called. A panel can open from inside another
// one, so the interface goes back down only when the last of them has closed.
export function raiseChrome(): () => void {
  if (++holders === 1) void setChromeRaised(true);
  let held = true;
  return () => {
    if (!held) return;
    held = false;
    if (--holders === 0) void setChromeRaised(false);
  };
}
