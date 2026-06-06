# V-Baby

App that lets you make digital offspring from characters in a virtual world.

## Features

- **Create characters** with custom traits (e.g. brave, fire, curious)
- **Breed two adult characters** to produce a baby with inherited traits from both parents
- **24-hour growth timer** — babies grow into adults over 24 hours
- **Mutual agreement** — growth can be paused/resumed only if both parents agree
- **Persistent state** — SQLite database survives application restarts

## Quick Start

```bash
docker compose up -d
```

Open [http://localhost:3000](http://localhost:3000).

## Configuration

| Env var | Default | Description |
|---------|---------|-------------|
| `GROWTH_MS` | `86400000` (24h) | Growth duration in milliseconds |
| `PORT` | `3000` | Server port |

Override via `docker-compose.yml` or shell:

```bash
GROWTH_MS=60000 docker compose up -d   # 1-minute growth for testing
```

## Architecture

```
server.js          — Express backend (API + static files)
public/            — Vanilla JS/HTML/CSS frontend
data/v-baby.db     — SQLite database (Docker volume)
```

## API

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/characters` | List all characters |
| POST | `/api/characters` | Create character `{ name, traits[] }` |
| POST | `/api/breed` | Breed `{ parent1_id, parent2_id, name }` |
| POST | `/api/characters/:id/pause` | Request pause `{ parent_id }` |
| POST | `/api/characters/:id/resume` | Request resume `{ parent_id }` |
| GET | `/api/characters/:id/requests` | Pending growth requests |

## Local Development

```bash
npm install
node server.js
```
