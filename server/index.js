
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
const API_BASE = "https://v3.football.api-sports.io";

const LEAGUES = new Set([39, 140, 135, 78, 61]);

const ALLOWED_LEAGUE_NAMES = new Set([
  "Premier League", "La Liga", "Serie A",
  "Bundesliga", "Ligue 1"
]);

const cache = new Map();

async function footballGet(path, params = {}) {
  const key = process.env.API_FOOTBALL_KEY;

  if (!key || key === "INCOLLA_LA_TUA_CHIAVE_QUI") {
    const err = new Error("API_FOOTBALL_KEY non configurata.");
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
    headers: { "x-apisports-key": key }
  });

  const data = await response.json();

  if (!response.ok || (data.errors && Object.keys(data.errors).length)) {
    const err = new Error(JSON.stringify(data.errors || data));
    err.status = response.status || 502;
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
    const h = teamSimilarity(fixture.teams?.home?.name, home);
    const a = teamSimilarity(fixture.teams?.away?.name, away);
    const score = (h + a) / 2;

    if (h >= 0.65 && a >= 0.65 && score > bestScore) {
      best = fixture;
      bestScore = score;
    }
  }

  return best;
}

// Distribuzione di Poisson.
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
      reason: "Servono almeno 3 partite recenti per ciascuna squadra.",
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

  // Stima dei gol attesi: medie offensive e difensive.
  const lambdaHome = Math.min(
    4.5,
    Math.max(0.2, ((home.scored + away.conceded) / 2) * 1.08)
  );

  const lambdaAway = Math.min(
    4.5,
    Math.max(0.2, (away.scored + home.conceded) / 2)
  );

  const scores = [];
  let homeWin = 0;
  let draw = 0;
  let awayWin = 0;
  let over15 = 0;
  let over25 = 0;
  let over35 = 0;
  let totalProbability = 0;

  for (let h = 0; h <= 8; h++) {
    for (let a = 0; a <= 8; a++) {
      const probability = poisson(lambdaHome, h) * poisson(lambdaAway, a);
      totalProbability += probability;

      if (h > a) homeWin += probability;
      else if (h === a) draw += probability;
      else awayWin += probability;

      if (h + a > 1) over15 += probability;
      if (h + a > 2) over25 += probability;
      if (h + a > 3) over35 += probability;

      scores.push({
        score: `${h}-${a}`,
        probability
      });
    }
  }

  // Normalizzazione per compensare i punteggi oltre 8 gol esclusi.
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
      under35: Number((100 - percent(over35)).toFixed(1))
    },
    topScores: scores.slice(0, 5).map(item => ({
      score: item.score,
      probability: Number((normalize(item.probability) * 100).toFixed(2))
    })),
    sample: {
      home: homeMatches.length,
      away: awayMatches.length
    }
  };
}

async function getTeamRecentMatches(teamId, season) {
  return cached(`recent-${teamId}-${season}`, 10 * 60 * 1000, async () => {
    const data = await footballGet("/fixtures", {
      team: teamId,
      last: 5,
      season
    });

    return (data.response || [])
      .filter(match =>
        ["FT", "AET", "PEN"].includes(match.fixture?.status?.short) &&
        match.goals?.home !== null &&
        match.goals?.away !== null
      )
      .map(match => {
        const isHome = match.teams.home.id === teamId;

        return {
          scored: Number(isHome ? match.goals.home : match.goals.away),
          conceded: Number(isHome ? match.goals.away : match.goals.home)
        };
      });
  });
}

async function buildStatisticalAnalysis(fixture) {
  const homeId = fixture.teams?.home?.id;
  const awayId = fixture.teams?.away?.id;
  const season = fixture.league?.season || new Date().getFullYear();

  if (!homeId || !awayId) return null;

  const [homeMatches, awayMatches] = await Promise.all([
    getTeamRecentMatches(homeId, season),
    getTeamRecentMatches(awayId, season)
  ]);

  return calculateModel(homeMatches, awayMatches);
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    app: "G-stars bet",
    apiKeyConfigured: Boolean(process.env.API_FOOTBALL_KEY),
    oddsKeyConfigured: Boolean(process.env.ODSS_API_KEY)
  });
});

