/** One heartbeat as an ECG writes it: P, QRS, T, on 22 units of paper. */
const BEAT = "h3.2q1.1-2.5 2.3 0h1.7l.8 1.5 1.8-9.6 2 12.2 1.1-4.1h1.9q1.7-3.6 3.5 0h3.7";

/**
 * MedArt's own sign while an answer is prepared: the logo's hexagon, a light
 * running along it, and a heart beating through it (sinus rhythm, 60 a
 * minute, and the frame swells with each QRS).
 *  - thinking: alive, until the first word;
 *  - writing: the same, calmer, beside the words as they come;
 *  - rest: still, once the answer is whole.
 * Only transforms and opacities move, on the compositor: it stays fluid while
 * the page works. With reduced motion nothing travels, and it still breathes
 * (.calm-mark, app/copilot-calm.css).
 */
export function PulseMark({ state }: { state: "thinking" | "writing" | "rest" }) {
  return (
    <span aria-hidden="true" className="calm-mark" data-state={state}>
      <i className="calm-mark-glow" />
      <span className="calm-mark-frame">
        <i />
      </span>
      <span className="calm-mark-wave">
        <svg viewBox="0 0 44 28" fill="none">
          <path d={`M0 15${BEAT}${BEAT}`} />
        </svg>
      </span>
    </span>
  );
}
