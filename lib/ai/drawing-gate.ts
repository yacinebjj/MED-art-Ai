/**
 * Drawings only on request, enforced in code for both Copilots: unless the
 * student's message asks for one (wantsDrawing), the routes leave out the
 * schema directive (COPILOT_SVG_DIRECTIVE), add NO_DRAWING_RULE, and pass the
 * reply through withoutDrawings() — no ```svg or ```medart-schema block
 * reaches the student or the saved conversation.
 */

// The request words, in French, English, Arabic, Darja and arabizi: schéma, diagramme, dessine, draw, graph, courbe, tracé…
const LATIN_REQUEST =
  /(?:^|[^a-z\u00e0-\u00ff])(?:svg|sch[eé]ma\w*|ch[eé]ma\w*|diagram\w*|dessin\w*|draw\w*|sketch\w*|chart\w*|graph(?:e|es|s|ique|iques)?|plot\w*|trace(?:r|z|-moi|-nous)?|flow ?chart\w*|organigramme\w*|infographi\w*|mind ?map\w*|carte mentale|visuali[sz]\w*|rsem\w*|rssem\w*)(?![a-z])/i;
const ARABIC_REQUEST = /(?:^|[^\u0600-\u06FF])(?:و|ف|ب)?(?:ال)?(?:ا?رسم(?!ي)(?!\s*(?:ال)?قلب)|شيم[ةا]|مخطط(?!\s*(?:ال)?(?:قلب|كهرب))|خطاطة)/;

/** The student asked for a schema, a diagram, a drawing, a curve or a trace. */
export function wantsDrawing(message: string): boolean {
  return LATIN_REQUEST.test(message) || ARABIC_REQUEST.test(message);
}

export const NO_DRAWING_RULE =
  "SCHÉMAS : l'étudiant n'a demandé ni schéma, ni dessin, ni diagramme — n'en produis aucun : aucun bloc ```svg ou ```medart-schema, aucun dessin en caractères. Les tableaux Markdown restent permis.";

const DRAWING_FENCE = /^\s{0,3}(`{3,}|~{3,})\s*(?:svg|medart-schema)\b/i;
/** A line that may still become a drawing's opening fence: only indentation, fence characters and a language word so far. */
const MAYBE_FENCE = /^\s{0,3}(?:[`~]{0,2}|(?:`{3,}|~{3,})\s*[a-z-]*)$/i;

/**
 * Drops every ```svg / ```medart-schema block from a streamed reply, fences
 * included. Ordinary text streams through as it comes; only a line that may
 * open such a block waits for its end of line.
 */
export function withoutDrawings(): TransformStream<Uint8Array, Uint8Array> {
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  /** The current line, held while it may still open a drawing. */
  let line = "";
  /** The current line already reads as text: the rest of it streams through. */
  let passing = false;
  /** Inside a drawing: the fence that closes it. */
  let fence: string | null = null;

  const feed = (text: string, out: TransformStreamDefaultController<Uint8Array>) => {
    let emitted = "";
    let at = 0;
    while (at < text.length) {
      const newline = text.indexOf("\n", at);
      const piece = newline === -1 ? text.slice(at) : text.slice(at, newline + 1);
      at += piece.length;
      const ended = piece.endsWith("\n");
      if (passing) {
        emitted += piece;
        if (ended) passing = false;
        continue;
      }
      line += piece;
      if (fence) {
        if (ended) {
          if (line.trim().startsWith(fence)) fence = null;
          line = "";
        }
        continue;
      }
      const opening = DRAWING_FENCE.exec(line);
      if (ended) {
        if (opening) fence = opening[1];
        else emitted += line;
        line = "";
      } else if (!opening && !MAYBE_FENCE.test(line)) {
        emitted += line;
        line = "";
        passing = true;
      }
    }
    if (emitted) out.enqueue(encoder.encode(emitted));
  };

  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, out) {
      feed(decoder.decode(chunk, { stream: true }), out);
    },
    flush(out) {
      feed(decoder.decode(), out);
      // The reply ended on a line that never finished: it was text unless it opened a drawing.
      if (line && !fence && !DRAWING_FENCE.test(line)) out.enqueue(encoder.encode(line));
    },
  });
}
