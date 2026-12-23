# One-page guide
The app updates itself, but no free service is guaranteed forever.

## Monthly 5-minute check
1. Open the app. The age should normally be under 1 hour.
2. Tap **i**, then **Update status**. All four sources should say "working".
3. Tap **Why?**. City PM2.5 should come from at least 8 places.
4. On GitHub, open **Actions**. Recent runs should be green.

## Likely failures
| What you see | Likely cause | What to do |
|---|---|---|
| Age sometimes over 1 hour | GitHub delays or skips a run when busy | Nothing. After 3 hours the app hides its advice. |
| Email "Update the app failed" | A source had no success for 3 hours, or a run broke | If it lasts more than a day, ask Claude to fix it. |
| No runs at all | The chain broke: each update starts the next after a 25-minute pause (**Settings**, **Environments**, **pause**) | **Actions**, "Update the app", **Run workflow**. That restarts the chain. |
| "Too few reliable air sensors" for days | Sensors were switched off | Ask Claude to refresh `src/sensors.json`. |
| One source unavailable for days | Its format changed | Ask Claude to fix that part of `src/sources.js`. |

Predictions are kept in `state/log`, one file per day, and are never rewritten. All limits are in `src/config.js`; raise `method` when you change one.
