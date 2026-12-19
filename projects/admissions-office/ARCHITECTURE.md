# Shea University Admissions Office architecture

[Run the office](README.md) · [Server](server.mjs) · [Model adapter](model.mjs) · [Workflow](office.mjs)

The office reads submitted applications, checks transcripts and prepares portal updates for staff approval. Only the assigned application receives the approved message.

```mermaid
flowchart LR
  Staff[Signed-in officer] --> Dashboard[Private OpenAI Site]
  Dashboard -->|Same-origin API| Worker[Sites Worker]
  Worker <-->|Applications, approvals, portal history| Table[(Azure Table Storage)]
  Worker -->|Read selected transcript| Blob[(Azure Blob Storage)]
  Worker <-->|Review and draft| Agent[OpenAI-hosted Agents API]
  Worker <-->|Policy search| Policies[OpenAI vector store]
  Worker -->|Metadata only| Traces[OpenAI Tracing]
```

| Launch mode | Listener and configuration | Storage |
| --- | --- | --- |
| Private Site | [Worker](cloud/worker.mjs) with owner-only Sites access | Azure Tables and Blobs |
| Standalone development | `npm run office` starts [server.mjs](server.mjs) on `127.0.0.1:3100`. It loads the office directory's `.env.local`. Only `OFFICE_AI_*` selects a model. | This directory's `.admissions-data/` |
| Combined lab | `npm start` starts the repository server on `127.0.0.1:3000`. It mounts the same office handler in process. The office adapter uses the root provider settings unless `OFFICE_AI_PROVIDER` is set in the root environment. | Repository root's `.admissions-data/` |

The [hosted deployment](cloud/README.md) uses Entra client credentials in the Worker. The [record handler](records.mjs) checks the fictional record fingerprint and transcript digest before review. It saves the complete application entity with the Azure ETag retrieved at the start of the action. Stale writes require a refresh. Portal publication here means appending an approved message to the fictional application’s history.

The two local launch modes use separate SQLite files. The submitting backend and the office must use the same file.

## Hosted agent and office server

[agents.mjs](agents.mjs) defines the task-specific instructions, output schemas and validation checks. [hosted.mjs](hosted.mjs) invokes the saved agent with the configured project key and an isolated, network-disabled OpenAI workspace. Each task starts a fresh session, accepts only a completed root turn and validates the structured result locally. If the stream ends unexpectedly, the adapter checks the saved turn before attempting to read its result. It never resubmits the input automatically.

The server retains session and turn IDs in memory for reconciliation and cleanup. It requests session deletion in a finally block, cancels conflicting active work and retries cleanup. Inactivity expiry provides an additional limit. The application trace records only role, timing, generated IDs and generic errors. Managed sessions can contain input, output and platform diagnostics during their lifetime.

The hosted writer sees document categories. The office inserts names and exact items locally. Human reviewers retain all authority over decisions and publication. The agent has no database credentials or tools for updating the portal. Without a saved ID, the SDK runner uses Responses with `store: false` and automatic tracing disabled. See [hosted tests](hosted.test.mjs) and [SDK tests](agents.test.mjs).

## Extraction and failure handling

[model.mjs](model.mjs) receives the transcript bytes and format, instructions, output schema and token limit. The separately stored applicant name and email stay out of the model request. The document itself may contain identifying information. Treat its content as untrusted.

| Provider | TXT | PDF |
| --- | --- | --- |
| `offline` (standalone default) | Local parser | Manual inspection |
| `ollama` or `chat` | Structured model response | Manual inspection. No PDF request leaves the server. |
| `openai` with saved agent | Hosted session input | Inline PDF in the isolated workspace |
| `openai` without saved agent | Responses API text input | Responses API file input with a compatible model |

[office.mjs](office.mjs) accepts up to 100 model rows. Each carries a term, course, grade, credits and evidence excerpt. For TXT, the server checks that the excerpt, term and reported GPA line occur in the document. It checks that course, grade and credit strings occur in the excerpt. These checks cannot prove completeness or the association between a term and a course. PDF excerpts require comparison with the original.

If the model is unavailable or its output fails validation, TXT falls back to a parser for term headings and three pipe- or tab-separated columns. PDF falls back to manual review. An extraction failure alone does not establish that information is missing. Staff can access the original and add a confirmed issue manually.

