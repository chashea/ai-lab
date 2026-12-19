// Staff transitions run on the server. The isolated demo uses the same rules in the tab.
export function pending(review) {
  return Boolean(review && !review.completedAt);
}

export function changeReview(previous, change, now = new Date().toISOString()) {
  const clean = value => typeof value === 'string' ? value.trim() : '';
  if (change.operation === 'assign') {
    if (previous?.completedAt) throw new Error('This second review is already complete.');
    const reviewer = clean(change.reviewer);
    const note = clean(change.note);
    if (!reviewer || reviewer.length > 100 || /[\r\n]/.test(reviewer)) {
      throw new Error('Enter a reviewer name of up to 100 characters.');
    }
    if (note.length > 1000) throw new Error('Keep the request within 1,000 characters.');
    return {reviewer,note,requestedAt:now};
  }
  if (!pending(previous)) throw new Error('There is no pending second review.');
  if (change.operation === 'cancel') return null;
  if (change.operation !== 'complete') throw new Error('Unknown review action.');
  const feedback = clean(change.feedback);
  if (!feedback || feedback.length > 1000) throw new Error('Enter feedback of up to 1,000 characters.');
  return {...previous,feedback,completedAt:now};
}

export function finalDecision(record,input) {
  if (record.decision || record.status !== 'Reviewed' || pending(record.secondReview)) {
    throw Error('Complete the transcript review before recording a single final decision.');
  }
  if (!['Admit','Waitlist','Deny'].includes(input.outcome) || input.confirmed !== true) {
    throw Error('Choose and confirm a staff decision.');
  }
  const reviewer = typeof input.reviewer === 'string' && input.reviewer.trim();
  const reason = typeof input.reason === 'string' && input.reason.trim();
  if (!reviewer || reviewer.length > 100 || !reason || reason.length > 1000) {
    throw Error('Enter your name and the basis for your decision.');
  }
  return {reviewer,reason,outcome:input.outcome,recordedAt:new Date().toISOString()};
}
