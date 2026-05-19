# AI Dev Pipeline v3 — Semantic Memory Edition
### Windows Local Deployment Guide

---

## What Is This?

A fully local, Windows-native web application that generates complete, production-ready codebases through a **13-stage AI pipeline** with **semantic memory**. Every stage builds on the last using intelligent vector retrieval — not naive text truncation.

**New in v3:**
- **Semantic Memory** — vector embeddings index every stage output, generated file, and error
- **Intelligent Context Retrieval** — stages retrieve only the most relevant prior artifacts (not everything)
- **TF-IDF Fallback** — works without an embedding API; uses local keyword-based similarity
- **Memory Tab** — inspect and search the semantic memory for each run
- **Analytics Dashboard** — see exactly what context was retrieved and how many tokens were saved
- **Smart Summarization** — compresses older outputs so later stages have better context
- **Per-run Chat** — AI assistant with full memory-aware context for each project

---

## Quick Start

### Prerequisites

| Requirement | Download |
|---|---|
| Node.js 18 LTS or newer | https://nodejs.org |
| PostgreSQL 14 or newer | https://www.postgresql.org/download/windows/ |

**Optional (for full semantic memory):**
- pgvector extension (auto-detected; falls back gracefully if unavailable)
- OpenAI API key (for real embeddings vs TF-IDF fallback)

---

### Step 1 — Create a PostgreSQL database

Open pgAdmin or psql and run:

```sql
CREATE DATABASE ai_pipeline;
-- Optional but recommended:
CREATE EXTENSION IF NOT EXISTS vector;
```

---

### Step 2 — Run setup

Double-click **`setup.bat`**

This will:
1. Check Node.js and npm
2. Check PostgreSQL
3. Copy `.env.example` → `.env` and open it in Notepad
4. Install production dependencies

Edit `.env` and set at minimum:
```
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5432/ai_pipeline
OPENAI_API_KEY=sk-your-key-here
```

---

### Step 3 — Start the app

Double-click **`start.bat`**

Open your browser to: **http://localhost:3000**

---

### Step 4 — Stop the app

Double-click **`stop.bat`** or press `Ctrl+C` in the server window.

---

## Supported AI Providers

| Provider | Base URL | Notes |
|---|---|---|
| OpenAI | `https://api.openai.com/v1` | Default |
| Groq | `https://api.groq.com/openai/v1` | Fast inference |
| OpenRouter | `https://openrouter.ai/api/v1` | Multi-model |
| Ollama (local) | `http://localhost:11434/v1` | No API key needed |
| Azure OpenAI | `https://RESOURCE.openai.azure.com/openai/deployments/DEPLOY` | Enterprise |

Change the provider in **Settings** inside the app, or edit `.env`.

---

## The 13 Pipeline Stages

| # | Stage | What It Does |
|---|---|---|
| 1 | **Planner** | Architecture, tech stack, module structure |
| 2 | **DB Designer** | PostgreSQL schema, Drizzle ORM types, migrations |
| 3 | **Coder** | Express API routes, services, business logic |
| 4 | **Reviewer** | Code review: bugs, security, type safety |
| 5 | **Refiner** | Applies all reviewer findings |
| 6 | **Security** | Auth gaps, injection vulnerabilities, secrets exposure |
| 7 | **Performance** | N+1 queries, caching, async optimisations |
| 8 | **Tester** | Jest unit + integration tests for all endpoints |
| 9 | **API Designer** | OpenAPI 3.1 specification |
| 10 | **Scaffolder** | package.json, tsconfig, ESLint, .gitignore |
| 11 | **Frontend** | React + Tailwind UI for all API endpoints |
| 12 | **Documenter** | README, ADRs, architecture docs |
| 13 | **DevOps** | Dockerfile, GitHub Actions, Windows scripts |

---

## Semantic Memory System

### How It Works

Instead of naively concatenating all prior stage outputs (which causes truncation):

1. **Every stage output and generated file is chunked and embedded** (using OpenAI or TF-IDF fallback)
2. **Before each stage runs**, it semantically searches the memory for the most relevant artifacts
3. **A token-budget-aware selection** picks the best chunks that fit within the context window
4. **The retrieved context is injected** into the prompt using a structured memory block

### Memory Tab

In each run, click the **Memory** tab to:
- Browse all indexed artifacts
- Semantic search (e.g. "auth routes", "database schema")
- See relevance scores
- Inspect what was retrieved for each stage

### Analytics Tab

See per-stage statistics:
- How many artifacts were retrieved
- Prompt tokens used
- Chunks saved vs naive approach
- Retrieval latency

### Embedding Fallback

If no embedding API is configured, the system uses **TF-IDF** — a local keyword-based similarity algorithm. This works without any API key and zero cost, but with lower semantic accuracy. For best results, configure an embedding model.

---

## Export

From any run, click **Download ZIP** to get:
- All generated source files (preserving folder structure)
- `AI-PIPELINE-REPORT.md` — full stage-by-stage output log

---

## Troubleshooting

| Problem | Solution |
|---|---|
| "DATABASE_URL is not set" | Edit `.env` and set the connection string |
| "dist\index.mjs not found" | The build is missing. Re-download the release ZIP |
| DB connection refused | Start PostgreSQL service: `services.msc` → PostgreSQL |
| API key error | Check Settings page; ensure key is correct for your provider |
| Port 3000 in use | Set `PORT=3001` (or any free port) in `.env` |
| Embeddings failing | Normal — falls back to TF-IDF automatically |
| Stage runs but output is empty | AI provider quota exceeded or API key invalid |

---

## Architecture Notes

- **Local only** — all data stays on your machine in PostgreSQL
- **No cloud services** beyond your AI provider API calls
- **Single process** — Express serves both API and React frontend from `dist/`
- **pgvector** is optional — cosine similarity is computed in-process as fallback
- **Windows-first** — all scripts are .bat files; no WSL, Docker, or admin rights needed
