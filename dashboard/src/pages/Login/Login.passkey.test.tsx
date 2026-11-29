import { act, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

const passkeyStatus = vi.hoisted(() => ({ passwordless_login: false }));

vi.mock("../../context/ThemeContext", () => ({
  useTheme: () => ({ isDark: false }),
}));

vi.mock("../../api/modules/auth", () => ({
  authApi: {
    getAuthStatus: () => Promise.resolve({ setup_required: false }),
    getOauthStatus: () => Promise.resolve({ providers: [] }),
    getCaptcha: () => Promise.resolve({ provider: "none" }),
    getLdapStatus: () => Promise.resolve({ enabled: false, display_name: "" }),
    getPasskeyLoginStatus: () => Promise.resolve({ ...passkeyStatus }),
  },
}));

vi.mock("../../utils/locale", () => ({
  applyGuestLocale: () => Promise.resolve(),
  applyUserLocale: () => Promise.resolve(),
}));

vi.mock("./CaptchaField", () => ({
  default: () => null,
}));

import LoginPage from "./index";

const signIn = /login\.passkeySignIn|使用通行密钥登录|Sign in with a passkey/;
const httpsHint =
  /login\.passkeyHttpsRequired|通行密钥需要安全连接|Passkeys require a secure connection/;

function renderLogin() {
  return render(
    <MemoryRouter>
      <LoginPage />
    </MemoryRouter>,
  );
}

describe("Login passkey entry", () => {
  it("stays hidden when passwordless login is disabled", async () => {
    passkeyStatus.passwordless_login = false;
    renderLogin();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.queryByText(signIn)).not.toBeInTheDocument();
    expect(screen.queryByText(httpsHint)).not.toBeInTheDocument();
  });

  // The redesigned login screen only offers account + password; standalone
  // passkey sign-in is not exposed here (passkeys remain available inside the
  // two-step verification step).
  it("is not offered on the login screen even when the setting is on", async () => {
    passkeyStatus.passwordless_login = true;
    renderLogin();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(screen.queryByText(signIn)).not.toBeInTheDocument();
    expect(screen.queryByText(httpsHint)).not.toBeInTheDocument();
  });
});
