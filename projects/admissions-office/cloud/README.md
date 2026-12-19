# Private dashboard deployment

The [owner-only Site](https://shea-office.cshea15.chatgpt.site/) hosts the interface and Worker. Keep its audience owner-only. The API checks the Sites user identity, request origin and custom header. Expanding the audience would give every signed-in viewer staff access. The public demo is separate.

## Storage and credentials

The Azure resource group `rg-shea-office-storage` contains one Standard LRS StorageV2 account in East US 2. Anonymous blob access and shared key authorization are disabled. HTTPS endpoints accept authorized requests from the Sites Worker. The dedicated single-tenant Entra application has Storage Table Data Contributor on the `applications` table and Storage Blob Data Reader on the `transcripts` container. Resubmissions select preloaded fictional versions. New files require a separate authorized writer.

Configure all of these values as private Sites secrets. Never put them in browser code, the build directory or Git.

- `SHEA_STORAGE`, `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`
- `OPENAI_API_KEY`, `OFFICE_HOSTED_AGENT_ID`, `OFFICE_POLICY_STORE_ID`, `OFFICE_AI_MODEL`

Rotate the Entra credential before December 19, 2027. Add a replacement credential to the same registration, update the Site secret, redeploy, verify access and then retire the previous credential.

## Build and verify

From the admissions-office directory, install the locked packages and esbuild 0.25.12 as a build tool. Open the existing Site source checkout through Sites. Pass that checkout to the builder.

```sh
npm ci
npm install --no-save --package-lock=false esbuild@0.25.12
node cloud/build.mjs /path/to/site-checkout
(cd /path/to/site-checkout && node check.mjs)
```

The builder embeds the browser assets, policy text and fictional document fingerprints. Package the generated checkout with the Sites workflow and deploy privately. Keep the original project ID. The older build-site.mjs script is for the retired loopback deployment only.

With authenticated private access, POST JSON to `/api/check` from the Site origin with `X-Shea-Office: 1`. The action `check` verifies the directory, one blob and policy search. The optional actions `verifyReview` and `verifyAgent` run billable fictional review and draft checks, respectively. They do not save changes. The regular `/api/office` endpoint requires an authenticated visitor.

## One-time migration

The original Mac database remains an offline snapshot. With the Azure CLI signed in to the intended account, `node cloud/migrate.mjs ACCOUNT --copy` inserts missing records and files only. It checks the complete fictional cohort and compares every entity and file. Omit `--copy` to compare only. Expect differences once officers edit live records. Never use this as a sync job.

## AI Performance and approved guidance

Run `node cloud/setup-memory.mjs` once with the office configuration. The ignored `.admissions-data/memory.json` records the separate guidance store identifier. Configure it as the private Site secret `OFFICE_GUIDANCE_STORE_ID` before deployment. Keep the policy and guidance identifiers distinct.

The Worker stores feedback under partition `feedback27` in the existing applications table. Each entry is keyed by a server-issued review ID and records the review snapshot, timestamp, actor, officer assessment, extraction check, private note and optional reminder ID. The approval action indexes a fixed, versioned passage from guidance.mjs. No applicant, officer notes, location, decision rationale or second review is uploaded to that index. The original review still sends selected application inputs to the hosted agent.

The server checks the current approval state, file ID, version, filename, exact passage and retrieved policy before supplying guidance to the associated agent role. A retired reminder is excluded on subsequent lookups even if file deletion is delayed. A cached resubmission retains its original review. Changes apply to new runs only. The private Site has one owner, so proposing and approving are separate actions available to the same account.

The review panel records the reminders supplied to the model. This does not establish causality. Agreement uses only paired pre-decision AI recommendations and recorded human outcomes. Extraction accuracy is the fraction of officer-checked transcripts marked entirely correct. Timing uses the latest measured AI review for each application. These are descriptive demo metrics, not evidence of admission quality or fairness.

The `verifyMemory` action on the private check endpoint reports the store status and feedback count without exposing notes. Run `node --test feedback.test.mjs` for the approval, retrieval, retirement and reporting tests.
