# Shea University Admissions Office

[Architecture and data flow](ARCHITECTURE.md) · [Server](server.mjs) · [Transcript model adapter](model.mjs)

## Private dashboard on OpenAI Sites

Open the [private office](https://shea-office.cshea15.chatgpt.site/) with the owner’s ChatGPT account. The [Mac shortcut](Start%20Admissions%20Office.command) opens the same URL. The dashboard works when the Mac is off.

The [Sites Worker](cloud/worker.mjs) reads fictional application records and portal history from Azure Table Storage and transcript versions from private Blob Storage in East US 2. It sends selected inputs to the OpenAI-hosted agent, searches the OpenAI policy vector store and exports metadata-only traces. Officers approve decisions and portal messages separately. See the [deployment guide](cloud/README.md) for configuration and verification.

The old Mac login service is disabled. Its SQLite snapshot is a backup from the migration and receives no further updates. The public portfolio demonstration and the following local development modes have separate data.

## Recruitment tab

The private Site groups applications by fictional home city and state. Select a city to see the schools its applicants attend. The state filter, adjustable application goal (initially three per city) and below-goal filter are session controls for planning outreach. Four example cities are included even with no applications. The suggestions use simple counts and do not measure demand or affect admission.

The one-time [location backfill](cloud/add-origins.mjs) checks the cohort against the fixture catalog and uses conditional Azure Table writes. Home areas live outside transcript and review inputs. The earlier SQLite snapshot predates this backfill.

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

Open **Jordan Lee** and check the missing Public Speaking grade against the original. Choose **Request documents**, select the missing item and review the personalized message. Approve it and choose **Post to demo portal**. The applicant status becomes **Action required** and the history shows the message and time. Demo changes stay in this tab.

## Admissions dashboard

The dashboard starts with 26 fictional applicants. Seven are admitted, four waitlisted and three denied. Two await a decision and ten need review. Nine decisions have been posted and five await publication. Open Camille Foster to review an unpublished decision or Elliot James for a duplicate course.

Select a count to filter the directory, search by applicant, school or intended major, then open a name for transcript review. Choose **Dashboard** to return. Changes in this tab update the totals immediately. **Refresh queue** loads changes from other staff.

Each example represents one applicant with one transcript. **Needs review** includes unreviewed, follow-up and pending second reviews. **Awaiting decision** means transcript review is complete with no recorded outcome. Only officer decisions count toward Admitted, Waitlisted and Denied. AI suggestions never affect totals.

**Applicant portal** filters show the latest approved update or an internal reminder to post a recorded decision. **Decision to post** is visible only to officers. The applicant keeps the previous published status until staff approve release.

## OpenAI-hosted Admissions Office

The [hosted adapter](hosted.mjs) runs each task through the saved **Shea University Admissions Office** agent in your OpenAI project. The Node server still serves the dashboard, retrieves policies, validates evidence and manages SQLite, second reviews, approvals and portal posts. The public portfolio demo continues to replay precomputed examples.

For a new installation, set `OFFICE_AI_PROVIDER=openai` and configure the office project key in the ignored `.env.local`. Set `OFFICE_HOSTED_AGENT_ID` to an existing Shea agent ID or run `node setup-hosted.mjs` once in the office directory to create and save it. Running setup with an existing ID verifies it. Restart with `npm start` and check [health](http://127.0.0.1:3100/health) for `OpenAI-hosted Agents API`. Without the ID the legacy SDK runner remains available. A hosted failure never retries through the legacy runner.

Use fictional data for the demo. OpenAI processes the selected source material in managed sessions. The office requests deletion after each task and sets a ten-minute inactivity expiry. Metadata-only application tracing does not control OpenAI's managed session storage or native diagnostics. Review [session retention](https://developers.openai.com/api/docs/guides/agents-api/sessions/manage) before using real records.

## Review and approval workflow

With `OFFICE_AI_PROVIDER=openai`, the [office workflow](agents.mjs) runs specialized agents on demand. **Transcript reader** extracts structured data and checks source evidence. **Admissions correspondence** receives broad gap categories in hosted mode. The legacy runner receives the selected labels, including custom text. Keep personal details out of that field. The agent writes the introduction and selects a next step. The application inserts the exact items, greeting, approved instructions and applicant. **Decision correspondence** receives only the recorded outcome to write a short closing. No agent can assign reviewers, record a final decision or publish a message.

If extraction fails, look for **Local parser** or **Manual PDF review**. If drafting fails, the office labels the editable fallback **Local template**. Ollama, chat and offline modes always use that template.

Run `npm test` from this directory for simulated tests. With the standalone server running, `GET /health` reports the configured agent engine. To verify actual model access run `node smoke.mjs` from this directory. It makes billable model requests against Birch County College, expects the missing Public Speaking grade and an editable draft, and never publishes an update.

## Policy search and staff decisions

For the standalone OpenAI configuration, run `node setup-policies.mjs` in this directory with the office key configured in `.env.local`, then restart the server. This creates hosted resources in the office project. The script uploads only [nine fictional policies](policies/), verifies retrieval and saves the store and file IDs in the ignored `.admissions-data/policies.json`. Repeating setup resumes the same index for unchanged policies. Adding a policy extends the same store. Replacing an existing passage creates a new store. Previous stores and files remain in the project until removed. Set `OFFICE_POLICY_STORE_ID` to override the saved ID or enable the combined launcher with the same project. The server never indexes transcripts or searches by applicant name.

Select Jordan Lee. Expand **SU-101** and **SU-103** to check the missing grade and unofficial copy against the original policies. Incomplete records receive document guidance and manual admissions review. Staff may flag follow-up, request a second review or mark the review complete. Policy references and internal notes are excluded from the portal workflow unless staff manually type them.

**Mark reviewed** unlocks a separate human decision for a fictional application. No outcome is preselected. A staff member independently chooses Admit, Waitlist or Deny, enters a name and reason, and confirms. Recording the decision locks the review and keeps the decision private. Demo decisions last for the tab session. Staff decisions persist across restarts. This prototype has no appeals or correction workflow. The [SU-201 rubric](policies/SU-201.txt) is a fictional demonstration of a simplified GPA rule. It is not suitable for real admissions.

| Fictional record | Reported GPA | Expected recommendation |
| --- | --- | --- |
| Sam Rivera | 3.67 | Admit (3.50–4.00) |
| Taylor Chen | 3.20 | Waitlist to Admit for sustained newspaper work (SU-202) |
| Riley Parker | 2.67 | Deny to Waitlist for Honors American History and AP Biology (SU-204) |
| Jordan Lee | 3.40 | Manual review for an unofficial copy and missing grade |
| Alex Morgan | Unreported | Manual review for an unofficial copy and absent GPA |

Only the unchanged bundled examples can receive AI admissions recommendations. New records retain transcript checks. Incomplete retrieval, extraction errors or a policy mismatch require manual review. The proposal never sets a queue status, sends a message or fills the staff outcome.

The fictional [SU-202 policy](policies/SU-202.txt) follows SU-201. A documented activity with an end year at least two greater than its start year can raise the recommendation one band for GPAs of 2.70–2.99 or 3.20–3.49. Adjustments never stack. Select the cited activity to check the transcript. The original GPA, recorded decisions and portal history remain unchanged. Missing activities carry no penalty. Ambiguous or incomplete evidence requires staff review.

The optional SQLite column `intended_major` stores the applicant’s stated interest for display and search. Undecided is explicit, while missing values show as Not provided. Only the alignment reviewer receives the intended major.

## Optional second review

Choose **Add second reviewer** on an open transcript. Enter a colleague’s name and an optional question. The queue shows who is reviewing it. Use **Edit assignment** to change the request or **Cancel request** to withdraw it. The assignment stays internal.

Staff sharing this server can refresh the queue, open the transcript and use **Record feedback**. This records the named reviewer’s comments and completion time. **Mark reviewed** becomes available again after feedback or cancellation. Requesting a second review on a reviewed transcript reopens it. Applicant message approval remains separate.

The shared key does not verify reviewer identity. SQLite saves staff assignments and feedback across restarts. Demo assignments stay in the browser tab. Use fictional names and notes only.

## Publishing portal messages

Select **Post status update** to write an editable Under review message. **Request documents** prepares an Action required message. Recording a decision opens a separate draft. Check its wording and approve the message before publication. Edits clear approval. A recorded decision stays private until posted. Published decisions are final in this demo.

## Storage and intake

The standalone office uses `.admissions-data/office.sqlite`. Configure a random `OFFICE_KEY` of at least 24 characters in the ignored `.env.local` to access staff records. This unencrypted prototype uses fictional data only. The public site uses a static snapshot and tab-local changes.

The trusted admissions portal backend can submit application metadata and transcript bytes together. This project supplies the database adapter and office UI only. No student sign-in or external portal is configured. The caller must authenticate the student and authorize access to the application ID. Use a unique ID for every submission. Duplicate IDs cannot overwrite a record. From this directory a backend using the same SQLite file can call

```js
import {vault} from './transcripts.mjs';
const files = vault('.admissions-data');
try {
  files.submitApplication({
    id:'application-2027-1001',name:'Jamie Lee',school:'North High',
    intendedMajor:'English',type:'txt',
    content:Buffer.from('Final transcript\nFall 2026\nEnglish | A | 1 credit\nCumulative GPA: 3.60'),
  });
  console.log(files.portalApplication('application-2027-1001'));
} finally {
  files.close();
}
```

Choose **Refresh queue** in staff mode. The portal backend can read `portalApplication(id)` again after staff post an update. Only the bundled fictional records qualify for simulated recommendations.

## Extracurricular activities

The fictional transcripts include school-reported activities. Select an organization in the officer view to highlight the original entry. The TXT reader recognizes a final section headed `Extracurricular activities`, with one line per activity in `Organization | Role | Dates | Description` format. The OpenAI activity checker receives just the activity lines in a separate run and checks for blank fields and repeated entries. The server validates its evidence against the source and uses a labeled local checklist when necessary. The academic extraction and portal workflows remain separate. For PDFs, verify activities in the original document.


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

## Automatic review of returned documents

After an officer posts **Request documents**, the authenticated portal backend calls the same SQLite adapter with the existing application ID and a unique submission ID. Use the same submission ID when retrying the same delivery.

```js
files.submitDocuments({
  id:'application-2027-1001',
  submissionId:'upload-002',
  type:'txt',
  content:Buffer.from('Final transcript\nFall 2026\nEnglish | A | 1 credit\nCumulative GPA: 3.60'),
});
```

Send a complete replacement transcript as TXT or PDF. The same call accepts an optional essay object with prompt and body and a teacherLetters array of objects with teacher, course and body. At least one document is required. Omitted documents remain on file. Only open staff applications whose latest published update requests documents can receive submissions.

The running office server processes queued work even when the dashboard is closed. Staff see a shared in-app alert when they next sign in or within about five seconds of completion on an active page. **Open review** loads the saved findings. **Mark read** dismisses the shared alert. Officers verify that the returned material satisfies their request and approve any new applicant-facing status. A notification never closes a review or releases a decision.

In the public demo, open **Ben Torres** and choose **Simulate corrected transcript**. The simulation uses a precomputed review in the current tab. The same control appears after a document request for Jordan Lee, Alex Morgan or Priya West.

### Compare returned documents

Open Ben Torres in the demo and choose **Simulate corrected transcript**. For a two-step example, open Jordan Lee, post a document request, then choose **Simulate grade only** followed by **Simulate corrected transcript**. The officer summary compares each return with the previous version. It distinguishes a newly available recommendation from a changed one. Final decisions and portal messages still require staff action.

After **Simulate grade only**, select **Review follow-up draft**. Check that Jordan’s draft requests the official transcript and omits the resolved grade. Edit the title or body, check the approval box, and choose **Post to demo portal**. Editing clears approval. Closing without posting leaves the original draft private. Completing the transcript removes the prompt.

### Document follow-ups

The dashboard opens with two fictional drafts for approval and four applicants with document gaps in a fresh demo. **Review draft** opens the editable portal message. **Open file** shows the underlying application. Posting clears the pending draft. Missing documents stay listed until the latest review clears them or an officer records a final decision. The two totals can overlap.

### Private OpenAI traces

Set `OFFICE_TRACING=metadata` in the standalone office environment and restart. Check `/health` for the configured mode. Open [Traces](https://platform.openai.com/traces) in the office key’s project and look for **Shea admissions**. Each live task produces a separate trace. The public static demo replays prepared results and sends no traces.

For these office-generated traces, only random trace and span IDs, a fixed workflow and agent role, timestamps and generic failure status are exported. No applicant ID, prompts, model outputs, response IDs or raw errors are attached. This setting concerns telemetry. The model still receives the data needed for its task. Export is best effort and independent of review completion. Set `OFFICE_TRACING=off` or `OPENAI_AGENTS_DISABLE_TRACING=1` and restart to stop exports.

## AI Performance demo

Choose **AI Performance → Demo** to explore 14 simulated reviews paired with existing fictional Fall 2027 decisions. Use **Decision overrides** to compare the recommendations and officer notes. Example ratings, review times and guidance statuses are read-only. They never write to Azure or enter agent memory. The [fixture](fixtures/performance.mjs) uses the same calculations as the live dashboard.

**Live** shows measured reviews and saved feedback. The tab opens in Demo when there is no live activity. Saving officer feedback switches the next visit to Live.
