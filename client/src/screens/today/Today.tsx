/**
 * S-03 / S-04 · Today: three questions, write, rate, done.
 *
 * Left: the profile card (the radar). Right: one of five views, chosen by the
 * state machine in todayState.ts — picker, writer, saved, done, review.
 *
 * Each scenario lives in its own hook:
 *   useTodayData        load the day; keep today's questions up to date
 *   useChooseQuestion   pick a question     POST /prompts/:id/choose
 *   useDraft            the text box        kept in this browser only (NFR-7)
 *   useExplanation      "Why this question?" GET /prompts/:id/explanation
 *   useSaveEntry        Save                POST /entries
 *   useRating           👍 / 👎             POST /prompts/:id/rating
 *
 * The three cards look identical. The browser is never told which question
 * was the random control; "Why this question?" tells the truth when asked.
 */
import { useCallback, useEffect, useMemo, useReducer, useState } from 'react';
import RateBurst from '../../components/RateBurst.jsx';
import { Warn } from '../../components/Icon.jsx';
import { longDate, todayIso } from '../../lib/format.ts';
import type { Weights } from '../../lib/types.ts';
import { ZONES } from '../../lib/zones.ts';
import { useDiary } from '../../state/DiaryContext.tsx';
import { LoadState } from '../../state/useLoad.tsx';
import DoneCard from './DoneCard.tsx';
import Picker from './Picker.tsx';
import ProfileCard from './ProfileCard.tsx';
import Review from './Review.tsx';
import Saved from './Saved.tsx';
import WeekStrip from './WeekStrip.tsx';
import Writer from './Writer.tsx';
import { initialView, todayReducer } from './todayState.ts';
import { useChooseQuestion } from './useChooseQuestion.ts';
import { useDraft } from './useDraft.ts';
import { useExplanation } from './useExplanation.ts';
import { useRating } from './useRating.ts';
import { useSaveEntry } from './useSaveEntry.ts';
import { useTodayData } from './useTodayData.ts';

function greeting(): string {
  const h = new Date().getHours();
  return h < 5 ? 'Still awake' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

export default function Today() {
  const { user, profile, entries, week } = useDiary();
  const [view, dispatch] = useReducer(todayReducer, initialView);
  const [viewDay, setViewDay] = useState<number | null>(null); // a past day picked on the week strip

  const onLoaded = useCallback(
    (s: { active: string | null; anyAnswered: boolean }) => dispatch({ type: 'loaded', ...s }),
    [],
  );
  const day = useTodayData(onLoaded);
  const { choose, back, boosted } = useChooseQuestion(dispatch, day.updateQuestion);
  const draft = useDraft(view.active);
  const { why, fetchWhy } = useExplanation();
  const question = day.find(view.active);
  const saving = useSaveEntry({
    dispatch,
    question,
    draft,
    updateQuestion: day.updateQuestion,
    addWritten: day.addWritten,
  });
  const rating = useRating(dispatch, view.saved, view.rating, day.updateQuestion);

  useEffect(() => {
    if (view.active) document.getElementById('entry')?.focus();
  }, [view.active]);

  /** The weights the chart shows: today's, or a past day's from the week strip. */
  const lastDay = (week?.days?.length ?? 0) - 1;
  const pastView = viewDay != null && viewDay !== lastDay;
  const shown = useMemo(() => {
    const w = viewDay != null ? week?.days?.[viewDay]?.weights : null;
    return w ? (Object.fromEntries(ZONES.map((z) => [z, w[z] ?? 0])) as Weights) : profile.weights;
  }, [viewDay, week, profile.weights]);

  if (!day.status.ready) return <LoadState state={day.status} />;

  const toggleWhy = () => {
    if (!view.explain && view.active) fetchWhy(view.active);
    dispatch({ type: 'toggleExplain' });
  };

  let right;
  switch (view.phase) {
    case 'review':
      right = <Review answered={day.answered} written={day.written} onBack={() => dispatch({ type: 'closeReview' })} />;
      break;
    case 'done':
      right = (
        <DoneCard
          answered={day.answered}
          written={day.written}
          openCount={day.open.length}
          arrive={view.arrive}
          onReview={() => dispatch({ type: 'review' })}
          onAnother={() => dispatch({ type: 'another' })}
        />
      );
      break;
    case 'saved':
      right = (
        <Saved
          saved={view.saved!}
          rating={view.rating}
          bursting={rating.burst?.kind ?? null}
          open={day.open}
          onRate={rating.rate}
          onChoose={choose}
        />
      );
      break;
    case 'writer':
      right = question && (
        <Writer
          question={question}
          boost={boosted[question.promptShownId]}
          explain={view.explain}
          why={why[question.promptShownId]}
          draft={draft.text}
          saving={saving.saving}
          empty={saving.empty}
          others={day.open.filter((q) => q.promptShownId !== view.active)}
          onDraft={(text) => {
            draft.change(text);
            saving.typed(text);
          }}
          onSave={saving.save}
          onWhy={toggleWhy}
          onHideWhy={() => dispatch({ type: 'hideExplain' })}
          onChoose={choose}
          onBack={back}
        />
      );
      break;
    default:
      right = <Picker open={day.open} answeredCount={day.answered.length} onChoose={choose} />;
  }

  return (
    <>
      <h1>
        {greeting()}
        {user?.displayName ? `, ${user.displayName}` : ''}
      </h1>
      <p className="sub">{longDate(todayIso())} · five minutes is enough</p>
      <WeekStrip week={week} entries={entries} viewDay={viewDay} onView={(i) => setViewDay(viewDay === i ? null : i)} />
      <div className="hr" />
      {saving.error && (
        <div className="toast e">
          <Warn />{' '}
          <span>
            {saving.error}{' '}
            <button className="linkbtn linkbtn-error" onClick={saving.save}>
              Retry
            </button>
          </span>
        </div>
      )}
      <div className="two">
        <ProfileCard
          weights={shown}
          pastDay={pastView ? week!.days[viewDay!].day : null}
          onBackToToday={() => setViewDay(null)}
          saving={saving.saving}
          saved={view.saved}
          change={view.change}
        />
        <div>{right}</div>
      </div>
      {rating.burst && (
        <RateBurst
          key={rating.burst.key}
          kind={rating.burst.kind}
          rect={rating.burst.rect}
          onDone={rating.clearBurst}
        />
      )}
    </>
  );
}
