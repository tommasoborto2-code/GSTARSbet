
import express from "express";
import cors from "cors";
import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(__dirname, "../.env") });

const app = express();
app.use(cors());
app.use(express.json());

const PORT = process.env.PORT || 3001;
const API_BASE = "https://soccer.highlightly.net";

const ALLOWED_LEAGUE_NAMES = new Set([
  "Premier League",
  "La Liga",
  "Serie A",
  "Bundesliga",
  "Ligue 1"
]);

const LIVE_STATES = new Set([
  "First half",
  "Half time",
  "Second half",
  "Extra time",
  "Break time",
  "Penalties",
  "In progress"
]);

const cache = new Map();

async function highlightlyGet(path, params = {}) {
  const key = process.env.HIGHLIGHTLY_API_KEY;

  if (!key) {
    const err = new Error("HIGHLIGHTLY_API_KEY non configurata.");
    err.status = 503;
    throw err;
  }

  const url = new URL(`${API_BASE}${path}`);

  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") {
      url.searchParams.set(name, String(value));
    }
  }

  const response = await fetch(url, {
    headers: { "x-rapidapi-key": key }
  });

  const text = await response.text();
  let data;

  try {
    data = JSON.parse(text);
  } catch {
    data = { message: text };
  }

  if (!response.ok) {
    const err = new Error(JSON.stringify(data));
    err.status = response.status;
    throw err;
  }

  return data;
}

async function cached(key, ttlMs, loader) {
  const item = cache.get(key);

  if (item && Date.now() - item.time < ttlMs) {
    return item.value;
  }

  const value = await loader();
  cache.set(key, { time: Date.now(), value });

  return value;
}

function todayRome() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Rome",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).format(new Date());
}

function normalizeTeamName(value = "") {
  const ignored = new Set([
    "fc", "cf", "afc", "sc", "club",
    "football", "futbol", "calcio", "the"
  ]);

  return String(value)
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter(token => token && !ignored.has(token))
    .join("");
}

function teamSimilarity(first, second) {
  const a = normalizeTeamName(first);
  const b = normalizeTeamName(second);

  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.9;

  return 0;
}

function findMatchingFixture(fixtures, home, away) {
  let best = null;
  let bestScore = 0;

  for (const fixture of fixtures) {
    const h = teamSimilarity(fixture.homeTeam?.name, home);
    const a = teamSimilarity(fixture.awayTeam?.name, away);
    const score = (h + a) / 2;

    if (h >= 0.65 && a >= 0.65 && score > bestScore) {
      best = fixture;
      bestScore = score;
    }
  }

  return best;
}

function parseScore(score) {
  const match = String(score || "").match(/(\d+)\s*-\s*(\d+)/);

  if (!match) return { home: null, away: null };

  return {
    home: Number(match[1]),
    away: Number(match[2])
  };
}

function convertFixture(match) {
  const score = parseScore(match.state?.score?.current);
  const state = match.state?.description || "Unknown";

  let short = "NS";

  if (LIVE_STATES.has(state)) short = "LIVE";
  else if (state.startsWith("Finished")) short = "FT";
  else if (state === "Awarded") short = "FT";
  else if (state === "Postponed") short = "PST";
  else if (state === "Cancelled") short = "CANC";
  else if (state === "Suspended") short = "SUSP";

  return {
    fixture: {
      id: Number(match.id),
      date: match.date,
      timestamp: Math.floor(new Date(match.date).getTime() / 1000),
      status: {
        short,
        long: state,
        elapsed: match.state?.clock ?? null
      },
      venue: { name: match.venue?.name || null }
    },
    league: {
      id: match.league?.id,
      name: match.league?.name,
      season: match.league?.season,
      logo: match.league?.logo
    },
    teams: {
      home: {
        id: match.homeTeam?.id,
        name: match.homeTeam?.name,
        logo: match.homeTeam?.logo,
        winner: score.home !== null && score.away !== null
          ? score.home > score.away
          : null
      },
      away: {
        id: match.awayTeam?.id,
        name: match.awayTeam?.name,
        logo: match.awayTeam?.logo,
        winner: score.home !== null && score.away !== null
          ? score.away > score.home
          : null
      }
    },
    goals: {
      home: score.home,
      away: score.away
    },
    highlightlyState: state
  };
}

