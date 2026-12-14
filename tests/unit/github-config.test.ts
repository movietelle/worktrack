import { describe, expect, it } from "vitest";
import {
  buildInstallationUrl,
  type GitHubConfig,
} from "@/modules/github/config";

function config(overrides: Partial<GitHubConfig> = {}): GitHubConfig {
  return {
    appId: "6209029",
    privateKey: "key",
    webhookSecret: "secret",
    expectedOrgLogin: "movietelle",
    appSlug: null,
    installUrlTemplate: null,
    apiBaseUrl: "https://api.github.com",
    cronSecret: null,
    payloadRetentionDays: 30,
    reconciliationWindowDays: 7,
    ...overrides,
  };
}

describe("buildInstallationUrl", () => {
  it("prefers the app slug URL over the org settings URL", () => {
    expect(
      buildInstallationUrl(
        "abc123",
        config({ appSlug: "worktrack-by-movietelle" }),
      ),
    ).toBe(
      "https://github.com/apps/worktrack-by-movietelle/installations/new?state=abc123",
    );
  });

  it("falls back to the org installations URL without a slug", () => {
    expect(buildInstallationUrl("abc123", config())).toBe(
      "https://github.com/organizations/movietelle/settings/installations/new?state=abc123",
    );
  });

  it("honors an explicit template with a {state} placeholder", () => {
    expect(
      buildInstallationUrl(
        "abc123",
        config({
          installUrlTemplate:
            "https://example.test/install?state={state}&src=wt",
        }),
      ),
    ).toBe("https://example.test/install?state=abc123&src=wt");
  });

  it("appends state to a template without a placeholder", () => {
    expect(
      buildInstallationUrl(
        "abc123",
        config({ installUrlTemplate: "https://example.test/install" }),
      ),
    ).toBe("https://example.test/install?state=abc123");
  });

  it("returns null when nothing is configured", () => {
    expect(
      buildInstallationUrl("abc123", config({ expectedOrgLogin: null })),
    ).toBeNull();
  });
});
