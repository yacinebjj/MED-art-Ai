#!/usr/bin/env node
// Atlas Zoom assets: stamps every plate, thumbnail, texture and font URL of the atlas pages
// (public/atlas-zoom/<slug>/index.html and its atlas.txt twin) with a content hash, `?v=<hash>`.
// next.config.mjs serves `/atlas-zoom/*?v=` as immutable for a year: a student's browser never asks again for
// a plate it already holds. Before, every plate was revalidated (`max-age=0, must-revalidate`) on every visit
// and again after every eviction from the engine's memory during a dive: a network round trip before the next
// plate could even start decoding. Runs before every build (package.json "build"), so a replaced plate gets
// a new URL by itself. Never fails a build: on any problem it warns and leaves the pages as they are.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PUBLIC = join(process.cwd(), "public");
const ATLASES = join(PUBLIC, "atlas-zoom");
const ASSET_URL = /\/atlas-zoom\/[A-Za-z0-9._/-]+?\.(?:webp|woff2|png|jpe?g)(?:\?v=[0-9a-f]+)?/g;

try {
  const hashes = new Map();
  const versionOf = (path) => {
    if (!hashes.has(path)) {
      const file = join(PUBLIC, path);
      hashes.set(path, existsSync(file) ? createHash("sha256").update(readFileSync(file)).digest("hex").slice(0, 10) : null);
    }
    return hashes.get(path);
  };
  let pages = 0;
  let updated = 0;
  const missing = new Set();
  for (const slug of readdirSync(ATLASES)) {
    if (!existsSync(join(ATLASES, slug, "index.html"))) continue;
    for (const name of ["index.html", "atlas.txt"]) {
      const file = join(ATLASES, slug, name);
      if (!existsSync(file)) continue;
      const source = readFileSync(file, "utf8");
      const stamped = source.replace(ASSET_URL, (url) => {
        const path = url.split("?")[0];
        const version = versionOf(path);
        if (!version) {
          missing.add(path);
          return path;
        }
        return `${path}?v=${version}`;
      });
      pages++;
      if (stamped !== source) {
        writeFileSync(file, stamped);
        updated++;
      }
    }
  }
  const lost = missing.size ? `; ${missing.size} referenced file(s) not found, left unversioned: ${[...missing].slice(0, 5).join(", ")}` : "";
  console.log(`[atlas-versions] ${pages} atlas pages checked, ${updated} updated, ${hashes.size} assets hashed${lost}`);
} catch (error) {
  console.warn(`[atlas-versions] skipped: ${error instanceof Error ? error.message : String(error)}`);
}
