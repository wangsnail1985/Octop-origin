import { request } from "../request";

export interface PublishedSkill {
  id: string;
  slug: string;
  name: string;
  description: string;
  created_by: string;
  creator_username: string | null;
  source_agent_id: string | null;
  source_skill_slug: string;
  icon_url?: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublishSkillBody {
  name?: string;
  description?: string;
  icon_url?: string;
}

export interface InstallPublishedSkillBody {
  target_agent_id: string;
  overwrite?: boolean;
}

const publishedSkillPath = (skillId: string) =>
  `/skills/published/${encodeURIComponent(skillId)}`;

export const publishedSkillsApi = {
  list: () => request<PublishedSkill[]>("/skills/published"),

  publish: (agentId: string, skillSlug: string, body: PublishSkillBody = {}) =>
    request<PublishedSkill>(
      `/agents/${encodeURIComponent(agentId)}/skills/${encodeURIComponent(
        skillSlug,
      )}/publish`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),

  refresh: (skillId: string) =>
    request<PublishedSkill>(`${publishedSkillPath(skillId)}/refresh`, {
      method: "POST",
    }),

  unpublish: (skillId: string) =>
    request<void>(publishedSkillPath(skillId), { method: "DELETE" }),

  install: (skillId: string, body: InstallPublishedSkillBody) =>
    request<{ installed: boolean; name: string; enabled: boolean }>(
      `${publishedSkillPath(skillId)}/install`,
      {
        method: "POST",
        body: JSON.stringify(body),
      },
    ),
};
