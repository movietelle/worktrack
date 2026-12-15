export type GitHubMappingMap = ReadonlyMap<number, string>;

export function resolveEmployeeId(
  githubUserId: number | null | undefined,
  mappings: GitHubMappingMap,
): string | null {
  if (githubUserId === null || githubUserId === undefined) return null;
  return mappings.get(githubUserId) ?? null;
}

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