app.get("/api/fixtures", async (req, res) => {
  try {
    const mode = req.query.mode === "today" ? "today" : "live";

    const fixtures = await cached(
      `fixtures-${mode}`,
      mode === "live" ? 45000 : 5 * 60 * 1000,
      async () => {
        const params = mode === "live"
          ? { live: "all", timezone: "Europe/Rome" }
          : {
              date: new Intl.DateTimeFormat("en-CA", {
                timeZone: "Europe/Rome",
                year: "numeric",
                month: "2-digit",
                day: "2-digit"
              }).format(new Date()),
              timezone: "Europe/Rome"
            };

        const data = await footballGet("/fixtures", params);

        return (data.response || []).filter(item =>
          LEAGUES.has(item.league?.id)
        );
      }
    );

    res.json({ mode, results: fixtures.length, fixtures });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// Ricerca partita dalle quote.
app.get("/api/analysis/search", async (req, res) => {
  try {
    const { home, away, date } = req.query;

    if (!home || !away || !date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      return res.status(400).json({
        error: "Squadre e data valida sono obbligatorie."
      });
    }

    const result = await cached(
      `odds-analysis-${normalizeTeamName(home)}-${normalizeTeamName(away)}-${date}`,
      5 * 60 * 1000,
      async () => {
        const data = await footballGet("/fixtures", {
          date,
          timezone: "Europe/Rome"
        });

        const fixture = findMatchingFixture(data.response || [], home, away);
        if (!fixture) return null;

        const [predictionData, model] = await Promise.all([
          footballGet("/predictions", { fixture: fixture.fixture.id }),
          buildStatisticalAnalysis(fixture)
        ]);

        return {
          fixture,
          analysis: predictionData.response?.[0] || null,
          statisticalModel: model
        };
      }
    );

    if (!result) {
      return res.status(404).json({
        error: `Partita non trovata su API-Football per il ${date}.`
      });
    }

    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// Analisi partita.
app.get("/api/analysis/:fixtureId", async (req, res) => {
  try {
    const fixtureId = Number(req.params.fixtureId);

    if (!Number.isInteger(fixtureId) || fixtureId <= 0) {
      return res.status(400).json({ error: "ID partita non valido." });
    }

    const result = await cached(`analysis-${fixtureId}`, 5 * 60 * 1000, async () => {
      const fixtureData = await footballGet("/fixtures", {
        id: fixtureId,
        timezone: "Europe/Rome"
      });

      const fixture = fixtureData.response?.[0];
      if (!fixture) return null;

      const [predictionData, model] = await Promise.all([
        footballGet("/predictions", { fixture: fixtureId }),
        buildStatisticalAnalysis(fixture)
      ]);

      return {
        fixture,
        analysis: predictionData.response?.[0] || null,
        statisticalModel: model
      };
    });

    if (!result) {
      return res.status(404).json({
        error: "Partita non trovata."
      });
    }

    res.json(result);
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// Ultime cinque partite.
app.get("/api/teams/:teamId/last-five", async (req, res) => {
  try {
    const teamId = Number(req.params.teamId);

    if (!Number.isInteger(teamId) || teamId <= 0) {
      return res.status(400).json({ error: "ID squadra non valido." });
    }

    const matches = await cached(`last-five-${teamId}`, 10 * 60 * 1000, async () => {
      const season = new Date().getFullYear();
      const data = await footballGet("/fixtures", {
        team: teamId,
        last: 5,
        season
      });

      return (data.response || [])
        .filter(match =>
          ["FT", "AET", "PEN"].includes(match.fixture?.status?.short)
        )
        .map(match => {
          const isHome = match.teams.home.id === teamId;
          const scored = isHome ? match.goals.home : match.goals.away;
          const conceded = isHome ? match.goals.away : match.goals.home;

          return {
            date: match.fixture.date,
            opponent: isHome ? match.teams.away.name : match.teams.home.name,
            score: `${scored}-${conceded}`,
            result: scored > conceded ? "V" : scored < conceded ? "S" : "P"
          };
        });
    });

    res.json({ teamId, matches });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// Bookmaker disponibili.
app.get("/api/bookmakers", async (_req, res) => {
  try {
    const key = process.env.ODSS_API_KEY;
    if (!key) {
      return res.status(503).json({ error: "ODSS_API_KEY non configurata." });
    }

    const response = await fetch("https://odss-api.com/api/v1/bookmakers", {
      headers: { "x-api-key": key }
    });

    const data = await response.json();
    if (!response.ok) return res.status(response.status).json({ error: data });

    res.json(data);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Quote prematch 1X2.
app.get("/api/odds", async (_req, res) => {
  try {
    const key = process.env.ODSS_API_KEY;
    if (!key) {
      return res.status(503).json({ error: "ODSS_API_KEY non configurata." });
    }

    const oddsData = await cached("odds-prematch-1x2", 60 * 1000, async () => {
      const params = new URLSearchParams({
        sport: "calcio",
        market: "1x2",
        bookmakers: "sisal,snai",
        state: "prematch",
        limit: "1000"
      });

      const response = await fetch(
        `https://odss-api.com/api/v1/odds?${params}`,
        { headers: { "x-api-key": key } }
      );

      const data = await response.json();
      if (!response.ok) {
        const err = new Error(JSON.stringify(data));
        err.status = response.status;
        throw err;
      }

      return data;
    });

    const filteredOdds = (oddsData.odds || []).filter(item =>
      item.period === "full_time" &&
      ALLOWED_LEAGUE_NAMES.has(item.league)
    );

    res.json({
      ...oddsData,
      count: filteredOdds.length,
      odds: filteredOdds
    });
  } catch (error) {
    res.status(error.status || 500).json({ error: error.message });
  }
});

// Frontend React.
const frontendPath = resolve(__dirname, "../dist");
app.use(express.static(frontendPath));

app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) return next();
  res.sendFile(resolve(frontendPath, "index.html"));
});

app.listen(PORT, () => {
  console.log(`G-stars bet backend attivo sulla porta ${PORT}`);
});
