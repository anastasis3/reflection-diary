/** The three questions of the day; a card per question, all alike. */
import type { CSSProperties } from 'react';
import { ZoneTag } from '../../components/ui.jsx';
import type { Question } from '../../lib/types.ts';
import { zc } from '../../lib/zones.ts';

interface Props {
  open: Question[];
  answeredCount: number;
  onChoose: (id: string) => void;
}

export default function Picker({ open, answeredCount, onChoose }: Props) {
  return (
    <div>
      <div className="spread section-head">
        <div>
          <b className="section-title">
            {answeredCount ? 'Want to write a little more?' : 'Three questions for today'}
          </b>
          <p className="meta meta-tight">
            {answeredCount
              ? 'Optional — one entry a day is plenty.'
              : 'Pick the one that fits today. One is enough; more is up to you.'}
          </p>
        </div>
        <span className="chip">{answeredCount} of 3 answered</span>
      </div>
      <div className="qlist">
        {open.map((q, n) => (
          <div
            key={q.promptShownId}
            className="card qpick"
            style={{ '--zc': zc(q.zone.id), animationDelay: `${n * 70}ms` } as CSSProperties}
          >
            <ZoneTag zone={q.zone.id} />
            <p className="qtext">{q.text}</p>
            <button className="btn ghost" onClick={() => onChoose(q.promptShownId)}>
              Write about this ›
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
