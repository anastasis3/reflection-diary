/** After saving: the entry (read-only), "Was this question relevant?", and what is still open today. */
import { Check, Clock, Info, Thumb } from '../../components/Icon.jsx';
import { ZoneTag } from '../../components/ui.jsx';
import { clock } from '../../lib/format.ts';
import type { Question } from '../../lib/types.ts';
import type { Rating, SavedEntry } from './todayState.ts';

interface Props {
  saved: SavedEntry;
  rating: Rating | null;
  bursting: Rating | null;
  open: Question[];
  onRate: (kind: Rating, button: HTMLElement) => void;
  onChoose: (id: string) => void;
}

export default function Saved({ saved, rating, bursting, open, onRate, onChoose }: Props) {
  const fx = (kind: Rating) => (bursting === kind ? `rfx-${kind}` : '');
  const thumbColour = (kind: Rating) => (rating === kind ? 'var(--accent)' : 'var(--txt2)');
  return (
    <div>
      <p className="okline">
        <Check /> Entry saved at {clock(saved.at)}
      </p>
      {saved.analysis === 'failed' && (
        <div className="toast i">
          <Info />{' '}
          <span>
            Topics will be added later — the analysis service is not responding. Your entry is safe and your profile is
            unchanged.
          </span>
        </div>
      )}
      <div className="card">
        <div className="spread">
          <ZoneTag zone={saved.zone} />
          {saved.analysis === 'failed' ? (
            <span className="chip">
              <Clock /> topics pending
            </span>
          ) : (
            <span className="meta">saved {clock(saved.at)}</span>
          )}
        </div>
        <p className="entry-text">{saved.text}</p>
        <p className="meta meta-line">Saved · read-only</p>
      </div>
      <div className="card glow">
        <b>Was this question relevant to you?</b>
        <div className="rate rate-row">
          <button
            id="up"
            className={fx('up')}
            aria-pressed={rating === 'up'}
            onClick={(e) => onRate('up', e.currentTarget)}
          >
            <Thumb c={thumbColour('up')} up /> Relevant
          </button>
          <button
            id="down"
            className={fx('down')}
            aria-pressed={rating === 'down'}
            onClick={(e) => onRate('down', e.currentTarget)}
          >
            <Thumb c={thumbColour('down')} up={false} /> Not relevant
          </button>
        </div>
        <p className="meta meta-gap">Optional — it is the only thing the diary cannot work out by itself.</p>
      </div>
      {open.length > 0 && (
        <div className="card quietcard">
          <b className="quiet-title">Still open today · optional</b>
          {open.map((q) => (
            <div key={q.promptShownId} className="openrow">
              <ZoneTag zone={q.zone.id} />
              <span className="otext">{q.text}</span>
              <button className="linkbtn" onClick={() => onChoose(q.promptShownId)}>
                Answer ›
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
