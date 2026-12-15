import os from "node:os";

// An extension's background page is never on screen, so on Windows Chromium gives its process the lowest priority. With the
// processor busy it then waits seconds for its turn, and so does whoever clicked a switch.
export function keepResponsive(pid: number, api: Pick<typeof os, "getPriority" | "setPriority"> = os): void {
  if (pid <= 0) return;
  const normal = os.constants.priority.PRIORITY_NORMAL;
  try {
    // A bigger number is a lower priority.
    if (api.getPriority(pid) > normal) api.setPriority(pid, normal);
  } catch {
    // The process is gone, or the system does not allow it (Linux): the page still works, only slower.
  }
}
