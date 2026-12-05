import { useCallback, useMemo, useRef, useState } from "react";
import { App } from "antd";

import { useTranslation } from "react-i18next";
import { request, requestBlob } from "../../../api/request";
import { useAsyncResource } from "../../../hooks/useAsyncResource";
import { parseApiError } from "../../../utils/apiError";
import { saveBlobAsFile } from "../../../utils/saveBlobAsFile";
import { showApiError } from "../../../utils/showApiToast";
import { useAgent } from "../../../context/AgentContext";
import type { SkillDetail, SkillSpec } from "./useSkills";

/**
 * User-level skills library for the「我的技能」tab.
 *
 * Octop stores skills inside each agent's workspace, but the library view is
 * a *user* asset: the list is the merge of every owned agent's workspace
 * skills (deduped by slug) and never changes when the picked expert changes.
 * Mutating operations are user-scoped too — create / import / install write
 * one copy per owned agent, and edit / delete / enable / disable apply to
 * every copy, so the library stays identical across experts.
 */

/** Same list row shape as useSkills, so the tab components stay unchanged. */
export type { SkillDetail, SkillSpec };

interface ServerSummary {
  slug?: string;
  name: string;
  description: string;
  enabled: boolean;
  kind?: "workspace" | "builtin" | "package";
  emoji?: string;
  icon_url?: string;
  published_skill_id?: string | null;
  label?:
    | string
    | { zh?: string; en?: string; [key: string]: string | undefined };
  display_name?: string;
  corrupt?: boolean;
  error?: string;
}

const toSpec = (row: ServerSummary): SkillSpec => ({
  slug: row.slug ?? row.name,
  name: row.name,
  description: row.description || "",
  enabled: row.enabled,
  kind:
    row.kind === "builtin"
      ? "builtin"
      : row.kind === "package"
      ? "package"
      : "workspace",
  emoji: row.emoji,
  iconUrl: row.icon_url,
  published_skill_id: row.published_skill_id ?? null,
  label: row.label,
  displayName: row.display_name,
});

/** Remote (bridge) agents own their skills; exclude them from the library. */
const isLibraryAgent = (agentId: string) => !agentId.startsWith("bridge:");

const SKILL_EXISTS_CODES = new Set(["SKILL_ALREADY_EXISTS"]);

