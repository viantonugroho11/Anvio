# 73 — Self-hosted Telegram bot (OAuth runtime)

End-to-end guide to run an Anvio agent as a Telegram bot on a fresh Linux host,
using a **Claude subscription (runtime OAuth)** instead of an API key. It
collects every step and every gotcha that is easy to hit, so you do not go in
circles.

For the channel reference see [10 — Channels](./10-channels.md); for the OAuth
vs API-key distinction see [30 — Runtime providers](./30-runtime-providers.md).

## 0. Prerequisites on the host

| Requirement | Version | Install without sudo |
| ----------- | ------- | -------------------- |
| Node.js     | 20+     | `nvm install 20` (nvm is userspace) |
| pnpm        | 9+      | `corepack enable && corepack prepare pnpm@9 --activate` |
| git         | any     | preinstalled on most images |
| `claude` CLI | latest | `npm i -g @anthropic-ai/claude-code` (needed for `--claude` OAuth) |

No Docker, PostgreSQL, Redis or NATS for the default tier.

## 1. Install from source

```bash
git clone https://github.com/viantonugroho11/Anvio.git
cd Anvio
pnpm install
pnpm build
```

A convenience wrapper so `anvio` works from anywhere and always loads Node via
nvm:

```bash
mkdir -p ~/.local/bin
cat > ~/.local/bin/anvio <<'SH'
#!/usr/bin/env bash
export NVM_DIR="$HOME/.nvm"; . "$NVM_DIR/nvm.sh" >/dev/null 2>&1
export ANVIO_WORKSPACE="${ANVIO_WORKSPACE:-$HOME/.anvio/workspace}"
export ANVIO_CONNECTION_ENCRYPTION_KEY="$(cat "$HOME/.anvio/connection.key" 2>/dev/null)"
[ -f "$HOME/.anvio/secrets.env" ] && set -a && . "$HOME/.anvio/secrets.env" && set +a
unset ANTHROPIC_API_KEY ANTHROPIC_AUTH_TOKEN   # must not shadow OAuth
exec node "$HOME/Anvio/apps/cli/dist/main.js" "$@"
SH
chmod +x ~/.local/bin/anvio
echo 'export PATH="$HOME/.local/bin:$PATH"' >> ~/.bashrc
```

## 2. Create the workspace

```bash
anvio init          # scaffolds ~/.anvio/workspace with a starter `assistant` agent
```

## 3. Set the connection encryption key (required for OAuth)

Contextual connections (where `setup-token` stores the OAuth token) are stored
**encrypted**. Without a key, `anvio setup-token` aborts with:

```
Set ANVIO_CONNECTION_ENCRYPTION_KEY to use contextual connections
```

Generate one once and persist it (the wrapper in step 1 already reads it):

```bash
head -c32 /dev/urandom | od -An -tx1 | tr -d ' \n' > ~/.anvio/connection.key
chmod 600 ~/.anvio/connection.key
```

> The same key must be present whenever you run `setup-token`, the agent, or the
> gateway — otherwise the stored token cannot be decrypted.

## 4. Authenticate the Claude Code runtime (OAuth)

> **Gotcha.** `anvio setup-token --claude` launches the official `claude
> setup-token` flow, but it spawns it with **stdin ignored**, so the interactive
> "paste the authorization code" step cannot complete and the command appears to
> hang at `Running official claude login flow…`. Use the reliable two-step path
> below instead.

1. Get a long-lived token with the official CLI directly (this one has a real
   TTY), on any machine signed into your Claude subscription:

   ```bash
   claude setup-token
   # opens a URL → log in → paste the code → prints sk-ant-oat01-...
   ```

   The token is tied to your Claude account, not the machine, so you can run
   this locally and use the token on the server.

2. Store it into Anvio non-interactively with `--token` (this path skips the
   interactive spawn):

   ```bash
   anvio setup-token --claude --token sk-ant-oat01-...
   # → Claude Code OAuth saved (Pro/Max subscription — not ANTHROPIC_API_KEY)
   ```

Verify:

```bash
anvio connect list          # → claude-code (cli) user=local-user threads=default
```

> **Do not** set `ANTHROPIC_API_KEY` in the gateway's environment — it shadows
> the OAuth token and silently bills API credits. The wrapper in step 1 unsets
> it.

## 5. Point the agent at the claude-code runtime

Edit `~/.anvio/workspace/agents/assistant.md`. The `runtime` key must be an
**object**, not a string — `runtime: claude-code` is rejected by the schema with
`spec.runtime: expected object, received string`:

```yaml
---
persona: assistant
runtime:
  provider: claude-code
  fallbacks:
    - local
description: General-purpose assistant
---
```

## 6. Configure the Telegram channel

Create the bot with [@BotFather](https://t.me/BotFather) to get a token, then in
`~/.anvio/workspace/anvio.yaml`:

```yaml
spec:
  defaultAgent: assistant
  channels:
    telegram:
      enabled: true
      botToken: "123456789:AA...your-bot-token..."   # or env TELEGRAM_BOT_TOKEN
      defaultAgent: assistant
```

> `anvio init` sets `spec.defaultAgent: architect`, but only an `assistant`
> agent is scaffolded. Point both `defaultAgent`s at an agent that actually
> exists, or the run fails to load the agent.

## 7. Fix the DM engagement gotcha (important)

`anvio init` writes `harness/channel-profiles.yaml` with the Telegram profile set
to `engageOn: mention`. In a 1:1 chat there is no @-mention, so **every direct
message is silently dropped** by the harness engagement gate — the bot answers
slash commands like `/start` (they bypass the gate) but never replies to plain
text. The shipped code default is already `always`; the scaffolded file is the
stale one.

Edit `~/.anvio/workspace/harness/channel-profiles.yaml`:

```yaml
    - name: telegram-like
      channels: [telegram]
      engageOn: always       # was: mention — change this
      disengageOn: never
      dmPolicy: anyone
```

To see exactly why a message is dropped, start the gateway with
`ANVIO_HARNESS_DEBUG=1`; the log then prints lines like:

```
[harness] drop not_engaged channel=telegram ... {"engageOn":"mention","mentionedBot":false}
```

## 8. Start the gateway and verify

```bash
anvio channels status        # telegram → ✅ healthy — Connected as @YourBot
anvio gateway start          # channels + worker + API + WS, backgrounds itself
```

The gateway daemonizes and writes its log to
`~/.anvio/workspace/logs/gateway.log`. A healthy start shows:

```
[Telegram] Bot polling started
  Sessions   filesystem store · Channel Hub active · Cron/automation running
```

Send a plain message to your bot. The worker runs the turn through the
claude-code runtime and replies.

> The startup line `No model provider credentials found; every agent will answer
> with the mock provider` refers to the **local** runtime (API keys). An agent
> on `runtime.provider: claude-code` resolves its OAuth token per turn, so this
> warning does not apply to it.

## Quick checklist

- [ ] `pnpm build` succeeded
- [ ] `ANVIO_CONNECTION_ENCRYPTION_KEY` set (and present for setup-token + gateway)
- [ ] `anvio connect list` shows `claude-code`
- [ ] agent `runtime:` is an object with `provider: claude-code`
- [ ] no `ANTHROPIC_API_KEY` in the gateway environment
- [ ] `anvio.yaml` telegram `enabled: true` + `botToken` + an existing `defaultAgent`
- [ ] `channel-profiles.yaml` telegram `engageOn: always`
- [ ] `anvio channels status` → telegram healthy
