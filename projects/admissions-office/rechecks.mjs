import {missingItems,returnItems,returnDraft} from './public/followup.js';
import {createHash,randomUUID} from 'node:crypto';
import {review,compareSubmission} from './office.mjs';

export function createRechecks(db) {
  db.exec(`CREATE TABLE rechecks (
    seq INTEGER PRIMARY KEY, application_id TEXT NOT NULL REFERENCES transcripts(id) ON DELETE CASCADE,
    submission TEXT NOT NULL, digest TEXT NOT NULL, received TEXT NOT NULL, documents TEXT NOT NULL,
    previous_type TEXT NOT NULL, previous_content BLOB NOT NULL, previous_extras TEXT NOT NULL,
    lease TEXT, expires INTEGER, completed TEXT, result TEXT, acknowledged INTEGER NOT NULL DEFAULT 0,
    UNIQUE(application_id,submission)
  ) STRICT;
  CREATE INDEX recheck_latest ON rechecks(application_id,seq DESC);`);
}

function snapshot(report) {
  return {suggestion:report?.suggestion,admissions:report?.admissions ? {outcome:report.admissions.outcome} : null};
}

export function recheckStore(db) {
  const latest=db.prepare('SELECT seq,documents,received,completed,result,acknowledged FROM rechecks WHERE application_id=? ORDER BY seq DESC LIMIT 1');
  const transaction=fn=>{
    db.exec('BEGIN IMMEDIATE');
    try { const result=fn(); db.exec('COMMIT'); return result; }
    catch(error){db.exec('ROLLBACK');throw error;}
  };
  return {
    rememberReview(id,report) {
      db.prepare('INSERT OR REPLACE INTO initial_reviews VALUES(?,?)').run(id,JSON.stringify({...snapshot(report),gaps:missingItems(report)}));
    },
    previousReview(seq) {
      const row=db.prepare('SELECT previous_type,previous_content,previous_extras FROM rechecks WHERE seq=?').get(seq);
      const {essay,letters,review}=JSON.parse(row.previous_extras);
      return {doc:{type:row.previous_type,data:Buffer.from(row.previous_content).toString('base64'),
        essay,teacherLetters:letters},snapshot:snapshot(review)};
    },
    submitDocuments({id,submissionId,content,type='txt',essay,teacherLetters}) {
      const documents=[];
      const valid=(s,max)=>typeof s==='string' && s.trim() && s.length<=max;
      if (!valid(submissionId,120) || !valid(id,100)) throw Error('Application and submission IDs required.');
      if (content!==undefined) {
        if (!Buffer.isBuffer(content) || !content.length || !['txt','pdf'].includes(type) ||
            content.length>(type==='txt'?32000:2097152)) throw Error('Invalid transcript.');
        documents.push('Transcript');
      }
      if (essay!==undefined) {
        if (!valid(essay?.prompt,1000) || !valid(essay?.body,12000)) throw Error('Invalid essay.');
        documents.push('Essay');
      }
      if (teacherLetters!==undefined) {
        if (!Array.isArray(teacherLetters) || !teacherLetters.length || teacherLetters.length>5 ||
          teacherLetters.some(t=>!valid(t?.teacher,120)||!valid(t?.course,160)||!valid(t?.body,6000))) throw Error('Invalid references.');
        documents.push('Teacher references');
      }
      if (!documents.length) throw Error('Documents required.');
      const digest=createHash('sha256').update(JSON.stringify({type,essay,teacherLetters})).update(content??'').digest('hex');
      return transaction(()=>{
        const row=db.prepare("SELECT * FROM transcripts WHERE id=? AND scope='staff'").get(id);
        if (!row) throw Error('Unknown application.');
        const existing=db.prepare('SELECT digest,received FROM rechecks WHERE application_id=? AND submission=?').get(id,submissionId);
        if (existing) {
          if (existing.digest!==digest) throw Error('Submission ID already used.');
          return {received:existing.received,duplicate:true};
        }
        const request=db.prepare('SELECT kind FROM portal_updates WHERE application_id=? ORDER BY sequence DESC LIMIT 1').get(id);
        if (row.decision || request?.kind!=='followup') throw Error('No open document request.');
        const received=new Date().toISOString();
        const prior=latest.get(id);
        const saved=prior ? JSON.parse(prior.result) :
          JSON.parse(db.prepare('SELECT snapshot FROM initial_reviews WHERE application_id=?').get(id)?.snapshot ?? 'null');
        const previous={review:snapshot(saved),essay:db.prepare('SELECT prompt,body FROM student_essays WHERE transcript_id=?').get(id),
          letters:db.prepare('SELECT teacher,course,body FROM teacher_letters WHERE transcript_id=?').all(id)};
        db.prepare(`INSERT INTO rechecks(application_id,submission,digest,received,documents,previous_type,previous_content,previous_extras)
          VALUES(?,?,?,?,?,?,?,?)`).run(id,submissionId,digest,received,documents.join(', '),row.type,row.content,JSON.stringify(previous));
        if (essay) db.prepare('INSERT OR REPLACE INTO student_essays VALUES(?,?,?)').run(id,essay.prompt,essay.body);
        for (const letter of teacherLetters??[]) db.prepare('INSERT OR REPLACE INTO teacher_letters VALUES(?,?,?,?)').run(id,letter.teacher,letter.course,letter.body);
        db.prepare(`UPDATE transcripts SET content=?,type=?,status='Unreviewed',revision=revision+1 WHERE id=?`)
          .run(content??row.content,content?type:row.type,id);
        return {received,duplicate:false};
      });
    },
    recheck(id) {
      const r=latest.get(id);
      if (!r) return null;
      const {result,...meta}=r;
      return {...meta,report:JSON.parse(result)};
    },
    claimRecheck() {
      const lease=randomUUID();
      return db.prepare(`UPDATE rechecks SET lease=?,expires=? WHERE seq=(
        SELECT seq FROM rechecks r WHERE completed IS NULL AND (expires IS NULL OR expires<?)
          AND seq=(SELECT max(seq) FROM rechecks WHERE application_id=r.application_id)
        ORDER BY seq LIMIT 1) RETURNING application_id AS id,seq,lease`).get(lease,Date.now()+240000,Date.now());
    },
    finishRecheck({id,seq,lease},result) {
      return db.prepare(`UPDATE rechecks SET completed=?,result=?,lease=NULL WHERE seq=? AND lease=?
        AND seq=(SELECT max(seq) FROM rechecks WHERE application_id=?)`)
        .run(new Date().toISOString(),JSON.stringify(result),seq,lease,id).changes===1;
    },
    releaseRecheck:lease=>db.prepare('UPDATE rechecks SET expires=NULL,lease=NULL WHERE lease=?').run(lease),
    acknowledge:(id,seq)=>db.prepare('UPDATE rechecks SET acknowledged=1 WHERE application_id=? AND seq=? AND completed IS NOT NULL').run(id,seq),
  };
}

