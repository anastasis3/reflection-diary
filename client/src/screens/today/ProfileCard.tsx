/** The left side of Today: the radar of the profile, and what the last entry did to it. */
import Radar from '../../components/Radar.jsx';
import { Info, Spark, Clock } from '../../components/Icon.jsx';
import type { WeightChange, Weights } from '../../lib/types.ts';
import { zl } from '../../lib/zones.ts';
import type { SavedEntry } from './todayState.ts';

interface Props {
  weights: Weights;
  pastDay: string | null;
  onBackToToday: () => void;
  saving: boolean;
  saved: SavedEntry | null;
  change: WeightChange | null;
}

export default function ProfileCard({ weights, pastDay, onBackToToday, saving, saved, change }: Props) {
  return (
    <div className="card profilecard">
      <b className="card-label">Your profile</b>
      <Radar weights={weights} pastDay={pastDay} onBackToToday={onBackToToday} />
      {saving && (
        <p className="analyzing">
          <Spark />
          <span>Saving, then finding the topics in your entry…</span>
        </p>
      )}
      {!pastDay && !saving && saved && <AfterSave saved={saved} change={change} />}
      <p className="meta meta-line">
        All nine values are read out in text for screen readers · full numbers in Profile
      </p>
    </div>
  );
}

/** Under the chart, after saving: what the entry did to the profile. */
function AfterSave({ saved, change }: { saved: SavedEntry; change: WeightChange | null }) {
  if (saved.analysis === 'failed') {
    return (
      <p className="chip chip-line">
        <Clock /> unchanged until topics arrive
      </p>
    );
  }
  if (saved.analysis === 'skipped_no_consent') {
    return (
      <p className="chip chip-line">
        <Info c="var(--muted)" s={14} /> AI processing is off · profile unchanged
      </p>
    );
  }
  if (!change) return null;
  return (
    <p className="change-line">
      {zl(change.zoneId)} {change.from.toFixed(2)} → <b>{change.to.toFixed(2)}</b> after this entry
    </p>
  );
}
