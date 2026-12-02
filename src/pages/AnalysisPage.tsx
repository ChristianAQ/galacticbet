import {
  AlertTriangle,
  CalendarClock,
  Check,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Layers,
  Sparkles,
  Minus,
  X,
} from "lucide-react";
import { useMemo, useState, type CSSProperties } from "react";
import { Link } from "react-router-dom";
import CompetitionLogo from "../components/CompetitionLogo";
import Segmented from "../components/Segmented";
import { SkeletonRows } from "../components/Skeleton";
import { Crest, Empty, PageTitle } from "../components/ui";
import {
  ANALYSIS_COMPETITIONS,
  MARKET_NAMES,
  archivedRecord,
  comboLegs,
  comboOf,
  isPlayerMarket,
  modelName,
  winChance,
  nextAnalysis,
  pickKey,
  pickLabel,
  picksOf,
  settlePick,
  trackRecord,
  type AnalysisCompetition,
  type AnalysisMatch,
  type AnalysisPick,
  type BettingAnalysis,
  type PickResult,
  type RecordArchive,
  type RecordKind,
} from "../lib/bettingAnalysis";
import { competitionName } from "../lib/competitions";
import type { Match } from "../lib/domain";
import { BreakEven, GoalChances, OutcomeChances, SourceTag } from "../components/BetCharts";
import { ComboCard, ComboPanel, ComboResult, ComboToggle, ValueChip } from "../components/BetCombo";
import { ConfidenceChip, MatchOptions } from "../components/BetOptions";
import BetGuide from "../components/BetGuide";
import TeamForm from "../components/TeamForm";
import { demoAnalysisBoard } from "../lib/demoAnalysis";
import { haptic } from "../lib/motion";
import { useAnalysisBoard } from "../lib/useAnalysisBoard";
import "../styles/analysis.css";

