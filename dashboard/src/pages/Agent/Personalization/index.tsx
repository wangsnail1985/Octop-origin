import { useCallback, useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Alert, Empty } from "antd";
import {
  Bot,
  Download,
  Notebook,
  Plus,
  Puzzle,
  Sparkles,
  Waypoints,
  Wrench,
} from "lucide-react";
import PageShell, { pageShellStyles } from "../../../layouts/PageShell";
import AgentSelector from "../../../components/AgentSelector";
import TabBar from "../../../components/TabLabel/TabBar";
import { useAgent } from "../../../context/AgentContext";
import { useIsMobile } from "../../../hooks/useIsMobile";
import { usePathTabs } from "../../../hooks/usePathTabs";
import { useCurrentUser } from "../../../hooks/useCurrentUser";
import {
  PERSONALIZATION_TAB_PERMISSIONS,
  userCanKey,
} from "../../../utils/permissions";
import { isTeamAgent } from "../../../utils/teamAgent";
import SkillsTabs, {
  buildSkillsTabs,
  type SkillsTab,
} from "../Skills/components/SkillsTabs";
import ToolsTabs from "../Tools/ToolsTabs";
import SubagentManager from "../../Experts/components/SubagentManager";
import AgentPluginsPanel from "./components/AgentPluginsPanel";
import MemoryPanel from "../Memory/MemoryPanel";
import ChannelsPanel from "../Channels/ChannelsPanel";
import styles from "./index.module.less";

export type PersonalizationTab =
  | "skills"
  | "subagents"
  | "tools"
  | "plugins"
  | "memory"
  | "channels";

const PERSONALIZATION_TABS = [
  "skills",
  "subagents",
  "tools",
  "plugins",
  "memory",
  "channels",
] as const satisfies readonly PersonalizationTab[];

const TAB_ICONS = {
  skills: Sparkles,
  subagents: Bot,
  tools: Wrench,
  plugins: Puzzle,
  memory: Notebook,
  channels: Waypoints,
} as const;

