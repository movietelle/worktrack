/**
 * Employee attribution is by GitHub's immutable user ID only — never by
 * username (mutable) or email (never auto-matched, per spec).
 */

export type GitHubMappingMap = ReadonlyMap<number, string>;

/** Resolve a GitHub user ID to an employee profile ID, if mapped. */
export function resolveEmployeeId(
  githubUserId: number | null | undefined,
  mappings: GitHubMappingMap,
): string | null {
  if (githubUserId === null || githubUserId === undefined) return null;
  return mappings.get(githubUserId) ?? null;
}

/**
 * Validate a proposed mapping set before persistence: one employee per
 * GitHub identity and one GitHub identity per employee. Returns an error
 * message, or null when the set is consistent. The database enforces the
 * same rules with unique constraints; this gives fast, friendly failures.
 */
export function validateMappingSet(
  mappings: Iterable<{ employeeId: string; githubUserId: number }>,
): string | null {
  const byGithub = new Map<number, string>();
  const byEmployee = new Map<string, number>();
  for (const m of mappings) {
    const ghOwner = byGithub.get(m.githubUserId);
    if (ghOwner && ghOwner !== m.employeeId) {
      return "This GitHub identity is already linked to another employee.";
    }
    const empGithub = byEmployee.get(m.employeeId);
    if (empGithub !== undefined && empGithub !== m.githubUserId) {
      return "This employee already has a different GitHub identity linked.";
    }
    byGithub.set(m.githubUserId, m.employeeId);
    byEmployee.set(m.employeeId, m.githubUserId);
  }
  return null;
}
