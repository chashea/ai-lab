# Practice Interview Coach

Practice a job interview one answer at a time. The coach identifies a strength, suggests one improvement and asks a follow-up question based on your answer.

1. Follow the [model setup instructions](../../README.md#model-configuration) and run `npm start` from the repository root. Feedback requires a configured model.
2. Open [Practice Interview Coach](http://127.0.0.1:3000/coach). Select **Load example** or enter a target role, question and answer.
3. Select **Get feedback**, then **Practice this question** to try the follow-up.

The configured provider receives the role, question and answer. Leave out confidential details.

[coach.mjs](coach.mjs) validates the input, requests structured feedback and checks the result. The [browser files](public/) call `POST /api/coach`. Run `node --test projects/interview-coach/coach.test.mjs` from the repository root to test the endpoint with a simulated provider.
