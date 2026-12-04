import { describe, expect, it } from "vitest";
import { memoryTabsForKind } from "./MemoryPanel";

describe("memoryTabsForKind", () => {
  it("keeps the full memory dashboard for a managed expert", () => {
    const keys = memoryTabsForKind("managed").map((tab) => tab.key);
    expect(keys).toContain("settings");
    expect(keys).toContain("library");
    expect(keys.length).toBeGreaterThan(1);
  });

  it("keeps the full memory dashboard for other experts", () => {
    const keys = memoryTabsForKind("expert").map((tab) => tab.key);
    expect(keys).toContain("overview");
    expect(keys).toContain("documents");
    expect(keys).toContain("proactive");
    expect(keys.length).toBeGreaterThan(1);
  });

  it("collapses the former separate tabs into six entries", () => {
    const keys = memoryTabsForKind("expert").map((tab) => tab.key);
    expect(keys).toEqual([
      "overview",
      "library",
      "candidates",
      "documents",
      "proactive",
      "settings",
    ]);
    // Profile / conversations / episodes / journal / manual docs now live
    // inside the merged tabs instead of being top-level entries.
    expect(keys).not.toContain("conversations");
    expect(keys).not.toContain("profile");
    expect(keys).not.toContain("episodes");
    expect(keys).not.toContain("journal");
    expect(keys).not.toContain("strong");
    expect(keys).not.toContain("userFile");
  });
});
