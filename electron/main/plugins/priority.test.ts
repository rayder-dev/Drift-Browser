import os from "node:os";
import { describe, expect, it, vi } from "vitest";
import { keepResponsive } from "./priority";

const { PRIORITY_LOW, PRIORITY_NORMAL, PRIORITY_ABOVE_NORMAL } = os.constants.priority;

function fakeOs(now: number) {
  return { getPriority: vi.fn(() => now), setPriority: vi.fn() };
}

describe("keepResponsive", () => {
  it("lifts a process the system put at the lowest priority", () => {
    const api = fakeOs(PRIORITY_LOW);
    keepResponsive(42, api);
    expect(api.setPriority).toHaveBeenCalledWith(42, PRIORITY_NORMAL);
  });

  it("leaves a process alone that is already normal or higher", () => {
    for (const now of [PRIORITY_NORMAL, PRIORITY_ABOVE_NORMAL]) {
      const api = fakeOs(now);
      keepResponsive(42, api);
      expect(api.setPriority).not.toHaveBeenCalled();
    }
  });

  it("never touches pid 0, which would mean Drift itself", () => {
    const api = fakeOs(PRIORITY_LOW);
    keepResponsive(0, api);
    expect(api.setPriority).not.toHaveBeenCalled();
  });

  it("does not fail when the process is gone or the system refuses", () => {
    const api = fakeOs(PRIORITY_LOW);
    api.setPriority.mockImplementation(() => {
      throw new Error("EACCES");
    });
    expect(() => keepResponsive(42, api)).not.toThrow();
  });
});
