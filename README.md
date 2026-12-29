# BrandCore Platform

BrandCore is an enterprise-grade AI-powered brand intelligence, creative campaigning, and asset management platform. It synthesizes structured data from parsed text and vision signals into unified brand positioning matrices, generates multi-agent creative campaigns, enforces strict cost control and caching boundaries, and provides high-performance asset streaming and full observability.

---

## Technical Stack & Architecture

- **Backend Framework**: Node.js, Express, TypeScript
- **Database & Storage**: PostgreSQL on Supabase with pgvector (Relational Metadata, GIN Indexing & Vector Search), Cloudinary / Local Filesystem (Asset Storage)
- **AI & Agent Orchestration**: Groq API (open-weight models) for copy/QA/chat, Gemini API for image brand checks, FLUX.2 on Cloudflare Workers AI for images, our own bge-m3 vectoriser for website Q&A search, Zod Schema Validation, LangGraph Multi-Agent Parallel Workflow
- **Queueing & Async Jobs**: BullMQ, Redis (`ioredis`), Event-driven Lifecycle Monitoring
- **Caching & Cost Control**: Dual-layer Cache (Exact Redis + Cosine Semantic Similarity Vector Engine $\ge 0.85$), Hard Tier Quota Enforcement Middleware (`free`, `pro`, `enterprise`)
- **Frontend Architecture**: React (v18), React Router (v6), Tailwind CSS, Vite, Glassmorphism UI
- **Observability & Telemetry**: OpenTelemetry (Node & Web SDKs), Prometheus Metrics Exporter (`/metrics`), Grafana Dashboard Endpoint (`/api/observability/dashboard`)
- **Hosting**: Vercel (frontend & API), AWS Lambda (vectoriser, website crawler, image worker) - see [Deployment](#deployment)
- **Testing & Tooling**: Jest (Dual-Project Split Environment: `backend` node runner + `frontend` jsdom runner)

---

## Workspace Directory Structure

```
├── src/
│   ├── app.ts                        # Express application bootstrap & route registration
│   ├── server.ts                     # Main Express server entrypoint
│   ├── instrumentation.ts            # OpenTelemetry SDK bootstrap
│   ├── worker.ts                     # Image worker (AWS Lambda handler, or local polling)
│   ├── controllers/                  # Express REST controllers
│   │   ├── auth.controller.ts        # Authentication & Refresh Token handlers
│   │   ├── dna.controller.ts         # Brand DNA scanner handlers
│   │   ├── creative.controller.ts   # Creative Generation handlers
│   │   ├── cache.controller.ts      # Cache check & Usage stats handlers
│   │   ├── asset.controller.ts      # Gallery retrieval & streaming download handlers
│   │   └── observability.controller.ts # Prometheus & Grafana dashboard metrics handlers
│   ├── db/                           # Database client pool, scripts & schema definitions
│   │   ├── index.ts                  # PostgreSQL pool and cleanup helper
│   │   ├── migrate.ts                # `npm run migrate`
│   │   └── migrations/               # Numbered SQL files, each applied once
│   ├── middleware/                   # Express middleware
│   │   └── quota.middleware.ts       # Hard programmatic usage tier ceiling middleware
│   ├── services/                     # Business services
│   │   ├── auth.service.ts           # Argon2id hashing & JWT token issuing
│   │   ├── dna.service.ts            # Crawl subprocess runner & parser integration
│   │   ├── intelligence.service.ts   # Groq single-call synthesis & Zod validation
│   │   ├── creative.service.ts       # LangGraph multi-agent parallel execution workflow
│   │   ├── cache.service.ts          # Exact & Cosine vector similarity semantic cache
│   │   ├── quota.service.ts          # Tier limit tracking & billing recording
│   │   ├── embedding.service.ts      # Client for the vectoriser service
│   │   ├── knowledgeBase.service.ts  # Website Q&A indexing & search (pgvector, keyword fallback)
│   │   ├── generationJob.service.ts  # Image job records & starting the worker
│   │   ├── image.service.ts          # Cloudflare image generation
│   │   ├── asset.service.ts          # Multi-attribute GIN filtering & file streaming
│   │   ├── metrics.service.ts        # Prometheus metrics registry & Grafana dashboard
│   │   ├── queue.service.ts          # BullMQ lifecycle hooks & W3C trace context propagation
│   │   └── crawl_agent.py            # Python Crawl4AI + Pillow color analysis script
│   └── frontend/                     # Single-Page React App
│       ├── main.tsx                  # Client entrypoint & OpenTelemetry WebTracer
│       ├── App.tsx                   # React root router
│       ├── context/                  # Workspace state providers (ProjectContext)
│       └── components/               # UI components (DashboardShell framework)
├── api/                              # Vercel serverless entrypoint
├── vectorizer/                       # Text-to-vector service (Python, bge-m3)
├── crawler/                          # Website crawler service (Python, Crawl4AI)
├── worker/                           # Image worker Dockerfile & settings script
├── tests/                            # Comprehensive integration & unit tests
│   ├── auth.test.ts                  # Auth module unit tests
│   ├── integration.test.ts           # End-to-end API integration tests
│   ├── dna.test.ts                   # Crawler & Vision parser integration tests
│   ├── intelligence.test.ts          # Brand Intelligence synthesis tests
│   ├── creative.test.ts              # LangGraph multi-agent pipeline tests
│   ├── cache.test.ts                 # Caching & Cost Control tests
│   ├── assets.test.ts                # Asset library & file streaming tests
│   ├── observability.test.ts         # Telemetry, BullMQ hooks, and SLA tests
│   └── frontend/                     # React component & layout unit tests
├── jest.config.js                    # Dual-project Jest configuration
├── package.json                      # Monolithic scripts & dependencies
└── README.md                         # Master BrandCore documentation
```

---

## Installation & Setup

1. **Install Node.js & Python Dependencies**:
   ```bash
   npm install
   python3 -m venv .venv   # Python 3.11 or newer
   .venv/bin/pip install -r requirements.txt
   .venv/bin/python -m playwright install chromium
   ```

2. **Configure Environment Variables**:
   Copy `.env.example` to `.env` in the project root; it explains every setting. The essentials:
   ```env
   PORT=3000
   NODE_ENV=development
   DATABASE_URL=postgresql://postgres:postgres@localhost:5432/brandcore_auth
   DATABASE_URL_TEST=postgresql://postgres:postgres@localhost:5432/brandcore_auth_test
   JWT_ACCESS_SECRET=super_secret_access_key
   JWT_REFRESH_SECRET=super_secret_refresh_key
   JWT_ACCESS_EXPIRES_IN=15m
   JWT_REFRESH_EXPIRES_IN=7d
   ARGON2_MEMORY_COST=65536
   ARGON2_TIME_COST=3
   ARGON2_PARALLELISM=4
   GROQ_API_KEY=your_groq_api_key
   GEMINI_API_KEY=your_optional_gemini_api_key
   ```
   Postgres must include the `vector` extension. To start one with Docker, with both databases:
   ```bash
   docker run -d --name brandcore-db -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=brandcore_auth -p 5432:5432 pgvector/pgvector:pg16
   docker exec brandcore-db createdb -U postgres brandcore_auth_test   # a few seconds later
   ```
   The tables are created when the server first starts. Always point `DATABASE_URL_TEST` at a separate local database, never the live one.

   Google sign-in needs your site's address under **Authorized JavaScript origins**, and the same address with `/login` added under **Authorized redirect URIs** (used when a browser blocks the popup).

---

## Execution Commands

### Development Server
- **Run Express Backend Server**:
  ```bash
  npm run dev
  ```
- **Run Vite Frontend Client**:
  ```bash
  npm run dev:client
  ```
- **Run Both Simultaneously**:
  ```bash
  npm run dev:all
  ```
- **Run the Image Worker** (in a second terminal, needed to generate images):
  ```bash
  npm run worker
  ```

The API runs on http://localhost:3000 and the website on http://localhost:5173.

### Production Build & Run
```bash
npm run build
npm run build:client
npm run start
```

### Run Test Suites
- **Run Complete Test Suite**:
  ```bash
  npm run test
  ```
- **Run Standalone Integration Benchmark Tests**:
  ```bash
  npx jest tests/observability.test.ts --runInBand --detectOpenHandles --forceExit
  npx jest tests/assets.test.ts --runInBand --detectOpenHandles --forceExit
  npx jest tests/cache.test.ts --runInBand --detectOpenHandles --forceExit
  npx jest tests/creative.test.ts --runInBand --detectOpenHandles --forceExit
  ```

---

## Deployment

| Part | Runs on | Updated by |
| :--- | :--- | :--- |
| Frontend & API | Vercel | Pushing to `main`; waits for GitHub's checks once set up (below) |
| `vectorizer/` - turns text into vectors for website Q&A | AWS Lambda | Manually |
| `crawler/` - reads websites during a scan | AWS Lambda | GitHub Actions, once set up (below) |
| `worker/` + `src/worker.ts` - generates images in the background | AWS Lambda | GitHub Actions, once set up (below) |

Each Lambda function has a URL protected by a bearer token. Set these in Vercel:

| Service | Address | Token |
| :--- | :--- | :--- |
| Vectoriser | `VECTORIZER_URL` | `VECTORIZER_TOKEN` |
| Crawler | `CRAWLER_SERVICE_URL` | `CRAWLER_SERVICE_TOKEN` |
| Image worker | `IMAGE_WORKER_URL` | `IMAGE_WORKER_TOKEN` |

- **Releasing from GitHub**: on `main`, once the tests pass, GitHub Actions applies database migrations, then updates the worker and crawler if their code changed. A version that doesn't start is replaced with the previous one. One-time setup:
  1. **Database**: add the live `DATABASE_URL` as a repository secret named `PRODUCTION_DATABASE_URL`.
  2. **AWS**: in CloudFormation (us-east-1), create a stack from `.github/aws-deploy-role.yml`, then save its `RoleArn` output as a repository variable named `AWS_DEPLOY_ROLE_ARN`. No AWS key is stored.
  3. **Vercel**: under Settings > Build and Deployment > Deployment Checks, add the GitHub check `ready-to-release`.
- **Releasing by hand**: `bash scripts/deploy-lambda.sh worker` (or `crawler`), after committing. For the vectoriser, run `vectorizer/get_model.sh` once, build its image (the command is in its Dockerfile), push it to Amazon ECR, then run `aws lambda update-function-code`.
- **Image worker keys**: `bash worker/push-env.sh` copies the settings it needs from `.env`.
- **Crawler**: on Lambda, set `CRAWLER_BROWSER_ARGS="--single-process --no-zygote"`.
- **Database changes**: add a new numbered file to `src/db/migrations`, such as `0002_add_something.sql`, and never edit one that has been applied. `npm run dev`, `npm run start` and `npm run worker` apply new files when they start. Vercel doesn't, so the live database gets them from GitHub Actions (set up above) or from `npm run migrate` with its `DATABASE_URL`. The old version of the app keeps running until the release finishes, so add columns or tables first and remove old ones in a later release.
- **Images**: require `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`. Free for about 95 square images a day, shared by all users; after that, image generation fails with a clear message until the next day.

---

## API Documentation

All requests and responses are JSON. Every `/api` route except the sign-up and sign-in ones needs an `Authorization: Bearer <accessToken>` header. Access tokens last 15 minutes; use the refresh token to get a new pair.

The full OpenAPI 3.1 document is at `GET /api/openapi.json`. It is generated from the same Zod schemas that check each request (`src/openapi.ts`). The main routes:

| Method & path | What it does |
| :--- | :--- |
| `POST /api/auth/register`, `/login`, `/google` | Create an account or sign in; returns both tokens |
| `POST /api/auth/refresh`, `/logout` | Swap a refresh token for a new pair, or revoke it |
| `POST /api/auth/forgot-password`, `/reset-password` | Reset a password by email |
| `POST /api/dna/scan` | Scan a website and build its brand profile |
| `GET`, `PATCH /api/dna/:id` | Read or edit a brand profile |
| `POST /api/dna/:id/chat` | Ask a question about the scanned website |
| `GET /api/projects`, `DELETE /api/projects/:id` | List or delete your brands |
| `POST /api/creative/generate`, `GET /api/creative/ideas` | Campaign copy, and campaign ideas |
| `POST /api/photoshoot/image`, `/post`, `/carousel` | Start an image job; returns a `jobId` |
| `GET /api/jobs/:id` | Check an image job |
| `GET`, `POST /api/assets`, `GET`, `PUT /api/assets/:id` | List, save, read or replace images |
| `GET /api/assets/:id/download` | Download an image |
| `GET /api/assets/:id/versions`, `POST .../versions/:versionId/restore` | List an image's earlier versions, or bring one back |
| `GET /api/usage/stats` | Your plan and usage |
| `POST /api/usage/tier`, `/reset` | Change a user's plan or reset their usage (admins only) |
| `GET /health`, `/metrics` | Health check and Prometheus metrics (no sign-in) |

### Sample requests

Run these in order against a local server. They use [`jq`](https://jqlang.org) to pick values out of the responses. The responses shown are real, shortened with `...`.

```bash
API=http://localhost:3000

# 1. Create an account and keep its access token
TOKEN=$(curl -s $API/api/auth/register -H 'Content-Type: application/json' \
  -d '{"email":"reader@example.com","password":"choose-a-password"}' | jq -r .accessToken)

# 2. Scan a website (about 30 seconds)
DNA=$(curl -s $API/api/dna/scan -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"url":"https://example.com"}' | jq -r .id)

# 3. Ask about it
curl -s $API/api/dna/$DNA/chat -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"question":"What is this site for?"}'
```
```json
{
  "answer": "The site hosts a placeholder domain used as a safe, permission‑free sandbox for documentation and testing. ...",
  "grounded": true,
  "sources": [{ "type": "website_page", "snippet": "This domain is for use in documentation examples without needing permission. ..." }]
}
```

Images take longer than a request should, so they run as background jobs (this needs `npm run worker`):

```bash
# 4. Start an image job: answers 202 straight away
JOB=$(curl -s $API/api/photoshoot/image -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d "{\"brandDnaId\":\"$DNA\",\"scenePrompt\":\"a desk with a laptop by a window\",\"style\":\"Studio\",\"aspect\":\"square\"}" | jq -r .jobId)

# 5. Check it until the status is "completed" or "failed"
curl -s $API/api/jobs/$JOB -H "Authorization: Bearer $TOKEN"
```
```json
{
  "success": true,
  "jobId": "4633b5fe-97f9-48b0-a4c0-88c0111f6adb",
  "status": "completed",
  "result": { "asset": { "id": "fb6bd1b4-...", "type": "image", "mimeType": "image/jpeg", "fileSize": 136810, "...": "..." } },
  "error": null
}
```

Errors use the matching HTTP status and an `error` message:

| Status | When | Example |
| :--- | :--- | :--- |
| 400 | A field is missing | `{"error": "Missing brandDnaId or scenePrompt parameter"}` |
| 401 | Not signed in, or wrong details | `{"error": "Invalid email or password"}` |
| 429 | Too many requests, or the plan's limit is used up | `{"error": "Usage tier ceiling limit exceeded", ...}` |

---

## Module Specifications & Architecture

### 1. Auth & User Management
- **Security**: Hashes passwords using Argon2id ($m=64\text{MB}, t=3, p=4$) and manages JWT Access (15m) & Refresh (7d) token pairs.
- **Tables**: `users`, `refresh_tokens`.

### 2. Workspace & Dashboard Shell
- **Frontend**: Glassmorphism dashboard frame with active workspace state provider (`ProjectContext`) and 60 FPS responsive layout.

### 3. Crawler & Parser / Vision Analysis
- **Engine**: Python Crawl4AI (the crawler service in production, a local subprocess otherwise) parsing DOM text hierarchies and Pillow (PIL) + NumPy extracting color palettes and logos.

### 4. Brand Intelligence (Brand DNA)
- **Synthesis**: Single optimized Groq API call (open-weight models, with fallbacks) with local heuristics fallback.
- **Validation**: Enforces 100% Zod schema validation (`BrandDnaSchema`).

### 5. Creative Generation Pipeline
- **Orchestration**: Concurrent LangGraph nodes (`runCopywriterNode` and `runArtDirectorNode`) mediated by bounded QA retry loop (`runQaCheckerNode`, max retries = 3) and `runBestOfNFallbackNode`.
- **Tables**: `campaigns`.

### 6. Caching & Cost Control
- **Dual-Layer Cache**: Exact match caching + Cosine similarity semantic vector matching ($\ge 0.85$ threshold for semantic hits, 0% false positives for $< 0.85$).
- **Quota Middleware**: Programmatic tier ceilings (`free` \$1.00, `pro` \$50.00, `enterprise` \$500.00) enforcing HTTP 429 rate limits.
- **Tables**: `usage_logs`.

### 7. Asset Library & History
- **Database Indexing**: PostgreSQL `assets` table with GIN array indexing on `tags` (`idx_assets_tags`) enabling sub-300ms multi-attribute searches.
- **Streaming Delivery**: Node.js streaming read pipelines setting `Content-Type`, `Content-Length`, and `Content-Disposition`.
- **Tables**: `assets`.

### 8. Observability & Telemetry Engine
- **Tracing & Propagation**: 100% OpenTelemetry span coverage on all agent nodes, BullMQ lifecycle event hooks (`completed`, `failed`, `stalled`), and W3C trace context header propagation.
- **Endpoints**: `/metrics` (Prometheus text format), `/api/observability/dashboard` (Grafana dashboard metrics), `/api/observability/test-failure` (Fault injection testing).

---

## Core Database Tables

A simplified overview. `src/db/migrations` has the full, current schema, including `projects`, `generation_jobs` and `knowledge_chunks`.

```sql
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    first_name VARCHAR(100),
    last_name VARCHAR(100),
    tier VARCHAR(50) DEFAULT 'free',
    monthly_cost_limit NUMERIC(10, 2) DEFAULT 1.00,
    monthly_token_limit INTEGER DEFAULT 10000,
    current_cost_usd NUMERIC(10, 6) DEFAULT 0.000000,
    current_tokens_used INTEGER DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    token_hash VARCHAR(255) NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS crawl_results (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    domain VARCHAR(255) NOT NULL,
    url TEXT NOT NULL,
    title TEXT,
    meta_description TEXT,
    markdown_content TEXT,
    logo_url TEXT,
    colors TEXT[],
    font_pairings TEXT,
    tone VARCHAR(100),
    dom_hierarchy JSONB,
    tagline TEXT,
    mission TEXT,
    audience TEXT,
    value_proposition TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS campaigns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_dna_id UUID REFERENCES crawl_results(id) ON DELETE CASCADE,
    prompt TEXT NOT NULL,
    headline VARCHAR(255),
    body_text TEXT,
    social_copy TEXT,
    image_prompt TEXT,
    visual_style VARCHAR(100),
    qa_score INTEGER,
    qa_feedback TEXT,
    attempts INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS usage_logs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    endpoint VARCHAR(255) NOT NULL,
    tokens_used INTEGER NOT NULL DEFAULT 0,
    cost_usd NUMERIC(10, 6) NOT NULL DEFAULT 0.000000,
    cache_hit BOOLEAN NOT NULL DEFAULT FALSE,
    cache_type VARCHAR(50),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS assets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    brand_dna_id UUID REFERENCES crawl_results(id) ON DELETE CASCADE,
    campaign_id UUID REFERENCES campaigns(id) ON DELETE SET NULL,
    name VARCHAR(255) NOT NULL,
    type VARCHAR(50) NOT NULL,
    file_path VARCHAR(1024) NOT NULL,
    mime_type VARCHAR(100) NOT NULL DEFAULT 'image/png',
    file_size INTEGER NOT NULL DEFAULT 0,
    tags VARCHAR(50)[],
    meta_data JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_campaigns_brand_dna ON campaigns(brand_dna_id);
CREATE INDEX IF NOT EXISTS idx_usage_logs_user ON usage_logs(user_id);
CREATE INDEX IF NOT EXISTS idx_assets_brand_dna ON assets(brand_dna_id);
CREATE INDEX IF NOT EXISTS idx_assets_type ON assets(type);
CREATE INDEX IF NOT EXISTS idx_assets_tags ON assets USING GIN(tags);
CREATE INDEX IF NOT EXISTS idx_assets_created_at ON assets(created_at);
```

---

## Measured System SLA Baselines

| Module / Area | Quantitative Performance Metric | Target SLA | Measured Value | Verdict |
| :--- | :--- | :--- | :--- | :--- |
| **Auth** | Password Hash Latency (Argon2id) | 50–250ms | **278ms–347ms** | **Over target** |
| **Auth** | Concurrent Login Load Test | 50 reqs / p95 < 500ms | **p95 = 472ms, 0 errors** | **PASS** |
| **Shell UI** | Dashboard Frame Mount Latency | < 150ms | **15ms** | **PASS** |
| **Parser** | Crawl & Parse Site Latency | < 30s | **4.4s–6.7s** | **PASS** |
| **Brand DNA** | Synthesis Schema Validation | 100% Zod pass | **100%** | **PASS** |
| **Creative** | Generation Pipeline p95 Latency | < 45s | **1.38s p95** | **PASS** |
| **Creative** | Cost Savings vs Sequential Pipeline | $\ge 30\%$ | **32.7% savings** | **PASS** |
| **Cache** | Duplicate Stream Cache Hit Rate | $\ge 40\%$ | **60.0%** | **PASS** |
| **Cost Control**| Tier Ceiling Rate Limiting | 100% HTTP 429 | **100.0%** | **PASS** |
| **Assets** | Gallery Load Time (100 assets) | < 1s | **22.0ms** | **PASS** |
| **Assets** | Multi-Attribute Filter Latency | < 300ms | **12.0ms** | **PASS** |
| **Assets** | Download Streaming Success Rate | 100% | **100.0%** | **PASS** |
| **Observability**| LangGraph Node Span Tracing | 100% node coverage | **100.0%** (4/4 nodes) | **PASS** |
| **Observability**| BullMQ Event Hook Wiring | completed/failed/stalled | **All 3 Hooks Fired** | **PASS** |
| **Observability**| Dashboard Failure Reflection SLA | < 30s | **15ms** | **PASS** |

---

## What I Would Improve

- **Plans and usage**: connect plans to real payments, and start each user's usage again every month.
- **Deployment**: release the vectoriser from GitHub Actions too.
- **API documentation**: describe responses as well as requests.

## AI Tools Used

BrandCore is my individual project. I set its direction and made the main product and technical decisions, including:

- Replacing the hosted Qdrant and Gemini embeddings setup with a self-built vectoriser on AWS Lambda and pgvector, using the multilingual bge-m3 model
- Tracking generated assets in SQL, so each image is linked to the job that made it and replaced versions are kept
- Reviewing generated images on the live site, reporting that they didn't match the company's knowledge base, and moving image generation to Cloudflare for more realistic results
- Setting up the cloud accounts, keys and environment settings, and deciding what to release and when

I used **Claude Code** (Anthropic) as my coding assistant for writing and reviewing code, tests, debugging, deployment and documentation, working from my requirements and decisions.

The app itself also calls AI models from Groq, Google Gemini and Cloudflare; see [Technical Stack](#technical-stack--architecture).
