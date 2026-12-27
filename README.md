# Nordic Analytics Neural Operations

Betting domain application with full-stack TypeScript, Azure Container Apps, and security guardrails.

## Table of Contents

- [Overview](#overview)
- [Architecture](#architecture)
- [Development](#development)
  - [Frontend](#frontend)
  - [Backend](#backend)
  - [Local Docker setup](#local-docker-setup)
  - [Shared Types](#shared-types)
- [DevOps & CI/CD](#devops--cicd)
- [Infrastructure](#infrastructure)
- [Security](#security)
- [Documentation](#documentation)
- [Team & Roles](#team--roles)

## Overview

This monorepo contains a betting domain application built with:
- **Frontend**: React + Material UI + MSAL for Entra ID MFA login
- **Backend**: Node.js + Express + TypeScript + Zod validation
- **Infra**: Azure Container Apps + Terraform + Azure Storage backend
- **Security**: Kill-switch, cost guardrails, monitoring alerts

## Architecture

- [Architecture Overview](docs/architecture.md)
- [Security Review and Architecture Diagram](docs/security.md)
- [API Documentation](docs/api.md)
- [Infrastructure Details](docs/infra.md)

## Development

### Frontend
- React with TypeScript
- Material UI components
- MSAL React for authentication
- Custom hooks for bets and odds

### Backend
- Express.js with TypeScript
- Zod schema validation
- Dependency injection
- JWT token validation
- Cache persistence with TTL pruning and admin memory metrics

### Local Docker setup

Run the frontend, backend, and PostgreSQL in separate containers:

1. Copy `env.example` to `.env`.
2. Create a Google OAuth **Web application** client in Google Cloud Console and add `http://localhost:8080` as an authorized JavaScript origin.
3. Set `GOOGLE_CLIENT_ID` and add your account to `GOOGLE_ALLOWED_EMAILS`. Add it to `GOOGLE_ADMIN_EMAILS` if it should have the Admin role.
4. Start the stack with `docker compose up --build`, then open `http://localhost:8080`.
5. Stop it with `docker compose down`; persisted database and backend cache volumes are kept. Use `docker compose down -v` only when intentionally deleting local data.

By default this application stack binds the frontend only to `127.0.0.1`; PostgreSQL is not published to the host network. Start it with `docker compose up --build -d` and open `http://127.0.0.1:8080`. Demo analytics data is not seeded automatically: an Admin can seed or clear it from the **Admin Memory** tab.

To run the application from the bot's Git clone, first review the branch and Compose/Dockerfile changes. Keep application credentials outside the clone (for example `$HOME/.config/nordic-analytics/app.env`, mode `600`), then from `openclaw-stack/workspace/repo` on the host run:

```sh
docker compose --env-file "$HOME/.config/nordic-analytics/app.env" up --build -d
```

This command runs containers through the host Docker daemon as the human operator. The bot itself has no Docker daemon/socket and cannot run this command on the host. Do not mount the main repository root or its `.env` into OpenClaw; the separate clone under the ignored `openclaw-stack/workspace/` is writable by the bot.

Open the **Team Analytics** tab to browse team profiles and the latest 10 matches. An Admin can explicitly seed demo data from the **Admin Memory** panel. Select All, Home or Away to calculate form, goals, average xG, possession and shots on target. Profile updates are stored separately in `team_custom_profiles` and are not overwritten by external match ingestion.

Google enforces MFA according to the user's Google Account or Workspace security policy; configure 2-Step Verification there. The application rejects unverified Google email addresses and accounts outside `GOOGLE_ALLOWED_EMAILS`.

To keep Entra ID, set `AUTH_PROVIDER=entra` and provide `AZURE_TENANT_ID` and `AZURE_CLIENT_ID` in `.env`, then rebuild the frontend. The backend uses PostgreSQL for analytics profiles, players and match history; its scraper cache persists separately to the `backend-cache` volume. Provider API ingestion is not implemented yet, so switching the admin data-mode setting does not fetch live API data.

### Shared Types
- TypeScript interfaces for betting domain
- Zod schemas for validation

## DevOps & CI/CD

- **Infra Pipeline**: Terraform init/plan/apply on infra changes
- **App Pipeline**: Docker build/push + Container App update on code changes
- **Manual Security**: Security infra run manually for safety

### Deploy Overview
Current intended deployment model:
1. Create and configure the security layer first.
2. Create the GitHub Azure deployment identity and configure OIDC.
3. Use PIM for time-limited privileged manual actions.
4. Run `security-infra/` manually with Terraform.
5. Run the infra baseline manually from GitHub Actions.
6. Push application changes to `production` to trigger build and deployment.
7. Read the frontend Container App ingress FQDN from Azure and open it in browser.

Branch roles:
- `main` = work branch
- `production` = deployment branch

Important distinctions:
- `security-infra/` is manual by design.
- `.github/workflows/infra-terraform.yml` is manually triggered.
- `.github/workflows/app-containers.yml` deploys the app automatically from `production` pushes.

Full step-by-step runbook:
- [Infrastructure Details](docs/infra.md)
- [Security Infra](security-infra/README.md)

Workflows:
- [.github/workflows/infra-terraform.yml](.github/workflows/infra-terraform.yml)
- [.github/workflows/app-containers.yml](.github/workflows/app-containers.yml)
- [.github/workflows/frontend-quality.yml](.github/workflows/frontend-quality.yml)
- [.github/workflows/backend-quality.yml](.github/workflows/backend-quality.yml)

Trigger policy:
- Infra workflow runs manually only (`workflow_dispatch`) and supports both `apply` and `destroy`.
- App and quality workflows run automatically only on `production` branch.

Branch note:
- Repository default branch may be `main`, but the current deployment workflows are configured against `production`.
- If your actual release flow uses `main`, update the workflow branch filters before relying on automatic deployment.

## Infrastructure

- Azure Container Apps for hosting
- Azure Container Registry for images
- Terraform modules for infra provisioning
- Azure Storage for Terraform state
- Separate Tailscale/Traefik/OpenClaw stack: [openclaw-stack/README.md](openclaw-stack/README.md)
- Step-by-step setup checklist: [Infrastructure Details](docs/infra.md)
- Start from the security layer first: [Security Infra](security-infra/README.md)

## Security

- Entra ID MFA login
- Kill-switch for emergency shutdown
- Cost budgets and alerts
- Subscription-level locks

Security docs:
- [Kill Switch](security-infra/docs/kill-switch.md)
- [Cost Controls](security-infra/docs/cost-guardrails.md)
- [Security Infra](security-infra/README.md)
- [Infrastructure Runbook](docs/infra.md)

## Documentation

### Development Guides
- [Patterns and Principles](security-infra/ai-notes/patterns-and-principles.md)

### Prompts
- [Architect](prompts/arkkitehti.md)
- [Organizer](prompts/organisaattori.md)
- [Fullstack Backend](prompts/fullstack-backend.md)
- [Fullstack Frontend](prompts/fullstack-frontend.md)
- [Test Manager](prompts/testipaallikko.md)
- [Cost Controller](prompts/kustannusvahti.md)
- [Role Master](prompts/roolimestari.md)
- [Gemini Backlog Bot](prompts/gemini-backlog.md)
- [Claude Implementation](prompts/claude-impl.md)

### Operations
- [Operations Guide](docs/operations.md)

### Technical Docs
- [Architecture](docs/architecture.md)
- [API](docs/api.md)
- [Infrastructure](docs/infra.md)

## Team & Roles

- [Team Roles](docs/team-roles.md)

## Getting Started

1. Clone the repo
2. Create the security subscription / security control layer first
3. Create Azure runtime resources and GitHub OIDC/secrets
4. Run infra workflow manually where applicable
5. Develop features and push to trigger deployments

For Azure bootstrap and deployment:
- [Infrastructure Details](docs/infra.md)
- [Security Infra](security-infra/README.md)

## Project Structure

```
.
├── packages/
│   ├── shared-types/
│   ├── backend/
│   └── frontend/
├── infra/
├── security-infra/
├── docs/
├── prompts/
├── bots/
└── .github/workflows/
```  
