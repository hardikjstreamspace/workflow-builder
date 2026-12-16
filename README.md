# Workflow Builder

A production-grade, full-stack visual automation and workflow builder application inspired by n8n and Zapier. Users can design workflows on an interactive React Flow canvas with custom nodes, animated edges, drag-and-drop node palette, dynamic parameter configuration panel, validation, undo/redo history, and auto-layout.

The backend is built with Express.js, TypeScript, MongoDB (with Mongoose), and Redis for high-performance caching (cache-aside pattern), rate-limiting, and refresh-token management.

---

## Architecture Overview

```
                                      +--------------------------+
                                      |   Browser / React Client  |
                                      | (React 18, Vite, ReactFlow|
                                      |   Tailwind CSS, Zustand) |
                                      +-------------+------------+
                                                    |  REST API (/api/v1)
                                                    v
                                      +--------------------------+
                                      | Express Backend Server   |
                                      | (Helmet, CORS, Pino, Zod)|
                                      +----+----------------+----+
                                           |                |
                          Cache-Aside Read |                | Query / Persist
                           & Invalidation  v                v
                                    +-------------+   +---------------+
                                    |    Redis    |   |    MongoDB    |
                                    | (ioredis 7) |   |  (Mongoose 8) |
                                    +-------------+   +---------------+
```

### Layered Backend Architecture
Every API module adheres strictly to the clean layered pattern:
`Route` → `Controller` → `Service` → `Repository` → `Model`
- **Route:** Route definitions and route-level middlewares (auth, validation, rate limiting).
- **Controller:** Request parsing and response mapping with `ApiResponse` & `asyncHandler`.
- **Service:** Business logic, Redis cache coordination (cache-aside `wrap()`), version snapshots, status toggling.
- **Repository:** Mongoose queries, text search, pagination, and projection.
- **Model:** Mongoose schema, text & compound indexes, JSON serialization transforms (`toDTO`).

### Redis Caching Layer (Cache-Aside Pattern)
- **Workflow Lists:** Cached by key `workflows:<ownerId>:<sha256-or-json-query-hash>` with a 60-second TTL.
- **Single Workflows:** Cached by key `workflow:<id>` with a 300-second TTL.
- **Node Type Definitions:** Cached globally with a 3600-second TTL.
- **Cache Invalidation:** Mutations (create, update, delete, duplicate, toggle status) immediately invalidate specific workflow keys and wildcard list patterns (`workflows:<ownerId>:*`).
- **Resilience:** The application gracefully falls back to MongoDB if Redis is offline or restarting.

---

## Tech Stack

### Frontend (`/client`)
- **Framework:** React 18 + Vite + TypeScript (Strict mode)
- **Styling:** Tailwind CSS with CSS custom properties (design tokens), support for light and dark modes
- **Canvas:** `@xyflow/react` (React Flow 12) with custom nodes, animated edges, and grid backgrounds
- **State Management:** Zustand (with Immer middleware for immutable draft updates)
- **Data Fetching:** TanStack Query v5 with optimistic updates and caching
- **HTTP Client:** Axios with centralized interceptors, automatic JWT injection, and refresh token rotation
- **UI Components:** Radix UI primitives (Dialog, DropdownMenu, Tabs, Tooltip, Select, Switch, Popover, ScrollArea, AlertDialog, Separator)
- **Forms & Validation:** React Hook Form + Zod for dynamic schema-driven node configuration forms
- **Icons & Styling Helpers:** `lucide-react`, `clsx`, `tailwind-merge`, `class-variance-authority`, `sonner`

### Backend (`/server`)
- **Runtime:** Node.js + Express + TypeScript (Strict mode, ES Modules)
- **Database:** MongoDB 7 + Mongoose 8
- **Cache & Rate Limit:** Redis 7 + `ioredis`
- **Validation:** Zod request schema validation middleware
- **Authentication:** JWT (Access & Refresh tokens), `bcryptjs` password hashing, token blacklisting in Redis
- **Security & Utilities:** `helmet`, `cors`, `compression`, `express-rate-limit`, `cookie-parser`
- **Logging:** `pino` with `pino-pretty` formatting
- **Documentation:** OpenAPI 3.0 / Swagger UI at `/api-docs`
- **Testing:** `vitest` + `supertest`

### Shared (`/shared`)
- Monorepo package containing all TypeScript interfaces, DTOs, and schema contracts shared between client and server.

