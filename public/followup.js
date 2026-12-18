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

export function draftFor(items) {
  if (!items.length) throw new Error('Confirm at least one missing item.');
  return {
    subject:'Shea University — transcript follow-up',
    body:`Hello,

Thank you for submitting your transcript to Shea University. We couldn’t locate the following information in the copy we reviewed.

${items.map(item => '• ' + item).join('\n')}

Please contact your school to arrange for an updated transcript to be sent to Admissions. If the information is already on your transcript or your school doesn’t report it, please let us know so we can check your file. Please don’t email academic records or sensitive information.

Thank you,
Office of Admissions
Shea University`,
  };
}

export function emailLink({to,subject,body}, approved) {
  if (!approved || !/^[a-z0-9._+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(to) ||
      !subject.trim() || /[\r\n]/.test(subject) || !body.trim()) return '';
  return 'mailto:' + to + '?subject=' + encodeURIComponent(subject) +
    '&body=' + encodeURIComponent(body.replace(/\r?\n/g,'\r\n'));
}
