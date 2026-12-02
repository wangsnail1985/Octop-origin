import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { usePickedByScope } from "./usePickedByScope";

const KEY = "octop:chat:picked-agent-by-scope";

describe("usePickedByScope", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("starts empty when nothing was stored (shows the placeholder)", () => {
    const { result } = renderHook(() => usePickedByScope());
    expect(result.current[0]).toEqual({});
  });

  it("persists each pick to localStorage", () => {
    const { result } = renderHook(() => usePickedByScope());
    act(() =>
      result.current[1]((prev) => ({ ...prev, experts: "agt_1" })),
    );
    act(() => result.current[1]((prev) => ({ ...prev, teams: "agt_2" })));
    expect(JSON.parse(localStorage.getItem(KEY) ?? "{}")).toEqual({
      experts: "agt_1",
      teams: "agt_2",
    });
  });

  it("restores the last pick on init", () => {
    localStorage.setItem(KEY, JSON.stringify({ experts: "agt_9" }));
    const { result } = renderHook(() => usePickedByScope());
    expect(result.current[0].experts).toBe("agt_9");
  });

  it("keeps other scopes when updating one", () => {
    localStorage.setItem(KEY, JSON.stringify({ experts: "agt_1", teams: "agt_2" }));
    const { result } = renderHook(() => usePickedByScope());
    act(() =>
      result.current[1]((prev) => ({ ...prev, experts: "agt_3" })),
    );
    expect(result.current[0]).toEqual({ experts: "agt_3", teams: "agt_2" });
  });

  it("falls back to empty on malformed stored JSON", () => {
    localStorage.setItem(KEY, "{broken");
    const { result } = renderHook(() => usePickedByScope());
    expect(result.current[0]).toEqual({});
  });

  it("ignores non-string stored values", () => {
    localStorage.setItem(KEY, JSON.stringify({ experts: 42, teams: "agt_2" }));
    const { result } = renderHook(() => usePickedByScope());
    expect(result.current[0]).toEqual({ teams: "agt_2" });
  });
});
