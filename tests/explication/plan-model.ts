/** What the text model answers when it chooses the illustrations: twenty of the blocks it is offered, spread over the lesson. */

export interface Request {
  system: string;
  user: string;
}

export interface Illustration {
  marqueur: string;
  bloc: number;
  extrait: string;
  legende: string;
  description: string;
}

export function illustrate({ system, user }: Request): Illustration[] {
  const count = Number(/Exactly (\d+) illustrations/.exec(system)![1]);
  const [text, already = ""] = user.split("ALREADY ORDERED");
  const taken = new Set(Array.from(already.matchAll(/^- \[(\d+)\]/gm), ([, bloc]) => Number(bloc)));
  const offered = Array.from(text.matchAll(/^\[(\d+)\] (.+)$/gm), ([, bloc, content]) => ({ bloc: Number(bloc), content }));
  const free = offered.filter(({ bloc }) => !taken.has(bloc));
  return Array.from({ length: count }, (_, i) => {
    const { bloc, content } = free.length >= count ? free[Math.floor((i * free.length) / count)] : offered[i % offered.length];
    const extrait = content.split(" ").slice(2, 10).join(" ");
    return {
      marqueur: `[IMG_${String(i + 1).padStart(2, "0")}]`,
      bloc,
      extrait,
      legende: extrait,
      description: `Coronal section number ${i + 1} of block ${bloc}: the inflamed tissue seen in "close view", with its swollen capillary | and the neutrophils crossing its wall.`,
    };
  });
}
