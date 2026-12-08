import type { Firestore } from "firebase-admin/firestore";
import { COMPETITION_CODES } from "../src/lib/competitions";
import { hasPublishedResult, type Match } from "../src/lib/domain";
import { insightFitsMatch, validMatchInsight } from "../src/lib/matchInsightsData";
import { cornersFromStatistics, validTeamStats, type TeamStats } from "../src/lib/teamStats";

const MINUTE = 60_000;
/** ESPN's statistics are final once the match is over (90 minutes, half-time and a margin). */
const FINAL_AFTER = 115 * MINUTE;
/** Recent matches are read again for a while, in case ESPN corrects a count. */
const RECHECK = 3 * 24 * 60 * MINUTE;

/**
 * The corners of each finished match (`teamStats/{seasonId}`), from the ESPN
 * statistics already stored in `matchInsights`: no request to ESPN. Each run
 * reads only the matches without a count yet and the last three days'.
 */
export async function syncTeamStats(
  db: Firestore,
  matches: Match[],
  options: { now?: number; log?: (m: string) => void } = {},
) {
  const now = options.now ?? Date.now();
  const log = options.log ?? console.log;
  const seasons = [...new Set(matches.map((m) => m.seasonId))].filter((id) =>
    (COMPETITION_CODES as readonly string[]).includes(id.split("-")[0]),
  );
  for (const seasonId of seasons) {
    const finished = matches.filter((m) => m.seasonId === seasonId && hasPublishedResult(m));
    if (!finished.length) continue;
    const ref = db.doc(`teamStats/${seasonId}`);
    const old = (await ref.get()).data();
    const corners: Record<string, [number, number]> = validTeamStats(old) && old.seasonId === seasonId ? { ...old.corners } : {};
    const due = finished.filter((m) => !corners[m.id] || now - Date.parse(m.utcDate) < RECHECK);
    let reads = 0;
    for (let i = 0; i < due.length; i += 100) {
      const chunk = due.slice(i, i + 100);
      const docs = await db.getAll(...chunk.map((m) => db.doc(`matchInsights/${m.id}`)));
      reads += docs.length;
      docs.forEach((snapshot, j) => {
        const match = chunk[j];
        const insight = snapshot.data()?.insight;
        if (!validMatchInsight(insight) || !insightFitsMatch(insight, match)) return;
        // Counted during the match: not the final figure yet.
        if (Date.parse(insight.fetchedAt) < Date.parse(match.utcDate) + FINAL_AFTER) return;
        const pair = cornersFromStatistics(insight.statistics);
        if (pair) corners[match.id] = pair;
      });
    }
    // A result taken back (or a match moved to another season) takes its corners with it.
    const ids = new Set(finished.map((m) => m.id));
    for (const id of Object.keys(corners)) if (!ids.has(id)) delete corners[id];
    const changed = validTeamStats(old)
      ? JSON.stringify(sorted(old.corners)) !== JSON.stringify(sorted(corners))
      : Object.keys(corners).length > 0;
    if (!changed) continue;
    const data: TeamStats = {
      version: 1,
      provider: "ESPN",
      competition: seasonId.split("-")[0] as TeamStats["competition"],
      seasonId,
      updatedAt: new Date(now).toISOString(),
      corners,
    };
    if (!validTeamStats(data)) throw new Error(`Córners ${seasonId}: datos no válidos.`);
    await ref.set(data);
    log(`Córners ${seasonId}: ${Object.keys(corners).length} de ${finished.length} partidos terminados (${reads} fichas leídas).`);
  }
}

const sorted = (corners: Record<string, [number, number]>) =>
  Object.fromEntries(Object.entries(corners).sort(([a], [b]) => a.localeCompare(b)));
