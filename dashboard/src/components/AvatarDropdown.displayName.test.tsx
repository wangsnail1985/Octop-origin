import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "zh" },
  }),
}));

vi.mock("react-router-dom", () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock("../hooks/useUserRole", () => ({
  useUserRole: () => "user",
}));

vi.mock("../hooks/useIsMobile", () => ({
  useIsMobile: () => false,
}));

vi.mock("../context/LayoutModeContext", () => ({
  useLayoutMode: () => ({
    layoutMode: "classic",
    setLayoutMode: vi.fn(),
  }),
}));

vi.mock("../api/modules/auth", () => ({
  authApi: {
    me: () => Promise.resolve({ id: 1, username: "ada", has_password: true }),
    changePassword: vi.fn(),
    getOauthStatus: () => Promise.resolve({ providers: [] }),
    updateProfile: vi.fn(),
    logout: vi.fn(),
  },
}));

vi.mock("../api/modules/preferences", () => ({
  preferencesApi: { setLocale: vi.fn() },
}));

vi.mock("./ThemeSwitcher", () => ({ default: () => null }));
vi.mock("./PaletteSwitcher", () => ({ default: () => null }));

vi.mock("../pages/Admin/Users/ProfileAvatar", () => ({
  ProfileAvatar: () => <span data-testid="profile-avatar" />,
  ProfileAvatarPicker: () => <div data-testid="avatar-picker" />,
}));

import AvatarDropdown from "./AvatarDropdown";
import { authApi } from "../api/modules/auth";

const user = {
  id: 1,
  username: "ada",
  role: "user",
  display_name: "Ada",
  locale: "zh",
};

async function openSettings() {
  const view = userEvent.setup();
  render(<AvatarDropdown user={user} placement="sidebar" />);
  await view.click(screen.getByRole("button", { name: /Ada/ }));
  await view.click(screen.getByRole("button", { name: "account.settings" }));
  return view;
}

describe("AvatarDropdown personal settings", () => {
  it("edits the display name inline on double click (max 6 chars)", async () => {
    const view = userEvent.setup();
    render(<AvatarDropdown user={user} placement="sidebar" />);
    await view.click(screen.getByRole("button", { name: /Ada/ }));
    await view.click(screen.getByRole("button", { name: "account.settings" }));

    // 双击身份行显示名进入行内编辑，限 6 字符
    const nameEl = await waitFor(() => {
      const el = document.querySelector(
        "[class*='settingsIdentityNameEditable']",
      );
      expect(el).toBeTruthy();
      return el as HTMLElement;
    });
    await view.dblClick(nameEl);
    const input = screen.getByDisplayValue("Ada");
    expect(input).toHaveAttribute("maxlength", "6");

    await view.clear(input);
    await view.type(input, "艾达·超长名字测试");
    // 输入被截断到 6 个字符
    expect(input).toHaveValue("艾达·超长名");
    await view.keyboard("{Enter}");

    await waitFor(() =>
      expect(authApi.updateProfile).toHaveBeenCalledWith("艾达·超长名"),
    );
  });

  it("shows display name, login name, and role on one line without a duplicate avatar", async () => {
    await openSettings();

    const identity = await waitFor(() => {
      const handle = screen.getByText("@ada");
      const row = handle.parentElement;
      expect(row).toBeTruthy();
      return row as HTMLElement;
    });

    expect(identity.textContent).toMatch(
      /Ada[\s\S]*@ada[\s\S]*account\.roleUser/,
    );
    expect(identity.querySelector("[data-testid='profile-avatar']")).toBeNull();
    expect(screen.getByTestId("avatar-picker")).toBeInTheDocument();
  });

  it("renders the change-password card inside the settings drawer", async () => {
    await openSettings();

    expect(
      await screen.findByText("account.currentPassword"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "account.changePassword" }),
    ).toBeInTheDocument();
    expect(
      document.querySelector(".ant-drawer-right, .octop-drawer-right"),
    ).toBeTruthy();
  });
});