export default function PersonalizationPage() {
  const { t } = useTranslation();
  const isMobile = useIsMobile();
  const user = useCurrentUser();
  const { activeAgentId, agents } = useAgent();
  const activeAgent = agents.find((a) => a.agent_id === activeAgentId);
  const isAllowed = useCallback(
    (tab: PersonalizationTab) =>
      userCanKey(user, PERSONALIZATION_TAB_PERMISSIONS[tab]),
    [user],
  );
  const defaultTab =
    PERSONALIZATION_TABS.find((tab) => isAllowed(tab)) ?? "skills";

  const { activeTab, handleTabChange, isMounted } = usePathTabs({
    basePath: "/personalization",
    tabs: PERSONALIZATION_TABS,
    storageKey: "octop:personalization:tab",
    defaultTab,
    isAllowed,
  });

  const pathTabs = useMemo(
    () => ({
      value: activeTab,
      onChange: handleTabChange,
      options: PERSONALIZATION_TABS.filter((value) => isAllowed(value)).map(
        (value) => {
          const Icon = TAB_ICONS[value];
          return {
            value,
            label: t(`personalization.tabs.${value}`),
            icon: <Icon size={14} strokeWidth={2} />,
          };
        },
      ),
    }),
    [activeTab, handleTabChange, isAllowed, t],
  );

  // 路径页签已展示当前分区,标题固定为「个性化」
  const pageTitle = t("personalization.title");
  // 技能页的四个页签提升到专家栏右侧:页签状态与过滤列表在此统一持有。
  const [skillsTab, setSkillsTab] = useState<SkillsTab>("custom");
  const remoteSkillsAgent = Boolean(activeAgentId?.startsWith("bridge:"));
  const skillTabs = useMemo(
    () => buildSkillsTabs(user, remoteSkillsAgent),
    [user, remoteSkillsAgent],
  );
  const resolvedSkillsTab: SkillsTab = skillTabs.some(
    (tab) => tab.key === skillsTab,
  )
    ? skillsTab
    : skillTabs[0]?.key ?? "custom";

  const showTeams = activeTab === "memory" || activeTab === "channels";
  const hideManaged = false; // MBTI 选项已移除
  const expertOnlyBlocked = isTeamAgent(activeAgent) && !showTeams;
  const managedAgent = activeAgent?.kind === "managed";
  const teamNeedsExpert = t("agentSelector.teamNeedsExpert", {
    name: activeAgent?.name ?? "",
    defaultValue: "当前是团队「{{name}}」，此页请选择专家",
  });
  const expertOnly = (node: ReactNode) =>
    expertOnlyBlocked ? (
      <Empty style={{ marginTop: 24 }} description={teamNeedsExpert} />
    ) : (
      node
    );

  return (
    <PageShell
      title={pageTitle}
      subtitle={t("personalization.description")}
      agentScoped
      agentBarContent={
        activeTab === "skills" ? (
          <div className={styles.agentBarSkills}>
            <AgentSelector
              variant="dropdown"
              showLabel={false}
              showTeams={showTeams}
              hideManaged={hideManaged}
            />
            {skillTabs.length > 0 ? (
              <TabBar
                tabs={skillTabs}
                activeKey={resolvedSkillsTab}
                onChange={setSkillsTab}
              />
            ) : null}
            {activeAgentId ? (
              <>
                <button
                  type="button"
                  className={styles.skillActionBtn}
                  onClick={() =>
                    window.dispatchEvent(
                      new CustomEvent("octop:skills-installed-action", {
                        detail: "import",
                      }),
                    )
                  }
                >
                  <Download size={14} />
                  {t("skills.importSkills")}
                </button>
                <button
                  type="button"
                  className={styles.skillActionBtnPrimary}
                  onClick={() =>
                    window.dispatchEvent(
                      new CustomEvent("octop:skills-installed-action", {
                        detail: "create",
                      }),
                    )
                  }
                >
                  <Plus size={14} />
                  {t("skills.createSkill")}
                </button>
              </>
            ) : null}
          </div>
        ) : (
          /* 其余子页签(工具/插件/子智能体/记忆/通道)同用下拉选择专家 */
          <AgentSelector
            variant="dropdown"
            showLabel={false}
            showTeams={showTeams}
            hideManaged={hideManaged}
          />
        )
      }
      showTeams={showTeams}
      hideManaged={hideManaged}
      fill={!isMobile}
      pathTabs={pathTabs}
    >
      {activeAgent?.bridge ? (
        <Alert
          type="info"
          showIcon
          message={t("chat.remoteExpert.editBanner")}
          description={
            activeTab === "skills"
              ? t("chat.remoteExpert.editSkillPackages")
              : activeTab === "tools"
              ? t("chat.remoteExpert.editTools")
              : activeTab === "plugins"
              ? t("chat.remoteExpert.editPlugins")
              : activeTab === "channels"
              ? t("chat.remoteExpert.editChannels")
              : undefined
          }
          style={{ marginBottom: 12 }}
        />
      ) : null}
      <div className={styles.panels}>
        {isMounted("skills") && (
          <div
            className={styles.panel}
            style={{ display: activeTab === "skills" ? "flex" : "none" }}
            aria-hidden={activeTab !== "skills"}
          >
            {expertOnly(
              <div className={pageShellStyles.fillChild}>
                <SkillsTabs
                  agentId={activeAgentId}
                  tabs={skillTabs}
                  activeTab={resolvedSkillsTab}
                  onTabChange={setSkillsTab}
                />
              </div>,
            )}
          </div>
        )}

        {isMounted("tools") && (
          <div
            className={styles.panel}
            style={{ display: activeTab === "tools" ? "flex" : "none" }}
            aria-hidden={activeTab !== "tools"}
          >
            {expertOnly(
              <div className={pageShellStyles.fillChild}>
                <ToolsTabs agentId={activeAgentId} managed={managedAgent} />
              </div>,
            )}
          </div>
        )}

        {isMounted("plugins") && (
          <div
            className={styles.panel}
            style={{ display: activeTab === "plugins" ? "flex" : "none" }}
            aria-hidden={activeTab !== "plugins"}
          >
            {expertOnly(
              <div className={pageShellStyles.fillChild}>
                <AgentPluginsPanel agentId={activeAgentId} />
              </div>,
            )}
          </div>
        )}

        {isMounted("subagents") && (
          <div
            className={styles.panel}
            style={{ display: activeTab === "subagents" ? "flex" : "none" }}
            aria-hidden={activeTab !== "subagents"}
          >
            {!activeAgentId || expertOnlyBlocked ? (
              <Empty
                style={{ marginTop: isMobile ? 48 : 24 }}
                description={
                  expertOnlyBlocked ? teamNeedsExpert : t("subagents.pickAgent")
                }
              />
            ) : (
              <SubagentManager
                key={activeAgentId}
                agentId={activeAgentId}
                agentState={activeAgent?.state ?? "stopped"}
                fillHeight={isMobile}
              />
            )}
          </div>
        )}

        {isMounted("memory") && (
          <div
            className={styles.panel}
            style={{ display: activeTab === "memory" ? "flex" : "none" }}
            aria-hidden={activeTab !== "memory"}
          >
            {isMobile ? (
              <MemoryPanel agentId={activeAgentId} fill={false} />
            ) : (
              <div className={pageShellStyles.fillChild}>
                <MemoryPanel agentId={activeAgentId} fill />
              </div>
            )}
          </div>
        )}

        {isMounted("channels") && (
          <div
            className={styles.panel}
            style={{ display: activeTab === "channels" ? "flex" : "none" }}
            aria-hidden={activeTab !== "channels"}
          >
            <div className={pageShellStyles.fillChild}>
              <ChannelsPanel agentId={activeAgentId} />
            </div>
          </div>
        )}
      </div>
    </PageShell>
  );
}
