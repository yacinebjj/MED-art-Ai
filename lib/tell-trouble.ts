/**
 * Something broke on this page: the team is told (lib/trouble-report.ts →
 * « AI military chat » in /admin). The code that says it is only fetched then:
 * a page that works never carries it.
 */
const report = () => import("@/lib/trouble-report");

/** `blocked`: the student is left in front of an error screen. `event`: what the window said of the error. */
export function tellTrouble(error: unknown, blocked = false, event?: ErrorEvent): void {
  // Leaving a page cancels its requests.
  if (!(error instanceof Error) || error.name === "AbortError") return;
  report()
    .then(({ tellError }) => tellError(error, blocked, event))
    .catch(() => undefined);
}

/**
 * A route of ours that failed. Not 502 and 503: those our routes choose to
 * answer (an outside service down, a limit reached), and the server tells what
 * is worth telling of them itself.
 */
export function tellServerFailure(route: string, status: number): void {
  if (status < 500 || status === 502 || status === 503) return;
  report()
    .then((said) => said.tellServerFailure(route, status))
    .catch(() => undefined);
}
