import { onAccountLeft } from "@/lib/account-memory";
import { storedFile } from "@/lib/stored-file";

/**
 * The links of the student's files, as the page gets them (app/api/files):
 * one request per file, then the same link until shortly before it stops
 * opening the file. Forgotten when the account leaves.
 */
const links = new Map<string, { url: string; goodUntil: number }>();
const requests = new Map<string, Promise<string>>();
onAccountLeft(() => {
  links.clear();
  requests.clear();
});

/** What opens this address right now without asking anyone; null when a link has to be asked for. */
export function knownFileLink(address: string): string | null {
  if (!storedFile(address)) return address;
  const link = links.get(address);
  return link && Date.now() < link.goodUntil ? link.url : null;
}

/** `fresh`: the last link did not open the file. */
export function requestFileLink(address: string, fresh = false): Promise<string> {
  const known = fresh && storedFile(address) ? null : knownFileLink(address);
  if (known !== null) return Promise.resolve(known);
  const running = requests.get(address);
  if (running) return running;
  const request: Promise<string> = fetch(`/api/files?file=${encodeURIComponent(address)}${fresh ? "&fresh=1" : ""}`)
    .then(async (response) => {
      const data = (await response.json().catch(() => null)) as { url?: unknown; opensFor?: unknown; error?: unknown } | null;
      if (!response.ok || typeof data?.url !== "string") throw new Error(typeof data?.error === "string" ? data.error : `HTTP ${response.status}`);
      // On the phone's own clock, which can be wrong; the last tenth is left unused.
      if (requests.get(address) === request) links.set(address, { url: data.url, goodUntil: Date.now() + Number(data.opensFor) * 900 });
      return data.url;
    })
    .finally(() => {
      if (requests.get(address) === request) requests.delete(address);
    });
  requests.set(address, request);
  return request;
}
