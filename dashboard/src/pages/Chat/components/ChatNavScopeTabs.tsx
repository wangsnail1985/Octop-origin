import { useTranslation } from "react-i18next";
import cx from "classnames";
import { Dropdown } from "antd";
import type { MenuProps } from "antd";
import { ChevronDown, Plus } from "lucide-react";
import { CHAT_NAV_SCOPES, type ChatNavScope } from "../utils/chatNavScope";
import { ExpertIcon } from "../../Experts/components/iconForName";
import styles from "../index.module.less";

const NAV_SCOPE_LABELS: Record<
  ChatNavScope,
  {
    key: string;
    fallback: string;
    emptyKey: string;
    emptyFallback: string;
    hintKey: string;
    hintFallback: string;
  }
> = {
  experts: {
    key: "chat.navScopeExperts",
    fallback: "专家",
    emptyKey: "chat.navScopeEmptyExperts",
    emptyFallback: "还没有专家",
    hintKey: "chat.noAgentsHint",
    hintFallback: "从专家列表选择模板，快速创建你的第一个 AI 专家。",
  },
  teams: {
    key: "chat.navScopeTeams",
    fallback: "团队",
    emptyKey: "chat.navScopeEmptyTeams",
    emptyFallback: "还没有团队",
    hintKey: "chat.navScopeEmptyTeamsHint",
    hintFallback: "把几个专家组成团队，一起处理同一件事。",
  },
  cloud: {
    key: "chat.navScopeCloud",
    fallback: "云端",
    emptyKey: "chat.navScopeEmptyCloud",
    emptyFallback: "还没有云端协同",
    hintKey: "chat.navScopeEmptyCloudHint",
    hintFallback: "连上一台云端 Octop，这里会列出那边的专家和团队。",
  },
};

const NAV_SCOPE_CREATE: Record<
  ChatNavScope,
  { key: string; fallback: string }
> = {
  experts: { key: "chat.createExpert", fallback: "去创建专家" },
  teams: {
    key: "chat.navScopeCreateTeam",
    fallback: "创建第一个团队",
  },
  cloud: {
    key: "chat.navScopeCreateCloud",
    fallback: "添加云端协同",
  },
};

const NAV_CREATE_NEW: Record<ChatNavScope, { key: string; fallback: string }> =
  {
    experts: { key: "chat.navNewExpert", fallback: "新建专家" },
    teams: { key: "chat.navNewTeam", fallback: "新建团队" },
    cloud: { key: "chat.navCreateCloud", fallback: "添加云端协同" },
  };

const NAV_SELECT: Record<ChatNavScope, { key: string; fallback: string }> = {
  experts: { key: "chat.navSelectExpert", fallback: "请选择专家" },
  teams: { key: "chat.navSelectTeam", fallback: "请选择团队" },
  cloud: { key: "chat.navSelectExpert", fallback: "请选择专家" },
};

export interface ChatNavAgentOption {
  agentId: string;
  name: string;
  iconUrl?: string | null;
  iconName?: string | null;
  color?: string | null;
}

/** Names longer than twelve visible characters collapse to the first twelve + ellipsis.
    Spaces (e.g. around the "·" separator) are preserved but don't count. */
export function truncateAgentName(name: string): string {
  const chars = Array.from(name.trim());
  const visibleCount = chars.filter((ch) => !/\s/.test(ch)).length;
  if (visibleCount <= 12) return name.trim();
  let seen = 0;
  const out: string[] = [];
  for (const ch of chars) {
    if (!/\s/.test(ch)) {
      seen += 1;
      if (seen > 12) break;
    }
    out.push(ch);
  }
  return `${out.join("")}…`;
}

/** Expert/team selector under the scope tabs. Lists the agents the user
    owns (avatar on the left), with the "new" action as the last row — the
    only row when the list is empty. The trigger shows 请选择专家 until an
    agent is picked, then the (5-char truncated) agent name. */
