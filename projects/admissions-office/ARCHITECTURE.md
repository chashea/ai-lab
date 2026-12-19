# Shea University Admissions Office architecture

[Run the office](README.md) · [Server](server.mjs) · [Model adapter](model.mjs) · [Workflow](office.mjs)

The office helps staff find gaps in a transcript and prepare a follow-up email. The model extracts course records. Deterministic checks flag possible omissions. **Staff verify the evidence, decide what to request and approve the exact message.** The model has no tool for sending mail or making an admissions decision.

## System boundaries

The standalone application runs as one Node.js process. Its server, browser assets, model adapter, tests and configuration live in this directory. Install its locked dependencies with `npm ci` in this directory. It can run independently of the coach or a hosted model. Node provides embedded SQLite.

```mermaid
flowchart TB
    Staff["Admissions staff"] --> UI["Browser · /office"]
    UI -->|"POST /api/office"| HTTP
    subgraph Service["Admissions Office · Node.js"]
        HTTP["server.mjs · routes and request limits"] --> Office["office.mjs · access and review"]
        Office --> Model["model.mjs · provider selection"]
        Office -->|"Fixed policy topics"| Index[("OpenAI vector store · fictional policies")]
        Index -->|"Verified passages"| Reader
        Model --> Reader["SDK · Transcript reader"]
        Office -->|"Selected gaps only"| Writer["SDK · Admissions correspondence"]
        Office -->|"Recorded outcome only"| Letter["SDK · Decision correspondence"]
        Letter -.->|"Closing sentence"| AI
        Office --> Checks["TXT parser and evidence checks"]
        Office --> Vault["transcripts.mjs · SQLite queries"]
        Office -->|"Approved staff send"| Mail["mail.mjs · validation and deduplication"]
        Mail -->|"Attempt and result"| Vault
    end
    Vault --> Disk[(".admissions-data/office.sqlite")]
    Reader -.->|"Document"| AI["OpenAI Responses"]
    Writer -.->|"Separate draft request"| AI
    Model -.->|"Optional TXT alternative"| Other["Ollama or chat endpoint"]
    Mail -.->|"Optional plain-text email"| Resend["Resend"]
```

| Launch mode | Listener and configuration | Storage |
| --- | --- | --- |
| Standalone, recommended | `npm run office` starts [server.mjs](server.mjs) on `127.0.0.1:3100`. It loads the office directory's `.env.local`. Only `OFFICE_AI_*` selects a model. | This directory's `.admissions-data/` |
| Combined lab | `npm start` starts the repository server on `127.0.0.1:3000`. It mounts the same office handler in process. The office adapter uses the root provider settings unless `OFFICE_AI_PROVIDER` is set in the root environment. | Repository root's `.admissions-data/` |

The launch modes have separate queues. A running standalone server does not receive traffic from the combined launcher. Run one process per storage directory. SQLite persists staff review state. Send locks live in process memory.

## From transcript to follow-up

```mermaid
sequenceDiagram
    actor Staff
    participant UI as Browser
    participant API as Office server
    participant Files as SQLite
    participant Model as Model adapter
    participant Mail as Resend
    Staff->>UI: Open office or refresh queue
    UI->>API: list
    API->>Files: Query queue metadata by scope
    API-->>UI: Names, schools, IDs and workflow state
    Staff->>UI: Select transcript
    UI->>API: review selected ID
    API->>Files: Read one transcript by ID and scope
    opt Policy store configured
        API->>Model: Search vector store using fixed topics
        Model-->>API: Policy text and filenames
        API->>API: Match passages against local source files
    end
    opt Model enabled and format supported
        API->>Model: Document, verified policies and course schema
        Model-->>API: Extracted rows and GPA line
    end
    API->>API: Validate evidence, apply fallback and flag gaps
    API-->>UI: Report, applicant and email history
    opt Second reviewer requested
        UI->>API: Assign reviewer and record feedback
        API->>Files: Save changes if revision matches
    end
    opt Staff finalize after completing review
        Staff->>UI: Select outcome and confirm rationale
        UI->>API: decision with current revision
        API->>Files: Save once and lock staff review
        UI->>API: decisionDraft
        API->>Files: Read final outcome and applicant
        API->>Model: Recorded outcome only
        API-->>UI: Editable decision email for separate approval
    end
    Staff->>UI: Confirm missing items
    UI->>API: draft with selected items
    opt OpenAI enabled
        API->>Model: New run with selected items only
        Model-->>API: Introduction and next step
    end
    API-->>UI: Assemble personalized editable draft
    Staff->>UI: Verify recipient and approve
    alt Simulation
        UI->>UI: Record simulated time in this tab
    else Staff chooses live send
        UI->>API: send with approved fields
        API->>Files: Check history and log pending attempt
        API->>Mail: Send once with an idempotency key
        Mail-->>API: Acceptance ID or error
        API->>Files: Update attempt outcome
        API-->>UI: Updated history
    end
```

