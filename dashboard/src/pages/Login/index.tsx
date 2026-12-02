import { useState, useEffect, useRef, useCallback } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Input, Button, Checkbox } from "antd";
import { message } from "@/utils/antdMessage";

import { Fingerprint, Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { clearAuthToken, setAuthToken } from "../../api";
import {
  authApi,
  isMfaChallenge,
  type LdapStatus,
  type MfaChallengeResponse,
  type MfaMethod,
} from "../../api/modules/auth";
import { apiErrorMessage } from "../../utils/apiError";
import { publicUrl } from "../../utils/publicUrl";
import { refreshServerLabels } from "../../i18n";
import { applyUserLocale, applyGuestLocale } from "../../utils/locale";
import {
  isSsoPopup,
  isSsoPopupMessage,
  notifySsoOpener,
} from "../../utils/ssoPopup";
import {
  isWebAuthnAvailable,
  isWebAuthnIpHost,
  webauthnErrorMessage,
  webauthnGet,
} from "../../utils/webauthn";
import CaptchaField, { type CaptchaFieldHandle } from "./CaptchaField";
import ForgotPasswordModal from "./ForgotPasswordModal";
import { type PublicCaptchaConfig } from "./captchaAdapters";
import styles from "./Login.module.less";
import {
  desktopLocalAutoLoginHeld,
  isLocalDesktopUser,
  releaseDesktopLocalAutoLogin,
  renewDesktopSession,
} from "../../api/desktopSession";
import { isDesktopShell } from "../../utils/desktopBridge";

// Per page load, not per mount: the point is to stop a renew/refuse cycle from
// ping-ponging between /login and /chat.
let desktopAutoLoginTried = false;

type MfaStepMode = "totp" | "recovery" | "passkey";

function defaultMfaMode(methods: MfaMethod[]): MfaStepMode {
  // Prefer the factor the user actually enrolled; recovery is a fallback only.
  if (methods.includes("totp")) return "totp";
  if (methods.includes("webauthn")) return "passkey";
  if (methods.includes("recovery")) return "recovery";
  return "totp";
}

function mfaHintKey(methods: MfaMethod[], mode: MfaStepMode): string {
  if (mode === "passkey") return "login.mfaHintPasskey";
  if (mode === "recovery") return "login.mfaHintRecovery";
  if (methods.includes("webauthn") || methods.includes("recovery")) {
    return "login.mfaHint";
  }
  return "login.mfaHintTotp";
}

/** Full-page light futuristic city backdrop from the design package. */
function Backdrop() {
  return (
    <div
      className={styles.art}
      style={{ backgroundImage: `url("${publicUrl("login/bg.webp")}")` }}
      aria-hidden="true"
    />
  );
}

function BrandMark({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <header className={styles.brand}>
      <img
        className={styles.brandLogo}
        src={publicUrl("login/logo.png")}
        alt={title}
      />
      <div className={styles.brandText}>
        <span className={styles.brandTitle}>{title}</span>
        <span className={styles.brandSub}>{subtitle}</span>
      </div>
    </header>
  );
}

function HeroCopy({
  org,
  platform,
  brandName,
}: {
  org: string;
  platform: string;
  brandName: string;
}) {
  return (
    <section className={styles.hero} aria-label={platform}>
      <p className={styles.heroOrg}>{org}</p>
      <h1 className={styles.heroPlatform}>{platform}</h1>
      <img
        className={styles.heroDivider}
        src={publicUrl("login/divider.png")}
        alt=""
        aria-hidden="true"
      />
      <p className={styles.heroSub}>{brandName}</p>
    </section>
  );
}

export default function LoginPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [loading, setLoading] = useState(false);
  const [ldap, setLdap] = useState<LdapStatus | null>(null);
  const [captchaReady, setCaptchaReady] = useState(false);
  const [captchaResetKey, setCaptchaResetKey] = useState(0);
  const [showForgotHelp, setShowForgotHelp] = useState(false);
  const [showCreateLocal, setShowCreateLocal] = useState(false);
  const [localAccountExists, setLocalAccountExists] = useState(false);
  const [localLoading, setLocalLoading] = useState(false);
  const [captcha, setCaptcha] = useState<PublicCaptchaConfig>({
    provider: "slider",
  });
  const captchaRef = useRef<CaptchaFieldHandle>(null);

  // MFA challenge — mfa_token stays in React state only (never localStorage).
  const [mfaChallenge, setMfaChallenge] = useState<MfaChallengeResponse | null>(
    null,
  );
  const [mfaMode, setMfaMode] = useState<MfaStepMode>("totp");
  const [mfaCode, setMfaCode] = useState("");
  const [passkeyAvailable] = useState(() => isWebAuthnAvailable());
  const [passkeyIpHost] = useState(() => isWebAuthnIpHost());
  const [passwordlessLogin, setPasswordlessLogin] = useState(false);

  useEffect(() => {
    void applyGuestLocale();
  }, []);

  // Desktop: landing here does not mean a signed-out user. The shell holds a
  // device credential and the wizard minted a password no human ever types, so
  // try a refresh before showing a form nobody can fill in. Runs once per page
  // load, so a server that keeps refusing cannot bounce us in a loop.
  useEffect(() => {
    if (desktopAutoLoginTried) return;
    desktopAutoLoginTried = true;
    // Logout of the local account sets this so the form stays up for other
    // accounts. The flag dies with the window; the next launch can enter again.
    if (desktopLocalAutoLoginHeld()) return;
    let cancelled = false;
    void renewDesktopSession().then((issued) => {
      if (
        cancelled ||
        !issued?.access_token ||
        !isLocalDesktopUser(issued.access_token)
      ) {
        return;
      }
      setAuthToken(issued.access_token, true);
      navigate("/chat", { replace: true });
    });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  useEffect(() => {
    let cancelled = false;
    authApi
      .getAuthStatus()
      .then((status) => {
        if (cancelled) return;
        if (status.setup_required) {
          clearAuthToken();
          navigate("/setup", { replace: true });
          return;
        }
        if (isDesktopShell()) {
          setShowCreateLocal(true);
          setLocalAccountExists(status.local_account);
        }
        // Only probe captcha after setup is done — otherwise lockdown 503s.
        authApi
          .getLdapStatus()
          .then((next) => {
            if (!cancelled) setLdap(next);
          })
          .catch(() => {});
        authApi
          .getPasskeyLoginStatus()
          .then((next) => {
            if (!cancelled) {
              setPasswordlessLogin(next.passwordless_login === true);
            }
          })
          .catch(() => {});
        authApi
          .getCaptcha()
          .then((next) => {
            if (!cancelled) setCaptcha(next);
          })
          .catch(() => {
            if (!cancelled) setCaptcha({ provider: "slider" });
          });
      })
      .catch(() => {
        // Backend unreachable — let the user attempt login and show a real
        // error from the request itself; redirecting blindly to /setup
        // would mask the actual problem.
      });
    return () => {
      cancelled = true;
    };
  }, [navigate]);

  useEffect(() => {
    const code = searchParams.get("oidc_error");
    if (!code) return;
    if (notifySsoOpener({ ok: false, error: code })) return;
    message.error(
      t(`login.oidcError.${code}`, {
        defaultValue: t("login.oidcError.generic"),
      }),
    );
    navigate("/login", { replace: true });
  }, [navigate, searchParams, t]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (!isSsoPopupMessage(event, window.location.origin) || !event.data.ok) {
        if (
          isSsoPopupMessage(event, window.location.origin) &&
          !event.data.ok
        ) {
          const code = event.data.error || "generic";
          message.error(
            t(`login.oidcError.${code}`, {
              defaultValue: t("login.oidcError.generic"),
            }),
          );
        }
        return;
      }
      if (event.data.access_token) {
        setAuthToken(event.data.access_token, event.data.remember ?? true);
      }
      window.location.replace(event.data.redirect || "/chat");
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [t]);

  const resetCaptcha = () => {
    setCaptchaReady(false);
    setCaptchaResetKey((k) => k + 1);
  };

  const finishLogin = useCallback(
    async (accessToken: string, locale: string | null | undefined) => {
      setAuthToken(accessToken, remember);
      setMfaChallenge(null);
      setMfaCode("");
      const applied = await applyUserLocale(locale);
      void refreshServerLabels(applied);
      navigate("/chat", { replace: true });
    },
    [navigate, remember],
  );

  const clearMfaStep = () => {
    setMfaChallenge(null);
    setMfaCode("");
    setPassword("");
    resetCaptcha();
  };

  const handleLocalAccount = async () => {
    if (!localAccountExists) {
      navigate("/setup?localAccount=1");
      return;
    }
    setLocalLoading(true);
    try {
      releaseDesktopLocalAutoLogin();
      const issued = await renewDesktopSession();
      if (!issued?.access_token || !isLocalDesktopUser(issued.access_token)) {
        message.error(t("login.localSignInFailed"));
        return;
      }
      setAuthToken(issued.access_token, true);
      navigate("/chat", { replace: true });
    } finally {
      setLocalLoading(false);
    }
  };

  const handleLogin = async () => {
    if (!username || !password || !captchaReady) return;
    setLoading(true);
    try {
      const token = await captchaRef.current?.getToken();
      const res = await authApi.login(username, password, token);
      if (isMfaChallenge(res)) {
        setMfaChallenge(res);
        setMfaMode(defaultMfaMode(res.methods));
        setMfaCode("");
        setPassword("");
        return;
      }
      await finishLogin(res.access_token, res.user.locale);
    } catch (err) {
      message.error(apiErrorMessage(err, t("login.failed"), t));
      resetCaptcha();
    } finally {
      setLoading(false);
    }
  };

  const handleMfaVerify = async () => {
    if (!mfaChallenge || !mfaCode.trim()) return;
    setLoading(true);
    try {
      const method: MfaMethod = mfaMode === "recovery" ? "recovery" : "totp";
      const res = await authApi.mfaVerify({
        mfa_token: mfaChallenge.mfa_token,
        method,
        code: mfaCode.trim(),
      });
      await finishLogin(res.access_token, res.user.locale);
    } catch (err) {
      message.error(apiErrorMessage(err, t("login.mfaFailed"), t));
    } finally {
      setLoading(false);
    }
  };

  const handleMfaPasskey = async () => {
    if (!mfaChallenge) return;
    if (!passkeyAvailable) {
      message.warning(t("login.mfaPasskeyUnavailable"));
      return;
    }
    if (passkeyIpHost) {
      message.warning(t("apiErrors.WEBAUTHN_INVALID_DOMAIN"));
      return;
    }
    setLoading(true);
    try {
      const options = await authApi.mfaPasskeyOptions(mfaChallenge.mfa_token);
      const credential = await webauthnGet(options);
      const res = await authApi.mfaVerify({
        mfa_token: mfaChallenge.mfa_token,
        method: "webauthn",
        credential,
      });
      await finishLogin(res.access_token, res.user.locale);
    } catch (err) {
      message.error(
        webauthnErrorMessage(err, t) ??
          apiErrorMessage(err, t("login.mfaFailed"), t),
      );
    } finally {
      setLoading(false);
    }
  };

  if (isSsoPopup() && searchParams.get("oidc_error")) {
    return null;
  }

  const brand = (
    <BrandMark title={t("login.brandName")} subtitle={t("login.brandEn")} />
  );
  const hero = (
    <HeroCopy
      org={t("login.heroOrg")}
      platform={t("login.heroPlatform")}
      brandName={t("login.brandName")}
    />
  );

  if (mfaChallenge) {
    const methods = mfaChallenge.methods;
    const showTotp = methods.includes("totp");
    const showRecovery = methods.includes("recovery");
    const showPasskey = methods.includes("webauthn");
    const showCodeField =
      (mfaMode === "totp" && showTotp) ||
      (mfaMode === "recovery" && showRecovery);
    const codeLabel =
      mfaMode === "recovery" ? t("login.mfaRecovery") : t("login.mfaTotp");
    const codePlaceholder =
      mfaMode === "recovery"
        ? t("login.mfaRecoveryPlaceholder")
        : t("login.mfaTotpPlaceholder");

    return (
      <div className={styles.stage}>
        <Backdrop />
        {brand}
        <div className={styles.layout}>
          {hero}
          <section className={styles.card}>
            <div className={styles.cardHeader}>
              <h2 className={styles.cardTitle}>{t("login.mfaTitle")}</h2>
              {mfaChallenge.user_hint ? (
                <p className={styles.cardSubtitle}>{mfaChallenge.user_hint}</p>
              ) : null}
              <p className={styles.cardSubtitle}>
                {t(mfaHintKey(methods, mfaMode))}
              </p>
            </div>

            <div className={styles.form}>
              {showCodeField ? (
                <>
                  <Input
                    prefix={<Lock size={18} className={styles.mfaLockIcon} />}
                    placeholder={codePlaceholder}
                    aria-label={codeLabel}
                    size="large"
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    onPressEnter={() => void handleMfaVerify()}
                    autoFocus
                    autoComplete="one-time-code"
                  />
                  <Button
                    type="primary"
                    size="large"
                    block
                    className={styles.submitBtn}
                    loading={loading}
                    onClick={() => void handleMfaVerify()}
                    disabled={!mfaCode.trim()}
                  >
                    {t("login.mfaVerify")}
                  </Button>
                </>
              ) : null}

              {mfaMode === "passkey" && showPasskey ? (
                <Button
                  type="primary"
                  size="large"
                  block
                  className={styles.submitBtn}
                  icon={<Fingerprint size={18} />}
                  loading={loading}
                  onClick={() => void handleMfaPasskey()}
                >
                  {t("login.mfaUsePasskey")}
                </Button>
              ) : null}

              <div className={styles.linkStack}>
                {showTotp && mfaMode !== "totp" ? (
                  <Button type="link" onClick={() => setMfaMode("totp")}>
                    {t("login.mfaUseTotp")}
                  </Button>
                ) : null}
                {showRecovery && mfaMode !== "recovery" ? (
                  <Button type="link" onClick={() => setMfaMode("recovery")}>
                    {t("login.mfaUseRecovery")}
                  </Button>
                ) : null}
                {showPasskey && mfaMode !== "passkey" ? (
                  <Button
                    type="link"
                    icon={<Fingerprint size={16} />}
                    onClick={() => setMfaMode("passkey")}
                  >
                    {t("login.mfaUsePasskey")}
                  </Button>
                ) : null}
                {showPasskey && !passkeyAvailable ? (
                  <p className={styles.hint}>
                    {t("login.mfaPasskeyUnavailable")}
                  </p>
                ) : null}
                <Button type="link" onClick={clearMfaStep}>
                  {t("login.mfaBack")}
                </Button>
              </div>
            </div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.stage}>
      <Backdrop />
      {brand}

      <div className={styles.layout}>
        {hero}

        <section className={styles.card}>
          <div className={styles.cardHeader}>
            <h2 className={styles.cardTitle}>{t("login.welcomeTitle")}</h2>
            <p className={styles.cardSubtitle}>{t("login.welcomeSubtitle")}</p>
          </div>

          <div className={styles.form}>
            <Input
              prefix={
                <img
                  src={publicUrl("login/icon-user.png")}
                  alt=""
                  aria-hidden="true"
                  className={styles.fieldIcon}
                />
              }
              placeholder={t("login.username")}
              size="large"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete={
                passwordlessLogin ? "username webauthn" : "username"
              }
              name="username"
              autoFocus
            />

            <Input.Password
              prefix={
                <img
                  src={publicUrl("login/icon-password.png")}
                  alt=""
                  aria-hidden="true"
                  className={styles.fieldIcon}
                />
              }
              iconRender={(visible) => (
                <img
                  src={publicUrl(
                    visible
                      ? "login/icon-eye-open.png"
                      : "login/icon-eye-hide.png",
                  )}
                  alt=""
                  aria-hidden="true"
                  className={styles.eyeIcon}
                  style={{ width: 20, height: 20 }}
                />
              )}
              placeholder={t("login.password")}
              size="large"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              onPressEnter={handleLogin}
              autoComplete="current-password"
              name="password"
            />

            {ldap?.enabled && (
              <p className={styles.hint}>
                {t("login.ldapHint", {
                  name: ldap.display_name.trim() || t("adminSso.ldap.kind"),
                })}
              </p>
            )}

            <CaptchaField
              ref={captchaRef}
              config={captcha}
              resetKey={captchaResetKey}
              slideHint={t("login.slideHint")}
              slideVerifiedLabel={t("login.slideVerified")}
              unsupportedLabel={t("login.unsupportedCaptcha")}
              onReadyChange={setCaptchaReady}
            />

            <div className={styles.row}>
              <Checkbox
                className={styles.check}
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              >
                {t("login.remember")}
              </Checkbox>
              <button
                type="button"
                className={styles.link}
                data-testid="login-forgot-password-toggle"
                onClick={() => setShowForgotHelp(true)}
              >
                {t("login.forgotPassword", "Forgot password?")}
              </button>
            </div>

            <Button
              type="primary"
              size="large"
              block
              className={styles.submitBtn}
              loading={loading}
              onClick={handleLogin}
              disabled={!username || !password || !captchaReady}
            >
              {t("login.submit")}
            </Button>

            <ForgotPasswordModal
              open={showForgotHelp}
              onClose={() => setShowForgotHelp(false)}
            />

            {showCreateLocal ? (
              <button
                type="button"
                className={styles.localLink}
                data-testid="login-create-local"
                disabled={localLoading}
                onClick={() => void handleLocalAccount()}
              >
                {t(
                  localAccountExists
                    ? "login.signInLocalAccount"
                    : "login.createLocalAccount",
                )}
              </button>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
