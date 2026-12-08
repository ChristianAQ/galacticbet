import { useEffect, useMemo, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import type { Match } from "./domain";
import { fromServer } from "./firestoreOnline";
import { db } from "./firebase";
import { createMemoryCache } from "./memoryCache";
import { demoCorners, validTeamStats } from "./teamStats";

const cache = createMemoryCache(6);
const SEASON = /^(PD|CL|PL)-\d{4}$/;

/**
 * Corners of each finished match of a season (`teamStats/{seasonId}`), or
 * null while loading, without them or on any error: corners are a nice
 * extra, so nothing else waits for them or shows an error.
 */
export function useTeamCorners(seasonId: string, demo: boolean, matches: Match[]) {
  const [state, setState] = useState<{ id: string; corners: Record<string, [number, number]> | null }>({
    id: "",
    corners: null,
  });
  const demoData = useMemo(() => (demo ? demoCorners(matches.filter((m) => m.seasonId === seasonId)) : null), [demo, matches, seasonId]);
  useEffect(() => {
    let active = true;
    if (demo || !SEASON.test(seasonId)) return;
    void cache
      .read(
        seasonId,
        async () => {
          if (!db) return null;
          const data = fromServer(await getDoc(doc(db, "teamStats", seasonId))).data();
          return validTeamStats(data) && data.seasonId === seasonId ? data.corners : null;
        },
        15 * 60000,
      )
      .then(
        (corners) => active && setState({ id: seasonId, corners }),
        () => active && setState({ id: seasonId, corners: null }),
      );
    return () => {
      active = false;
    };
  }, [seasonId, demo]);
  if (demo) return demoData;
  return state.id === seasonId ? state.corners : null;
}
