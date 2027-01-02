/**
 * Sending a file so that the screen can say how much has left, and so that
 * « Annuler » really stops it: fetch() offers neither for what is being sent,
 * XMLHttpRequest does. Used by lib/upload-client.ts, for the direct sending to
 * the storage (through lib/supabase/client.ts, which makes that request) and
 * for the pieces relayed by MedArt's own server.
 */

export interface UploadFollower {
  /** Bytes that have left so far, out of the whole request. */
  onSent?: (sent: number, total: number) => void;
  /** Stops the request: it then fails as an aborted fetch() does. */
  signal?: AbortSignal;
}

const followers = new Map<string, UploadFollower>();

/** Follows the direct sending to this storage path, from now until the returned function is called. */
export function followUpload(path: string, follower: UploadFollower): () => void {
  followers.set(path, follower);
  return () => void followers.delete(path);
}

/** Who follows this request of the Supabase client, if it is a file leaving for the storage. */
export function uploadFollower(method: string, url: string): UploadFollower | null {
  if (method !== "PUT" || followers.size === 0) return null;
  const [, path] = /\/object\/upload\/sign\/[^/]+\/([^?]+)/.exec(url) ?? [];
  return (path && followers.get(path)) || null;
}

/** As fetch(url, init), followed. Fails the same way: a TypeError without network, an AbortError when stopped. */
export function fetchFollowed(url: string, init: RequestInit, follower: UploadFollower): Promise<Response> {
  return new Promise((resolve, reject) => {
    const signals = [init.signal, follower.signal].filter((signal): signal is AbortSignal => !!signal);
    const stopped = () => new DOMException("The sending was stopped.", "AbortError");
    if (signals.some((signal) => signal.aborted)) {
      reject(stopped());
      return;
    }
    const request = new XMLHttpRequest();
    const stop = () => request.abort();
    const settle = (end: () => void) => {
      signals.forEach((signal) => signal.removeEventListener("abort", stop));
      end();
    };
    request.open(init.method ?? "GET", url);
    new Headers(init.headers).forEach((value, name) => request.setRequestHeader(name, value));
    request.upload.onprogress = (event) => follower.onSent?.(event.loaded, event.total);
    request.onload = () =>
      settle(() => {
        const empty = request.status === 204 || request.status === 205 || request.status === 304;
        resolve(new Response(empty ? null : request.responseText, { status: request.status, headers: { "content-type": request.getResponseHeader("content-type") ?? "application/json" } }));
      });
    request.onerror = () => settle(() => reject(new TypeError("Failed to fetch")));
    request.onabort = () => settle(() => reject(stopped()));
    signals.forEach((signal) => signal.addEventListener("abort", stop));
    request.send(init.body as XMLHttpRequestBodyInit | null | undefined);
  });
}
