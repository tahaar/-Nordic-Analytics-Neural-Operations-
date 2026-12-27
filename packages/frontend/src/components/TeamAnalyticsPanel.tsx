import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  MenuItem,
  Select,
  Slider,
  Stack,
  TextField,
  Typography,
} from "@mui/material";
import RefreshIcon from "@mui/icons-material/Refresh";
import { apiFetch } from "../services/apiFetch";

type Team = {
  id: number;
  name: string;
  league: string | null;
  play_style_tag: string | null;
  attack_aggression: number | null;
  defensive_solidity: number | null;
  pace_tempo: number | null;
  home_advantage_rating: number | null;
  custom_power_rating: number | null;
  bettor_notes: string | null;
  profile_updated_at: string | null;
};

type FormMatch = {
  id: number;
  match_date: string;
  home_team_name: string;
  away_team_name: string;
  home_score: number;
  away_score: number;
  venue: "home" | "away";
  result: "W" | "D" | "L";
  stats_json: Record<string, number>;
  source_meta: Record<string, string>;
};

type FormResponse = {
  matches: FormMatch[];
  summary: {
    matches: number;
    wins: number;
    draws: number;
    losses: number;
    goalsFor: number;
    goalsAgainst: number;
    averagePossession: number | null;
    averageXg: number | null;
    averageShotsOnTarget: number | null;
  };
};

type Player = {
  id: number;
  name: string;
  position: string | null;
  shirt_number: number | null;
  status: "available" | "injured" | "suspended" | "uncertain" | null;
  reason: string | null;
  expected_return: string | null;
  fatigue_rating: number | null;
  form_rating: number | null;
};

