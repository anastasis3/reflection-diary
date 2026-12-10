/**
 * S-07 · Settings & privacy.
 *
 *   display       theme (dark by default / light / system) and text size — kept in this
 *                 browser only, applied at once (lib/display.ts)
 *   name          "What should the diary call you?" — PATCH /account/name
 *   AI consent    withdraw (entries stay, the profile stops moving) or give
 *                 it again — DELETE / POST /account/consents/ai-processing
 *   your data     downloads everything as one JSON file — GET /account/export
 *   log out       forgets the token in this browser
 *   delete        removes the account and every row — DELETE /account
 */
import { useState } from 'react';
import { api } from '../lib/api.ts';
import { longDate } from '../lib/format.ts';
import { useDiary } from '../state/DiaryContext.tsx';
import { useLoad, LoadState } from '../state/useLoad.tsx';
import { go } from '../state/nav.ts';
import { Dialog, DialogText } from '../components/ui.jsx';
import { readDisplay, saveDisplay } from '../lib/display.ts';

const THEME_OPTIONS = [
  ['dark', 'Dark'],
  ['light', 'Light'],
  ['system', 'System'],
];
const SIZE_OPTIONS = [
  ['small', 'Small'],
  ['normal', 'Normal'],
  ['large', 'Large'],
  ['larger', 'Larger'],
];