## Access and data lifetime

[server.mjs](server.mjs) serves an explicit asset allowlist and accepts JSON actions through `POST /api/office`. Both `/` and `/admissions` redirect to `/office`.

| Action | Access and effect |
| --- | --- |
| `list` | Returns queue metadata without email addresses or documents. A valid `X-Office-Key` selects the staff scope. Anonymous requests see only demo records. |
| `review`, `original` | Review reads an accessible record. The original action returns PDF bytes. TXT source is included in the report. |
| `secondReview` | Staff can assign or edit a reviewer, cancel a pending request or record feedback. Changes require the current record revision. Demo actions run locally using the same [transition rules](public/second-review.js). |
| `status` | Staff set Unreviewed, Follow-up or Reviewed. Demo changes stay in the tab. Review status does not authorize posting. |
| `decision` | Staff only. Requires Reviewed status, no pending review, current revision, explicit confirmation, reviewer, outcome and rationale. Locks further review changes. |
| `decisionDraft` | Staff letters use the SQLite decision. Demo previews use the tab outcome and cannot publish to SQLite. The agent writes a closing and the server supplies the decision paragraph and contact details. |
| `draft` | Requires an accessible record and at least one selected item. Returns an editable draft with its source label.  |
| `publish` | Staff only. Checks the application revision, explicit approval, message type and decision wording before posting. |

