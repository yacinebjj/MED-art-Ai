// As tests/explication/setup.mjs (TypeScript, « @/ » paths), with a browser that has no
// screen, no sound and no patience: tests/tableau/world.ts, there before any module looks for it.
import "../explication/setup.mjs";
await import("./world.ts");
