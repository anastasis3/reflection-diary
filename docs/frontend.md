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
| `App.spec.jsx` | a visitor is sent to registration; log in is open; a signed-in person without the quiz always lands on the quiz; an expired token is forgotten |
| `quiz/Quiz.spec.jsx` | the quiz resumes at the first unanswered statement after a reload; each answer is saved as given; Back keeps answers; keys 1–5; Finish opens Today |
| `today/todayState.spec.ts` | every transition of the Today state machine |
| `today/Today.spec.tsx` | the three questions; choose → write → save → the profile change → rate → "done"; a failed save keeps the text; an empty entry is not sent; the draft survives a reload; a day already answered opens on "done" |
