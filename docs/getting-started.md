# Getting started

From zero to a running agent in about five minutes. Every command here is checked against `package.json` scripts and `anvio --help`.

## Prerequisites

| Requirement   | Version                 | Notes                                                           |
| ------------- | ----------------------- | --------------------------------------------------------------- |
| Node.js       | 20+ (CI runs 22 and 24) | Slack/Discord adapters need the global `WebSocket` from Node 22 |
| pnpm, git     | source installs only    | The repo pins `pnpm@9.15.9`                                     |
| Model API key | optional                | Without one, agents answer with a mock provider                 |

Docker, PostgreSQL, Redis and NATS are **not** needed for the default tier.

## 1. Install

::: code-group

```bash [npm]
npm install -g anvio
# use: anvio <args>
```

```bash [Install script]
curl -fsSL https://raw.githubusercontent.com/viantonugroho11/Anvio/main/scripts/install.sh | bash
# installs under ~/.anvio (no sudo), links ~/.local/bin/anvio
# use: anvio <args>
```

```bash [From source]
git clone https://github.com/viantonugroho11/Anvio.git
cd Anvio
pnpm install
pnpm build
# use: pnpm anvio <args>
```

:::

## 2. First run

The first command creates `~/.anvio/workspace` with a starter `assistant` agent and persona, so `anvio` works from any directory:

```bash
anvio agents list        # → assistant — General-purpose assistant
```

For a separate workspace, `anvio init <path>` scaffolds one with the same starter agent:

```bash
anvio init ~/my-agents
export ANVIO_WORKSPACE=~/my-agents
```

Lookup order: `ANVIO_WORKSPACE`, then `./workspace` when the current directory has one, then `~/.anvio/workspace`. An agent is `agents/<name>.md` (frontmatter `persona`, `model`, …); its persona `personas/<name>.md` holds the system prompt.

::: tip Sample workspace
The repository's `./workspace` contains an `architect` agent; running `anvio …` from a clone picks it up automatically.
:::

## 3. Configure a model (optional)

::: code-group

```bash [API key]
export ANTHROPIC_API_KEY=...   # or OPENAI_API_KEY, DEEPSEEK_API_KEY, OPENROUTER_API_KEY, ...
```

```bash [Vendor subscription (OAuth)]
# Connections are stored encrypted — set a key first, or setup-token aborts with
# "Set ANVIO_CONNECTION_ENCRYPTION_KEY to use contextual connections":
export ANVIO_CONNECTION_ENCRYPTION_KEY="$(head -c32 /dev/urandom | od -An -tx1 | tr -d ' \n')"

anvio setup-token --claude   # or --cursor, --codex, --antigravity
# then set `runtime` (an object) in the agent frontmatter:
#   runtime:
#     provider: claude-code
```

:::

::: warning
Do not combine both for Claude: `ANTHROPIC_API_KEY` shadows the Claude Code OAuth login and bills API credits. See [environment variables](./reference/environment-variables.md).
:::

::: tip `setup-token --claude` hangs?
It spawns the official `claude setup-token` with stdin ignored, so the paste-code
step cannot complete. Run `claude setup-token` directly (real TTY) to get an
`sk-ant-oat01-…` token, then store it with `anvio setup-token --claude --token <TOKEN>`.
For a full Telegram-bot walkthrough see [73 — Self-hosted Telegram bot guide](./73-telegram-bot-guide.md).
:::

## 4. Run and verify

```bash
anvio workspace validate        # → Workspace OK: ...
anvio agents list               # → assistant — General-purpose assistant
anvio run assistant "Say hello"
anvio chat --agent assistant    # interactive
anvio sessions list
```

Without an API key, `run` prints `[Mock — set a model API key] You said: Say hello`.

## 5. Start the gateway (optional)

One daemon for channels, HTTP API, WebSocket and A2A routes:

```bash
anvio gateway start --foreground     # 127.0.0.1:3001 (ANVIO_GATEWAY_PORT)
curl http://127.0.0.1:3001/health         # → {"status":"ok",...}
```

## How a turn runs

```mermaid
flowchart TD
  U[Message<br/>CLI · channel · HTTP] --> H[Harness<br/>engagement rules]
  H --> Q[Worker queue<br/>one turn per session]
  Q --> C[Build context<br/>persona + soul + skills + memory]
  C --> M[Model router<br/>provider · fallback · budget]
  M -->|tool calls| G{Tool gateway<br/>allow-list · egress · approval}
  G -->|needs approval| AP[Pause → anvio approve]
  AP --> G
  G --> X[Built-in tool · MCP tool · delegate_task · a2a_delegate]
  X -->|result| M
  M -->|final answer| R[Reply + session saved]
  R --> L[Learning loop<br/>summary · memory nudge · skill draft]
```

The loop runs up to 5 tool rounds per turn by default. See [03 — Agent runtime](./03-runtime.md) for the full lifecycle.

## Next steps

- Enable more tools: [built-in tool catalog](./reference/builtin-tools.md)
- Connect an MCP server: [MCP reference](./reference/mcp.md) · [71 — MCP setup guide](./71-mcp-setup-guide.md)
- Route between providers: [36 — Provider routing](./36-provider-routing.md)
- Hook up Slack or Telegram: [10 — Channels](./10-channels.md)
- Deploy: [14 — Deployment](./14-deployment.md)
