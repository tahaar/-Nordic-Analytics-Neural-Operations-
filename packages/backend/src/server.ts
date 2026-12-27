import cors from "cors";
import express from "express";
import type { Request, Response } from "express";
import { reviewMatchAI } from "./ai";
import { getCacheMetrics, getFromCache, loadCacheFromDisk, saveCacheToDisk, setToCache } from "./cache";
import { DB } from "./db";
import { requireAuth, requireRole } from "./middleware/authMiddleware";
import {
  approvePairSuggestion,
  getPairSuggestions,
  scrapeCombinedMatches,
  scrapeForebetMatchDeepDetails,
  scrapeForebetMatchDetails,
  scrapeForebetToday,
  scrapeOlbgToday,
  scrapeVitibetToday,
} from "./scrapers";
import type { CombinedMatch, MatchView } from "./types";
import {
  analyticsPool,
  initializeAnalyticsDatabase,
  seedDemoAnalytics,
  setAnalyticsDataMode,
  clearDemoAnalytics,
  getAnalyticsStatus,
} from "./analytics-db";

const PORT = process.env.PORT || 3001;
const CHAT_HISTORY_TTL_MS = 1000 * 60 * 60 * 24;

type ChatRole = "user" | "assistant";
type ChatHistoryEntry = {
  role: ChatRole;
  text: string;
  bot: string;
  createdAt: string;
};

type ChatHistory = {
  sessionId: string;
  provider: string;
  messages: ChatHistoryEntry[];
  updatedAt: string;
};

async function callAffiliatePlus(message: string, botName: string): Promise<string> {
  const url = `https://api.affiliateplus.xyz/api/chatbot?message=${encodeURIComponent(message)}&botname=${encodeURIComponent(botName)}&ownername=NordicAnalytics`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`AffiliatePlus request failed: ${response.status}`);
  }

  const payload = (await response.json()) as { message?: string };
  const text = payload.message?.trim();
  if (!text) {
    throw new Error("AffiliatePlus returned empty message");
  }

  return text;
}

async function callGemini(message: string): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("Missing GEMINI_API_KEY");
  }

  const model = process.env.GEMINI_MODEL || "gemini-1.5-flash";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

  const response = await fetch(endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: message }] }],
    }),
  });

  if (!response.ok) {
    throw new Error(`Gemini request failed: ${response.status}`);
  }

  const payload = (await response.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };

  const text = payload.candidates?.[0]?.content?.parts?.map((part) => part.text ?? "").join(" ").trim();
  if (!text) {
    throw new Error("Gemini returned empty text");
  }

  return text;
}

async function resolveBotReply(message: string, botName: string): Promise<{ provider: string; reply: string }> {
  const provider = (process.env.BOT_PROVIDER || "affiliateplus").toLowerCase();

  if (provider === "gemini") {
    try {
      const reply = await callGemini(message);
      return { provider: "gemini", reply };
    } catch {
      const reply = await callAffiliatePlus(message, botName);
      return { provider: "affiliateplus", reply };
    }
  }

  try {
    const reply = await callAffiliatePlus(message, botName);
    return { provider: "affiliateplus", reply };
  } catch {
    const reply = await callGemini(message);
    return { provider: "gemini", reply };
  }
}

function getChatHistory(sessionId: string): ChatHistory {
  const key = `chat:history:${sessionId}`;
  const cached = getFromCache<ChatHistory>(key);
  if (cached) return cached;

  return {
    sessionId,
    provider: "unknown",
    messages: [],
    updatedAt: new Date().toISOString(),
  };
}

function storeChatHistory(history: ChatHistory) {
  const key = `chat:history:${history.sessionId}`;
  const trimmed = history.messages.slice(-60);
  setToCache(key, { ...history, messages: trimmed }, CHAT_HISTORY_TTL_MS);
}

function toMatchKey(value: { id?: string; homeTeam: string; awayTeam: string }) {
  if (value.id) return value.id;
  return `${value.homeTeam}-${value.awayTeam}`.toLowerCase().replace(/\s+/g, "-");
}

