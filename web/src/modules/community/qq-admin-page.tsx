import { PageTitle } from "@/app/page-title";
import { msg } from "@/lib/i18n";
import { useSession } from "@/modules/identity";
import { QQBotSettings, QQGroupSettings } from "./qq-group-settings";

export default function QQAdminPage() {
  const session = useSession();
  const current = session.data?.session;

  if (!current) return null;
  return (
    <div className="community-admin-page">
      <PageTitle>{msg("QQ 机器人")}</PageTitle>
      <div className="community-admin-grid">
        <QQBotSettings userID={current.user_id} csrf={current.csrf_token} />
        <QQGroupSettings userID={current.user_id} csrf={current.csrf_token} />
      </div>
    </div>
  );
}
