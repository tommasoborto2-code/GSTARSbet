
import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  Activity, BrainCircuit, CalendarDays, ChevronLeft, ChevronRight,
  CircleAlert, Clock3, RefreshCw, ShieldCheck, Sparkles, Trophy
} from "lucide-react";
import "./style.css";

const LEAGUES = [
  "Tutti", "Premier League", "La Liga", "Serie A",
  "Bundesliga", "Ligue 1"
];

const OUTCOMES = [
  { key: "HOME", label: "1", name: "Vittoria casa", probabilityKey: "home" },
  { key: "DRAW", label: "X", name: "Pareggio", probabilityKey: "draw" },
  { key: "AWAY", label: "2", name: "Vittoria trasferta", probabilityKey: "away" }
];

function getProbability(value) {
  const number = Number(String(value ?? "").replace("%", "").trim());
  return Number.isFinite(number) && number >= 0 && number <= 100
    ? number
    : null;
}

function getValue(probability, odd) {
  const p = getProbability(probability);
  const o = Number(odd);

  if (p === null || !Number.isFinite(o) || o <= 1) return null;
  return Number((((p / 100) * o - 1) * 100).toFixed(2));
}

function getLocalDate(dateString) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date(dateString));
}

function bookmakerName(key) {
  const value = String(key || "").toLowerCase();
  if (value.includes("snai")) return "SNAI";
  if (value.includes("sisal")) return "SISAL";
  return String(key || "BOOKMAKER").toUpperCase();
}

function isSuspended(book, outcomeKey) {
  const suspended = book?.suspended;
  if (Array.isArray(suspended)) {
    return suspended.includes(outcomeKey);
  }
  if (suspended && typeof suspended === "object") {
    return Boolean(suspended[outcomeKey]);
  }
  return Boolean(suspended);
}

function getBookmakerEntries(item, outcomeKey) {
  return (item?.bookmakers || [])
    .map(book => {
      const odd = Number(book.outcomes?.[outcomeKey]);
      return {
        bookmaker: book.key,
        odd,
        derivedFrom: book.derived_from || null,
        suspended: isSuspended(book, outcomeKey),
        stale: Boolean(book.stale),
        quoteAgeSeconds: book.quoteAgeSeconds ?? null,
        lastUpdate: book.last_update || null
      };
    })
    .filter(entry =>
      Number.isFinite(entry.odd) &&
      entry.odd > 1 &&
      !entry.suspended
    );
}

function getBestOdds(item, outcomeKey) {
  const entries = getBookmakerEntries(item, outcomeKey)
    .filter(entry => !entry.stale);

  if (!entries.length) return null;

  return entries.reduce((best, current) =>
    current.odd > best.odd ? current : best
  );
}

function getOddsAnalysis(item, analysis) {
  return OUTCOMES.map(outcome => {
    const probability =
      analysis?.predictions?.percent?.[outcome.probabilityKey] ?? null;

    const bookmakers = getBookmakerEntries(item, outcome.key).map(book => ({
      ...book,
      value: getValue(probability, book.odd)
    }));

    const current = bookmakers.filter(book => !book.stale);
    const best = current.length
      ? current.reduce((a, b) => b.odd > a.odd ? b : a)
      : null;

    return {
      ...outcome,
      probability,
      bookmakers,
      best,
      value: best ? getValue(probability, best.odd) : null
    };
  });
}

function getRecommendation(rows) {
  const candidates = rows
    .filter(row =>
      row.best &&
      row.value !== null &&
      row.value > 0 &&
      getProbability(row.probability) !== null
    )
    .sort((a, b) => b.value - a.value);

  return candidates[0] || null;
}

