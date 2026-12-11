import { ChevronDown, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { duelHistory, finishedAiRounds, playedDuel, type DuelEdge, type DuelMatch } from "../lib/aiDuel";
import { predictionSummary, type Match, type Mode, type PredictionValue } from "../lib/domain";
import type { MachinePicks } from "../lib/machinePicks";
import { haptic } from "../lib/motion";
import { useOwnSlips } from "../lib/useOwnSlips";
import Modal from "./Modal";

/** The AI's mark, small: it plays, but it is not one of the group. */
export function AiMark() {
  return (
    <span className="ai-mark">
      <Sparkles size={11} strokeWidth={2.6} aria-hidden="true" />
      IA
    </span>
  );
}

const points = (n: number) => (n > 0 ? `+${n}` : "0");
const pick = (value?: PredictionValue) => (value ? predictionSummary(value) : "—");

/** What a played match meant for the duel, in a few words. */
function edgeText(row: DuelMatch) {
  if (row.edge === "me") return row.state === "live" ? "Vas tú" : "Para ti";
  if (row.edge === "ai") return row.state === "live" ? "Va la IA" : "Para la IA";
  if (row.same) return "Mismo pronóstico";
  return row.you > 0 ? "Los dos aciertan" : "Ninguno acierta";
}

/** «Partido a partido»: the result of each match played and what it gave each of you. */
export function DuelMatchList({ rows }: { rows: DuelMatch[] }) {
  return (
    <ul className="duel-played">
      {rows.map((row) => {
        const m = row.match;
        return (
          <li key={m.id} className={`is-${row.edge}${row.state === "live" ? " is-live" : ""}`}>
            <p className="duel-played-match">
              <span className="duel-played-team">{m.home}</span>
              <b className="duel-played-score" aria-label={`${m.homeScore} a ${m.awayScore}`}>
                {m.homeScore}–{m.awayScore}
              </b>
              <span className="duel-played-team is-away">{m.away}</span>
            </p>
            <div className="duel-played-picks">
              <PickChip who="you" value={row.mine} points={row.you} live={row.state === "live"} />
              <PickChip who="ai" value={row.its} points={row.ai} live={row.state === "live"} />
              <span className="duel-played-edge">
                {row.state === "live" && <i className="live-dot" aria-hidden="true" />}
                {edgeText(row)}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function PickChip({ who, value, points: n, live }: { who: "you" | "ai"; value?: PredictionValue; points: number; live: boolean }) {
  const hit = n > 0;
  return (
    <span
      className={`duel-pick is-${who}${hit ? " is-hit" : " is-miss"}`}
      aria-label={`${who === "you" ? "Tú" : "La IA"}: ${pick(value)}, ${hit ? `${live ? "acertando" : "acierto"}, ${points(n)}` : live ? "fallando por ahora" : "fallo"}`}
    >
      {who === "you" ? <span className="duel-pick-who">Tú</span> : <AiMark />}
      <b>{pick(value)}</b>
      <em>{points(n)}</em>
    </span>
  );
}

const dayMonth = new Intl.DateTimeFormat("es", { day: "numeric", month: "short", timeZone: "Europe/Madrid" });
const VERDICT: Record<DuelEdge, string> = { me: "Ganaste", ai: "Ganó la IA", even: "Empate" };

/**
 * «Todo el histórico»: every finished round of the season between you and
 * the AI in this group, newest first; each opens to its matches.
 */
export function AiDuelHistory({
  userId,
  groupId,
  seasonId,
  title,
  mode,
  matches,
  machine,
  onClose,
}: {
  userId: string;
  groupId: string;
  seasonId: string;
  /** «LaLiga 2026/27». */
  title: string;
  mode: Mode;
  /** The season's matches. */
  matches: Match[];
  machine?: MachinePicks;
  onClose: () => void;
}) {
  const roundIds = useMemo(
    () => finishedAiRounds(machine, matches).filter((id) => id.startsWith(`${seasonId}-`)),
    [machine, matches, seasonId],
  );
  const { slips, ready } = useOwnSlips(userId, groupId, roundIds, roundIds.length > 0);
  const history = useMemo(() => duelHistory({ machine, slips, matches, mode }), [machine, slips, matches, mode]);
  const [open, setOpen] = useState<string | null>(null);
  const loading = roundIds.length > 0 && !ready;
  const played = history.rounds.length;
  return (
    <Modal title="Tú contra la IA" onClose={onClose} detents={["medium", "large"]} className="duel-history-sheet">
      <p className="duel-history-scope">{title} · en este grupo</p>
      {loading ? (
        <p className="duel-history-empty" role="status">
          Cargando tus jornadas…
        </p>
      ) : !played ? (
        <p className="duel-history-empty">
          Aún no hay ninguna jornada terminada en la que hayáis jugado los dos. Sella tu quiniela y, al acabar la
          jornada, aparecerá aquí.
        </p>
      ) : (
        <>
          <section className="duel-tally" aria-labelledby="duel-tally-title">
            <h3 id="duel-tally-title" className="duel-tally-title">
              Jornadas ganadas
            </h3>
            <dl>
              <div className="is-me">
                <dt>Tú</dt>
                <dd>{history.wins}</dd>
              </div>
              <div className="is-even">
                <dt>Empates</dt>
                <dd>{history.draws}</dd>
              </div>
              <div className="is-ai">
                <dt>IA</dt>
                <dd>{history.losses}</dd>
              </div>
            </dl>
            <div
              className="duel-bar"
              role="img"
              aria-label={`Ganaste ${history.wins}, empatasteis ${history.draws} y ganó la IA ${history.losses} de ${played} jornadas`}
            >
              {history.wins > 0 && <i className="is-me" style={{ flexGrow: history.wins }} />}
              {history.draws > 0 && <i className="is-tie" style={{ flexGrow: history.draws }} />}
              {history.losses > 0 && <i className="is-ai" style={{ flexGrow: history.losses }} />}
            </div>
            <p className="duel-tally-points">
              {played} {played === 1 ? "jornada" : "jornadas"} · Puntos: tú <b>{history.you}</b>, IA <b>{history.ai}</b>
            </p>
          </section>
          <ol className="duel-rounds">
            {history.rounds.map((round) => {
              const expanded = open === round.roundId;
              const bodyId = `duel-round-${round.roundId}`;
              return (
                <li key={round.roundId} className={`is-${round.edge}${expanded ? " is-open" : ""}`}>
                  <button
                    type="button"
                    className="duel-round"
                    aria-expanded={expanded}
                    aria-controls={bodyId}
                    onClick={() => {
                      haptic();
                      setOpen(expanded ? null : round.roundId);
                    }}
                  >
                    <span className="duel-round-name">
                      {round.label}
                      <small>{dayMonth.format(new Date(round.start))}</small>
                    </span>
                    <span className="duel-round-score" aria-label={`Tú ${round.you}, IA ${round.ai}`}>
                      {round.you}–{round.ai}
                    </span>
                    <span className="duel-round-verdict">{VERDICT[round.edge]}</span>
                    <ChevronDown className="duel-round-chevron" size={16} aria-hidden="true" />
                  </button>
                  {expanded && (
                    <div id={bodyId} className="duel-round-body">
                      <DuelMatchList rows={playedDuel(round.matches, mode, round.mine, round.its)} />
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
          <p className="duel-history-note">
            Solo cuentan las jornadas terminadas en las que sellaste tu quiniela, puntuadas como juega el grupo. La IA
            hace la suya antes del cierre, sin ver las cuotas.
          </p>
        </>
      )}
    </Modal>
  );
}