// MODELLO STATISTICO POISSON

function poisson(lambda, goals) {
  if (!Number.isFinite(lambda) || lambda < 0) return 0;

  let factorial = 1;

  for (let i = 2; i <= goals; i++) factorial *= i;

  return Math.exp(-lambda) * Math.pow(lambda, goals) / factorial;
}

function calculateModel(homeMatches, awayMatches) {
  if (homeMatches.length < 3 || awayMatches.length < 3) {
    return {
      available: false,
      reason: "Servono almeno 3 partite recenti per squadra.",
      sample: {
        home: homeMatches.length,
        away: awayMatches.length
      }
    };
  }

  function averages(matches) {
    const scored = matches.reduce((sum, m) => sum + m.scored, 0);
    const conceded = matches.reduce((sum, m) => sum + m.conceded, 0);

    return {
      scored: scored / matches.length,
      conceded: conceded / matches.length
    };
  }

  const home = averages(homeMatches);
  const away = averages(awayMatches);

  const lambdaHome = Math.min(
    4.5,
    Math.max(0.2, ((home.scored + away.conceded) / 2) * 1.08)
  );

  const lambdaAway = Math.min(
    4.5,
    Math.max(0.2, (away.scored + home.conceded) / 2)
  );

  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let over15 = 0;
  let over25 = 0;
  let over35 = 0;
  let bothScore = 0;
  let totalProbability = 0;

  const scores = [];

  for (let h = 0; h <= 8; h++) {
    for (let a = 0; a <= 8; a++) {
      const probability =
        poisson(lambdaHome, h) * poisson(lambdaAway, a);

      totalProbability += probability;

      if (h > a) homeWin += probability;
      else if (h === a) draw += probability;
      else awayWin += probability;

      if (h + a > 1) over15 += probability;
      if (h + a > 2) over25 += probability;
      if (h + a > 3) over35 += probability;
      if (h > 0 && a > 0) bothScore += probability;

      scores.push({
        score: `${h}-${a}`,
        probability
      });
    }
  }

  const normalize = value => value / totalProbability;
  const percent = value => Number((normalize(value) * 100).toFixed(1));

  scores.sort((a, b) => b.probability - a.probability);

  return {
    available: true,
    source: "Modello statistico Poisson",
    goalsExpected: {
      home: Number(lambdaHome.toFixed(2)),
      away: Number(lambdaAway.toFixed(2)),
      total: Number((lambdaHome + lambdaAway).toFixed(2))
    },
    outcomes: {
      home: percent(homeWin),
      draw: percent(draw),
      away: percent(awayWin),
      oneX: percent(homeWin + draw),
      xTwo: percent(draw + awayWin),
      twelve: percent(homeWin + awayWin)
    },
    goals: {
      over15: percent(over15),
      under15: Number((100 - percent(over15)).toFixed(1)),
      over25: percent(over25),
      under25: Number((100 - percent(over25)).toFixed(1)),
      over35: percent(over35),
      under35: Number((100 - percent(over35)).toFixed(1)),
      gg: percent(bothScore),
      ng: Number((100 - percent(bothScore)).toFixed(1))
    },
    topScores: scores.slice(0, 5).map(item => ({
      score: item.score,
      probability: Number(
        (normalize(item.probability) * 100).toFixed(2)
      )
    })),
    sample: {
      home: homeMatches.length,
      away: awayMatches.length
    }
  };
}

// ULTIME CINQUE PARTITE

