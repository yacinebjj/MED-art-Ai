import { clock, device, speech, voice, world, type SpeechEngine } from "./world";
import { Narr, breaths, narrate, type NarrHost } from "@/components/tableau/engine/narration";
import { Voice, type VoiceProblem } from "@/components/tableau/engine/voice";
import { spokenWords } from "@/lib/ai/tableau/speech";
import type { TableauSpeechLang } from "@/lib/ai/tableau/types";

/** One teacher at the board, without the board. */

export const FRENCH = voice("Amélie", "fr-FR");
export const ENGLISH = voice("Samantha", "en-US");
export const ARABIC = voice("Majed", "ar-SA");
export const TEXT = "Le cœur est une pompe. Quand elle faiblit, le débit baisse. Le corps compense : il accélère le cœur. À long terme, ces compensations l'épuisent.";
export const ENGLISH_TEXT = "The heart is a pump. When it weakens, its output falls. The body makes up for it.";

/** The sentences of a text, as they are handed over to a voice. */
export const sentences = (text: string, lang: TableauSpeechLang = "fr"): string[] => breaths(spokenWords(text, lang)).map((b) => b.text);

export class Lesson {
  readonly problems: (VoiceProblem | null)[] = [];
  readonly time = clock();
  readonly voice: Voice;
  held = 0;
  caption = "";
  readonly host: NarrHost;

  constructor(readonly lang: TableauSpeechLang = "fr") {
    this.voice = new Voice(lang, true, (problem) => {
      if (this.problems[this.problems.length - 1] !== problem) this.problems.push(problem);
    });
    this.voice.setLesson(lang);
    this.host = {
      voice: this.voice,
      caption: { node: { dir: "", querySelectorAll: () => [] }, set: (html: string) => void (this.caption = html.replace(/<[^>]+>/g, "")) } as unknown as NarrHost["caption"],
      speed: 1,
      wordClass: "w",
      onClass: "on",
      kick: () => undefined,
      held: () => {
        this.held += 1;
        this.pause();
      },
      current: null,
    };
  }

  /** « Lancer l'explication », « ▶ »: everything speech needs, inside the tap. */
  tap(then: () => void = () => undefined): void {
    world.tap(() => {
      this.voice.unlock();
      then();
    });
  }

  /** Says `text` from a tap. */
  start(text: string): Promise<void> {
    let said: Promise<void> = Promise.resolve();
    this.tap(() => (said = this.say(text)));
    return said;
  }

  say(text: string): Promise<void> {
    return narrate(this.host, this.time.ctx, text);
  }

  pause(): void {
    this.time.clock.paused = true;
    this.host.current?.pause();
  }

  resume(): void {
    this.time.clock.paused = false;
    this.tap(() => this.host.current?.resume());
  }

  get narr(): Narr {
    if (!this.host.current) throw new Error("nothing is being said");
    return this.host.current;
  }

  /** Lets `seconds` go by, or less when `until` holds. Returns the time it took. */
  async run(seconds: number, until: () => boolean = () => false): Promise<number> {
    const from = world.now;
    const dt = 1 / 30;
    while (world.now - from < seconds && !until()) {
      await world.tick(dt);
      const { clock: time } = this.time;
      if (time.paused) continue;
      time.t += dt;
      this.host.current?.update(dt, dt);
    }
    return world.now - from;
  }

  /** Until what is being said is over (a minute at most). */
  finish(): Promise<number> {
    return this.run(60, () => this.narr.done);
  }

  close(): void {
    this.host.current?.finish(true);
    this.voice.destroy();
  }
}

/** A student opens the site on a device, as if for the first time. */
export function visit(voices: SpeechSynthesisVoice[] | null, engine: SpeechEngine = "reads"): void {
  device([], "reads");
  // What an earlier visit learned of the device's voice is forgotten.
  new Voice("fr", true, () => undefined).change("device");
  device(voices, engine);
}

export { speech, voice, world };
