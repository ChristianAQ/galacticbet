import type { Firestore } from "firebase-admin/firestore";
import { COMPETITION_CODES } from "../src/lib/competitions";
import { hasPublishedResult, type Match } from "../src/lib/domain";
import { insightFitsMatch, validMatchInsight } from "../src/lib/matchInsightsData";
import { cornersFromStatistics, validTeamStats, type TeamStats } from "../src/lib/teamStats";
import { createEspnClient, EspnRequestError, findEspnEvent, normalizeEspnSummary, summaryEvent, type EspnClient, type EspnEvent } from "./espn";
import { insightCalendarWindows } from "./syncMatchInsights";

const MINUTE = 60_000;
/** ESPN's statistics are final once the match is over (90 minutes, half-time and a margin). */
const FINAL_AFTER = 115 * MINUTE;
/** Recent matches are read again for a while, in case ESPN corrects a count. */
const RECHECK = 3 * 24 * 60 * MINUTE;

/** ESPN requests per season and run: the client's own cap. */
const MAX_REQUESTS = 50;
/** A scoreboard over several days can be refused and fall back to one request per day (six in all). */
const SCOREBOARD_COST = 6;
const FINAL_STATE = /^STATUS_(FULL_TIME|FINAL)/;

/**
 * The corners of each finished match (`teamStats/{seasonId}`). They come first
 * from the ESPN statistics already stored in `matchInsights`; a match still
 * without them (its file was read before kick-off, with an older reader, or
 * never) is looked up at ESPN, newest first and a few per run, until every
 * finished match has its count. Each run reads only the matches without a
 * count yet and the last three days'.
 */
export async function syncTeamStats(
  db: Firestore,
  matches: Match[],
  options: { now?: number; log?: (m: string) => void; client?: EspnClient; pause?: number } = {},
) {
  const now = options.now ?? Date.now();
  const log = options.log ?? console.log;
  const pause = options.pause ?? 300;
  let stopped = false;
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
    const eventIds = new Map<string, string>();
    for (let i = 0; i < due.length; i += 100) {
      const chunk = due.slice(i, i + 100);
      const docs = await db.getAll(...chunk.map((m) => db.doc(`matchInsights/${m.id}`)));
      reads += docs.length;
      docs.forEach((snapshot, j) => {
        const match = chunk[j];
        const insight = snapshot.data()?.insight;
        if (!validMatchInsight(insight) || !insightFitsMatch(insight, match)) return;
        eventIds.set(match.id, insight.eventId);
        // Counted during the match: not the final figure yet.
        if (Date.parse(insight.fetchedAt) < Date.parse(match.utcDate) + FINAL_AFTER) return;
        const pair = cornersFromStatistics(insight.statistics);
        if (pair) corners[match.id] = pair;
      });
    }
    const missing = due.filter((m) => !corners[m.id] && Date.parse(m.utcDate) + FINAL_AFTER <= now);
    const budget: { requests: number; stopped: boolean } = { requests: 0, stopped };
    const found = missing.length
      ? await cornersFromEspn(options.client ?? createEspnClient(), missing, eventIds, now, pause, budget)
      : new Map<string, [number, number]>();
    stopped = budget.stopped;
    for (const [id, pair] of found) corners[id] = pair;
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
    log(`Córners ${seasonId}: ${Object.keys(corners).length} de ${finished.length} partidos terminados (${reads} fichas leídas, ${found.size} recuperados de ESPN).`);
  }
}

const sorted = (corners: Record<string, [number, number]>) =>
  Object.fromEntries(Object.entries(corners).sort(([a], [b]) => a.localeCompare(b)));

/**
 * Finished matches' corners read from ESPN, newest first. A match whose stored
 * file names its ESPN event needs only its summary; the rest are found in the
 * scoreboard of their round first.
 */
async function cornersFromEspn(
  client: EspnClient,
  matches: Match[],
  eventIds: Map<string, string>,
  now: number,
  pause: number,
  budget: { requests: number; stopped: boolean },
) {
  const found = new Map<string, [number, number]>();
  const wait = () => new Promise((resolve) => setTimeout(resolve, pause));
  const open = (cost = 1) => !budget.stopped && budget.requests + cost <= MAX_REQUESTS;
  const newest = (a: Match, b: Match) => Date.parse(b.utcDate) - Date.parse(a.utcDate);
  // Only a finished ESPN match with the same score gives final figures.
  const final = (event: EspnEvent | null, match: Match): event is EspnEvent =>
    Boolean(
      event?.state &&
        FINAL_STATE.test(event.state) &&
        (event.homeScore === undefined || event.homeScore === match.homeScore) &&
        (event.awayScore === undefined || event.awayScore === match.awayScore),
    );
  const read = async (match: Match, eventId: string, expected?: EspnEvent) => {
    budget.requests++;
    const data = await client.summary(match.competition, eventId);
    await wait();
    const event = expected ?? summaryEvent(data, match.competition);
    if (!final(event, match) || event.id !== eventId) return;
    const insight = normalizeEspnSummary(data, match, event, new Date(now).toISOString());
    const pair = insight && cornersFromStatistics(insight.statistics);
    if (pair) found.set(match.id, pair);
  };
  try {
    for (const match of matches.filter((m) => eventIds.has(m.id)).sort(newest)) {
      if (!open()) break;
      await read(match, eventIds.get(match.id)!);
    }
    const unknown = matches.filter((m) => !eventIds.has(m.id));
    const windows = insightCalendarWindows(unknown).sort((a, b) => b.to.localeCompare(a.to));
    const byId = new Map(unknown.map((m) => [m.id, m]));
    for (const window of windows) {
      if (!open(SCOREBOARD_COST)) break;
      budget.requests += SCOREBOARD_COST;
      const events = await client.scoreboard(window.competition, window.from, window.to);
      await wait();
      for (const match of window.matchIds.map((id) => byId.get(id)!).sort(newest)) {
        if (!open()) break;
        const event = findEspnEvent(match, events);
        if (final(event, match)) await read(match, event.id, event);
      }
    }
  } catch (error) {
    // ESPN refused or the request budget ran out: keep what was found and try again next run.
    budget.stopped = true;
    console.warn(error instanceof EspnRequestError ? `Córners: ${error.message}` : "Córners: ESPN no respondió.");
  }
  return found;
}
