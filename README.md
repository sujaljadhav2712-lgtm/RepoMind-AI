# RepoMind — AI-Powered Code Intelligence Platform

RepoMind is a production-oriented full-stack platform for connecting GitHub repositories, indexing source code with Tree-sitter AST and OpenAI embeddings into MongoDB Atlas Vector Search, and delivering grounded AI code intelligence workflows.

> **Current Implementation Stage:** Batch 2 (Phase 0 Foundation + Phase 1 Auth/Workspaces + Phase 2 GitHub Integration + Phase 3 Indexing & RAG + Phase 4 AI Code Intelligence).

---

## Architecture Overview

- **Frontend (`client/`):** React 19, Vite, Tailwind CSS, Redux Toolkit, React Router, Socket.IO Client
- **Backend API (`server/`):** Node.js, Express.js (ES Modules), Mongoose, Zod, Winston, Socket.IO
- **Background Workers (`server/src/worker.js`):** BullMQ on Redis (`repomind-system`, `repomind-repo-sync`, `repomind-repo-indexing`)
- **Code Parsing & Filtering:** `web-tree-sitter` WASM AST chunker + binary/lockfile/secret exclusion + pre-embedding secret redactor
- **AI & Vector Retrieval:** Configurable provider layer (`OpenAIProvider` for live LLM + embeddings, `MockAIProvider` for deterministic tests) + MongoDB Atlas `$vectorSearch` (`vector_index`)
- **Documentation:** [API Reference](./docs/API.md) | [MongoDB Atlas Vector Search Guide](./docs/ATLAS_VECTOR_SEARCH.md)

---

## Prerequisites (Windows)

- **Node.js** `>= 20.x` (tested on Node `v24.x`)
- **npm** `>= 10.x`
- **Docker Desktop for Windows** (for Redis / containerized deployment)
- **MongoDB Atlas** cluster with `vector_index` created on `codechunks` (see [docs/ATLAS_VECTOR_SEARCH.md](./docs/ATLAS_VECTOR_SEARCH.md))
- **GitHub OAuth App** credentials (for live GitHub linking & private repositories)
- **OpenAI API Key** (for live LLM completions and embeddings)

---

## Local Setup on Windows (PowerShell)

### 1. Copy Environment Templates

```powershell
Copy-Item .env.example .env
Copy-Item server\.env.example server\.env
Copy-Item client\.env.example client\.env
```

Generate a 32-byte hex `ENCRYPTION_KEY` and strong JWT secrets in PowerShell:

```powershell
node -e "console.log('JWT_ACCESS_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('JWT_REFRESH_SECRET=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
```

Configure `server\.env` with:
- `MONGODB_URI`, `MONGODB_VECTOR_INDEX_NAME=vector_index`, `VECTOR_SEARCH_MODE=atlas`
- `REDIS_URL=redis://localhost:6379`
- `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `ENCRYPTION_KEY`
- `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITHUB_CALLBACK_URL=http://localhost:5000/api/v1/github/oauth/callback`
- `AI_PROVIDER=openai`, `OPENAI_API_KEY`

### 2. Install Dependencies

```powershell
cd server
npm install
cd ..\client
npm install
cd ..
```

### 3. Start Redis (via Docker)

```powershell
docker compose up -d redis
```

### 4. Run Backend API, BullMQ Worker, and Frontend

**Terminal 1 — Backend API:**
```powershell
cd server
npm run dev
```

**Terminal 2 — BullMQ Worker:**
```powershell
cd server
npm run worker:dev
```

**Terminal 3 — Frontend (Vite):**
```powershell
cd client
npm run dev
```

---

## Running Automated Tests & Builds

**Backend Tests (Jest + Supertest + MongoDB Memory Server, mocked GitHub/OpenAI):**
```powershell
cd server
npm test
```

**Frontend Tests & Production Build:**
```powershell
cd client
npm test
npm run build
```

**Docker Compose Validation:**
```powershell
docker compose config
docker compose up --build
```
