import {
  deleteRedisCacheKey,
  readRedisJsonCache,
  redisCacheKey,
  writeRedisJsonCache,
} from "@/lib/redis-cache";
import type { OrganizationSettings } from "./queries";

export const ORGANIZATION_SETTINGS_CACHE_KEY = redisCacheKey(
  "organization_settings",
);

/** One hour; invalidation runs after work-hours updates. */
export const ORGANIZATION_SETTINGS_CACHE_TTL_SECONDS = 3600;

export async function getCachedOrganizationSettings(): Promise<OrganizationSettings | null> {
  return readRedisJsonCache<OrganizationSettings>(
    ORGANIZATION_SETTINGS_CACHE_KEY,
  );
}

export async function setCachedOrganizationSettings(
  settings: OrganizationSettings,
): Promise<void> {
  await writeRedisJsonCache(
    ORGANIZATION_SETTINGS_CACHE_KEY,
    settings,
    ORGANIZATION_SETTINGS_CACHE_TTL_SECONDS,
  );
}

export async function invalidateOrganizationSettingsCache(): Promise<void> {
  await deleteRedisCacheKey(ORGANIZATION_SETTINGS_CACHE_KEY);
}