function formatProviderAdvice(analysis) {
  const predictions = analysis?.predictions || {};
  const rawAdvice = predictions.advice || predictions.description || "";

  const translations = [
    [/home win|win for home|home victory/i, "1 · Vittoria squadra di casa"],
    [/away win|win for away|away victory/i, "2 · Vittoria squadra ospite"],
    [/draw|tie|stalemate/i, "X · Pareggio"],
    [/double chance.*1x|1x.*double chance/i, "1X · Doppia chance casa o pareggio"],
    [/double chance.*x2|x2.*double chance/i, "X2 · Doppia chance pareggio o ospite"],
    [/both teams to score.*yes|btts.*yes/i, "GG · Entrambe le squadre segnano"],
    [/both teams to score.*no|btts.*no/i, "NG · Almeno una squadra non segna"],
    [/over\s*2[.,]5/i, "Over 2.5 · Almeno 3 gol"],
    [/under\s*2[.,]5/i, "Under 2.5 · Massimo 2 gol"],
    [/over\s*1[.,]5/i, "Over 1.5 · Almeno 2 gol"],
    [/under\s*1[.,]5/i, "Under 1.5 · Massimo 1 gol"]
  ];

  for (const [pattern, label] of translations) {
    if (pattern.test(rawAdvice)) return label;
  }

  const probabilities = predictions.percent || {};
  const values = [
    { label: "1", value: getProbability(probabilities.home) },
    { label: "X", value: getProbability(probabilities.draw) },
    { label: "2", value: getProbability(probabilities.away) }
  ].filter(item => item.value !== null);

  if (!values.length) {
    return rawAdvice || "Indicazione del provider non disponibile.";
  }

  values.sort((a, b) => b.value - a.value);
  return `${values[0].label} · Esito con probabilità più alta (${values[0].value}%)`;
}

function formatQuoteAge(seconds) {
  if (seconds == null || !Number.isFinite(Number(seconds))) {
    return "Aggiornamento non disponibile";
  }

  const minutes = Math.floor(Number(seconds) / 60);
  if (minutes < 1) return "Aggiornata da meno di un minuto";
  if (minutes < 60) return `Aggiornata ${minutes} min fa`;

  const hours = Math.floor(minutes / 60);
  return `Aggiornata ${hours} h fa`;
}

function ProbabilityBar({ label, value }) {
  const number = getProbability(value);

  return (
    <div className="model-probability">
      <div className="value-row-heading">
        <b>{label}</b>
        <strong>{number === null ? "N/D" : `${number.toFixed(1)}%`}</strong>
      </div>
      <div className="form-track">
        <div
          className="form-fill"
          style={{ width: `${number ?? 0}%` }}
        />
      </div>
    </div>
  );
}

