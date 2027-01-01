#!/usr/bin/env node
/**
 * npm test — every suite of tests/, side by side. Each one is its own process:
 * each has its own stand-ins (tests/<suite>/setup.mjs).
 *
 *   npm test                      all of them
 *   npm test -- support slides    some of them
 *   npm test -- support/rls       one file
 *
 * Nothing here reaches the network, a real account or the real database. What
 * is about the database plays the project's own SQL on a PostgreSQL started for
 * the occasion (tests/support/postgres.ts). Where PostgreSQL is not installed
 * those tests are skipped, and counted as such; on a build machine (CI) that is
 * a failure: a test that did not run must not look like one that passed.
 */
import { spawn } from "node:child_process";
import { readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));

const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 15)) {
  console.error(`The tests need Node.js 22.15 or newer (this is ${process.versions.node}).`);
  process.exit(1);
}

const suites = readdirSync(new URL("../tests", import.meta.url), { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const asked = process.argv.slice(2);
const unknown = asked.filter((name) => !suites.includes(name.split("/")[0]));
if (unknown.length > 0) {
  console.error(`No such suite: ${unknown.join(", ")}. There are: ${suites.join(", ")}.`);
  process.exit(1);
}

function play(name) {
  const [suite, file = "*"] = name.split("/");
  const options = ["--experimental-transform-types", "--disable-warning=ExperimentalWarning", "--import", `./tests/${suite}/setup.mjs`, "--test", "--test-reporter=spec"];
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [...options, `tests/${suite}/${file}.test.ts`], { cwd: ROOT, env: { ...process.env, NO_COLOR: "1" } });
    let said = "";
    child.stdout.setEncoding("utf8").on("data", (text) => (said += text));
    child.stderr.setEncoding("utf8").on("data", (text) => (said += text));
    child.on("close", (code) => {
      const count = (what) => Number(new RegExp(`^\\S+ ${what} (\\d+)$`, "m").exec(said)?.[1] ?? 0);
      const passed = count("pass");
      const skipped = count("skipped");
      const failed = count("fail") + count("cancelled");
      const good = code === 0 && passed > 0 && !(process.env.CI && skipped > 0);
      console.log(`${good ? "ok  " : "FAIL"}  ${name}: ${passed} passed${failed ? `, ${failed} failed` : ""}${skipped ? `, ${skipped} skipped` : ""}`);
      // The reporter ends with the failures alone; before that, everything, one line each.
      if (!good) console.log(said.slice(Math.max(0, said.lastIndexOf("failing tests:"))));
      resolve(good);
    });
  });
}

const results = await Promise.all((asked.length > 0 ? asked : suites).map(play));
process.exit(results.every(Boolean) ? 0 : 1);
