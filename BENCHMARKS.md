# Benchmarks

Measured on 2026-12-26T00:06:23.783Z at https://papillon-kappa.vercel.app by `npm run benchmark`, with 3 requests in parallel.
This file is generated. Do not edit the numbers by hand.

- Requests that became a plan: 20 of 20
- First moves executed and verified: 15 of 20
- First moves that were focus sprints, started but not finished: 5
- Time to a proposal when there was one, median: 841 ms
- Time to a proposal, 95th percentile: 2688 ms

The requests are synthetic. Blanks were filled with "test value" in place of a user, and each first move was
approved without reading it. The times include the network and the database. The figures do not cover speech,
and they do not judge whether the move was a good choice.

| # | Request | First move | Tool | Blanks | Proposal | Outcome |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | I'm overwhelmed. I have an interview next week, three important emails to answer, and a project to finish. | Prepare for the interview | create_event | 0 | 2688 ms | verified |
| 2 | I have a chemistry exam on Monday and I haven't opened the book. | Reserve focused study time tonight | create_event | 0 | 2961 ms | verified |
| 3 | I need to tell my client the delivery will be two days late. | Tell client about delivery delay | draft_reply | 1 | 1930 ms | verified |
| 4 | My rent paperwork is due Friday and I keep avoiding it. | Prepare the rent paperwork | write_document | 0 | 1221 ms | verified |
| 5 | I should ask my manager for a day off next month. | Draft a day-off request to my manager | draft_reply | 2 | 738 ms | verified |
| 6 | I want to start running again but I never find the time. | Plan a first run this week | create_event | 0 | 721 ms | verified |
| 7 | I have to write my thesis introduction and I'm stuck. | Draft the thesis introduction | write_document | 0 | 841 ms | verified |
| 8 | A recruiter wrote to me last week and I never answered. | Draft a reply to the recruiter | draft_reply | 1 | 705 ms | verified |
| 9 | I need to call the dentist, buy a gift for my sister and finish my tax return. | Finish the tax return | focus_sprint | 0 | 1477 ms | started |
| 10 | I have a pitch in three days and no slides. | Create a slide outline | write_document | 1 | 1159 ms | verified |
| 11 | I owe Sam an apology for missing our meeting yesterday. | Apologize to Sam for missing the meeting | draft_reply | 1 | 715 ms | verified |
| 12 | My inbox has two hundred unread messages and I don't know where to begin. | Clear the first twenty unread messages | focus_sprint | 0 | 1116 ms | started |
| 13 | I need to send an invoice to a customer who still hasn't paid. | Send the invoice to the customer | write_document | 6 | 759 ms | verified |
| 14 | I'm preparing a move at the end of January and nothing is booked. | Book the moving company | draft_reply | 1 | 1406 ms | verified |
| 15 | I have to review a colleague's document by tomorrow noon. | Review the colleague's document | focus_sprint | 1 | 816 ms | started |
| 16 | I want to learn Hindi but I keep putting it off. | Start Hindi learning with a 5-minute focus sprint | focus_sprint | 0 | 750 ms | started |
| 17 | I need to cancel my gym membership before it renews. | Cancel gym membership | draft_reply | 2 | 614 ms | verified |
| 18 | I have two job applications to send tonight and I feel paralysed. | Draft the first job application email | draft_reply | 4 | 1008 ms | verified |
| 19 | Everything is too much today. | Write down everything on your mind | focus_sprint | 0 | 1380 ms | started |
| 20 | Block an hour tomorrow at 3 pm so I can finish the budget. | Block time to finish the budget | create_event | 0 | 719 ms | verified |
