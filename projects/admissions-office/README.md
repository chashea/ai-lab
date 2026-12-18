# Shea University Admissions Office

Start the server from the repository root using the [setup instructions](../../README.md#run-locally).

The admissions workflow is staff-facing. Open [/office](http://127.0.0.1:3000/office) and select Birch County College. Check the missing Public Speaking grade against the source. Choose **Draft applicant email**, select the confirmed issue, review the personalized draft and approve it. **Simulate send** records the time in this tab without contacting a mail service. The demo and authenticated inbox are separate. Use **Add transcript** to enter a fictional name and email and add a TXT or PDF. The old /admissions bookmark redirects to /office.

## Live sending

In the ignored .env.local file configure OFFICE_KEY (a random secret of at least 24 characters), RESEND_API_KEY and RESEND_FROM (one bare email address on a verified sending domain). Restart the server and use **Staff sign in**. The **Live email via Resend** label and **Send email** button indicate real email submission. Model settings and mail settings are independent. See the [Resend API](https://resend.com/docs/api-reference/emails/send-email).

Review the address independently. The site does not verify ownership. Edits clear approval. The server requires staff access and explicit approval, and sends only the approved address, subject and plain text with the configured sender. A sent timestamp means the server received an acceptance ID from Resend. It does not establish inbox delivery. Check Resend for unconfirmed attempts before retrying. Identical messages for the same record reuse a request key and confirmed sends are suppressed.

## Storage and scope

Use fictional records only. Model-backed extraction submits the selected document to the configured AI provider. Contact fields entered separately are excluded from the model request. Offline TXT parsing expects term headings like Fall 2026 and rows in course | grade | credits format. Without a PDF-capable provider, review PDFs manually. Staff decide how to handle alerts.

Files and staff email history are stored unencrypted in .admissions-data outside the static file allowlist. The log records the recipient, subject, timestamps, status, content hash and provider ID when available, omitting the message body. Access expires after one hour. Cleanup runs at startup and every minute. Deleting a file removes its local history. Resend has its own retention. Review statuses are in memory for staff and session storage for the demo. Use a single server process for this local prototype. Before using real records, replace the shared key with institutional sign-in and role-based authorization, protect uploads and logs, and establish audit, retention and rate-limit policies.
