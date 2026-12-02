/**
 * ToolsTabs — two-tab tools surface for Personalization:
 *   1. Built-in tools
 *   2. Plugin tools
 */

import { useState } from "react";
import { Puzzle, Wrench } from "lucide-react";
import TabBar, { type TabBarItem } from "../../../components/TabLabel/TabBar";
import ToolsPanel from "./ToolsPanel";
import styles from "./ToolsTabs.module.less";

export type ToolsTab = "builtin" | "plugin";

export const TOOL_TABS: TabBarItem<ToolsTab>[] = [
  { key: "builtin", labelKey: "toolSettings.tabs.builtin", icon: Wrench },
  { key: "plugin", labelKey: "toolSettings.tabs.plugin", icon: Puzzle },
];

interface ToolsTabsProps {
  agentId: string | null;
  /** Managed experts only list tools Octop can attach, plus plugin tools. */
  managed?: boolean;
  /**
   * Controlled mode: the nav (TabBar) is rendered externally in the agent bar;
   * pass activeTab + onTabChange and this component renders tab content only.
   */
  activeTab?: ToolsTab;
  onTabChange?: (tab: ToolsTab) => void;
}

export default function ToolsTabs({
  agentId,
  managed = false,
  activeTab: controlledTab,
  onTabChange,
}: ToolsTabsProps) {
  const [uncontrolledTab, setUncontrolledTab] = useState<ToolsTab>("builtin");
  const controlled = controlledTab !== undefined && onTabChange !== undefined;
  const activeTab = controlled ? controlledTab : uncontrolledTab;

  return (
    <div className={styles.toolsTabs}>
      {controlled ? null : (
        <TabBar
          tabs={TOOL_TABS}
          activeKey={activeTab}
          onChange={setUncontrolledTab}
        />
      )}

      <div className={styles.toolsTabsContent}>
        {activeTab === "builtin" ? (
          <ToolsPanel agentId={agentId} source="builtin" managed={managed} />
        ) : (
          <ToolsPanel agentId={agentId} source="plugin" />
        )}
      </div>
    </div>
  );
}
