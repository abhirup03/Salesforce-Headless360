# Salesforce Headless 360 — Claude MCP Client

A reference implementation of the **Salesforce Headless 360** vision: a custom **TypeScript MCP client driven by Claude Opus 4.7** that talks to your Salesforce org through the official **`@salesforce/mcp`** server.

You ask questions in plain English. Claude figures out which Salesforce tools to call, runs them through MCP, and answers — all from your terminal. No browser. No console. No human at the keyboard.

```
┌────────────────┐     stdio JSON-RPC      ┌──────────────────────┐    sf CLI    ┌─────────────┐
│  TypeScript    │ ──────────────────────► │  @salesforce/mcp     │  auth files  │  Salesforce │
│  MCP client    │ ◄────────────────────── │  (spawned as child)  │ ───────────► │     Org     │
│  (Anthropic    │                         │                      │              │             │
│   SDK + MCP    │                         │  exposes sf-query-   │              │             │
│   SDK)         │                         │  org, sf-deploy-     │              │             │
└────────────────┘                         │  metadata, etc.      │              │             │
        ▲                                  └──────────────────────┘              └─────────────┘
        │ Claude Opus 4.7 (Anthropic API)
        ▼
   ChatGPT-style REPL: "What are my top 5 accounts?"
```

---

## Prerequisites

Before you start, make sure you have:

