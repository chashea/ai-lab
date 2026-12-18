// Fictional undergraduate catalog. Keep application steps and answers together.
export function guide(path) {
  const first = path === 'First-year';
  const date = first ? 'January 15' : 'March 15';
  return {
    deadline: ['Application deadline', `Submit your ${path.toLowerCase()} application and all documents by ${date}, 2027 at 11:59 p.m. Eastern for fall 2027 entry.`],
    application: ['Start your application', 'Create an applicant portal account, select Fall 2027 and choose a major. You can select Undecided. Save your draft before leaving the portal.'],
    transcript: first
      ? ['High school transcript', 'Ask your school counselor to send your official high school transcript directly to Admissions. Include your current senior-year courses.']
      : ['College transcripts', 'Request official transcripts from every college you attended, even for courses you withdrew from. Have each registrar send them directly to Admissions.'],
    essay: first
      ? ['Personal essay', 'Write 250–500 words about an experience that changed your perspective. Upload your essay as a PDF in the applicant portal.']
      : ['Transfer statement', 'Upload a 250–500 word statement explaining your reasons for transferring and your academic goals.'],
    reference: first
      ? ['Teacher recommendation', 'Invite one teacher through the portal. Your teacher must submit the letter before the application deadline.']
      : ['Transfer credits', 'Recommendations are optional. After admission, the registrar reviews courses with grades of C or better for transfer credit. Keep your syllabi for that review.'],
    fee: ['Application fee', 'Pay the $40 application fee or request a need-based waiver in the portal before submitting. You can submit while a waiver request is pending.'],
    submit: ['Submit and track', 'Review your entries, press Submit and save the confirmation. Check the portal for missing materials. Allow five business days for documents to appear.'],
    tests: ['Test scores', 'SAT and ACT scores are optional for fall 2027. Leaving them out will not affect scholarship consideration.'],
    aid: ['Scholarships', 'All on-time applicants receive automatic merit scholarship consideration. No separate scholarship essay is required.'],
    decision: ['Decision notification', `Check the portal for your decision by ${first ? 'April 1' : 'May 1'}, 2027. Admissions will send an email when your decision is available.`],
    path: ['Applicant type', 'Choose First-year if you have only earned college credits during high school or have never attended college. Choose Transfer if you enrolled in college after high school.'],
  };
}

export function steps(path) {
  return ['application', 'transcript', 'essay', ...(path === 'First-year' ? ['reference'] : []), 'fee', 'submit'];
}
