/**
 * The manual path from a session replay to a journey. FlowGuard does not read
 * replays: a person watches one and writes down what they saw.
 */
export function ReplayGuide() {
  return (
    <details className="guide">
      <summary>From a session replay to a journey, by hand</summary>
      <ol>
        <li>
          <strong>Watch the replay to the point where the user got stuck.</strong> Note the timestamp. Keep the replay link in the private
          fields below, not in the journey.
        </li>
        <li>
          <strong>Write the goal the way the user had it.</strong> One sentence about the outcome, without naming buttons.
        </li>
        <li>
          <strong>Re-create what the user did as steps.</strong> Use the label a field shows and the name on a button. In your browser's
          developer tools, the Accessibility pane shows both.
        </li>
        <li>
          <strong>Mark what must survive the mistake.</strong> Add “Remember field values” just before the step that goes wrong. After it,
          add a check for the message the user saw, then “Expect fields were kept”.
        </li>
        <li>
          <strong>Finish the journey the way the user wanted to.</strong> Correct only the mistake and check the result they were after.
        </li>
        <li>
          <strong>Export, then prove it fails.</strong> Put the file in your journeys folder and run it against the current app. It should
          fail on the step you saw in the replay. Fix the app, not the journey, and run it again.
        </li>
      </ol>
      <p className="guide__note">
        Nothing here uploads or parses a replay. Use made-up test data in steps: journey files are meant to be committed.
      </p>
    </details>
  );
}