async function getTeamRecentMatches(teamId) {
  return cached(`recent-${teamId}`, 10 * 60 * 1000, async () => {
    const data = await highlightlyGet("/last-five-games", { teamId });

    const matches = Array.isArray(data) ? data : data.data || [];

    return matches.map(match => {
      const score = parseScore(match.state?.score?.current);
      const isHome = Number(match.homeTeam?.id) === Number(teamId);

      if (score.home === null || score.away === null) return null;

      return {
        scored: isHome ? score.home : score.away,
        conceded: isHome ? score.away : score.home
      };
    }).filter(Boolean);
  });
}

async function buildStatisticalAnalysis(fixture) {
  const homeId = fixture.homeTeam?.id;
  const awayId = fixture.awayTeam?.id;

  if (!homeId || !awayId) return null;

  const [homeMatches, awayMatches] = await Promise.all([
    getTeamRecentMatches(homeId),
    getTeamRecentMatches(awayId)
  ]);

  return calculateModel(homeMatches, awayMatches);
}

// PREVISIONI HIGHLIGHTLY

async function getMatchDetails(matchId) {
  const data = await highlightlyGet(`/matches/${matchId}`);

  if (Array.isArray(data)) return data[0] || null;
  if (Array.isArray(data.data)) return data.data[0] || null;

  return data;
}

function convertPrediction(details) {
  const predictions = details?.predictions;

  const prediction =
    predictions?.live?.[0] ||
    predictions?.prematch?.[0];

  if (!prediction?.probabilities) return null;

  const probabilities = prediction.probabilities;

  const home = parseFloat(probabilities.home);
  const draw = parseFloat(probabilities.draw);
  const away = parseFloat(probabilities.away);

  return {
    predictions: {
      winner: {
        name: prediction.description || "Previsione Highlightly"
      },
      advice: prediction.description || "",
      generatedAt: prediction.generatedAt || null,
      modelType: prediction.modelType || null,
      percent: {
        home: Number.isFinite(home) ? `${home}%` : null,
        draw: Number.isFinite(draw) ? `${draw}%` : null,
        away: Number.isFinite(away) ? `${away}%` : null
      }
    },
    source: "Highlightly"
  };
}

// HEALTH

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    app: "G-stars bet",
    highlightlyKeyConfigured: Boolean(process.env.HIGHLIGHTLY_API_KEY),
    oddsKeyConfigured: Boolean(process.env.ODSS_API_KEY)
  });
});

// PARTITE

