import { beforeEach, describe, expect, it, vi } from "vitest";

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock("../request", () => ({ request }));

import { publishedSkillsApi } from "./publishedSkills";

beforeEach(() => {
  request.mockClear();
});

describe("publishedSkillsApi", () => {
  it("uses publish lifecycle endpoints for an agent-owned skill", () => {
    publishedSkillsApi.list();
    publishedSkillsApi.publish("agent-1", "share-me", {
      name: "Share me",
      description: "Finds sources",
    });
    publishedSkillsApi.refresh("skill/1");
    publishedSkillsApi.unpublish("skill/1");

    expect(request).toHaveBeenNthCalledWith(1, "/skills/published");
    expect(request).toHaveBeenNthCalledWith(
      2,
      "/agents/agent-1/skills/share-me/publish",
      {
        method: "POST",
        body: JSON.stringify({
          name: "Share me",
          description: "Finds sources",
        }),
      },
    );
    expect(request).toHaveBeenNthCalledWith(
      3,
      "/skills/published/skill%2F1/refresh",
      {
        method: "POST",
      },
    );
    expect(request).toHaveBeenNthCalledWith(4, "/skills/published/skill%2F1", {
      method: "DELETE",
    });
  });

  it("installs a published skill into the chosen agent workspace", () => {
    publishedSkillsApi.install("skill-1", {
      target_agent_id: "agent-9",
      overwrite: true,
    });

    expect(request).toHaveBeenCalledWith("/skills/published/skill-1/install", {
      method: "POST",
      body: JSON.stringify({
        target_agent_id: "agent-9",
        overwrite: true,
      }),
    });
  });
});
