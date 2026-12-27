# Security review and operating boundaries

## Current review

The security review found one high-severity network isolation issue in the first OpenClaw Compose draft. The bot shared a Docker API proxy network; Docker read endpoints can include inspect data such as container environment variables. The configuration has been changed so OpenClaw no longer joins that network.

| Severity | Finding | Current status |
|---|---|---|
| High | OpenClaw could reach Docker Socket Proxy and read container inspect/environment data. | Fixed: Socket Proxy is on `docker-api`; OpenClaw is not attached. The control panel exposes only exact-match container-list, network-list and info GET routes, rejects other methods, and does not proxy arbitrary API paths. |
| Medium | A GitHub write token in the bot would be readable/exfiltratable by bot code. | Fixed by not passing any GitHub credential to OpenClaw; clone through host `gh`, review and publish from a trusted checkout. |
| Medium | The bot and control panel previously relied only on tailnet reachability. | Fixed with required Traefik Basic Auth (bcrypt) plus Tailscale ACLs. Traefik dashboard is disabled. |
| Low | Mutable container tags can change the software running after rebuild. | Pin reviewed versions/digests before production use. |
| Low | OpenClaw container runs with its image defaults and a writable root filesystem. | Workspace and OpenClaw state are the only writable host mounts; no Docker socket or host root path is mounted. Consider rootfs hardening only after validating the bot image's write paths. |

This is a repository-configuration review, not a penetration test or a guarantee of application/image security. Container images and the internal authentication behavior of the OpenClaw image must be reviewed separately.

## Exposure checks

- The OpenClaw Compose file declares no host `ports`.
- The root application Compose publishes the frontend on `127.0.0.1` and does not publish backend/PostgreSQL ports.
- The bot has no `/var/run/docker.sock` mount, no `docker-api` network, no API provider keys, and no GitHub token.
- Tailscale receives `NET_ADMIN` and `/dev/net/tun` for tunnel operation; the bot does not receive additional capabilities.
- `:ro` on the Docker socket is not itself an API read-only control. `POST=0` blocks API write verbs; network isolation prevents the bot from using the remaining read endpoints directly.

See the [security architecture diagram](security-architecture.svg) and [full architecture notes](architecture.md).

## Safe operating checklist

1. Do not start the tailnet stack until `.env` has a real, scoped `TS_AUTHKEY` and Tailnet ACLs are configured.
2. Clone GitHub repositories with the host's authenticated CLI into the bot's isolated workspace; do not pass GitHub credentials into the bot container.
3. Keep the bot on `proxy-net` only. Do not attach it to `docker-api`, add a Docker socket mount, or set Docker Socket Proxy `POST=1`.
4. Do not put application API keys in the OpenClaw Compose environment. App provider keys belong in the root app `.env` and are passed only to the backend.
5. Treat files and commands produced by the bot as untrusted. Run app builds/tests on the host only after reviewing changes, or use a disposable development VM.
6. Require human review before merging pull requests or deploying.
