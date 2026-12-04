import { useState } from "react";
import { Button, Drawer, Form, Input } from "antd";
import { Lock, LockOpen } from "lucide-react";
import { useTranslation } from "react-i18next";
import { message } from "@/utils/antdMessage";
import { authApi } from "../api/modules/auth";
import { apiErrorMessage } from "../utils/apiError";
import { useIsMobile } from "../hooks/useIsMobile";
import {
  MIN_PASSWORD_LENGTH,
  passwordPolicyIssue,
} from "../utils/passwordPolicy";
import styles from "./AccountSecurityDrawer.module.less";

const PASSWORD_FIELD_ICON_PROPS = {
  size: 14 as const,
  style: { color: "var(--fn-text-tertiary)" },
};

function ChangePasswordCard() {
  const { t } = useTranslation();
  const [changing, setChanging] = useState(false);
  const [form] = Form.useForm<{
    old_password: string;
    new_password: string;
    confirm: string;
  }>();

  const policyMessage = (issue: ReturnType<typeof passwordPolicyIssue>) => {
    switch (issue) {
      case "same_as_old":
        return t("account.passwordSameAsOld");
      case "too_short":
        return t("account.passwordTooShort", { min: MIN_PASSWORD_LENGTH });
      case "need_letter_and_digit":
        return t("account.passwordNeedLetterAndDigit");
      case "too_common":
        return t("account.passwordTooCommon");
      default:
        return t("account.passwordTooWeak");
    }
  };

  const onFinish = async (values: {
    old_password: string;
    new_password: string;
  }) => {
    setChanging(true);
    try {
      await authApi.changePassword(values.old_password, values.new_password);
      message.success(t("account.passwordChanged"));
      form.resetFields();
    } catch (err) {
      message.error(apiErrorMessage(err, t("account.passwordChangeFailed"), t));
    } finally {
      setChanging(false);
    }
  };

  return (
    <section className={styles.card}>
      <div className={styles.cardLead}>
        <span className={styles.iconWrap} aria-hidden>
          <Lock size={18} strokeWidth={1.75} />
        </span>
        <h3 className={styles.cardTitle}>{t("account.changePassword")}</h3>
      </div>
      <p className={styles.cardDesc}>{t("account.changePasswordHint")}</p>
      <Form
        form={form}
        onFinish={onFinish}
        layout="vertical"
        requiredMark={false}
        className={styles.passwordForm}
      >
        <Form.Item
          name="old_password"
          label={t("account.currentPassword")}
          rules={[
            { required: true, message: t("account.currentPasswordRequired") },
          ]}
        >
          <Input.Password
            autoComplete="current-password"
            prefix={<Lock {...PASSWORD_FIELD_ICON_PROPS} />}
          />
        </Form.Item>
        <Form.Item
          name="new_password"
          label={t("account.newPassword")}
          dependencies={["old_password"]}
          rules={[
            { required: true, message: t("account.newPasswordRequired") },
            ({ getFieldValue }) => ({
              validator(_, value: string) {
                if (!value) return Promise.resolve();
                const issue = passwordPolicyIssue(
                  value,
                  getFieldValue("old_password") as string | undefined,
                );
                if (issue) {
                  return Promise.reject(new Error(policyMessage(issue)));
                }
                return Promise.resolve();
              },
            }),
          ]}
        >
          <Input.Password
            autoComplete="new-password"
            prefix={<Lock {...PASSWORD_FIELD_ICON_PROPS} />}
          />
        </Form.Item>
        <Form.Item
          name="confirm"
          label={t("account.confirmPassword")}
          dependencies={["new_password"]}
          rules={[
            { required: true, message: t("account.confirmPasswordRequired") },
            ({ getFieldValue }) => ({
              validator(_, value: string) {
                if (!value || getFieldValue("new_password") === value) {
                  return Promise.resolve();
                }
                return Promise.reject(new Error(t("account.passwordMismatch")));
              },
            }),
          ]}
        >
          <Input.Password
            autoComplete="new-password"
            prefix={<LockOpen {...PASSWORD_FIELD_ICON_PROPS} />}
          />
        </Form.Item>
        <div className={styles.cardActions}>
          <Button type="primary" htmlType="submit" loading={changing}>
            {t("account.changePassword")}
          </Button>
        </div>
      </Form>
    </section>
  );
}

interface AccountSecurityDrawerProps {
  open: boolean;
  onClose: () => void;
}

/** Account security: password change (MFA management removed by request). */
export default function AccountSecurityDrawer({
  open,
  onClose,
}: AccountSecurityDrawerProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();

  return (
    <Drawer
      title={t("account.security")}
      open={open}
      onClose={onClose}
      placement="right"
      width={isMobile ? "100%" : 520}
      destroyOnHidden
      className={styles.drawer}
    >
      <div className={styles.body}>
        <ChangePasswordCard />
      </div>
    </Drawer>
  );
}
