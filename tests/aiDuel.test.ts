import { describe, expect, it } from "vitest";
import { duelHistory, finishedAiRounds, playedDuel } from "../src/lib/aiDuel";
import type { Match } from "../src/lib/domain";
import type { MachinePicks } from "../src/lib/machinePicks";

const match = (id: string, roundId: string, over: Partial<Match> = {}): Match => ({
  id,
  competition: "PD",
  seasonId: "PD-2026",
  roundId,
  matchday: Number(roundId.split("-").at(-1)),
  stage: "REGULAR_SEASON",
  utcDate: "2026-11-28T20:00:00Z",
  status: "TIMED",
  home: `Local ${id}`,
  away: `Visitante ${id}`,
  homeScore: null,
  awayScore: null,
  ...over,
});
const done = (id: string, roundId: string, home: number, away: number, utcDate = "2026-11-28T20:00:00Z") =>
  match(id, roundId, { status: "FINISHED", homeScore: home, awayScore: away, utcDate });
const R13 = "PD-2026-REGULAR_SEASON-13";
const R14 = "PD-2026-REGULAR_SEASON-14";
const R15 = "PD-2026-REGULAR_SEASON-15";

describe("tú contra la IA, partido a partido", () => {
  it("resuelve cada partido jugado: en juego primero, luego el último terminado", () => {
    const matches = [
      done("a", R14, 2, 0, "2026-11-28T15:00:00Z"),
      done("b", R14, 1, 1, "2026-11-28T18:00:00Z"),
      match("c", R14, { status: "IN_PLAY", homeScore: 0, awayScore: 1, utcDate: "2026-11-28T20:00:00Z" }),
      match("d", R14, { utcDate: "2026-11-29T20:00:00Z" }),
    ];
    const rows = playedDuel(matches, "classic", { a: "1", b: "1", c: "2", d: "1" }, { a: "1", b: "X", c: "1", d: "X" });
    expect(rows.map((r) => [r.match.id, r.state, r.you, r.ai, r.edge, r.same])).toEqual([
      ["c", "live", 1, 0, "me", false],
      ["b", "final", 0, 1, "ai", false],
      ["a", "final", 1, 1, "even", true],
    ]);
  });

  it("puntúa marcadores exactos como el grupo", () => {
    const rows = playedDuel([done("a", R14, 2, 1)], "exact", { a: { home: 2, away: 1 } }, { a: { home: 1, away: 0 } });
    expect(rows[0].you).toBeGreaterThan(rows[0].ai);
    expect(rows[0].edge).toBe("me");
  });
});

describe("el histórico contra la IA", () => {
  const machine: MachinePicks = {
    formatVersion: 1,
    seasonId: "PD-2026",
    rounds: {
      [R13]: { frozenAt: "", deadline: "", matches: { a: { ai: { home: 1, away: 0 } }, b: { ai: { home: 0, away: 0 } } } },
      [R14]: { frozenAt: "", deadline: "", matches: { c: { ai: { home: 2, away: 1 } } } },
      [R15]: { frozenAt: "", deadline: "", matches: { e: { ai: { home: 1, away: 1 } } } },
    },
  };
  const matches = [
    done("a", R13, 1, 0, "2026-11-21T20:00:00Z"),
    done("b", R13, 2, 2, "2026-11-22T20:00:00Z"),
    done("c", R14, 0, 3, "2026-11-28T20:00:00Z"),
    match("x", R14, { status: "POSTPONED", utcDate: "2026-11-29T20:00:00Z" }),
    // Still to play: not in the history.
    match("e", R15, { utcDate: "2026-12-12T20:00:00Z" }),
  ];

  it("solo cuenta jornadas terminadas que jugó la IA", () => {
    expect(finishedAiRounds(machine, matches).sort()).toEqual([R13, R14]);
    expect(finishedAiRounds(undefined, matches)).toEqual([]);
  });

  it("suma victorias, empates y puntos, de la más reciente a la más antigua", () => {
    const history = duelHistory({
      machine,
      slips: { [R13]: { a: "1", b: "1" }, [R14]: { c: "2" }, [R15]: { e: "1" } },
      matches,
      mode: "classic",
    });
    expect(history.rounds.map((r) => [r.label, r.you, r.ai, r.edge])).toEqual([
      ["Jornada 14", 1, 0, "me"],
      ["Jornada 13", 1, 2, "ai"],
    ]);
    expect(history).toMatchObject({ wins: 1, draws: 0, losses: 1, you: 2, ai: 2 });
  });

  it("no cuenta las jornadas sin tu boleto", () => {
    const history = duelHistory({ machine, slips: { [R14]: { c: "1" } }, matches, mode: "classic" });
    expect(history.rounds.map((r) => [r.label, r.edge])).toEqual([["Jornada 14", "even"]]);
    expect(history).toMatchObject({ wins: 0, draws: 1, losses: 0 });
  });
});
