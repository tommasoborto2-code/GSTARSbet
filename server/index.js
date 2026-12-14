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
  "Premier League",
  "La Liga",
  "Serie A",
  "Bundesliga",
  "Ligue 1"
]);

const cache = new Map();

async function footballGet(path, params = {}) {
  const key = process.env.API_FOOTBALL_KEY;

  if (!key || key === "INCOLLA_LA_TUA_CHIAVE_QUI") {
    const err = new Error(
      "API_FOOTBALL_KEY non configurata nel file .env."
    );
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
    method: "GET",
    headers: {
      "x-apisports-key": key
    }
  });

  const data = await response.json();

  if (!response.ok || (data.errors && Object.keys(data.errors).length)) {
    const message = data.errors
      ? JSON.stringify(data.errors)
      : `Errore API-Football (${response.status})`;

    const err = new Error(message);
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

  cache.set(key, {
    time: Date.now(),
    value
  });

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

  const tokensA = String(first)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  const tokensB = String(second)
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);

  const matches = tokensA.filter(token =>
    tokensB.some(other =>
      token === other ||
      (token.length >= 4 && other.length >= 4 &&
        (token.includes(other) || other.includes(token)))
    )
  );

  return matches.length / Math.max(tokensA.length, tokensB.length);
}

function findMatchingFixture(fixtures, home, away) {
  let best = null;
  let bestScore = 0;

  for (const fixture of fixtures) {
    const homeScore = teamSimilarity(
      fixture.teams?.home?.name,
      home
    );

    const awayScore = teamSimilarity(
      fixture.teams?.away?.name,
      away
    );

    const score = (homeScore + awayScore) / 2;

    if (
      homeScore >= 0.65 &&
      awayScore >= 0.65 &&
      score > bestScore
    ) {
      best = fixture;
      bestScore = score;
    }
  }

  return best;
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
        if (mode === "live") {
          const data = await footballGet("/fixtures", {
            live: "all",
            timezone: "Europe/Rome"
          });

          return (data.response || []).filter(item =>
            LEAGUES.has(item.league?.id)
          );
        }

        const date = new Intl.DateTimeFormat("en-CA", {
          timeZone: "Europe/Rome",
          year: "numeric",
          month: "2-digit",
          day: "2-digit"
        }).format(new Date());

        const data = await footballGet("/fixtures", {
          date,
          timezone: "Europe/Rome"
        });

        return (data.response || []).filter(item =>
          LEAGUES.has(item.league?.id)
        );
      }
    );

    res.json({
      mode,
      results: fixtures.length,
      fixtures
    });

  } catch (error) {
    res.status(error.status || 500).json({
      error: error.message
    });
  }
});

// Ricerca la partita partendo dalle squadre presenti nelle quote.
app.get("/api/analysis/search", async (req, res) => {
  try {
    const { home, away, date } = req.query;

    if (
      !home ||
      !away ||
      !date ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date)
    ) {
      return res.status(400).json({
        error: "Nome delle due squadre e data valida sono obbligatori."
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

        const fixture = findMatchingFixture(
          data.response || [],
          home,
          away
        );

        if (!fixture) return null;

        const predictionData = await footballGet("/predictions", {
          fixture: fixture.fixture.id
        });

        return {
          fixture,
          analysis: predictionData.response?.[0] || null
        };
      }
    );

    if (!result) {
      return res.status(404).json({
        error: `Partita non trovata su API-Football per il ${date}.`
      });
    }

    if (!result.analysis) {
      return res.status(404).json({
        error: "Partita trovata, ma previsione non disponibile."
      });
    }

    res.json(result);

  } catch (error) {
    res.status(error.status || 500).json({
      error: error.message
    });
  }
});

