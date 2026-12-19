import {fixtureGaps} from './office.mjs';
import {gapLabels} from './public/dashboard.js';
import {createRechecks,recheckStore} from './rechecks.mjs';
import {initializePortal,portalStore} from './portal.mjs';
import {expandRecord} from './fixtures/academics.mjs';
import {seedEssays} from './essays.mjs';
import {seedLetters} from './teachers.mjs';
import {labelCourses} from './fixtures/levels.mjs';
import {activities} from './fixtures/activities.mjs';
import {appendActivities} from './activities.mjs';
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

const majors = JSON.parse(read('./fixtures/majors.json'));
const enriched = [...examples,...cohort].map(record=>({
  ...record,content:appendActivities(record.content,activities[record.id]),previous:record.content,
}));

const labeled = enriched.map(r=>({...r,content:labelCourses(r.id,r.content)}));

const expanded = labeled.map(expandRecord);
const demoItems=new Map(expanded.map(r=>[r.id,fixtureGaps(r.content.toString())]));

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
      for (const r of cohort) {
        insert.run(r.id,r.name,r.email,r.school,r.content,r.receivedAt,r.status,
          JSON.stringify(r.secondReview),r.decision ? JSON.stringify(r.decision) : null);
      }
      db.exec('PRAGMA user_version=4');
    }
    if (version < 5) {
      // Update only unmodified fictional source files, preserving all workflow and publication history.
      const update = db.prepare(`UPDATE transcripts SET content=? WHERE id=? AND scope=? AND type='txt'
        AND applicant_name=? AND email=? AND school=? AND content=?`);
      for (const r of enriched) {
        update.run(r.content,r.id,'demo',r.name,r.email,r.school,r.previous);
        if (r.id.startsWith('sample-')) update.run(r.content,'staff-'+r.id,'staff',r.name,r.email,r.school,r.previous);
      }
      db.exec('PRAGMA user_version=5');
    }
    if (version < 6) {
      db.exec('ALTER TABLE transcripts ADD COLUMN intended_major TEXT');
      const update = db.prepare(`UPDATE transcripts SET intended_major=? WHERE id=? AND scope=?
        AND applicant_name=? AND email=? AND school=? AND content=?`);
      for (const r of enriched) {
        update.run(majors[r.id],r.id,'demo',r.name,r.email,r.school,r.content);
        if (r.id.startsWith('sample-')) update.run(majors[r.id],'staff-'+r.id,'staff',r.name,r.email,r.school,r.content);
      }
      db.exec('PRAGMA user_version=6');
    }
    if (version < 7) {
      const update = db.prepare(`UPDATE transcripts SET content=? WHERE id=? AND scope=? AND type='txt'
        AND applicant_name=? AND email=? AND school=? AND content=? AND intended_major=? AND decision IS NULL`);
      for (const r of enriched) {
        const next = labelCourses(r.id,r.content);
        if (next===r.content) continue;
        update.run(next,r.id,'demo',r.name,r.email,r.school,r.content,majors[r.id]);
        if (r.id.startsWith('sample-')) update.run(next,'staff-'+r.id,'staff',r.name,r.email,r.school,r.content,majors[r.id]);
      }
      db.exec('PRAGMA user_version=7');
    }
    if (version < 8) {
      seedLetters(db,labeled);
      db.exec('PRAGMA user_version=8');
    }
    if (version < 9) {
      seedEssays(db,labeled);
      db.exec('PRAGMA user_version=9');
    }
    if (version < 10) {
      db.exec(`ALTER TABLE transcripts ADD COLUMN sat INTEGER CHECK(sat BETWEEN 400 AND 1600 AND sat%10=0);
        ALTER TABLE transcripts ADD COLUMN act INTEGER CHECK(act BETWEEN 1 AND 36);`);
      const update=db.prepare(`UPDATE transcripts SET content=?,sat=?,act=? WHERE id=? AND scope=? AND type='txt'
        AND applicant_name=? AND email=? AND school=? AND content=? AND intended_major=?
        AND (scope='demo' OR decision IS NULL)`);
      for (const [index,r] of expanded.entries()) {
        const add=(id,scope)=>update.run(r.content,r.sat,r.act,id,scope,r.name,r.email,r.school,labeled[index].content,majors[r.id]);
        add(r.id,'demo');
        if (r.id.startsWith('sample-')) add('staff-'+r.id,'staff');
      }
      db.exec('PRAGMA user_version=10');
    }
    if (version < 11) {
      // Existing databases have already run the cohort and supplementary-document seeds.
      const insert=db.prepare(`INSERT INTO transcripts(id,scope,applicant_name,email,school,type,content,
        received_at,intended_major,sat,act) VALUES(?,'demo',?,?,?,'txt',?,?,?,?,?) ON CONFLICT(id) DO NOTHING`);
      const added=expanded.filter(r=>['fall27-20','fall27-21'].includes(r.id) &&
        insert.run(r.id,r.name,r.email,r.school,r.content,r.receivedAt,majors[r.id],r.sat,r.act).changes);
      if (added.length) {
        seedLetters(db,added);
        seedEssays(db,added);
      }
      db.exec('PRAGMA user_version=11');
    }
    if (version < 12) {
      initializePortal(db,cohort);
      db.exec('PRAGMA user_version=12');
    }
    if (version < 13) {
      createRechecks(db);
      db.exec('PRAGMA user_version=13');
    }
    if (version < 14) {
      db.exec(`CREATE TABLE initial_reviews (
        application_id TEXT PRIMARY KEY REFERENCES transcripts(id) ON DELETE CASCADE,
        snapshot TEXT NOT NULL CHECK(json_valid(snapshot))
      ) STRICT;
      PRAGMA user_version=14`);
    }
    if (version < 15) {
      db.exec(`CREATE TABLE followup_drafts (
        application_id TEXT PRIMARY KEY REFERENCES transcripts(id) ON DELETE CASCADE,
        submission_seq INTEGER NOT NULL, post_count INTEGER NOT NULL,
        draft TEXT NOT NULL CHECK(json_valid(draft))
      ) STRICT;
      PRAGMA user_version=15`);
    } else if (version !== 15) throw new Error('Unsupported office database version');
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
  const list = db.prepare(`SELECT id,applicant_name AS name,school,intended_major AS intendedMajor,sat,act,type,received_at AS receivedAt,
    status,revision,CASE WHEN decision IS NOT NULL THEN json_object('outcome',json_extract(decision,'$.outcome')) END AS decision,second_review AS secondReview,
    (SELECT json_object('kind',kind,'status',status,'postedAt',posted_at,'outcome',outcome)
      FROM portal_updates WHERE application_id=t.id ORDER BY sequence DESC LIMIT 1) AS portal,
    (SELECT count(*) FROM portal_updates WHERE application_id=t.id) AS posts,
    (SELECT json_extract(snapshot,'$.gaps') FROM initial_reviews WHERE application_id=t.id) AS initialGaps,
    (SELECT json_object('seq',submission_seq,'posts',post_count) FROM followup_drafts WHERE application_id=t.id) AS manual,
    (SELECT json_object('seq',seq,'documents',documents,'received',received,'completed',completed,
      'acknowledged',acknowledged,'gaps',json_extract(result,'$.comparison.missing'),
      'draftPosts',json_extract(result,'$.followupDraft.historyCount'),'route',json_extract(result,'$.suggestion'))
      FROM rechecks WHERE application_id=t.id ORDER BY seq DESC LIMIT 1) AS recheck
    FROM transcripts t WHERE scope=? ORDER BY received_at DESC,id`);
  const lookup = db.prepare('SELECT applicant_name AS name FROM transcripts WHERE id=? AND scope=?');
  const resubmitted=db.prepare('SELECT 1 FROM rechecks WHERE application_id=? LIMIT 1');
  const document = db.prepare('SELECT type,content,applicant_name,email,school,intended_major,sat,act FROM transcripts WHERE id=? AND scope=?');
  const workflow = db.prepare('SELECT status,revision,decision,second_review AS secondReview FROM transcripts WHERE id=? AND scope=?');
  const update = db.prepare(`UPDATE transcripts SET status=?,revision=revision+1,second_review=?,decision=?
    WHERE id=? AND scope='staff' AND revision=?`);
  const essay = db.prepare('SELECT prompt,body FROM student_essays WHERE transcript_id=?');
  const teachers = db.prepare('SELECT teacher,course,body FROM teacher_letters WHERE transcript_id=? ORDER BY teacher');
  return {
    close:()=>{ clearInterval(timer); db.close(); },
    list:staff=>list.all(scope(staff)).map(({posts,manual,initialGaps,...row})=>{
      const check=JSON.parse(row.recheck), saved=JSON.parse(manual);
      const gaps=check ? check.gaps : JSON.parse(initialGaps);
      const approval=Boolean(!row.decision && (check?.draftPosts===posts ||
        (saved?.seq===(check?.seq ?? 0) && saved.posts===posts)));
      if (check) { delete check.gaps; delete check.draftPosts; }
      return {...decode(row),portal:JSON.parse(row.portal),recheck:check,approval,
        gaps:gapLabels(gaps || []),...(!staff && {demoItems:demoItems.get(row.id) || []})};
    }),
    saveDraft(id,seq,posts,draft) {
      db.prepare('INSERT OR REPLACE INTO followup_drafts VALUES(?,?,?,?)').run(id,seq,posts,JSON.stringify(draft));
    },
    savedDraft(id,seq,posts) {
      const row=db.prepare('SELECT draft FROM followup_drafts WHERE application_id=? AND submission_seq=? AND post_count=?')
        .get(id,seq,posts);
      return row && JSON.parse(row.draft);
    },
    applicant:(id,staff)=>lookup.get(id,scope(staff)),
    load(id,staff) {
      const row = document.get(id,scope(staff));
      const fictional = row.type === 'txt' && !resubmitted.get(id) && expanded.some(p=>(!staff || p.id.startsWith('sample-')) &&
        id === (staff ? 'staff-' : '')+p.id && p.name === row.applicant_name &&
        p.email === row.email && p.school === row.school && majors[p.id]===row.intended_major && p.content.equals(row.content));
      return {type:row.type,data:Buffer.from(row.content).toString('base64'),fictional,intendedMajor:row.intended_major,
        scores:fictional ? {sat:row.sat,act:row.act} : {},
        teacherLetters:teachers.all(id),essay:essay.get(id) ?? null};
    },
    workflow:(id,staff=true)=>decode(workflow.get(id,scope(staff))),
    setWorkflow:(id,state)=>update.run(state.status,JSON.stringify(state.secondReview),JSON.stringify(state.decision),id,state.revision-1).changes === 1,
    ...portalStore(db),
    ...recheckStore(db),
  };
}
