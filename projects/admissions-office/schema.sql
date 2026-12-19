CREATE TABLE transcripts (
  id TEXT PRIMARY KEY NOT NULL,
  scope TEXT NOT NULL DEFAULT 'staff' CHECK(scope IN ('demo','staff')),
  applicant_name TEXT NOT NULL,
  email TEXT NOT NULL,
  school TEXT NOT NULL,
  received_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  type TEXT NOT NULL CHECK(type IN ('txt','pdf')),
  content BLOB NOT NULL CHECK(length(content) BETWEEN 1 AND CASE type WHEN 'txt' THEN 32000 ELSE 2097152 END),
  status TEXT NOT NULL DEFAULT 'Unreviewed' CHECK(status IN ('Unreviewed','Reviewed','Follow-up')),
  revision INTEGER NOT NULL DEFAULT 0,
  second_review TEXT CHECK(json_valid(second_review))
) STRICT;
CREATE INDEX inbox ON transcripts(scope,received_at DESC,id);
CREATE TABLE mail_events (
  transcript_id TEXT NOT NULL REFERENCES transcripts(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL,
  attempted_at TEXT NOT NULL,
  event TEXT NOT NULL CHECK(json_valid(event)),
  PRIMARY KEY(transcript_id,message_id,attempted_at)
) STRICT;
CREATE INDEX history ON mail_events(transcript_id,attempted_at DESC);
-- Migration from version 1 is applied by initialize() in transcripts.mjs.
