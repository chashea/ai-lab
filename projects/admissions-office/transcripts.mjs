import {cohort} from './fixtures/cohort.mjs';
import {DatabaseSync} from 'node:sqlite';
import {mkdirSync,readFileSync} from 'node:fs';
import {readdir,stat,unlink} from 'node:fs/promises';
import {join} from 'node:path';

const read = path => readFileSync(new URL(path,import.meta.url));
const scope = staff => staff ? 'staff' : 'demo';
const decode = row => ({...row,decision:JSON.parse(row.decision),secondReview:JSON.parse(row.secondReview)});

const examples = JSON.parse(read('./fixtures/records.json')).map(record=>({
  ...record,content:read('./fixtures/'+record.file),
}));

function initialize(db) {
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; BEGIN IMMEDIATE');
  try {
    const version = db.prepare('PRAGMA user_version').get().user_version;
    if (version === 0) {
      db.exec(read('./schema.sql').toString());
    }
    if (version < 3) {
      const insert = db.prepare(`INSERT INTO transcripts(id,scope,applicant_name,email,school,type,content,received_at)
        VALUES(?,?,?,?,?,'txt',?,?) ON CONFLICT(id) DO NOTHING`);
      const received = new Date().toISOString();
      for (const {id,name,email,school,content} of examples) {
        if (version && !['sample-4','sample-5'].includes(id)) continue;
        insert.run(id,'demo',name,email,school,content,received);
        insert.run('staff-'+id,'staff',name,email,school,content,received);
      }

    }
    if (version < 2) {
      db.exec('ALTER TABLE transcripts ADD COLUMN decision TEXT CHECK(decision IS NULL OR json_valid(decision)); PRAGMA user_version=2');
    }
    if (version < 4) {
      const insert = db.prepare(`INSERT INTO transcripts(id,scope,applicant_name,email,school,type,content,
        received_at,status,second_review,decision) VALUES(?,'demo',?,?,?,'txt',?,?,?,?,?) ON CONFLICT(id) DO NOTHING`);
      const log = db.prepare('INSERT INTO mail_events VALUES(?,?,?,?)');
      for (const r of cohort) {
        const {changes} = insert.run(r.id,r.name,r.email,r.school,r.content,r.receivedAt,r.status,
          JSON.stringify(r.secondReview),r.decision ? JSON.stringify(r.decision) : null);
        if (changes && r.mail) log.run(r.id,r.mail.id,r.mail.attemptedAt,JSON.stringify(r.mail));
      }
      db.exec('PRAGMA user_version=4');
    } else if (version !== 4) throw new Error('Unsupported office database version');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    db.close();
    throw error;
  }
}

// Preserve the one-hour cleanup policy for files from the previous upload UI.
const valid = token => typeof token === 'string' && /^[a-f0-9]{64}$/.test(token);
const lifetime = 3600000;

function expireLegacyUploads(dir) {
  async function purge() {
    const names = await readdir(dir).catch(() => []);
    for (const name of names) {
      if (/^[a-f0-9]{64}\.mail$/.test(name)) {
        const exists = await stat(join(dir,name.slice(0,-5))).catch(e => {
          if (e.code !== 'ENOENT') return true;
        });
        if (!exists) await unlink(join(dir,name)).catch(() => {});
        continue;
      }
      if (!valid(name)) continue;
      const file = join(dir,name);
      const info = await stat(file).catch(() => null);
      if (info && Date.now() - info.mtimeMs >= lifetime) {
        await unlink(file).catch(() => {});
        await unlink(file+'.mail').catch(() => {});
      }
    }
  }
  const timer = setInterval(purge,60000);
  timer.unref();
  void purge();
  return timer;
}

export function vault(dir = '.admissions-data') {
  if (dir !== ':memory:') mkdirSync(dir,{recursive:true,mode:0o700});
  const db = new DatabaseSync(dir === ':memory:' ? dir : join(dir,'office.sqlite'));
  initialize(db);
  const timer = dir === ':memory:' ? undefined : expireLegacyUploads(dir);
  const list = db.prepare(`SELECT id,applicant_name AS name,school,type,received_at AS receivedAt,
    status,revision,CASE WHEN decision IS NOT NULL THEN json_object('outcome',json_extract(decision,'$.outcome')) END AS decision,second_review AS secondReview,
    (SELECT json_object('state',json_extract(event,'$.state'),'sentAt',json_extract(event,'$.sentAt'),
      'attemptedAt',attempted_at) FROM mail_events
      WHERE transcript_id=t.id AND json_extract(event,'$.outcome')=json_extract(t.decision,'$.outcome')
      ORDER BY attempted_at DESC,rowid DESC LIMIT 1) AS decisionMail,
    (SELECT max(json_extract(event,'$.sentAt')) FROM mail_events WHERE transcript_id=t.id) AS lastMail
    FROM transcripts t WHERE scope=? ORDER BY received_at DESC,id`);
  const lookup = db.prepare('SELECT applicant_name AS name,email FROM transcripts WHERE id=? AND scope=?');
  const document = db.prepare('SELECT type,content,applicant_name,email,school FROM transcripts WHERE id=? AND scope=?');
  const workflow = db.prepare('SELECT status,revision,decision,second_review AS secondReview FROM transcripts WHERE id=? AND scope=?');
  const update = db.prepare(`UPDATE transcripts SET status=?,revision=revision+1,second_review=?,decision=?
    WHERE id=? AND scope='staff' AND revision=?`);
  const history = db.prepare('SELECT event FROM mail_events WHERE transcript_id=? ORDER BY attempted_at DESC,rowid DESC');
  const log = db.prepare(`INSERT INTO mail_events VALUES(?,?,?,?)
    ON CONFLICT(transcript_id,message_id,attempted_at) DO UPDATE SET event=excluded.event`);
  return {
    close:()=>{ clearInterval(timer); db.close(); },
    list:staff=>list.all(scope(staff)).map(row=>({...decode(row),decisionMail:JSON.parse(row.decisionMail)})),
    applicant:(id,staff)=>lookup.get(id,scope(staff)),
    load(id,staff) {
      const row = document.get(id,scope(staff));
      const fictional = row.type === 'txt' && (staff ? examples : examples.concat(cohort)).some(p=>
        id === (staff ? 'staff-' : '')+p.id && p.name === row.applicant_name &&
        p.email === row.email && p.school === row.school && p.content.equals(row.content));
      return {type:row.type,data:Buffer.from(row.content).toString('base64'),fictional};
    },
    workflow:(id,staff=true)=>decode(workflow.get(id,scope(staff))),
    setWorkflow:(id,state)=>update.run(state.status,JSON.stringify(state.secondReview),JSON.stringify(state.decision),id,state.revision-1).changes === 1,
    history:id=>history.all(id).map(row=>JSON.parse(row.event)),
    log:(id,event)=>log.run(id,event.id,event.attemptedAt,JSON.stringify(event)),
  };
}
