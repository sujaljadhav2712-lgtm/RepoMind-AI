# RepoMind REST API Documentation (Batch 2: Phase 0–4)

**Base URL:** `/api/v1`  
**Auth Mechanism:** HttpOnly `SameSite=Lax` cookies (`repomind_access`, `repomind_refresh`) + Double-Submit CSRF header (`X-CSRF-Token` matching `repomind_csrf` cookie on state-changing requests).

---

## 1. Health & Readiness (Phase 0)

| Method | Endpoint | Auth | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/health/live` | Public | Process liveness check (`200`) |
| `GET` | `/health` | Public | MongoDB Atlas + Redis ping readiness (`200` ok / `503` degraded) |

---

## 2. Authentication & Profile (Phase 1)

| Method | Endpoint | Auth / CSRF | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/auth/csrf` | Public | Issues/returns `csrfToken` and `repomind_csrf` cookie |
| `POST` | `/auth/register` | Public (Rate limited) | Registers user (`name`, `email`, `password`), hashes password with bcrypt, sets session cookies |
| `POST` | `/auth/login` | Public (Rate limited) | Authenticates user, creates `RefreshToken` session family, sets cookies |
| `POST` | `/auth/refresh` | Refresh Cookie + CSRF | Rotates refresh token; detects reuse and revokes token family |
| `POST` | `/auth/logout` | Cookie + CSRF | Revokes current refresh token and clears cookies |
| `GET` | `/auth/me` | `requireAuth` | Returns sanitized current user + GitHub link status |
| `POST` | `/auth/change-password` | `requireAuth` + CSRF | Verifies current password, updates password, revokes all active refresh sessions |
| `POST` | `/auth/forgot-password` | Public (Rate limited) | Issues 15-minute `PasswordResetToken` (uniform non-enumerating response) |
| `POST` | `/auth/reset-password` | Public (Rate limited) | Resets password via valid token, revokes active sessions |
| `GET` | `/users/me` | `requireAuth` | Returns sanitized user profile |
| `PATCH` | `/users/me` | `requireAuth` + CSRF | Updates `name`, `bio`, or `avatarUrl` |

---

## 3. Workspaces & RBAC (Phase 1)

- **`owner`**: Full control (read, update, delete workspace, manage all members including owners, manage repos). Cannot remove/demote the last owner.
- **`admin`**: Read/update workspace, manage `developer`/`admin` members, import/sync/remove repositories. Cannot delete workspace or modify `owner`.
- **`developer`**: Read workspace/members, import/sync/index/explore repositories, and run AI intelligence workflows.