type Filter = "all" | AnalysisCompetition;
const odds = new Intl.NumberFormat("es", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const units = new Intl.NumberFormat("es", { minimumFractionDigits: 1, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const day = new Intl.DateTimeFormat("es", { weekday: "long", day: "numeric", month: "long" });
const shortDay = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", month: "short" });
const hour = new Intl.DateTimeFormat("es", { hour: "2-digit", minute: "2-digit" });
const when = new Intl.DateTimeFormat("es", { weekday: "long", hour: "2-digit", minute: "2-digit" });
const stamp = new Intl.DateTimeFormat("es", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const ago = new Intl.RelativeTimeFormat("es", { numeric: "auto" });
/** The day of an analysis, at noon in Spain so no time zone moves it. */
const dayOf = (a: BettingAnalysis) => new Date(`${a.date}T12:00:00`);

function relative(iso: string) {
  const minutes = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  if (minutes < 60) return ago.format(-minutes, "minute");
  const hours = Math.round(minutes / 60);
  return hours < 36 ? ago.format(-hours, "hour") : ago.format(-Math.round(hours / 24), "day");
}

const RESULT: Record<PickResult, { label: string; icon: typeof Check }> = {
  won: { label: "Acertada", icon: Check },
  lost: { label: "Fallada", icon: X },
  void: { label: "Nula", icon: Minus },
};

function ResultBadge({ pick, match }: { pick: AnalysisPick; match?: Match }) {
  const result = settlePick(pick, match);
  if (result) {
    const { label, icon: Icon } = RESULT[result];
    const gain = result === "won" ? pick.price - 1 : result === "lost" ? -1 : 0;
    return (
      <span className={`bet-result is-${result}`}>
        <Icon size={14} strokeWidth={3} aria-hidden="true" />
        {label}
        {result !== "void" && <b>{units.format(gain)} u</b>}
        {match && match.homeScore !== null && match.awayScore !== null && (
          <small>
            {match.homeScore}-{match.awayScore}
          </small>
        )}
      </span>
    );
  }
  if (match?.status === "IN_PLAY" || match?.status === "PAUSED")
    return (
      <span className="bet-result is-live">
        En juego{match.homeScore !== null && ` · ${match.homeScore}-${match.awayScore}`}
      </span>
    );
  return null;
}

/**
 * Secondary text, folded: the AI's words (preview, reason, risk) and where
 * this match's figures come from. What each figure means is in the guide.
 */
function Why({
  analysis,
  game,
  pick,
  preview = true,
  onHelp,
}: {
  analysis: BettingAnalysis;
  game?: AnalysisMatch;
  pick?: AnalysisPick;
  preview?: boolean;
  onHelp: () => void;
}) {
  const book = pick?.book ?? game?.pick?.book ?? analysis.bookmaker;
  const words = [preview && game?.preview, pick?.reason].filter(Boolean) as string[];
  return (
    <details className="bet-why">
      <summary>
        Por qué y de dónde sale
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className="bet-why-body">
        {(words.length > 0 || pick?.risk) && (
          <div className="bet-why-ai">
            <span className="bet-why-label">
              Según la IA <SourceTag kind="ia" />
            </span>
            {words.map((w) => (
              <p key={w}>{w}</p>
            ))}
            {pick?.risk && (
              <p className="bet-risk">
                <AlertTriangle size={15} aria-hidden="true" />
                {pick.risk}
              </p>
            )}
          </div>
        )}
        <dl className="bet-sources">
          <div>
            <dt>Cuotas</dt>
            <dd>
              {book}
              {game?.market?.source === "Pinnacle" || pick?.fair !== undefined ? "; mercado, Pinnacle" : ""}
            </dd>
          </div>
          {game?.sources?.length ? (
            <div>
              <dt>Leído por la IA</dt>
              <dd>{game.sources.join(" · ")}</dd>
            </div>
          ) : null}
          {pick && (
            <div>
              <dt>Solidez</dt>
              <dd>
                {pick.confidence}
                {isPlayerMarket(pick.market) ? " · apuesta de jugador, sin cuota de Pinnacle" : ""}
              </dd>
            </div>
          )}
        </dl>
        <button type="button" className="text-button bet-why-help" onClick={onHelp}>
          <CircleHelp size={15} aria-hidden="true" /> Qué significa cada dato
        </button>
      </div>
    </details>
  );
}

/**
 * «Ficha técnica»: that the report is the AI's, which model, when, with
 * what. Folded to one line; the details on demand.
 */
function ReportSheet({ analysis }: { analysis: BettingAnalysis }) {
  const ai = analysis.ai;
  const model = ai?.model ? modelName(ai.model) : "Claude";
  const options = analysis.matches.reduce((n, m) => n + (m.options?.length ?? 0), 0);
  const sharp = analysis.matches.some((m) => m.market?.source === "Pinnacle");
  const work = [
    ai?.searches !== undefined &&
      (ai.searches === 0 ? "sin búsqueda web" : `${ai.searches} ${ai.searches === 1 ? "búsqueda web" : "búsquedas web"}`),
    ai?.seconds !== undefined && `${ai.seconds} s`,
  ].filter(Boolean);
  return (
    <details className="bet-sheet">
      <summary>
        <Sparkles size={15} aria-hidden="true" />
        <span>
          Hecho por IA · <b>{model}</b> · {relative(analysis.generatedAt)}
        </span>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <div className="bet-sheet-body">
        <p>
          La IA estima la probabilidad de cada apuesta, elige las recomendaciones y escribe los textos: lo verás marcado
          con <SourceTag kind="ia" />. Las cuotas, el mercado y las estadísticas son datos reales: <SourceTag kind="datos" />.
        </p>
        <dl>
          <div>
            <dt>Modelo</dt>
            <dd>
              {model}
              {work.length ? ` · ${work.join(" · ")}` : ""}
            </dd>
          </div>
          <div>
            <dt>Hecho</dt>
            <dd>
              {stamp.format(new Date(analysis.generatedAt))} ({relative(analysis.generatedAt)})
            </dd>
          </div>
          <div>
            <dt>Cuotas</dt>
            <dd>
              {analysis.bookmaker}, a las {hour.format(new Date(analysis.oddsAt))}
              {/bet365/i.test(analysis.bookmaker) ? "" : " (bet365 no estaba al día)"}
            </dd>
          </div>
          <div>
            <dt>Mercado</dt>
            <dd>{sharp ? "Pinnacle, sin su margen" : "sin Pinnacle: la propia casa, sin su margen"}</dd>
          </div>
          <div>
            <dt>Estadísticas</dt>
            <dd>resultados oficiales de Football-Data</dd>
          </div>
          <div>
            <dt>Alcance</dt>
            <dd>
              {analysis.matches.length} {analysis.matches.length === 1 ? "partido" : "partidos"}
              {options ? ` · ${options} cuotas evaluadas` : ""}
            </dd>
          </div>
        </dl>
      </div>
    </details>
  );
}

/** Your combinada while you build it: which bets are in, add or take out, empty it. */
interface Slip {
  has: (pick: AnalysisPick) => boolean;
  toggle: (pick: AnalysisPick) => void;
  clear: () => void;
}

/** Where a bet with value sits on the page (a match can have two). */
const pickAnchor = (pick: AnalysisPick) => `bet-pick-${pickKey(pick).replace(/[^a-zA-Z0-9_-]/g, "_")}`;

/** A bet in full inside its match: what, price, verdict, chance, «¿Compensa?» and, for the extra ones, why. */
function PickBlock({
  pick,
  game,
  match,
  title,
  slip,
  reason = false,
}: {
  pick: AnalysisPick;
  game: AnalysisMatch;
  match?: Match;
  title: string;
  slip?: Slip;
  reason?: boolean;
}) {
  return (
    <div className="bet-best" id={pickAnchor(pick)}>
      <div className="bet-best-main">
        <span>
          <span className="eyebrow">
            {title} · {MARKET_NAMES[pick.market]}
          </span>
          <strong>{pickLabel(pick, game.home, game.away)}</strong>
        </span>
        <span className="bet-best-price">
          <b className="numeral">{odds.format(pick.price)}</b>
          <small>{pick.book ?? "bet365"}</small>
        </span>
      </div>
      <div className="bet-pick-tags">
        <ValueChip pick={pick} />
        <ConfidenceChip chance={winChance(pick)} />
        <ResultBadge pick={pick} match={match} />
        {slip && <ComboToggle pick={pick} inSlip={slip.has(pick)} onToggle={slip.toggle} />}
      </div>
      <BreakEven pick={pick} />
      {reason && pick.reason && <p className="bet-best-reason">{pick.reason}</p>}
    </div>
  );
}

/**
 * One match, folded to a line: the teams and the AI's recommendation with
 * its price and verdict. Open: the market and the form, the recommendation in
 * full, any other bet of the match that pays well, every price and the words.
 */
function GameCard({
  analysis,
  game,
  match,
  matches,
  index,
  valuePicks,
  slip,
  open,
  onToggle,
  onHelp,
}: {
  analysis: BettingAnalysis;
  game: AnalysisMatch;
  match?: Match;
  matches: Match[];
  index: number;
  /** This match's bets that pay well. */
  valuePicks: AnalysisPick[];
  slip?: Slip;
  open: boolean;
  onToggle: () => void;
  onHelp: () => void;
}) {
  const pick = game.pick;
  const bodyId = `bet-game-body-${game.matchId}`;
  const others = valuePicks.filter((p) => !pick || pickKey(p) !== pickKey(pick));
  return (
    <li className={`bet-game${open ? " is-open" : ""}`} id={`bet-game-${game.matchId}`} style={{ "--i": index } as CSSProperties}>
      <button type="button" className="bet-game-toggle" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        <span className="bet-game-head">
          <Crest src={game.homeCrest} />
          <Crest src={game.awayCrest} />
          <strong>
            {game.home} – {game.away}
          </strong>
          <time dateTime={game.utcDate}>{hour.format(new Date(game.utcDate))}</time>
          <ChevronDown className="bet-game-chevron" size={18} aria-hidden="true" />
        </span>
        {pick && !open && (
          <span className="bet-game-summary">
            <span>
              <small>Recomendación</small>
              <strong>{pickLabel(pick, game.home, game.away)}</strong>
            </span>
            <b className="numeral">{odds.format(pick.price)}</b>
            <span className="bet-game-summary-tags">
              <ValueChip pick={pick} />
              {others.length > 0 && (
                <span className="bet-game-more">
                  +{others.length} {others.length === 1 ? "que paga bien" : "que pagan bien"}
                </span>
              )}
              <ResultBadge pick={pick} match={match} />
            </span>
          </span>
        )}
      </button>
      {/* The match itself (preview, line-ups, live, report), folded or not. */}
      <Link
        to={`/partido/${encodeURIComponent(game.matchId)}`}
        className="bet-game-match"
        aria-label={`Ver el partido ${game.home} – ${game.away}`}
      >
        Ver partido
        <ChevronRight size={16} aria-hidden="true" />
      </Link>
      {open && (
        <div className="bet-game-body" id={bodyId}>
          {game.market && <OutcomeChances market={game.market} home={game.home} away={game.away} />}
          {game.market && <GoalChances market={game.market} />}
          {match && (
            <div className="bet-form">
              <span className="bet-chart-title">
                Forma <SourceTag kind="datos" />
              </span>
              <span className="bet-form-row">
                <span>{game.home}</span>
                <TeamForm match={match} side="home" matches={matches} />
              </span>
              <span className="bet-form-row">
                <span>{game.away}</span>
                <TeamForm match={match} side="away" matches={matches} />
              </span>
            </div>
          )}
          {pick && <PickBlock pick={pick} game={game} match={match} title="Recomendación" slip={slip} />}
          {others.map((p) => (
            <PickBlock key={pickKey(p)} pick={p} game={game} match={match} title="También paga bien" slip={slip} reason />
          ))}
          {game.options?.length ? (
            <MatchOptions options={game.options} home={game.home} away={game.away} recommended={pick} />
          ) : null}
          <Why analysis={analysis} game={game} pick={pick} onHelp={onHelp} />
        </div>
      )}
    </li>
  );
}

/** «Combinada de valor»: one row with its price; open, the whole of it. */
function ComboRow({ analysis, games, byId }: { analysis: BettingAnalysis; games: Map<string, AnalysisMatch>; byId: Map<string, Match> }) {
  const combo = comboLegs(analysis);
  if (combo.length < 2) return null;
  return (
    <details className="bet-hl-combo">
      <summary>
        <Layers size={17} aria-hidden="true" />
        <span>
          <strong>Combinada de valor</strong>
          <small>{combo.length} apuestas que pagan bien, de distintos partidos</small>
        </span>
        <b className="numeral">{odds.format(comboOf(combo).price)}</b>
        <ChevronDown size={16} aria-hidden="true" />
      </summary>
      <ComboCard legs={combo} games={games} byId={byId} />
    </details>
  );
}

function AnalysisDay({
  analysis,
  byId,
  matches,
  latest,
  slip,
  slipLegs = [],
  onHelp,
}: {
  analysis: BettingAnalysis;
  byId: Map<string, Match>;
  matches: Match[];
  latest: boolean;
  slip?: Slip;
  slipLegs?: AnalysisPick[];
  onHelp: () => void;
}) {
  const games = new Map(analysis.matches.map((m) => [m.matchId, m]));
  // Folded matches: a short list to scan; a single match opens on its own.
  const [opened, setOpened] = useState<{ id: string; ids: Set<string> }>(() => ({
    id: analysis.id,
    ids: new Set(analysis.matches.length === 1 ? [analysis.matches[0].matchId] : []),
  }));
  const openIds = opened.id === analysis.id ? opened.ids : new Set<string>();
  const toggle = (matchId: string) => {
    const ids = new Set(openIds);
    if (!ids.delete(matchId)) ids.add(matchId);
    setOpened({ id: analysis.id, ids });
  };
  return (
    <article className={`bet-day${latest ? " is-latest" : ""}`} aria-labelledby={`bet-${analysis.id}`}>
      <section className="bet-report">
        <header className="bet-day-head">
          <CompetitionLogo code={analysis.competition} small />
          <span>
            {competitionName(analysis.competition, true)} · {day.format(dayOf(analysis))}
          </span>
        </header>
        <h2 id={`bet-${analysis.id}`}>{analysis.headline}</h2>
        <p className="bet-summary">{analysis.summary}</p>
        <ReportSheet analysis={analysis} />
      </section>
      <ComboRow analysis={analysis} games={games} byId={byId} />
      {slip && slipLegs.length > 0 && (
        <ComboPanel legs={slipLegs} games={games} onRemove={slip.toggle} onClear={slip.clear} />
      )}
      <section className="bet-section" aria-labelledby={`bet-games-${analysis.id}`}>
        <h3 className="bet-subhead" id={`bet-games-${analysis.id}`}>
          Partidos{" "}
          <small>
            {analysis.picks.length
              ? `${analysis.picks.length} ${analysis.picks.length === 1 ? "apuesta paga" : "apuestas pagan"} bien`
              : "Ninguna cuota paga bien"}
          </small>
        </h3>
        <ul className="bet-games">
          {analysis.matches.map((m, i) => (
            <GameCard
              key={m.matchId}
              analysis={analysis}
              game={m}
              match={byId.get(m.matchId)}
              matches={matches}
              index={i}
              valuePicks={analysis.picks.filter((p) => p.matchId === m.matchId)}
              slip={slip}
              open={openIds.has(m.matchId)}
              onToggle={() => toggle(m.matchId)}
              onHelp={onHelp}
            />
          ))}
        </ul>
      </section>
    </article>
  );
}

const RECORD_KINDS: { kind: RecordKind; label: string }[] = [
  { kind: "value", label: "Lo que paga bien" },
  { kind: "best", label: "Recomendaciones" },
  { kind: "combo", label: "Combinadas" },
];

/** The record in one table: each kind, how many hit and the balance at one unit a bet. */
function RecordTable({
  analyses,
  matches,
  archive,
  competitions,
}: {
  analyses: BettingAnalysis[];
  matches: Match[];
  archive?: RecordArchive;
  competitions: readonly AnalysisCompetition[];
}) {
  const rows = useMemo(
    () =>
      RECORD_KINDS.map(({ kind, label }) => {
        // Older analyses no longer on the board still count: their totals were archived.
        const older = archivedRecord(archive, competitions, kind);
        return { kind, label, older, r: trackRecord(analyses, matches, kind, older?.totals) };
      }).filter((row) => row.r.picks > 0),
    [analyses, matches, archive, competitions],
  );
  if (!rows.length) return null;
  if (rows.every((row) => !row.r.settled))
    return <p className="bet-note">Se resolverán al acabar los partidos: aquí verás cuántas acierta la IA y su balance.</p>;
  const since = rows.find((row) => row.older)?.older?.since;
  return (
    <>
      <div className="bet-record-table" role="table" aria-label="Historial de aciertos">
        <div className="bet-record-row is-head" role="row">
          <span role="columnheader">Tipo</span>
          <span role="columnheader">Aciertos</span>
          <span role="columnheader">Balance</span>
        </div>
        {rows.map(({ kind, label, r }) => {
          const staked = r.won + r.lost;
          return (
            <div key={kind} className="bet-record-row" role="row">
              <span role="cell">
                <strong>{label}</strong>
                <small>
                  {r.picks} en total{r.picks > r.settled ? ` · ${r.picks - r.settled} por resolver` : ""}
                </small>
              </span>
              <span role="cell">
                {r.settled ? (
                  <>
                    <b className="numeral">{r.won}</b>/{staked}
                    <small> {staked ? Math.round((r.won / staked) * 100) : 0} %</small>
                  </>
                ) : (
                  <small>—</small>
                )}
              </span>
              <span role="cell" className={r.settled ? (r.units >= 0 ? "is-up" : "is-down") : undefined}>
                {r.settled ? <b className="numeral">{units.format(r.units)} u</b> : <small>—</small>}
              </span>
            </div>
          );
        })}
      </div>
      <p className="bet-source">
        Una unidad por apuesta a la cuota del análisis; las nulas devuelven la apuesta.
        {since && ` Desde el ${shortDay.format(new Date(`${since}T12:00:00`))}.`}
      </p>
    </>
  );
}

function PastDay({ analysis, byId }: { analysis: BettingAnalysis; byId: Map<string, Match> }) {
  const valued = new Set(analysis.picks.map(pickKey));
  const all = [...analysis.picks, ...picksOf(analysis, "best").filter((p) => !valued.has(pickKey(p)))];
  const results = all.map((p) => settlePick(p, byId.get(p.matchId)));
  const combo = comboLegs(analysis);
  const [open, setOpen] = useState(false);
  return (
    <li className={`bet-past${open ? " is-open" : ""}`}>
      <button type="button" className="bet-past-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <CompetitionLogo code={analysis.competition} small />
        <span>
          <strong>{analysis.headline}</strong>
          <small>
            {competitionName(analysis.competition, true)} · {shortDay.format(dayOf(analysis))}
          </small>
        </span>
        <span className="bet-dots" aria-label={`${results.filter((r) => r === "won").length} acertadas de ${results.length}`}>
          {results.map((r, i) => (
            <i key={i} className={r ? `is-${r}` : "is-open"} />
          ))}
        </span>
        <ChevronDown size={18} aria-hidden="true" />
      </button>
      {open && (
        <ol className="bet-past-picks">
          {all.map((p) => {
            const game = analysis.matches.find((m) => m.matchId === p.matchId);
            const match = byId.get(p.matchId);
            return (
              <li key={pickKey(p)}>
                <span>
                  <strong>
                    {pickLabel(p, game?.home ?? "", game?.away ?? "")}
                    {valued.has(pickKey(p)) && <em className="bet-tag-value">Valor</em>}
                  </strong>
                  <small>
                    {game ? `${game.home} – ${game.away}` : ""} · {odds.format(p.price)} {p.book ?? "bet365"}
                  </small>
                </span>
                <ResultBadge pick={p} match={match} />
              </li>
            );
          })}
          {combo.length >= 2 && (
            <li className="bet-past-combo">
              <span>
                <strong>
                  Combinada de {combo.length}
                  <em className="bet-tag-value">Valor</em>
                </strong>
                <small>Cuota {odds.format(comboOf(combo).price)}</small>
              </span>
              <ComboResult legs={combo} byId={byId} />
            </li>
          )}
          {!all.length && <li className="bet-past-none">Sin apuestas.</li>}
        </ol>
      )}
    </li>
  );
}

export default function AnalysisPage({ matches, demo, loading }: { matches: Match[]; demo: boolean; loading: boolean }) {
  const live = useAnalysisBoard(!demo);
  const sample = useMemo(() => (demo ? demoAnalysisBoard() : null), [demo]);
  const board = demo ? sample : live.board;
  const { loading: boardLoading, error, retry } = live;
  const [filter, setFilter] = useState<Filter>("all");
  const [guide, setGuide] = useState(false);
  const help = () => {
    haptic();
    setGuide(true);
  };
  const competitions = useMemo(() => (filter === "all" ? ANALYSIS_COMPETITIONS : [filter]), [filter]);
  const byId = useMemo(() => new Map(matches.map((m) => [m.id, m])), [matches]);
  const analyses = useMemo(
    () => (board?.analyses ?? []).filter((a) => filter === "all" || a.competition === filter),
    [board, filter],
  );
  const next = useMemo(() => {
    const done = new Set(board?.analyses.map((a) => a.id) ?? []);
    const upcoming = nextAnalysis(
      matches.filter((m) => filter === "all" || m.competition === filter),
      Date.now(),
      done,
    );
    return upcoming;
  }, [matches, board, filter]);
  const [latest, ...past] = analyses;
  // Your combinada, for the analysis on top (a new one starts it empty).
  const [picked, setPicked] = useState<{ id: string; legs: AnalysisPick[] }>({ id: "", legs: [] });
  const slipLegs = latest && picked.id === latest.id ? picked.legs : [];
  const slip: Slip | undefined = latest
    ? {
        has: (pick) => slipLegs.some((l) => pickKey(l) === pickKey(pick)),
        toggle: (pick) => {
          const key = pickKey(pick);
          const inside = slipLegs.some((l) => pickKey(l) === key);
          if (!inside) haptic();
          // One bet per match: a new one of the same match takes the place of the other.
          setPicked({
            id: latest.id,
            legs: inside
              ? slipLegs.filter((l) => pickKey(l) !== key)
              : [...slipLegs.filter((l) => l.matchId !== pick.matchId), pick],
          });
        },
        clear: () => setPicked({ id: latest.id, legs: [] }),
      }
    : undefined;
  // The latest stays on top while its matches are still to be played or just ended.
  const fresh = latest && Date.now() - Date.parse(latest.generatedAt) < 2 * 86_400_000;
  return (
    <>
      <PageTitle
        eyebrow="Con IA"
        title="Análisis"
        description="Antes de cada día de LaLiga y Champions, la IA repasa los partidos: qué cuotas pagan bien y qué recomienda."
        titleControl={
          <button type="button" className="masthead-search" aria-label="Cómo leer el análisis" onClick={help}>
            <CircleHelp size={21} strokeWidth={2.3} aria-hidden="true" />
          </button>
        }
      />
      {guide && <BetGuide onClose={() => setGuide(false)} />}
      <Segmented<Filter>
        label="Competición"
        className="bet-filter"
        value={filter}
        options={[
          { value: "all", label: "Todo" },
          { value: "PD", label: "LaLiga" },
          { value: "CL", label: "Champions" },
        ]}
        onChange={setFilter}
      />
      {!demo && (boardLoading || (loading && !board)) ? (
        <SkeletonRows rows={3} label="Cargando el análisis" />
      ) : !demo && error ? (
        <Empty
          title="No se ha podido cargar el análisis"
          action={
            <button type="button" className="button secondary" onClick={retry}>
              Reintentar
            </button>
          }
        >
          Comprueba la conexión y vuelve a intentarlo.
        </Empty>
      ) : (
        <>
          {!demo && next && (!fresh || next.day.id !== latest?.id) && (
            <p className="bet-next">
              <CalendarClock size={18} aria-hidden="true" />
              <span>
                Próximo análisis: <b>{when.format(new Date(next.at))}</b>, antes del {next.day.matches[0].home} –{" "}
                {next.day.matches[0].away} ({competitionName(next.day.competition, true)}).
              </span>
            </p>
          )}
          {latest && fresh ? (
            <AnalysisDay
              key={latest.id}
              analysis={latest}
              byId={byId}
              matches={matches}
              latest
              slip={slip}
              slipLegs={slipLegs}
              onHelp={help}
            />
          ) : (
            !latest && (
              <Empty art="net" title="Aún no hay análisis">
                Llegará solo, unos 40 minutos antes del primer partido del día de LaLiga o Champions.
              </Empty>
            )
          )}
          {(analyses.length > 0 || archivedRecord(board?.archive, competitions, "best")) && (
            <section aria-labelledby="bet-record-title" id="bet-historial" className="bet-anchor">
              <div className="section-heading">
                <h2 id="bet-record-title">Historial</h2>
              </div>
              <RecordTable analyses={analyses} matches={matches} archive={board?.archive} competitions={competitions} />
              {(fresh ? past : analyses).length > 0 && (
                <ul className="bet-past-list">
                  {(fresh ? past : analyses).map((a) => (
                    <PastDay key={a.id} analysis={a} byId={byId} />
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
      <footer className="bet-disclaimer">
        <strong>+18</strong>
        <p>
          Orientativo: la IA puede equivocarse y ninguna apuesta es segura. Comprueba las cuotas en la casa de apuestas.
          GalacticBet no gestiona apuestas ni dinero.{" "}
          <a href="https://www.jugarbien.es" target="_blank" rel="noreferrer">
            jugarbien.es
          </a>
          .
        </p>
      </footer>
    </>
  );
}
