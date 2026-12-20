# Troubleshooting

## Telegram bot replies to `/commands` but ignores plain messages

The harness engagement gate drops the message. `anvio init` writes
`harness/channel-profiles.yaml` with the Telegram profile at `engageOn: mention`,
and a 1:1 DM has no @-mention. Set that profile to `engageOn: always`. Start the
gateway with `ANVIO_HARNESS_DEBUG=1` to see the drop reason
(`[harness] drop not_engaged … engageOn:"mention"`). Full walkthrough:
[73 — Self-hosted Telegram bot guide](./73-telegram-bot-guide.md).

## `anvio setup-token --claude` hangs at "Running official claude login flow…"

It spawns `claude setup-token` with stdin ignored, so the interactive code paste
cannot finish. Run `claude setup-token` directly to obtain an `sk-ant-oat01-…`
token, then `anvio setup-token --claude --token <TOKEN>`. Install the CLI first
with `npm i -g @anthropic-ai/claude-code`.

## "Set ANVIO_CONNECTION_ENCRYPTION_KEY to use contextual connections"

`setup-token` and the connection broker encrypt stored tokens. Export a key
(`export ANVIO_CONNECTION_ENCRYPTION_KEY=...`) and keep the **same** value for
setup-token, the agent and the gateway, or the token cannot be decrypted.

## Agent fails with `spec.runtime: expected object, received string`

In an agent's frontmatter, `runtime` must be an object, not a string. Use
`runtime:` with a nested `provider: claude-code`, not `runtime: claude-code`.

## Bot/agent answers with `[Mock — set a model API key]`

No model credentials for the `local` runtime. Either set a model API key, or use
runtime OAuth (`anvio setup-token --claude`) and set the agent's
`runtime.provider: claude-code`. Do not set `ANTHROPIC_API_KEY` alongside
claude-code OAuth — it shadows the token.

## NATS connection refused

Ensure docker compose is running and NATS_URL is correct.

## Anthropic API errors

Verify ANTHROPIC_API_KEY in .env.

## Database migration failures

Check DATABASE_URL and postgres health.