function StatisticalAnalysis({ model }) {
  if (!model) return null;

  if (!model.available) {
    return (
      <section className="analysis-card">
        <div className="card-title">
          <span>02</span>
          <div>
            <h2>Modello statistico</h2>
            <p>Previsioni basate sui dati recenti</p>
          </div>
        </div>
        <div className="no-recommendation">
          <CircleAlert size={20} />
          <div>
            <b>Dati insufficienti</b>
            <p>{model.reason || "Non ci sono abbastanza partite recenti."}</p>
            <p>
              Partite analizzate: casa {model.sample?.home ?? 0},
              trasferta {model.sample?.away ?? 0}.
            </p>
          </div>
        </div>
      </section>
    );
  }

  const outcomes = model.outcomes || {};
  const goals = model.goals || {};
  const expected = model.goalsExpected || {};

  return (
    <>
      <section className="analysis-card">
        <div className="card-title">
          <span>02</span>
          <div>
            <h2>Probabilità 1X2</h2>
            <p>Modello statistico Poisson</p>
          </div>
        </div>

        <div className="probability-grid">
          {[
            ["1", "Vittoria casa", outcomes.home],
            ["X", "Pareggio", outcomes.draw],
            ["2", "Vittoria trasferta", outcomes.away]
          ].map(([label, name, value]) => (
            <div className="probability-card" key={label}>
              <small>{label}</small>
              <b>{value == null ? "N/D" : `${value}%`}</b>
              <span>{name}</span>
            </div>
          ))}
        </div>

        <div className="model-bars">
          <ProbabilityBar label="Vittoria casa" value={outcomes.home} />
          <ProbabilityBar label="Pareggio" value={outcomes.draw} />
          <ProbabilityBar label="Vittoria trasferta" value={outcomes.away} />
        </div>
      </section>

      <section className="analysis-card">
        <div className="card-title">
          <span>03</span>
          <div>
            <h2>Mercati Over / Under</h2>
            <p>Probabilità stimata dei gol</p>
          </div>
        </div>

        <div className="probability-grid">
          {[
            ["Over 1.5", goals.over15],
            ["Under 1.5", goals.under15],
            ["Over 2.5", goals.over25],
            ["Under 2.5", goals.under25],
            ["Over 3.5", goals.over35],
            ["Under 3.5", goals.under35]
          ].map(([label, value]) => (
            <div className="probability-card" key={label}>
              <small>{label}</small>
              <b>{value == null ? "N/D" : `${value}%`}</b>
              <span>Probabilità stimata</span>
            </div>
          ))}
        </div>

        <div className="model-bars">
          <ProbabilityBar label="Over 1.5" value={goals.over15} />
          <ProbabilityBar label="Over 2.5" value={goals.over25} />
          <ProbabilityBar label="Over 3.5" value={goals.over35} />
        </div>
      </section>

      <section className="analysis-card">
        <div className="card-title">
          <span>04</span>
          <div>
            <h2>Doppia chance</h2>
            <p>Mercati combinati</p>
          </div>
        </div>

        <div className="probability-grid">
          {[
            ["1X", "Casa o pareggio", outcomes.oneX],
            ["X2", "Pareggio o trasferta", outcomes.xTwo],
            ["12", "Una delle due vince", outcomes.twelve]
          ].map(([label, name, value]) => (
            <div className="probability-card" key={label}>
              <small>{label}</small>
              <b>{value == null ? "N/D" : `${value}%`}</b>
              <span>{name}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="analysis-card">
        <div className="card-title">
          <span>05</span>
          <div>
            <h2>Gol attesi</h2>
            <p>Stima dei gol per squadra</p>
          </div>
        </div>

        <div className="probability-grid">
          <div className="probability-card">
            <small>CASA</small>
            <b>{expected.home ?? "N/D"}</b>
            <span>Gol attesi</span>
          </div>
          <div className="probability-card">
            <small>TRASFERTA</small>
            <b>{expected.away ?? "N/D"}</b>
            <span>Gol attesi</span>
          </div>
          <div className="probability-card">
            <small>TOTALE</small>
            <b>{expected.total ?? "N/D"}</b>
            <span>Gol attesi</span>
          </div>
        </div>
      </section>

      <section className="analysis-card">
        <div className="card-title">
          <span>06</span>
          <div>
            <h2>Risultati esatti più probabili</h2>
            <p>Le cinque combinazioni con probabilità maggiore</p>
          </div>
        </div>

        <div className="best-odds-table">
          {(model.topScores || []).map((score, index) => (
            <div className="best-odds-row" key={score.score}>
              <b>#{index + 1} · {score.score}</b>
              <span>Risultato esatto</span>
              <strong>{score.probability}%</strong>
            </div>
          ))}
        </div>
      </section>

      <div className="responsible-note">
        <ShieldCheck size={17} />
        <p>
          Modello statistico Poisson basato sulle ultime partite disponibili.
          Campione: {model.sample?.home ?? 0} partite casa e
          {" "}{model.sample?.away ?? 0} partite trasferta.
          Le percentuali sono stime, non garanzie.
        </p>
      </div>
    </>
  );
}

function OddsSource({ entry }) {
  return (
    <div className="small-note">
      {bookmakerName(entry.bookmaker)}
      {entry.derivedFrom
        ? ` · quota derivata da ${entry.derivedFrom}`
        : " · fonte bookmaker"}
      {entry.stale ? " · NON AGGIORNATA" : ""}
      {" · "}{formatQuoteAge(entry.quoteAgeSeconds)}
    </div>
  );
}

function App() {
  const [mode, setMode] = useState("today");
  const [league, setLeague] = useState("Tutti");
  const [fixtures, setFixtures] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);

  const [odds, setOdds] = useState([]);
  const [oddsLoading, setOddsLoading] = useState(false);
  const [oddsLeague, setOddsLeague] = useState("Tutti");
  const [activeTab, setActiveTab] = useState("partite");

  const [page, setPage] = useState("home");
  const [selected, setSelected] = useState(null);
  const [selectedOddsItem, setSelectedOddsItem] = useState(null);
  const [analysis, setAnalysis] = useState(null);
  const [statisticalModel, setStatisticalModel] = useState(null);
  const [analysisLoading, setAnalysisLoading] = useState(false);
  const [analysisError, setAnalysisError] = useState("");

  async function loadFixtures(nextMode = mode) {
    setLoading(true);
    setError("");

    try {
      const response = await fetch(`/api/fixtures?mode=${nextMode}`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Impossibile caricare le partite.");
      }

      setFixtures(data.fixtures || []);
      setLastUpdated(new Date());
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadOdds() {
    setOddsLoading(true);
    setError("");

    try {
      const response = await fetch("/api/odds");
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Errore nel caricamento delle quote.");
      }

      setOdds(data.odds || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setOddsLoading(false);
    }
  }

  function startAnalysis() {
    setPage("analysis");
    setSelected(null);
    setSelectedOddsItem(null);
    setAnalysis(null);
    setStatisticalModel(null);
    setAnalysisError("");
    setAnalysisLoading(true);
  }

  async function openFixtureAnalysis(fixture) {
    startAnalysis();
    setSelected(fixture);

    try {
      const response = await fetch(`/api/analysis/${fixture.fixture.id}`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Analisi non disponibile.");
      }

      setSelected(data.fixture || fixture);
      setAnalysis(data.analysis || null);
      setStatisticalModel(data.statisticalModel || null);
    } catch (err) {
      setAnalysisError(err.message);
    } finally {
      setAnalysisLoading(false);
    }
  }

  async function openOddsAnalysis(item) {
    startAnalysis();
    setSelectedOddsItem(item);

    try {
      const date = getLocalDate(item.commence_time);
      const params = new URLSearchParams({
        home: item.home_team,
        away: item.away_team,
        date
      });

      const response = await fetch(`/api/analysis/search?${params}`);
      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Partita non trovata.");
      }

      setSelected(data.fixture || null);
      setAnalysis(data.analysis || null);
      setStatisticalModel(data.statisticalModel || null);
    } catch (err) {
      setAnalysisError(err.message);
    } finally {
      setAnalysisLoading(false);
    }
  }

  function goBack() {
    setPage("home");
    setSelected(null);
    setSelectedOddsItem(null);
    setAnalysis(null);
    setStatisticalModel(null);
    setAnalysisError("");
  }

  useEffect(() => {
    loadFixtures(mode);
    const interval = setInterval(() => loadFixtures(mode), 30000);
    return () => clearInterval(interval);
  }, [mode]);

  useEffect(() => {
    loadOdds();
  }, []);

  const visibleFixtures = useMemo(
    () => fixtures.filter(f =>
      league === "Tutti" || f.league?.name === league
    ),
    [fixtures, league]
  );

  const visibleOdds = useMemo(
    () => odds
      .filter(item => oddsLeague === "Tutti" || item.league === oddsLeague)
      .sort((a, b) =>
        new Date(a.commence_time) - new Date(b.commence_time)
      ),
    [odds, oddsLeague]
  );

  const analysisRows = useMemo(
    () => selectedOddsItem && analysis
      ? getOddsAnalysis(selectedOddsItem, analysis)
      : [],
    [selectedOddsItem, analysis]
  );

  const recommendation = useMemo(
    () => getRecommendation(analysisRows),
    [analysisRows]
  );

  const homeName =
    selected?.teams?.home?.name || selectedOddsItem?.home_team || "Casa";

  const awayName =
    selected?.teams?.away?.name || selectedOddsItem?.away_team || "Trasferta";

  const probabilities = analysis?.predictions?.percent || {};

  return (
    <div className="app-shell">
      <header className="topbar">
        <button className="brand" onClick={goBack}>
          <span className="brand-mark"><Activity size={21} /></span>
          <span className="brand-copy">
            <strong>G-stars <span>bet</span></strong>
            <small>FOOTBALL INTELLIGENCE</small>
          </span>
        </button>
        <div className="live-indicator"><i /> DATI REALI</div>
      </header>

      {page === "home" ? (
        <main>
          <section className="hero">
            <div className="eyebrow">
              <Sparkles size={14} /> IL TUO CENTRO ANALISI
            </div>
            <h1>Il calcio, <em>letto dai dati.</em></h1>
            <p>
              Partite, statistiche e confronto quote per i cinque
              principali campionati europei.
            </p>
            <div className="hero-stats">
              <div><Trophy /><b>5</b><small>Campionati</small></div>
              <div><BrainCircuit /><b>1X2</b><small>Mercati analizzati</small></div>
              <div><ShieldCheck /><b>AI</b><small>Modello statistico</small></div>
            </div>
          </section>

          <section className="section-head">
            <div>
              <span className="eyebrow">MATCH CENTER</span>
              <h2>{activeTab === "partite" ? "Partite" : "Confronto quote"}</h2>
            </div>
            <button
              className="icon-button"
              onClick={() =>
                activeTab === "partite" ? loadFixtures() : loadOdds()
              }
              aria-label="Aggiorna"
            >
              <RefreshCw size={17} />
            </button>
          </section>

          <div className="mode-tabs">
            <button
              className={activeTab === "partite" ? "active" : ""}
              onClick={() => setActiveTab("partite")}
            >
              Partite
            </button>
            <button
              className={activeTab === "quote" ? "active" : ""}
              onClick={() => setActiveTab("quote")}
            >
              Quote
            </button>
          </div>

          {error && <div className="error-box">{error}</div>}

          {activeTab === "partite" && (
            <>
              <div className="mode-tabs sub-tabs">
                <button
                  className={mode === "live" ? "active" : ""}
                  onClick={() => setMode("live")}
                >
                  <span className="pulse" /> Live
                </button>
                <button
                  className={mode === "today" ? "active" : ""}
                  onClick={() => setMode("today")}
                >
                  <CalendarDays size={15} /> Oggi
                </button>
              </div>

              <div className="league-scroll">
                {LEAGUES.map(name => (
                  <button
                    key={name}
                    className={league === name ? "selected" : ""}
                    onClick={() => setLeague(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>

              {lastUpdated && (
                <div className="updated">
                  <Clock3 size={13} />
                  Aggiornato alle {lastUpdated.toLocaleTimeString("it-IT")}
                </div>
              )}

              {loading && <div className="notice">Caricamento partite…</div>}

              <div className="match-list">
                {visibleFixtures.map(fixture => (
                  <button
                    className="match-card"
                    key={fixture.fixture.id}
                    onClick={() => openFixtureAnalysis(fixture)}
                  >
                    <div className="match-meta">
                      <span>{fixture.league?.name}</span>
                      <span>
                        {fixture.fixture?.status?.short === "NS"
                          ? new Date(fixture.fixture.date).toLocaleTimeString(
                              "it-IT",
                              { hour: "2-digit", minute: "2-digit" }
                            )
                          : fixture.fixture?.status?.long || "In corso"}
                      </span>
                    </div>

                    <div className="teams">
                      <div className="team">
                        <img src={fixture.teams?.home?.logo} alt="" />
                        <b>{fixture.teams?.home?.name}</b>
                      </div>
                      <div className="score">
                        {fixture.fixture?.status?.short === "NS"
                          ? "– : –"
                          : `${fixture.goals?.home ?? 0} : ${fixture.goals?.away ?? 0}`}
                      </div>
                      <div className="team away">
                        <img src={fixture.teams?.away?.logo} alt="" />
                        <b>{fixture.teams?.away?.name}</b>
                      </div>
                    </div>

                    <div className="match-footer">
                      Analizza partita <ChevronRight size={15} />
                    </div>
                  </button>
                ))}
              </div>

              {!loading && visibleFixtures.length === 0 && (
                <div className="empty">Nessuna partita trovata.</div>
              )}
            </>
          )}

          {activeTab === "quote" && (
            <section className="odds-list">
              <div className="league-scroll">
                {LEAGUES.map(name => (
                  <button
                    key={name}
                    className={oddsLeague === name ? "selected" : ""}
                    onClick={() => setOddsLeague(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>

              <div className="odds-counter">
                <strong>{visibleOdds.length}</strong>
                <span>partite con quote disponibili</span>
              </div>

              {oddsLoading && (
                <div className="notice">Caricamento quote…</div>
              )}

              {visibleOdds.map(item => (
                <article className="match-card odds-card" key={item.event_id}>
                  <div className="match-meta">
                    <span>{item.league}</span>
                    <span>
                      {new Date(item.commence_time).toLocaleString("it-IT")}
                    </span>
                  </div>

                  <h3>{item.home_team} <span>–</span> {item.away_team}</h3>

                  <div className="odds-table">
                    {OUTCOMES.map(outcome => {
                      const entries = getBookmakerEntries(item, outcome.key);
                      const best = getBestOdds(item, outcome.key);

                      return (
                        <div className="odds-line" key={outcome.key}>
                          <b>{outcome.label}</b>
                          <span>{outcome.name}</span>
                          <strong className={best ? "best-odd" : ""}>
                            {best ? best.odd.toFixed(2) : "N/D"}
                          </strong>
                          <small>
                            {best ? bookmakerName(best.bookmaker) : "—"}
                          </small>
                        </div>
                      );
                    })}
                  </div>

                  <div className="small-note">
                    Quote ricevute dal feed ODSS. Il prezzo può variare
                    presso l'operatore.
                  </div>

                  <button
                    className="primary-button"
                    onClick={() => openOddsAnalysis(item)}
                  >
                    <BrainCircuit size={17} />
                    Analizza partita
                    <ChevronRight size={17} />
                  </button>
                </article>
              ))}

              {!oddsLoading && visibleOdds.length === 0 && (
                <div className="empty">
                  Nessuna quota disponibile per questo campionato.
                </div>
              )}
            </section>
          )}
        </main>
      ) : (
        <main className="analysis-page">
          <button className="back-button" onClick={goBack}>
            <ChevronLeft size={18} /> Torna alle partite
          </button>

          <div className="analysis-heading">
            <span className="eyebrow">
              <BrainCircuit size={14} /> ANALISI COMPLETA
            </span>
            <h1>{homeName} <em>vs</em> {awayName}</h1>
            <p>
              {selected?.league?.name || selectedOddsItem?.league || "Partita"}
              {selected?.fixture?.date || selectedOddsItem?.commence_time
                ? ` · ${new Date(
                    selected?.fixture?.date ||
                    selectedOddsItem?.commence_time
                  ).toLocaleString("it-IT")}`
                : ""}
            </p>
          </div>

          {analysisLoading && (
            <div className="notice loading-panel">
              <RefreshCw className="spin" size={18} />
              Sto recuperando statistiche e previsioni della partita…
            </div>
          )}

          {analysisError && (
            <div className="error-box">
              <CircleAlert size={20} />
              <div>
                <b>Analisi non disponibile</b>
                <p>{analysisError}</p>
              </div>
            </div>
          )}

          {analysis && !analysisError && (
            <>
              <section className="analysis-card">
                <div className="card-title">
                  <span>01</span>
                  <div>
                    <h2>Pronostico del provider</h2>
                    <p>Indicazione del modello Highlightly</p>
                  </div>
                </div>

                <div className="provider-advice">
                  <small>INDICAZIONE DEL PROVIDER</small>
                  <strong>{formatProviderAdvice(analysis)}</strong>
                  {analysis.predictions?.description && (
                    <p>{analysis.predictions.description}</p>
                  )}
                </div>

                <div className="probability-grid">
                  {OUTCOMES.map(outcome => (
                    <div className="probability-card" key={outcome.key}>
                      <small>{outcome.label}</small>
                      <b>
                        {probabilities[outcome.probabilityKey] ?? "N/D"}
                        {probabilities[outcome.probabilityKey] != null ? "%" : ""}
                      </b>
                      <span>{outcome.name}</span>
                    </div>
                  ))}
                </div>
              </section>

              <StatisticalAnalysis model={statisticalModel} />

              {selectedOddsItem && (
                <>
                  <section className="analysis-card">
                    <div className="card-title">
                      <span>07</span>
                      <div>
                        <h2>Confronto quote reali</h2>
                        <p>Quote ricevute dal feed ODSS</p>
                      </div>
                    </div>

                    <div className="best-odds-table">
                      <div className="table-head">
                        <span>Esito</span>
                        <span>Probabilità provider</span>
                        <span>Quota migliore</span>
                      </div>

                      {analysisRows.map(row => (
                        <div className="best-odds-row" key={row.key}>
                          <b>{row.label} <small>{row.name}</small></b>
                          <span>
                            {row.probability != null
                              ? `${row.probability}%`
                              : "N/D"}
                          </span>
                          <strong>
                            {row.best
                              ? `${row.best.odd.toFixed(2)} · ${bookmakerName(row.best.bookmaker)}`
                              : "N/D"}
                          </strong>
                          {row.best && <OddsSource entry={row.best} />}
                        </div>
                      ))}
                    </div>

                    <p className="small-note">
                      Le quote sospese o non aggiornate non vengono usate
                      per individuare la quota migliore.
                    </p>
                  </section>

                  <section className="analysis-card">
                    <div className="card-title">
                      <span>08</span>
                      <div>
                        <h2>Quote dei bookmaker</h2>
                        <p>Dettaglio delle fonti disponibili</p>
                      </div>
                    </div>

                    {analysisRows.map(row => (
                      <div className="value-row" key={row.key}>
                        <div className="value-row-heading">
                          <b>{row.label} · {row.name}</b>
                          <span>
                            {row.probability != null
                              ? `${row.probability}%`
                              : "Probabilità N/D"}
                          </span>
                        </div>

                        {row.bookmakers.length ? (
                          row.bookmakers.map((entry, index) => (
                            <div
                              className="value-row-detail"
                              key={`${row.key}-${entry.bookmaker}-${index}`}
                            >
                              <span>
                                {bookmakerName(entry.bookmaker)}
                                {entry.derivedFrom
                                  ? ` (derivata da ${entry.derivedFrom})`
                                  : ""}
                              </span>
                              <strong>
                                {entry.suspended
                                  ? "SOSPESA"
                                  : entry.odd.toFixed(2)}
                                {entry.stale ? " · NON AGGIORNATA" : ""}
                              </strong>
                            </div>
                          ))
                        ) : (
                          <p className="small-note">
                            Nessuna quota disponibile.
                          </p>
                        )}
                      </div>
                    ))}
                  </section>

                  <section className="analysis-card">
                    <div className="card-title">
                      <span>09</span>
                      <div>
                        <h2>Valutazione delle quote</h2>
                        <p>Confronto con la previsione del provider</p>
                      </div>
                    </div>

                    {analysisRows.map(row => (
                      <div className="value-row" key={row.key}>
                        <div className="value-row-heading">
                          <b>{row.label} · {row.name}</b>
                          <span>
                            {row.probability != null
                              ? `${row.probability}%`
                              : "Probabilità N/D"}
                          </span>
                        </div>

                        {row.best ? (
                          <div className="value-row-detail">
                            <span>
                              Quota {row.best.odd.toFixed(2)}
                              {" "}({bookmakerName(row.best.bookmaker)})
                            </span>
                            <strong
                              className={row.value > 0 ? "positive" : "neutral"}
                            >
                              {row.value > 0 ? "+" : ""}{row.value}%
                            </strong>
                          </div>
                        ) : (
                          <p className="small-note">
                            Nessuna quota aggiornata disponibile.
                          </p>
                        )}
                      </div>
                    ))}

                    <p className="small-note">
                      Il valore teorico è calcolato sulle probabilità del
                      provider. Non rappresenta una garanzia di profitto.
                    </p>
                  </section>

                  <section className="recommendation-card">
                    <div className="card-title">
                      <span>10</span>
                      <div>
                        <h2>Indicazione statistica</h2>
                        <p>Valutazione automatica dei dati disponibili</p>
                      </div>
                    </div>

                    {recommendation ? (
                      <>
                        <div className="recommendation-pick">
                          <small>VALORE TEORICO POSITIVO</small>
                          <strong>
                            {recommendation.label} · {recommendation.name}
                          </strong>
                          <div>
                            <span>
                              Quota {recommendation.best.odd.toFixed(2)}
                            </span>
                            <span>
                              {bookmakerName(recommendation.best.bookmaker)}
                            </span>
                          </div>
                        </div>
                        <p>
                          La selezione presenta un valore matematico teorico
                          positivo rispetto alla previsione del provider.
                          Non è una garanzia di vincita.
                        </p>
                      </>
                    ) : (
                      <div className="no-recommendation">
                        <CircleAlert size={20} />
                        <div>
                          <b>Nessuna selezione con valore positivo evidente</b>
                          <p>Il sistema non forza una raccomandazione.</p>
                        </div>
                      </div>
                    )}
                  </section>
                </>
              )}

              {!selectedOddsItem && !statisticalModel && (
                <section className="analysis-card">
                  <div className="card-title">
                    <span>02</span>
                    <div>
                      <h2>Modello statistico</h2>
                      <p>Non disponibile per questa partita</p>
                    </div>
                  </div>
                  <p className="small-note">
                    Il server non ha restituito una stima statistica.
                  </p>
                </section>
              )}
            </>
          )}

          {!analysisLoading && !analysisError && !analysis && (
            <div className="empty">Nessuna analisi disponibile.</div>
          )}
        </main>
      )}

      <footer>
        <b>G-stars bet</b>
        <span>
          Analisi statistiche, non certezze. Gioca responsabilmente.
        </span>
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
