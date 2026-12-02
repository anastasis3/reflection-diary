/** Writing an entry: the chosen question, "Why this question?", the text box, Save. */
import { Spark } from '../../components/Icon.jsx';
import { FieldError, ZoneTag } from '../../components/ui.jsx';
import type { Boost, Question } from '../../lib/types.ts';
import { zc, zl } from '../../lib/zones.ts';

interface Props {
  question: Question;
  boost: Boost | undefined;
  explain: boolean;
  why: string | undefined;
  draft: string;
  saving: boolean;
  empty: boolean;
  others: Question[];
  onDraft: (text: string) => void;
  onSave: () => void;
  onWhy: () => void;
  onHideWhy: () => void;
  onChoose: (id: string) => void;
  onBack: () => void;
}

export default function Writer(p: Props) {
  const z = p.question.zone.id;
  return (
    <div>
      <div className="card glow">
        <div className="spread">
          <ZoneTag zone={z} />
          <button className="linkbtn" aria-expanded={p.explain} onClick={p.onWhy}>
            Why this question? <span className={`caret ${p.explain ? 'open' : ''}`}>›</span>
          </button>
        </div>
        <p className="q">{p.question.text}</p>
        {p.boost && (
          <p className="boost">
            <Spark c="#E879F9" s={13} /> You chose this one, so <b style={{ color: zc(z) }}>{zl(z)}</b> moved up{' '}
            {(p.boost.to - p.boost.from).toFixed(2)} already.
          </p>
        )}
        {p.explain && (
          <div className="explain">
            <div className="spread">
              <b className="explain-title">Why this question?</b>
              <button className="linkbtn linkbtn-quiet" onClick={p.onHideWhy}>
                Hide
              </button>
            </div>
            <p className="explain-text">{p.why ?? '…'}</p>
            <p className="meta meta-tight">The chart on the left moves after each entry.</p>
          </div>
        )}
        <label className="lbl" htmlFor="entry">
          Your entry
        </label>
        <textarea
          id="entry"
          placeholder="Start writing…"
          aria-describedby="entryErr"
          disabled={p.saving}
          className={p.empty ? 'bad' : ''}
          value={p.draft}
          onChange={(e) => p.onDraft(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') p.onSave();
          }}
        />
        <FieldError id="entryErr" on={p.empty}>
          Write a few words before saving.
        </FieldError>
        <p className="meta draft-note">
          Kept on this device as you type · sent only when you save · ⌘/Ctrl + Enter saves
        </p>
        <button className="btn block" id="save" disabled={p.saving} onClick={p.onSave}>
          {p.saving ? 'Saving…' : 'Save entry'}
        </button>
      </div>
      {p.others.length > 0 && (
        <p className="meta meta-tight">
          Changed your mind?{' '}
          {p.others.map((o, i) => (
            <span key={o.promptShownId}>
              {i > 0 && ' · '}
              <button className="linkbtn linkbtn-small" onClick={() => p.onChoose(o.promptShownId)}>
                {zl(o.zone.id)}
              </button>
            </span>
          ))}
          &nbsp;or{' '}
          <button className="linkbtn linkbtn-small" onClick={p.onBack}>
            see all three
          </button>
        </p>
      )}
    </div>
  );
}
