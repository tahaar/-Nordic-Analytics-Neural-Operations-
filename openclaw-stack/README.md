# OpenClaw tailnet stack

This folder contains a separate Docker Compose stack for OpenClaw, Tailscale, Traefik, and a restricted Docker Socket Proxy. It does not modify the application's root `docker-compose.yml`.

Security boundaries and the architecture diagram are documented in [docs/security.md](../docs/security.md) and [docs/architecture.md](../docs/architecture.md).

## Setup

1. Copy `env.example` to `.env` and set `TS_AUTHKEY`, `TAILNET_DOMAIN`, and `TRAEFIK_AUTH_USERS`.
2. Generate an HTTP Basic Auth bcrypt entry interactively (so the password is not part of shell history):

   ```sh
   docker run --rm -it httpd:2.4-alpine htpasswd -nB operator
   ```

   Paste the resulting `operator:$2y$...` entry into `.env` as a single-quoted value for `TRAEFIK_AUTH_USERS`.
3. In the Tailscale admin console, enable HTTPS certificates for the tailnet. Use an ephemeral auth key with only the access needed to register this node.
4. Configure Tailscale ACLs before registering the device. Start Tailscale, the bot and the control panel (do not start Traefik before the TLS certificate exists):

   ```sh
   docker compose up -d tailscale socket-proxy ai-botti control-panel
   ```

5. Generate the TLS certificate from the running Tailscale node. Replace the domain with the value from `.env`:

   ```sh
   docker compose exec tailscale tailscale cert \
     --cert-file=/certs/tls.crt \
     --key-file=/certs/tls.key \
     ai-hub.your-tailnet.ts.net
   ```

6. Start Traefik and check the stack:

   ```sh
   docker compose up -d traefik
   docker compose ps
   ```

Open `https://ai-hub.<your-tailnet-domain>` for OpenClaw and `https://ai-hub.<your-tailnet-domain>/control/` for the status panel. Both require the configured Basic Auth credentials. Traefik's own dashboard is disabled. Apply appropriate Tailscale ACLs as an additional network boundary.

The control panel refreshes container status every 15 seconds and shows running, stopped and total container counts. It is read-only; the socket proxy does not allow container creation or Docker writes.

The certificate is stored under `certs/` and mounted read-only into Traefik. Renew it before expiry with the same `tailscale cert` command, then restart Traefik with `docker compose restart traefik`.

## Docker API boundary

The socket proxy is on the isolated `docker-api` network, not the bot's `proxy-net`. Only the shared Tailscale/Traefik network namespace and the control panel join `docker-api`. It exposes selected container, event, network, ping, info and version reads; Docker `POST` requests are disabled, and volume and auth endpoints are disabled. OpenClaw can reach only the control panel's exact-match status GET endpoints, not Docker's inspect API or arbitrary API paths. The panel Nginx rejects non-GET requests. This matters because Docker inspect responses may include container environment variables. The socket's `:ro` mount alone would not block Docker API writes; `POST=0` is the write restriction.

OpenClaw is deliberately **not** given the Docker socket or direct proxy network access. Access to the Docker API can grant control over the host and sibling containers, so the bot should not receive that authority just to start temporary project services. Start additional project containers through an operator-controlled Compose stack or an isolated development VM.

## Data and secrets

The `ts-state`, `openclaw-data`, `workspace`, and `certs` directories are created alongside this Compose file and persist between restarts. Keep `.env`, `ts-state/`, `certs/`, and OpenClaw data out of source control; the auth key and TLS private key are secrets. The `.env` file is ignored by Git by default.

## Safe repository sharing

OpenClaw mounts only `openclaw-stack/workspace/` at `/workspace`. Do not bind the whole repository or add `.env`, `.git`, `node_modules`, Terraform state or secret directories into that folder. To give the bot an isolated working copy of the application, copy only project sources and manifests from the repository root:

```sh
mkdir -p openclaw-stack/workspace
tar \
  --exclude=.git \
  --exclude=.env \
  --exclude=.env.* \
  --exclude=node_modules \
  --exclude='**/node_modules' \
  --exclude='**/dist' \
  --exclude='.terraform' \
  --exclude='*.tfstate*' \
  -C .. -cf - packages docs README.md docker-compose.yml Dockerfile.backend Dockerfile.frontend | \
  tar -C openclaw-stack/workspace -xf -
```

This is a snapshot, not a live mount. Review it before updates, and copy only explicitly approved changes back to the repository. Never place API keys, Tailscale auth keys or certificates in `/workspace`. OpenClaw should not receive the Docker socket or Docker Socket Proxy.

For GitHub-backed development, clone the repository from the host into the mounted workspace using the host's authenticated GitHub CLI. The bot container receives no GitHub token:

```sh
cd /path/to/this/repository
gh auth status
gh repo clone tahaar/-Nordic-Analytics-Neural-Operations- openclaw-stack/workspace/repo
```

The repository inside `/workspace/repo` is a separate Git clone, not the main checkout. Because `/workspace` is a host bind mount, its host path is `openclaw-stack/workspace/repo`; edits are reflected there immediately. The bot can edit code and make local commits, but it has no GitHub credentials and cannot push branches or create PRs. Review changes and copy approved changes to a trusted checkout before publishing them. Docker socket access remains disabled: the bot cannot start or stop host containers.

To run the reviewed clone's application on the host, use a separate secrets file outside the mounted workspace (never put `.env` in `openclaw-stack/workspace/repo`). Review the bot's diff, especially Compose files and Dockerfiles, before running:

```sh
install -d -m 700 "$HOME/.config/nordic-analytics"
install -m 600 /path/to/your/secure/app.env "$HOME/.config/nordic-analytics/app.env"
cd openclaw-stack/workspace/repo
docker compose --env-file "$HOME/.config/nordic-analytics/app.env" up --build -d
```

This runs app containers using the host Docker daemon, but only because the human operator runs the command. Do not run unreviewed bot changes on a workstation; use a disposable development VM if you want the bot to iterate on running containers autonomously. Never add the host Docker socket to OpenClaw.

To stop the stack without deleting persistent data:

```sh
docker compose down
```

Back up state and OpenClaw data before upgrades. Review image versions before updating; `latest` may change without notice.
