# DevAtlas

**A personal, mobile-first developer resource workspace, multi-source discovery engine, and deterministic Project Intelligence platform.**

DevAtlas helps developers collect, organize, understand, and act on technical resources—GitHub repositories, MCP servers, agent skills, frameworks, libraries, developer tools, AI models, datasets, research papers, documentation, and technical discussions—inside a distinctive dual-theme editorial workspace backed by Supabase.

---

## Status Overview

| Capability | Status |
| --- | --- |
| Core Workspace (Home, Library, Collections, Projects, Reading, Profile, Settings, Help) | Implemented |
| Dual Light/Dark Themes (Warm Cream / Midnight Slate) & Responsive Mobile-First Shell | Implemented |
| Supabase Auth, PostgreSQL Schema, RLS Policies & GitHub Metadata Integration | Implemented |
| GitHub README Caching (`resource_readmes`) & Multi-Label Auto-Classification | Implemented |
| Multi-Source Discovery Engine (6 Connectors + Non-README Content Storage) | Implemented |
| **Project Intelligence — Phase 1** (`20261224000000_project_intelligence.sql`) | **Draft / Statically Reviewed** *(not yet applied to live Supabase)* |
| **Project Intelligence — Phase 2** (`src/lib/intelligence/` Deterministic Engine) | **Implemented & Unit-Tested (`15/15` passing)** |
| **Project Intelligence — Phase 3** (Gemini Edge Function + AI Client/Bridge) | **Implemented & Unit-Tested (`13/13` passing)** *(live Gemini key/deploy pending; Deno CLI not installed locally)* |
| **Project Intelligence — Phase 4+** (`/intelligence` UI & Workspace Wiring) | Planned *(not yet started)* |

---

## Tech Stack

- **Frontend:** React 19, TypeScript (strict), Vite 8, React Router 7, Tailwind CSS 3, TanStack Query 5, Framer Motion 15, Lucide Icons
- **Markdown & Security:** `react-markdown`, `remark-gfm`, `rehype-highlight`, `rehype-sanitize`
- **Validation:** Zod 4
- **Backend & Persistence:** Supabase (Auth, PostgreSQL with Row-Level Security, Deno Edge Functions)
- **Testing:** Built-in Node.js test runner (`node --test`, Node 24) for unit tests; Playwright for responsive E2E tests

---

## Architecture

```mermaid
flowchart TD
    UI["React 19 App (Desktop Sidebar + Mobile 5-Tab Nav)"]
    Router["Canonical Routes + Legacy Redirects"]
    RQ["TanStack Query (src/hooks/useDevAtlasData.ts)"]
    Capture["Shared Resource Capture Pipeline"]
    Disc["Multi-Source Discovery Engine (src/lib/discovery/)"]
    PI["Deterministic Intelligence Engine (src/lib/intelligence/)"]
    SB["Supabase (Auth + PostgreSQL + RLS)"]
    EF["Edge Function: producthunt-search"]
    Ext["Public APIs (GitHub, Hugging Face, OpenAlex, Crossref, Stack Exchange)"]

    UI --> Router --> RQ
    RQ --> SB
    UI --> Capture --> SB
    UI --> Disc
    Disc --> Ext
    Disc --> EF
    PI --> Disc
    PI -. "DI interfaces (Phase 3/4 wiring)" .-> SB
```

### Canonical Navigation & Routes

| Route | Section | Purpose | Legacy Redirect |
| --- | --- | --- | --- |
| `/` | Home | Personal overview, quick add, recent & pinned resources | — |
| `/library` | Library | Central searchable, filterable, sortable resource repository | `/stash` |
| `/library/:id` | Resource Details | Metadata, cached README/source contents, auto-classification, notes | `/stash/:id` |
| `/collections` | Collections | User-curated groups of resources (`collection` & `reading_list`) | `/rabbit-holes` |
| `/collections/:id` | Collection Detail | Add/remove items and notes without deleting underlying resources | `/rabbit-holes/:id` |
| `/discover` | Discover | Intent-aware multi-source discovery engine | — |
| `/projects` | Projects | Project tracking, linked resources, tasks/experiments | `/workshop` |
| `/reading` | Reading | Reading queue & reading lists (papers, docs, articles, tutorials) | — |
| `/profile`, `/settings`, `/help` | Account | Profile preferences, motion/theme settings, help | — |

---

## Core Modules

### 1. Multi-Source Discovery Engine (`src/lib/discovery/`)
- **Independent Connectors:** `github.ts`, `huggingface.ts`, `openalex.ts`, `crossref.ts`, `stackexchange.ts`, and `producthunt.ts` (proxied via Supabase Edge Function so tokens never touch `VITE_*`).
- **Fault Isolation:** Runs connectors concurrently with `Promise.allSettled`, per-source 12-second timeouts, `AbortSignal` cancellation, and a 15-minute session/memory cache (`cache.ts`).
- **Deduplication (`normalizer.ts`):** Research papers deduplicate by normalized DOI (ISO 26324); other resources deduplicate by canonical URL or case-sensitive `(source, external_id)`.
- **Dual Scoring (`ranking.ts`):** Keeps **relevance score** and **source-specific quality score** strictly separate. Missing metrics remain `null` (never zeroed or fabricated), and popularity is normalized strictly within comparable resource kinds.

