import { memo, useCallback, useMemo, useState, useRef, useEffect } from "react";
import { useTranslation } from "react-i18next";
import cx from "classnames";
import { Dropdown } from "antd";
import type { MenuProps } from "antd";
import {
  GitFork,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Search,
  Share2,
  Trash2,
} from "lucide-react";
import { type Session } from "../hooks/useSessions";
import { saveSessionShared } from "../utils/shareSession";
import type { OctopAgent } from "../../../context/AgentContext";
import { isAgentChatReady } from "../../../utils/agentError";
import {
  confirmDeleteConversation,
  deleteConversation,
} from "../utils/deleteConversation";
import { isImeComposing } from "../../../utils/ime";
import SessionChannelIcon from "./SessionChannelIcon";
import SessionShareMark from "./SessionShareMark";
import SessionWorkStatusIcon from "./SessionWorkStatusIcon";
import { isOwnedExpert } from "../../../utils/sharedExpert";
import { useExpertSessionCatalog } from "../hooks/useExpertSessionCatalog";
import { useSessionWorkIds } from "../hooks/useSessionWorkIds";
import { octopThreadsApi } from "../../../api/modules/octopThreads";
import { formatThreadTitle } from "../utils/threadTitle";
import { matchesNavQuery } from "../utils/navSessionSearch";
import {
  initialChatNavScope,
  matchesChatNavScope,
  type ChatNavScope,
} from "../utils/chatNavScope";
import { usePickedByScope } from "../hooks/usePickedByScope";
import ChatNavScopeTabs, { ChatNavCreateDropdown } from "./ChatNavScopeTabs";
import { useChatNavDrawers } from "./ChatNavDrawers";
import {
  resolveSessionWorkStatus,
  type SessionWorkStatus,
} from "../utils/sessionWorkStatus";
import styles from "../index.module.less";