export function ChatNavCreateDropdown({
  scope,
  items,
  value,
  onSelectItem,
  onCreate,
}: {
  scope: ChatNavScope;
  items: ChatNavAgentOption[];
  value: string | null;
  onSelectItem: (agentId: string) => void;
  onCreate: () => void;
}) {
  const { t } = useTranslation();
  const newAction = NAV_CREATE_NEW[scope];
  const selectAction = NAV_SELECT[scope];
  const selected = value
    ? items.find((item) => item.agentId === value) ?? null
    : null;
  const menuItems: NonNullable<MenuProps["items"]> = [
    ...items.map((item) => ({
      key: item.agentId,
      icon: (
        <span
          className={styles.navCreateItemAvatar}
          style={{
            color: item.color || "#6366f1",
            background: `${item.color || "#6366f1"}14`,
          }}
        >
          <ExpertIcon
            iconUrl={item.iconUrl ?? null}
            iconName={item.iconName ?? null}
            size={14}
          />
        </span>
      ),
      label: item.name,
      onClick: () => onSelectItem(item.agentId),
    })),
    ...(items.length > 0 ? [{ type: "divider" as const }] : []),
    {
      key: "nav-create-new",
      icon: <Plus size={14} strokeWidth={2} aria-hidden />,
      label: t(newAction.key, newAction.fallback),
      onClick: onCreate,
    },
  ];
  return (
    <Dropdown
      menu={{
        items: menuItems,
        selectedKeys: selected ? [selected.agentId] : [],
      }}
      trigger={["click"]}
      placement="bottomLeft"
      overlayClassName={styles.navCreateDropdown}
    >
      <button
        type="button"
        className={cx(
          styles.sessionScopeCreate,
          selected && styles.sessionScopeCreatePicked,
        )}
        aria-haspopup="menu"
        title={selected ? selected.name : undefined}
      >
        {selected ? (
          <>
            <span
              className={styles.navCreateTriggerAvatar}
              style={{
                color: selected.color || "#6366f1",
                background: `${selected.color || "#6366f1"}14`,
              }}
            >
              <ExpertIcon
                iconUrl={selected.iconUrl ?? null}
                iconName={selected.iconName ?? null}
                size={14}
              />
            </span>
            <span className={styles.sessionScopeCreateLabel}>
              {truncateAgentName(selected.name)}
            </span>
          </>
        ) : (
          <span className={styles.sessionScopeCreateLabel}>
            {t(selectAction.key, selectAction.fallback)}
          </span>
        )}
        <ChevronDown
          size={14}
          strokeWidth={2}
          aria-hidden
          className={styles.sessionScopeCreateCaret}
        />
      </button>
    </Dropdown>
  );
}

/** Empty expert / team / cloud list. The action opens a drawer. */
export function ChatNavScopeEmpty({
  scope,
  onCreate,
}: {
  scope: ChatNavScope;
  onCreate: () => void;
}) {
  const { t } = useTranslation();
  const meta = NAV_SCOPE_LABELS[scope];
  const action = NAV_SCOPE_CREATE[scope];
  return (
    <div className={styles.sessionEmptyAgents}>
      <p className={styles.sessionEmptyAgentsTitle}>
        {t(meta.emptyKey, meta.emptyFallback)}
      </p>
      <p className={styles.sessionEmptyAgentsText}>
        {scope === "experts"
          ? t(meta.hintKey)
          : t(meta.hintKey, meta.hintFallback)}
      </p>
      <button
        type="button"
        className={styles.sessionEmptyAgentsLink}
        onClick={onCreate}
      >
        {scope === "experts" ? t(action.key) : t(action.key, action.fallback)}
      </button>
    </div>
  );
}

/** Expert / team / cloud switch under the chat nav search box. */
export default function ChatNavScopeTabs({
  value,
  onChange,
}: {
  value: ChatNavScope;
  onChange: (scope: ChatNavScope) => void;
}) {
  const { t } = useTranslation();
  return (
    <div className={styles.sessionScopeTabs} role="tablist">
      {CHAT_NAV_SCOPES.map((scope) => {
        const meta = NAV_SCOPE_LABELS[scope];
        const selected = value === scope;
        return (
          <button
            key={scope}
            type="button"
            role="tab"
            aria-selected={selected}
            className={cx(
              styles.sessionScopeTab,
              selected && styles.sessionScopeTabActive,
            )}
            onClick={() => onChange(scope)}
          >
            {t(meta.key, meta.fallback)}
          </button>
        );
      })}
    </div>
  );
}
