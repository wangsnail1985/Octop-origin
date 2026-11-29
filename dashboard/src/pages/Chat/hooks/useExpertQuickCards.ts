import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { agentChatApi } from "../../../api/modules/agentChat";
import type { OctopAgent } from "../../../context/AgentContext";
import { pickLocale } from "../../../utils/localizedText";

export function useExpertChatWelcome(agent: OctopAgent | null): {
  welcomeSuffix: string | null;
} {
  const { i18n } = useTranslation();
  const [welcomeSuffix, setWelcomeSuffix] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const locale: "zh" | "en" = i18n.language.startsWith("zh") ? "zh" : "en";
    const agentId = agent?.agent_id;
    if (!agentId) {
      setWelcomeSuffix(null);
      return;
    }

    void agentChatApi
      .welcome(agentId)
      .then((data) => {
        if (cancelled) return;
        setWelcomeSuffix(
          pickLocale(data.welcome_message, locale, { crossFallback: false }) ||
            null,
        );
      })
      .catch(() => {
        if (!cancelled) {
          setWelcomeSuffix(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [agent?.agent_id, i18n.language]);

  return { welcomeSuffix };
}
