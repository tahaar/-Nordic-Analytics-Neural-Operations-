import pg from "pg";

const { Pool } = pg;

const databaseUrl = process.env.DATABASE_URL;
export const analyticsPool = databaseUrl ? new Pool({ connectionString: databaseUrl }) : null;

export async function initializeAnalyticsDatabase(): Promise<boolean> {
  if (!analyticsPool) return false;

  await analyticsPool.query(`
    CREATE TABLE IF NOT EXISTS teams (
      id SERIAL PRIMARY KEY,
      external_api_id VARCHAR(64) UNIQUE NOT NULL,
      sport VARCHAR(32) NOT NULL DEFAULT 'football',
      name VARCHAR(128) NOT NULL,
      league VARCHAR(128),
      home_venue VARCHAR(128),
      venue_surface VARCHAR(64),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS team_custom_profiles (
      team_id INT PRIMARY KEY REFERENCES teams(id) ON DELETE CASCADE,
      play_style_tag VARCHAR(64),
      attack_aggression INT CHECK (attack_aggression BETWEEN 1 AND 10),
      defensive_solidity INT CHECK (defensive_solidity BETWEEN 1 AND 10),
      pace_tempo INT CHECK (pace_tempo BETWEEN 1 AND 10),
      home_advantage_rating INT CHECK (home_advantage_rating BETWEEN 1 AND 10),
      custom_power_rating DECIMAL(5,2),
      bettor_notes TEXT,
      last_edited_by VARCHAR(64) NOT NULL DEFAULT 'User',
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS coaches (
      id SERIAL PRIMARY KEY,
      external_api_id VARCHAR(64) UNIQUE NOT NULL,
      name VARCHAR(128) NOT NULL,
      current_team_id INT REFERENCES teams(id),
      appointed_date DATE,
      tactical_style VARCHAR(64),
      preferred_formation VARCHAR(32),
      rotation_tendency VARCHAR(32),
      over_under_tendency VARCHAR(32),
      coach_notes TEXT,
      source_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS matches (
      id SERIAL PRIMARY KEY,
      external_api_id VARCHAR(64) UNIQUE NOT NULL,
      sport VARCHAR(32) NOT NULL DEFAULT 'football',
      league VARCHAR(128),
      match_date TIMESTAMPTZ NOT NULL,
      venue_name VARCHAR(128),
      venue_city VARCHAR(128),
      home_team_id INT REFERENCES teams(id),
      away_team_id INT REFERENCES teams(id),
      home_coach_id INT REFERENCES coaches(id),
      away_coach_id INT REFERENCES coaches(id),
      home_score INT,
      away_score INT,
      status VARCHAR(32) NOT NULL DEFAULT 'FT',
      stats_json JSONB NOT NULL DEFAULT '{}'::jsonb,
      events_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      source_meta JSONB NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS odds_history (
      id SERIAL PRIMARY KEY,
      match_id INT REFERENCES matches(id) ON DELETE CASCADE,
      bookmaker VARCHAR(64) NOT NULL,
      market VARCHAR(32) NOT NULL,
      outcome_name VARCHAR(64) NOT NULL,
      odds_value DECIMAL(6,3) NOT NULL,
      is_closing_line BOOLEAN NOT NULL DEFAULT FALSE,
      source_meta JSONB NOT NULL,
      recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS players (
      id SERIAL PRIMARY KEY,
      external_api_id VARCHAR(64) UNIQUE NOT NULL,
      team_id INT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      name VARCHAR(128) NOT NULL,
      position VARCHAR(32),
      shirt_number INT,
      source_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS player_availability (
      id SERIAL PRIMARY KEY,
      player_id INT NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE,
      status VARCHAR(32) NOT NULL DEFAULT 'available',
      reason TEXT,
      expected_return DATE,
      fatigue_rating INT CHECK (fatigue_rating BETWEEN 1 AND 10),
      form_rating INT CHECK (form_rating BETWEEN 1 AND 10),
      source_meta JSONB NOT NULL DEFAULT '{}'::jsonb,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key VARCHAR(64) PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  return true;
}

export async function seedDemoAnalytics(): Promise<{ teams: number; matches: number }> {
  if (!analyticsPool) throw new Error("DATABASE_URL is not configured");

  const client = await analyticsPool.connect();
  try {
    await client.query("BEGIN");

    const upsertTeam = async (id: string, name: string, league: string) => {
      const result = await client.query(
        `INSERT INTO teams (external_api_id, sport, name, league, home_venue)
         VALUES ($1, 'football', $2, $3, $4)
         ON CONFLICT (external_api_id) DO UPDATE SET name = EXCLUDED.name, league = EXCLUDED.league
         RETURNING id`,
        [id, name, league, `${name} Stadium`],
      );
      return result.rows[0].id as number;
    };

    const arsenal = await upsertTeam("demo-arsenal", "Arsenal", "Premier League");
    const chelsea = await upsertTeam("demo-chelsea", "Chelsea", "Premier League");
    const inter = await upsertTeam("demo-inter", "Inter", "Serie A");
    const milan = await upsertTeam("demo-milan", "Milan", "Serie A");

    const demoPlayers: Array<[string, number, string, string, number, "available" | "injured" | "suspended" | "uncertain", string, number, number]> = [
      ["demo-arsenal-saka", arsenal, "Bukayo Saka", "Forward", 7, "available", "", 3, 9],
      ["demo-arsenal-odegaard", arsenal, "Martin Odegaard", "Midfielder", 8, "available", "", 4, 8],
      ["demo-arsenal-saliba", arsenal, "William Saliba", "Defender", 2, "uncertain", "Small muscle issue", 6, 7],
      ["demo-arsenal-timber", arsenal, "Jurrien Timber", "Defender", 12, "injured", "Knee recovery", 8, 6],
      ["demo-chelsea-palmer", chelsea, "Cole Palmer", "Midfielder", 20, "available", "", 2, 8],
      ["demo-chelsea-cucurella", chelsea, "Marc Cucurella", "Defender", 3, "suspended", "Yellow card suspension", 4, 7],
      ["demo-chelsea-nkunku", chelsea, "Christopher Nkunku", "Forward", 18, "injured", "Hamstring", 7, 5],
      ["demo-inter-lautaro", inter, "Lautaro Martinez", "Forward", 10, "available", "", 3, 9],
      ["demo-inter-barella", inter, "Nicolo Barella", "Midfielder", 23, "available", "", 4, 8],
      ["demo-milan-leao", milan, "Rafael Leao", "Forward", 10, "available", "", 5, 7],
    ];

    for (const [externalId, teamId, name, position, shirtNumber, status, reason, fatigue, form] of demoPlayers) {
      const playerResult = await client.query(
        `INSERT INTO players (external_api_id, team_id, name, position, shirt_number, source_meta)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (external_api_id) DO UPDATE SET
           name = EXCLUDED.name, position = EXCLUDED.position, shirt_number = EXCLUDED.shirt_number
         RETURNING id`,
        [
          externalId,
          teamId,
          name,
          position,
          shirtNumber,
          JSON.stringify({ provider: "Demo data", endpoint: "/api/analytics/demo/seed", fetched_at: new Date().toISOString() }),
        ],
      );
      await client.query(
        `INSERT INTO player_availability (
          player_id, status, reason, expected_return, fatigue_rating, form_rating, source_meta
        ) VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (player_id) DO UPDATE SET
          status = EXCLUDED.status,
          reason = EXCLUDED.reason,
          expected_return = EXCLUDED.expected_return,
          fatigue_rating = EXCLUDED.fatigue_rating,
          form_rating = EXCLUDED.form_rating,
          source_meta = EXCLUDED.source_meta,
          updated_at = NOW()`,
        [
          playerResult.rows[0].id,
          status,
          reason || null,
          status === "available" ? null : new Date(Date.now() + (status === "uncertain" ? 3 : 14) * 86400000).toISOString().slice(0, 10),
          fatigue,
          form,
          JSON.stringify({ provider: "Demo data", endpoint: "/api/analytics/demo/seed", fetched_at: new Date().toISOString() }),
        ],
      );
    }

    await client.query(
      `INSERT INTO team_custom_profiles (
        team_id, play_style_tag, attack_aggression, defensive_solidity,
        pace_tempo, home_advantage_rating, custom_power_rating, bettor_notes
      ) VALUES
        ($1, 'Gegenpress / nopeat siirtymät', 8, 7, 8, 8, 82.40, 'Hyvä paineenpitokerroin, kotona aggressiivinen'),
        ($2, 'Pragmatismi / suoraviivainen', 6, 7, 6, 7, 78.10, 'Vaihtuu usein 3-puolustajaryhmitykseen')
      ON CONFLICT (team_id) DO UPDATE SET
        play_style_tag = EXCLUDED.play_style_tag,
        attack_aggression = EXCLUDED.attack_aggression,
        defensive_solidity = EXCLUDED.defensive_solidity,
        pace_tempo = EXCLUDED.pace_tempo,
        home_advantage_rating = EXCLUDED.home_advantage_rating,
        custom_power_rating = EXCLUDED.custom_power_rating,
        bettor_notes = EXCLUDED.bettor_notes`,
      [arsenal, chelsea],
    );

    const now = Date.now();
    const demoMatches = [
      ["demo-a1", arsenal, chelsea, 2, 1, "Premier League"],
      ["demo-a2", chelsea, arsenal, 1, 2, "Premier League"],
      ["demo-a3", arsenal, inter, 3, 1, "Friendly"],
      ["demo-a4", milan, arsenal, 0, 1, "Friendly"],
      ["demo-a5", arsenal, milan, 2, 2, "Champions League"],
      ["demo-a6", inter, arsenal, 1, 0, "Friendly"],
      ["demo-a7", arsenal, chelsea, 1, 1, "Premier League"],
      ["demo-a8", chelsea, arsenal, 0, 2, "Premier League"],
      ["demo-a9", arsenal, milan, 4, 0, "Champions League"],
      ["demo-a10", inter, arsenal, 2, 3, "Friendly"],
    ] as const;

    let matchCount = 0;
    for (let index = 0; index < demoMatches.length; index += 1) {
      const [externalId, homeId, awayId, homeScore, awayScore, league] = demoMatches[index];
      const result = await client.query(
        `INSERT INTO matches (
          external_api_id, sport, league, match_date, venue_name,
          home_team_id, away_team_id, home_score, away_score, status,
          stats_json, events_json, source_meta
        ) VALUES (
          $1, 'football', $2, $3, $4, $5, $6, $7, $8, 'FT',
          $9, $10, $11
        )
        ON CONFLICT (external_api_id) DO UPDATE SET
          home_score = EXCLUDED.home_score,
          away_score = EXCLUDED.away_score,
          stats_json = EXCLUDED.stats_json,
          events_json = EXCLUDED.events_json,
          source_meta = EXCLUDED.source_meta
        RETURNING id`,
        [
          externalId,
          league,
          new Date(now - (index + 1) * 7 * 24 * 60 * 60 * 1000).toISOString(),
          "Demo Stadium",
          homeId,
          awayId,
          homeScore,
          awayScore,
          JSON.stringify({
            possession_home: 50 + (index % 11),
            possession_away: 50 - (index % 11),
            xg_home: Number((1.1 + (index % 5) * 0.2).toFixed(2)),
            xg_away: Number((0.7 + (index % 4) * 0.2).toFixed(2)),
            shots_on_target_home: 5 + (index % 4),
            shots_on_target_away: 3 + (index % 3),
          }),
          JSON.stringify([]),
          JSON.stringify({
            provider: "Demo data",
            endpoint: "/api/analytics/demo/seed",
            fetched_at: new Date().toISOString(),
          }),
        ],
      );

      const matchId = result.rows[0].id as number;
      await client.query(
        `INSERT INTO odds_history (
          match_id, bookmaker, market, outcome_name, odds_value,
          is_closing_line, source_meta
        ) VALUES ($1, 'Demo book', 'h2h', 'home', $2, false, $3)
        ON CONFLICT DO NOTHING`,
        [
          matchId,
          (1.8 + (index % 6) * 0.1).toFixed(3),
          JSON.stringify({
            provider: "Demo data",
            endpoint: "/api/analytics/demo/seed",
            fetched_at: new Date().toISOString(),
          }),
        ],
      );
      matchCount += 1;
    }

    await client.query("COMMIT");
    await client.query(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('analytics_data_mode', '"demo"', NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    );
    return { teams: 4, matches: matchCount };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function setAnalyticsDataMode(mode: "demo" | "live"): Promise<void> {
  if (!analyticsPool) throw new Error("DATABASE_URL is not configured");
  await analyticsPool.query(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES ('analytics_data_mode', $1::jsonb, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    [JSON.stringify(mode)],
  );
}

export async function clearDemoAnalytics(): Promise<{ teams: number; matches: number }> {
  if (!analyticsPool) throw new Error("DATABASE_URL is not configured");
  const client = await analyticsPool.connect();
  try {
    await client.query("BEGIN");
    const matches = await client.query(
      "DELETE FROM matches WHERE external_api_id LIKE 'demo-%' RETURNING id",
    );
    const teams = await client.query(
      "DELETE FROM teams WHERE external_api_id LIKE 'demo-%' RETURNING id",
    );
    await client.query(
      `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('analytics_data_mode', '"live"', NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
    );
    await client.query("COMMIT");
    return { teams: teams.rowCount ?? 0, matches: matches.rowCount ?? 0 };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function getAnalyticsStatus() {
  if (!analyticsPool) throw new Error("DATABASE_URL is not configured");
  const [mode, counts, recent] = await Promise.all([
    analyticsPool.query(
      "SELECT value FROM app_settings WHERE key = 'analytics_data_mode'",
    ),
    analyticsPool.query(`
      SELECT
        (SELECT COUNT(*) FROM teams) AS teams,
        (SELECT COUNT(*) FROM players) AS players,
        (SELECT COUNT(*) FROM matches) AS matches,
        (SELECT COUNT(*) FROM odds_history) AS odds,
        (SELECT COUNT(*) FROM team_custom_profiles) AS team_profiles
    `),
    analyticsPool.query(`
      SELECT COUNT(*) AS count
      FROM matches
      WHERE created_at >= NOW() - INTERVAL '24 hours'
    `),
  ]);

  return {
    mode: mode.rows[0]?.value === "demo" ? "demo" : "live",
    counts: {
      teams: Number(counts.rows[0]?.teams ?? 0),
      players: Number(counts.rows[0]?.players ?? 0),
      matches: Number(counts.rows[0]?.matches ?? 0),
      odds: Number(counts.rows[0]?.odds ?? 0),
      teamProfiles: Number(counts.rows[0]?.team_profiles ?? 0),
    },
    matchesAddedLast24Hours: Number(recent.rows[0]?.count ?? 0),
  };
}
