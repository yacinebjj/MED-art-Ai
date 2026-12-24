/**
 * Splits markdown at blank lines that are OUTSIDE a fenced code block and
 * whose next line is not indented (an indented line after a blank is a
 * continuation of a list item or an indented block, and splitting there
 * would change how it parses). Trailing whitespace is trimmed from each
 * block so a finished block's string never changes again — which is what
 * lets React.memo skip it (components/assistant/calm/CalmMarkdown.tsx).
 */
export function splitIntoBlocks(text: string): string[] {
  if (!text.trim()) return [];
  const lines = text.split("\n");
  const blocks: string[] = [];
  let current: string[] = [];
  let fenceChar: string | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fence = line.match(/^\s{0,3}(`{3,}|~{3,})/);
    if (fence) {
      if (fenceChar === null) fenceChar = fence[1][0];
      else if (fence[1][0] === fenceChar) fenceChar = null;
    }
    current.push(line);

    if (fenceChar === null && line.trim() === "") {
      let next = i + 1;
      while (next < lines.length && lines[next].trim() === "") next++;
      if (next < lines.length && !/^\s/.test(lines[next]) && current.some((l) => l.trim() !== "")) {
        blocks.push(current.join("\n").replace(/\s+$/, ""));
        current = [];
      }
    }
  }
  const rest = current.join("\n").replace(/\s+$/, "");
  if (rest) blocks.push(rest);
  return blocks;
}
