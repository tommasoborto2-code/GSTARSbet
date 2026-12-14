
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
            <h2>Previsione gol</h2>
            <p>Probabilità Under / Over</p>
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
            <p>Probabilità degli esiti combinati</p>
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

      if (!response.ok) throw new Error(data.error || "Impossibile caricare le partite.");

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

      if (!response.ok) throw new Error(data.error || "Errore nel caricamento delle quote.");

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

      if (!response.ok) throw new Error(data.error || "Analisi non disponibile.");

      setSelected(data.fixture || fixture);
      setAnalysis(data.analysis);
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

      if (!response.ok) throw new Error(data.error || "Partita non trovata.");

      setSelected(data.fixture);
      setAnalysis(data.analysis);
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
      .sort((a, b) => new Date(a.commence_time) - new Date(b.commence_time)),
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
            >Partite</button>
            <button
              className={activeTab === "quote" ? "active" : ""}
              onClick={() => setActiveTab("quote")}
            >Quote</button>
          </div>

          {error && <div className="error-box">{error}</div>}

          {activeTab === "partite" && (
            <>
              <div className="mode-tabs sub-tabs">
                <button className={mode === "live" ? "active" : ""} onClick={() => setMode("live")}>
                  <span className="pulse" /> Live
                </button>
                <button className={mode === "today" ? "active" : ""} onClick={() => setMode("today")}>
                  <CalendarDays size={15} /> Oggi
                </button>
              </div>

              <div className="league-scroll">
                {LEAGUES.map(name => (
                  <button key={name} className={league === name ? "selected" : ""} onClick={() => setLeague(name)}>
                    {name}
                  </button>
                ))}
              </div>

              {lastUpdated && (
                <div className="updated">
                  <Clock3 size={13} /> Aggiornato alle {lastUpdated.toLocaleTimeString("it-IT")}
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
                  <button key={name} className={oddsLeague === name ? "selected" : ""} onClick={() => setOddsLeague(name)}>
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

                  <button className="primary-button" onClick={() => openOddsAnalysis(item)}>
                    <BrainCircuit size={17} /> Analizza partita <ChevronRight size={17} />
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
                ? ` · ${new Date(selected?.fixture?.date || selectedOddsItem?.commence_time).toLocaleString("it-IT")}`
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
              <div><b>Analisi non disponibile</b><p>{analysisError}</p></div>
            </div>
          )}

          {analysis && !analysisError && (
            <>
              <section className="analysis-card">
                <div className="card-title">
                  <span>01</span>
                  <div><h2>Pronostico del provider</h2><p>Indicazione fornita da API-Football</p></div>
                </div>

                <div className="provider-advice">
                  <small>INDICAZIONE DEL PROVIDER</small>
                  <strong>{analysis.predictions?.advice || "Pronostico testuale non disponibile."}</strong>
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

              <StatisticalAnalysis model={statisticalModel} />

              {selectedOddsItem && (
                <>
                  <section className="analysis-card">
                    <div className="card-title">
                      <span>07</span>
                      <div><h2>Migliori quote disponibili</h2><p>Confronto tra gli operatori ricevuti da ODSS</p></div>
                    </div>

                    <div className="best-odds-table">
                      <div className="table-head">
                        <span>Esito</span><span>Probabilità provider</span><span>Quota migliore</span>
                      </div>

                      {analysisRows.map(row => (
                        <div className="best-odds-row" key={row.key}>
                          <b>{row.label} <small>{row.name}</small></b>
                          <span>{row.probability || "N/D"}</span>
                          <strong>
                            {row.best ? `${row.best.odd.toFixed(2)} · ${row.best.bookmaker.toUpperCase()}` : "N/D"}
                          </strong>
                        </div>
                      ))}
                    </div>

                    <p className="small-note">
                      Le quote possono cambiare. Verifica sempre il prezzo direttamente
                      sul sito dell'operatore.
                    </p>
                  </section>

                  <section className="analysis-card">
                    <div className="card-title">
                      <span>08</span>
                      <div><h2>Valutazione delle quote</h2><p>Confronto con la previsione del provider</p></div>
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
                        ) : <p className="small-note">Nessuna quota disponibile.</p>}
                      </div>
                    ))}

                    <p className="small-note">
                      Valore teorico basato sulle probabilità del provider, non garanzia di profitto.
                    </p>
                  </section>

                  <section className="recommendation-card">
                    <div className="card-title">
                      <span>09</span>
                      <div><h2>Indicazione statistica</h2><p>Valutazione automatica dei dati disponibili</p></div>
                    </div>

                    {recommendation ? (
                      <>
                        <div className="recommendation-pick">
                          <small>VALORE TEORICO POSITIVO</small>
                          <strong>{recommendation.label} · {recommendation.name}</strong>
                          <div>
                            <span>Quota {recommendation.best.odd.toFixed(2)}</span>
                            <span>{recommendation.best.bookmaker.toUpperCase()}</span>
                          </div>
                        </div>
                        <p>
                          La selezione presenta un valore matematico teorico positivo
                          rispetto alla previsione del provider. Non è una garanzia di vincita.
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
                    <div><h2>Modello statistico</h2><p>Non disponibile per questa partita</p></div>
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
        <span>Analisi statistiche, non certezze. Gioca responsabilmente.</span>
      </footer>
    </div>
  );
}

createRoot(document.getElementById("root")).render(<App />);
