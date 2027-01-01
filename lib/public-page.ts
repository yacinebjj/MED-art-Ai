import { lookup as resolve, type LookupAddress, type LookupOptions } from "node:dns";
import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { Agent } from "undici";

/**
 * Pages of the public web only, for a link a student gives
 * (app/api/import/url): never a machine of a private network, whatever the
 * writing of its address, and whatever its name answers the second time it is
 * asked. The address is checked before the request (assertPublicUrl, again at
 * every redirection) and once more by the connection itself (publicWeb), which
 * goes to the very address that was checked.
 */

/** What a link that can't be imported is answered, in the student's words. */
export class ImportError extends Error {
  constructor(
    message: string,
    public status: number
  ) {
    super(message);
  }
}

const NOT_ACCESSIBLE = "Cette adresse n'est pas accessible.";

/** Ranges that are not the public Internet (IANA special-purpose registries). */
const special = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 3],
] as const) special.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const) special.addSubnet(net, prefix, "ipv6");

/** IPv6 has a single public range: an IPv4 address written in IPv6, a translated or a local one is outside it. */
const publicV6 = new BlockList();
publicV6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(address: string): boolean {
  const version = isIP(address);
  if (version === 4) return !special.check(address, "ipv4");
  return version === 6 && publicV6.check(address, "ipv6") && !special.check(address, "ipv6");
}

/** Web ports: a link never knocks at another service of a machine. */
const WEB_PORTS = new Set(["", "80", "443", "8080", "8443"]);

/** The link, when it leads to a public web page. Throws ImportError otherwise. */
export async function assertPublicUrl(raw: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ImportError("Adresse invalide.", 400);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new ImportError("Seuls les liens http(s) sont acceptés.", 400);
  if (url.username || url.password) throw new ImportError("Les liens avec identifiants ne sont pas acceptés.", 400);
  if (!WEB_PORTS.has(url.port)) throw new ImportError(NOT_ACCESSIBLE, 400);
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new ImportError(NOT_ACCESSIBLE, 400);
  }
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => []);
  if (addresses.length === 0) throw new ImportError("Ce site est introuvable.", 400);
  if (!addresses.every((entry) => isPublicAddress(entry.address))) throw new ImportError(NOT_ACCESSIBLE, 400);
  return url;
}

type LookupCallback = (error: NodeJS.ErrnoException | null, address: string | LookupAddress[], family?: number) => void;

/** Asked by the connection, right before it opens: it goes to the addresses given here, and nowhere else. */
function lookupPublic(hostname: string, options: LookupOptions, callback: LookupCallback): void {
  resolve(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error, "");
    if (addresses.length === 0 || !addresses.every((entry) => isPublicAddress(entry.address))) return callback(new ImportError(NOT_ACCESSIBLE, 400), "");
    if (options.all) return callback(null, addresses);
    callback(null, addresses[0].address, addresses[0].family);
  });
}

/** For fetch's `dispatcher`. One per import, destroyed with it: a connection kept between two would be dead by the next (see lib/ai/openrouter.ts). */
export const publicWeb = () => new Agent({ connect: { lookup: lookupPublic as never } });
