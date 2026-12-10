/**
 * S-02 · the onboarding quiz: nine statements, one per zone, answered 1-5.
 *
 * Two faces, one set of answers:
 *   - the eye (EyeQuiz.jsx, Three.js): opens by default when WebGL works;
 *   - the classic card (below): for no WebGL, reduced motion, a lost GPU
 *     context, or a click on "Classic quiz".
 * Each answer is saved to the server as it is given (POST /onboarding/answers),
 * so the quiz can be left and resumed. "Finish" turns the answers into the
 * nine starting weights on the server: weight = (answer - 1) / 4.
 *
 * Saving is visible: each answer is "saving", "saved" or "not saved" (with
 * Retry), and the quiz can only be finished once the server has confirmed
 * every answer. Finishing waits for an answer still on its way, tries a failed
 * one once more, and only then asks the server to build the profile, so a
 * slow network can never finish the quiz with an answer missing.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api.ts';
import { reduceMotion } from '../../lib/format.ts';
import { useDiary } from '../../state/DiaryContext.tsx';
import { useLoad, LoadState } from '../../state/useLoad.tsx';
import { go } from '../../state/nav.ts';
import { SaveStatus } from './SaveStatus.jsx';

// Three.js is large; it is downloaded only when the eye is actually shown.
const EyeQuiz = lazy(() => import('./EyeQuiz.jsx'));

/**
 * Saves the answers and keeps track of each one: idle | saving | saved | error.
 * Only the newest request for a statement decides its state, so a slow reply
 * to an earlier answer cannot mark a newer one as saved.
 */
function useAnswerSaver(zoneOf, notify) {
  const [saves, setSaves] = useState({});
  const latest = useRef(new Map()); // statement index -> { seq, value, done: Promise<boolean> }
  const seq = useRef(0);

  const save = useCallback(
    (i, value) => {
      seq.current += 1;
      const mine = seq.current;
      setSaves((m) => ({ ...m, [i]: 'saving' }));
      const done = api.answerStatement(zoneOf.current[i], value).then(
        () => {
          if (latest.current.get(i)?.seq === mine) setSaves((m) => ({ ...m, [i]: 'saved' }));
          return true;
        },
        (error) => {
          if (latest.current.get(i)?.seq !== mine) return true; // a newer answer took over
          setSaves((m) => ({ ...m, [i]: 'error' }));
          notify(`Could not save that answer: ${error.message}`);
          return false;
        },
      );
      latest.current.set(i, { seq: mine, value, done });
      return done;
    },
    [zoneOf, notify],
  );

  /** Waits for every answer on its way; a failed one is sent once more. */
  const settle = useCallback(async () => {
    const results = await Promise.all(
      [...latest.current.entries()].map(async ([i, entry]) => (await entry.done) || save(i, entry.value)),
    );
    return results.every(Boolean);
  }, [save]);

  const states = Object.values(saves);
  const status = states.includes('error')
    ? 'error'
    : states.includes('saving')
      ? 'saving'
      : states.length
        ? 'saved'
        : 'idle';
  const failed = Object.keys(saves)
    .filter((k) => saves[k] === 'error')
    .map(Number);
  const retry = useCallback(() => {
    for (const i of failed) save(i, latest.current.get(i).value);
  }, [failed, save]);

  return { save, settle, status, failed, retry };
}

