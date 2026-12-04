import type { TFunction } from "i18next";
import { Tooltip } from "antd";
import { prefetchRoute } from "../routes/prefetch";
import type { NavItem } from "./sidebarNav";
import styles from "./Sidebar.module.less";

export default function SidebarCollapsedIconNav({
  items,
  selectedKey,
  onNavigate,
  t,
}: {
  items: NavItem[];
  selectedKey: string;
  onNavigate: (path: string) => void;
  t: TFunction<"translation", undefined>;
}) {
  return (
    <div className={styles.collapsedNav}>
      {items.map((item) => {
        const active = selectedKey === item.key;
        return (
          <Tooltip
            key={item.key}
            title={`${t(item.labelKey)}${item.badge ? ` (${item.badge})` : ""}`}
            placement="right"
            mouseEnterDelay={0.2}
          >
            <button
              type="button"
              data-nav-key={item.key}
              className={
                active
                  ? `${styles.collapsedNavBtn} ${styles.collapsedNavBtnActive}`
                  : styles.collapsedNavBtn
              }
              onClick={() => onNavigate(item.path)}
              onMouseEnter={() => prefetchRoute(item.path)}
              aria-label={t(item.labelKey)}
              aria-current={active ? "page" : undefined}
            >
              {item.icon}
              {item.badge && (
                <span
                  className={`nav-badge-new nav-badge-new--collapsed ${styles.collapsedNavBadge}`}
                >
                  {item.badge.charAt(0).toUpperCase()}
                </span>
              )}
            </button>
          </Tooltip>
        );
      })}
    </div>
  );
}
