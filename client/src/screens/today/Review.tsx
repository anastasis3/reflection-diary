/** Everything written today, read-only, with the ratings as given. */
import type { CSSProperties } from 'react';
import { ZoneTag } from '../../components/ui.jsx';
import { clock } from '../../lib/format.ts';
import type { Question } from '../../lib/types.ts';
import { zc } from '../../lib/zones.ts';
import type { Written } from './useTodayData.ts';

export default function Review({
  answered,
  written,
  onBack,
}: {
  answered: Question[];
  written: Written;
  onBack: () => void;
}) {
  return (
    <div>
      <div className="spread section-head">
        <div>
          <b className="section-title">Today's {answered.length > 1 ? 'entries' : 'entry'}</b>
          <p className="meta meta-tight">Saved · read-only</p>
        </div>
        <button className="linkbtn" onClick={onBack}>
          ‹ Back
        </button>
      </div>
      <div className="qlist">
        {answered.map((q) => {
          const w = written[q.promptShownId];
          const rated =
            q.relevanceRating == null ? ' · not rated' : ` · rated ${q.relevanceRating ? 'relevant' : 'not relevant'}`;
          return (
            <div key={q.promptShownId} className="card readcard" style={{ '--zc': zc(q.zone.id) } as CSSProperties}>
              <div className="spread">
                <ZoneTag zone={q.zone.id} />
                <span className="meta">
                  {w?.at ? `saved ${clock(w.at)}` : 'saved'}
                  {rated}
                </span>
              </div>
              <p className="rq">{q.text}</p>
              <p className="ra">{w?.text ?? ''}</p>
            </div>
          );
        })}
      </div>
    </div>
  );
}