interface SessionItemProps {
  session: Session;
  isActive: boolean;
  workStatus?: SessionWorkStatus;
  onSelect: (id: string) => void;
  onDelete: (
    id: string,
    compact: boolean,
  ) => void | Promise<boolean | null | void>;
  onRename: (id: string, name: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onFork: (id: string) => void;
  onContribute: (id: string, contributed: boolean) => void;
  shareable: boolean;
  forkDisabled?: boolean;
  forkDisabledHint?: string;
}

const SessionItem = memo(function SessionItem({
  session,
  isActive,
  workStatus = "idle",
  onSelect,
  onDelete,
  onRename,
  onPin,
  onFork,
  onContribute,
  shareable,
  forkDisabled,
  forkDisabledHint,
}: SessionItemProps) {
  const { t } = useTranslation();
  const [isEditing, setIsEditing] = useState(false);
  const [editValue, setEditValue] = useState(session.name);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!isEditing) setEditValue(session.name);
  }, [session.name, isEditing]);

  useEffect(() => {
    if (isEditing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [isEditing]);

  const commitEdit = useCallback(() => {
    const trimmed = editValue.trim();
    if (trimmed && trimmed !== session.name) {
      onRename(session.id, trimmed);
    } else {
      setEditValue(session.name);
    }
    setIsEditing(false);
  }, [editValue, session.name, session.id, onRename]);

  const itemForkDisabled = Boolean(forkDisabled) || !session.hasActivity;
  const itemForkHint = !session.hasActivity
    ? t("chat.forkNoAssistant")
    : forkDisabledHint;
  const owned = session.owned !== false;

  const menuItems: MenuProps["items"] = owned
    ? [
        ...(shareable
          ? [
              {
                key: "contribute",
                label: session.contributed
                  ? t("chat.uncontribute", "取消共享")
                  : t("chat.contribute", "共享会话"),
                icon: <Share2 size={14} />,
                onClick: (event: { domEvent: { stopPropagation(): void } }) => {
                  event.domEvent.stopPropagation();
                  onContribute(session.id, !session.contributed);
                },
              },
            ]
          : []),
        {
          key: "pin",
          label: session.pinned
            ? t("chat.unpin", "取消置顶")
            : t("chat.pin", "置顶"),
          icon: session.pinned ? <PinOff size={14} /> : <Pin size={14} />,
          onClick: ({ domEvent }) => {
            domEvent.stopPropagation();
            onPin(session.id, !session.pinned);
          },
        },
        {
          key: "fork",
          label: t("chat.fork", "分叉"),
          icon: <GitFork size={14} />,
          disabled: itemForkDisabled,
          title: itemForkDisabled && itemForkHint ? itemForkHint : undefined,
          onClick: ({ domEvent }) => {
            domEvent.stopPropagation();
            onFork(session.id);
          },
        },
        {
          key: "rename",
          label: t("common.rename"),
          icon: <Pencil size={14} />,
          onClick: ({ domEvent }) => {
            domEvent.stopPropagation();
            setIsEditing(true);
          },
        },
        {
          key: "delete",
          label: t("common.delete", "Delete"),
          icon: <Trash2 size={14} />,
          danger: true,
          onClick: ({ domEvent }) => {
            domEvent.stopPropagation();
            confirmDeleteConversation(t, (compact) =>
              onDelete(session.id, compact),
            );
          },
        },
      ]
    : [];

  return (
    <div
      className={cx(
        styles.sessionRow,
        isActive && styles.sessionRowActive,
        session.pinned && styles.sessionRowPinned,
      )}
      onClick={() => {
        if (!isEditing) onSelect(session.id);
      }}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" && !isEditing) onSelect(session.id);
      }}
    >
      <span className={styles.sessionRowLead}>
        {workStatus !== "idle" ? (
          <SessionWorkStatusIcon status={workStatus} />
        ) : (
          <SessionChannelIcon
            channelType={session.channelType}
            size={12}
            className={styles.sessionRowIcon}
          />
        )}
      </span>
      {isEditing ? (
        <input
          ref={inputRef}
          className={styles.sessionNameInput}
          value={editValue}
          onChange={(e) => setEditValue(e.target.value)}
          onBlur={commitEdit}
          onKeyDown={(e) => {
            if (isImeComposing(e)) return;
            if (e.key === "Enter") commitEdit();
            if (e.key === "Escape") {
              setEditValue(session.name);
              setIsEditing(false);
            }
          }}
          onClick={(e) => e.stopPropagation()}
        />
      ) : (
        <>
          <span className={styles.sessionRowTitleGroup}>
            <span className={styles.sessionRowTitle}>{session.name}</span>
            <SessionShareMark
              contributed={session.contributed}
              owned={session.owned}
            />
          </span>
          {session.pinned ? (
            <span
              className={styles.sessionRowPinIndicator}
              title={t("chat.unpin")}
            >
              <Pin size={12} strokeWidth={2} />
            </span>
          ) : null}
          {menuItems && menuItems.length > 0 ? (
            <Dropdown
              menu={{ items: menuItems }}
              trigger={["click"]}
              placement="bottomRight"
            >
              <button
                type="button"
                className={styles.sessionRowMore}
                aria-label={t("common.more", "More")}
                onClick={(e) => e.stopPropagation()}
              >
                <MoreHorizontal size={15} />
              </button>
            </Dropdown>
          ) : null}
        </>
      )}
    </div>
  );
});

interface SessionListProps {
  agents: OctopAgent[];
  sessions: Session[];
  activeId: string | null;
  activeAgentId: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onSelect: (sessionId: string, agentId: string) => void;
  /** Called when a different expert is picked in the scope dropdown, so the
      host can point the chat pane at that expert (latest thread or blank). */
  onPickAgent?: (agentId: string) => void;
  onDelete: (
    id: string,
    compact: boolean,
  ) => void | Promise<boolean | null | void>;
  onRename: (id: string, name: string) => void;
  onPin: (id: string, pinned: boolean) => void;
  onFork: (id: string, agentId?: string | null) => void;
  activeForkDisabled?: boolean;
  activeForkDisabledHint?: string;
}

