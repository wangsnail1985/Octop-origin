import { useEffect, useState } from "react";
import { Button, Drawer, Form, Input, Radio, Switch, Typography } from "antd";
import { useTranslation } from "react-i18next";

import { message } from "@/utils/antdMessage";
import { skillPackagesApi } from "../../api/modules/skillPackages";
import type { SkillPackage } from "../../api/types/skillPackage";
import type { ResourceVisibilityMode } from "../../api/modules/userGroups";
import {
  isUploadedAvatarUrl,
  ResourceAvatarPicker,
  avatarPickerStyles,
  SKILL_PACKAGE_AVATAR_PRESETS,
} from "../../components/AvatarPicker";
import { TextAssistBar } from "../../components/TextAssistBar";
import {
  ResourceVisibilityFields,
  ResourceVisibilityGate,
  useMySyncGroupId,
} from "../../components/ResourceVisibilityFields";
import { useIsMobile } from "../../hooks/useIsMobile";
import { apiErrorMessage } from "../../utils/apiError";
import styles from "./index.module.less";

export type SkillPackageFormValues = {
  name: string;
  description?: string;
  icon_name?: string;
  icon_url?: string;
  shared?: boolean;
  copy_policy?: "snapshot" | "lock" | "deny";
  allow_download?: boolean;
  can_download?: boolean;
};

interface SkillPackageFormDrawerProps {
  open: boolean;
  /** Package being edited; ``null`` opens the create form. */
  editing?: SkillPackage | null;
  onClose: () => void;
  /** Called after a successful create/update so the caller can refresh. */
  onSaved: (pack: SkillPackage) => void | Promise<void>;
  /** Show the "what is a package" hint paragraph (management page does). */
  showCreateHint?: boolean;
}

/**
 * Create/edit skill-package drawer, shared by the management page and the
 * Personalization → Skill packages tab so creating a package never has to
 * leave the current page.
 */