export function TeamAnalyticsPanel() {
  const [teams, setTeams] = useState<Team[]>([]);
  const [teamId, setTeamId] = useState<number | "">("");
  const [form, setForm] = useState<FormResponse | null>(null);
  const [venue, setVenue] = useState<"all" | "home" | "away">("all");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [players, setPlayers] = useState<Player[]>([]);

  const loadTeams = useCallback(async (seed = false) => {
    setError(null);
    if (seed) {
      const seedResponse = await apiFetch("/api/analytics/demo/seed", { method: "POST" });
      if (!seedResponse.ok) {
        setError("PostgreSQL ei ole saatavilla. Varmista DATABASE_URL ja kontti.");
        return;
      }
    }
    const response = await apiFetch("/api/analytics/teams");
    if (!response.ok) {
      setError("Joukkueanalytiikkaa ei voitu ladata.");
      return;
    }
    const data = (await response.json()) as Team[];
    setTeams(data);
    if (data.length) {
      const firstTeam = data[0];
      if (firstTeam) {
        setTeamId((current) => current === "" ? firstTeam.id : current);
      }
    }
  }, []);

  const loadForm = useCallback(async (id: number, selectedVenue = venue) => {
    setError(null);
    const response = await apiFetch(
      `/api/analytics/teams/${id}/form?limit=10&venue=${selectedVenue}`,
    );
    if (!response.ok) {
      setError("Viimeisimpien otteluiden tietoja ei voitu ladata.");
      return;
    }
    setForm((await response.json()) as FormResponse);
  }, [venue]);

  const loadPlayers = useCallback(async (id: number) => {
    const response = await apiFetch(`/api/analytics/teams/${id}/players`);
    if (response.ok) setPlayers((await response.json()) as Player[]);
  }, []);

  useEffect(() => {
    void loadTeams(false);
  }, [loadTeams]);

  useEffect(() => {
    if (teamId !== "") {
      void loadForm(teamId, venue);
      void loadPlayers(teamId);
    }
  }, [teamId, venue, loadForm, loadPlayers]);

  const selectedTeam = teams.find((team) => team.id === teamId);

  const saveProfile = async () => {
    if (!selectedTeam) return;
    setSaving(true);
    setError(null);
    const response = await apiFetch(`/api/analytics/teams/${selectedTeam.id}/profile`, {
      method: "PUT",
      body: JSON.stringify({
        play_style_tag: selectedTeam.play_style_tag,
        attack_aggression: selectedTeam.attack_aggression,
        defensive_solidity: selectedTeam.defensive_solidity,
        pace_tempo: selectedTeam.pace_tempo,
        home_advantage_rating: selectedTeam.home_advantage_rating,
        custom_power_rating: selectedTeam.custom_power_rating,
        bettor_notes: selectedTeam.bettor_notes,
      }),
    });
    setSaving(false);
    if (!response.ok) {
      setError("Omaa profiilia ei voitu tallentaa.");
    }
  };

  const updateSelectedTeam = (patch: Partial<Team>) => {
    setTeams((current) =>
      current.map((team) => (team.id === teamId ? { ...team, ...patch } : team)),
    );
  };

  return (
    <Stack spacing={2}>
      {error && <Alert severity="error">{error}</Alert>}

      <Card variant="outlined" sx={{ borderRadius: 3 }}>
        <CardContent>
          <Stack direction={{ xs: "column", md: "row" }} spacing={2} alignItems="center">
            <Select
              size="small"
              value={teamId}
              displayEmpty
              sx={{ minWidth: 220 }}
              onChange={(event) => setTeamId(Number(event.target.value))}
            >
              {teams.map((team) => (
                <MenuItem key={team.id} value={team.id}>
                  {team.name}
                </MenuItem>
              ))}
            </Select>
            <Select
              size="small"
              value={venue}
              sx={{ minWidth: 180 }}
              onChange={(event) => setVenue(event.target.value as "all" | "home" | "away")}
            >
              <MenuItem value="all">Kaikki ottelut</MenuItem>
              <MenuItem value="home">Vain koti</MenuItem>
              <MenuItem value="away">Vain vieras</MenuItem>
            </Select>
            <Button
              variant="outlined"
              startIcon={<RefreshIcon />}
              onClick={() => {
                void loadTeams(false);
                if (teamId !== "") void loadForm(teamId);
              }}
            >
              Päivitä
            </Button>
          </Stack>
        </CardContent>
      </Card>

      {selectedTeam && (
        <Card variant="outlined" sx={{ borderRadius: 3 }}>
          <CardContent>
            <Stack direction={{ xs: "column", md: "row" }} spacing={3}>
              <Box sx={{ flex: 1 }}>
                <Typography variant="h6">{selectedTeam.name}</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  {selectedTeam.league ?? "Tuntematon sarja"} — oma taktinen profiili
                </Typography>
                <TextField
                  size="small"
                  fullWidth
                  label="Taktinen tyyli"
                  value={selectedTeam.play_style_tag ?? ""}
                  onChange={(event) => updateSelectedTeam({ play_style_tag: event.target.value })}
                  sx={{ mb: 2 }}
                />
                {[
                  ["attack_aggression", "Hyökkäys"],
                  ["defensive_solidity", "Puolustuksen lujuus"],
                  ["pace_tempo", "Tempo"],
                  ["home_advantage_rating", "Kotiedun arvo"],
                ].map(([field, label]) => {
                  const ratingField = field as "attack_aggression" | "defensive_solidity" | "pace_tempo" | "home_advantage_rating";
                  return (
                  <Box key={ratingField}>
                    <Typography variant="caption">{label}: {selectedTeam[ratingField] ?? "-"}/10</Typography>
                    <Slider
                      value={Number(selectedTeam[ratingField] ?? 5)}
                      min={1}
                      max={10}
                      step={1}
                      onChange={(_event, value) =>
                        updateSelectedTeam({ [ratingField]: Array.isArray(value) ? value[0] : value })
                      }
                    />
                  </Box>
                  );
                })}
              </Box>

              <Box sx={{ flex: 1 }}>
                <TextField
                  size="small"
                  type="number"
                  label="Oma voimaluku"
                  value={selectedTeam.custom_power_rating ?? ""}
                  onChange={(event) =>
                    updateSelectedTeam({
                      custom_power_rating: event.target.value === "" ? null : Number(event.target.value),
                    })
                  }
                  sx={{ mb: 2 }}
                  fullWidth
                />
                <TextField
                  size="small"
                  label="Muistiinpanot"
                  value={selectedTeam.bettor_notes ?? ""}
                  onChange={(event) => updateSelectedTeam({ bettor_notes: event.target.value })}
                  multiline
                  minRows={5}
                  fullWidth
                />
                <Button sx={{ mt: 2 }} variant="contained" disabled={saving} onClick={() => void saveProfile()}>
                  {saving ? "Tallennetaan..." : "Tallenna oma profiili"}
                </Button>
              </Box>
            </Stack>
          </CardContent>
        </Card>
      )}

      {selectedTeam && (
        <Card variant="outlined" sx={{ borderRadius: 3 }}>
          <CardContent>
            <Typography variant="h6" gutterBottom>Pelaajat ja vire</Typography>
            {players.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                Pelaajadataa ei ole ladattu.
              </Typography>
            ) : (
              <Stack spacing={1}>
                {players.map((player) => (
                  <Card key={player.id} variant="outlined" sx={{ borderRadius: 2 }}>
                    <CardContent sx={{ py: 1, "&:last-child": { pb: 1 } }}>
                      <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={1}>
                        <Box>
                          <Typography variant="body2">
                            {player.shirt_number ? `#${player.shirt_number} ` : ""}<strong>{player.name}</strong>
                            {player.position ? ` · ${player.position}` : ""}
                          </Typography>
                          <Typography variant="caption" color="text.secondary">
                            {player.reason || "Käytettävissä"}
                            {player.expected_return ? ` · Paluu arvio: ${player.expected_return}` : ""}
                          </Typography>
                        </Box>
                        <Stack direction="row" spacing={0.5}>
                          <Chip
                            size="small"
                            color={player.status === "available" ? "success" : player.status === "uncertain" ? "warning" : "error"}
                            label={player.status === "injured" ? "Loukkantunut" : player.status === "suspended" ? "Pelaamankiellossa" : player.status === "uncertain" ? "Epävarma" : "Saatavilla"}
                          />
                          <Chip size="small" variant="outlined" label={`Vire ${player.form_rating ?? "-"}/10`} />
                          <Chip size="small" variant="outlined" label={`Väsymys ${player.fatigue_rating ?? "-"}/10`} />
                        </Stack>
                      </Stack>
                    </CardContent>
                  </Card>
                ))}
              </Stack>
            )}
          </CardContent>
        </Card>
      )}

      {form && (
        <Card variant="outlined" sx={{ borderRadius: 3 }}>
          <CardContent>
            <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap sx={{ mb: 2 }}>
              <Chip label={`Ottelut ${form.summary.matches}`} />
              <Chip color="success" label={`V ${form.summary.wins}`} />
              <Chip label={`T ${form.summary.draws}`} />
              <Chip color="error" label={`H ${form.summary.losses}`} />
              <Chip label={`Maalit ${form.summary.goalsFor}-${form.summary.goalsAgainst}`} />
              <Chip label={`xG ${form.summary.averageXg ?? "-"}`} />
              <Chip label={`Hallinta ${form.summary.averagePossession ?? "-"}%`} />
              <Chip label={`Maalia kohti ${form.summary.averageShotsOnTarget ?? "-"}`} />
            </Stack>

            <Stack spacing={1}>
              {form.matches.map((match) => (
                <Card key={match.id} variant="outlined" sx={{ borderRadius: 2 }}>
                  <CardContent sx={{ py: 1.5, "&:last-child": { pb: 1.5 } }}>
                    <Stack direction={{ xs: "column", sm: "row" }} justifyContent="space-between" spacing={1}>
                      <Box>
                        <Typography variant="body2">
                          {new Date(match.match_date).toLocaleDateString("fi-FI")} |{" "}
                          {match.home_team_name} {match.home_score}-{match.away_score} {match.away_team_name}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {match.venue === "home" ? "Koti" : "Vieras"} · xG{" "}
                          {match.venue === "home"
                            ? match.stats_json.xg_home
                            : match.stats_json.xg_away}{" "}
                          · Hallinta{" "}
                          {match.venue === "home"
                            ? match.stats_json.possession_home
                            : match.stats_json.possession_away}% · Maalia kohti{" "}
                          {match.venue === "home"
                            ? match.stats_json.shots_on_target_home
                            : match.stats_json.shots_on_target_away}
                        </Typography>
                      </Box>
                      <Chip
                        size="small"
                        label={match.result === "W" ? "Voitto" : match.result === "D" ? "Tasapeli" : "Tappio"}
                        color={match.result === "W" ? "success" : match.result === "L" ? "error" : "default"}
                        title={match.source_meta.provider
                          ? `${match.source_meta.provider} · ${match.source_meta.endpoint} · ${match.source_meta.fetched_at}`
                          : undefined}
                      />
                    </Stack>
                  </CardContent>
                </Card>
              ))}
            </Stack>
          </CardContent>
        </Card>
      )}
    </Stack>
  );
}
