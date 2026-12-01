import type { Allocation, Group } from "./types.ts";

export type RoyaltyPortfolio = { share: number | null; projectCount: number };

export function royaltyPortfolio(
  groups: Pick<Group, "id" | "project">[],
  allocations: Pick<Allocation, "group_id" | "share">[],
): RoyaltyPortfolio {
  const shares = new Map(
    allocations.map(({ group_id, share }) => [group_id, Number(share)]),
  );
  const projects = new Map<string, { total: number; pools: number }>();
  for (const group of groups) {
    const project = group.project.trim().toLowerCase();
    if (!project) continue;
    const entry = projects.get(project) ?? { total: 0, pools: 0 };
    entry.total += shares.get(group.id) ?? 0;
    entry.pools++;
    projects.set(project, entry);
  }
  const projectCount = projects.size;
  const total = [...projects.values()].reduce(
    (sum, project) => sum + project.total / project.pools,
    0,
  );
  return { share: projectCount ? total / projectCount : null, projectCount };
}
