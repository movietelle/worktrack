import { after } from "next/server";
import { processDelivery } from "@/modules/github/process";
import { createGitHubServerDeps } from "@/modules/github/server";
import { handleGitHubWebhook } from "@/modules/github/webhook-handler";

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
          await processDelivery(delivery, store).catch((error) => {
            console.error(
              `GitHub webhook delivery processing failed (${delivery.deliveryId})`,
              error,
            );
          });
        });
      },
    },
  );

  return Response.json(result.body, { status: result.status });
}
