<p align="center">
  <a href="https://github.com/DocSanctum">
    <img src="https://raw.githubusercontent.com/DocSanctum/.github/main/assets/logo.png" alt="DocSanctum" width="240">
  </a>
</p>

# DocSanctum

[![License: AGPL v3](https://img.shields.io/badge/License-AGPL_v3-blue.svg)](https://www.gnu.org/licenses/agpl-3.0)
[![Backend CI](https://github.com/DocSanctum/doc-sanctum/actions/workflows/backend-ci.yml/badge.svg)](https://github.com/DocSanctum/doc-sanctum/actions/workflows/backend-ci.yml)
[![Frontend CI](https://github.com/DocSanctum/doc-sanctum/actions/workflows/frontend-ci.yml/badge.svg)](https://github.com/DocSanctum/doc-sanctum/actions/workflows/frontend-ci.yml)

> Turn markdown scattered across local folders, GitHub, and GitLab into one searchable hub — and a knowledge base your AI assistant can query directly over MCP.

**Self-hosted semantic RAG, over MCP.**

DocSanctum pulls markdown documentation scattered across a local folder, GitHub repositories, and GitLab projects into one place you can actually browse and search. Point it at where your docs live, and it builds a single tree you can read, search, and — if you use AI coding assistants — query directly through a built-in MCP server.

It's meant to run on your own machine or your team's own server. Nothing leaves it unless you tell it to.

https://github.com/user-attachments/assets/e4d861a0-b839-4707-8e1c-19dbbe9ba31f

## Why you might want this

Most teams end up with documentation spread across a handful of repos, a local notes folder, maybe a wiki nobody updates. DocSanctum doesn't try to replace any of that — it just gives you one viewer and one search box on top of what already exists.

- **One tree, many sources.** Register a local folder, a GitHub repo, or a GitLab project, and they all show up side by side in the same file tree.
- **Search that actually finds things.** A keyword search command palette that finds documents containing every word you type (put quotes around an exact phrase), plus semantic search for when you remember what a doc was about but not the words it used. When no document matches your words, the palette shows similar ones on its own.
- **A reading experience worth using.** Tabs to keep several documents open, split-view panes to read two at once, a table of contents, reading progress, code block copy buttons, permalinks, dark mode.
- **MCP built in, not bolted on.** The backend exposes `list_documents`, `read_document`, `search_documents`, and `semantic_search_documents` as MCP tools, so Claude or any other MCP client can answer questions using your actual docs instead of guessing.
- **Self-hosted by default.** Runs entirely in Docker containers on infrastructure you control. Optional GitHub/GitLab tokens are only used to read the repos you register.
- **English and Korean UI**, with more likely to come.

## Getting started

You need Docker and Docker Compose. Nothing else has to be installed on the host — the app, its embedding model, and its vector store all run inside containers.

**Windows:** `start.sh`/`stop.sh` are bash scripts, so run them from a WSL2 shell — not PowerShell or cmd. Install [Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/), enable "Use the WSL 2 based engine" under Settings → General, and turn on WSL Integration for your distro under Settings → Resources → WSL Integration. This lets the `docker` CLI work inside WSL without any manual socket-permission setup.

```bash
git clone https://github.com/DocSanctum/doc-sanctum.git
cd doc-sanctum
cp .env.example .env
./start.sh
```

The first run builds the images, which takes a few minutes (it also downloads a small local embedding model — `multilingual-e5-small`, ~113MB, no GPU or API key required — so semantic search works offline afterward, in both English and Korean). Once it's up:

- Frontend: http://localhost:3000
- Backend API: http://localhost:8000

A "Sample Docs" source is registered automatically the first time you start DocSanctum, so there's something to read and search right away — delete it from Settings once you've added your own. From there, use the "Add source" button in the sidebar to register a local folder, a GitHub repo (`owner/repo`), or a GitLab project (`group/project`). Every source type indexes in the background — registration returns right away and you'll see its status change from "syncing" to "active" (or "partial", if some documents failed to index — e.g. a rate limit on a remote repo — while the rest indexed fine).

Adding a local folder:

https://github.com/user-attachments/assets/372777b4-8db8-4c9e-9e4d-f795779c4a94

Adding a GitHub repo:

https://github.com/user-attachments/assets/3e30f65e-ae00-434e-ac63-316455e2c40d

To stop everything:

```bash
./stop.sh
```

Re-running `./start.sh` picks up code changes automatically — it rebuilds only when the current commit differs from what it last built, or when you pass `--build` to force it.

### Registering local folders on Windows (WSL2)

The backend always runs inside a Linux container, regardless of the host OS, so a couple of things are worth knowing if your vault lives on Windows:

- Pasting a native Windows path (e.g. `C:\Users\you\Documents\knowledge_vault`) into "Add source" just works — it's automatically translated to its WSL2 mount-point equivalent (`/mnt/c/Users/you/Documents/knowledge_vault`) before the backend looks for it.
- By default, only your WSL2 distro's own home directory (`$HOME`) is mounted into the container. A folder that lives elsewhere on the Windows side — like the Windows `Documents` folder above — isn't reachable yet at that point, and registering it returns a clear "path not found" error.
- To make that folder reachable, set `WINDOWS_VAULT_MOUNT` in `.env` to its WSL2-style path (same translation as above — `C:\Users\you\Documents\knowledge_vault` becomes `/mnt/c/Users/you/Documents/knowledge_vault`; see the comment in `.env.example`), then start with `./start.sh --windows` (or `./start.sh --dev --windows` for the dev stack) instead. This layers `docker-compose.windows.yml`, which mounts only that folder read-only — not the whole drive, since the backend also makes outbound network calls and exposes an MCP server, and a compromise there shouldn't be able to read arbitrary files elsewhere on your Windows filesystem.

### Configuration

Copy `.env.example` to `.env` and adjust as needed. The defaults work for a single-machine setup; the file documents each option inline, including:

- `GITHUB_TOKEN` / `GITLAB_TOKEN` — needed for private repos, and to raise GitHub's API rate limit from 60 to 5000 requests/hour. These are single, host-agnostic global tokens; a source on a different host (e.g. a GitHub Enterprise instance, or a second self-hosted GitLab) needs its own per-source token instead, set in the source registration UI/API.
- `TOKEN_ENCRYPTION_KEY` — optional master key for encrypting those per-source tokens at rest. If unset, the backend generates and persists one on first boot, so single-instance setups need zero key management; set it explicitly only if the key must survive a volume wipe or be shared across multiple backend instances.
- `BACKEND_PORT`, `FRONTEND_PORT` — change these if the defaults are already taken on your machine.
- `BACKEND_CPU_LIMIT` / `BACKEND_MEMORY_LIMIT` — cap the backend's CPU/memory in the production stack, so a large indexing job can't starve the rest of the machine.
- `HTTP_PROXY` / `HTTPS_PROXY` — for building and running behind a corporate proxy, see below.

## Running behind a corporate proxy

If your network only reaches the internet through a proxy, set these in `.env` before building:

```bash
HTTP_PROXY=http://proxy.internal.example.com:8080
HTTPS_PROXY=http://proxy.internal.example.com:8080
NO_PROXY=localhost,127.0.0.1,vectorstore
```

They're used in two places:

- **At build time** — `pip install`, `npm install`, and the embedding model download all go through the proxy.
- **At runtime** — the backend's outbound requests to remote GitHub/GitLab/HTTP sources go through it too.

`vectorstore` must stay in `NO_PROXY` whenever `HTTP_PROXY`/`HTTPS_PROXY` is set: the backend talks to the `vectorstore` container over the docker-internal hostname `vectorstore:8000` via an httpx-based client, which honors these env vars by default. Without the exclusion, that in-network traffic gets routed through the proxy too — which can't reach a docker-internal hostname — and semantic search stays stuck reporting the vector store unreachable.

Because these are baked in as build args, changing them in `.env` only takes effect on the next rebuild: run `./start.sh --build` (or `./start.sh --dev --build`) after editing them.

### Corporate CA certificates (TLS-intercepting proxies)

Some corporate proxies intercept HTTPS and re-sign traffic with an internal CA. If that's your setup, `pip install`, `npm install`, and the backend's own outbound requests will all fail certificate verification until that CA is trusted — proxy settings alone don't fix this.

To trust it, drop your PEM-encoded root/intermediate certificate(s) as `.crt` files into these gitignored directories before building, then rebuild:

```bash
cp your-corporate-ca.crt backend/certs/
cp your-corporate-ca.crt frontend/certs/
./start.sh --build
```

Leaving both directories empty is a no-op — nothing else changes. No `.env` variable is needed for this; it's picked up directly from the files at build time.

## Using it from Claude or another MCP client

DocSanctum runs its MCP server inside the same backend process, mounted at:

- `http://<host>:8000/mcp` — streamable HTTP transport (MCP 1.x, recommended)
- `http://<host>:8000/mcp-sse/sse` — SSE transport (legacy, kept for older clients)

Point your MCP client at whichever one it supports, and it can list your registered documents, read one, or search across all of them — keyword or semantic — without you having to paste file contents into a prompt by hand.

**Claude Code:**

```bash
claude mcp add --transport http docsanctum http://localhost:8000/mcp
```

**Claude Desktop:** remote HTTP servers aren't added by hand-editing a config file — go to Settings → Connectors → Add custom connector, and paste `http://localhost:8000/mcp` (or your server's address, if it's not running on the same machine).

**Cline** (`cline_mcp_settings.json`):

```json
{
  "mcpServers": {
    "docsanctum": {
      "type": "streamableHttp",
      "url": "http://localhost:8000/mcp"
    }
  }
}
```

**Codex CLI** (`~/.codex/config.toml`):

```toml
[mcp_servers.docsanctum]
url = "http://localhost:8000/mcp"
```

**Gemini CLI** (`settings.json`):

```json
{
  "mcpServers": {
    "docsanctum": {
      "httpUrl": "http://localhost:8000/mcp"
    }
  }
}
```

### From another machine

The ports above only listen on the machine running DocSanctum, and they need no token. For MCP clients on other machines (your LAN, or a VPN such as Tailscale), DocSanctum has a separate remote MCP port. It serves only the MCP endpoints and requires a bearer token, so other machines can query your documents but can never reach the web UI or REST API.

1. Set `REMOTE_MCP_BIND_ADDRESS=0.0.0.0` in `.env` (the port defaults to `REMOTE_MCP_PORT=8020`) and run `./start.sh` again.
2. Copy the token from Settings → MCP Server → Remote access. You can regenerate it there too, which immediately locks out every client still using the old one.
3. Point the remote client at `http://<this machine's IP>:8020/mcp` with the header `Authorization: Bearer <token>`, e.g. for Claude Code:

   ```bash
   claude mcp add --transport http docsanctum http://192.168.1.20:8020/mcp \
     --header "Authorization: Bearer <token>"
   ```

Traffic on this port is plain HTTP, so keep it on a network you trust rather than exposing it to the internet.

### Sharing a document with teammates

The remote port also serves view-only share links, so a teammate on the same network can read one document in their browser without installing anything.

1. Open the remote port as described above (`REMOTE_MCP_BIND_ADDRESS=0.0.0.0`).
2. Open a document and click the share icon next to its path. Give the link a label, such as who it is for, and copy it.
3. Manage every link in Settings → Shared links. There you can see when each link was last opened and revoke it. Links never expire on their own.

Each link opens only its own document, with no tree, search, or access to anything else. The link address defaults to this Mac's Bonjour name (`http://<name>.local:8020`), which survives IP changes. You can override it with the base URL field in Settings. Links stop working while this machine is off, and a link to a document that was removed shows a "no longer available" page.

## Contributing

Contributions are welcome — bug reports, fixes, and features alike. A few things that make this easier:

1. Run the dev stack instead of the production one — it runs the Vite dev server and an auto-reloading backend against your working tree (bind-mounted into the containers), so edits show up immediately without a rebuild:

   ```bash
   ./start.sh --dev
   ```

   You only need `./start.sh --dev --build` again if you change a dependency (`requirements.txt`/`package.json`), since those are installed at image build time. After editing `backend/requirements.txt` or `backend/requirements-dev.txt`, run `scripts/lock-backend.sh` (needs [uv](https://docs.astral.sh/uv/)) and commit the updated lockfiles; add `--upgrade-package <name>` to upgrade an indirect dependency. The vector store has no host port by default because Chroma has no authentication; add `--expose-vectorstore` to reach it on `127.0.0.1:8001` while debugging.

2. Before opening a PR, run the checks CI runs. These are the same commands as `.github/workflows/backend-ci.yml` and `frontend-ci.yml`:

   ```bash
   # Backend (from the repo root, with backend/requirements-dev.lock installed)
   ruff check backend/
   ruff format --check backend/
   mypy backend/app --ignore-missing-imports
   pytest backend/tests/ -v

   # Frontend (from frontend/)
   npm run lint
   npm run typecheck
   npm run test
   npm run build
   ```

3. Open a pull request against `main` with a clear description of what changed and why. If it fixes a bug, a short repro or failing test helps a lot.

4. Leave the version alone in feature and fix PRs. Releases bump it in a separate version commit, using a patch bump for fixes and a minor bump for features:

   ```bash
   cd frontend && npm version 1.4.1 --no-git-tag-version
   # then add a one-line entry at the top of frontend/src/data/changelog.ts
   ```

   The Version Check workflow only makes sure `package.json`, the lockfile and the newest changelog entry agree.

If you're not sure whether something is worth a PR, opening an issue first is always fine.

## License

DocSanctum is licensed under the [GNU Affero General Public License v3.0](LICENSE).
