# The front-end

React 18, built with Vite (`client/` → `dist/`). The diagrams below render on
GitHub. The full description, with screenshots, is the *Front-end* document.

## Architecture

```mermaid
flowchart LR
  main["main.jsx<br/>mounts React"] --> ctx["DiaryContext.tsx<br/>account · weights · entries · week · notices"]
  ctx --> app["App.jsx<br/>hash routes · which screen may be shown"]
  app --> screens

  subgraph screens["screens/ — function components, data via useLoad()"]
    auth["Auth"]
    quiz["quiz/Quiz · EyeQuiz"]
    today["today/Today.tsx"]
    profile["Profile"]
    history["History"]
    settings["Settings"]
  end

  quiz -. "React.lazy" .-> scene["eye/scene.js<br/>Three.js scene"]
  screens --> comps["components/<br/>Radar · Haze · RateBurst · ui · Icon"]
  screens --> api["lib/api.ts<br/>the only fetch() · ApiError"]
  ctx --> api
  api -- "Bearer token" --> server[("Express REST API<br/>/api/*")]
```

Typed (TypeScript): `lib/` (API contracts in `lib/types.ts`, the client in
`lib/api.ts`), `state/` and `screens/today/`. `npm run build` type-checks them
before Vite builds.

## Transitions between screens

`App.jsx` decides which screen may be shown, whatever the address says.

```mermaid
stateDiagram-v2
  [*] --> Register: no session
  [*] --> Quiz: signed in, quiz not finished
  [*] --> Today: signed in

  Register --> LogIn: "Log in"
  LogIn --> Register: "Create an account"
  LogIn --> LogIn: "Forgot password?" (dialog, e-mail link)
  Register --> Quiz: account created
  LogIn --> Quiz: quiz not finished
  LogIn --> Today: quiz finished
  Quiz --> Today: "Enter the diary" / "Finish"

  state "the diary — the navigation bar opens any of the four" as Diary {
    Today
    Profile
    History
    Settings
    Today --> History: calendar button, "See your history"
    History --> Today: "Write today's entry"
  }

  Settings --> LogIn: "Log out"
  Settings --> Gone: "Delete everything"
  Gone --> Register: "Create a new account"
  Diary --> LogIn: session expired (401)
```

When a signed-in request is answered 401 (an expired token, a deleted
account), `lib/api.ts` reports it once and `App.jsx` signs out, opens the login
page with "Your session has ended. Please log in again." and remembers the
screen the person was on; logging in again returns them there. A 401 from the
login form itself (a wrong password) is not a session ending. A database
outage is a 503, never a 401, so it never logs anyone out.

The password-reset e-mail opens `reset.html` (its own page): a new password
logs the person in and opens Today.

## Today

The right-hand side of Today is a small state machine (`screens/today/todayState.ts`).
Each arrow that talks to the server is one hook.

```mermaid
stateDiagram-v2
  [*] --> Picker: nothing answered yet
  [*] --> Done: something answered today
  [*] --> Writer: a question was being written

  Picker --> Writer: choose (useChooseQuestion)
  Writer --> Writer: type (useDraft — kept on the device)
  Writer --> Picker: "see all three"
  Writer --> Saved: Save (useSaveEntry)
  Saved --> Writer: answer an open question
  Saved --> Done: 👍 / 👎 (useRating), after the burst
  Done --> Review: "Read today's entries"
  Review --> Done: Back
  Done --> Picker: "Answer another"
```

## Slow and unreliable networks

| Where | What the person sees while a request is on its way | If it fails |
| --- | --- | --- |
| Quiz answers | "Saving…" with a spinner, then "All answers saved" | "An answer is not saved · Retry" |
| Finishing the quiz | Finish / "Enter the diary" stays disabled until the server has confirmed every answer; then "Saving your profile…" | the message, and Finish again after a retry |
| History: picking a day | "Loading this day…" under the new date, never the previous day's entries | "Could not load this day" · Try again |
| History: changing month | "Loading December 2026…" instead of the old month's days | the message at the top |
| Today: saving an entry | the button shows saving; the draft is kept on the device | the text stays, Save again |

Out-of-order replies are dropped: each quiz answer, each picked day and each
month remembers which request was the latest, and an older reply that arrives
later changes nothing.

## Checks

| Command | What it checks |
| --- | --- |
| `npm run lint` | ESLint: JavaScript, JSX, TypeScript, React and the rules of hooks |
| `npm run format:check` | Prettier formatting of `client/` |
| `npm run typecheck` | TypeScript (also part of `npm run build`) |
| `npm run test:client` | Vitest + Testing Library in jsdom |
| `npm run check` | all of the above and the server tests |

Front-end tests (`*.spec.*`):

| File | Scenarios |
| --- | --- |
| `App.spec.jsx` | a visitor is sent to registration; log in is open; a signed-in person without the quiz always lands on the quiz; an expired token is forgotten; a session that ends opens the login page with a message and remembers the screen |
| `lib/api.spec.ts` | a 401 on a signed-in request ends the session once and drops the token; a wrong password or a 401 without a session does not |
| `quiz/Quiz.spec.jsx` | the quiz resumes at the first unanswered statement after a reload; each answer is saved as given; Back keeps answers; keys 1–5; Finish opens Today; **with delayed replies:** "Saving…" then "saved"; Finish disabled until the last answer is confirmed; a failed answer offers Retry; a late reply to an older answer cannot mark a newer one saved |
| `History.spec.jsx` | **with delayed replies:** the picked day shows "Loading" instead of the previous day; a late reply for a day already left is dropped; a failed day offers Try again; a late calendar for a month already left is dropped |
| `Settings.spec.jsx`, `lib/display.spec.ts`, `lib/device.spec.ts` | theme and text size apply at once and are remembered; "System" follows the device; the layout family by width |
| `today/todayState.spec.ts` | every transition of the Today state machine |
| `today/Today.spec.tsx` | the three questions; choose → write → save → the profile change → rate → "done"; a failed save keeps the text; an empty entry is not sent; the draft survives a reload; a day already answered opens on "done" |
