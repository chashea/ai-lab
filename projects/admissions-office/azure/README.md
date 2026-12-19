# Archived Azure deployment

The Container Apps deployment was retired. The current [Sites Worker and storage deployment](../cloud/README.md) uses a separate storage account and the [REST adapter](rest.mjs). The following notes document the former environment. Its resources and Entra registration have been removed.

The private office runs independently of the local server and the public, precomputed portfolio demo. In the Azure portal, open the container app in resource group `rg-shea-admissions` and use its application URL. Sign in as the designated Microsoft Entra account. A cold start may take a little time.

## Resources

The deployment uses East US 2. App Service quotas blocked Free and Basic, and the region did not allow a new Azure SQL server or PostgreSQL instance for this subscription.

- Azure Container Apps runs one Node 24 container on demand with 0.5 vCPU and 1 GiB of memory. The app scales between zero and one replicas. Requests and an open dashboard's periodic checks can keep it active.
- Azure Table Storage holds one JSON record per fictional applicant in the `applications` table. Workflow changes, draft approvals, recheck summaries and portal history share an ETag. A stale write requires a refresh. This small demo uses a single string property per row. Move long histories into separate entities before reaching the 64 KiB property limit.
- Private Blob Storage holds the original and corrected fictional transcripts. The office checks the bytes against the bundled examples before review. A separate private container holds hash-pinned application releases. Storage uses Standard LRS, HTTPS, Entra authorization and disabled shared keys.
- The runtime managed identity can read the dedicated vault and storage blobs, and update the application table. Key Vault holds `openai-api-key` and `entra-login`. Rotate the Entra application credential and update the vault before its expiration on December 19, 2027 at 04:35 UTC. Keep the previous credential valid until sign-in is verified.
- Container Apps authentication restricts the site to one tenant and one object ID. The server checks the platform-injected principal, rejects cross-origin writes and uses a process-only staff credential. Never expose this server directly without the enforcing authentication proxy.
- The hosted OpenAI agent, policy store and metadata-only application traces use the existing OpenAI project. Live model calls incur usage charges. Review, second-review and portal publication rules remain in the office service. A named reviewer does not gain a login.

## Update an existing deployment

Use Node 24 and Azure CLI signed in as the designated owner. Run these commands in `projects/admissions-office`, substituting the existing container app name. The connect command reconstructs ignored, non-secret release metadata. The cloud release does not require a local copy of the project API key.

```sh
npm ci
node azure/connect.mjs <container-app-name>
node azure/release.mjs status
node --test
node azure/release.mjs update
node azure/release.mjs status
```

Wait for the latest revision to become healthy and take traffic. Inspect the console for the read-only dependency check confirming the 26 rows, transcript access and saved agent. Check that unsigned browser requests redirect to Microsoft login and anonymous API requests fail. The `deploy`, `auth` and `open` operations are for initial provisioning after creating the resource group, identity, storage, vault and app registration. Existing releases use `update`.

For missing fictional fixtures only, run `node azure/seed.mjs <storage-account-name>`. This uses a fresh, in-memory fixture database. It creates missing rows and blobs without overwriting staff changes. Local staff records, developer configuration and credentials are excluded from releases. This deployment accepts only the bundled fictional documents. Simulating a return runs a fresh review and persists its result before the request completes. If the request fails before committing, refresh and check the current state before retrying.
