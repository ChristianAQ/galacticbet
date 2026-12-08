import { describe, expect, it } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import type { Match } from "../src/lib/domain";
import type { MatchInsight } from "../src/lib/matchInsightsData";
import {
  cornerBoards,
  cornerLines,
  cornersFromStatistics,
  demoCorners,
  perMatch,
  validTeamStats,
} from "../src/lib/teamStats";
import { syncTeamStats } from "../scripts/syncTeamStats";

const match = (id: string, home: string, away: string, over: Partial<Match> = {}): Match => ({
  id,
  competition: "CL",
  seasonId: "CL-2026",
  roundId: "CL-2026-LEAGUE_STAGE-6",
  matchday: 6,
  stage: "LEAGUE_STAGE",
  utcDate: "2026-12-08T20:00:00Z",
  status: "FINISHED",
  home,
  away,
  homeScore: 0,
  awayScore: 0,
  ...over,
});
const stats = (home: string, away: string) => [
  { label: "Remates", home: "13", away: "13" },
  { label: "Córners", home, away },
];

describe("córners de cada equipo", () => {
  it("lee los córners de las estadísticas de un partido, solo si son cifras", () => {
    expect(cornersFromStatistics(stats("6", "4"))).toEqual([6, 4]);
    expect(cornersFromStatistics(stats("6", "-"))).toBeNull();
    expect(cornersFromStatistics([{ label: "Remates", home: "1", away: "2" }])).toBeNull();
  });

  it("suma a favor y en contra por equipo, solo en partidos terminados con cifra", () => {
    const matches = [
      match("1", "Roma", "Sporting CP"),
      match("2", "Sporting CP", "Napoli", { utcDate: "2026-12-15T20:00:00Z" }),
      match("3", "Napoli", "Roma", { status: "TIMED", homeScore: null, awayScore: null }),
      match("4", "Roma", "Napoli"),
    ];
    const lines = cornerLines(matches, { "1": [6, 4], "2": [3, 7], "3": [9, 9] });
    const roma = lines.find((l) => l.name === "Roma")!;
    const sporting = lines.find((l) => l.name === "Sporting CP")!;
    // Match 3 is not played and match 4 has no count.
    expect(roma).toMatchObject({ played: 1, won: 6, conceded: 4 });
    expect(sporting).toMatchObject({ played: 2, won: 7, conceded: 13 });
    const boards = cornerBoards(lines);
    expect(boards.won.map((r) => [r.name, r.value])).toEqual([
      ["Napoli", 7],
      ["Roma", 6],
      ["Sporting CP", 3.5],
    ]);
    expect(boards.conceded[0]).toMatchObject({ name: "Napoli", value: 3 });
    expect(perMatch(10, 3)).toBe(3.3);
  });

  it("solo acepta un documento bien formado", () => {
    const ok = { version: 1, provider: "ESPN", competition: "CL", seasonId: "CL-2026", updatedAt: "2026-12-09T00:00:00Z", corners: { "1": [6, 4] } };
    expect(validTeamStats(ok)).toBe(true);
    expect(validTeamStats({ ...ok, seasonId: "PD-2026" })).toBe(false);
    expect(validTeamStats({ ...ok, corners: { "1": [6] } })).toBe(false);
    expect(validTeamStats({ ...ok, corners: { "1": [-1, 4] } })).toBe(false);
  });

  it("la demo tiene cifras fijas para los partidos jugados", () => {
    const matches = [match("a", "X", "Y"), match("b", "Y", "Z", { status: "TIMED", homeScore: null, awayScore: null })];
    expect(Object.keys(demoCorners(matches))).toEqual(["a"]);
    expect(demoCorners(matches)).toEqual(demoCorners(matches));
  });
});

describe("sincronizar los córners", () => {
  const insight = (m: Match, home: string, away: string, fetchedAt: string): MatchInsight => ({
    version: 1,
    matchId: m.id,
    competition: m.competition,
    kickoff: m.utcDate,
    provider: "ESPN",
    eventId: "1",
    fetchedAt,
    goals: [],
    lineups: [],
    statistics: stats(home, away),
  });
  const fakeDb = (docs: Map<string, Record<string, unknown>>) => {
    const reads: string[] = [];
    const db = {
      doc: (path: string) => ({
        path,
        get: async () => ({ data: () => docs.get(path) }),
        set: async (data: Record<string, unknown>) => void docs.set(path, data),
      }),
      getAll: async (...refs: { path: string }[]) =>
        refs.map((r) => (reads.push(r.path), { data: () => docs.get(r.path) })),
    } as unknown as Firestore;
    return { db, reads };
  };
  const now = Date.parse("2026-12-09T00:00:00Z");

  it("guarda los córners finales y en la siguiente pasada solo relee los recientes", async () => {
    const old = match("old", "Roma", "Sporting CP", { utcDate: "2026-11-01T20:00:00Z" });
    const fresh = match("fresh", "Napoli", "Club Brugge");
    const live = match("live", "Barça", "Man City", { status: "IN_PLAY", homeScore: 1, awayScore: 0 });
    const docs = new Map<string, Record<string, unknown>>([
      ["matchInsights/old", { insight: insight(old, "6", "4", "2026-11-01T22:10:00Z") }],
      ["matchInsights/fresh", { insight: insight(fresh, "8", "2", "2026-12-08T22:06:00Z") }],
      ["matchInsights/live", { insight: insight(live, "3", "1", "2026-12-08T21:00:00Z") }],
    ]);
    const { db, reads } = fakeDb(docs);
    await syncTeamStats(db, [old, fresh, live], { now, log: () => {} });
    expect(docs.get("teamStats/CL-2026")).toMatchObject({ corners: { old: [6, 4], fresh: [8, 2] } });
    expect(reads.sort()).toEqual(["matchInsights/fresh", "matchInsights/old"]);
    reads.length = 0;
    await syncTeamStats(db, [old, fresh, live], { now, log: () => {} });
    expect(reads).toEqual(["matchInsights/fresh"]);
  });

  it("no toma la cifra de una ficha leída durante el partido", async () => {
    const m = match("m", "Napoli", "Club Brugge");
    const docs = new Map<string, Record<string, unknown>>([
      ["matchInsights/m", { insight: insight(m, "5", "1", "2026-12-08T21:30:00Z") }],
    ]);
    const { db } = fakeDb(docs);
    await syncTeamStats(db, [m], { now, log: () => {} });
    expect(docs.get("teamStats/CL-2026")).toBeUndefined();
  });
});
