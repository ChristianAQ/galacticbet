import type { CompetitionCode } from "./competitions";
export type Mode = "classic" | "exact";
export type Outcome = "1" | "X" | "2";
export interface Prediction {
  home: number;
  away: number;
}
export type PredictionValue = Outcome | Prediction;

export function samePrediction(a: PredictionValue, b: PredictionValue) {
  if (typeof a === "string" || typeof b === "string") return a === b;
  return a.home === b.home && a.away === b.away;
}

export function predictionSummary(value: PredictionValue) {
  return typeof value === "string" ? value : `${value.home} – ${value.away}`;
}
export interface Match {
  id: string;
  competition: CompetitionCode;
  seasonId: string;
  roundId: string;
  matchday: number;
  stage: string;
  utcDate: string;
  status: string;
  home: string;
  away: string;
  homeTeamId?: number | null;
  awayTeamId?: number | null;
  scoreDuration?: string;
  halfTimeHomeScore?: number | null;
  halfTimeAwayScore?: number | null;
  winner?: Outcome | null;
  /** A provisional result before the official one (Football-Data), which always wins. */
  resultProvider?: "SportAPI" | "ESPN";
  sportApiId?: string;
  homeCrest?: string;
  awayCrest?: string;
  homeScore: number | null;
  awayScore: number | null;
}
export const outcome = (home: number, away: number): Outcome =>
  home > away ? "1" : home < away ? "2" : "X";
export function score(
  mode: Mode,
  prediction: Prediction | Outcome,
  result: Prediction,
): number {
  if (typeof prediction === "string")
    return mode === "classic" &&
      prediction === outcome(result.home, result.away)
      ? 1
      : 0;
  if (mode !== "exact") return 0;
  return prediction.home === result.home && prediction.away === result.away
    ? 3
    : outcome(prediction.home, prediction.away) ===
        outcome(result.home, result.away)
      ? 1
      : 0;
}
export function canPredict(
  kickoff: string,
  serverNow: number,
  status = "TIMED",
) {
  return (
    ["TIMED", "SCHEDULED"].includes(status) && serverNow < Date.parse(kickoff)
  );
}
export function validPrediction(value: Prediction) {
  return (
    Number.isInteger(value.home) &&
    Number.isInteger(value.away) &&
    value.home >= 0 &&
    value.away >= 0 &&
    value.home <= 99 &&
    value.away <= 99
  );
}

export const matchStatusLabel: Record<string, string> = {
  SCHEDULED: "Programado",
  TIMED: "Próximamente",
  IN_PLAY: "En juego",
  PAUSED: "Descanso",
  FINISHED: "Finalizado",
  POSTPONED: "Aplazado",
  SUSPENDED: "Suspendido",
  CANCELLED: "Cancelado",
  AWARDED: "Adjudicado",
};

const stages: Record<string, string> = {
  REGULAR_SEASON: "Jornada",
  LEAGUE_STAGE: "Fase liga",
  GROUP_STAGE: "Fase de grupos",
  PLAYOFFS: "Playoffs",
  LAST_128: "Primera ronda",
  LAST_64: "Treintaidosavos",
  PRELIMINARY_ROUND: "Ronda previa",
  FIRST_ROUND: "Primera ronda",
  SECOND_ROUND: "Segunda ronda",
  LAST_32: "Dieciseisavos",
  LAST_16: "Octavos de final",
  QUARTER_FINALS: "Cuartos de final",
  SEMI_FINALS: "Semifinales",
  THIRD_PLACE: "Tercer puesto",
  FINAL: "Final",
  FRIENDLY: "Amistoso",
  QUALIFICATION: "Clasificación",
};
export function roundLabel(match: Pick<Match, "stage" | "matchday">) {
  const stage = stages[match.stage] || match.stage.replaceAll("_", " ");
  return match.stage === "REGULAR_SEASON"
    ? `Jornada ${match.matchday}`
    : `${stage}${match.matchday ? ` · Jornada ${match.matchday}` : ""}`;
}
export function roundLabelFromId(id: string) {
  const parts = id.split("-");
  return roundLabel({ stage: parts[2] || "", matchday: Number(parts[3]) || 0 });
}
export function hasPublishedResult(match: Match) {
  return (
    match.status === "FINISHED" &&
    [match.homeScore, match.awayScore].every(
      (value) =>
        typeof value === "number" && Number.isInteger(value) && value >= 0,
    )
  );
}

// Cancelled/awarded fixtures need no played result. Postponed fixtures remain pending.
export function isRoundComplete(matches: Match[]) {
  return (
    matches.length > 0 &&
    matches.every(
      (match) =>
        ["CANCELLED", "AWARDED"].includes(match.status) ||
        hasPublishedResult(match),
    )
  );
}

