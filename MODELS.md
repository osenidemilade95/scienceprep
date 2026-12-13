# Models — OpenCode + Groq, and how to switch

## Current assignments

OpenCode on the build box (`~/.config/opencode/opencode.json`):

- build / plan (main agent): `opencode/muse-ember-1.1-free#max`
- small_model: `groq/openai/gpt-oss-120b`
- explore / general sub-agents: `groq/openai/gpt-oss-120b`

SciencePrep server (`server/server.js`, AI_MODELS):

- tutor / advice / refine / generate default: `openai/gpt-oss-120b` (Groq)
- Switch without code edits: set `AI_TUTOR_MODEL`, `AI_ADVICE_MODEL`,
  `AI_REFINE_MODEL`, `AI_GENERATE_MODEL` (or the default `GROQ_MODEL`) in
  `server/.env.local`, then restart the service. See `server/.env.local.example`.

## All models visible in OpenCode on this box (`opencode models`)

- `groq/allam-2-7b`
- `groq/meta-llama/llama-prompt-guard-2-22m`
- `groq/meta-llama/llama-prompt-guard-2-86m`
- `groq/openai/gpt-oss-120b`
- `groq/openai/gpt-oss-20b`
- `groq/openai/gpt-oss-safeguard-20b`
- `groq/qwen/qwen3.8-27b`
- `opencode/big-pickle`
- `opencode/deepseek-v4.1-flash-free`
- `opencode/flint-v1.1-free`
- `opencode/hy4-flash-free`
- `opencode/iceman-free`
- `opencode/mimo-v2.6-flash-free`
- `opencode/muse-ember-1.1-free`
- `opencode/nemotron-3.5-lightning-free`
- `opencode/nemotron-3.5-super-vl-free`
- `opencode/subq-savant-1.4-free`
- `opencode/tidepool-alpha-free`

## All Groq models available to this API key (`GET api.groq.com/openai/v1/models`)

- `allam-2-7b` — chat (Arabic/English)
- `canopylabs/orpheus-arabic-saudi` — text-to-speech voice
- `canopylabs/orpheus-v1-english` — text-to-speech voice
- `meta-llama/llama-prompt-guard-2-22m` — prompt guard — not chat
- `meta-llama/llama-prompt-guard-2-86m` — prompt guard — not chat
- `openai/gpt-oss-120b` — chat/reasoning — current SciencePrep tutor default
- `openai/gpt-oss-20b` — chat/reasoning — smaller/faster
- `openai/gpt-oss-safeguard-20b` — safety guardrail — not a tutor
- `qwen/qwen3.8-27b` — chat
- `whisper-large-v3` — speech-to-text
- `whisper-large-v3-turbo` — speech-to-text (fast)

