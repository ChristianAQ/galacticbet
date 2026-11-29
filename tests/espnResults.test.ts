import { describe, expect, it } from "vitest";
import type { Match } from "../src/lib/domain";
import { espnFinal, finishFromEspn, overdueMatches } from "../scripts/espnResults";
import type { EspnEvent } from "../scripts/espn";
import { preserveSportResult } from "../scripts/sportApi";
import { decodeCalendar } from "../src/lib/calendar";

const now = Date.parse("2026-11-29T18:00:00Z");
const match = (over: Partial<Match> = {}): Match => ({
  id: "564762",
  competition: "PD",
  seasonId: "PD-2026",
  roundId: "PD-2026-REGULAR_SEASON-14",
  matchday: 14,
  stage: "REGULAR_SEASON",
  utcDate: "2026-11-28T20:00:00Z",
  status: "TIMED",
  home: "Real Madrid",
  away: "Alavés",
  homeScore: null,
  awayScore: null,
  ...over,
});
const event = (over: Partial<EspnEvent> = {}): EspnEvent => ({
  id: "1",
  competition: "PD",
  kickoff: "2026-11-28T20:00Z",
  home: "Real Madrid",
  away: "Alavés",
  homeId: "86",
  awayId: "96",
  state: "STATUS_FULL_TIME",
  homeScore: 1,
  awayScore: 2,
  ...over,
});

describe("resultados de ESPN para partidos atrasados", () => {
  it("solo los que deberían haber acabado y siguen sin resultado, de la última semana", () => {
    const list = [
      match(),
      match({ id: "playing", utcDate: "2026-11-29T17:00:00Z" }),
      match({ id: "done", status: "FINISHED", homeScore: 1, awayScore: 0 }),
      match({ id: "old", utcDate: "2026-11-15T20:00:00Z" }),
    ];
    expect(overdueMatches(list, now).map((m) => m.id)).toEqual(["564762"]);
  });

  it("pone el marcador de 90 minutos de ESPN como provisional", () => {
    expect(espnFinal(match(), [event()])).toMatchObject({
      status: "FINISHED",
      homeScore: 1,
      awayScore: 2,
      winner: "2",
      scoreDuration: "REGULAR",
      resultProvider: "ESPN",
    });
    // Each provider writes the clubs its own way.
    expect(espnFinal(match({ home: "Atleti", away: "Elche" }), [event({ home: "Atlético Madrid", away: "Elche" })])).not.toBeNull();
  });

  it("nunca prórroga, penaltis, un partido sin acabar, otro rival u otra hora", () => {
    for (const e of [
      event({ state: "STATUS_FINAL_AET" }),
      event({ state: "STATUS_FINAL_PEN" }),
      event({ state: "STATUS_SECOND_HALF" }),
      event({ homeScore: undefined }),
      event({ away: "Getafe CF" }),
      event({ kickoff: "2026-11-28T21:00Z" }),
    ])
      expect(espnFinal(match(), [e])).toBeNull();
  });

  it("el oficial atrasado no lo borra, y el oficial siempre manda", () => {
    const provisional = espnFinal(match(), [event()])!;
    // Football-Data still «TIMED»: the provisional result stays.
    expect(preserveSportResult(match(), provisional)).toMatchObject({ status: "FINISHED", homeScore: 1, resultProvider: "ESPN" });
    // Football-Data's final result: it replaces it.
    const official = match({ status: "FINISHED", homeScore: 2, awayScore: 2, winner: "X", scoreDuration: "REGULAR" });
    expect(preserveSportResult(official, provisional)).toEqual(official);
  });

  it("escribe los partidos y el calendario, y lo deja listo para puntuar", async () => {
    const docs = new Map<string, Record<string, unknown>>();
    const batches: string[] = [];
    const db = {
      doc: (path: string) => ({ path }),
      batch: () => ({
        set: (ref: { path: string }, data: Record<string, unknown>) => (batches.push(ref.path), docs.set(ref.path, data)),
        commit: async () => undefined,
      }),
    } as unknown as import("firebase-admin/firestore").Firestore;
    (db as unknown as { doc: (p: string) => unknown }).doc = (path: string) => ({
      path,
      set: async (data: Record<string, unknown>) => void docs.set(path, data),
    });
    const cache = new Map([["PD-2026", [match(), match({ id: "later", utcDate: "2026-12-05T20:00:00Z" })]]]);
    const client = { scoreboard: async () => [event()] } as unknown as import("../scripts/espn").EspnClient;
    expect(await finishFromEspn(db, cache, { now, client, log: () => {} })).toBe(1);
    expect(batches).toEqual(["matches/564762"]);
    expect(docs.get("matches/564762")).toMatchObject({ status: "FINISHED", homeScore: 1, awayScore: 2, resultProvider: "ESPN" });
    const calendar = docs.get("calendars/PD-2026")!;
    expect(calendar.scoringPending).toBe(true);
    expect(decodeCalendar(calendar).find((m) => m.id === "564762")).toMatchObject({ status: "FINISHED", resultProvider: "ESPN" });
    expect(cache.get("PD-2026")![0]).toMatchObject({ status: "FINISHED" });
  });
});
