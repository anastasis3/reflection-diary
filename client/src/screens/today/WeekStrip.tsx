/** The last seven days. A past day with an entry can be clicked to see the profile as it was then. */
import { Calendar } from '../../components/Icon.jsx';
import { weekday } from '../../lib/format.ts';
import type { Entry, Snapshots, ZoneId } from '../../lib/types.ts';
import { zc, zl } from '../../lib/zones.ts';
import { go } from '../../state/nav.ts';

const CIRCUMFERENCE = 2 * Math.PI * 21;

interface Props {
  week: Snapshots | null;
  entries: Entry[];
  viewDay: number | null;
  onView: (index: number) => void;
}

export default function WeekStrip({ week, entries, viewDay, onView }: Props) {
  const days = week?.days ?? [];
  const last = days.length - 1;
  const zonesOn = (day: string): ZoneId[] => [
    ...new Set(entries.filter((e) => e.day === day && e.zone).map((e) => e.zone!.id)),
  ];
  const written = days.filter(({ day }) => entries.some((e) => e.day === day)).length;
  const pastView = viewDay != null && viewDay !== last;

  return (
    <div className="weekrow">
      <div className="days">
        {days.map(({ day }, i) => {
          const zs = zonesOn(day);
          const z = zs[0];
          const isToday = i === last;
          const past = !isToday && zs.length > 0;
          const viewing = viewDay === i;
          const name = weekday(day);
          const label = z
            ? `${name}: ${zs.map(zl).join(', ')}`
            : isToday
              ? `${name}, today, nothing written yet`
              : `${name}, no entry`;
          return (
            <button
              key={day}
              className={`day ${isToday ? 'now' : ''} ${viewing ? 'viewing' : ''} ${past ? 'has' : ''} ${z ? '' : 'quiet'}`}
              style={z ? { background: `color-mix(in srgb, ${zc(z)} 16%, transparent)`, color: zc(z) } : undefined}
              disabled={!past}
              aria-label={label}
              aria-pressed={viewing}
              onClick={() => onView(i)}
            >
              <svg className="ring" viewBox="0 0 46 46" aria-hidden="true">
                <circle cx="23" cy="23" r="21" fill="none" stroke="var(--div)" strokeWidth="2" />
                {z && (
                  <circle
                    cx="23"
                    cy="23"
                    r="21"
                    fill="none"
                    stroke={zc(z)}
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeDasharray={`${((CIRCUMFERENCE * Math.min(zs.length, 3)) / 3).toFixed(1)} ${CIRCUMFERENCE.toFixed(1)}`}
                    transform="rotate(-90 23 23)"
                  />
                )}
              </svg>
              <u>{name[0]}</u>
            </button>
          );
        })}
        <button className="day cal-btn" aria-label="Open the full calendar" onClick={() => go('history')}>
          <Calendar />
        </button>
      </div>
      <div className="wstats">
        <b>
          {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
        </b>
        <span>{pastView ? 'viewing a past day' : `${written} of the last 7 days`}</span>
      </div>
    </div>
  );
}
