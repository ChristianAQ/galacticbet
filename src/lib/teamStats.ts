import { isCompetition, type CompetitionCode } from "./competitions";
import { hasPublishedResult, type Match } from "./domain";
import type { StatRow } from "./leagueStats";
import { teamKey } from "./leagueTable";

/**
 * `teamStats/{seasonId}`: each finished match's corners (home, away), from
 * its ESPN statistics once the match was over. The app adds them up per team
 * with the calendar it already has; nothing here is ever scored.
 */
export interface TeamStats {
  version: 1;
  provider: "ESPN";
  competition: CompetitionCode;
  seasonId: string;
  updatedAt: string;
  corners: Record<string, [number, number]>;
}
/** A season has 380 league matches at most (189 in the Champions). */
export const MAX_CORNER_MATCHES = 400;

const corner = (n: unknown) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 40;

export function validTeamStats(value: unknown): value is TeamStats {
  if (!value || typeof value !== "object") return false;
  const v = value as TeamStats;
  if (
    v.version !== 1 ||
    v.provider !== "ESPN" ||
    !isCompetition(v.competition) ||
    !new RegExp(`^${v.competition}-\\d{4}$`).test(v.seasonId) ||
    typeof v.updatedAt !== "string" ||
    !Number.isFinite(Date.parse(v.updatedAt)) ||
    !v.corners ||
    typeof v.corners !== "object" ||
    Array.isArray(v.corners)
  )
    return false;
  const entries = Object.entries(v.corners);
  return (
    entries.length <= MAX_CORNER_MATCHES &&
    entries.every(
      ([id, pair]) => id.length > 0 && id.length <= 100 && Array.isArray(pair) && pair.length === 2 && pair.every(corner),
    )
  );
}

/** «6» / «4» from a match's statistics, or nothing if ESPN did not count them. */
export function cornersFromStatistics(statistics: { label: string; home: string; away: string }[]): [number, number] | null {
  const row = statistics.find((s) => s.label === "Córners");
  if (!row || !/^\d{1,2}$/.test(row.home) || !/^\d{1,2}$/.test(row.away)) return null;
  const pair: [number, number] = [Number(row.home), Number(row.away)];
  return pair.every(corner) ? pair : null;
}

/** One team's corners over the matches that have them. */
export interface CornerLine {
  key: string;
  name: string;
  crest?: string;
  played: number;
  won: number;
  conceded: number;
}

/** Each team's corners in the finished matches with a count (only those). */
export function cornerLines(matches: Match[], corners: Record<string, [number, number]>): CornerLine[] {
  const lines = new Map<string, CornerLine>();
  for (const m of matches) {
    const pair = corners[m.id];
    if (!pair || !hasPublishedResult(m)) continue;
    for (const side of ["home", "away"] as const) {
      const key = teamKey(m, side);
      const line = lines.get(key) ?? {
        key,
        name: m[side],
        crest: side === "home" ? m.homeCrest : m.awayCrest,
        played: 0,
        won: 0,
        conceded: 0,
      };
      line.played += 1;
      line.won += side === "home" ? pair[0] : pair[1];
      line.conceded += side === "home" ? pair[1] : pair[0];
      lines.set(key, line);
    }
  }
  return [...lines.values()];
}

/** Per match, one decimal: teams with more matches counted are not ahead for that. */
export const perMatch = (total: number, played: number) => (played ? Math.round((total / played) * 10) / 10 : 0);

/** Top five by corners won and by fewest conceded, per match. */
export function cornerBoards(lines: CornerLine[]) {
  const rows = (value: (l: CornerLine) => number): StatRow[] =>
    lines.map((l) => ({ key: l.key, name: l.name, team: `${l.played} ${l.played === 1 ? "partido" : "partidos"}`, crest: l.crest, value: value(l) }));
  const order = (ascending: boolean) => (a: StatRow, b: StatRow) =>
    (ascending ? a.value - b.value : b.value - a.value) || a.name.localeCompare(b.name, "es") || a.key.localeCompare(b.key);
  return {
    won: rows((l) => perMatch(l.won, l.played)).sort(order(false)).slice(0, 5),
    conceded: rows((l) => perMatch(l.conceded, l.played)).sort(order(true)).slice(0, 5),
  };
}

/** The demo has no ESPN statistics: steady made-up counts, the same on every visit. */
export function demoCorners(matches: Match[]): Record<string, [number, number]> {
  const out: Record<string, [number, number]> = {};
  for (const m of matches) {
    if (!hasPublishedResult(m)) continue;
    let h = 0;
    for (const c of m.id) h = (h * 31 + c.charCodeAt(0)) % 9973;
    out[m.id] = [2 + (h % 8), 1 + ((h >> 3) % 7)];
  }
  return out;
}