export default function SessionList({
  agents,
  sessions,
  activeId,
  activeAgentId,
  hasMore,
  loadingMore,
  onLoadMore,
  onSelect,
  onPickAgent,
  onDelete,
  onRename,
  onPin,
  onFork,
  activeForkDisabled,
  activeForkDisabledHint,
}: SessionListProps) {
  const { t } = useTranslation();
  const liveWorkingIds = useSessionWorkIds();
  const [searchQuery, setSearchQuery] = useState("");
  const [navScope, setNavScope] = useState<ChatNavScope>(() =>
    initialChatNavScope(
      agents.find((agent) => agent.agent_id === activeAgentId),
    ),
  );
  const navCreate = useChatNavDrawers();

  /** Experts/teams the user owns in the active scope — the selector lists
      them, with 新建 as the last row. */
  const ownedScopeAgents = useMemo(
    () =>
      agents.filter(
        (agent) => matchesChatNavScope(agent, navScope) && isOwnedExpert(agent),
      ),
    [agents, navScope],
  );
  const ownedScopeItems = useMemo(
    () =>
      ownedScopeAgents.map((agent) => ({
        agentId: agent.agent_id,
        name: agent.name,
        iconUrl: agent.icon_url,
        iconName: agent.icon_name,
        color: agent.color,
      })),
    [ownedScopeAgents],
  );

  /** Picked expert/team per scope. Until one is picked the rail shows no
      list at all; after picking it shows only that agent's chat history.
      Persisted so the last pick is restored after a reload. */
  const [pickedByScope, setPickedByScope] = usePickedByScope();
  const pickedAgentId = pickedByScope[navScope] ?? null;
  const pickAgent = useCallback(
    (id: string | null) => {
      setPickedByScope((prev) => ({ ...prev, [navScope]: id }));
      // Switching experts points the chat pane at that expert too.
      if (id && id !== activeAgentId) onPickAgent?.(id);
    },
    [navScope, activeAgentId, onPickAgent],
  );
  const pickedAgent = useMemo(
    () =>
      pickedAgentId
        ? ownedScopeAgents.find((agent) => agent.agent_id === pickedAgentId) ??
          null
        : null,
    [ownedScopeAgents, pickedAgentId],
  );

  const searching = searchQuery.trim().length > 0;
  const catalog = useExpertSessionCatalog(
    pickedAgent ? [pickedAgent] : [],
    Boolean(pickedAgent),
  );
  const sessionsFor = useCallback(
    (agentId: string): Session[] => {
      const catalogList = catalog.byAgent[agentId] ?? [];
      if (agentId === activeAgentId && sessions.length >= catalogList.length) {
        return sessions;
      }
      return catalogList.length > 0
        ? catalogList
        : agentId === activeAgentId
        ? sessions
        : [];
    },
    [activeAgentId, catalog.byAgent, sessions],
  );

  const pickedSessionList = useMemo(() => {
    if (!pickedAgent) return [];
    const list = sessionsFor(pickedAgent.agent_id);
    if (!searching) return list;
    return list.filter((session) => matchesNavQuery(session.name, searchQuery));
  }, [pickedAgent, sessionsFor, searching, searchQuery]);

  const deleteOther = useCallback(
    async (agentId: string, id: string, compact: boolean) => {
      const deleted = await deleteConversation(agentId, id, compact, t);
      if (deleted !== true) return deleted;
      catalog.patch(agentId, (prev) =>
        prev.filter((session) => session.id !== id),
      );
      return true;
    },
    [catalog, t],
  );
  const renameOther = useCallback(
    (agentId: string, id: string, name: string) => {
      const next = formatThreadTitle(name) || name.trim();
      if (!next) return;
      void octopThreadsApi.rename(agentId, id, next).catch(() => {});
      catalog.patch(agentId, (prev) =>
        prev.map((session) =>
          session.id === id ? { ...session, name: next } : session,
        ),
      );
    },
    [catalog],
  );
  const pinOther = useCallback(
    (agentId: string, id: string, pinned: boolean) => {
      void octopThreadsApi.patch(agentId, id, { pinned }).catch(() => {});
      catalog.patch(agentId, (prev) =>
        prev.map((session) =>
          session.id === id ? { ...session, pinned } : session,
        ),
      );
    },
    [catalog],
  );
  const contributeSession = useCallback(
    (agentId: string, id: string, contributed: boolean) => {
      void saveSessionShared(
        agentId,
        id,
        contributed,
        () => {
          catalog.patch(agentId, (prev) =>
            prev.map((session) =>
              session.id === id ? { ...session, contributed } : session,
            ),
          );
        },
        t("chat.shareFailed", "没能改共享状态，请再试一次"),
      );
    },
    [catalog, t],
  );

  return (
    <div className={styles.sessionList}>
      <div className={styles.sessionScopeRow}>
        <ChatNavScopeTabs value={navScope} onChange={setNavScope} />
      </div>
      <div className={styles.sessionCreateRow}>
        <ChatNavCreateDropdown
          scope={navScope}
          items={ownedScopeItems}
          value={pickedAgentId}
          onSelectItem={pickAgent}
          onCreate={() => navCreate.open(navScope)}
        />
      </div>
      {navCreate.drawers}

      <div className={styles.sessionItems}>
        {pickedAgent ? (
          pickedSessionList.length === 0 ? (
            <div className={styles.agentCardSessionsEmpty}>
              {searching
                ? t("chat.noSearchResults", "没有匹配的会话")
                : isAgentChatReady(pickedAgent.state)
                ? t("chat.noSessionsYet", "直接发消息即可开始对话")
                : t("chat.agentNotRunningHint")}
            </div>
          ) : (
            <>
              {pickedSessionList.map((session) => {
                const isActiveAgent = pickedAgent.agent_id === activeAgentId;
                return (
                  <SessionItem
                    key={session.id}
                    session={session}
                    isActive={activeId === session.id}
                    workStatus={resolveSessionWorkStatus(
                      session,
                      liveWorkingIds,
                    )}
                    onSelect={(id) => onSelect(id, pickedAgent.agent_id)}
                    onDelete={
                      isActiveAgent
                        ? onDelete
                        : (id, compact) =>
                            deleteOther(pickedAgent.agent_id, id, compact)
                    }
                    onRename={
                      isActiveAgent
                        ? onRename
                        : (id, name) =>
                            renameOther(pickedAgent.agent_id, id, name)
                    }
                    onPin={
                      isActiveAgent
                        ? onPin
                        : (id, pinned) =>
                            pinOther(pickedAgent.agent_id, id, pinned)
                    }
                    onContribute={(id, contributed) =>
                      contributeSession(pickedAgent.agent_id, id, contributed)
                    }
                    shareable={Boolean(pickedAgent.is_shared)}
                    onFork={(id) => onFork(id, pickedAgent.agent_id)}
                    forkDisabled={
                      activeId === session.id ? activeForkDisabled : undefined
                    }
                    forkDisabledHint={
                      activeId === session.id
                        ? activeForkDisabledHint
                        : undefined
                    }
                  />
                );
              })}
              {hasMore &&
              !searching &&
              pickedAgent.agent_id === activeAgentId ? (
                <button
                  type="button"
                  className={styles.sessionLoadMore}
                  onClick={onLoadMore}
                  disabled={loadingMore}
                >
                  {loadingMore
                    ? t("common.loading")
                    : t("chat.expandMore", "展开更多")}
                </button>
              ) : null}
            </>
          )
        ) : null}
      </div>

      {agents.length > 0 ? (
        <div className={styles.sessionHeaderRow}>
          <div className={styles.sessionSearchWrap} data-octop-no-drag>
            <Search
              size={14}
              className={styles.sessionSearchIcon}
              strokeWidth={2}
            />
            <input
              type="search"
              className={styles.sessionSearchInput}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t("chat.searchSessions", "搜索会话")}
              aria-label={t("chat.searchSessions", "搜索会话")}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