export default function SkillPackageFormDrawer({
  open,
  editing = null,
  onClose,
  onSaved,
  showCreateHint = false,
}: SkillPackageFormDrawerProps) {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const [form] = Form.useForm<SkillPackageFormValues>();
  const iconName = Form.useWatch("icon_name", form);
  const iconUrl = Form.useWatch("icon_url", form);
  const [visibility, setVisibility] = useState<ResourceVisibilityMode>("all");
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const mySyncGroupId = useMySyncGroupId();

  const editingId = editing?.id ?? null;

  useEffect(() => {
    if (!open) return;
    setPendingAvatarFile(null);
    if (editing) {
      form.setFieldsValue({
        name: editing.name,
        description: editing.description,
        icon_name: editing.icon_name,
        icon_url: editing.icon_url,
        copy_policy: editing.copy_policy ?? "snapshot",
        allow_download: editing.allow_download !== false,
      });
      const isDepartmentShare =
        editing.visibility === "groups" &&
        mySyncGroupId != null &&
        (editing.group_ids ?? []).length === 1 &&
        editing.group_ids?.[0] === mySyncGroupId;
      setVisibility(
        !editing.shared || editing.visibility === "owner"
          ? "owner"
          : isDepartmentShare
          ? "department"
          : editing.visibility === "groups"
          ? "groups"
          : "all",
      );
      setGroupIds(
        editing.shared && editing.visibility === "groups" && !isDepartmentShare
          ? editing.group_ids ?? []
          : [],
      );
      return;
    }
    form.setFieldsValue({
      name: "",
      description: "",
      icon_name: "package",
      icon_url: "",
      copy_policy: "snapshot",
      allow_download: true,
    });
    setVisibility("owner");
    setGroupIds([]);
    // Reset only when the drawer opens or switches target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, editingId]);

  const save = async () => {
    const values = await form.validateFields();
    if (visibility === "groups" && groupIds.length === 0) {
      message.error(t("resourceVisibility.needGroup"));
      return;
    }
    const payload = {
      ...values,
      // Blob previews are local-only; upload runs after create/update.
      icon_url: pendingAvatarFile
        ? ""
        : values.icon_url?.startsWith("blob:")
        ? ""
        : values.icon_url?.trim() || "",
      shared: visibility !== "owner",
      visibility,
      group_ids: visibility === "groups" ? groupIds : [],
    };
    setSaving(true);
    try {
      let next = editingId
        ? await skillPackagesApi.update(editingId, payload)
        : await skillPackagesApi.create(payload);
      if (pendingAvatarFile) {
        try {
          const uploaded = await skillPackagesApi.uploadAvatar(
            next.id,
            pendingAvatarFile,
          );
          next = { ...next, icon_url: uploaded.icon_url };
        } catch {
          message.warning(t("skillPackages.avatarUploadLater"));
        }
      }
      setPendingAvatarFile(null);
      message.success(
        t(editingId ? "skillPackages.updated" : "skillPackages.created"),
      );
      await onSaved(next);
    } catch (error) {
      message.error(apiErrorMessage(error, t("skillPackages.saveFailed"), t));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer
      title={t(
        editingId ? "skillPackages.editPackage" : "skillPackages.createPackage",
      )}
      open={open}
      onClose={onClose}
      width={isMobile ? "100%" : 480}
      destroyOnHidden
      className={styles.packageDrawer}
      footer={
        <div className={styles.drawerFooter}>
          <Button onClick={onClose}>{t("common.cancel")}</Button>
          <Button
            type="primary"
            loading={saving}
            onClick={() => void save().catch(() => undefined)}
          >
            {t(editingId ? "common.save" : "common.create")}
          </Button>
        </div>
      }
    >
      {!editingId && showCreateHint ? (
        <Typography.Paragraph type="secondary" style={{ marginTop: 0 }}>
          {t("skillPackages.createPackageHint")}
        </Typography.Paragraph>
      ) : null}
      <Form
        form={form}
        layout="vertical"
        className={styles.packageForm}
        requiredMark={false}
        onValuesChange={(changed) => {
          if (!("copy_policy" in changed)) return;
          form.setFieldValue(
            "allow_download",
            changed.copy_policy === "snapshot",
          );
        }}
      >
        <Form.Item name="icon_name" hidden>
          <Input />
        </Form.Item>
        <Form.Item name="icon_url" hidden>
          <Input />
        </Form.Item>
        <Form.Item
          label={t("skillPackages.iconName")}
          className={avatarPickerStyles.formItem}
        >
          <ResourceAvatarPicker
            imageUrl={
              iconUrl?.trim() &&
              (isUploadedAvatarUrl(iconUrl) ||
                Boolean(pendingAvatarFile) ||
                iconUrl.startsWith("blob:") ||
                /^https?:\/\//i.test(iconUrl))
                ? iconUrl
                : null
            }
            presetId={iconName || null}
            presets={SKILL_PACKAGE_AVATAR_PRESETS}
            disabled={avatarBusy}
            onPick={(file) => {
              if (editingId) {
                void (async () => {
                  setAvatarBusy(true);
                  try {
                    const result = await skillPackagesApi.uploadAvatar(
                      editingId,
                      file,
                    );
                    form.setFieldsValue({ icon_url: result.icon_url });
                    setPendingAvatarFile(null);
                  } catch (err) {
                    message.error(
                      apiErrorMessage(err, t("experts.avatarUploadFailed"), t),
                    );
                    throw err;
                  } finally {
                    setAvatarBusy(false);
                  }
                })();
                return;
              }
              setPendingAvatarFile(file);
              form.setFieldsValue({ icon_url: URL.createObjectURL(file) });
            }}
            onSelectPreset={(presetId) => {
              void (async () => {
                setPendingAvatarFile(null);
                const nextName = presetId ?? "package";
                if (editingId && isUploadedAvatarUrl(iconUrl)) {
                  setAvatarBusy(true);
                  try {
                    await skillPackagesApi.deleteAvatar(editingId);
                  } catch {
                    // Preset still applied locally / on save.
                  } finally {
                    setAvatarBusy(false);
                  }
                }
                form.setFieldsValue({ icon_name: nextName, icon_url: "" });
              })();
            }}
            onRemove={
              iconUrl || pendingAvatarFile
                ? () => {
                    void (async () => {
                      setPendingAvatarFile(null);
                      if (editingId && isUploadedAvatarUrl(iconUrl)) {
                        setAvatarBusy(true);
                        try {
                          await skillPackagesApi.deleteAvatar(editingId);
                        } catch (err) {
                          message.error(
                            apiErrorMessage(
                              err,
                              t("experts.avatarRemoveFailed"),
                              t,
                            ),
                          );
                        } finally {
                          setAvatarBusy(false);
                        }
                      }
                      form.setFieldsValue({ icon_url: "" });
                    })();
                  }
                : undefined
            }
          />
        </Form.Item>
        <Form.Item
          name="name"
          label={t("skillPackages.packageName")}
          rules={[
            {
              required: true,
              whitespace: true,
              message: t("skillPackages.packageNameRequired"),
            },
          ]}
        >
          <Input
            autoFocus
            placeholder={t("skillPackages.packageNamePlaceholder")}
          />
        </Form.Item>
        <Form.Item
          name="description"
          label={t("skillPackages.packageDescription")}
          className={styles.textAssistField}
        >
          <Input.TextArea
            autoSize={{ minRows: 2, maxRows: 5 }}
            placeholder={t("skillPackages.packageDescriptionPlaceholder")}
          />
        </Form.Item>
        <TextAssistBar
          kind="skill_package.description"
          getName={() => String(form.getFieldValue("name") ?? "")}
          getText={() => String(form.getFieldValue("description") ?? "")}
          onApply={(text) => form.setFieldsValue({ description: text })}
        />
        <Form.Item
          name="copy_policy"
          label={t("skillPackages.copyPolicy")}
          tooltip={t("skillPackages.copyPolicyHint")}
        >
          <Radio.Group
            options={[
              {
                value: "snapshot",
                label: t("skillPackages.copyPolicySnapshot"),
              },
              { value: "lock", label: t("skillPackages.copyPolicyLock") },
              { value: "deny", label: t("skillPackages.copyPolicyDeny") },
            ]}
          />
        </Form.Item>
        <Form.Item
          name="allow_download"
          label={t("skillPackages.allowDownload")}
          tooltip={t("skillPackages.allowDownloadHint")}
          valuePropName="checked"
        >
          <Switch />
        </Form.Item>
        <ResourceVisibilityGate
          allowOwner
          allowDepartment
          visibility={visibility}
        >
          <div className={styles.formOptions}>
            <div className={styles.formOptionRowVisibility}>
              <div className={styles.formOptionCopy}>
                <span className={styles.switchLabel}>
                  {t("resourceVisibility.label")}
                </span>
                <span className={styles.formOptionHint}>
                  {t("skillPackages.visibilityHint")}
                </span>
              </div>
              <ResourceVisibilityFields
                allowOwner
                allowDepartment
                visibility={visibility}
                groupIds={groupIds}
                onChange={(next: {
                  visibility: ResourceVisibilityMode;
                  groupIds: string[];
                }) => {
                  setVisibility(next.visibility);
                  setGroupIds(
                    next.visibility === "groups" ? next.groupIds : [],
                  );
                }}
              />
            </div>
          </div>
        </ResourceVisibilityGate>
      </Form>
    </Drawer>
  );
}
