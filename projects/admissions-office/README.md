# Shea University Admissions Office

[Architecture and data flow](ARCHITECTURE.md) · [Server](server.mjs) · [Transcript model adapter](model.mjs)

## Run independently

Use Node.js 22.13 or newer. From the repository root, run `npm ci --prefix projects/admissions-office` once, then `npm run office`. Alternatively run these commands from this directory.

```sh
npm ci
node --env-file-if-exists=.env.local server.mjs
```

Open [Admissions Office](http://127.0.0.1:3100/office). The standalone server uses this directory's `.admissions-data/` and defaults to offline extraction. To change settings, copy [.env.example](.env.example) to `.env.local` in this directory and restart. Use `OFFICE_HOST` and `OFFICE_PORT` to change the listener.

| OFFICE_AI_PROVIDER | Other office settings |
| --- | --- |
| `offline` | None |
| `ollama` | Set `OFFICE_AI_MODEL`. The default base is `http://127.0.0.1:11434`. |
| `chat` | Set `OFFICE_AI_BASE_URL` including the version prefix and `OFFICE_AI_MODEL`. Supply `OFFICE_AI_API_KEY` if required. |
| `openai` | Use `OFFICE_AI_API_KEY` or the secure setup wizard’s `OPENAI_API_KEY` in this directory’s `.env.local`. The standalone server defaults to `gpt-5.4-mini` for OpenAI. Override with `OFFICE_AI_MODEL`. |

The standalone server ignores global model credentials. The combined launcher uses the root environment and its own storage instead. See [launch modes](ARCHITECTURE.md#system-boundaries).

The admissions workflow is staff-facing. Select **Jordan Lee** at Birch County College. Check the missing Public Speaking grade against the source. Choose **Draft applicant email**, select the confirmed issue, review the personalized draft and approve it. **Simulate send** records the time in this tab without contacting a mail service. The demo and authenticated inbox are separate. Choose **Refresh queue** to load new SQLite records. Selecting a record starts extraction. The old /admissions bookmark redirects to /office.

## Admissions dashboard

The dashboard starts with the current queue. The [demo cohort](fixtures/cohort.mjs) includes 19 additional fictional records with example staff activity and no real email delivery. The initial 24 applicants include seven admitted, four waitlisted, three denied, two awaiting decisions and eight needing review. Nine fictional decision emails show as sent, three are unsent, one failed and one is unconfirmed. Demo follow-ups are tracked separately. Open Camille Foster to draft an unsent acceptance or Elliot James to review a duplicate entry. The five original examples and the staff inbox keep their existing state.

Select a count to filter the directory, search by applicant or school, then open a name for transcript review. Choose **Dashboard** to return. Changes in this tab update the totals immediately. **Refresh queue** loads changes from other staff.

Each example represents one applicant with one transcript. **Needs review** includes unreviewed, follow-up and pending second reviews. **Awaiting decision** means transcript review is complete with no recorded outcome. Only officer decisions count toward Admitted, Waitlisted and Denied. AI suggestions never affect totals.

Decision email counts cover finalized applications only. **Sent** means Resend accepted the letter. **Not sent** means there is no attempt. Failed, unconfirmed and simulated attempts are tracked separately. Earlier transcript follow-ups never count as decision letters.

## OpenAI Agents SDK workflow

With `OFFICE_AI_PROVIDER=openai`, the [SDK workflow](agents.mjs) runs three separate agents on demand. **Transcript reader** extracts structured data and checks source evidence. **Admissions correspondence** receives only the list of gaps staff select, including any custom text. Keep personal details out of that field. The agent writes the introduction and selects a next step. The application inserts the exact items, greeting, approved instructions and recipient. **Decision correspondence** receives only the recorded outcome to write a short closing. No agent can assign reviewers, record a final decision or send email.

If extraction fails, look for **Local parser** or **Manual PDF review**. If drafting fails, the office labels the editable fallback **Local template**. Ollama, chat and offline modes always use that template. Live email is configured separately.

Run `npm test` from this directory for simulated tests. With the standalone server running, `GET /health` reports whether the SDK is configured. To verify actual model access run `node smoke.mjs` from this directory. It makes two billable model requests against Birch County College, expects the missing Public Speaking grade and an editable draft, and never requests a send.

## Policy search and staff decisions

For the standalone OpenAI configuration, run `node setup-policies.mjs` in this directory with the office key configured in `.env.local`, then restart the server. This creates hosted resources in the office project. The script uploads only [five fictional policies](policies/), verifies retrieval and saves the store and file IDs in the ignored `.admissions-data/policies.json`. Repeating setup resumes the same index for unchanged policies. Adding a policy extends the same store. Replacing an existing passage creates a new store. Previous stores and files remain in the project until removed. Set `OFFICE_POLICY_STORE_ID` to override the saved ID or enable the combined launcher with the same project. The server never indexes transcripts or searches by applicant name.

Select Jordan Lee. Expand **SU-101** and **SU-103** to check the missing grade and unofficial copy against the original policies. Incomplete records receive document guidance and manual admissions review. Staff may flag follow-up, request a second review or mark the review complete. Policy references and internal notes are excluded from the email workflow unless staff manually type them.

**Mark reviewed** unlocks a separate human decision for a fictional application. No outcome is preselected. A staff member independently chooses Admit, Waitlist or Deny, enters a name and reason, and confirms. Recording the decision locks the review and sends no email. Demo decisions last for the tab session. Staff decisions persist across restarts. This prototype has no appeals or correction workflow. The [SU-201 rubric](policies/SU-201.txt) is a fictional demonstration of a simplified GPA rule. It is not suitable for real admissions.

| Fictional record | Reported GPA | Expected recommendation |
| --- | --- | --- |
| Sam Rivera | 3.67 | Admit (3.50–4.00) |
| Taylor Chen | 3.20 | Waitlist (3.00 to below 3.50) |
| Riley Parker | 2.67 | Deny (below 3.00) |
| Jordan Lee | 3.40 | Manual review for an unofficial copy and missing grade |
| Alex Morgan | Unreported | Manual review for an unofficial copy and absent GPA |

Only the unchanged bundled examples can receive AI admissions recommendations. New records retain transcript checks. Incomplete retrieval, extraction errors or a policy mismatch require manual review. The proposal never sets a queue status, sends a message or fills the staff outcome.

## Optional second review

Choose **Add second reviewer** on an open transcript. Enter a colleague’s name and an optional question. The queue shows who is reviewing it. Use **Edit assignment** to change the request or **Cancel request** to withdraw it. No invitation email is sent.

Staff sharing this server can refresh the queue, open the transcript and use **Record feedback**. This records the named reviewer’s comments and completion time. **Mark reviewed** becomes available again after feedback or cancellation. Requesting a second review on a reviewed transcript reopens it. Applicant email approval remains separate.

The shared key does not verify reviewer identity. SQLite saves staff assignments and feedback across restarts. Demo assignments stay in the browser tab. Use fictional names and notes only.

## Review a decision letter

Recording a decision opens an acceptance, waitlist or denial draft. To regenerate an unsent letter, choose **Draft decision email** in the final decision panel. The office inserts the recipient, greeting and decision paragraph locally. A labeled template supplies the closing if the model is unavailable. Internal notes, GPA and the officer’s rationale stay out of the drafting request.

Verify the recipient and review the subject and body. Keep the decision paragraph intact. Editing clears approval. Check the approval box, then choose **Simulate send** or **Send email**. Closing discards unsaved wording. Accepted decision sends are suppressed even after wording changes. Unconfirmed sends require checking Resend before any further action.

## Live sending

In the ignored .env.local file configure OFFICE_KEY (a random secret of at least 24 characters), RESEND_API_KEY and RESEND_FROM (one bare email address on a verified sending domain). Restart the server and use **Staff sign in**. The **Live email via Resend** label and **Send email** button indicate real email submission. Model settings and mail settings are independent. See the [Resend API](https://resend.com/docs/api-reference/emails/send-email).

Review the address independently. The site does not verify ownership. Edits clear approval. The server requires staff access and explicit approval, and sends only the approved address, subject and plain text with the configured sender. A sent timestamp means the server received an acceptance ID from Resend. It does not establish inbox delivery. Check Resend for unconfirmed attempts before retrying. Identical messages for the same record reuse a request key and confirmed sends are suppressed.

## Storage and scope

Use fictional records only. Model-backed extraction submits the selected document to the configured AI provider. Contact fields entered separately are excluded from the model request. Offline TXT parsing expects term headings like Fall 2026 and rows in course | grade | credits format. Without a PDF-capable provider, review PDFs manually. Staff decide how to handle alerts.

The first launch creates `.admissions-data/office.sqlite` with 24 fictional demo applicants and five independent staff examples. Staff sign-in requires `OFFICE_KEY` even when live email is disabled. Demo actions and simulated sends stay in the tab. Staff reviews and live send history persist locally without automatic expiry. The log omits the message body. The database is unencrypted and excluded from Git and the HTTP asset allowlist. Legacy temporary uploads retain their one-hour cleanup and are never imported.

To simulate an incoming transcript after first launch, run this from the standalone office directory with the SQLite CLI. The default scope is staff. Set the scope explicitly to `demo` for public fictional examples. Use a unique ID for each new document, including corrections.

```sh
sqlite3 .admissions-data/office.sqlite <<'SQL'
INSERT INTO transcripts(id, applicant_name, email, school, type, content)
VALUES ('case-004', 'Casey Reed', 'casey.reed@example.org', 'Lake College', 'txt',
        CAST('Fall 2026
Chemistry | | 3 credits
Cumulative GPA: 3.20' AS BLOB));
SQL
```

Sign in and choose **Refresh queue**. The [schema](schema.sql) accepts UTF-8 TXT up to 32,000 bytes or PDF up to 2 MiB as raw bytes. Use a single process per database. Before working with real records, add institutional sign-in, roles, document validation, encryption, auditing, retention controls and rate limits.
