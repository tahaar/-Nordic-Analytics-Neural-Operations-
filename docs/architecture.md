# Architecture and security boundaries

## At a glance

The application stack and the OpenClaw development stack are separate Compose projects. The application is for local use; OpenClaw is reachable through the tailnet stack. The bot can work in a dedicated repository clone stored in its host-backed workspace, but it does not have the host Docker socket and cannot start sibling or nested containers.

![Security architecture diagram](security-architecture.svg)

The SVG is a self-contained architecture illustration. The port/mount details below are the source of truth if configuration changes.

## Local application stack

`docker-compose.yml` runs:

- React frontend/Nginx, published only on `127.0.0.1:8080` by default.
- Express backend, reachable by the frontend on the Compose network only.
- PostgreSQL, reachable by the backend on the Compose network only; no host port is published.

The backend receives provider keys and `DATABASE_URL` from `.env`. Do not put secrets in Vite variables, since Vite variables are compiled into public frontend assets. PostgreSQL and the backend cache use persistent Docker volumes.

The Team Analytics page currently reads PostgreSQL-backed demo team, player and match data. The Admin Memory panel can seed or clear demo rows and record a demo/live mode setting. The live setting does not itself fetch API-Sports/Sportmonks or Odds API data: ingestion jobs and source-specific API implementations are not yet present. API keys are only passed to the backend and their presence is reported as a boolean, never the secret value.

## OpenClaw tailnet stack

`openclaw-stack/docker-compose.yml` runs Tailscale, Traefik, a read-only Docker Socket Proxy, OpenClaw and a React control panel.

- Tailscale provides the only intended ingress path. The Compose file publishes no host ports.
- Traefik shares Tailscale's network namespace and routes HTTPS requests to OpenClaw and the control panel.
- The control panel fetches container/network summaries through its own Nginx reverse proxy to Socket Proxy.
- Socket Proxy is on the separate internal `docker-api` network. It exposes selected read endpoints, has `POST=0`, and denies volumes and Docker auth endpoints.
- The Tailscale/Traefik shared network namespace and control panel can reach `docker-api`; OpenClaw cannot. The bot can query only the control panel's exact GET status endpoints on `proxy-net`, not Docker inspect endpoints. The Nginx config uses exact-match locations and rejects other HTTP methods.
- The OpenClaw workspace is `openclaw-stack/workspace/`, a host-backed bind mount. A Git clone under `/workspace/repo` is therefore stored on the host in this dedicated subdirectory. The main repository checkout is not directly mounted.
- `AGENTS.md` is mounted read-only. OpenClaw state and workspace are writable mounts.

The bot cannot use the host Docker daemon via this Compose configuration. It can execute its own available tools inside its own container, but cannot create a separate app container or expose a new Traefik route without an operator-run isolated build/deployment path.

## Trust boundaries and remaining risk

```text
Tailnet device -> Tailscale / Traefik -> OpenClaw
                  (shared network ns) \-> React control panel -> Docker API proxy
                                                                (internal network)
OpenClaw -> fixed, read-only status endpoints on control panel
Host workspace/repo <-> OpenClaw
```

- OpenClaw and the control panel require Traefik Basic Auth and are intended to be reachable only over Tailscale; use both Basic Auth and restrictive Tailscale ACLs.
- No GitHub token is passed to OpenClaw. Clone from the host's authenticated GitHub CLI into the workspace; review and publish changes from a trusted checkout.
- Treat bot-generated code and dependencies as untrusted. Do not copy secrets into its workspace or run its output with elevated host privileges.
- Do not add `/var/run/docker.sock`, host root paths, `.env`, certificates or Terraform state as bot mounts. Do not turn on Docker Socket Proxy `POST`.
- Pin container image versions/digests before relying on this stack for long-lived use; mutable `latest` tags can change between builds.

## Data flow

1. The frontend calls the Express API.
2. The backend validates bearer tokens and enforces `AppUser`/`Admin` roles.
3. Team analytics queries PostgreSQL for match history, profiles, players and availability.
4. Future provider ingestion must upsert external facts without changing user-authored profile fields and must attach provider/endpoint/fetched timestamp metadata.

## Documentation and operation

- [Local application setup](../README.md#local-docker-setup)
- [OpenClaw/Tailscale setup and GitHub workflow](../openclaw-stack/README.md)
- [API documentation](api.md)
- [Infrastructure runbook](infra.md)