/** A row of choices that look like one segmented control; real radio buttons underneath. */
function Segmented({ legend, name, options, value, onChange }) {
  return (
    <fieldset className="seg">
      <legend>{legend}</legend>
      <div className="seg-options">
        {options.map(([key, label]) => (
          <label key={key} className={value === key ? 'on' : ''}>
            <input type="radio" name={name} value={key} checked={value === key} onChange={() => onChange(key)} />
            <span>{label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Theme and text size: they belong to this device, so they are not sent to the server. */
export function DisplaySettings() {
  const [display, setDisplay] = useState(readDisplay);
  const change = (patch) => {
    const next = { ...display, ...patch };
    setDisplay(next);
    saveDisplay(next);
  };
  return (
    <div className="card">
      <b>Display</b>
      <p className="card-text below">
        Saved on this device only. Dark is the default; “System” follows your device’s light or dark mode.
      </p>
      <Segmented
        legend="Theme"
        name="theme"
        options={THEME_OPTIONS}
        value={display.theme}
        onChange={(theme) => change({ theme })}
      />
      <Segmented
        legend="Text size"
        name="text-size"
        options={SIZE_OPTIONS}
        value={display.textSize}
        onChange={(textSize) => change({ textSize })}
      />
    </div>
  );
}

export default function Settings() {
  const { user, setUser, signOut, entries, notify } = useDiary();
  const [consents, setConsents] = useState([]);
  const [name, setName] = useState(user?.displayName ?? '');
  const [nameHint, setNameHint] = useState('Only used to greet you on Today.');
  const [dialog, setDialog] = useState(null); // 'withdraw' | 'delete'

  const state = useLoad(async () => {
    setConsents((await api.consents()).consents);
  });
  if (!state.ready) return <LoadState state={state} />;

  const ai = consents.find((c) => c.purpose === 'ai_processing');
  const on = Boolean(ai?.active);

  async function saveName() {
    try {
      const updated = (await api.setName(name.trim() || null)).user;
      setUser(updated);
      setNameHint(
        updated.displayName
          ? `Saved. Today will greet you as ${updated.displayName}.`
          : 'Saved. The greeting has no name now.',
      );
    } catch (error) {
      setNameHint(error.fields.name ?? error.message);
    }
  }

  async function setConsent(give) {
    setDialog(null);
    try {
      setConsents((await (give ? api.grantAiConsent() : api.withdrawAiConsent())).consents);
      setUser((u) => ({ ...u, aiProcessingConsent: give }));
    } catch (e) {
      notify(e.message);
    }
  }

  async function download() {
    try {
      const data = await api.exportData();
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = Object.assign(document.createElement('a'), {
        href: url,
        download: `reflection-diary-${data.exportedAt.slice(0, 10)}.json`,
      });
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      notify(e.message);
    }
  }

  async function deleteAccount() {
    try {
      await api.deleteAccount();
      setDialog(null);
      signOut();
      go('gone');
    } catch (e) {
      setDialog(null);
      notify(e.message);
    }
  }

  return (
    <>
      <h1>Settings &amp; privacy</h1>
      <p className="sub">How the diary looks, what is stored, who can see it, and how to remove it</p>

      <DisplaySettings />

      <div className="card">
        <b>What is stored</b>
        <p className="card-text below">
          Your e-mail, your entries, the topic scores of each entry, your nine weights and which questions you were
          offered and picked. Entries are encrypted at rest. Only the text of an entry is sent to the AI model — never
          your e-mail, your identifier or a date of birth.
        </p>
      </div>

      <div className="card">
        <b>What should the diary call you?</b>
        <div className="row field-row">
          <input
            type="text"
            maxLength={40}
            autoComplete="given-name"
            placeholder="No name — the greeting stays plain"
            aria-label="Your name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button className="btn ghost" onClick={saveName}>
            Save
          </button>
        </div>
        <p className="hint after">{nameHint}</p>
      </div>

      <div className="card">
        <div className="spread">
          <div className="setting-text">
            <b>AI processing of your entries</b>
            <p className="card-text below">
              {on
                ? `Consent given on ${longDate(ai.grantedAt.slice(0, 10))}. Withdrawing it stops the analysis: you keep writing and your entries stay, but new entries are no longer sent to the model and your profile stops changing.`
                : `Withdrawn${ai?.withdrawnAt ? ` on ${longDate(ai.withdrawnAt.slice(0, 10))}` : ''}. Your entries are saved but not analysed, and your profile does not change. You can give the consent again at any time.`}
            </p>
          </div>
          {on ? (
            <button className="btn ghost" onClick={() => setDialog('withdraw')}>
              Withdraw consent
            </button>
          ) : (
            <button className="btn ghost" onClick={() => setConsent(true)}>
              Give consent again
            </button>
          )}
        </div>
      </div>

      <div className="card">
        <div className="spread">
          <div className="setting-text">
            <b>Your copy of the data</b>
            <p className="card-text below">
              A JSON file with every entry, every topic score, every question you were offered and the history of your
              weights.
            </p>
          </div>
          <button className="btn ghost" onClick={download}>
            Download my data
          </button>
        </div>
      </div>

      <div className="card">
        <div className="spread">
          <div className="setting-text">
            <b>Log out</b>
            <p className="card-text below">Signed in as {user?.email}.</p>
          </div>
          <button
            className="btn ghost"
            onClick={() => {
              signOut();
              go('login');
            }}
          >
            Log out
          </button>
        </div>
      </div>

      <div className="card danger">
        <b className="danger-text">Delete account and all data</b>
        <p className="card-text before-action">
          This removes your account, every entry, every topic score, your profile and the measurements collected during
          the pilot. It cannot be undone and takes a few seconds.
        </p>
        <button className="btn danger" onClick={() => setDialog('delete')}>
          Delete everything
        </button>
      </div>

      <Dialog open={dialog === 'withdraw'} onClose={() => setDialog(null)}>
        <DialogText title="Withdraw AI consent?">
          <p className="dialog-text">
            Your entries stay and you can keep writing. New entries will no longer be sent to the model, and your
            profile will stop changing. You can give the consent again at any time.
          </p>
        </DialogText>
        <div className="dlgrow">
          <button className="btn" autoFocus onClick={() => setDialog(null)}>
            Keep it on
          </button>
          <button className="btn ghost" onClick={() => setConsent(false)}>
            Withdraw
          </button>
        </div>
      </Dialog>

      <Dialog open={dialog === 'delete'} onClose={() => setDialog(null)}>
        <DialogText title="Delete everything?">
          <p className="dialog-text then">
            You will be logged out and {entries.length || 'all'} entries, your nine weights, your pilot measurements and
            your account will be removed.
          </p>
          <p className="dialog-warning">This cannot be undone.</p>
        </DialogText>
        <div className="dlgrow">
          <button className="btn" autoFocus onClick={() => setDialog(null)}>
            Keep my account
          </button>
          <button className="btn danger" onClick={deleteAccount}>
            Yes, delete everything
          </button>
        </div>
      </Dialog>
    </>
  );
}
