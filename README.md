# AI Architect Lab

Four Node.js demos share a model adapter. Choose a local model or a hosted API in one configuration file. The admissions demos also work offline.

| Demo | Try it |
| --- | --- |
| [Tiny Worlds](http://127.0.0.1:3000/) | Create a character and setting, then choose what happens next. Chapters carry forward a recap and your last action until you refresh or restart. |
| [Practice Interview Coach](http://127.0.0.1:3000/coach) | Select **Load example** and submit an answer for a strength, a suggested improvement and a follow-up question. |
| [Admissions Assistant](http://127.0.0.1:3000/admissions) | Compare applicant checklists, select **Use sample transcript**, ask about Chemistry and delete the upload. |
| [Admissions Office](http://127.0.0.1:3000/office) | Compare extracted courses against fictional transcripts and flag missing information. |

## Run locally

Use Node.js 22.9 or later. No packages need installing. For an offline preview run `AI_PROVIDER=offline node --env-file-if-exists=.env.local server.mjs` and open [Admissions](http://127.0.0.1:3000/admissions).

For model access, copy `.env.example` to `.env.local` if you don't already have one. Choose one configuration below and restart with `node --env-file-if-exists=.env.local server.mjs`. Keep keys server-side. Git ignores `.env.local` and uploaded records.

| Provider | Stories and coaching | Guide and TXT review | PDF analysis | Story images |
| --- | --- | --- | --- | --- |
| `offline` | No | Local search and parser | Manual | No |
| `ollama` | Yes | Yes | Manual | No |
| `chat` | Yes | Yes | Manual | No |
| `openai` | Yes | Yes | With PDF support | With image tool access |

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

Existing setups without `AI_PROVIDER` still use OpenAI when a key is available. Without a key they run offline. The Responses adapter sets `store: false` and uses the first illustration as a visual reference in later chapters. `AI_MODEL`, `AI_IMAGE_MODEL` and `AI_API_KEY` take precedence over the legacy `OPENAI_MODEL`, `OPENAI_IMAGE_MODEL` and `OPENAI_API_KEY`. Only the OpenAI adapter reads the legacy variables.

## Development

Run `node --test` for simulated provider and local HTTP tests. No credentials are needed. To add a provider, implement `generate` in [ai.mjs](ai.mjs). It accepts instructions, input, an optional document, an optional named schema and a token limit, and returns text or null for a refusal. Implement `illustrate` for JPEG generation. Without it the reader displays text alone.

## Shea University admissions assistant

Use fictional records only. Live mode sends questions and selected documents to the configured provider. Review the endpoint and its data retention policy before use. TXT documents are sent in full. Only the OpenAI adapter sends PDFs. Guide answers come from [the local catalog](public/guide.js). If generation fails, guide search and TXT matching can run locally.

This portfolio demo uses fictional data only. The server writes uploads as unencrypted base64 JSON in .admissions-data outside the static file allowlist. A random bearer token in sessionStorage authorizes access. Access expires after one hour. Cleanup runs at startup and once a minute while running. Delete removes the server copy. Closing a tab does not delete the file immediately. The demo does not verify identity, send official applications or make admission decisions.

Keep this local. Before public deployment add authenticated applicant access, abuse and cost limits, protected storage, document scanning, and review data handling and retention with the institution. Use a separate deployment from the other demo endpoints.

## Shea University Admissions Office

Open [/office](http://127.0.0.1:3000/office). Select Birch County College to see a missing grade. Select a course to compare the extracted fields with the original. Flag the document for follow-up or mark the review complete, then select **Next unreviewed**. Review statuses record staff workflow only.

The public demo includes three synthetic records and the current tab’s submission from /admissions. Demo status changes stay in session storage. To test a separate staff inbox, set a random OFFICE_KEY of at least 24 characters in the ignored .env.local and restart with node --env-file-if-exists=.env.local server.mjs. Use **Staff sign in** with that value. Without a configured key the shared queue is disabled. Staff can access all active fictional uploads and update statuses held in server memory until expiration or restart. This shared key is for local testing only. Use institutional identity, role authorization and audit logs before handling any real records.

Live review extracts coursework from one selected document. The server checks text excerpts and flags missing fields and repeated entries. Always compare the original, especially for scanned PDFs. The local TXT parser accepts term headings like "Fall 2026" and rows in "course | grade | credits" or tab-separated format. PDF review without model support requires manual inspection. No admissions outcomes are produced.
