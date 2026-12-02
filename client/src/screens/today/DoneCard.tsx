/** "That is today done." — after a rating, or on opening Today once something is answered. */
import { ZoneTag } from '../../components/ui.jsx';
import { clock } from '../../lib/format.ts';
import type { Question } from '../../lib/types.ts';
import { zl } from '../../lib/zones.ts';
import { go } from '../../state/nav.ts';
import type { Written } from './useTodayData.ts';

interface Props {
  answered: Question[];
  written: Written;
  openCount: number;
  arrive: boolean;
  onReview: () => void;
  onAnother: () => void;
}

export default function DoneCard({ answered, written, openCount, arrive, onReview, onAnother }: Props) {
  const n = answered.length;
  const at = (q: Question) => written[q.promptShownId]?.at ?? '';
  const last = answered.slice().sort((a, b) => at(b).localeCompare(at(a)))[0];
  const z = last?.zone.id;
  const rated = last?.relevanceRating;
  return (
    <div className={`card glow${arrive ? ' arrive' : ''}`}>
      <b className="done-title">That is today done.</b>
      <p className="done-text">
        You wrote about {n > 1 ? `${n} questions` : zl(z ?? '')} today. The next three questions arrive tomorrow —
        nothing else is waiting for you here.
      </p>
      {z && (
        <div className="row">
          <ZoneTag zone={z} />
          <span className="meta">
            {at(last) ? `saved ${clock(at(last))}` : 'saved'}
            {rated != null ? ` · rated ${rated ? 'relevant' : 'not relevant'}` : ''}
          </span>
        </div>
      )}
      <p className="links-row">
        <button className="linkbtn" onClick={onReview}>
          Read today's {n > 1 ? 'entries' : 'entry'}
        </button>
        {openCount > 0 && (
          <>
            &nbsp;·&nbsp;{' '}
            <button className="linkbtn" onClick={onAnother}>
              Answer another ({openCount} left)
            </button>
          </>
        )}
        &nbsp;·&nbsp;{' '}
        <button className="linkbtn" onClick={() => go('history')}>
          See your history ›
        </button>
      </p>
    </div>
  );
}
