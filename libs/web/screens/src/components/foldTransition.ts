/**
 * Applies a fold state update instantly. The entry flow used to wrap these in View Transitions;
 * they were removed so fast, repeated logging never waits on (or taps into) an animation snapshot.
 * The `enabled` flag is kept for call-site compatibility.
 */
export function runFoldTransition(update: () => void, _enabled = true): void {
  update();
}
