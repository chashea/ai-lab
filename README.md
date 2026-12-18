# AI Lab

AI Lab is a collection of Node.js applications that use language models for specific tasks. The two projects share an HTTP server and a model adapter, so you can switch between local and hosted models in one place.

## Projects

| Project | What you can do | Local app |
| --- | --- | --- |
| [Admissions Office](projects/admissions-office/) | Compare extracted courses with fictional transcripts, flag missing grades and draft follow-up emails for staff review. | [Open office](http://127.0.0.1:3000/office) |
| [Practice Interview Coach](projects/interview-coach/) | Practice an answer for a target role, get a strength and a suggested improvement, then answer a follow-up question. | [Open coach](http://127.0.0.1:3000/coach) |

## Run locally

Use Node.js 22.9 or later. Run `npm start` from the repository root to start both projects. No dependencies need installing.

For an offline demo, run `AI_PROVIDER=offline npm start` and open [Admissions Office](http://127.0.0.1:3000/). Select **Birch County College** and check the missing grade against the original transcript. Use fictional records only. See the [office guide](projects/admissions-office/README.md) for storage, staff access and optional live email.

To try the coach, configure a model below, restart the server and open [Practice Interview Coach](http://127.0.0.1:3000/coach). Select **Load example**, then **Get feedback**.

## Model configuration

If you don't have `.env.local`, copy [.env.example](.env.example) to `.env.local`. Choose one provider and restart with `npm start`. Git ignores local credentials and uploaded records. When a model is enabled, the provider receives submitted interview answers or selected transcripts.

| Provider | Coaching | TXT review | PDF analysis |
| --- | --- | --- | --- |
| `offline` | No | Local parser | Manual |
| `ollama` | Yes | Yes | Manual |
| `chat` | Yes | Yes | Manual |
| `openai` | Yes | Yes | With PDF support |

### Local Ollama

Start Ollama with a model that supports structured output. Replace the example with your installed model name.

```dotenv
AI_PROVIDER=ollama
AI_MODEL=llama3.2
```

The default server is `http://127.0.0.1:11434`. Set `AI_BASE_URL` to override it. The adapter appends `/api/chat`.

### Chat Completions compatible server

Use a model and endpoint that support strict JSON Schema responses. Set the API base including any version prefix. The adapter appends `/chat/completions`. Omit the key for an unauthenticated local server.

```dotenv
AI_PROVIDER=chat
AI_BASE_URL=http://127.0.0.1:1234/v1
AI_MODEL=your-model-id
# AI_API_KEY=your-provider-key
```

### OpenAI

```dotenv
AI_PROVIDER=openai
OPENAI_API_KEY=your-project-key
```

Existing setups without `AI_PROVIDER` still use OpenAI when a key is available. Without a key they run offline. The Responses adapter sets `store: false`. `AI_MODEL` and `AI_API_KEY` take precedence over the legacy `OPENAI_MODEL` and `OPENAI_API_KEY`. Only the OpenAI adapter reads the legacy variables.

## Repository layout

Each folder under [projects/](projects/) contains the project's server logic, tests and a `public/` folder for browser files. [server.mjs](server.mjs) routes requests to both projects, [ai.mjs](ai.mjs) handles model calls, and [public/assets/](public/assets/) holds shared fonts and licenses.

Run `npm test` for simulated provider and local HTTP tests. No credentials are needed. To add a provider, implement `generate` in [ai.mjs](ai.mjs). It accepts instructions, input, an optional document, an optional named schema and a token limit, and returns text or null for a refusal.