| Requirement | Why | Install |
| --- | --- | --- |
| **Node.js 20.10 or later** | `@salesforce/mcp` uses ESM import attributes — older Node fails to parse | [nodejs.org](https://nodejs.org/) or `nvm install 22` |
| **Salesforce CLI** (`sf`) | The MCP server reads its encrypted auth files | [developer.salesforce.com/tools/sfdxcli](https://developer.salesforce.com/tools/sfdxcli) |
| **A Salesforce org** | Developer Edition is free | [developer.salesforce.com/signup](https://developer.salesforce.com/signup) |
| **An Anthropic API key** | Powers the Claude side of the agent | [console.anthropic.com](https://console.anthropic.com/) |

Verify your Node version:

```bash
node --version
# Expect v20.10.x or newer. If older, upgrade — see Troubleshooting below.
```

---

## Setup

### 1. Clone the repo

```bash
git clone https://github.com/abhirup03/Salesforce-Headless360.git
cd Salesforce-Headless360
```

### 2. Authorize your Salesforce org

```bash
sf org login web --alias my-de-org --set-default
```

A browser window opens. Log in with your Salesforce credentials. The CLI stores the encrypted auth file on your machine — the MCP server reuses it (no tokens in any config file).

### 3. Install the MCP client

```bash
cd mcp-client
npm install
```

### 4. Add your Anthropic API key

```bash
cp .env.example .env
```

Open `.env` and replace `sk-ant-...` with your real Anthropic API key.

> **Note:** `.env` is gitignored. Never commit it.

### 5. Run the client

```bash
npm start
```

You should see:

```
Spawning Salesforce MCP server (npx -y @salesforce/mcp ...)
Connected. Discovering tools (this can take a minute on first run)...
12 Salesforce tools available:
  - sf-get-username
  - sf-list-all-orgs
  - sf-query-org
  - sf-deploy-metadata
  ...

Model: claude-opus-4-7
Ask anything about your Salesforce org. Type 'exit' to quit.

you>
```

The first run takes ~30–60 seconds while `npx` downloads `@salesforce/mcp` and the server enumerates tools. Subsequent runs are much faster.

---

## Try it out

Type any of these at the `you>` prompt:

```
List all my authorized orgs.
Show me the top 5 accounts by annual revenue.
Which custom objects do I have, and how many records does each one have?
What custom fields are on the Account object?
Run my Apex tests and summarize the failures.
```

Claude will pick the right Salesforce MCP tool, run it, and answer. For multi-step questions it will chain tools automatically — for example, the *"custom objects + record counts"* prompt issues one schema query plus a `count()` query per object, with no further nudging.

Type `exit` (or Ctrl+C) to quit.

---

## Configuration

### Choose a different Claude model

Edit `mcp-client/.env`:

```
CLAUDE_MODEL=claude-sonnet-4-6   # faster + cheaper for simple lookups
# CLAUDE_MODEL=claude-haiku-4-5  # fastest, lowest cost
# (default) claude-opus-4-7      # most capable, best for complex multi-step queries
```

### Limit which Salesforce tools are exposed

The default exposes every toolset (`--toolsets all`). For tighter scope, edit [mcp-client/src/index.ts](mcp-client/src/index.ts) and change the `--toolsets` argument:

| Toolset | What it gives Claude access to |
| --- | --- |
| `data` | SOQL queries (`sf-query-org`) |
| `orgs` | Org listing |
| `metadata` | Deploy + retrieve metadata |
| `users` | Permission set assignment |
| `testing` | Apex + agent test execution |

Example for a read-only data assistant:

```typescript
args: ["-y", "@salesforce/mcp", "--orgs", "DEFAULT_TARGET_ORG", "--toolsets", "data,orgs"],
```

### Target a specific org instead of the default

```typescript
args: ["-y", "@salesforce/mcp", "--orgs", "my-de-org,my-scratch-org", "--toolsets", "all"],
```

---

## Project structure

```
Salesforce-Headless360/
├── mcp-client/              # The Claude MCP client
│   ├── src/index.ts         # The whole client — ~250 lines
│   ├── package.json
│   ├── tsconfig.json
│   ├── .env.example         # Copy to .env and add your API key
│   └── .env                 # Your real API key (gitignored)
├── force-app/               # Salesforce DX scaffold (sample agent template)
├── .vscode/mcp.json         # VS Code / Copilot MCP server config (optional)
├── config/                  # Scratch org definition
├── sfdx-project.json
└── README.md                # This file
```

The interesting code is all in [mcp-client/src/index.ts](mcp-client/src/index.ts). The `force-app/` directory is the original Salesforce DX project scaffold (the Local Info Agent sample) — useful if you want a sample agent to deploy alongside, but not required for the MCP client to work.

---

## Troubleshooting

### `SyntaxError: Unexpected token 'with'`

Your Node is too old. `@salesforce/mcp` uses ESM import attributes which require Node 20.10+. Install [nvm](https://github.com/nvm-sh/nvm) and run:

```bash
nvm install 22 && nvm use 22
node --version
```

### `MCP error -32001: Request timed out`

The default 60-second timeout was hit. The client already overrides this to 5 minutes — if you still hit it, your `npx` cache may be slow on first run. Pre-install the server:

```bash
npm install -g @salesforce/mcp
```

### `MCP error -32000: Connection closed`

Almost always caused by the syntax error above (the spawned server crashes at parse time). Check `node --version` first.

### `ANTHROPIC_API_KEY is not set`

You either skipped step 4 of setup, or named the file `.env.example` instead of `.env`. The dotenv library only auto-loads `.env`.

### The MCP server doesn't see my org

You need to authorize at least one org with the `sf` CLI **before** running the client:

```bash
sf org list                         # check what's authorized
sf org login web --set-default      # add a new one
```

### How do I know what Claude is actually doing?

Every tool call prints a `[tool: ...]` line above Claude's response. That's your audit trail. Persist it if you're running this in automation.

---

## Security notes

- The MCP server **never** receives your Anthropic API key — that stays in the client.
- The MCP server **never** sees your Salesforce credentials in plain text — it reuses the encrypted bundle the `sf` CLI maintains on disk.
- The `--orgs` allowlist is enforced at server startup, so the agent's blast radius is bounded by configuration.
- Treat every `[tool: ...]` line as a privileged action. For destructive toolsets (`metadata`, `users`), gate behind a sandbox or scratch org first. **Never run with `ALLOW_ALL_ORGS` in automation.**

---

## What is Salesforce Headless 360?

Salesforce Headless 360 is the platform initiative announced in 2025 that exposes every Salesforce capability — data, workflows, metadata, governance — as an API, MCP tool, or CLI command. It positions agents as first-class consumers of the platform, alongside humans.

This repo is one developer's hands-on validation of that thesis: a small TypeScript client, the official Salesforce MCP server, and Claude Opus 4.7, demonstrating end-to-end agent access to a real org. ~250 lines of code total.

Read the announcement: [salesforce.com/news/stories/salesforce-headless-360-announcement](https://www.salesforce.com/news/stories/salesforce-headless-360-announcement/)

---

## License

This project is released under the Apache 2.0 License — same as the upstream Salesforce DX project scaffold.

## Contributing

Issues and pull requests welcome. If you build something on top of this — a Slack bot, a CI/CD agent, a multi-org auditor — open an issue and let's talk.
