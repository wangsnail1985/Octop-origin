import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { vi } from "vitest";
import { ChatNavCreateDropdown, truncateAgentName } from "./ChatNavScopeTabs";

const ITEMS = [
  {
    agentId: "a1",
    name: "小青",
    iconUrl: "/experts/avatars/general-assistant.svg",
    iconName: null,
    color: "#6366f1",
  },
  {
    agentId: "a2",
    name: "黄历择吉专家",
    iconUrl: null,
    iconName: "calendar",
    color: null,
  },
];

describe("truncateAgentName", () => {
  it("keeps short names intact", () => {
    expect(truncateAgentName("小青")).toBe("小青");
    expect(truncateAgentName("黄历择吉专家")).toBe("黄历择吉专家");
  });
  it("keeps the separator spacing within twelve visible characters", () => {
    expect(truncateAgentName("小青 · 日常助理")).toBe("小青 · 日常助理");
  });
  it("truncates past twelve visible characters", () => {
    expect(truncateAgentName("政务智能体办公助手平台专家")).toBe(
      "政务智能体办公助手平台专…",
    );
  });
});

describe("ChatNavCreateDropdown", () => {
  it("shows 请选择专家 on the trigger when nothing is picked", () => {
    render(
      <ChatNavCreateDropdown
        scope="experts"
        items={ITEMS}
        value={null}
        onSelectItem={() => undefined}
        onCreate={() => undefined}
      />,
    );
    expect(screen.getByRole("button")).toHaveTextContent("请选择专家");
  });

  it("lists owned experts with avatars and keeps 新建专家 last", async () => {
    const user = userEvent.setup();
    render(
      <ChatNavCreateDropdown
        scope="experts"
        items={ITEMS}
        value={null}
        onSelectItem={() => undefined}
        onCreate={() => undefined}
      />,
    );
    await user.click(screen.getByRole("button"));
    const menu = await screen.findByRole("menu");
    expect(screen.getByAltText("")).toBeInTheDocument();
    const rows = Array.from(menu.querySelectorAll("li[role='menuitem']")).map(
      (li) => li.textContent,
    );
    expect(rows[rows.length - 1]).toContain("新建专家");
  });

  it("shows the picked expert name in full unless past twelve characters", () => {
    render(
      <ChatNavCreateDropdown
        scope="experts"
        items={ITEMS}
        value="a1"
        onSelectItem={() => undefined}
        onCreate={() => undefined}
      />,
    );
    expect(screen.getByRole("button")).toHaveTextContent("小青");
    render(
      <ChatNavCreateDropdown
        scope="experts"
        items={ITEMS}
        value="a2"
        onSelectItem={() => undefined}
        onCreate={() => undefined}
      />,
    );
    expect(screen.getAllByRole("button")[1]).toHaveTextContent("黄历择吉专家");
  });

  it("selects an owned expert from the dropdown", async () => {
    const user = userEvent.setup();
    const onSelectItem = vi.fn();
    render(
      <ChatNavCreateDropdown
        scope="experts"
        items={ITEMS}
        value={null}
        onSelectItem={onSelectItem}
        onCreate={() => undefined}
      />,
    );
    await user.click(screen.getByRole("button"));
    await user.click(await screen.findByText("小青"));
    expect(onSelectItem).toHaveBeenCalledWith("a1");
  });

  it("shows only 新建专家 when the user has no experts and opens the drawer", async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    render(
      <ChatNavCreateDropdown
        scope="experts"
        items={[]}
        value={null}
        onSelectItem={() => undefined}
        onCreate={onCreate}
      />,
    );
    await user.click(screen.getByRole("button"));
    const menu = await screen.findByRole("menu");
    const rows = Array.from(menu.querySelectorAll("li[role='menuitem']")).map(
      (li) => li.textContent,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain("新建专家");
    await user.click(screen.getByText("新建专家"));
    expect(onCreate).toHaveBeenCalledOnce();
  });

  it("opens the team selector with 请选择团队 from the teams tab", async () => {
    const user = userEvent.setup();
    const onCreate = vi.fn();
    render(
      <ChatNavCreateDropdown
        scope="teams"
        items={[]}
        value={null}
        onSelectItem={() => undefined}
        onCreate={onCreate}
      />,
    );
    expect(screen.getByRole("button")).toHaveTextContent("请选择团队");
    await user.click(screen.getByRole("button"));
    await user.click(await screen.findByText("新建团队"));
    expect(onCreate).toHaveBeenCalledOnce();
  });
});
