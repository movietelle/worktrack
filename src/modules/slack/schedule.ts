import { after } from "next/server";
import { isSlackConfigured } from "./config";
import { type SlackAttendanceEvent, sendSlackNotification } from "./notify";

export function scheduleSlackNotification(event: SlackAttendanceEvent): void {
  if (!isSlackConfigured()) return;
  after(async () => {
    const result = await sendSlackNotification(event);
    if (result.status === "failed") {
      const suffix =
        "httpStatus" in result && result.httpStatus
          ? ` (HTTP ${result.httpStatus})`
          : "";
      console.error(`Slack notification failed for ${event.kind}${suffix}`);
    }
  });
}
