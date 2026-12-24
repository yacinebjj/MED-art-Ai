#!/usr/bin/env node
// Mode Tableau: the Atlas Zoom plates a lesson can put on the board (lib/ai/tableau/atlas-plates.json).
// Read from the atlas pages themselves (public/atlas-zoom/<slug>/atlas.txt: each plate's title and the exact
// position of every named structure), with the plate's size and the same `?v=<hash>` as the atlas pages
// (scripts/atlas-versions.mjs, which runs just before this one on every build), so a plate already seen in the
// Atlas is never downloaded again. Never fails a build: on any problem it warns and keeps the committed file.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const ATLASES = join(process.cwd(), "public", "atlas-zoom");
const CATALOG = join(process.cwd(), "components", "atlas", "atlas-catalog.ts");
const OUTPUT = join(process.cwd(), "lib", "ai", "tableau", "atlas-plates.json");

// Plates whose printed legends the atlas itself corrects (a pin's `note`: an arrow on the wrong structure, two
// names swapped, a wrong mechanism). The atlas shows the correction beside the plate; a board cannot: left out.
// A misprint or a legend printed twice is not a reason to leave a plate out.
const LEFT_OUT = new Set(
  `cavite-orale/p1 cavite-orale/p2 cavite-orale/p3 cavite-orale/p5 cavite-orale/p6
   cerveau-moelle/p1 cerveau-moelle/p2 cerveau-moelle/p3 cerveau-moelle/p6 cerveau-moelle/p7
   coeur/p2 coeur/p3 coeur/p9 estomac/ext foie/p1 foie/p2 foie/p5 foie/p6 foie/p9
   genital-feminin/p2 genital-feminin/p3 genital-feminin/p4 genital-feminin/p5 genital-feminin/p7 genital-feminin/p8
   genital-masculin/p1 genital-masculin/p3 genital-masculin/p7 genital-masculin/p8
   intestin-grele/p3 intestin-grele/p4 intestin-grele/p5 intestin-grele/p8 intestin-grele/p9
   main/muscle0 main/tendon0 main/vaisseau0 main/nerf0
   oesophage/p2 oesophage/p3 oesophage/p7 oesophage/p8 oesophage/p9
   pancreas/p2 pancreas/p3 pancreas/p5 pancreas/p7 pancreas/p9
   poumons/p2 poumons/p6 poumons/p7 poumons/p9 rate/p2 rate/p3 rate/p8 rate/p9
   tronc/p4 tronc/p6 tronc/p7 tronc/p9`.split(/\s+/)
);
const MAX_PINS = 14;

/** The source text of `const <name> = [ … ]`: strings and comments are skipped while matching the brackets. */
function arrayLiteral(source, name) {
  const at = source.search(new RegExp(`^const ${name} = \\[`, "m"));
  if (at < 0) return null;
  const start = source.indexOf("[", at);
  let depth = 0;
  for (let i = start; i < source.length; i++) {
    const c = source[i];
    if (c === "'" || c === '"' || c === "`") {
      for (i++; i < source.length && source[i] !== c; i++) if (source[i] === "\\") i++;
    } else if (c === "/" && source[i + 1] === "/") i = source.indexOf("\n", i);
    else if (c === "/" && source[i + 1] === "*") i = source.indexOf("*/", i) + 1;
    else if (c === "[") depth++;
    else if (c === "]" && --depth === 0) return source.slice(start, i + 1);
  }
  return null;
}

/** Width and height of a WebP file, from its header (VP8, VP8L or VP8X). */
function webpSize(file) {
  const kind = file.toString("latin1", 12, 16);
  if (kind === "VP8X") return [1 + file.readUIntLE(24, 3), 1 + file.readUIntLE(27, 3)];
  if (kind === "VP8 ") return [file.readUInt16LE(26) & 0x3fff, file.readUInt16LE(28) & 0x3fff];
  if (kind === "VP8L") {
    const bits = file.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  throw new Error("not a WebP picture");
}

const plain = (text) => String(text).replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

try {
  const catalog = readFileSync(CATALOG, "utf8");
  const nameOf = (slug) => new RegExp(`slug: "${slug}",[\\s\\S]*?\\bname: "([^"]+)"`).exec(catalog)?.[1] ?? slug;
  const atlases = {};
  let count = 0;
  for (const slug of readdirSync(ATLASES).sort()) {
    const page = join(ATLASES, slug, "atlas.txt");
    if (!existsSync(page)) continue;
    const source = readFileSync(page, "utf8");
    const name = ["PLATES", "TISSUES", "L"].find((candidate) => arrayLiteral(source, candidate));
    if (!name) throw new Error(`${slug}: no list of plates found`);
    const list = vm.runInNewContext(`(${arrayLiteral(source, name)})`, Object.create(null), { timeout: 2000 });
    const plates = {};
    for (const plate of name === "TISSUES" ? list.flatMap((tissue) => tissue.levels) : list) {
      const id = plate.img ?? plate.key;
      const path = join(ATLASES, slug, `${id}.webp`);
      // La Tête dives on through the plates of Cerveau & Moelle: they are listed there.
      if (LEFT_OUT.has(`${slug}/${id}`) || !existsSync(path)) continue;
      const file = readFileSync(path);
      const [w, h] = webpSize(file);
      plates[id] = {
        v: createHash("sha256").update(file).digest("hex").slice(0, 10),
        w,
        h,
        title: plain(plate.title),
        // The pins that only lead to another plate name no structure.
        pins: plate.pins
          .filter((pin) => !pin.portal && !pin.dive && !pin.link)
          .slice(0, MAX_PINS)
          .map((pin) => [Number(pin.x), Number(pin.y), plain(pin.t)]),
      };
      count++;
    }
    if (Object.keys(plates).length) atlases[slug] = { name: nameOf(slug), plates };
  }
  const lines = Object.entries(atlases).map(([slug, atlas]) => {
    const plates = Object.entries(atlas.plates).map(([id, plate]) => `    ${JSON.stringify(id)}: ${JSON.stringify(plate)}`);
    return `  ${JSON.stringify(slug)}: { "name": ${JSON.stringify(atlas.name)}, "plates": {\n${plates.join(",\n")}\n  } }`;
  });
  const text = `{\n${lines.join(",\n")}\n}\n`;
  const same = existsSync(OUTPUT) && readFileSync(OUTPUT, "utf8") === text;
  if (!same) writeFileSync(OUTPUT, text);
  console.log(`[tableau-plates] ${count} plates of ${Object.keys(atlases).length} atlases${same ? "" : ", list updated"}`);
} catch (error) {
  console.warn(`[tableau-plates] skipped: ${error instanceof Error ? error.message : String(error)}`);
}
