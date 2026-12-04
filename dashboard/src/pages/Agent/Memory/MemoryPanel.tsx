/**
 * Embeddable memory dashboard (tabs + content). Used by the Memory page,
 * Experts MemoryCatalogDrawer, and Personalization.
 *
 * Tab layout (simplified 2026-12-04, was 11 tabs):
 *   概览      Overview + lazy 整理流水 (JournalList)
 *   记忆库    Profile / Topic tree / Flat list / Raw events / Conversations
 *   记忆沉淀  Candidate review queue (pending badge)
 *   手动档案  Strong memory / User file (same component, different document)
 *   主动关心  Care settings / Emotional journal
 *   设置      Memory settings
 */

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Collapse, Empty, Segmented, Tabs } from "antd";
import type { LucideIcon } from "lucide-react";
import {
  Bell,
  Inbox,
  LayoutDashboard,
  Network,
  Pin,
  Settings,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import TabLabel from "../../../components/TabLabel";

import ConversationRecords from "./ConversationRecords";
import Overview from "./Overview";
import ProfileOverview from "./ProfileOverview";
import AtomsList from "./AtomsList";
import RawEventsList from "./RawEventsList";
import EpisodesList from "./EpisodesList";
import JournalList from "./JournalList";
import CandidatesReview from "./CandidatesReview";
import MemoryTree from "./MemoryTree";
import ProactiveConfig from "./ProactiveConfig";
import MemorySettings from "./MemorySettings";
import StrongMemory from "./StrongMemory";

import memoryDashboardApi from "../../../api/modules/memoryDashboard";
import { useAgent } from "../../../context/AgentContext";
import styles from "./index.module.less";

type MemoryTab =
  | "overview"
  | "library"
  | "candidates"
  | "documents"
  | "proactive"
  | "settings";

/** Memory library views: profile summary, topic tree, flat list, raw layer, chat history. */
type LibraryView = "profile" | "tree" | "atoms" | "raw" | "conversations";

/** Manual documents: the curated strong memory and the user profile file. */
type DocumentsView = "strong" | "user";

/** Proactive care: its settings and the emotional journal it draws on. */
type ProactiveView = "config" | "episodes";

interface TabDef {
  key: MemoryTab;
  labelKey: string;
  fallback: string;
  icon: LucideIcon;
  showPendingBadge?: boolean;
}

const TABS: TabDef[] = [
  {
    key: "overview",
    labelKey: "memory.tabs.overview",
    fallback: "概览",
    icon: LayoutDashboard,
  },
  {
    key: "library",
    labelKey: "memory.tabs.library",
    fallback: "记忆库",
    icon: Network,
  },
  {
    key: "candidates",
    labelKey: "memory.tabs.candidates",
    fallback: "记忆沉淀",
    showPendingBadge: true,
    icon: Inbox,
  },
  {
    key: "documents",
    labelKey: "memory.tabs.documents",
    fallback: "手动档案",
    icon: Pin,
  },
  {
    key: "proactive",
    labelKey: "memory.tabs.proactive",
    fallback: "主动关心",
    icon: Bell,
  },
  {
    key: "settings",
    labelKey: "memory.tabs.settings",
    fallback: "设置",
    icon: Settings,
  },
];

export interface MemoryPanelProps {
  agentId: string | null;
  /** Stretch tabs to fill parent height (desktop PageShell / drawer). */
  fill?: boolean;
}

/** Memory tabs. Managed experts use the same pages; memory stays off until enabled. */
export function memoryTabsForKind(
  kind: string | null | undefined,
): readonly TabDef[] {
  void kind;
  return TABS;
}

export default function MemoryPanel({
  agentId,
  fill = true,
}: MemoryPanelProps) {
  const { t } = useTranslation();
  const { agents } = useAgent();
  const agentKind = agents.find((agent) => agent.agent_id === agentId)?.kind;
  const tabs = useMemo(() => memoryTabsForKind(agentKind), [agentKind]);

  const [activeTab, setActiveTab] = useState<MemoryTab>("overview");
  const [libraryView, setLibraryView] = useState<LibraryView>("tree");
  const [documentsView, setDocumentsView] = useState<DocumentsView>("strong");
  const [proactiveView, setProactiveView] = useState<ProactiveView>("config");
  const [journalOpen, setJournalOpen] = useState(false);
  const [pendingCount, setPendingCount] = useState(0);
  const [expandEntityId, setExpandEntityId] = useState<string | undefined>(
    undefined,
  );
  const [expandKey, setExpandKey] = useState(0);

  useEffect(() => {
    if (!agentId) {
      setPendingCount(0);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const c = await memoryDashboardApi.statsCounts(agentId);
        if (!cancelled) setPendingCount(c.candidates_pending ?? 0);
      } catch {
        if (!cancelled) setPendingCount(0);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [agentId, activeTab]);

  const tabItems = useMemo(() => {
    if (!agentId) return [];

    const libraryHintKey: Record<LibraryView, string> = {
      profile: "memory.library.hintProfile",
      tree: "memory.library.hintTree",
      atoms: "memory.library.hintAtoms",
      raw: "memory.library.hintRaw",
      conversations: "memory.library.hintConversations",
    };
    const libraryHintFallback: Record<LibraryView, string> = {
      profile: "汇总专家对你的了解：偏好、关键主题与近期关注点",
      tree: "按人、项目、工具等主题，分组浏览相关记忆",
      atoms: "扁平展示全部记忆，可按重要程度筛选",
      raw: "提炼前捕获的原始对话记忆（条数与「对话记录」不一一对应）",
      conversations: "记忆来源的完整对话历史",
    };

    const library = (
      <div>
        <div className={styles.librarySwitchRow}>
          <Segmented
            value={libraryView}
            onChange={(v) => setLibraryView(v as LibraryView)}
            options={[
              {
                label: t("memory.library.viewProfile", "用户画像"),
                value: "profile",
              },
              {
                label: t("memory.library.viewTree", "主题视图"),
                value: "tree",
              },
              {
                label: t("memory.library.viewAtoms", "列表视图"),
                value: "atoms",
              },
              {
                label: t("memory.library.viewRaw", "原始素材"),
                value: "raw",
              },
              {
                label: t("memory.library.viewConversations", "对话记录"),
                value: "conversations",
              },
            ]}
          />
          <span className={styles.librarySwitchHint}>
            {t(libraryHintKey[libraryView], libraryHintFallback[libraryView])}
          </span>
        </div>
        {libraryView === "profile" ? (
          <ProfileOverview
            agentId={agentId}
            onReview={() => setActiveTab("candidates")}
            onViewAll={(entityId) => {
              setExpandEntityId(entityId);
              setExpandKey((k) => k + 1);
              setLibraryView("tree");
            }}
          />
        ) : libraryView === "tree" ? (
          <MemoryTree
            key={expandKey}
            agentId={agentId}
            initialExpandEntityId={expandEntityId}
          />
        ) : libraryView === "atoms" ? (
          <AtomsList agentId={agentId} />
        ) : libraryView === "raw" ? (
          <RawEventsList agentId={agentId} />
        ) : (
          <ConversationRecords agentId={agentId} />
        )}
      </div>
    );

    const documents = (
      <div>
        <div className={styles.librarySwitchRow}>
          <Segmented
            value={documentsView}
            onChange={(v) => setDocumentsView(v as DocumentsView)}
            options={[
              {
                label: t("memory.tabs.strong", "强记忆"),
                value: "strong",
              },
              {
                label: t("memory.tabs.userFile", "用户档案"),
                value: "user",
              },
            ]}
          />
          <span className={styles.librarySwitchHint}>
            {documentsView === "strong"
              ? t(
                  "memory.strong.hint",
                  "手工维护、始终生效的高优先级记忆，参与每轮对话",
                )
              : t("memory.userFile.hint", "你希望专家长期参考的个人档案信息")}
          </span>
        </div>
        {documentsView === "strong" ? (
          <StrongMemory
            key={agentId}
            agentId={agentId}
            onReviewCandidates={() => setActiveTab("candidates")}
          />
        ) : (
          <StrongMemory
            key={`${agentId}:user`}
            agentId={agentId}
            document="user"
            onReviewCandidates={() => setActiveTab("candidates")}
          />
        )}
      </div>
    );

    const proactive = (
      <div>
        <div className={styles.librarySwitchRow}>
          <Segmented
            value={proactiveView}
            onChange={(v) => setProactiveView(v as ProactiveView)}
            options={[
              {
                label: t("memory.proactive.viewConfig", "关心设置"),
                value: "config",
              },
              {
                label: t("memory.tabs.episodes", "情绪日记"),
                value: "episodes",
              },
            ]}
          />
          <span className={styles.librarySwitchHint}>
            {proactiveView === "config"
              ? t(
                  "memory.proactive.hintConfig",
                  "设置专家在空闲时段主动关心的频率与范围",
                )
              : t(
                  "memory.proactive.hintEpisodes",
                  "主动关心参考的情绪与事件记录",
                )}
          </span>
        </div>
        {proactiveView === "config" ? (
          <ProactiveConfig
            agentId={agentId}
            onSwitchToEpisodes={() => setProactiveView("episodes")}
          />
        ) : (
          <EpisodesList agentId={agentId} />
        )}
      </div>
    );

    const journalCollapse = (
      <Collapse
        className={styles.journalSection}
        activeKey={journalOpen ? ["journal"] : []}
        onChange={(keys) => {
          const list = Array.isArray(keys) ? keys : [keys];
          setJournalOpen(list.includes("journal"));
        }}
        items={[
          {
            key: "journal",
            label: t("memory.tabs.journal", "整理记录"),
            children: journalOpen ? <JournalList agentId={agentId} /> : null,
          },
        ]}
      />
    );

    return tabs.map((tab) => {
      const showBadge = tab.showPendingBadge && pendingCount > 0;
      const label = (
        <TabLabel icon={tab.icon}>
          {t(tab.labelKey, tab.fallback)}
          {showBadge ? (
            <span className={styles.tabBadge}>{pendingCount}</span>
          ) : null}
        </TabLabel>
      );

      let children: ReactNode = null;
      switch (tab.key) {
        case "overview":
          children = (
            <Overview
              agentId={agentId}
              extras={journalCollapse}
              onViewConversations={() => {
                setLibraryView("conversations");
                setActiveTab("library");
              }}
              onReviewCandidates={() => setActiveTab("candidates")}
              onOpenSettings={() => setActiveTab("settings")}
            />
          );
          break;
        case "library":
          children = library;
          break;
        case "candidates":
          children = <CandidatesReview agentId={agentId} />;
          break;
        case "documents":
          children = documents;
          break;
        case "proactive":
          children = proactive;
          break;
        case "settings":
          children = <MemorySettings agentId={agentId} />;
          break;
      }

      return { key: tab.key, label, children };
    });
  }, [
    agentId,
    documentsView,
    expandEntityId,
    expandKey,
    journalOpen,
    libraryView,
    pendingCount,
    proactiveView,
    t,
    tabs,
  ]);

  if (!agentId) {
    return (
      <Empty
        description={t("memory.noAgentSelected")}
        style={{ marginTop: 64 }}
      />
    );
  }

  return (
    <Tabs
      className={styles.memoryTabs}
      style={fill ? undefined : { height: "auto" }}
      activeKey={activeTab}
      onChange={(k) => setActiveTab(k as MemoryTab)}
      destroyOnHidden
      items={tabItems}
    />
  );
}
