import { useEffect, useRef, useState } from 'react';

import { ACTIONS, STEP_DEFS, paramsOf } from '../../../../flowguard/src/journey/index.ts';
import type { Action, Issue, ParamDef, StepGroup } from '../../../../flowguard/src/journey/index.ts';
import type { DraftStep, GuardRole } from '../model.ts';

interface Props {
  steps: DraftStep[];
  roles: GuardRole[];
  stepLines: Map<string, number>;
  stepIssues: Map<string, Issue[]>;
  onChange: (steps: DraftStep[], announcement?: string) => void;
  makeStep: (action: Action) => DraftStep;
  changeAction: (step: DraftStep, action: Action) => DraftStep;
}

const GROUPS: { group: StepGroup; label: string }[] = [
  { group: 'action', label: 'What the user does' },
  { group: 'assert', label: 'What must be true' },
  { group: 'recovery', label: 'Recovery check' },
];

function ActionOptions() {
  return (
    <>
      {GROUPS.map(({ group, label }) => (
        <optgroup key={group} label={label}>
          {ACTIONS.filter((action) => STEP_DEFS[action].group === group).map((action) => (
            <option key={action} value={action}>
              {STEP_DEFS[action].title}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

function ParamInput({ id, spec, value, onChange }: { id: string; spec: ParamDef; value: string; onChange: (value: string) => void }) {
  if (spec.kind === 'enum') {
    return (
      <select id={id} value={value} onChange={(event) => onChange(event.target.value)}>
        {!spec.required && <option value="">(none)</option>}
        {(spec.options ?? []).map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
    );
  }
  if (spec.kind === 'list') {
    return (
      <textarea
        id={id}
        rows={Math.max(2, value.split('\n').length)}
        value={value}
        placeholder="One field label per line"
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  return (
    <input
      id={id}
      type="text"
      autoComplete="off"
      spellCheck={false}
      value={value}
      placeholder={spec.placeholder ?? (spec.required ? '' : 'Optional')}
      onChange={(event) => onChange(event.target.value)}
    />
  );
}

export function StepsEditor({ steps, roles, stepLines, stepIssues, onChange, makeStep, changeAction }: Props) {
  const [adding, setAdding] = useState<Action>('fill');
  const listRef = useRef<HTMLOListElement>(null);
  const focusAfter = useRef<{ id: string; control: string } | undefined>(undefined);

  // Keep keyboard focus on the control that was used, even though its card moved.
  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = undefined;
    const selector = `[data-step="${target.id}"] [data-control="${target.control}"]`;
    const element = listRef.current?.querySelector<HTMLElement>(selector);
    if (element && !element.hasAttribute('disabled')) element.focus();
    else listRef.current?.querySelector<HTMLElement>(`[data-step="${target.id}"] select`)?.focus();
  });

  const update = (index: number, step: DraftStep): void => onChange(steps.map((item, i) => (i === index ? step : item)));

  const move = (index: number, delta: -1 | 1): void => {
    const to = index + delta;
    if (to < 0 || to >= steps.length) return;
    const next = [...steps];
    const [moved] = next.splice(index, 1);
    next.splice(to, 0, moved!);
    focusAfter.current = { id: moved!.id, control: delta === -1 ? 'up' : 'down' };
    onChange(next, `Step moved to position ${to + 1} of ${steps.length}.`);
  };

  const remove = (index: number): void => {
    const neighbour = steps[index + 1] ?? steps[index - 1];
    if (neighbour) focusAfter.current = { id: neighbour.id, control: 'remove' };
    onChange(steps.filter((_, i) => i !== index), `Step ${index + 1} removed. ${steps.length - 1} steps left.`);
  };

  const duplicate = (index: number): void => {
    const copy = { ...makeStep(steps[index]!.action), args: { ...steps[index]!.args } };
    const next = [...steps];
    next.splice(index + 1, 0, copy);
    focusAfter.current = { id: copy.id, control: 'action' };
    onChange(next, `Step ${index + 1} duplicated.`);
  };

  const add = (action: Action): void => {
    const step = makeStep(action);
    focusAfter.current = { id: step.id, control: 'action' };
    onChange([...steps, step], `${STEP_DEFS[action].title} added as step ${steps.length + 1}.`);
  };

  // The whole pattern in one go: remember, the action that goes wrong, the
  // message the user sees, and the check that nothing else was lost.
  const addRecoveryCheck = (): void => {
    const remember = makeStep('rememberFields');
    const mistake = makeStep('click');
    const message = makeStep('expectText');
    const kept = makeStep('expectFieldsKept');
    focusAfter.current = { id: remember.id, control: 'action' };
    onChange([...steps, remember, mistake, message, kept], 'Recovery check added as four steps: remember fields, the action that is rejected, the message the user sees, and expect fields were kept.');
  };

  return (
    <div className="steps">
      {steps.length === 0 ? (
        <div className="empty">
          <p className="empty__title">No steps yet</p>
          <p>Start with “Visit a page”, then add what the user did in the replay, one step at a time.</p>
          <button type="button" className="button button--primary" onClick={() => add('visit')}>
            Add “Visit a page”
          </button>
        </div>
      ) : (
        <ol className="track" ref={listRef}>
          {steps.map((step, index) => {
            const def = STEP_DEFS[step.action];
            const issues = stepIssues.get(step.id) ?? [];
            const role = roles[index];
            const line = stepLines.get(step.id);
            return (
              <li
                key={step.id}
                data-step={step.id}
                className={`step step--${def.group}${role ? ` step--guard-${role}` : ''}${issues.length > 0 ? ' step--invalid' : ''}`}
              >
                <div className="step__node" aria-hidden="true">
                  {index + 1}
                </div>
                <div className="step__card">
                  <div className="step__head">
                    <label className="visually-hidden" htmlFor={`${step.id}-action`}>
                      Step {index + 1}: what happens
                    </label>
                    <select
                      id={`${step.id}-action`}
                      data-control="action"
                      className="step__action"
                      title={def.summary}
                      value={step.action}
                      onChange={(event) => update(index, changeAction(step, event.target.value as Action))}
                    >
                      <ActionOptions />
                    </select>
                    <div className="step__tools" role="group" aria-label={`Step ${index + 1} controls`}>
                      <button type="button" data-control="up" disabled={index === 0} onClick={() => move(index, -1)} aria-label={`Move step ${index + 1} up`}>
                        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 3l5 6H9v4H7V9H3z" fill="currentColor" /></svg>
                      </button>
                      <button
                        type="button"
                        data-control="down"
                        disabled={index === steps.length - 1}
                        onClick={() => move(index, 1)}
                        aria-label={`Move step ${index + 1} down`}
                      >
                        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M8 13l5-6H9V3H7v4H3z" fill="currentColor" /></svg>
                      </button>
                      <button type="button" data-control="duplicate" onClick={() => duplicate(index)} aria-label={`Duplicate step ${index + 1}`}>
                        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5.5 5.5v-3h8v8h-3m-8-5h8v8h-8z" stroke="currentColor" strokeWidth="1.5" fill="none" /></svg>
                      </button>
                      <button type="button" data-control="remove" onClick={() => remove(index)} aria-label={`Remove step ${index + 1}`}>
                        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="2" fill="none" /></svg>
                      </button>
                    </div>
                  </div>

                  {def.group === 'recovery' && <p className="step__summary">{def.summary}</p>}

                  {Object.keys(paramsOf(step.action)).length > 0 && (
                    <div className="step__params">
                      {Object.entries(paramsOf(step.action)).map(([name, spec]) => {
                        const id = `${step.id}-${name}`;
                        return (
                          <div key={name} className={`param param--${spec.kind}`}>
                            <label htmlFor={id}>
                              {spec.label}
                              {!spec.required && <span className="param__optional"> (optional)</span>}
                            </label>
                            <ParamInput
                              id={id}
                              spec={spec}
                              value={step.args[name] ?? ''}
                              onChange={(value) => update(index, { ...step, args: { ...step.args, [name]: value } })}
                            />
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {role === 'start' && <p className="step__guard">Everything from here to the matching check is the mistake and its handling. These fields must come out unchanged.</p>}

                  {issues.length > 0 && (
                    <ul className="step__issues">
                      {issues.map((issue, i) => (
                        <li key={i}>
                          <strong>Line {line}:</strong> {issue.message}
                          {issue.hint ? ` ${issue.hint}` : ''}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <div className="adder">
        <label htmlFor="add-step">Add a step</label>
        <p className="hint" id="add-step-summary">
          {STEP_DEFS[adding].summary}
        </p>
        <div className="adder__row">
          <select id="add-step" aria-describedby="add-step-summary" value={adding} onChange={(event) => setAdding(event.target.value as Action)}>
            <ActionOptions />
          </select>
          <button type="button" className="button" onClick={() => add(adding)}>
            Add step
          </button>
          <button type="button" className="button button--guard" onClick={addRecoveryCheck}>
            Add recovery check
          </button>
        </div>
      </div>
    </div>
  );
}
