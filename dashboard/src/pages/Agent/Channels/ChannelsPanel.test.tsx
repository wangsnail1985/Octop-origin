/**
 * ChannelsPanel.test.tsx — manual create-flow default enablement.
 *
 * Regression test for the "channel born disabled" bug: the create drawer's
 * enable switch used to default OFF while the server-side create always
 * writes enabled=1. Saving then fired a follow-up PATCH {enabled: false},
 * producing a born-disabled row (created_at == updated_at) with no warning —
 * the bot looked "muted" from then on.
 *
 * Contract under test (via the QQ card — the surviving kind that opens the
 * manual create drawer directly):
 *   - create drawer opens with the enable switch ON
 *   - saving a new channel sends exactly one POST (no PATCH churn)
 *   - a deliberate opt-out (switch off before save) fires the alignment PATCH
 *
 * Discord / Telegram flows were removed along with those channel cards.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

vi.mock("../../../api/request", () => ({
  request: vi.fn(),
}));

import { request } from "../../../api/request";
import ChannelsPanel from "./ChannelsPanel";

const api = vi.mocked(request, true);

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
  // GET list -> empty; POST create -> server-echoed row with enabled=1
  api.mockImplementation(async (_url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      return { id: "c1", kind: "qq", name: "qq", enabled: true };
    }
    return [];
  });
});

describe("<ChannelsPanel /> create-flow default", () => {
  it("renders QQ credentials before the group chat policy", async () => {
    const row = {
      id: "qq-channel-1",
      kind: "qq",
      name: "qq",
      enabled: true,
    };
    api.mockImplementation(async (url) => {
      if (url.endsWith("/qq-channel-1")) {
        return {
          ...row,
          config: { app_id: "1905353226", secret: "test-secret" },
        };
      }
      return [row];
    });

    render(<ChannelsPanel agentId="ag1" />);
    await userEvent.click((await screen.findAllByText("channels.label_qq"))[0]);

    const channelType = await screen.findByText("channels.channelType");
    const channelId = screen.getByText("Channel ID");
    const appId = screen.getByText("App ID");
    const appSecret = screen.getByText("App Secret");
    const displaySettings = screen.getByText("channels.channelSettings");
    const groupPolicy = screen.getByText("channels.qqGroupPolicyTitle");
    const expectBefore = (first: Element, second: Element) => {
      expect(
        first.compareDocumentPosition(second) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    };

    expectBefore(channelType, channelId);
    expectBefore(channelId, appId);
    expectBefore(appId, appSecret);
    expectBefore(appSecret, displaySettings);
    expectBefore(displaySettings, groupPolicy);
  });

  /** QQ 字段标签是纯文本(非 label-for),经 form-item 向下找输入框。 */
  function typeByFieldLabel(label: string, value: string) {
    const labelEl = screen.getByText(label) as HTMLLabelElement;
    const forId = labelEl.getAttribute("for");
    const input = forId
      ? document.getElementById(forId)
      : (labelEl.closest("label")?.querySelector("input") ?? null);
    if (!input) {
      throw new Error(`no input for label ${label}`);
    }
    fireEvent.change(input, { target: { value } });
  }

  async function openQqCreateDrawer() {
    render(<ChannelsPanel agentId="ag1" />);
    const card = (await screen.findAllByText("channels.label_qq"))[0];
    await userEvent.click(card);
    // QQ 创建默认走快速配置,切到手动配置表单
    await userEvent.click(await screen.findByText("channels.manualConfig"));
  }

  it("opens the create drawer with the enable switch ON", async () => {
    await openQqCreateDrawer();

    // the drawer's "Enable channel" switch (Form.Item wires label<->control)
    const sw = await screen.findByLabelText("channels.enableChannel");
    expect(sw.getAttribute("aria-checked")).toBe("true");
  });

  it("saves a new channel with a single POST and no follow-up PATCH", async () => {
    await openQqCreateDrawer();

    typeByFieldLabel("App ID", "1905353226");
    typeByFieldLabel("App Secret", "test-secret");
    await userEvent.click(screen.getByRole("button", { name: "common.save" }));

    await waitFor(() => {
      // 跳过打开抽屉时快速面板的 qrcode/generate POST,只认创建端点
      const post = api.mock.calls.find(
        ([url, init]) =>
          (init as RequestInit | undefined)?.method === "POST" &&
          String(url).endsWith("/channels"),
      );
      expect(post).toBeDefined();
      expect(JSON.parse(String(post![1]!.body))).toMatchObject({
        kind: "qq",
        config: {
          app_id: "1905353226",
          secret: "test-secret",
        },
      });
    });

    // server echoes the created row, enabled=1 == requested true ->
    // the "align enablement" PATCH must NOT fire
    const patch = api.mock.calls.find(
      ([, init]) => (init as RequestInit | undefined)?.method === "PATCH",
    );
    expect(patch).toBeUndefined();
  });

  it("still honors a deliberate opt-out: unchecking fires the alignment PATCH", async () => {
    await openQqCreateDrawer();

    typeByFieldLabel("App ID", "1905353226");
    typeByFieldLabel("App Secret", "test-secret");
    // user explicitly turns the switch off before saving
    await userEvent.click(screen.getByLabelText("channels.enableChannel"));
    await userEvent.click(screen.getByRole("button", { name: "common.save" }));

    await waitFor(() => {
      const patch = api.mock.calls.find(
        ([, init]) => (init as RequestInit | undefined)?.method === "PATCH",
      );
      expect(patch).toBeDefined();
      expect(String((patch![1] as RequestInit).body)).toBe(
        JSON.stringify({ enabled: false }),
      );
    });
  });
});
