import { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Checkbox,
  Drawer,
  Empty,
  Form,
  Input,
  Button,
  Modal,
  Radio,
  Select,
  Spin,
  Switch,
  Tooltip,
} from "antd";
import { Copy, ListIcon, PencilLine, Plus } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { request } from "../../../../api/request";
import { message } from "@/utils/antdMessage";
import { useTranslation } from "react-i18next";
import { skillPackagesApi } from "../../../../api/modules/skillPackages";
import type {
  SkillPackage,
  SkillPackageDetail,
  SkillPackageSkill,
} from "../../../../api/types/skillPackage";
import { useAgent } from "../../../../context/AgentContext";
import { PackageIcon } from "../../../SkillPackages/PackageIcon";
import SkillPackageFormDrawer from "../../../SkillPackages/SkillPackageFormDrawer";
import { OctopEmptyMascot } from "../../../../components/EmptyState";
import StreamSetupGuide from "../../../../components/StreamSetupGuide/StreamSetupGuide";
import { showApiError } from "../../../../utils/showApiToast";
import { createDetailRequestGate } from "../../../../utils/detailRequestGate";
import { supportsHostSkillPackagesFromConfig } from "../../../Experts/components/agentBackendForm";
import { resolveFigurativeSkillIcon } from "../builtinSkillIcon";
import type { SkillSpec } from "../useSkills";
import styles from "../index.module.less";

interface SkillPackagesTabProps {
  agentId: string;
  skills: SkillSpec[];
  fetchSkills: () => Promise<void>;
  toggleEnabled: (skill: SkillSpec) => Promise<boolean>;
}

function resolvePackageSkillIcon(
  packageSkill: SkillPackageSkill,
  installed: SkillSpec | undefined,
): { iconUrl?: string; emoji?: string } {
  const iconUrl = packageSkill.icon_url || installed?.iconUrl || undefined;
  const emoji = packageSkill.emoji || installed?.emoji;
  return { iconUrl, emoji };
}

function PackageSkillIcon({
  iconUrl,
  emoji,
  slug,
  name,
}: {
  iconUrl?: string;
  emoji?: string;
  slug?: string;
  name?: string;
}) {
  if (iconUrl) {
    return (
      <img src={iconUrl} alt="" className={styles.packageSkillRowIconImg} />
    );
  }
  const figurative = resolveFigurativeSkillIcon(slug ?? "", emoji, name, 32);
  if (figurative) {
    return figurative.node;
  }
  if (emoji) {
    return <span className={styles.packageSkillRowEmoji}>{emoji}</span>;
  }
  return <span className={styles.packageSkillRowEmoji}>⚡</span>;
}

