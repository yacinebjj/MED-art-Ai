import { strict as assert } from "node:assert";
import { test } from "node:test";
import { derivePomodoroPhase, pomodoroSessionSeconds, pomodoroStep } from "@/lib/pomodoro/schedule";

const TIMING = { study: 25, rest: 5, cycles: 2 };

test("a phone that slept keeps the time that went by, and the right phase", () => {
  // The screen locked 10 minutes into the first focus, for 17 minutes.
  const seconds = 10 * 60 + pomodoroStep(10 * 60, 17 * 60, TIMING);
  assert.equal(seconds, 27 * 60);
  const phase = derivePomodoroPhase(seconds, TIMING);
  assert.equal(phase.mode, "break");
  assert.equal(phase.phaseRemaining, 3 * 60);
});

test("a whole night on the table is not study time", () => {
  const session = pomodoroSessionSeconds(TIMING);
  assert.equal(session, 60 * 60);
  const added = pomodoroStep(55 * 60, 8 * 3600, TIMING);
  assert.equal(added, 5 * 60);
  assert.equal(derivePomodoroPhase(55 * 60 + added, TIMING).isComplete, true);
});

test("an ordinary second is a second; a session set running again after its end is a stopwatch", () => {
  assert.equal(pomodoroStep(100, 1, TIMING), 1);
  assert.equal(pomodoroStep(60 * 60, 1, TIMING), 1);
  assert.equal(pomodoroStep(100, 1, null), 1);
});
