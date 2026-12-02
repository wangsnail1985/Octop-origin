import { useCallback, useState } from "react";

import type { ChatNavScope } from "../utils/chatNavScope";

const STORAGE_KEY = "octop:chat:picked-agent-by-scope";

type PickedByScope = Partial<Record<ChatNavScope, string>>;

function readPickedByScope(): PickedByScope {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    const out: PickedByScope = {};
    if (parsed && typeof parsed === "object") {
      for (const [scope, value] of Object.entries(parsed)) {
        if (typeof value === "string") {
          out[scope as ChatNavScope] = value;
        }
      }
    }
    return out;
  } catch {
    return {};
  }
}

/** Picked expert/team per scope, persisted to localStorage so the rail
    restores the last picked agent after a reload (falls back to the
    "请选择专家" placeholder when nothing was ever picked). */
export function usePickedByScope(): readonly [
  PickedByScope,
  (
    update:
      | PickedByScope
      | ((prev: PickedByScope) => PickedByScope),
  ) => void,
] {
  const [pickedByScope, setPickedByScope] =
    useState<PickedByScope>(readPickedByScope);
  const update = useCallback(
    (
      next:
        | PickedByScope
        | ((prev: PickedByScope) => PickedByScope),
    ) => {
      setPickedByScope((prev) => {
        const value = typeof next === "function" ? next(prev) : next;
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
        } catch {
          // Storage unavailable — in-memory state still works for the session.
        }
        return value;
      });
    },
    [],
  );
  return [pickedByScope, update] as const;
}