export default function SkillPackagesTab({
  agentId,
  skills,
  fetchSkills,
  toggleEnabled,
}: SkillPackagesTabProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { agents } = useAgent();
  const agent = useMemo(
    () => agents.find((row) => row.agent_id === agentId) ?? null,
    [agents, agentId],
  );
  const packagesSupported = supportsHostSkillPackagesFromConfig(
    agent?.config ?? null,
  );
  const [catalog, setCatalog] = useState<SkillPackage[]>([]);
  const [mountedIds, setMountedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [mountingId, setMountingId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailPackage, setDetailPackage] = useState<SkillPackageDetail | null>(
    null,
  );
  const [detailLoading, setDetailLoading] = useState(false);
  // 创建技能包留在个性化页：页内抽屉，不跳转管理页。
  const [createOpen, setCreateOpen] = useState(false);
  const [copyPackage, setCopyPackage] = useState<SkillPackageDetail | null>(
    null,
  );
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copyLoading, setCopyLoading] = useState(false);
  const [copying, setCopying] = useState(false);
  const [selectedCopySlugs, setSelectedCopySlugs] = useState<string[]>([]);
  const [copyOverwrite, setCopyOverwrite] = useState(false);
  // The drawer and the copy modal fetch the same endpoint for different surfaces,
  // so each keeps its own gate: one opening must not invalidate the other.
  const copyRequestGate = useRef(createDetailRequestGate());
  // 详情抽屉同样需要门控:先点的慢请求不能覆盖后点的那一个。
  const detailRequestGate = useRef(createDetailRequestGate());

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    Promise.all([
      skillPackagesApi.list(),
      skillPackagesApi.listMounted(agentId),
    ])
      .then(([packages, mounted]) => {
        if (cancelled) return;
        setCatalog(packages);
        setMountedIds(mounted.package_ids);
      })
      .catch((error) => {
        if (!cancelled) {
          showApiError(error, t("skills.packagesLoadFailed"), t);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [agentId, t]);

  /** Reload catalog + mounts in place (in-page create keeps the tab open). */
  const reloadCatalog = async () => {
    const [packages, mounted] = await Promise.all([
      skillPackagesApi.list(),
      skillPackagesApi.listMounted(agentId),
    ]);
    setCatalog(packages);
    setMountedIds(mounted.package_ids);
  };

  const skillsBySlug = useMemo(
    () => new Map(skills.map((skill) => [skill.slug, skill])),
    [skills],
  );
  const workspaceSlugs = useMemo(
    () =>
      new Set(
        skills
          .filter((skill) => skill.kind === "workspace")
          .map((skill) => skill.slug),
      ),
    [skills],
  );
  const mountedSet = useMemo(() => new Set(mountedIds), [mountedIds]);

  const updateMounts = async (packageIds: string[], touchedId: string) => {
    setMountingId(touchedId);
    try {
      const result = await skillPackagesApi.replaceMounted(agentId, packageIds);
      setMountedIds(result.package_ids);
      await fetchSkills();
    } catch (error) {
      showApiError(error, t("skills.packagesUpdateFailed"), t);
    } finally {
      setMountingId(null);
    }
  };

  const handleToggleMount = (pack: SkillPackage, enabled: boolean) => {
    if (enabled && !packagesSupported) return;
    const next = enabled
      ? [...mountedIds, pack.id]
      : mountedIds.filter((id) => id !== pack.id);
    void updateMounts(next, pack.id);
  };

  const openDetail = async (pack: SkillPackage) => {
    const requestId = detailRequestGate.current.begin();
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailPackage(null);
    try {
      const detail = await skillPackagesApi.get(pack.id);
      if (!detailRequestGate.current.isCurrent(requestId)) return;
      setDetailPackage(detail);
    } catch (error) {
      if (!detailRequestGate.current.isCurrent(requestId)) return;
      showApiError(error, t("skills.packagesLoadFailed"), t);
      setDetailOpen(false);
    } finally {
      if (detailRequestGate.current.isCurrent(requestId)) {
        setDetailLoading(false);
      }
    }
  };

  // 就地编辑包信息(名称/描述/复制策略/允许下载)
  const [editMetaOpen, setEditMetaOpen] = useState(false);
  const [editMetaPack, setEditMetaPack] = useState<SkillPackage | null>(null);
  const [editMetaSaving, setEditMetaSaving] = useState(false);
  const [editMetaForm] = Form.useForm();

  const openEditMeta = (pack: SkillPackage) => {
    setEditMetaPack(pack);
    editMetaForm.setFieldsValue({
      name: pack.name,
      description: pack.description || "",
      copy_policy: pack.copy_policy ?? "snapshot",
      allow_download: pack.allow_download !== false,
    });
    setEditMetaOpen(true);
  };

  const saveEditMeta = async () => {
    const pack = editMetaPack;
    if (!pack) return;
    const values = await editMetaForm.validateFields();
    setEditMetaSaving(true);
    try {
      await skillPackagesApi.update(pack.id, {
        name: values.name,
        description: values.description?.trim() || "",
        copy_policy: values.copy_policy,
        allow_download: values.allow_download,
      });
      message.success(t("skillPackages.updated"));
      setCatalog((prev) =>
        prev.map((p) =>
          p.id === pack.id
            ? {
                ...p,
                name: values.name,
                description: values.description?.trim() || "",
                copy_policy: values.copy_policy,
                allow_download: values.allow_download,
              }
            : p,
        ),
      );
      setEditMetaOpen(false);
      if (detailPackage?.id === pack.id) await openDetail(pack);
    } catch (error) {
      showApiError(error, t("skillPackages.saveFailed"), t);
    } finally {
      setEditMetaSaving(false);
    }
  };

  /** 详情抽屉内的「我的技能」下拉:把当前专家已安装的 workspace 技能加入包 */
  const detailPackageSlugs = new Set(
    (detailPackage?.skills ?? []).map((s) => s.slug),
  );
  const mySkillOptions = skills.filter(
    (s) => s.kind === "workspace" && !detailPackageSlugs.has(s.slug),
  );
  const [addingSkillToPackage, setAddingSkillToPackage] = useState(false);

  const addInstalledSkillToPackage = async (slug: string) => {
    const pack = detailPackage;
    if (!pack) return;
    setAddingSkillToPackage(true);
    try {
      const row = await request<Record<string, unknown>>(
        `/agents/${encodeURIComponent(agentId)}/skills/${encodeURIComponent(
          slug,
        )}`,
        { cache: "no-store" },
      );
      const content = String(row.raw ?? row.body ?? "");
      await skillPackagesApi.createSkill(pack.id, { name: slug, content });
      message.success(t("skillPackages.skillSaved"));
      await openDetail(pack);
    } catch (error) {
      showApiError(error, t("skillPackages.saveFailed"), t);
    } finally {
      setAddingSkillToPackage(false);
    }
  };

  const openCopyModal = async (pack: SkillPackage) => {
    const requestId = copyRequestGate.current.begin();
    setCopyModalOpen(true);
    setCopyLoading(true);
    setCopyPackage(null);
    setSelectedCopySlugs([]);
    setCopyOverwrite(false);
    try {
      const detail = await skillPackagesApi.get(pack.id);
      if (!copyRequestGate.current.isCurrent(requestId)) return;
      setCopyPackage(detail);
      setSelectedCopySlugs(detail.skills.map((skill) => skill.slug));
    } catch (error) {
      if (!copyRequestGate.current.isCurrent(requestId)) return;
      showApiError(error, t("skills.packagesLoadFailed"), t);
      setCopyModalOpen(false);
    } finally {
      if (copyRequestGate.current.isCurrent(requestId)) {
        setCopyLoading(false);
      }
    }
  };

  const handleCopySkills = async () => {
    if (!copyPackage || selectedCopySlugs.length === 0) {
      message.warning(t("skills.selectAtLeastOneSkill"));
      return;
    }
    setCopying(true);
    try {
      const result = await skillPackagesApi.copyToWorkspace(
        agentId,
        copyPackage.id,
        {
          skill_slugs: selectedCopySlugs,
          overwrite: copyOverwrite,
        },
      );
      await fetchSkills();
      message.success(
        t("skills.copySkillsSuccess", { count: result.copied.length }),
      );
      setCopyModalOpen(false);
    } catch (error) {
      showApiError(error, t("skills.copySkillsFailed"), t);
    } finally {
      setCopying(false);
    }
  };

  if (loading) {
    return <Spin className={styles.skillPackagesLoading} />;
  }

  if (catalog.length === 0 && mountedIds.length === 0) {
    return (
      <>
        <StreamSetupGuide
          wide
          plain
          icon={<OctopEmptyMascot />}
          title={t("skills.packagesEmptyTitle")}
          description={t("skills.packagesEmptyDesc")}
          steps={[
            {
              label: t("skills.packagesEmptyStepCreate"),
              detail: t("skills.packagesEmptyStepCreateDetail"),
            },
            {
              label: t("skills.packagesEmptyStepAdd"),
              detail: t("skills.packagesEmptyStepAddDetail"),
            },
            {
              label: t("skills.packagesEmptyStepMount"),
              detail: t("skills.packagesEmptyStepMountDetail"),
            },
          ]}
          primaryAction={{
            label: t("skills.openSkillPackages"),
            onClick: () => navigate("/skill-packages"),
            icon: <Plus size={14} />,
          }}
          secondaryAction={{
            label: t("skillPackages.createPackage"),
            onClick: () => setCreateOpen(true),
            icon: <Plus size={14} />,
          }}
        />
        <SkillPackageFormDrawer
          open={createOpen}
          onClose={() => setCreateOpen(false)}
          onSaved={async () => {
            setCreateOpen(false);
            await reloadCatalog();
          }}
        />
      </>
    );
  }

  const catalogIds = new Set(catalog.map((pack) => pack.id));
  const lostIds = mountedIds.filter((id) => !catalogIds.has(id));

  const detailMounted =
    detailPackage != null && mountedSet.has(detailPackage.id);

  return (
    <div className={styles.tabContent}>
      <div className={styles.tabHeader}>
        <Tooltip title={t("skillPackages.createPackage")}>
          <button
            type="button"
            className={styles.plusBtn}
            aria-label={t("skillPackages.createPackage")}
            onClick={() => setCreateOpen(true)}
          >
            <Plus size={15} />
          </button>
        </Tooltip>
      </div>

      <div className={styles.skillsGrid}>
        {catalog.map((pack) => {
          const mounted = mountedSet.has(pack.id);
          return (
            <div key={pack.id} className={styles.skillCard}>
              <div className={styles.cardBody}>
                <div className={styles.cardHeader}>
                  <div
                    className={styles.iconWrapper}
                    style={{
                      color: "#8B5CF6",
                      backgroundColor: "#8B5CF618",
                    }}
                  >
                    <PackageIcon
                      iconUrl={pack.icon_url}
                      iconName={pack.icon_name}
                      size={22}
                      imageClassName={styles.packageIconImage}
                    />
                  </div>
                  <div className={styles.cardMeta}>
                    <div className={styles.cardTitle}>{pack.name}</div>
                    <div className={styles.cardBadges}>
                      <span className={styles.builtinBadge}>
                        {t("skillPackages.skillCount", {
                          count: pack.skill_count,
                        })}
                      </span>
                      {mounted ? (
                        <span className={styles.enabledBadge}>
                          ✓ {t("common.enabled")}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div
                    className={styles.packageCardSwitch}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Switch
                      checked={mounted}
                      disabled={!packagesSupported && !mounted}
                      loading={mountingId === pack.id}
                      onChange={(checked) => handleToggleMount(pack, checked)}
                      aria-label={
                        mounted
                          ? t("skills.unmountPackage")
                          : t("skills.mountPackage")
                      }
                    />
                  </div>
                </div>

                <div
                  className={styles.cardDesc}
                  title={pack.description || undefined}
                >
                  {pack.description || t("skills.noDescription")}
                </div>

                <div className={styles.cardFooter}>
                  <button
                    type="button"
                    className={styles.detailBtn}
                    onClick={(e) => {
                      e.stopPropagation();
                      openEditMeta(pack);
                    }}
                  >
                    <PencilLine size={14} />
                    {t("common.edit")}
                  </button>
                  <button
                    type="button"
                    className={styles.detailBtn}
                    onClick={(e) => {
                      e.stopPropagation();
                      void openDetail(pack);
                    }}
                  >
                    <ListIcon size={14} />
                    {t("skills.packageSkillList")}
                  </button>
                  <div
                    className={styles.footerActions}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className={styles.detailBtn}
                      disabled={pack.can_copy === false}
                      title={
                        pack.can_copy === false
                          ? t("skills.copyDenied")
                          : undefined
                      }
                      onClick={() => void openCopyModal(pack)}
                    >
                      <Copy size={14} />
                      {t("skills.copySkills")}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className={styles.alertsBottom}>
        {lostIds.length > 0 ? (
          <Alert
            type="warning"
            showIcon
            className={styles.packageMountAlert}
            message={t("skills.packagesLostAccess", {
              ids: lostIds.join(", "),
            })}
          />
        ) : null}
        {packagesSupported ? (
          <p className={styles.packageMountHint}>
            {t("skills.mountBackendHint")}
          </p>
        ) : (
          <Alert
            type="info"
            showIcon
            className={styles.packageMountAlert}
            message={t("skills.skillPackagesUnsupportedHint")}
          />
        )}
      </div>

      <Drawer
        title={t("skillPackages.editPackage")}
        open={editMetaOpen}
        onClose={() => setEditMetaOpen(false)}
        width={window.innerWidth < 768 ? "100%" : 480}
        destroyOnHidden
        footer={
          <div className={styles.drawerFooter ?? styles.cardFooter}>
            <Button onClick={() => setEditMetaOpen(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              type="primary"
              loading={editMetaSaving}
              onClick={() => void saveEditMeta()}
            >
              {t("common.save")}
            </Button>
          </div>
        }
      >
        <Form form={editMetaForm} layout="vertical" requiredMark={false}>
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
            <Input />
          </Form.Item>
          <Form.Item
            name="description"
            label={t("skillPackages.packageDescription")}
          >
            <Input.TextArea rows={3} />
          </Form.Item>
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
              onChange={(e) =>
                editMetaForm.setFieldValue(
                  "allow_download",
                  e.target.value === "snapshot",
                )
              }
            />
          </Form.Item>
          <Form.Item
            name="allow_download"
            label={t("skillPackages.allowDownload")}
            valuePropName="checked"
            extra={t("skillPackages.allowDownloadHint")}
          >
            <Switch />
          </Form.Item>
        </Form>
      </Drawer>

      <Drawer
        title={detailPackage?.name ?? t("skills.skillPackages")}
        open={detailOpen}
        onClose={() => {
          detailRequestGate.current.begin();
          setDetailOpen(false);
          setDetailPackage(null);
        }}
        width={480}
        destroyOnHidden
      >
        {detailLoading ? (
          <Spin className={styles.skillPackagesLoading} />
        ) : !detailPackage ? null : (
          <>
            {detailPackage.description ? (
              <p className={styles.packageDetailDesc}>
                {detailPackage.description}
              </p>
            ) : null}
            {!detailMounted ? (
              <p className={styles.packageDetailHint}>
                {t("skills.mountPackageToToggleSkills")}
              </p>
            ) : null}
            {/* 从我的技能添加:始终显示,选项为空时无可添加项 */}
            <Select
              placeholder={t("skillPackages.addFromMySkills")}
              value={null}
              loading={addingSkillToPackage}
              style={{ width: "100%", marginBottom: 12 }}
              options={mySkillOptions.map((s) => ({
                value: s.slug,
                label: s.name,
              }))}
              optionRender={(opt) => {
                const skill = mySkillOptions.find((x) => x.slug === opt.value);
                return (
                  <span
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <span style={{ fontSize: 15 }}>{skill?.emoji || "✨"}</span>
                    <span>{skill?.name ?? opt.value}</span>
                  </span>
                );
              }}
              onChange={(slug) => void addInstalledSkillToPackage(String(slug))}
            />
            {detailPackage.skills.length === 0 ? (
              <StreamSetupGuide
                plain
                icon={<OctopEmptyMascot />}
                title={t("skillPackages.emptySkillsTitle")}
                description={t("skillPackages.emptySkillsDesc")}
                steps={[
                  {
                    label: t("skillPackages.emptySkillsStepAdd"),
                    detail: t("skillPackages.emptySkillsStepAddDetail"),
                  },
                  {
                    label: t("skillPackages.emptySkillsStepMarket"),
                    detail: t("skillPackages.emptySkillsStepMarketDetail"),
                  },
                  {
                    label: t("skillPackages.emptySkillsStepMount"),
                    detail: t("skillPackages.emptySkillsStepMountDetail"),
                  },
                ]}
                primaryAction={{
                  label: t("skills.openSkillPackages"),
                  onClick: () => navigate("/skill-packages"),
                  icon: <Plus size={14} />,
                }}
              />
            ) : (
              <div className={styles.packageSkillRowList}>
                {detailPackage.skills.map((packageSkill) => {
                  const installed = skillsBySlug.get(packageSkill.slug);
                  const { iconUrl, emoji } = resolvePackageSkillIcon(
                    packageSkill,
                    installed,
                  );
                  const displayName = packageSkill.name || packageSkill.slug;
                  const figurative = resolveFigurativeSkillIcon(
                    packageSkill.slug,
                    emoji,
                    displayName,
                    32,
                  );
                  const displayDesc =
                    packageSkill.description || t("skills.noDescription");
                  const shadows = workspaceSlugs.has(packageSkill.slug);
                  const canToggle = detailMounted && !!installed && !shadows;

                  return (
                    <div key={packageSkill.slug}>
                      <div className={styles.packageSkillRow}>
                        <div className={styles.packageSkillRowMain}>
                          <div
                            className={styles.packageSkillRowIcon}
                            style={{
                              color: "#059669",
                              background:
                                iconUrl || figurative
                                  ? "transparent"
                                  : "#0596691a",
                            }}
                          >
                            <PackageSkillIcon
                              iconUrl={iconUrl}
                              emoji={emoji}
                              slug={packageSkill.slug}
                              name={displayName}
                            />
                          </div>
                          <div className={styles.packageSkillRowMeta}>
                            <div className={styles.packageSkillRowLabel}>
                              {displayName}
                            </div>
                            <div
                              className={styles.packageSkillRowDesc}
                              title={displayDesc}
                            >
                              {displayDesc}
                            </div>
                          </div>
                        </div>
                        <div className={styles.packageSkillRowAction}>
                          <Switch
                            size="small"
                            checked={installed?.enabled ?? true}
                            disabled={!canToggle}
                            onChange={() => {
                              if (canToggle && installed) {
                                void toggleEnabled(installed);
                              }
                            }}
                          />
                        </div>
                      </div>
                      {shadows ? (
                        <small className={styles.packageConflictHint}>
                          {t("skills.packageConflictHint", {
                            slug: packageSkill.slug,
                          })}
                        </small>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </Drawer>

      <Modal
        title={t("skills.copyPackageSkillsTitle", {
          name: copyPackage?.name ?? "",
        })}
        open={copyModalOpen}
        onCancel={() => setCopyModalOpen(false)}
        onOk={() => void handleCopySkills()}
        okText={t("skills.copySkills")}
        confirmLoading={copying}
        okButtonProps={{
          disabled: copyLoading || selectedCopySlugs.length === 0,
        }}
        destroyOnHidden
      >
        <Alert
          type="info"
          showIcon
          className={styles.skillTransferAlert}
          message={t("skills.copySnapshotWarning")}
        />
        {copyLoading ? (
          <Spin className={styles.skillPackagesLoading} />
        ) : copyPackage?.skills.length ? (
          <Checkbox.Group
            value={selectedCopySlugs}
            onChange={(values) =>
              setSelectedCopySlugs(values.map((value) => String(value)))
            }
            className={styles.skillTransferList}
          >
            {copyPackage.skills.map((skill) => (
              <Checkbox key={skill.slug} value={skill.slug}>
                <span className={styles.skillTransferSkillName}>
                  {skill.name || skill.slug}
                </span>
                <span className={styles.skillTransferSkillSlug}>
                  {skill.slug}
                </span>
              </Checkbox>
            ))}
          </Checkbox.Group>
        ) : (
          <Empty description={t("skillPackages.emptySkills")} />
        )}
        {!copyLoading && copyPackage?.skills.length ? (
          <Checkbox
            checked={copyOverwrite}
            onChange={(event) => setCopyOverwrite(event.target.checked)}
          >
            {t("skills.overwriteExisting")}
          </Checkbox>
        ) : null}
      </Modal>

      <SkillPackageFormDrawer
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onSaved={async () => {
          setCreateOpen(false);
          await reloadCatalog();
        }}
      />
    </div>
  );
}
