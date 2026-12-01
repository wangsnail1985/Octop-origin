/**
 * SkillsTabs — the full three-tab skills surface (已安装 / 内置 / 技能市场):
 *   1. Customized Skills  (workspace kind, editable + deletable)
 *   2. Built-in Skills    (builtin kind, toggle only)
 *   3. Skill Market       (SkillHub marketplace)
 *
 * Extracted from the Skills page so it can be embedded both on the dedicated
 * `/skills` route and inside drawers (e.g. the expert skill catalog). It takes
 * an explicit `agentId` so callers decide which agent's skills to show.
 */

import { useMemo, useState } from "react";
import { Empty } from "antd";
import { Blocks, Package, Sparkles, Store } from "lucide-react";
import { useTranslation } from "react-i18next";
import TabBar, {
  type TabBarItem,
} from "../../../../components/TabLabel/TabBar";
import InstalledSkillsTab from "./InstalledSkillsTab";
import SkillPackagesTab from "./SkillPackagesTab";
import SkillHubTab from "./SkillHubTab";
import { useSkills } from "../useSkills";
import styles from "../index.module.less";
import { useCurrentUser } from "../../../../hooks/useCurrentUser";
import { userCan, userCanAny, PERM } from "../../../../utils/permissions";

export type SkillsTab = "custom" | "builtin" | "skillhub" | "packages";

const SKILL_TABS: TabBarItem<SkillsTab>[] = [
  { key: "custom", labelKey: "skills.customizedSkills", icon: Sparkles },
  { key: "builtin", labelKey: "skills.builtinSkills", icon: Blocks },
  { key: "skillhub", labelKey: "skills.tencentSkillHub", icon: Store },
  { key: "packages", labelKey: "skills.skillPackages", icon: Package },
];

/** Permission-filtered tab list, shared with the agent-bar nav on the skills page. */
export function buildSkillsTabs(
  currentUser: ReturnType<typeof useCurrentUser>,
  remoteAgent: boolean,
): TabBarItem<SkillsTab>[] {
  const canSkillPackages = userCanAny(currentUser, PERM.skillPackages);
  return SKILL_TABS.filter((tab) => {
    if (tab.key === "custom") return userCan(currentUser, "skills");
    if (tab.key === "builtin") return userCan(currentUser, "skill_builtin");
    if (tab.key === "skillhub") return userCan(currentUser, "skill_market");
    return canSkillPackages && !remoteAgent;
  });
}

interface SkillsTabsProps {
  /** Agent whose skills are shown. */
  agentId: string | null;
  /**
   * Controlled mode: the nav (TabBar) is rendered externally in the agent
   * bar; pass the filtered list + selection and this component renders the
   * tab content only.
   */
  tabs?: TabBarItem<SkillsTab>[];
  activeTab?: SkillsTab;
  onTabChange?: (tab: SkillsTab) => void;
}

export default function SkillsTabs({
  agentId,
  tabs: controlledTabs,
  activeTab: controlledTab,
  onTabChange,
}: SkillsTabsProps) {
  const { t } = useTranslation();
  const currentUser = useCurrentUser();
  const remoteAgent = Boolean(agentId?.startsWith("bridge:"));
  const derivedTabs = useMemo(
    () => buildSkillsTabs(currentUser, remoteAgent),
    [currentUser, remoteAgent],
  );
  const tabs = controlledTabs ?? derivedTabs;
  const [uncontrolledTab, setUncontrolledTab] = useState<SkillsTab>("custom");
  const controlled = controlledTab !== undefined && onTabChange !== undefined;
  const activeTab = controlled ? controlledTab : uncontrolledTab;
  const resolvedTab = tabs.some((tab) => tab.key === activeTab)
    ? activeTab
    : tabs[0]?.key ?? "custom";
  const onInstalledTab =
    resolvedTab === "custom" ||
    resolvedTab === "builtin" ||
    resolvedTab === "packages";
  const installedSkills = useSkills(agentId, { enabled: onInstalledTab });

  const noAgent = (
    <Empty
      description={t("skills.noAgentSelected")}
      style={{ marginTop: 64 }}
    />
  );

  return (
    <div className={styles.skillsTabs}>
      {controlled ? null : (
        <TabBar
          tabs={tabs}
          activeKey={resolvedTab}
          onChange={(tab) => setUncontrolledTab(tab as SkillsTab)}
        />
      )}

      <div className={styles.skillsTabsContent}>
        {resolvedTab === "custom" || resolvedTab === "builtin" ? (
          agentId ? (
            <InstalledSkillsTab
              key={agentId}
              agentId={agentId}
              kind={resolvedTab === "builtin" ? "builtin" : "custom"}
              {...installedSkills}
            />
          ) : (
            noAgent
          )
        ) : resolvedTab === "skillhub" && agentId ? (
          <SkillHubTab key={agentId} target={{ type: "agent", agentId }} />
        ) : resolvedTab === "packages" &&
          agentId &&
          tabs.some((tab) => tab.key === "packages") ? (
          <SkillPackagesTab
            key={agentId}
            agentId={agentId}
            skills={installedSkills.skills}
            fetchSkills={installedSkills.fetchSkills}
            toggleEnabled={installedSkills.toggleEnabled}
          />
        ) : (
          noAgent
        )}
      </div>
    </div>
  );
}
