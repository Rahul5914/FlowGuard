import { resolveViewport, VIEWPORT_PRESETS } from '../../../../flowguard/src/journey/index.ts';
import type { Draft, PrivateFields } from '../model.ts';
import { PRESET_VIEWPORTS } from '../model.ts';

interface Props {
  draft: Draft;
  privateFields: PrivateFields;
  includePrivate: boolean;
  onDraft: (patch: Partial<Draft>) => void;
  onPrivate: (patch: Partial<PrivateFields>) => void;
  onIncludePrivate: (value: boolean) => void;
  /** Problems that belong to one of these fields, by field. */
  errors: { name?: string; goal?: string; viewports?: string };
}

const VIEWPORT_NAMES: Record<string, string> = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' };

export function FindingForm({ draft, privateFields, includePrivate, onDraft, onPrivate, onIncludePrivate, errors }: Props) {
  const custom = draft.viewports.find((name) => !PRESET_VIEWPORTS.includes(name)) ?? '';
  const customProblem = custom !== '' ? resolveViewport(custom) : undefined;

  const toggleViewport = (name: string, on: boolean): void => {
    const without = draft.viewports.filter((item) => item !== name);
    // Keep presets in a fixed order so the exported file does not depend on click order.
    const next = on ? [...without, name] : without;
    const ordered = [...PRESET_VIEWPORTS.filter((item) => next.includes(item)), ...next.filter((item) => !PRESET_VIEWPORTS.includes(item))];
    onDraft({ viewports: ordered });
  };

  const setCustom = (value: string): void => {
    const presets = draft.viewports.filter((name) => PRESET_VIEWPORTS.includes(name));
    onDraft({ viewports: value.trim() === '' ? presets : [...presets, value.trim()] });
  };

  return (
    <div className="finding">
      <div className="row">
        <label htmlFor="journey-name">Journey name</label>
        <input
          id="journey-name"
          type="text"
          value={draft.name}
          maxLength={120}
          placeholder="Recover from an invalid teammate email"
          aria-invalid={errors.name !== undefined}
          aria-describedby={errors.name ? 'journey-name-error' : undefined}
          onChange={(event) => onDraft({ name: event.target.value })}
        />
        {errors.name && (
          <p className="fielderror" id="journey-name-error">
            Give the journey a short name.
          </p>
        )}
      </div>

      <div className="row">
        <label htmlFor="journey-goal">User goal</label>
        <p className="hint" id="journey-goal-hint">
          What the user was trying to get done, in their words. No button names.
        </p>
        <textarea
          id="journey-goal"
          rows={2}
          aria-describedby={errors.goal ? 'journey-goal-hint journey-goal-error' : 'journey-goal-hint'}
          aria-invalid={errors.goal !== undefined}
          value={draft.goal}
          onChange={(event) => onDraft({ goal: event.target.value })}
        />
        {errors.goal && (
          <p className="fielderror" id="journey-goal-error">
            Say what the user was trying to get done.
          </p>
        )}
      </div>

      <fieldset className="row viewports">
        <legend>Viewports to run on</legend>
        <div className="viewports__choices">
          {PRESET_VIEWPORTS.map((name) => {
            const size = VIEWPORT_PRESETS[name]!;
            return (
              <label key={name} className="choice">
                <input
                  type="checkbox"
                  checked={draft.viewports.includes(name)}
                  onChange={(event) => toggleViewport(name, event.target.checked)}
                />
                <span>
                  {VIEWPORT_NAMES[name] ?? name}{' '}
                  <span className="choice__detail">
                    {size.width}×{size.height}
                  </span>
                </span>
              </label>
            );
          })}
          <label className="choice choice--custom" htmlFor="viewport-custom">
            <span>Custom size</span>
            <input
              id="viewport-custom"
              type="text"
              inputMode="text"
              placeholder="1440x900"
              value={custom}
              aria-invalid={typeof customProblem === 'string'}
              onChange={(event) => setCustom(event.target.value)}
            />
          </label>
        </div>
        {errors.viewports && <p className="fielderror">{errors.viewports}</p>}
      </fieldset>

      <div className="pair">
        <div className="row">
          <label htmlFor="finding-observed">Observed problem</label>
          <p className="hint" id="finding-observed-hint">
            What went wrong in the session.
          </p>
          <textarea
            id="finding-observed"
            rows={3}
            aria-describedby="finding-observed-hint"
            value={draft.observed}
            onChange={(event) => onDraft({ observed: event.target.value })}
          />
        </div>
        <div className="row">
          <label htmlFor="finding-expected">Expected recovery</label>
          <p className="hint" id="finding-expected-hint">
            What the user should have been able to do.
          </p>
          <textarea
            id="finding-expected"
            rows={3}
            aria-describedby="finding-expected-hint"
            value={draft.expected}
            onChange={(event) => onDraft({ expected: event.target.value })}
          />
        </div>
      </div>

      <fieldset className="private">
        <legend>Private, for you only</legend>
        <p className="hint">
          Kept in this browser tab and left out of the exported file unless you tick the box. The runner never reads or prints these.
        </p>
        <div className="row">
          <label htmlFor="private-replay">Replay reference</label>
          <input
            id="private-replay"
            type="text"
            autoComplete="off"
            placeholder="Link or run ID of the session replay"
            value={privateFields.replay}
            onChange={(event) => onPrivate({ replay: event.target.value })}
          />
        </div>
        <div className="row">
          <label htmlFor="private-notes">Private notes</label>
          <textarea id="private-notes" rows={2} value={privateFields.notes} onChange={(event) => onPrivate({ notes: event.target.value })} />
        </div>
        <label className="choice">
          <input type="checkbox" checked={includePrivate} onChange={(event) => onIncludePrivate(event.target.checked)} />
          <span>Include the private fields in the exported file</span>
        </label>
      </fieldset>
    </div>
  );
}