function buildTipsFromCombined(row: {
  matchKey: string;
  forebet?: {
    predictedScore?: string;
    percentages?: { home: number; draw: number; away: number };
  };
  olbg?: {
    popularPick?: string;
    stars?: number;
  };
  vitibet?: {
    recommendation?: string;
    percentages?: { home: number; draw: number; away: number };
  };
}) {
  const now = new Date().toISOString();
  const tips = [] as Array<Record<string, unknown>>;

  if (row.forebet) {
    tips.push({
      id: `forebet:${row.matchKey}`,
      matchKey: row.matchKey,
      source: "forebet",
      tipType: "1X2",
      tipValue: row.forebet.predictedScore ?? "",
      percentHome: row.forebet.percentages?.home,
      percentDraw: row.forebet.percentages?.draw,
      percentAway: row.forebet.percentages?.away,
      scrapedAt: now,
    });
  }

  if (row.olbg) {
    tips.push({
      id: `olbg:${row.matchKey}`,
      matchKey: row.matchKey,
      source: "olbg",
      tipType: "main",
      tipValue: row.olbg.popularPick ?? "",
      confidence: row.olbg.stars,
      scrapedAt: now,
    });
  }

  if (row.vitibet) {
    tips.push({
      id: `vitibet:${row.matchKey}`,
      matchKey: row.matchKey,
      source: "vitibet",
      tipType: "1X2",
      tipValue: row.vitibet.recommendation ?? "",
      percentHome: row.vitibet.percentages?.home,
      percentDraw: row.vitibet.percentages?.draw,
      percentAway: row.vitibet.percentages?.away,
      scrapedAt: now,
    });
  }

  return tips;
}

async function getMatchView(matchId: string): Promise<MatchView | null> {
  const cacheKey = `match:${matchId}`;
  const cached = getFromCache<MatchView>(cacheKey);
  if (cached) return cached;

  const tips = DB.getTipsByMatch(matchId);
  const stats = DB.getStatsByMatch(matchId);

  if (!tips.length && !stats) return null;

  const view: MatchView = {
    matchId,
    leagueId: stats?.leagueId || "unknown",
    homeTeam: stats?.homeTeam || "Home",
    awayTeam: stats?.awayTeam || "Away",
    tips,
    stats,
  };

  setToCache(cacheKey, view);
  return view;
}

function groupLeaguesByCountry(matches: CombinedMatch[]): Record<string, string[]> {
  const map: Record<string, Set<string>> = {};
  for (const match of matches) {
    const rawLeague = match.olbg?.league ?? match.vitibet?.league;
    if (!rawLeague) continue;

    const parts = rawLeague.split(" - ");
    const country = parts[0] ?? "Other";
    const league = parts[1] ?? parts[0] ?? "Other";

    if (!map[country]) map[country] = new Set();
    map[country].add(league);
  }

  const result: Record<string, string[]> = {};
  for (const country of Object.keys(map)) {
    result[country] = Array.from(map[country] ?? []);
  }

  return result;
}