export default function Quiz() {
  const { setUser, loadProfile, notify } = useDiary();
  const [statements, setStatements] = useState([]);
  const [answers, setAnswers] = useState([]);
  const [step, setStep] = useState(0);
  const [classic, setClassic] = useState(() => reduceMotion());
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState(null);
  const zoneOf = useRef([]); // statement index -> zone id, for saving an answer
  const saver = useAnswerSaver(zoneOf, notify);
  const { save, settle } = saver;

  const state = useLoad(async () => {
    const quiz = await api.onboarding();
    setStatements(quiz.statements);
    zoneOf.current = quiz.statements.map((s) => s.zoneId);
    setAnswers(quiz.statements.map((s) => s.value ?? null));
    setStep(Math.max(0, (quiz.nextStep ?? quiz.total) - 1));
  });

  const answer = useCallback(
    (i, value) => {
      setAnswers((list) => list.map((a, k) => (k === i ? value : a)));
      setFinishError(null);
      save(i, value);
    },
    [save],
  );

  const finish = useCallback(async () => {
    setFinishing(true);
    setFinishError(null);
    try {
      if (!(await settle())) {
        setFinishError('Some answers are not saved yet. Check the connection and try again.');
        setClassic(true); // the classic card shows the message and the Retry
        return false;
      }
      await api.completeOnboarding();
      await loadProfile();
      setUser((u) => ({ ...u, onboardingCompleted: true }));
      go('today');
      return true;
    } catch (error) {
      setClassic(true); // the classic card can show the message
      setFinishError(error.message);
      notify(error.message);
      return false;
    } finally {
      setFinishing(false);
    }
  }, [settle, loadProfile, setUser, notify]);

  const toClassic = useCallback(() => setClassic(true), []);

  if (!state.ready) return <LoadState state={state} />;

  if (!classic) {
    return (
      <Suspense fallback={<p className="sub">Loading…</p>}>
        <EyeQuiz
          statements={statements}
          answers={answers}
          step={step}
          saveStatus={saver.status}
          onRetry={saver.retry}
          finishing={finishing}
          onAnswer={answer}
          onStep={setStep}
          onFinish={finish}
          onClassic={toClassic}
        />
      </Suspense>
    );
  }
  return (
    <ClassicQuiz
      statements={statements}
      answers={answers}
      step={step}
      setStep={setStep}
      saveStatus={saver.status}
      onRetry={saver.retry}
      finishing={finishing}
      finishError={finishError}
      onAnswer={answer}
      onFinish={finish}
    />
  );
}

function ClassicQuiz({
  statements,
  answers,
  step,
  setStep,
  saveStatus,
  onRetry,
  finishing,
  finishError,
  onAnswer,
  onFinish,
}) {
  const value = answers[step];
  const last = step === statements.length - 1;
  // Finish waits for the server to confirm every answer
  const canFinish = saveStatus !== 'saving' && saveStatus !== 'error' && !finishing;

  // 1-5 on the keyboard answers the card
  useEffect(() => {
    const onKey = (e) => {
      if (!/^[1-5]$/.test(e.key) || e.target.closest?.('input, textarea')) return;
      onAnswer(step, +e.key);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [step, onAnswer]);

  const next = () => {
    if (value === null) return;
    if (!last) setStep(step + 1);
    else if (canFinish) onFinish();
  };
  let hint = '';
  if (value === null) hint = 'Choose a value to continue';
  else if (last && saveStatus === 'saving') hint = 'Waiting for the last answer to be saved';
  else if (last && saveStatus === 'error') hint = 'Retry the answer that was not saved to finish';

  return (
    <>
      <h1>A few words about you</h1>
      <p className="sub">Nine short statements · about three minutes · they set your starting profile</p>
      <div className="spread quiz-progress">
        <b className="quiz-count">Statement {step + 1} of 9</b>
        <SaveStatus status={saveStatus} onRetry={onRetry} />
      </div>
      <div className="steps">
        {statements.map((_, i) => (
          <i key={i} className={i < step ? 'done' : i === step ? 'now' : ''} />
        ))}
      </div>
      <div className="card glow">
        <p className="statement">“{statements[step].text}”</p>
        <div className="scale" role="group" aria-label="1 not like me to 5 very like me">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              aria-pressed={value === n}
              onClick={() => {
                onAnswer(step, n);
                document.getElementById('next')?.focus();
              }}
            >
              {n}
            </button>
          ))}
        </div>
        <div className="scalelabels">
          <span>not like me</span>
          <span>very like me</span>
        </div>
        <p className="meta meta-center">or press 1 – 5 on the keyboard</p>
      </div>
      {finishError && (
        <p className="err on" role="alert">
          {finishError}
        </p>
      )}
      <div className="spread">
        <button className="btn ghost" disabled={step === 0 || finishing} onClick={() => setStep(step - 1)}>
          Back
        </button>
        <span className="row">
          <span className="hint">{hint}</span>
          <button className="btn" id="next" disabled={value === null || (last && !canFinish)} onClick={next}>
            {!last ? 'Next' : finishing ? 'Saving your profile…' : 'Finish'}
          </button>
        </span>
      </div>
    </>
  );
}