**Example.** Birch County College lists Public Speaking with three credits and a blank grade. The reviewer selects the course to check the source line. If the grade is missing, they select that item for the draft. An unrelated alert about the unofficial copy stays out of the email unless selected.

## OpenAI Agents SDK

[agents.mjs](agents.mjs) uses an explicitly configured OpenAI client and a Runner with tracing disabled. Three independent single-turn agents use Responses with `store: false`. There is no shared conversation, model handoff or agent-callable action. The office server coordinates steps so a human can review the source and choose which items to request before the second run. The default standalone OpenAI model is GPT-5.4 mini.

The reader uses the course schema and an SDK output guardrail to check evidence. The writer receives the selected labels and any custom item as JSON, without the original file or separate contact fields. A Zod schema limits its output to an introduction and one of three next steps. Basic text checks reject common link, date and decision language. They cannot guarantee accuracy. Staff review remains required. Invalid or unavailable drafting falls back to the local template. [SDK tests](agents.test.mjs) exercise the agents with simulated HTTP responses.

## Extraction and failure handling

[model.mjs](model.mjs) receives the transcript bytes and format, instructions, output schema and token limit. The separately stored applicant name and email stay out of the model request. The document itself may contain identifying information. Treat its content as untrusted.

| Provider | TXT | PDF |
| --- | --- | --- |
| `offline` (standalone default) | Local parser | Manual inspection |
| `ollama` or `chat` | Structured model response | Manual inspection. No PDF request leaves the server. |
| `openai` | Responses API text input | Responses API file input with a compatible model |

[office.mjs](office.mjs) accepts up to 100 model rows. Each carries a term, course, grade, credits and evidence excerpt. For TXT, the server checks that the excerpt, term and reported GPA line occur in the document. It checks that course, grade and credit strings occur in the excerpt. These checks cannot prove completeness or the association between a term and a course. PDF excerpts require comparison with the original.

If the model is unavailable or its output fails validation, TXT falls back to a parser for term headings and three pipe- or tab-separated columns. PDF falls back to manual review. An extraction failure alone does not establish that information is missing. Staff can access the original and add a confirmed issue manually.

## Access and data lifetime

[server.mjs](server.mjs) serves an explicit asset allowlist and accepts JSON actions through `POST /api/office`. Both `/` and `/admissions` redirect to `/office`.

| Action | Access and effect |
| --- | --- |
| `list` | Returns queue metadata without email addresses or documents. A valid `X-Office-Key` selects the staff scope. Anonymous requests see only demo records. |
| `review`, `original` | Review reads an accessible record. The original action returns PDF bytes. TXT source is included in the report. |
| `secondReview` | Staff can assign or edit a reviewer, cancel a pending request or record feedback. Changes require the current record revision. Demo actions run locally using the same [transition rules](public/second-review.js). |
| `status` | Staff set Unreviewed, Follow-up or Reviewed. Demo changes stay in the tab. Review status does not authorize sending. |
| `decision` | Staff only. Requires Reviewed status, no pending review, current revision, explicit confirmation, reviewer, outcome and rationale. Locks further review changes. |
| `decisionDraft` | Staff letters use the SQLite decision. Demo previews use the tab outcome and cannot send. The agent writes a closing and the server supplies the decision paragraph and contact details. |
| `draft` | Requires an accessible record and at least one selected item. Returns an editable draft with its source label. No mail service is called. |
| `send` | Requires staff access, configured mail, an accessible record, valid fields and explicit approval. |