export function createApp() {
  const app = express();

  app.use(cors());
  app.use(express.json());

  // All /api routes require a valid Entra ID token with AppUser role.
  app.use("/api", requireAuth);

  app.get("/api/analytics/teams", async (_req: Request, res: Response) => {
    if (!analyticsPool) return res.status(503).json({ error: "DATABASE_URL is not configured" });
    try {
      const result = await analyticsPool.query(`
        SELECT t.*,
          p.play_style_tag, p.attack_aggression, p.defensive_solidity,
          p.pace_tempo, p.home_advantage_rating, p.custom_power_rating,
          p.bettor_notes, p.updated_at AS profile_updated_at
        FROM teams t
        LEFT JOIN team_custom_profiles p ON p.team_id = t.id
        ORDER BY t.name
      `);
      return res.json(result.rows);
    } catch (error) {
      const details = error instanceof Error ? error.message : "Database error";
      return res.status(500).json({ error: "Failed to load teams", details });
    }
  });

  app.get("/api/analytics/teams/:teamId/players", async (req: Request, res: Response) => {
    if (!analyticsPool) return res.status(503).json({ error: "DATABASE_URL is not configured" });
    const teamId = Number(req.params.teamId);
    if (!Number.isInteger(teamId)) return res.status(400).json({ error: "Invalid team ID" });
    try {
      const result = await analyticsPool.query(`
        SELECT p.*, pa.status, pa.reason, pa.expected_return,
          pa.fatigue_rating, pa.form_rating, pa.source_meta AS availability_source_meta
        FROM players p
        LEFT JOIN player_availability pa ON pa.player_id = p.id
        WHERE p.team_id = $1
        ORDER BY p.name
      `, [teamId]);
      return res.json(result.rows);
    } catch (error) {
      const details = error instanceof Error ? error.message : "Database error";
      return res.status(500).json({ error: "Failed to load players", details });
    }
  });

  app.put("/api/analytics/teams/:teamId/profile", async (req: Request, res: Response) => {
    if (!analyticsPool) return res.status(503).json({ error: "DATABASE_URL is not configured" });
    const teamId = Number(req.params.teamId);
    if (!Number.isInteger(teamId)) return res.status(400).json({ error: "Invalid team ID" });

    const body = req.body as {
      play_style_tag?: string;
      attack_aggression?: number;
      defensive_solidity?: number;
      pace_tempo?: number;
      home_advantage_rating?: number;
      custom_power_rating?: number;
      bettor_notes?: string;
    };

    const ratingFields = [
      body.attack_aggression,
      body.defensive_solidity,
      body.pace_tempo,
      body.home_advantage_rating,
    ] as Array<number | undefined>;
    if (ratingFields.some((value) => value !== undefined && (!Number.isInteger(value) || value < 1 || value > 10))) {
      return res.status(400).json({ error: "Ratings must be integers from 1 to 10" });
    }
    if (body.custom_power_rating !== undefined && (!Number.isFinite(body.custom_power_rating) || body.custom_power_rating < 0)) {
      return res.status(400).json({ error: "custom_power_rating must be a positive number" });
    }

    try {
      const result = await analyticsPool.query(
        `INSERT INTO team_custom_profiles (
          team_id, play_style_tag, attack_aggression, defensive_solidity,
          pace_tempo, home_advantage_rating, custom_power_rating, bettor_notes,
          last_edited_by
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
        ON CONFLICT (team_id) DO UPDATE SET
          play_style_tag = EXCLUDED.play_style_tag,
          attack_aggression = EXCLUDED.attack_aggression,
          defensive_solidity = EXCLUDED.defensive_solidity,
          pace_tempo = EXCLUDED.pace_tempo,
          home_advantage_rating = EXCLUDED.home_advantage_rating,
          custom_power_rating = EXCLUDED.custom_power_rating,
          bettor_notes = EXCLUDED.bettor_notes,
          last_edited_by = EXCLUDED.last_edited_by,
          updated_at = NOW()
        RETURNING *`,
        [
          teamId,
          body.play_style_tag ?? null,
          body.attack_aggression ?? null,
          body.defensive_solidity ?? null,
          body.pace_tempo ?? null,
          body.home_advantage_rating ?? null,
          body.custom_power_rating ?? null,
          body.bettor_notes ?? null,
          req.user?.email ?? "User",
        ],
      );
      if (!result.rowCount) return res.status(404).json({ error: "Team not found" });
      return res.json(result.rows[0]);
    } catch (error) {
      const details = error instanceof Error ? error.message : "Database error";
      return res.status(500).json({ error: "Failed to update team profile", details });
    }
  });

  app.get("/api/analytics/teams/:teamId/form", async (req: Request, res: Response) => {
    if (!analyticsPool) return res.status(503).json({ error: "DATABASE_URL is not configured" });
    const teamId = Number(req.params.teamId);
    const limit = Math.min(Math.max(Number(req.query.limit) || 10, 1), 30);
    const venue = String(req.query.venue || "all");
    if (!Number.isInteger(teamId)) return res.status(400).json({ error: "Invalid team ID" });
    if (!["all", "home", "away"].includes(venue)) {
      return res.status(400).json({ error: "venue must be all, home or away" });
    }

    try {
      const venueFilter =
        venue === "home"
          ? "m.home_team_id = $1"
          : venue === "away"
            ? "m.away_team_id = $1"
            : "(m.home_team_id = $1 OR m.away_team_id = $1)";

      const result = await analyticsPool.query(
        `SELECT m.*,
          ht.name AS home_team_name, at.name AS away_team_name,
          CASE WHEN m.home_team_id = $1 THEN 'home' ELSE 'away' END AS venue,
          CASE
            WHEN m.home_team_id = $1 AND m.home_score > m.away_score THEN 'W'
            WHEN m.away_team_id = $1 AND m.away_score > m.home_score THEN 'W'
            WHEN m.home_score = m.away_score THEN 'D'
            ELSE 'L'
          END AS result
        FROM matches m
        JOIN teams ht ON ht.id = m.home_team_id
        JOIN teams at ON at.id = m.away_team_id
        WHERE ${venueFilter}
        ORDER BY m.match_date DESC
        LIMIT $2`,
        [teamId, limit],
      );

      const rows = result.rows;
      const goalsFor = rows.reduce((sum, row) =>
        sum + (row.home_team_id === teamId ? Number(row.home_score ?? 0) : Number(row.away_score ?? 0)), 0);
      const goalsAgainst = rows.reduce((sum, row) =>
        sum + (row.home_team_id === teamId ? Number(row.away_score ?? 0) : Number(row.home_score ?? 0)), 0);
      const average = (field: string) => {
        const values = rows
          .map((row) => {
            const stats = row.stats_json as Record<string, unknown>;
            const key = row.home_team_id === teamId ? `${field}_home` : `${field}_away`;
            const value = stats[key];
            return typeof value === "number" ? value : null;
          })
          .filter((value): value is number => value !== null);
        return values.length ? Number((values.reduce((sum, value) => sum + value, 0) / values.length).toFixed(2)) : null;
      };

      return res.json({
        matches: rows,
        summary: {
          matches: rows.length,
          wins: rows.filter((row) => row.result === "W").length,
          draws: rows.filter((row) => row.result === "D").length,
          losses: rows.filter((row) => row.result === "L").length,
          goalsFor,
          goalsAgainst,
          averagePossession: average("possession"),
          averageXg: average("xg"),
          averageShotsOnTarget: average("shots_on_target"),
        },
      });
    } catch (error) {
      const details = error instanceof Error ? error.message : "Database error";
      return res.status(500).json({ error: "Failed to load team form", details });
    }
  });

  app.post("/api/analytics/demo/seed", requireRole("Admin"), async (_req: Request, res: Response) => {
    try {
      return res.json(await seedDemoAnalytics());
    } catch (error) {
      const details = error instanceof Error ? error.message : "Database error";
      return res.status(503).json({ error: "Demo seed unavailable", details });
    }
  });

  app.put("/api/admin/analytics/data-mode", requireRole("Admin"), async (req: Request, res: Response) => {
    const body = req.body as { mode?: "demo" | "live" };
    if (body.mode !== "demo" && body.mode !== "live") {
      return res.status(400).json({ error: "mode must be demo or live" });
    }
    try {
      await setAnalyticsDataMode(body.mode);
      return res.json({ mode: body.mode });
    } catch (error) {
      const details = error instanceof Error ? error.message : "Database error";
      return res.status(503).json({ error: "Data mode unavailable", details });
    }
  });

  app.delete("/api/admin/analytics/demo", requireRole("Admin"), async (_req: Request, res: Response) => {
    try {
      return res.json(await clearDemoAnalytics());
    } catch (error) {
      const details = error instanceof Error ? error.message : "Database error";
      return res.status(503).json({ error: "Demo data clear unavailable", details });
    }
  });

  app.get("/api/admin/analytics/status", requireRole("Admin"), async (_req: Request, res: Response) => {
    try {
      const status = await getAnalyticsStatus();
      return res.json({
        ...status,
        apiKeys: {
          apiSports: Boolean(process.env.API_FOOTBALL_KEY),
          sportmonks: Boolean(process.env.SPORTMONKS_API_TOKEN),
          oddsApi: Boolean(process.env.ODDS_API_KEY),
          gemini: Boolean(process.env.GEMINI_API_KEY),
        },
      });
    } catch (error) {
      const details = error instanceof Error ? error.message : "Database error";
      return res.status(503).json({ error: "Analytics status unavailable", details });
    }
  });

  app.get("/api/matches/:id", async (req: Request, res: Response) => {
    const view = await getMatchView(req.params.id);
    if (!view) return res.status(404).json({ error: "Not found" });
    res.json(view);
  });

  app.post("/api/matches/:id/review", async (req: Request, res: Response) => {
    const view = await getMatchView(req.params.id);
    if (!view) return res.status(404).json({ error: "Not found" });
    res.json(await reviewMatchAI(view));
  });

  app.post("/api/bot/chat", async (req: Request, res: Response) => {
    const body = req.body as { sessionId?: string; bot?: string; message?: string };
    const message = body.message?.trim();
    if (!message) {
      return res.status(400).json({ error: "message is required" });
    }

    const sessionId = body.sessionId?.trim() || "default";
    const bot = body.bot?.trim() || "general";

    try {
      const { provider, reply } = await resolveBotReply(message, bot);
      const history = getChatHistory(sessionId);
      const now = new Date().toISOString();

      const nextHistory: ChatHistory = {
        sessionId,
        provider,
        updatedAt: now,
        messages: [
          ...history.messages,
          { role: "user", text: message, bot, createdAt: now },
          { role: "assistant", text: reply, bot, createdAt: now },
        ],
      };

      storeChatHistory(nextHistory);

      return res.json({
        sessionId,
        provider,
        reply,
        storedMessages: nextHistory.messages.length,
      });
    } catch (error) {
      const details = error instanceof Error ? error.message : "Unknown bot error";
      return res.status(502).json({ error: "Bot provider failed", details });
    }
  });

  app.get("/api/bot/chat/:sessionId", (req: Request, res: Response) => {
    const sessionId = decodeURIComponent(req.params.sessionId || "default");
    res.json(getChatHistory(sessionId));
  });

  app.get("/api/forebet/today", async (_req: Request, res: Response) => {
    try {
      res.json(await scrapeForebetToday());
    } catch (err) {
      const msg = err instanceof Error ? err.message : "scrape error";
      res.status(502).json({ error: "Failed to scrape Forebet", details: msg });
    }
  });

  app.get("/api/forebet/match/:id", async (req: Request, res: Response) => {
    try {
      const incoming = decodeURIComponent(req.params.id);
      const today = await scrapeForebetToday();
      const match = today.find((item) => item.id === incoming || toMatchKey(item) === incoming);
      if (!match) return res.status(404).json({ error: "Match not found" });

      const details = await scrapeForebetMatchDetails(match.id, match.matchUrl);
      res.json({
        matchKey: toMatchKey(match),
        xgHome: details.xg?.home,
        xgAway: details.xg?.away,
        shotsHome: details.shots?.home,
        shotsAway: details.shots?.away,
        possessionHome: details.possession?.home,
        possessionAway: details.possession?.away,
        formHome: details.form?.[0],
        formAway: details.form?.[1],
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : "scrape error";
      res.status(502).json({ error: "Failed to scrape Forebet match", details: msg });
    }
  });

  app.get("/api/forebet/details/:matchKey", async (req: Request, res: Response) => {
    const matchKey = decodeURIComponent(req.params.matchKey);
    const cacheKey = `forebet:details:${matchKey}`;

    const cached = getFromCache<import("./types").ForebetDeepDetails>(cacheKey);
    if (cached) return res.json(cached);

    try {
      const all = await scrapeCombinedMatches();
      const match = all.find((item) => toMatchKey(item) === matchKey)?.forebet;

      if (!match || !match.matchUrl) {
        return res.status(404).json({ error: "Match not found or no link" });
      }

      const details = await scrapeForebetMatchDeepDetails(match.matchUrl);
      setToCache(cacheKey, details, 1000 * 60 * 20);
      return res.json(details);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "scrape error";
      return res.status(502).json({ error: "Failed to load deep details", details: msg });
    }
  });

  app.get("/api/olbg/today", async (_req: Request, res: Response) => {
    try {
      res.json(await scrapeOlbgToday());
    } catch (err) {
      const msg = err instanceof Error ? err.message : "scrape error";
      res.status(502).json({ error: "Failed to scrape OLBG", details: msg });
    }
  });

  app.get("/api/vitibet/today", async (_req: Request, res: Response) => {
    try {
      res.json(await scrapeVitibetToday());
    } catch (err) {
      const msg = err instanceof Error ? err.message : "scrape error";
      res.status(502).json({ error: "Failed to scrape Vitibet", details: msg });
    }
  });

  app.get("/api/matches/combined", async (_req: Request, res: Response) => {
    try {
      const data = await scrapeCombinedMatches();
      const normalized = data.map((row) => {
        const matchKey = toMatchKey(row);
        return {
          matchKey,
          id: row.id,
          homeTeam: row.homeTeam,
          awayTeam: row.awayTeam,
          league: row.olbg?.league ?? row.vitibet?.league ?? "Unknown",
          kickoff: row.kickoffTime ?? "TBD",
          kickoffTime: row.kickoffTime,
          forebet: row.forebet,
          olbg: row.olbg,
          vitibet: row.vitibet,
          tips: buildTipsFromCombined({
            matchKey,
            forebet: row.forebet,
            olbg: row.olbg,
            vitibet: row.vitibet,
          }),
        };
      });

      res.json(normalized);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "scrape error";
      res.status(502).json({ error: "Failed to load combined matches", details: msg });
    }
  });

  app.get("/api/matches/pair-suggestions", async (_req: Request, res: Response) => {
    try {
      await scrapeCombinedMatches();
      res.json(getPairSuggestions());
    } catch (err) {
      const msg = err instanceof Error ? err.message : "scrape error";
      res.status(502).json({ error: "Failed to load pair suggestions", details: msg });
    }
  });

  app.post("/api/matches/pair-suggestions/approve", async (req: Request, res: Response) => {
    const body = req.body as { source?: "olbg" | "vitibet"; candidateId?: string; targetId?: string };
    const source = body.source;
    const candidateId = body.candidateId?.trim();
    const targetId = body.targetId?.trim();

    if (!source || !candidateId || !targetId) {
      return res.status(400).json({ error: "source, candidateId and targetId are required" });
    }

    if (source !== "olbg" && source !== "vitibet") {
      return res.status(400).json({ error: "source must be 'olbg' or 'vitibet'" });
    }

    approvePairSuggestion(source, candidateId, targetId);
    await scrapeCombinedMatches();
    return res.json({ ok: true });
  });

  app.get("/api/admin/memory", requireRole("Admin"), (req: Request, res: Response) => {
    const cache = getCacheMetrics();
    const memoryUsage = process.memoryUsage();

    res.json({
      process: {
        rssBytes: memoryUsage.rss,
        heapTotalBytes: memoryUsage.heapTotal,
        heapUsedBytes: memoryUsage.heapUsed,
        externalBytes: memoryUsage.external,
        arrayBuffersBytes: memoryUsage.arrayBuffers,
        uptimeSeconds: Math.round(process.uptime()),
        pid: process.pid,
      },
      cache,
      user: {
        sub: req.user?.sub ?? "unknown",
        email: req.user?.email ?? null,
        roles: req.user?.roles ?? [],
      },
      generatedAt: new Date().toISOString(),
    });
  });

  app.get("/api/leagues", async (_req: Request, res: Response) => {
    try {
      const all = await scrapeCombinedMatches();
      res.json(groupLeaguesByCountry(all));
    } catch (err) {
      const msg = err instanceof Error ? err.message : "scrape error";
      res.status(502).json({ error: "Failed to load leagues", details: msg });
    }
  });

  return app;
}

loadCacheFromDisk();

void initializeAnalyticsDatabase().catch((error) => {
  console.error("Analytics database initialization failed:", error instanceof Error ? error.message : error);
});

export const app = createApp();

app.listen(PORT, () => {
  console.log(`Backend listening on :${PORT}`);
});

process.on("SIGINT", () => {
  saveCacheToDisk();
  process.exit(0);
});

process.on("SIGTERM", () => {
  saveCacheToDisk();
  process.exit(0);
});
