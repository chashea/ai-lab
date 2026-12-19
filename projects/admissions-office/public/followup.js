// Only include missing fields, never grade values, source excerpts or internal review notes.
export function missingItems({ rows, gpa, text, mode }) {
  const suggestions = new Set();
  if (rows.length && !/\d/.test(gpa) && mode !== 'Manual PDF review') {
    suggestions.add('Cumulative GPA, if your school reports one');
  }
  if (/\bunofficial\b/i.test(text)) suggestions.add('An official copy of your transcript');
  const labels = {term:'Academic term',course:'Course title',grade:'Grade',credits:'Credits'};
  for (const row of rows) {
    const context = [row.course, row.term].map(v => v.trim()).filter(Boolean).join(', ');
    for (const [field,label] of Object.entries(labels)) {
      if (!row[field].trim()) suggestions.add(context ? label + ' for ' + context : label);
    }
  }
  return [...suggestions];
}

export function validEmail(value) {
  if (typeof value !== 'string' || value.length > 254 || /[\r\n]/.test(value)) return false;
  return /^[a-z0-9_+-]+(?:\.[a-z0-9_+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(value);
}

export function draftFor(items, applicant, wording) {
  const intro = wording?.intro?.trim() || 'Thank you for submitting your transcript to Shea University. We couldn’t locate the following information in the copy we reviewed.';
  let action = 'Please contact your school to arrange for an updated transcript to be sent to Admissions.';
  if (wording?.nextStep === 'clarify' && items.length === 1 && items[0].startsWith('Cumulative GPA')) {
    action = 'Please check with your school about whether it reports cumulative GPA.';
  }
  if (wording?.nextStep === 'official' && items.includes('An official copy of your transcript')) {
    action = 'Please ask your school to send an official transcript with the requested information directly to Admissions.';
  }
  if (!items.length) throw new Error('Confirm at least one missing item.');
  return {
    to:applicant?.email || '',
    subject:'Shea University — transcript follow-up',
    body:`Hello${applicant?.name ? ' ' + applicant.name : ''},

${intro}

${items.map(item => '• ' + item).join('\n')}

${action} If the information is already on your transcript or your school doesn’t report it, please let us know so we can check your file. Please don’t email academic records or sensitive information.

Thank you,
Office of Admissions
Shea University`,
  };
}

export function approvedDraft({to,subject,body},approved) {
  return approved === true && validEmail(to) && typeof subject === 'string' &&
    subject.length <= 160 && !!subject.trim() && !/[\r\n]/.test(subject) &&
    typeof body === 'string' && body.length <= 6000 && !!body.trim();
}

const letters = {
  Admit:{
    label:'Acceptance',
    statement:'Congratulations! We are pleased to offer you admission to Shea University for Fall 2027.',
    closing:'We look forward to welcoming you to the Shea community.',
  },
  Waitlist:{
    label:'Waitlist',
    statement:'We have placed you on the waitlist for Fall 2027 at Shea University. A place on the waitlist does not guarantee admission.',
    closing:'We appreciate your patience and continued interest in Shea University.',
  },
  Deny:{
    label:'Denial',
    statement:'After reviewing your application, we regret that we are unable to offer you admission to Shea University for Fall 2027.',
    closing:'We recognize the effort you put into your application and wish you well in your studies.',
  },
};

export function decisionLetter(outcome,applicant,wording) {
  if (!Object.hasOwn(letters,outcome)) throw Error('Unknown final decision.');
  const {statement,closing,label} = letters[outcome];
  return {
    to:applicant.email,subject:'Your Fall 2027 application to Shea University',label,
    body:[`Dear ${applicant.name},`, 'Thank you for applying to Shea University.',statement,
      wording?.closing || closing,'Sincerely,\nOffice of Admissions\nShea University'].join('\n\n'),
  };
}

export function matchesDecision(outcome,body) {
  if (!Object.hasOwn(letters,outcome) || typeof body !== 'string') return false;
  const lines = body.split(/\r?\n/);
  return Object.entries(letters).every(([key,{statement}])=>
    key===outcome ? lines.includes(statement) : !body.includes(statement));
}
