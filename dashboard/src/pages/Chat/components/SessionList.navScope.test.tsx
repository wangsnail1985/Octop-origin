import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, vi } from "vitest";

vi.mock("../../Experts/components/EditAgentDrawer", () => ({
  default: () => null,
}));
vi.mock("../../Experts/components/TeamDrawer", () => ({
  default: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" aria-label="team-drawer" /> : null,
}));
vi.mock("../../Experts/components/CreateFromExpertDrawer", () => ({
  default: () => null,
}));
vi.mock("../../Settings/AdvancedSettings/BridgeSettings", () => ({
  default: ({ createOnly }: { createOnly?: boolean }) =>
    createOnly ? <div role="dialog" aria-label="cloud-drawer" /> : null,
}));
import type { OctopAgent } from "../../../context/AgentContext";
import { octopThreadsApi } from "../../../api/modules/octopThreads";
import MinimalAgentSessionNav from "./MinimalAgentSessionNav";
import SessionList from "./SessionList";
import type { Session } from "../hooks/useSessions";

function agent(
  partial: Pick<OctopAgent, "agent_id" | "name"> &
    Partial<Pick<OctopAgent, "kind" | "bridge">>,
): OctopAgent {
  return {
    description: null,
    persona_mbti: null,
    default_model: null,
    system_prompt: null,
    template_name: null,
    state: "running",
    last_error: null,
    icon: null,
    icon_name: null,
    icon_url: null,
    color: null,
    config: {},
    ...partial,
  };
}

const agents = [
  agent({ agent_id: "local-expert", name: "本地专家" }),
  agent({ agent_id: "local-team", name: "本地团队", kind: "team" }),
];

const localSessions: Session[] = [
  {
    id: "thr_1",
    name: "历史会话一",
    threadId: "thr_1",
    updatedAt: null,
    channelType: "dashboard",
  },
];

function renderList() {
  render(
    <MemoryRouter>
      <SessionList
        agents={agents}
        sessions={localSessions}
        activeId={null}
        activeAgentId="local-expert"
        hasMore={false}
        loadingMore={false}
        onLoadMore={() => undefined}
        onSelect={() => undefined}
        onDelete={() => undefined}
        onRename={() => undefined}
        onPin={() => undefined}
        onFork={() => undefined}
      />
    </MemoryRouter>,
  );
}

async function pickFromSelector(label: RegExp, option: string) {
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: label }));
  await user.click(await screen.findByRole("menuitem", { name: option }));
}

describe("SessionList expert selector", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(octopThreadsApi, "list").mockResolvedValue([
      { thread_id: "thr_c1", title: "云端会话", last_active: 1 },
    ]);
  });

  it("shows the selector placeholder and no expert rows before picking", () => {
    renderList();
    expect(screen.getByText("请选择专家")).toBeInTheDocument();
    expect(screen.queryByText("本地专家")).not.toBeInTheDocument();
    expect(screen.queryByText("云端会话")).not.toBeInTheDocument();
  });

  it("shows only the picked expert's chat history after picking", async () => {
    renderList();
    await pickFromSelector(/请选择专家/, "本地专家");
    expect(
      screen.getByRole("button", { name: /本地专家/ }),
    ).toBeInTheDocument();
    expect(screen.getByText("历史会话一")).toBeInTheDocument();
    expect(screen.queryByText("云端会话")).not.toBeInTheDocument();
  });

  it("keeps an independent 请选择团队 pick on the teams tab", async () => {
    renderList();
    await userEvent.setup().click(screen.getByRole("tab", { name: "团队" }));
    expect(screen.getByText("请选择团队")).toBeInTheDocument();
    expect(screen.queryByText("本地团队")).not.toBeInTheDocument();
    await pickFromSelector(/请选择团队/, "本地团队");
    expect(
      screen.getByRole("button", { name: /本地团队/ }),
    ).toBeInTheDocument();
  });
});

describe("MinimalAgentSessionNav expert selector", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(octopThreadsApi, "list").mockResolvedValue([
      { thread_id: "thr_c1", title: "云端会话", last_active: 1 },
    ]);
  });

  it("shows no expert rows before picking", () => {
    render(
      <MemoryRouter>
        <MinimalAgentSessionNav
          agents={agents}
          activeId={null}
          activeAgentId="local-expert"
          activeSessions={localSessions}
          onSelect={() => undefined}
          onDeleteActive={() => undefined}
          onRenameActive={() => undefined}
          onPinActive={() => undefined}
          onFork={() => undefined}
        />
      </MemoryRouter>,
    );
    expect(screen.getByText("请选择专家")).toBeInTheDocument();
    expect(screen.queryByText("历史会话一")).not.toBeInTheDocument();
  });
});