export function startRechecks(files,provider,interval=1500) {
  let active,closed=false;
  const controller=new AbortController();
  async function tick() {
    if (closed || active) return;
    try {
      active=files.claimRecheck();
      if (!active) return;
      const doc=files.load(active.id,true);
      const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(180000)]);
      let report;
      try {
        report=await review(doc,provider.generate,signal,provider.search,provider.checkActivities,provider.advise);
        if (provider.model) Object.assign(report,{model:provider.model,engine:provider.engine});
      } catch {
        if (closed) return;
        report=await review(doc,null,new AbortController().signal);
      }
      if (report.suggestion==='ready' && ((report.essay && !report.essay.findings) ||
          report.teacherLetters.some(entry=>!entry.quote))) {
        report.suggestion='manual';
        report.officerSummary='Review supplementary documents manually. Some excerpts could not be verified.';
      }
      report.comparison=await compareSubmission(files,active.seq,report);
      const items=returnItems(report);
      if (items.length && !closed && files.recheck(active.id)?.seq===active.seq) {
        let wording;
        if (provider.draft && !signal.aborted) {
          try { wording=await provider.draft(items,signal,true); }
          catch { if (closed) return; } // Preserve the review with a local draft.
        }
        if (closed) return;
        report.followupDraft=returnDraft(items,files.applicant(active.id,true),
          files.history(active.id).length,wording,provider.engine || 'OpenAI Agents SDK');
      }
      if (!closed) files.finishRecheck(active,report);
    } catch {
      if (!closed) console.error('Document re-review interrupted. Pending submissions will retry.');
    } finally { active=null; }
  }
  const timer=setInterval(tick,interval);
  timer.unref();
  void tick();
  return ()=>{
    closed=true;
    clearInterval(timer);
    controller.abort();
    if (active) files.releaseRecheck(active.lease);
  };
}
