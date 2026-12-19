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
