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
import type { EspnClient, EspnEvent } from "../scripts/espn";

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
  /** ESPN with no match: the stored files are the only source. */
  const noEspn: EspnClient = { scoreboard: async () => [], summary: async () => ({}) };
  const quiet = { now, log: () => {}, client: noEspn, pause: 0 };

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
    await syncTeamStats(db, [old, fresh, live], quiet);
    expect(docs.get("teamStats/CL-2026")).toMatchObject({ corners: { old: [6, 4], fresh: [8, 2] } });
    expect(reads.sort()).toEqual(["matchInsights/fresh", "matchInsights/old"]);
    reads.length = 0;
    await syncTeamStats(db, [old, fresh, live], quiet);
    expect(reads).toEqual(["matchInsights/fresh"]);
  });

  it("no toma la cifra de una ficha leída durante el partido", async () => {
    const m = match("m", "Napoli", "Club Brugge");
    const docs = new Map<string, Record<string, unknown>>([
      ["matchInsights/m", { insight: insight(m, "5", "1", "2026-12-08T21:30:00Z") }],
    ]);
    const { db } = fakeDb(docs);
    await syncTeamStats(db, [m], quiet);
    expect(docs.get("teamStats/CL-2026")).toBeUndefined();
  });

  it("busca en ESPN los partidos terminados sin córners y solo acepta el final", async () => {
    const m = match("m", "Roma", "Sporting CP", { utcDate: "2026-11-01T20:00:00Z", homeScore: 2, awayScore: 1 });
    const event: EspnEvent = {
      id: "99", competition: "CL", kickoff: m.utcDate, home: "AS Roma", away: "Sporting CP",
      homeId: "10", awayId: "20", state: "STATUS_FULL_TIME", homeScore: 2, awayScore: 1,
    };
    const team = (id: string, name: string, score: string, side: string) => ({ homeAway: side, score, team: { id, displayName: name } });
    const summary = {
      header: {
        id: "99",
        league: { slug: "uefa.champions" },
        competitions: [{ id: "99", date: m.utcDate, status: { type: { name: "STATUS_FULL_TIME" } }, competitors: [team("10", "AS Roma", "2", "home"), team("20", "Sporting CP", "1", "away")] }],
      },
      boxscore: {
        teams: [
          { team: { id: "10" }, statistics: [{ name: "wonCorners", displayValue: "7" }] },
          { team: { id: "20" }, statistics: [{ name: "wonCorners", displayValue: "3" }] },
        ],
      },
    };
    const calls: string[] = [];
    const client = (state: string): EspnClient => ({
      scoreboard: async (_c, from, to) => (calls.push(`scoreboard ${from}-${to}`), [{ ...event, state }]),
      summary: async (_c, id) => (calls.push(`summary ${id}`), summary),
    });
    // A file read before kick-off already names the ESPN event: only its summary is needed.
    const docs = new Map<string, Record<string, unknown>>([
      ["matchInsights/m", { insight: { ...insight(m, "0", "0", "2026-11-01T12:00:00Z"), eventId: "99", statistics: [] } }],
    ]);
    const { db } = fakeDb(docs);
    await syncTeamStats(db, [m], { ...quiet, client: client("STATUS_FULL_TIME") });
    expect(calls).toEqual(["summary 99"]);
    expect(docs.get("teamStats/CL-2026")).toMatchObject({ corners: { m: [7, 3] } });
    // Once counted, ESPN is not asked again.
    calls.length = 0;
    await syncTeamStats(db, [m], { ...quiet, client: client("STATUS_FULL_TIME") });
    expect(calls).toEqual([]);
    // Without a file, the round's scoreboard finds the event first.
    const bare = fakeDb(new Map());
    await syncTeamStats(bare.db, [m], { ...quiet, client: client("STATUS_FULL_TIME") });
    expect(calls).toEqual(["scoreboard 20261101-20261101", "summary 99"]);
    // A match ESPN has not closed yet gives no figure.
    calls.length = 0;
    const open = fakeDb(new Map());
    await syncTeamStats(open.db, [m], { ...quiet, client: client("STATUS_SECOND_HALF") });
    expect(calls).toEqual(["scoreboard 20261101-20261101"]);
  });

  it("si ESPN falla, conserva lo que ya tenía", async () => {
    const m = match("m", "Roma", "Sporting CP", { utcDate: "2026-11-01T20:00:00Z" });
    const { db } = fakeDb(new Map());
    const failing: EspnClient = { scoreboard: async () => Promise.reject(new Error("429")), summary: async () => ({}) };
    await expect(syncTeamStats(db, [m], { ...quiet, client: failing })).resolves.toBeUndefined();
  });
});
