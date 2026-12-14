import { after } from "next/server";
import { processDelivery } from "@/modules/github/process";
import { createGitHubServerDeps } from "@/modules/github/server";
import { handleGitHubWebhook } from "@/modules/github/webhook-handler";

/**
 * GitHub App webhook endpoint. Configure this URL (with the webhook
 * secret) in the GitHub App settings. Acknowledgement is fast: the
 * delivery is persisted (deduplicated by delivery ID) and processing is
 * scheduled with after(); anything that fails is retried by the cron run.
 */
export async function POST(request: Request) {
  const rawBody = await request.text();
  const { config, store } = createGitHubServerDeps();

  if (!store) {
    return Response.json(
      { error: "Server is not configured" },
      { status: 503 },
    );
  }

  const result = await handleGitHubWebhook(
    {
      rawBody,
      signature: request.headers.get("x-hub-signature-256"),
      deliveryId: request.headers.get("x-github-delivery"),
      eventType: request.headers.get("x-github-event"),
    },
    {
      webhookSecret: config.webhookSecret,
      store,
      scheduleProcessing: (delivery) => {
        after(async () => {
          await processDelivery(delivery, store).catch(() => undefined);
        });
      },
    },
  );

  return Response.json(result.body, { status: result.status });
}
