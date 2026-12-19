import {decisionLetter} from './public/followup.js';

export function initializePortal(db,cohort) {
  db.exec(`CREATE TABLE portal_updates (
    sequence INTEGER PRIMARY KEY,
    application_id TEXT NOT NULL REFERENCES transcripts(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK(kind IN ('update','followup','decision')),
    status TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, outcome TEXT,
    posted_at TEXT NOT NULL
  ) STRICT;
  CREATE INDEX portal_history ON portal_updates(application_id,sequence DESC);
  CREATE UNIQUE INDEX one_release ON portal_updates(application_id) WHERE kind='decision';
  CREATE VIEW applicant_portal AS SELECT t.id AS application_id,t.received_at,
    COALESCE(u.status,'Application received') AS status,u.posted_at,u.subject,u.body
    FROM transcripts t LEFT JOIN portal_updates u ON u.sequence=(
      SELECT max(sequence) FROM portal_updates WHERE application_id=t.id)
    WHERE t.scope='staff';`);
  // Only the known fictional examples get sample publication history.
  const seed=db.prepare(`INSERT INTO portal_updates(application_id,kind,status,subject,body,outcome,posted_at)
    SELECT id,?,?,?,?,?,? FROM transcripts WHERE id=? AND scope='demo' AND applicant_name=? AND school=?`);
  for (const r of cohort) {
    if (!r.publishedAt) continue;
    const outcome=r.decision?.outcome;
    const draft=outcome ? decisionLetter(outcome,r) : {
      subject:'Transcript update requested',
      body:'Please upload an official transcript with all grades in your admissions portal.'};
    seed.run(outcome?'decision':'followup',outcome?portalDecision(outcome):'Action required',
      draft.subject,draft.body,outcome??null,r.publishedAt,r.id,r.name,r.school);
  }
}

export const portalDecision=outcome=>({Admit:'Admitted',Waitlist:'Waitlisted',Deny:'Denied'})[outcome];

// Trusted server integration only. The calling portal authenticates the student and binds the application ID.
export function portalStore(db) {
  const receive=db.prepare(`INSERT INTO transcripts(id,scope,applicant_name,email,school,type,content,intended_major,sat,act)
    VALUES(?,'staff',?,?,?,?,?,?,?,?)`);
  const read=db.prepare('SELECT * FROM applicant_portal WHERE application_id=?');
  const history=db.prepare(`SELECT kind,status,subject,body,outcome,posted_at AS postedAt
    FROM portal_updates WHERE application_id=? ORDER BY sequence DESC`);
  const publish=db.prepare(`INSERT INTO portal_updates(application_id,kind,status,subject,body,outcome,posted_at)
    SELECT id,?,?,?,?,?,? FROM transcripts WHERE id=? AND scope='staff' AND revision=?
      AND NOT EXISTS (SELECT 1 FROM portal_updates WHERE application_id=? AND kind='decision')`);
  const advance=db.prepare("UPDATE transcripts SET revision=revision+1 WHERE id=? AND scope='staff'");
  return {
    submitApplication({id,name,school,email='',intendedMajor=null,sat=null,act=null,type='txt',content}) {
      if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id) || typeof id!=='string' || !name?.trim() || !school?.trim() ||
          !['txt','pdf'].includes(type) || !Buffer.isBuffer(content)) throw Error('Invalid portal application.');
      receive.run(id,name,email,school,type,content,intendedMajor,sat,act);
      return read.get(id);
    },
    portalApplication(id) {
      const current=read.get(id);
      return current && {...current,messages:history.all(id)};
    },
    history:id=>history.all(id),
    publish(id,revision,event) {
      db.exec('BEGIN IMMEDIATE');
      try {
        const {kind,status,subject,body,outcome}=event;
        const result=publish.run(kind,status,subject,body,outcome??null,new Date().toISOString(),id,revision,id);
        if (result.changes) advance.run(id);
        db.exec('COMMIT');
        return result.changes===1;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
  };
}