### 2. Project Intelligence — Deterministic Engine (`src/lib/intelligence/`)
Works completely independently of any LLM or live database connection via dependency injection:

| Module | Responsibility |
| --- | --- |
| `types.ts` | Strict TypeScript contracts aligned with the Phase 1 SQL schema (`9` buckets, `8` per-agent modes, `4` integration modes, `3` verification levels) |
| `schemas.ts` | Zod v4 validation, `isValidPublicHttpUrl()` (parity with SQL validator via `new URL()`), placeholder command guard, and agent-sync invariants |
| `requirement-analyzer.ts` | Reuses `extractSearchIntent()` from `src/lib/intent.ts` to extract domain, project type, stack, database, infra, AI/ML, deployment, workflow needs, exclusions, and explicit ambiguity flags |
| `capability-extractor.ts` | Converts extracted requirements into bucket-mapped `ExtractedCapability[]` records and targeted discovery queries without inventing unmentioned stack needs |
| `library-matcher.ts` | **Priority 1** matcher against saved DevAtlas Library resources, cached READMEs/contents, tags, and metadata (never fabricates native support or executable commands) |
| `registry-matcher.ts` | **Priority 2** matcher against Zod-validated, active `ecosystem_tools` entries (excludes deprecated/archived/malformed records; honors `preferred_agents`) |
| `deduplicator.ts` | Enforces **Library > Registry > Discovery** priority, DOI/canonical-key/case-sensitive ID/URL dedup, registry enrichment of saved items, and `installed > saved > available` state resolution |
| `recommendation-ranker.ts` | Separate `relevance_score` (`0..100`) and `quality_score` (`0..100 \| null`, reusing `computeQualityScore()`), relevance threshold (no padding), per-bucket caps, and honest empty-category explanations |
| `orchestrator.ts` | Coordinates Library, Registry, Tool States, and `runMultiSourceDiscovery()` via `Promise.allSettled`, validates every output via Zod, and returns `IntelligenceRunResult` |

> **Open-source projects:** Because the Phase 1 database schema uses a 9-value `bucket` constraint (`agent`, `mcp`, `skill`, `framework`, `library`, `tool`, `dataset`, `paper`, `docs`), open-source repositories are placed in their functional bucket and identified with `compatibility_tags` (`open-source`) plus `metadata.is_open_source` (helper: `isOpenSourceRecommendation()`).

---

## Project Structure

```text
C:\ATLAS\
├── src/
│   ├── components/          # Shell, resource cards, discovery UI, loaders, motion
│   ├── context/             # AuthContext, ThemeContext, ToastContext
│   ├── hooks/               # useDevAtlasData (React Query), useCaptureResource
│   ├── lib/
│   │   ├── discovery/       # Multi-source connectors, cache, normalizer, ranking, orchestrator
│   │   ├── intelligence/    # Phase 2 deterministic Project Intelligence engine
│   │   ├── api.ts           # Supabase data access layer
│   │   ├── classifier.ts    # Multi-label heuristic resource classifier
│   │   ├── constants.ts     # Taxonomy, labels, status mappings
│   │   ├── github.ts        # GitHub metadata & README fetcher
│   │   ├── intent.ts        # Natural-language search intent extractor
│   │   ├── text.ts          # UTF-8 truncation, DOI & external_id normalizers
│   │   ├── url.ts           # URL safety, normalization & platform detection
│   │   └── validation.ts    # Form/entity Zod schemas
│   ├── pages/               # Route views
│   └── types/               # Database & domain TypeScript interfaces
├── supabase/
│   ├── functions/
│   │   ├── producthunt-search/              # Server-side proxy keeping API tokens private
│   │   └── project-intelligence-analyze/    # JWT-verified Gemini Flash analysis proxy (fallback-safe)
│   └── migrations/
│       ├── 20261221000000_initial_schema.sql
│       ├── 20261222000000_readme_and_classification.sql
│       ├── 20261223000000_multisource_metadata.sql
│       └── 20261224000000_project_intelligence.sql   # Draft — NOT yet applied
├── tests/
│   ├── devatlas.spec.ts          # Playwright responsive & theme E2E suite
│   ├── intelligence.test.ts      # Phase 2 deterministic unit test suite (12 tests)
│   └── ts-alias-loader.mjs       # Zero-dep Node 24 `@/` path alias loader for tests
├── .env.example
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

## Database Migrations

| File | Scope | Status |
| --- | --- | --- |
| `20261221000000_initial_schema.sql` | Core tables (`profiles`, `categories`, `tags`, `resources`, `resource_tags`, `collections`, `collection_resources`, `projects`, `project_tasks`, `project_resources`, `notes`, `activity_logs`) + RLS | Baseline |
| `20261222000000_readme_and_classification.sql` | `resource_readmes`, `resource_categories`, `resource_classifications` + RLS | Baseline |
| `20261223000000_multisource_metadata.sql` | `source_platform`, `external_id`, `source_verified_at`, `resource_source_contents` (512 KB cap + composite FK) + RLS | Baseline |
| `20261224000000_project_intelligence.sql` | `ecosystem_tools` (14 verified seed rows, `registry_version = 1`), `user_tool_states`, `project_intelligence_runs`, `project_intelligence_recommendations`, syntactic URL validator & UPDATE guard trigger | **Draft — pending execution** |

> **Important:** `20261224000000_project_intelligence.sql` has been statically reviewed only (no local PostgreSQL daemon available) and has **not** been executed against Supabase.

---

## Getting Started

### Prerequisites
- **Node.js** `22+` (verified on `v24.24.0` for running native TypeScript unit tests)
- **npm**
- A **Supabase** project (Auth + PostgreSQL)

### Installation

```bash
npm install
```

### Environment Variables

Copy `.env.example` to `.env.local` and supply your project values:

```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-publishable-or-anon-key
```

> **Security:** Never place `service_role` keys, GitHub tokens, LLM keys, or Product Hunt tokens in `VITE_*` variables. Protected tokens belong exclusively in Supabase Edge Function secrets (for example, `PRODUCT_HUNT_TOKEN` for `producthunt-search`). `.env` and `.env.*` (except `.env.example`) are gitignored.

### Run Locally

```bash
npm run dev
```

Open `http://localhost:5173`.