---

## Directory Structure

```
.
├── docker-compose.yml           # Local MongoDB and Redis orchestration
├── package.json                 # Monorepo workspaces (shared, server, client)
├── shared/
│   ├── package.json
│   ├── tsconfig.json
│   └── src/index.ts             # Shared interfaces, DTOs, node definitions
├── server/
│   ├── Dockerfile
│   ├── .env.example
│   ├── src/
│   │   ├── app.ts               # Express application initialization
│   │   ├── server.ts            # Server entrypoint and graceful shutdown
│   │   ├── seed.ts              # Database seeder (demo user + 3 sample flows: chatbot, voice IVR, AI assistant)
│   │   ├── config/              # Env validation, Mongoose, Redis, Pino, Swagger
│   │   ├── middlewares/         # Auth, validation, errorHandler, rateLimiter
│   │   ├── modules/
│   │   │   ├── auth/            # Auth controllers, routes, service, model
│   │   │   ├── workflows/       # Workflow controllers, service, repository, model
│   │   │   ├── node-types/      # Node type registry service and routes
│   │   │   └── health/          # System health check route
│   │   ├── services/            # CacheService and TokenService
│   │   ├── utils/               # ApiError, ApiResponse, asyncHandler, pagination
│   │   └── tests/               # Vitest unit and integration tests
└── client/
    ├── Dockerfile
    ├── nginx.conf
    ├── index.html
    ├── vite.config.ts
    ├── tailwind.config.ts
    └── src/
        ├── App.tsx, main.tsx
        ├── app/                 # Providers, TanStack Query client, React Router
        ├── api/                 # Axios client, auth, workflows, node-types API
        ├── components/
        │   ├── ui/              # Radix UI design system (Buttons, Cards, Dialogs...)
        │   └── layout/          # Navbar, Sidebar, AppShell, Breadcrumbs
        ├── features/
        │   ├── auth/            # Login, register, auth store, protected routes
        │   ├── workflows/       # Workflow list, card, filters, deletion dialog
        │   └── workflow-editor/
        │       ├── canvas/      # React Flow canvas, custom nodes, custom edges
        │       ├── palette/     # Categorized draggable node library
        │       ├── config-panel/# Dynamic schema-driven inspector forms
        │       ├── store/       # Zustand flow, history, and UI slices
        │       └── nodes/       # Node registry definitions
        ├── hooks/               # useTheme, useDebounce
        ├── lib/                 # cn utility, constants
        └── pages/               # Dashboard, Workflows, Editor, Settings, Login...
```

---

## Getting Started

### Prerequisites
- Node.js >= 18.0.0
- npm >= 9.0.0
- Docker and Docker Compose (for MongoDB and Redis)

### 1. Clone & Install Dependencies
```bash
# Clone the repository
git clone <repo-url>
cd node-demo

# Install all workspace dependencies
npm install
```

### 2. Start Infrastructure (MongoDB & Redis)
```bash
docker compose up -d
```
This spins up:
- **MongoDB**: `localhost:27017` (credentials: `admin` / `password123`)
- **Redis**: `localhost:6379` (password: `redis123`)

### 3. Environment Configuration
The server includes a `.env.example`. Create `server/.env`:
```bash
cp server/.env.example server/.env
```
Default configuration values:
```env
NODE_ENV=development
PORT=5000
MONGODB_URI=mongodb://admin:password123@localhost:27017/workflow_builder?authSource=admin
REDIS_URL=redis://:redis123@localhost:6379
JWT_ACCESS_SECRET=your-access-secret-change-me-production
JWT_REFRESH_SECRET=your-refresh-secret-change-me-production
JWT_ACCESS_EXPIRY=15m
JWT_REFRESH_EXPIRY=7d
CORS_ORIGIN=http://localhost:5173
```

### 4. Build Shared Types and Seed Data
```bash
# Build the shared contract package
npm run build -w shared

# Seed the database with demo account and 3 realistic workflows
npm run seed
```

**Demo Account Credentials:**
- **Email:** `demo@workflow.com`
- **Password:** `password123`

