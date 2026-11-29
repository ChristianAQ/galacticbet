import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { CALENDAR_FORMAT, MAX_CALENDAR_BYTES, encodeCalendar } from "../src/lib/calendar";
import { outcome, type Match } from "../src/lib/domain";
import { createEspnClient, pairByTeams, type EspnClient, type EspnEvent } from "./espn";

/**
 * Results that nobody brought in: a match that should have ended a while ago
 * and is still «not played» or «in play» (Football-Data late, as on 28/11/2026
 * with four LaLiga matches still «TIMED» a day after; SportAPI only looks 8
 * hours back). ESPN's listing has the final score: it is published as a
 * provisional result («ESPN»), scored like SportAPI's, and the official one
 * replaces it as soon as it arrives.
 *
 * Only 90-minute results (ESPN's «STATUS_FULL_TIME»: never extra time or
 * penalties), both clubs paired, at that kick-off and competition.
 */
const MINUTE = 60_000;
/** A match is overdue this long after kick-off (90 minutes, half-time, added time and a margin). */
export const OVERDUE_AFTER = 135 * MINUTE;
/** …and looked for during a week. */
const LOOK_BACK = 7 * 24 * 60 * MINUTE;
const OPEN = ["SCHEDULED", "TIMED", "IN_PLAY", "PAUSED"];

/** Matches that should be over by now and have no result yet. */
export function overdueMatches(matches: Match[], now: number) {
  return matches.filter((m) => {
    const kickoff = Date.parse(m.utcDate);
    return (
      Number.isFinite(kickoff) &&
      now - kickoff >= OVERDUE_AFTER &&
      now - kickoff <= LOOK_BACK &&
      (OPEN.includes(m.status) || (m.status === "FINISHED" && (m.homeScore === null || m.awayScore === null)))
    );
  });
}

/** The match finished with ESPN's 90-minute score, or nothing if ESPN does not have it (or not that way). */
export function espnFinal(match: Match, events: EspnEvent[]): Match | null {
  const near = events.filter(
    (e) => e.competition === match.competition && Math.abs(Date.parse(e.kickoff) - Date.parse(match.utcDate)) <= 15 * MINUTE,
  );
  // Both clubs: this result is scored.
  const event = pairByTeams(match, near, { oneClub: false });
  if (!event || event.state !== "STATUS_FULL_TIME" || event.homeScore === undefined || event.awayScore === undefined)
    return null;
  return {
    ...match,
    status: "FINISHED",
    homeScore: event.homeScore,
    awayScore: event.awayScore,
    winner: outcome(event.homeScore, event.awayScore),
    scoreDuration: "REGULAR",
    resultProvider: "ESPN",
  };
}

const ymd = (at: number) => new Date(at).toISOString().slice(0, 10).replaceAll("-", "");

/**
 * Finishes the overdue matches of `cache` (calendars by season) with ESPN,
 * writes them like SportAPI's results (match documents, then the calendar)
 * and updates `cache`, so the caller's scoring includes them.
 */
export async function finishFromEspn(
  db: Firestore,
  cache: Map<string, Match[]>,
  options: { now?: number; client?: EspnClient; log?: (m: string) => void } = {},
) {
  const now = options.now ?? Date.now();
  const log = options.log ?? console.log;
  const overdue = overdueMatches([...cache.values()].flat(), now);
  if (!overdue.length) return 0;
  const client = options.client ?? createEspnClient();
  // One listing per competition and day (UTC), only for the days with overdue matches.
  const listings = new Map<string, EspnEvent[]>();
  for (const m of overdue) {
    const key = `${m.competition}:${ymd(Date.parse(m.utcDate))}`;
    if (listings.has(key)) continue;
    try {
      const day = ymd(Date.parse(m.utcDate));
      listings.set(key, await client.scoreboard(m.competition, day, day));
    } catch {
      listings.set(key, []);
      log(`Resultados ESPN ${key}: calendario no disponible; se reintentará.`);
    }
  }
  let finished = 0;
  for (const [seasonId, matches] of cache) {
    const updates: Match[] = [];
    const next = matches.map((match) => {
      if (!overdue.includes(match)) return match;
      const final = espnFinal(match, listings.get(`${match.competition}:${ymd(Date.parse(match.utcDate))}`) ?? []);
      if (!final) return match;
      updates.push(final);
      return final;
    });
    if (!updates.length) continue;
    const payload = encodeCalendar(next);
    if (Buffer.byteLength(payload, "utf8") > MAX_CALENDAR_BYTES) throw new Error("Calendario demasiado grande.");
    // Each match document first, then the calendar that publishes them (as SportAPI does).
    for (let i = 0; i < updates.length; i += 400) {
      const batch = db.batch();
      for (const m of updates.slice(i, i + 400))
        batch.set(
          db.doc(`matches/${m.id}`),
          {
            status: m.status,
            homeScore: m.homeScore,
            awayScore: m.awayScore,
            winner: m.winner ?? null,
            scoreDuration: m.scoreDuration,
            resultProvider: m.resultProvider,
            syncedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      await batch.commit();
    }
    await db.doc(`calendars/${seasonId}`).set(
      {
        formatVersion: CALENDAR_FORMAT,
        seasonId,
        payload,
        updatedAt: FieldValue.serverTimestamp(),
        // If the job stops before scoring, the next live pass scores them.
        scoringPending: true,
      },
      { merge: true },
    );
    cache.set(seasonId, next);
    finished += updates.length;
    log(
      `Resultados ESPN ${seasonId}: ${updates.map((m) => `${m.home} ${m.homeScore}-${m.awayScore} ${m.away}`).join("; ")} (provisionales hasta el oficial).`,
    );
  }
  const missing = overdue.length - finished;
  if (missing) log(`Resultados ESPN: ${missing} ${missing === 1 ? "partido atrasado sigue" : "partidos atrasados siguen"} sin resultado de 90 minutos.`);
  return finished;
}