export function useUserSkills(
  activeAgentId: string | null,
  options?: { enabled?: boolean },
) {
  const { t } = useTranslation();
  const { modal, message } = App.useApp();
  const { agents } = useAgent();
  const enabled = options?.enabled !== false;

  /** Owned, local agent ids the library fans out to. */
  const agentIds = useMemo(
    () => agents.map((agent) => agent.agent_id).filter(isLibraryAgent),
    [agents],
  );
  /** Order with the active expert first — its copy is canonical for views. */
  const orderedIds = useMemo(() => {
    if (!activeAgentId || !agentIds.includes(activeAgentId)) return agentIds;
    return [activeAgentId, ...agentIds.filter((id) => id !== activeAgentId)];
  }, [agentIds, activeAgentId]);

  const agentsBySlugRef = useRef<Map<string, string[]>>(new Map());

  const fetchAll = useCallback(async (): Promise<SkillSpec[]> => {
    const bySlug = new Map<string, SkillSpec>();
    const owners = new Map<string, string[]>();
    await Promise.all(
      orderedIds.map(async (agentId) => {
        let rows: ServerSummary[];
        try {
          rows =
            (await request<ServerSummary[]>(
              `/agents/${encodeURIComponent(agentId)}/skills`,
              { cache: "no-store" },
            )) || [];
        } catch {
          return; // one unreachable agent must not blank the library
        }
        for (const raw of rows) {
          if (raw.corrupt) continue;
          const spec = toSpec(raw);
          const slug = spec.slug;
          owners.set(slug, [...(owners.get(slug) ?? []), agentId]);
          const seen = bySlug.get(slug);
          if (!seen) {
            bySlug.set(slug, spec);
          } else {
            // Merge: workspace beats builtin for kind; enabled = all copies on.
            if (seen.kind !== "workspace" && spec.kind === "workspace") {
              seen.kind = "workspace";
            }
            seen.enabled = seen.enabled && spec.enabled;
            if (!seen.published_skill_id && spec.published_skill_id) {
              seen.published_skill_id = spec.published_skill_id;
            }
          }
        }
      }),
    );
    agentsBySlugRef.current = owners;
    return [...bySlug.values()];
  }, [orderedIds]);

  const {
    data: skills,
    loading,
    refresh: fetchSkills,
    setData: setSkills,
  } = useAsyncResource<SkillSpec[]>([], fetchAll, [fetchAll], {
    enabled,
    errorFallback: t("skills.loadFailed"),
    t,
    logLabel: "UserSkills",
  });

  /** Agents holding one slug (falls back to every owned agent when unknown). */
  const holdersOf = useCallback(
    (slug: string): string[] =>
      agentsBySlugRef.current
        .get(slug)
        ?.filter((id) => orderedIds.includes(id)) ?? orderedIds,
    [orderedIds],
  );

  /** First known owner of one slug, or null when the library has no copy.
      Used by callers that copy a library skill into another agent. */
  const getHolder = useCallback(
    (slug: string): string | null =>
      orderedIds.find((id) =>
        (agentsBySlugRef.current.get(slug) ?? []).includes(id),
      ) ?? null,
    [orderedIds],
  );

  const refreshAfter = useCallback(async () => {
    await fetchSkills();
  }, [fetchSkills]);

  const getDetail = useCallback(
    async (slug: string): Promise<SkillDetail | null> => {
      const holder = orderedIds.find((id) =>
        (agentsBySlugRef.current.get(slug) ?? []).includes(id),
      );
      if (!holder) return null;
      try {
        const row = await request<
          ServerSummary & {
            frontmatter: Record<string, unknown>;
            body: string;
            raw: string;
          }
        >(
          `/agents/${encodeURIComponent(holder)}/skills/${encodeURIComponent(
            slug,
          )}`,
          { cache: "no-store" },
        );
        return {
          ...toSpec(row),
          frontmatter: row.frontmatter || {},
          body: row.body || "",
          raw: row.raw || "",
        };
      } catch (error) {
        console.error("Failed to load skill detail", error);
        showApiError(error, t("skills.loadDetailFailed"), t);
        return null;
      }
    },
    [orderedIds, t],
  );

  /** Write one copy per agent; a pre-existing slug elsewhere is kept as-is.
      A failure on the primary (active) expert surfaces to the caller. */
  const createEverywhere = useCallback(
    async (body: Record<string, unknown>): Promise<void> => {
      if (orderedIds.length === 0) throw new Error("no agent to write skills");
      await Promise.all(
        orderedIds.map(async (agentId, index) => {
          try {
            await request(`/agents/${agentId}/skills`, {
              method: "POST",
              body: JSON.stringify(body),
            });
          } catch (error) {
            if (index === 0) throw error; // primary failure surfaces
            if (!SKILL_EXISTS_CODES.has(parseApiError(error)?.code ?? "")) {
              console.error(`skill fan-out failed on ${agentId}`, error);
            }
          }
        }),
      );
    },
    [orderedIds],
  );

  const createSkill = useCallback(
    async (name: string, content: string): Promise<boolean> => {
      try {
        await createEverywhere({ name, content });
        message.success(t("skills.createSuccess"));
        await refreshAfter();
        return true;
      } catch (error) {
        console.error("Failed to save skill", error);
        showApiError(error, t("skills.createFailed"), t);
        return false;
      }
    },
    [createEverywhere, refreshAfter, t],
  );

  const updateSkill = useCallback(
    async (slug: string, content: string): Promise<boolean> => {
      const holders = holdersOf(slug);
      const results = await Promise.allSettled(
        holders.map((agentId) =>
          request(`/agents/${agentId}/skills/${slug}`, {
            method: "PUT",
            body: JSON.stringify({ content }),
          }),
        ),
      );
      if (results.every((r) => r.status === "rejected")) {
        showApiError(
          results[0]?.status === "rejected" ? results[0].reason : undefined,
          t("skills.updateFailed"),
          t,
        );
        return false;
      }
      message.success(t("skills.updateSuccess"));
      await refreshAfter();
      return true;
    },
    [holdersOf, refreshAfter, t],
  );

  const toggleEnabled = useCallback(
    async (skill: SkillSpec): Promise<boolean> => {
      const action = skill.enabled ? "disable" : "enable";
      const holders = holdersOf(skill.slug);
      const results = await Promise.allSettled(
        holders.map((agentId) =>
          request(`/agents/${agentId}/skills/${skill.slug}/${action}`, {
            method: "POST",
            cache: "no-store",
          }),
        ),
      );
      const ok = results.some((r) => r.status === "fulfilled");
      if (!ok) {
        showApiError(undefined, t("skills.operationFailed"), t);
        return false;
      }
      setSkills((prev) =>
        prev.map((s) =>
          s.slug === skill.slug ? { ...s, enabled: !skill.enabled } : s,
        ),
      );
      message.success(
        skill.enabled
          ? t("skills.disabledSuccess")
          : t("skills.enabledSuccess"),
      );
      return true;
    },
    [holdersOf, setSkills, t],
  );

  const deleteSkill = useCallback(
    async (skill: SkillSpec): Promise<boolean> => {
      const confirmed = await new Promise<boolean>((resolve) => {
        modal.confirm({
          title: t("common.delete"),
          content: t("skills.deleteConfirmContent", { slug: skill.slug }),
          okText: t("common.delete"),
          okType: "danger",
          cancelText: t("common.cancel"),
          onOk: () => resolve(true),
          onCancel: () => resolve(false),
        });
      });
      if (!confirmed) return false;
      const holders = holdersOf(skill.slug);
      await Promise.allSettled(
        holders.map((agentId) =>
          request(`/agents/${agentId}/skills/${skill.slug}`, {
            method: "DELETE",
          }),
        ),
      );
      message.success(t("skills.deleteSuccess"));
      await refreshAfter();
      return true;
    },
    [holdersOf, refreshAfter, t],
  );

  const exportSkills = useCallback(
    async (slugs: string[]): Promise<boolean> => {
      if (slugs.length === 0) return false;
      try {
        // Account-level export: the server searches every owned expert's
        // workspace per slug, so the merged library exports regardless of
        // which expert is currently picked (or holds which copy).
        const blob = await requestBlob(`/skills/export`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ slugs }),
        });
        await saveBlobAsFile(
          blob,
          slugs.length === 1 ? `${slugs[0]}.zip` : "skills.zip",
        );
        return true;
      } catch (error) {
        console.error("Failed to export skills", error);
        showApiError(error, t("skills.exportSkillFailed"), t);
        return false;
      }
    },
    [t],
  );

  const [importing, setImporting] = useState(false);

  const importFromUrl = useCallback(
    async (
      bundleUrl: string,
      options?: { overwrite?: boolean },
    ): Promise<boolean> => {
      const trimmed = bundleUrl.trim();
      if (!trimmed || orderedIds.length === 0) return false;
      try {
        setImporting(true);
        const body = JSON.stringify({
          bundle_url: trimmed,
          enable: true,
          overwrite: Boolean(options?.overwrite),
        });
        const results = await Promise.allSettled(
          orderedIds.map((agentId) =>
            request(`/agents/${agentId}/skills/import`, {
              method: "POST",
              body,
            }),
          ),
        );
        const ok = results.some((r) => r.status === "fulfilled");
        if (!ok) {
          const first = results.find(
            (r): r is PromiseRejectedResult => r.status === "rejected",
          );
          showApiError(first?.reason, t("skills.importFailed"), t);
          return false;
        }
        message.success(t("skills.importSuccess"));
        await refreshAfter();
        return true;
      } finally {
        setImporting(false);
      }
    },
    [orderedIds, refreshAfter, t],
  );

  const importFromZip = useCallback(
    async (
      skillsToImport: Array<{
        slug: string;
        files: Array<{ path: string; contentBase64: string }>;
      }>,
      options?: { overwrite?: boolean },
    ) => {
      if (orderedIds.length === 0) return false as const;
      const overwrite = Boolean(options?.overwrite);
      let imported = 0;
      let skipped = 0;
      let failed = 0;
      setImporting(true);
      try {
        for (const skill of skillsToImport) {
          const body = JSON.stringify({
            name: skill.slug,
            files: skill.files.map((file) => ({
              path: file.path,
              content_base64: file.contentBase64,
            })),
            overwrite,
          });
          const results = await Promise.allSettled(
            orderedIds.map((agentId) =>
              request(`/agents/${agentId}/skills`, {
                method: "POST",
                body,
              }),
            ),
          );
          const okCount = results.filter(
            (r) => r.status === "fulfilled",
          ).length;
          const existsEverywhere =
            !overwrite &&
            results.every(
              (r) =>
                r.status === "rejected" &&
                SKILL_EXISTS_CODES.has(parseApiError(r.reason)?.code ?? ""),
            );
          if (okCount > 0 && !existsEverywhere) imported += 1;
          else if (existsEverywhere) skipped += 1;
          else failed += 1;
        }
        await refreshAfter();
        message.success(
          t("skills.zipImportSummary", { imported, skipped, failed }),
        );
        return { imported, skipped, failed };
      } finally {
        setImporting(false);
      }
    },
    [orderedIds, refreshAfter, t],
  );

  return {
    skills,
    loading,
    fetchSkills,
    getDetail,
    getHolder,
    createSkill,
    updateSkill,
    importFromUrl,
    importFromZip,
    exportSkills,
    importing,
    toggleEnabled,
    deleteSkill,
  };
}