### 5. Run the Application
Run both server and client concurrently in development mode:
```bash
npm run dev
```
- **Frontend App:** [http://localhost:5173](http://localhost:5173)
- **Backend API:** [http://localhost:5000](http://localhost:5000)
- **Interactive Swagger Docs:** [http://localhost:5000/api-docs](http://localhost:5000/api-docs)
- **System Health:** [http://localhost:5000/health](http://localhost:5000/health)

---

## Available NPM Scripts

| Script | Description |
|---|---|
| `npm run dev` | Runs both backend and frontend concurrently in development mode |
| `npm run build` | Compiles shared types, server, and client for production |
| `npm run test` | Runs the server unit and API integration tests with Vitest |
| `npm run lint` | Runs ESLint with TypeScript strict checks across all packages |
| `npm run seed` | Seeds demo user and sample workflows into MongoDB |
| `npm run format`| Formats all code with Prettier |

---

## REST API Specification (`/api/v1`)

### Authentication
- `POST /api/v1/auth/register` - Create a new user account
- `POST /api/v1/auth/login` - Authenticate with email/password and receive tokens
- `POST /api/v1/auth/refresh` - Rotate access and refresh tokens
- `POST /api/v1/auth/logout` - Invalidate session and blacklist refresh token in Redis
- `GET  /api/v1/auth/profile` - Retrieve authenticated user profile (Protected)

### Workflows (Protected)
- `GET    /api/v1/workflows` - Paginated workflow list with search, filter by status, tag filters, sorting
- `POST   /api/v1/workflows` - Create a new workflow
- `GET    /api/v1/workflows/:id` - Fetch workflow by ID (cached via Redis)
- `PUT    /api/v1/workflows/:id` - Update workflow, creating an automatic version snapshot
- `DELETE /api/v1/workflows/:id` - Delete workflow and its version snapshots
- `POST   /api/v1/workflows/:id/duplicate` - Clone workflow with `(Copy)` suffix
- `PATCH  /api/v1/workflows/:id/toggle-status` - Toggle status between `active` and `inactive`
- `GET    /api/v1/workflows/:id/versions` - Retrieve version history snapshots for a workflow

### Node Definitions
- `GET /api/v1/node-types` - Fetch all registered node type schemas and configurations
- `GET /api/v1/node-types/:type` - Fetch a single node type schema

### Executions (Protected)
- `POST /api/v1/executions/run` - Run the graph in the body (unsaved edits included). Add `destinationNodeId` to execute one step, with the upstream nodes it needs. Optional: `triggerData`, `pinData`, `runData` (earlier results to reuse), `inputOverride`, `userReplies`, `variables`. With `workflowId`, the run is stored in its history.
- `GET /api/v1/executions/workflow/:workflowId` - The 50 most recent executions of a workflow
- `GET /api/v1/executions/:id` - One execution with its run data
- `DELETE /api/v1/executions/:id` - Delete an execution

### System
- `GET /health` - MongoDB and Redis connection status and uptime
- `GET /api-docs` - Swagger UI interactive API documentation

---

## How to Add a New Node Type

All node types live in one place: **`shared/src/node-catalog.ts`** (schema types and helpers are in `shared/src/node-schema.ts`). The API (`GET /api/v1/node-types`) and the editor both read this catalog, so a definition added there automatically:

- appears in the **Node Palette** under its category (filterable by Message / Voice channel),
- renders its fields in the **Configuration Panel** (nested groups, repeatable lists, conditional fields),
- gets its output ports on the canvas (static, per-list-item, and an optional failure branch),
- is validated, with issues shown on the node and in the panel.

```typescript
node({
  type: 'slack-message',
  label: 'Send Slack Message',
  description: 'Post a message to a Slack channel',
  icon: 'MessageSquare',          // any lucide-react icon name
  category: 'built-in-tools',     // see NODE_CATEGORIES
  channels: ['message', 'voice'],
  errorHandling: { defaultStrategy: 'fail-branch' }, // or `false`
  fields: [
    text('webhookUrl', 'Webhook URL', { required: true, inputType: 'url' }),
    select('format', 'Format', { defaultValue: 'text', options: opts(['text', 'Text'], ['blocks', 'Blocks']) }),
    textarea('message', 'Message', { required: true, showWhen: [{ field: 'format', equals: 'text' }] }),
    json('blocks', 'Blocks', { showWhen: [{ field: 'format', equals: 'blocks' }] }),
    list('buttons', 'Buttons', 'Button', [text('title', 'Title', { required: true })], { maxItems: 5 }),
  ],
  // One output per button, plus a fixed one:
  outputHandles: [
    { list: 'buttons', labelKey: 'title', fallbackLabel: 'Button {n}' },
    { id: 'source', label: 'Next' },
  ],
}),
```

Field types: `text`, `textarea`, `number`, `select`, `multiselect`, `switch`, `json`, `code`, `cron`, `keyvalue`, `time`, `date`, `datetime`, `tags`, `list`, `group`, `notice`. `showWhen` paths resolve against sibling fields; prefix them with `/` to resolve from the node's root config.

Also add an executor for the new type in `server/src/modules/executions/engine/executors.ts` (a test fails when a catalogue type has none):

```typescript
'slack-message': async (ctx) => {
  const out = [];
  for (let i = 0; i < ctx.items.length; i++) {
    const cfg = ctx.resolve(ctx.config, i);      // expressions resolved against item i
    const res = await sendHttp({ method: 'POST', url: String(cfg.webhookUrl), body: { text: cfg.message }, bodyType: 'json' });
    assertOk(res);                               // throwing → failure branch / retries / stop
    out.push({ json: { ok: true }, pairedItem: { item: i } });
  }
  return { outputs: { source: out } };           // port key: handle id, or `main` for the default port
},
```

After editing the catalog, rebuild the shared package (`npm run build -w shared`) so the server picks it up. The client reads the shared source directly. The node-types API cache key includes a hash of the catalog, so stale definitions are never served from Redis.

---

## Running and Testing Workflows

Execution follows n8n's model. Data moves between nodes as **items** (`{ json, binary?, pairedItem? }`). Each node run receives the items on its input and emits items on each of its output ports. Only connected ports that receive items trigger the next node.

In the editor:

- **Execute workflow** (toolbar) runs the graph from its trigger. The flask button edits the trigger's **test data** (JSON).
- **Execute step** (node panel, or *Run* when hovering a node) runs one node. Upstream nodes are run only if they have no result yet; otherwise their last output is reused, like n8n's partial execution.
- The node panel's **Input** tab shows the items the node received, per source. You can also turn on **custom input** to test the node with your own items. Nodes that wait for the user (buttons, DTMF, speech, send-and-wait) take **simulated replies**, one per visit. When a retry loop needs a reply that isn't there, the run stops in a *waiting* state.
- The **Output** tab shows items per port (Table / JSON / Schema), the run status and time, the retry attempts and the logs. **Pin** an output to reuse it instead of running the node; pinned data is saved with the workflow.
- After a run, the canvas shows each node's status and item count, and the number of items that passed along each connection. The history button lists past executions of a saved workflow.

Expressions work in any text field, in two forms:

| Syntax | Example |
|---|---|
| Reference | `{{#sys.query#}}`, `{{#start.email#}}` (node id or label), `{{#vars.count#}}`, `{{#items_loop.item#}}` |
| JavaScript (n8n) | `{{ $json.email }}`, `{{ $('HTTP Request').item.json.id }}`, `{{ $node["Start"].json.query }}`, `{{ $vars.count + 1 }}`, `{{ $now }}` |

Error handling: with **fail-branch**, a failed node sends its items to the *Failure* port with `error_message` and `error_type` added. Otherwise the execution stops at that node. **Retry on fail** re-runs the node up to *Max Retries* times.

What runs for real:

- **Real execution:**
  - logic and routing (conditions, cases, buttons, DTMF, business hours);
  - variables, loops with Break / Continue, and the Code node (JavaScript);
  - HTTP Request, API Condition, MuleSoft and Data Flow;
  - exports, link and sentence utilities.
- **AI nodes:** call the configured provider. Anthropic goes through the official SDK, using `ANTHROPIC_API_KEY` or an `ant auth login` profile. OpenAI and custom OpenAI-compatible endpoints use `OPENAI_API_KEY` or the node's token. Without credentials the node fails clearly, and the intent classifier falls back to keyword matching.
- **Simulated:** nodes that need services this project doesn't have (Guidewire, Snowflake, OCR / document services, telephony, queues, campaigns, MCP / memory / knowledge stores). They return the resolved request they would have sent, flagged as `simulated`.

> The Code node and `{{ }}` expressions run in Node's `vm` module with time limits. `vm` is not a security sandbox, so only let trusted users edit workflows.

---

## Production Deployment with Docker

### Build and Run with Docker Compose
```bash
docker compose -f docker-compose.yml up -d
```
Both `server/Dockerfile` and `client/Dockerfile` are multi-stage builds optimized for minimal image sizes and fast caching.
