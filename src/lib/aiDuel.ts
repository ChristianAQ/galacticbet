import { hasPublishedResult, roundLabel, type Match, type Mode, type PredictionValue } from "./domain";
import { asPick, type MachinePicks } from "./machinePicks";
import { pickPoints } from "./roundBoard";
import { samePick } from "./winChances";

/** Who a match (or a round) went to: you, the AI or neither. */
export type DuelEdge = "me" | "ai" | "even";

/** One played match of the duel: the result, both picks and what each scored. */
export interface DuelMatch {
  match: Match;
  /** «final» with a published result; «live» while in play (provisional points). */
  state: "final" | "live";
  mine?: PredictionValue;
  its?: PredictionValue;
  you: number;
  ai: number;
  edge: DuelEdge;
  /** The same pick: it cannot change who wins. */
  same: boolean;
}

const edgeOf = (you: number, ai: number): DuelEdge => (you > ai ? "me" : ai > you ? "ai" : "even");

/**
 * The matches of a round already played or in play, each resolved for you
 * and the AI: the ones in play first, then the latest finished.
 */
export function playedDuel(
  matches: Match[],
  mode: Mode,
  mine: Record<string, PredictionValue | undefined>,
  its: Record<string, PredictionValue | undefined>,
): DuelMatch[] {
  const rows: DuelMatch[] = [];
  for (const match of matches) {
    const you = pickPoints(mode, mine[match.id], match);
    const ai = pickPoints(mode, its[match.id], match);
    // Not started, or no score yet.
    if (you === null && ai === null) continue;
    rows.push({
      match,
      state: hasPublishedResult(match) ? "final" : "live",
      mine: mine[match.id],
      its: its[match.id],
      you: you ?? 0,
      ai: ai ?? 0,
      edge: edgeOf(you ?? 0, ai ?? 0),
      same: samePick(mine[match.id], its[match.id]),
    });
  }
  return rows.sort(
    (a, b) =>
      Number(a.state === "final") - Number(b.state === "final") ||
      Date.parse(b.match.utcDate) - Date.parse(a.match.utcDate) ||
      a.match.id.localeCompare(b.match.id),
  );
}

export interface DuelRound {
  roundId: string;
  label: string;
  /** First kick-off of the round. */
  start: string;
  you: number;
  ai: number;
  edge: DuelEdge;
  matches: Match[];
  mine: Record<string, PredictionValue>;
  its: Record<string, PredictionValue>;
}
export interface DuelHistory {
  /** Newest first. */
  rounds: DuelRound[];
  wins: number;
  draws: number;
  losses: number;
  you: number;
  ai: number;
}

const over = (m: Match) => hasPublishedResult(m) || ["POSTPONED", "CANCELLED"].includes(m.status);

/** The finished rounds of a season the AI played and you sealed: what each scored. */
export function finishedAiRounds(machine: MachinePicks | undefined, matches: Match[]) {
  if (!machine) return [];
  return Object.keys(machine.rounds).filter((roundId) => {
    const fixtures = matches.filter((m) => m.roundId === roundId);
    return fixtures.length > 0 && fixtures.every(over) && fixtures.some(hasPublishedResult);
  });
}

/**
 * Every finished round of the season between you and the AI, scored the
 * group's way: rounds without your slip (or without the AI's) do not count.
 */
export function duelHistory({
  machine,
  slips,
  matches,
  mode,
}: {
  machine: MachinePicks | undefined;
  slips: Record<string, Record<string, PredictionValue>>;
  matches: Match[];
  mode: Mode;
}): DuelHistory {
  const history: DuelHistory = { rounds: [], wins: 0, draws: 0, losses: 0, you: 0, ai: 0 };
  for (const roundId of finishedAiRounds(machine, matches)) {
    const mine = slips[roundId];
    if (!mine || !Object.keys(mine).length) continue;
    const its = Object.fromEntries(
      Object.entries(machine!.rounds[roundId].matches).flatMap(([id, m]) => (m.ai ? [[id, asPick(m.ai, mode)]] : [])),
    );
    if (!Object.keys(its).length) continue;
    const fixtures = matches
      .filter((m) => m.roundId === roundId)
      .sort((a, b) => Date.parse(a.utcDate) - Date.parse(b.utcDate) || a.id.localeCompare(b.id));
    let you = 0,
      ai = 0;
    for (const m of fixtures) {
      if (!hasPublishedResult(m)) continue;
      you += pickPoints(mode, mine[m.id], m) ?? 0;
      ai += pickPoints(mode, its[m.id], m) ?? 0;
    }
    const edge = edgeOf(you, ai);
    history.rounds.push({ roundId, label: roundLabel(fixtures[0]), start: fixtures[0].utcDate, you, ai, edge, matches: fixtures, mine, its });
    history.you += you;
    history.ai += ai;
    if (edge === "me") history.wins++;
    else if (edge === "ai") history.losses++;
    else history.draws++;
  }
  history.rounds.sort((a, b) => Date.parse(b.start) - Date.parse(a.start) || b.roundId.localeCompare(a.roundId));
  return history;
}