[transcripts.mjs](transcripts.mjs) initializes the [SQLite schema](schema.sql) and seeds two independent copies of the [fictional records](fixtures/records.json) on first startup. Each immutable document has its own ID. Use a new ID for a replacement. The office API cannot insert or delete transcripts. A refresh reads the latest committed records in receipt order without calling the model. The reader receives the entire selected document by exact ID. [Policy retrieval](policies.mjs) calls the [OpenAI vector store search API](https://developers.openai.com/api/docs/guides/retrieval) with fixed topics. Only the nine allowlisted fictional policies are indexed. Results must match the bundled filename and full passage after whitespace normalization. Retrieved IDs constrain the reader schema. The server matches citations to observed issues and distinguishes reader selections from checklist matches. PDF official-copy flags require manual verification.

The reader suggests a document review route, prioritizes policy IDs and selects an evidence line. The officer summary uses verified course rows and fixed guidance for those IDs. An unmatched evidence line falls back to the first verified issue. Missing policies, extraction failure, PDF input, mismatched course counts or conflicting checks force manual verification. [SU-201](policies/SU-201.txt) is supplied only for exact matches to the bundled fictional IDs, contacts, schools and transcript bytes when all nine passages are available. The reader returns a separate proposed outcome and verbatim GPA evidence. [The verifier](recommendation.mjs) requires a final transcript with matching course fields, no unresolved checks and a matching GPA band. The server renders the rationale from these facts. On disagreement the officer sees a manual review prompt. The suggestion never writes status or preselects a staff outcome. The staff decision is independent and stored in SQLite with reviewer, reason and timestamp via a revision-checked update. Demo decisions stay in session storage. A shared key and self-reported identity are insufficient for a production approval workflow.

The staff record holds application fields, transcript bytes and private review state. Internal status changes, reviewer comments and recorded decisions never publish automatically. The dashboard queries the latest published status and timestamp without loading message bodies.

## Portal publication

[portal.mjs](portal.mjs) accepts trusted backend submissions into the staff queue. Each transcript ID doubles as the application ID. A portal must authenticate and authorize that ID before reading its data. The adapter accepts TXT or PDF bytes with application metadata. This integration has no anonymous intake or applicant endpoint.

The initial status is Application received. Approved updates set Under review, requests set Action required, and an approved decision sets Admitted, Waitlisted or Denied. A transaction appends the approved title, body, timestamp and status to `portal_updates` and increments the application revision. A unique index permits one decision release. The `applicant_portal` view exposes the latest approved status. The server-side `portalApplication(id)` also supplies the published message history. Historical mail logs from older installations stay separate. The static site simulates posts in session storage.

## Deployment limits and verification

This single-process prototype is for fictional records. The shared key cannot identify individual reviewers, and approval is a client assertion. Before processing real records, add institutional sign-in, role checks, server-recorded approvals bound to message content, encrypted storage, document validation, rate limits and audited retention. Multiple workers would need shared state and transactional coordination for updates.

Run `node --test projects/admissions-office/*.test.mjs` from the repository root. [Workflow tests](admissions.test.mjs) exercise access separation, evidence checks, approval, stale publication requests and duplicate suppression. [Adapter tests](model.test.mjs) use simulated endpoints to check credential isolation, document formats and incomplete responses.


## Transcript supplement

On selection the office reads the full SQLite transcript, including the fictional activity supplement. The TXT parser separates the final activities section. The coursework reader and the activity checker run independently. The latter returns source lines, missing fields and duplicate flags. The server checks the number, order, exact evidence and findings against the original before presenting AI results. A mismatch or unavailable model triggers a local checklist. Completeness checks cannot verify that participation occurred. The [SU-202 policy](policies/SU-202.txt) supplements the validated GPA baseline only for bundled fictional examples. The server checks dates and computes year spans. With qualifying evidence the policy agent receives the reported GPA, baseline, activity lines and year spans. The server independently verifies the one-band limit, cutoff and exact first qualifying line. A mismatch requires manual review. Short activities alone retain the baseline. Applicant names, intended majors and staff notes stay outside this step. Letter generation uses the officer’s decision only.


### Coursework and activity alignment

[SU-203](policies/SU-203.txt) lists fictional course and organization pairs by major. After academic and activity checks, the server selects the first matching pair. Undecided applicants qualify with any listed pair. An absent match leaves the existing outcome intact. The same GPA windows and one-level limit apply across SU-202 and SU-203. For example, Eden Wu’s Literature coursework and Debate Society participation qualify together for Political Science at 3.44, moving Waitlist to Admit.

The agent receives the declared major, GPA, prior outcomes, cutoff eligibility and transcript lines for qualifying fictional cases. The verifier checks both citations and the resulting band. Disagreement requires manual review. Only staff can record a decision.


### Course rigor

[SU-204](policies/SU-204.txt) considers explicitly labeled AP (Advanced Placement), Honors and Dual Enrollment coursework equally. Two different subjects with B− or better can raise Deny to Waitlist at 2.65–2.99 or Waitlist to Admit at 3.15–3.49. The total increase across all policies is capped at one level. Missing labels carry no penalty. Reported GPA stays unchanged and Undecided students use the same rule.

SQLite migration 7 applies [course labels](fixtures/levels.mjs) only to matching fictional records without a recorded decision. The alignment check ignores level prefixes when matching titles and preserves them in citations. The rigor reviewer receives labeled lines, GPA, prior recommendations and verified eligibility. The server validates the outcome and exact citations against the transcript. Disagreement requires manual review.

### Teacher references

SQLite migration 8 stores [fictional letters](fixtures/teachers.mjs) in a separate teacher_letters table keyed to the transcript. Open Taylor Chen to see two letters or Elliot James to see the optional empty state. Select the reference count to jump to the letters. Expand a highlighted excerpt to read the full text.

The [reference reader](teachers.mjs) sends only sentences from the selected record to a separate agent call. It accepts a quote only when it matches a complete sentence in the corresponding letter. If the reader is unavailable or the quote fails verification, the officer sees the original text. A verified classroom example can support SU-205. Letters stay outside policy retrieval, missing-document requests and portal drafts. The public demo uses precomputed excerpts.

### Student essays

SQLite migration 9 seeds [fictional personal statements](fixtures/essays.mjs) separately from transcript text. Select **Essay findings** on Taylor Chen’s record for a summary, two quoted passages and a question for officer discussion. Expand the essay to see both passages in context. Elliot James demonstrates an absent essay.

The [essay reader](essays.mjs) sends the prompt and essay sentences to an isolated agent call. It checks both excerpts against distinct sentences in the source. The officer should verify the AI summary and suggested question against the original. If the reader is unavailable or verification fails, the original remains readable. SU-205 can use the quoted action and reflection. Essays never trigger document requests or populate portal messages. Public reviews are precomputed.

### Test scores and course history

Migration 10 adds optional SAT totals and ACT composites to the directory. They appear in the dashboard and applicant header, outside the model inputs. The server checks scores under SU-205. A missing score displays as “Not submitted.” The [academic fixtures](fixtures/academics.mjs) add eight courses in Fall 2024 and Spring 2025 to each demo transcript. The reported GPA remains authoritative. Select the course count to reach the table and any course title to inspect its source.


### Test-optional review

[SU-205](policies/SU-205.txt) applies only to complete fictional examples. After the agent selects source passages, the server verifies them against the original documents. The rule counts up to three sources.

- SAT of 1250 or ACT of 27 or higher counts once. Lower or absent scores are neutral.
- A concrete classroom example selected from one or more letters counts once.
- Distinct excerpts showing a student action and reflection count together as one source.

Any two sources can raise the GPA recommendation one level within 0.35 of the next cutoff. All adjustments share a one-level maximum. Officers check whether each quote supports its label and independently record the decision. If a reader fails, inspect the original because the affected source cannot contribute automatically.

SQLite migration 11 adds Casey Nguyen and Morgan Park. Both have a 3.28 GPA. Casey qualifies through a teacher reference and essay without test scores. Morgan qualifies through SAT and essay without a teacher letter. Neither example has a recorded decision.

## Returned documents and officer notifications

Migration 13 adds the SQLite rechecks table. The trusted portal adapter binds each return to an existing staff ID and an idempotency key. Within one transaction it archives prior documents, updates the current originals, increments the revision, reopens the application and enqueues work. A later submission supersedes unfinished earlier work. Finalized decisions reject submissions.

The [worker](rechecks.mjs) checks SQLite every 1.5 seconds. A four-minute lease allows recovery after interruption. The model workflow has a three-minute timeout. Only a matching lease on the latest submission can persist the report. Model outages result in manual verification. Reports and archived documents are private and share the database retention and access restrictions. Changed documents are outside the exact fictional recommendation allowlist.

The staff list includes the latest review state and timestamp. Active staff dashboards poll every five seconds and show the shared notification until acknowledged. The applicant portal reads only published updates. No applicant message, internal review completion or final decision is automated.

### Resubmission summaries

Schema version 14 stores the most recent initial staff review route and recommendation for each application. The portal transaction snapshots those fields alongside the prior source documents. Subsequent returns use the immediately preceding recheck, even if an intervening review was interrupted. Unknown outcomes stay unknown.

The worker compares the previous text parsed locally with the agent’s checked results, then stores the differences in the staff report before notifying officers. No extra model request is needed. Older records can reconstruct document differences without inventing a recommendation. Officers verify PDF differences, custom requests and official status manually. The portal receives no internal findings. Only curated fictional examples have precomputed admissions proposals. Live resubmissions require officer adjudication.

### Automatic follow-up after a return

The recheck worker derives outstanding transcript items from the updated report. Only those labels and the resubmission flag go to the correspondence agent. Local code adds the applicant name, exact checklist and upload instructions. If the writer fails, staff receive a labeled template. Unreadable documents without specific findings, free-form requests and oversized lists need manual review.

The draft is part of the private recheck result. It is never published by the worker. A newer submission, subsequent portal post or recorded decision supersedes it. Posting uses the existing staff approval and application revision checks. The public demo uses precomputed wording and tab-local posts.

### Dashboard follow-up queues

Schema 15 keeps the most recent manually generated follow-up draft per staff application, scoped to the submission sequence and portal post count. The editor reopens that version or the automatic recheck draft. Unposted editor changes are temporary. The directory returns a pending flag and broad gap categories from completed reviews. It excludes message text and individual course names. Open portal requests cover cases without structured findings. A recheck in progress appears in notifications until its results replace the previous review. The demo uses fictional fixtures and tab-local storage.

## Institutional memory

The [feedback workflow](feedback.mjs) keeps feedback in Azure Table Storage. Officers can log a private correction or propose a policy-linked reminder. AI Performance lists proposals and provides separate approval, dismissal and retirement controls. The [guidance adapter](guidance.mjs) indexes only approved, predefined text in a dedicated vector store. It validates retrieved passages against active approvals and the official policy library before supplying them to the relevant review tasks. A failed guidance search leaves the policy review available. The human decision and portal approval steps stay independent.

The Worker freezes the pre-decision recommendation at the time of the human decision. Reopening an application can generate a new review without rewriting that comparison. See the [operations guide](cloud/README.md) for measurement definitions and deployment configuration.