---

## Scripts & Verification

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start Vite development server |
| `npm run typecheck` | Run TypeScript type check (`tsc --noEmit`) |
| `npm run build` | Type-check and build production bundle (`tsc -b && vite build`) |
| `npm run preview` | Preview the built production bundle |
| `node --import ./tests/ts-alias-loader.mjs --test tests/intelligence.test.ts tests/intelligence-ai.test.ts` | Run Phase 2 & Phase 3 deterministic + AI/fallback unit tests (`28/28` passing) |
| `npm run test:e2e` | Run Playwright E2E responsive/theme tests |

---

## Security & Data Integrity Guarantees

- **Strict Row-Level Security (RLS):** All user-owned tables isolate data via `(select auth.uid()) = user_id` plus parent-ownership checks on linked foreign keys. Anonymous access is explicitly revoked.
- **No Fabricated Facts:** Missing metrics (`stars`, `downloads`, `citations`, `quality_score`) stay `null` rather than `0`. Placeholder CLI commands (`<plugin-name>`, `YOUR_PROJECT_REF`, `/path/to/...`) are rejected from executable command slots.
- **Safe Markdown Rendering:** GitHub READMEs and source content render through `react-markdown` + `rehype-sanitize`.
- **Syntactic URL Validation vs. SSRF:** `public.is_valid_http_url()` (SQL) and `isValidPublicHttpUrl()` (TypeScript) enforce syntactic HTTP(S) checks only (lowercase scheme, no credentials/userinfo, valid port `1..65535`, public DNS hostname, no whitespace/control chars, max `2048` chars). Any **server-side** URL fetcher must additionally resolve DNS to reject private/loopback/link-local/reserved IPs, revalidate every redirect hop, and enforce request timeouts and response-size limits.
- **Honest Install State:** DevAtlas cannot scan a user's local OS/IDE plugins; `installed` states are explicitly user-attested.

---

## Roadmap

- [x] Core DevAtlas workspace, auth, collections, projects, reading corner
- [x] Dual Light/Dark editorial theme system & responsive mobile navigation
- [x] GitHub README caching & multi-label resource auto-classification
- [x] Multi-source discovery engine (6 connectors + non-README content storage)
- [x] Project Intelligence Phase 1: Additive SQL migration & verified registry seed *(draft, static review complete)*
- [x] Project Intelligence Phase 2: Deterministic intelligence engine & unit test suite
- [x] Project Intelligence Phase 3: Server-side Gemini Edge Function (`project-intelligence-analyze`), Zod validation, AI client & deterministic fallback bridge *(live Gemini secret/deploy pending)*
- [ ] Apply & live-verify Phase 1 migration on Supabase
- [ ] Deploy & live-verify `project-intelligence-analyze` Edge Function with `GEMINI_API_KEY`
- [ ] Project Intelligence Phase 4: `/intelligence` UI & Workspace integration
- [ ] Project Intelligence Phase 5: End-to-end verification & acceptance testing
