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
  return Number.isFinite(number) && number > 0 && number < 100
    ? number
    : null;
}

function getValue(probability, odd) {
  const p = getProbability(probability);
  const o = Number(odd);

  if (p === null || !Number.isFinite(o) || o <= 1) return null;

  return Number(((((p / 100) * o) - 1) * 100).toFixed(2));
}

function getLocalDate(dateString) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date(dateString));
}

function getBestOdds(item, outcomeKey) {
  const entries = (item?.bookmakers || [])
    .map(book => ({
      bookmaker: book.key,
      odd: Number(book.outcomes?.[outcomeKey]),
      derivedFrom: book.derived_from || null
    }))
    .filter(entry => Number.isFinite(entry.odd) && entry.odd > 1);

  if (!entries.length) return null;

  return entries.reduce((best, current) =>
    current.odd > best.odd ? current : best
  );
}

function getOddsAnalysis(item, analysis) {
  return OUTCOMES.map(outcome => {
    const probability =
      analysis?.predictions?.percent?.[outcome.probabilityKey] ?? null;

    const bookmakers = (item?.bookmakers || [])
      .map(book => {
        const odd = Number(book.outcomes?.[outcome.key]);

        return {
          bookmaker: book.key,
          odd,
          derivedFrom: book.derived_from || null,
          value: getValue(probability, odd)
        };
      })
      .filter(entry => Number.isFinite(entry.odd) && entry.odd > 1);

    const best = bookmakers.length
      ? bookmakers.reduce((a, b) => b.odd > a.odd ? b : a)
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

      setAnalysis(data.analysis);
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

      setSelected(data.fixture);
      setAnalysis(data.analysis);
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
            <div className="eyebrow"><Sparkles size={14} /> IL TUO CENTRO ANALISI</div>
            <h1>Il calcio, <em>letto dai dati.</em></h1>
            <p>
              Partite, statistiche e confronto quote per i cinque
              principali campionati europei.
            </p>

            <div className="hero-stats">
              <div><Trophy /><b>5</b><small>Campionati</small></div>
              <div><BrainCircuit /><b>1X2</b><small>Mercato analizzato</small></div>
              <div><ShieldCheck /><b>API</b><small>Fonti dati</small></div>
            </div>
          </section>

          <section className="section-head">
            <div>
              <span className="eyebrow">MATCH CENTER</span>
              <h2>{activeTab === "partite" ? "Partite" : "Confronto quote"}</h2>
            </div>

            <button
              className="icon-button"
              onClick={() => activeTab === "partite" ? loadFixtures() : loadOdds()}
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
                          ? new Date(fixture.fixture.date).toLocaleTimeString("it-IT", {
                              hour: "2-digit", minute: "2-digit"
                            })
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

              {oddsLoading && <div className="notice">Caricamento quote…</div>}

              {visibleOdds.map(item => (
                <article className="match-card odds-card" key={item.event_id}>
                  <div className="match-meta">
                    <span>{item.league}</span>
                    <span>{new Date(item.commence_time).toLocaleString("it-IT")}</span>
                  </div>

                  <h3>{item.home_team} <span>–</span> {item.away_team}</h3>

                  <div className="odds-table">
                    {OUTCOMES.map(outcome => {
                      const best = getBestOdds(item, outcome.key);

                      return (
                        <div className="odds-line" key={outcome.key}>
                          <b>{outcome.label}</b>
                          <span>{outcome.name}</span>
                          <strong className={best ? "best-odd" : ""}>
                            {best ? best.odd.toFixed(2) : "N/D"}
                          </strong>
                          <small>{best?.bookmaker?.toUpperCase() || "—"}</small>
                        </div>
                      );
                    })}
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
                <div className="empty">Nessuna quota disponibile per questo campionato.</div>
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
            <span className="eyebrow"><BrainCircuit size={14} /> ANALISI COMPLETA</span>
            <h1>{homeName} <em>vs</em> {awayName}</h1>
            <p>
              {selected?.league?.name || selectedOddsItem?.league || "Partita"}
              {selected?.fixture?.date || selectedOddsItem?.commence_time
                ? ` · ${new Date(
                    selected?.fixture?.date || selectedOddsItem?.commence_time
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
                  <div><h2>Pronostico del modello</h2><p>Previsione fornita da API-Football</p></div>
                </div>

                <div className="provider-advice">
                  <small>INDICAZIONE DEL PROVIDER</small>
                  <strong>
                    {analysis.predictions?.advice ||
                      "Il provider non ha fornito un pronostico testuale."}
                  </strong>
                </div>

                <div className="probability-grid">
                  {OUTCOMES.map(outcome => (
                    <div className="probability-card" key={outcome.key}>
                      <small>{outcome.label}</small>
                      <b>{probabilities[outcome.probabilityKey] || "N/D"}</b>
                      <span>{outcome.name}</span>
                    </div>
                  ))}
                </div>
              </section>

              {selectedOddsItem && (
                <>
                  <section className="analysis-card">
                    <div className="card-title">
                      <span>02</span>
                      <div><h2>Migliori quote disponibili</h2><p>Confronto tra gli operatori ricevuti da ODSS</p></div>
                    </div>

                    <div className="best-odds-table">
                      <div className="table-head">
                        <span>Esito</span><span>Probabilità</span><span>Quota migliore</span>
                      </div>

                      {analysisRows.map(row => (
                        <div className="best-odds-row" key={row.key}>
                          <b>{row.label} <small>{row.name}</small></b>
                          <span>{row.probability || "N/D"}</span>
                          <strong>
                            {row.best
                              ? `${row.best.odd.toFixed(2)} · ${row.best.bookmaker.toUpperCase()}`
                              : "N/D"}
                          </strong>
                        </div>
                      ))}
                    </div>

                    <p className="small-note">
                      Le quote possono cambiare. Verifica sempre il prezzo direttamente
                      sul sito dell'operatore prima di qualsiasi decisione.
                    </p>
                  </section>

                  <section className="analysis-card">
                    <div className="card-title">
                      <span>03</span>
                      <div><h2>Valutazione delle quote</h2><p>Confronto tra probabilità stimata e quota disponibile</p></div>
                    </div>

                    {analysisRows.map(row => (
                      <div className="value-row" key={row.key}>
                        <div className="value-row-heading">
                          <b>{row.label} · {row.name}</b>
                          <span>{row.probability || "Probabilità N/D"}</span>
                        </div>

                        {row.best ? (
                          <div className="value-row-detail">
                            <span>Quota {row.best.odd.toFixed(2)} ({row.best.bookmaker.toUpperCase()})</span>
                            <strong className={row.value > 0 ? "positive" : "neutral"}>
                              {row.value > 0 ? "+" : ""}{row.value}%
                            </strong>
                          </div>
                        ) : (
                          <p className="small-note">Nessuna quota disponibile.</p>
                        )}
                      </div>
                    ))}
                    <p className="small-note">
                      Il valore atteso è un calcolo teorico basato sulla previsione del provider,
                      non una garanzia di profitto.
                    </p>
                  </section>

                  <section className="recommendation-card">
                    <div className="card-title">
                      <span>04</span>
                      <div><h2>Indicazione statistica</h2><p>Valutazione automatica dei dati disponibili</p></div>
                    </div>

                    {recommendation ? (
                      <>
                        <div className="recommendation-pick">
                          <small>SELEZIONE CON VALORE TEORICO POSITIVO</small>
                          <strong>
                            {recommendation.label} · {recommendation.name}
                          </strong>
                          <div>
                            <span>Quota {recommendation.best.odd.toFixed(2)}</span>
                            <span>{recommendation.best.bookmaker.toUpperCase()}</span>
                          </div>
                        </div>
                        <p>
                          La selezione presenta un valore matematico teorico positivo
                          rispetto alla probabilità pubblicata dal provider.
                          Questo non significa che sia probabile vincere la scommessa.
                        </p>
                      </>
                    ) : (
                      <div className="no-recommendation">
                        <CircleAlert size={20} />
                        <div>
                          <b>Nessuna selezione con valore positivo evidente</b>
                          <p>
                            Con i dati disponibili non emerge una quota che superi
                            la probabilità implicita del prezzo. Il modello non forza
                            una raccomandazione.
                          </p>
                        </div>
                      </div>
                    )}
                  </section>
                </>
              )}

              {!selectedOddsItem && (
                <section className="analysis-card">
                  <div className="card-title">
                    <span>02</span>
                    <div><h2>Altri dati</h2><p>Informazioni disponibili dal provider</p></div>
                  </div>
                  <div className="data-line">
                    <span>Previsione gol</span>
                    <b>{analysis.predictions?.under_over || "Non disponibile"}</b>
                  </div>
                  <div className="data-line">
                    <span>Vittoria o pareggio casa</span>
                    <b>{analysis.predictions?.win_or_draw ? "Sì" : "Non indicato"}</b>
                  </div>
                </section>
              )}

              <div className="responsible-note">
                <ShieldCheck size={17} />
                <p>
                  Le previsioni sono stime, non certezze. Non esiste una schedina
                  garantita vincente. Gioca responsabilmente.
                </p>
              </div>
            </>
          )}

          {!analysisLoading && !analysisError && !analysis && (
            <div className="empty">Nessuna analisi disponibile.</div>
          )}
        </main>
      )}

      <footer>
        <b>G-stars bet</b>
        <span>Analisi statistiche, non certezze. Gioca responsabilmente.</span>
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