[transcripts.mjs](transcripts.mjs) initializes the [SQLite schema](schema.sql) and seeds two independent copies of the [fictional records](fixtures/records.json) on first startup. Each immutable document has its own ID. Use a new ID for a replacement. The office API cannot insert or delete transcripts. A refresh reads the latest committed records in receipt order without calling the model. The reader receives the entire selected document by exact ID. [Policy retrieval](policies.mjs) calls the [OpenAI vector store search API](https://developers.openai.com/api/docs/guides/retrieval) with fixed topics. Only the five allowlisted fictional policies are indexed. Results must match the bundled filename and full passage after whitespace normalization. Retrieved IDs constrain the reader schema. The server matches citations to observed issues and distinguishes reader selections from checklist matches. PDF official-copy flags require manual verification.

The reader suggests a document review route, prioritizes policy IDs and selects an evidence line. The officer summary uses verified course rows and fixed guidance for those IDs. An unmatched evidence line falls back to the first verified issue. Missing policies, extraction failure, PDF input, mismatched course counts or conflicting checks force manual verification. [SU-201](policies/SU-201.txt) is supplied only for exact matches to the bundled fictional IDs, contacts, schools and transcript bytes when all five passages are available. The reader returns a separate proposed outcome and verbatim GPA evidence. [The verifier](recommendation.mjs) requires a final transcript with matching course fields, no unresolved checks and a matching GPA band. The server renders the rationale from these facts. On disagreement the officer sees a manual review prompt. The suggestion never writes status or preselects a staff outcome. The staff decision is independent and stored in SQLite with reviewer, reason and timestamp via a revision-checked update. Demo decisions stay in session storage. A shared key and self-reported identity are insufficient for a production approval workflow.

The transcripts table stores the source bytes, contact fields and workflow state. Conditional updates check the staff scope and revision. Pending reviews block the Reviewed status until completion or cancellation. Reviewer names are self-reported. Notes stay out of model input and applicant drafts. The mail_events table stores one row per live send attempt. Staff changes persist across restarts. Demo changes and simulated email stay in browser session storage.

## Dashboard

[dashboard.js](public/dashboard.js) groups the scoped queue by outstanding review, reviewed without a decision, or final outcome. SQLite selects the latest mail event matching the recorded outcome and returns its state and timestamps without the address, subject or message. The browser merges tab-local demo activity. Opening, searching and filtering the dashboard require no transcript bytes or model calls. Each record represents one fictional applicant. A multi-document source would need a stable application ID for deduplication.

## Email guarantees and limits

[followup.js](public/followup.js) assembles the email on the server from the confirmed items, optional SDK wording and locally stored contact fields. Editing the recipient, subject or body clears approval. [office.js](public/office.js) handles simulation locally. **Model access and live email are independent.** Offline extraction can coexist with live email.

[mail.mjs](mail.mjs) hashes the record ID, recipient, subject and body to identify an exact repeat. It blocks concurrent sends for the same record within the process, suppresses previously accepted duplicates and reuses the hash for provider retries. For finalized records the server verifies the revision, recipient, decision mail type and required outcome paragraph. It suppresses subsequent decision sends after acceptance and blocks retries of unconfirmed attempts. A human must still check edited text for consistency. There is no background retry worker.

| Logged outcome | Meaning and next action |
| --- | --- |
| `sent` | The server recorded the time it received a Resend acceptance ID. Inbox delivery remains unverified. |
| `failed` | The provider rejected the request. Check sender configuration and recipient before retrying. |
| `pending` or `unknown` | Confirmation is missing. Check Resend before retrying, especially before editing the message and changing its request key. |

The local log stores the recipient, subject, hash, timestamps, state and available provider ID. It omits the email body. Deleting local history cannot recall an email or erase provider-side data.

## Deployment limits and verification

This single-process prototype is for fictional records. The shared key cannot identify individual reviewers, and approval is a client assertion. Before processing real records, add institutional sign-in, role checks, server-recorded approvals bound to message content, encrypted storage, document validation, rate limits and audited retention. Multiple workers would need shared state and transactional coordination for sends.

Run `node --test projects/admissions-office/*.test.mjs` from the repository root. [Workflow tests](admissions.test.mjs) exercise access separation, evidence checks, approval, failed sends and duplicate suppression. [Adapter tests](model.test.mjs) use simulated endpoints to check credential isolation, document formats and incomplete responses.