| Method | Endpoint | Allowed Roles | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/workspaces` | Any authenticated | Paginated workspaces for current user (`?page=1&limit=20`) |
| `POST` | `/workspaces` | Any authenticated | Creates workspace & assigns creator as `owner` |
| `GET` | `/workspaces/:workspaceId` | `owner`, `admin`, `developer` | Workspace details + caller's role + member count |
| `PATCH` | `/workspaces/:workspaceId` | `owner`, `admin` | Update `name` / `description` |
| `DELETE` | `/workspaces/:workspaceId` | `owner` | Delete workspace, memberships, repositories, chunks, and AI artifacts |
| `GET` | `/workspaces/:workspaceId/members` | `owner`, `admin`, `developer` | Paginated workspace member list |
| `POST` | `/workspaces/:workspaceId/members` | `owner`, `admin` | Add registered user by `email` and `role` |
| `PATCH` | `/workspaces/:workspaceId/members/:userId` | `owner`, `admin` | Change member role |
| `DELETE` | `/workspaces/:workspaceId/members/:userId` | `owner`, `admin` | Remove member |

---

## 4. GitHub Integration & Repository Explorer (Phase 2)

| Method | Endpoint | Auth / Role | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/github/oauth/start` | `requireAuth` | Generates signed JWT state + HttpOnly nonce cookie, returns `{ authorizeUrl }` |
| `GET` | `/github/oauth/callback` | OAuth State + Nonce | Validates state, exchanges code, encrypts token (AES-256-GCM), connects GitHub account |
| `POST` | `/github/disconnect` | `requireAuth` + CSRF | Disconnects GitHub account and clears encrypted token |
| `GET` | `/github/repositories` | `requireAuth` | Lists public & authorized private GitHub repos |
| `GET` | `/workspaces/:workspaceId/repositories` | Member | Lists imported workspace repositories |
| `POST` | `/workspaces/:workspaceId/repositories` | Member | Imports `{ owner, repo, branch? }`; blocks duplicates (`409`) |
| `GET` | `/workspaces/:workspaceId/repositories/:repoId` | Member | Gets single imported repository metadata |
| `DELETE` | `/workspaces/:workspaceId/repositories/:repoId` | `owner`, `admin` | Removes repository and cascades indexed chunks/artifacts |
| `GET` | `/workspaces/:workspaceId/repositories/:repoId/branches` | Member | Lists repository branches from GitHub |
| `PATCH` | `/workspaces/:workspaceId/repositories/:repoId/branch` | Member + CSRF | Updates `selectedBranch` |
| `GET` | `/workspaces/:workspaceId/repositories/:repoId/contents` | Member | Browses directories and UTF-8 files (`?branch=&path=`) |
| `GET` | `/workspaces/:workspaceId/repositories/:repoId/commits` | Member | Lists branch commit history |
| `POST` | `/workspaces/:workspaceId/repositories/:repoId/sync` | Member + CSRF | Enqueues BullMQ `repomind-repo-sync` job (`202 Accepted`) |

---

## 5. Repository Indexing & Atlas Vector Search (Phase 3)

All routes are scoped under `/workspaces/:workspaceId/repositories/:repoId` and enforce `requireAuth`, `requireCsrf` (mutations), and `requireWorkspaceMember`.

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/index/status` | Returns `indexingStatus`, progress (`0-100`), stage, stats, and recent `IndexingJob` runs |
| `POST` | `/index` | Enqueues BullMQ `repomind-repo-indexing` job (`{ branch?, mode?: 'incremental' \| 'full' }`, `202 Accepted`) |
| `POST` | `/index/cancel` | Sets `cancelRequested` on active `IndexingJob` and removes queued job if still waiting |
| `POST` | `/search` | Semantic vector search (`{ query, branch?, limit?, language?, pathPrefix? }`) using `$vectorSearch` |

---

## 6. AI Code Intelligence (Phase 4)

All routes are scoped under `/workspaces/:workspaceId/repositories/:repoId`:

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/conversations` | Paginated repository AI chat threads |
| `POST` | `/conversations` | Creates a RAG chat thread and answers with verified `filePath:startLine-endLine` citations |
| `GET` | `/conversations/:conversationId` | Loads full conversation messages and citations |
| `POST` | `/conversations/:conversationId/messages` | Multi-turn RAG follow-up message |
| `DELETE` | `/conversations/:conversationId` | Deletes conversation (author, `admin`, or `owner`) |
| `GET` | `/reviews` | Paginated AI code reviews |
| `POST` | `/reviews` | Runs grounded AI code review (`{ branch?, targetPath?, focus? }`), returning severity-classified findings tagged `unverified_ai_finding` |
| `GET` | `/debug-sessions` | Paginated debugging sessions |
| `POST` | `/debug-sessions` | Parses stack trace frames, retrieves matching chunks, returns root-cause hypotheses, steps & suggested fixes |
| `GET` | `/docs` | Paginated generated documentation artifacts |
| `POST` | `/docs/generate` | Generates grounded `readme`, `api`, `architecture`, or `module` Markdown docs |
| `GET` | `/test-suggestions` | Paginated unit test suggestion artifacts |
| `POST` | `/test-suggestions` | Generates framework-specific (`auto`, `jest`, `vitest`, `mocha`, `pytest`) unit test suggestions |
