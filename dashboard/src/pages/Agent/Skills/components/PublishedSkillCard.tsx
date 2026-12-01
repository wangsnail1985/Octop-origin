// dashboard/src/pages/Agent/Skills/components/PublishedSkillCard.tsx
import { Button } from "antd";
import { Download, RefreshCw, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
import type { PublishedSkill } from "../../../../api/modules/publishedSkills";
import styles from "../index.module.less";

interface PublishedSkillCardProps {
  skill: PublishedSkill;
  installed: boolean;
  installing: boolean;
  onInstall: () => void;
}

/** Plaza card for a skill published by another user (mirrors hubCard). */
export default function PublishedSkillCard({
  skill,
  installed,
  installing,
  onInstall,
}: PublishedSkillCardProps) {
  const { t } = useTranslation();
  return (
    <div className={styles.hubCard} onClick={onInstall}>
      <div className={styles.hubCardHeader}>
        <span className={styles.hubCardIconFallback}>
          <Upload size={16} />
        </span>
        <span className={styles.hubCardName}>{skill.name}</span>
      </div>
      <div className={styles.hubCardDesc}>
        {skill.description || t("skills.noDescription")}
      </div>
      <div className={styles.hubCardFooter}>
        <span className={styles.hubCardStat}>
          {t("skills.publishedBy", {
            name: skill.creator_username ?? skill.created_by,
          })}
        </span>
        <Button
          size="small"
          type={installed ? "default" : "primary"}
          icon={installed ? <RefreshCw size={14} /> : <Download size={14} />}
          loading={installing}
          onClick={(e) => {
            e.stopPropagation();
            onInstall();
          }}
        >
          {installed ? t("skills.reinstall") : t("skills.install")}
        </Button>
      </div>
    </div>
  );
}