app.get("/api/fixtures", async (req, res) => {
  try {
    const mode = req.query.mode === "today" ? "today" : "live";

    const matches = await cached(
      `fixtures-${mode}`,
      60 * 1000,
      async () => {
        const data = await highlightlyGet("/matches", {
          date: todayRome(),
          timezone: "Europe/Rome",
          limit: 100
        });

        const allMatches = data.data || [];

        return allMatches
          .filter(match => ALLOWED_LEAGUE_NAMES.has(match.league?.name))
          .filter(match =>
            mode === "live"
              ? LIVE_STATES.has(match.state?.description)
              : true
          )
          .map(convertFixture);
      }
    );

    res.json({
      mode,
      results: matches.length,
      fixtures: matches
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// RICERCA PARTITA

app.get("/api/analysis/search", async (req, res) => {
  try {
    const { home, away, date } = req.query;

    if (!home || !away || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({
        error: "Squadre e data valida sono obbligatorie."
      });
    }

    const result = await cached(
      `analysis-${normalizeTeamName(home)}-${normalizeTeamName(away)}-${date}`,
      5 * 60 * 1000,
      async () => {
        const data = await highlightlyGet("/matches", {
          date,
          timezone: "Europe/Rome",
          limit: 100
        });

        const matches = data.data || [];
        const fixture = findMatchingFixture(matches, home, away);

        if (!fixture) return null;

        const [details, model] = await Promise.all([
          getMatchDetails(fixture.id),
          buildStatisticalAnalysis(fixture)
        ]);

        return {
          fixture: convertFixture(fixture),
          analysis: convertPrediction(details),
          statisticalModel: model
        };
      }
    );

    if (!result) {
      return res.status(404).json({
        error: `Partita non trovata su Highlightly per il ${date}.`
      });
    }

    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// ANALISI PARTITA

app.get("/api/analysis/:fixtureId", async (req, res) => {
  try {
    const fixtureId = Number(req.params.fixtureId);

    if (!Number.isInteger(fixtureId) || fixtureId <= 0) {
      return res.status(400).json({ error: "ID partita non valido." });
    }

    const result = await cached(
      `analysis-${fixtureId}`,
      5 * 60 * 1000,
      async () => {
        const details = await getMatchDetails(fixtureId);

        if (!details) return null;

        const model = await buildStatisticalAnalysis(details);

        return {
          fixture: convertFixture(details),
          analysis: convertPrediction(details),
          statisticalModel: model
        };
      }
    );

    if (!result) {
      return res.status(404).json({ error: "Partita non trovata." });
    }

    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// ULTIME CINQUE PARTITE

app.get("/api/teams/:teamId/last-five", async (req, res) => {
  try {
    const teamId = Number(req.params.teamId);

    if (!Number.isInteger(teamId) || teamId <= 0) {
      return res.status(400).json({ error: "ID squadra non valido." });
    }

    const matches = await getTeamRecentMatches(teamId);

    res.json({ teamId, matches });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// QUOTE ODSS

app.get("/api/odds", async (_req, res) => {
  try {
    const key = process.env.ODSS_API_KEY;

    if (!key) {
      return res.status(503).json({
        error: "ODSS_API_KEY non configurata."
      });
    }

    const oddsData = await cached(
      "odds-prematch-1x2",
      60 * 1000,
      async () => {
        const params = new URLSearchParams({
          sport: "calcio",
          market: "1x2",
          bookmakers: "sisal,snai",
          state: "prematch",
          period: "full_time",
          country: "IT",
          playable_it: "true",
          limit: "1000"
        });

        const response = await fetch(
          `https://odss-api.com/api/v1/odds?${params}`,
          {
            headers: { "x-api-key": key }
          }
        );

        const data = await response.json();

        if (!response.ok) {
          const err = new Error(JSON.stringify(data));
          err.status = response.status;
          throw err;
        }

        return data;
      }
    );

    const now = Date.now();

    const filteredOdds = (oddsData.odds || [])
      .filter(item =>
        item.period === "full_time" &&
        item.market === "1x2" &&
        ALLOWED_LEAGUE_NAMES.has(item.league)
      )
      .map(item => {
        const bookmakers = (item.bookmakers || [])
          .filter(book => {
            const key = String(book.key || "").toLowerCase();
            return key.includes("snai") || key.includes("sisal");
          })
          .map(book => {
            const updated = book.last_update
              ? new Date(book.last_update).getTime()
              : null;

            const ageSeconds = updated
              ? Math.max(0, Math.floor((now - updated) / 1000))
              : null;

            return {
              ...book,
              quoteAgeSeconds: ageSeconds,
              stale: ageSeconds === null || ageSeconds > 20 * 60,
              derived: Boolean(book.derived_from)
            };
          });

        return {
          ...item,
          bookmakers
        };
      })
      .filter(item => item.bookmakers.length > 0);

    res.json({
      count: filteredOdds.length,
      odds: filteredOdds,
      updatedAt: new Date().toISOString(),
      source: "ODSS"
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// FRONTEND

const frontendPath = resolve(__dirname, "../dist");

app.use(express.static(frontendPath));

app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next();
  res.sendFile(resolve(frontendPath, "index.html"));
});

app.listen(PORT, () => {
  console.log(`G-stars bet attivo sulla porta ${PORT}`);
});
