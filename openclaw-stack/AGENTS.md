# OpenClaw workspace instructions

Work only inside `/workspace/repo` unless the operator explicitly asks for another isolated directory.

## Repository source

Work only in the repository clone under `/workspace/repo`. Do not infer repository ownership or push to forks.

The bot has no GitHub credential and must not request or store one. It may edit files and create local branches/commits, but must not attempt remote pushes or create PRs. The operator reviews changes and publishes them from a trusted host checkout.

## Security boundaries

- Never read or copy `.env`, certificates, private keys, Terraform state or authentication state.
- Never copy host paths, `/proc`, `/sys`, Docker socket files or root filesystem paths into the workspace.
- Never expose API keys in frontend code, HTML, tests or screenshots.
- Docker socket access is not available. Do not inspect or modify `/var/run/docker.sock`.
- Container creation, stop and deletion are not allowed through the control panel or socket proxy.
- Ask for operator approval before commands that modify remote GitHub resources.

## Validation

Before proposing changes, run the smallest relevant checks:

```sh
cd /workspace/repo/packages/backend && npm run typecheck && npm test
cd /workspace/repo/packages/frontend && npm run build && npm test && npm run lint
```

Do not start production services or deploy infrastructure unless the operator explicitly requests and approves that action.