/** A match more than this far from the bulk of its round was moved (adelantado o aplazado). */
export const ROUND_SPREAD_MS = 5 * 86_400_000;

/**
 * The bulk of a round and the odd matches moved far from it (a LaLiga
 * matchday with one game brought forward two months for the Supercopa, a
 * Premier match postponed to the spring). Only a small minority counts as
 * moved: two legs of a knockout tie, half and half, stay one round.
 */
export function roundCore<T extends Pick<Match, "utcDate">>(list: T[]): { core: T[]; outliers: T[] } {
  const times = list
    .map((m) => Date.parse(m.utcDate))
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  if (times.length < 3) return { core: list, outliers: [] };
  const median = times[Math.floor((times.length - 1) / 2)];
  const core: T[] = [];
  const outliers: T[] = [];
  for (const m of list) {
    const t = Date.parse(m.utcDate);
    (Number.isFinite(t) && Math.abs(t - median) > ROUND_SPREAD_MS ? outliers : core).push(m);
  }
  return outliers.length * 4 <= list.length ? { core, outliers } : { core: list, outliers: [] };
}

/** A finished round stays the current one this long, to see how it went. */
export const ROUND_AFTERGLOW_MS = 2 * 86_400_000;
/** …but never closer than this to the next round's first kick-off: there is a slip to seal. */
export const NEXT_ROUND_NOTICE_MS = 86_400_000;

export function preferredRound(matches: Match[], now = Date.now()) {
  const valid = matches.filter((m) => Number.isFinite(Date.parse(m.utcDate)));
  // An incomplete archived season must not become the current round of a new season.
  const latestSeasons = new Map<string, string>();
  for (const match of valid) {
    const latest = latestSeasons.get(match.competition);
    if (
      !latest ||
      match.seasonId.localeCompare(latest, "es", { numeric: true }) > 0
    )
      latestSeasons.set(match.competition, match.seasonId);
  }
  const byRound = new Map<string, Match[]>();
  for (const match of valid) {
    if (match.seasonId !== latestSeasons.get(match.competition)) continue;
    const list = byRound.get(match.roundId);
    if (list) list.push(match);
    else byRound.set(match.roundId, [match]);
  }
  // A round is placed, started and finished by its bulk: a single match
  // played weeks earlier or later doesn't make it the current one.
  const rounds = [...byRound]
    .map(([id, all]) => {
      const list = roundCore(all).core;
      return {
        id,
        season: all[0].seasonId,
        list,
        start: Math.min(...list.map((m) => Date.parse(m.utcDate))),
        started: list.some((m) => hasMatchStarted(m, now)),
      };
    })
    .sort(
      (a, b) =>
        a.start - b.start || a.id.localeCompare(b.id, "es", { numeric: true }),
    );
  // A postponed match keeps its round open only until the next round of the
  // season is under way or about to start: it may not be played for weeks.
  const done = (r: (typeof rounds)[number]) =>
    isRoundComplete(r.list) ||
    (rounds.some(
      (n) =>
        n.season === r.season &&
        n.start > r.start &&
        now >= n.start - NEXT_ROUND_NOTICE_MS,
    ) &&
      isRoundComplete(r.list.filter((m) => m.status !== "POSTPONED")));
  // Wait for the whole started round, including missing final scores and the gap
  // between Champions match days. A passing kick-off time never closes a round.
  const current = rounds.find((r) => r.started && !done(r));
  if (current) return current.id;
  // Just finished: it stays for a couple of days (results, table, who won),
  // then the next one takes over — earlier if the next one is about to start.
  const finished = rounds.filter((r) => r.started && done(r)).at(-1);
  if (finished) {
    const end = Math.max(...finished.list.map((m) => Date.parse(m.utcDate)));
    const next = rounds.find((r) => r.start > finished.start && !r.started);
    const until = Math.min(end + ROUND_AFTERGLOW_MS, next ? next.start - NEXT_ROUND_NOTICE_MS : Infinity);
    if (now < until) return finished.id;
  }
  const upcoming = rounds.find(
    (r) =>
      !r.started && r.list.some((m) => canPredict(m.utcDate, now, m.status)),
  );
  return (
    upcoming?.id ||
    rounds.filter((r) => r.started).at(-1)?.id ||
    rounds.at(-1)?.id ||
    ""
  );
}

export function hasMatchStarted(
  match: Pick<Match, "utcDate" | "status">,
  now: number,
) {
  return (
    !["POSTPONED", "CANCELLED"].includes(match.status) &&
    now >= Date.parse(match.utcDate)
  );
}