// Analisi di una partita già presente in API-Football.
app.get("/api/analysis/:fixtureId", async (req, res) => {
  try {
    const fixtureId = Number(req.params.fixtureId);

    if (!Number.isInteger(fixtureId) || fixtureId <= 0) {
      return res.status(400).json({
        error: "ID partita non valido."
      });
    }

    const result = await cached(
      `analysis-${fixtureId}`,
      5 * 60 * 1000,
      async () => {
        const data = await footballGet("/predictions", {
          fixture: fixtureId
        });

        return data.response?.[0] || null;
      }
    );

    if (!result) {
      return res.status(404).json({
        error: "Analisi non disponibile per questa partita."
      });
    }

    res.json({
      source: "API-Football predictions",
      analysis: result
    });

  } catch (error) {
    res.status(error.status || 500).json({
      error: error.message
    });
  }
});

// Ultime cinque partite di una squadra.
app.get("/api/teams/:teamId/last-five", async (req, res) => {
  try {
    const teamId = Number(req.params.teamId);

    if (!Number.isInteger(teamId) || teamId <= 0) {
      return res.status(400).json({
        error: "ID squadra non valido."
      });
    }

    const matches = await cached(
      `last-five-${teamId}`,
      10 * 60 * 1000,
      async () => {
        const now = new Date();
        const to = now.toISOString().slice(0, 10);

        const startDate = new Date();
        startDate.setDate(startDate.getDate() - 60);
        const from = startDate.toISOString().slice(0, 10);

        const data = await footballGet("/fixtures", {
          team: teamId,
          season: now.getFullYear(),
          from,
          to,
          timezone: "Europe/Rome"
        });

        return (data.response || [])
          .filter(match =>
            ["FT", "AET", "PEN"].includes(match.fixture?.status?.short)
          )
          .sort((a, b) =>
            new Date(b.fixture.date) - new Date(a.fixture.date)
          )
          .slice(0, 5)
          .reverse()
          .map(match => {
            const isHome = match.teams.home.id === teamId;

            const scored = isHome
              ? match.goals.home
              : match.goals.away;

            const conceded = isHome
              ? match.goals.away
              : match.goals.home;

            let result = "P";

            if (scored > conceded) result = "V";
            if (scored < conceded) result = "S";

            return {
              date: match.fixture.date,
              opponent: isHome
                ? match.teams.away.name
                : match.teams.home.name,
              score: `${scored}-${conceded}`,
              result
            };
          });
      }
    );

    res.json({
      teamId,
      matches
    });

  } catch (error) {
    res.status(error.status || 500).json({
      error: error.message
    });
  }
});

// Elenco bookmaker disponibili.
app.get("/api/bookmakers", async (_req, res) => {
  try {
    const key = process.env.ODSS_API_KEY;

    if (!key) {
      return res.status(503).json({
        error: "Chiave ODSS_API_KEY non configurata."
      });
    }

    const response = await fetch(
      "https://odss-api.com/api/v1/bookmakers",
      {
        headers: {
          "x-api-key": key
        }
      }
    );

    const data = await response.json();

    if (!response.ok) {
      return res.status(response.status).json({
        error: data
      });
    }

    res.json(data);

  } catch (error) {
    res.status(500).json({
      error: error.message
    });
  }
});

// Quote prematch 1X2 di SNAI e SISAL.
app.get("/api/odds", async (_req, res) => {
  try {
    const key = process.env.ODSS_API_KEY;

    if (!key) {
      return res.status(503).json({
        error: "Chiave ODSS_API_KEY non configurata."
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
          limit: "1000"
        });

        const response = await fetch(
          `https://odss-api.com/api/v1/odds?${params}`,
          {
            headers: {
              "x-api-key": key
            }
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
    res.status(error.status || 500).json({
      error: error.message
    });
  }
});

// Mostra il sito React quando si apre il dominio Render
const frontendPath = resolve(__dirname, "../dist");

app.use(express.static(frontendPath));

app.get("*", (req, res, next) => {
  if (req.path.startsWith("/api/")) {
    return next();
  }

  res.sendFile(resolve(frontendPath, "index.html"));
});

app.listen(PORT, () => {
  console.log(
    `G-stars bet backend attivo su http://localhost:${PORT}`
  );
});
