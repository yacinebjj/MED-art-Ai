"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { knownFileLink, requestFileLink } from "@/lib/file-link-client";

interface Shown {
  address: string;
  url: string | null;
  failed: boolean;
}

/**
 * The link that opens one of the student's files (lib/stored-file.ts): null
 * while it is asked for. `renew` asks for another one, when the last did not
 * open the file or could not be had. An address that is not one of our files
 * is its own link.
 */
export function useFileLink(address: string): { url: string | null; failed: boolean; renew: () => void } {
  const [state, setState] = useState<Shown>(() => ({ address, url: knownFileLink(address), failed: false }));
  const wanted = useRef<string | null>(null);

  const ask = useCallback(
    (fresh: boolean) => {
      setState((now) => (now.address === address ? { ...now, failed: false } : { address, url: null, failed: false }));
      requestFileLink(address, fresh).then(
        (url) => wanted.current === address && setState({ address, url, failed: false }),
        () => wanted.current === address && setState((now) => ({ ...now, failed: true }))
      );
    },
    [address]
  );

  useEffect(() => {
    wanted.current = address;
    const askIfNeeded = () => {
      if (document.visibilityState !== "hidden" && knownFileLink(address) === null) ask(false);
    };
    const known = knownFileLink(address);
    if (known === null) ask(false);
    else setState((now) => (now.address === address && now.url === known ? now : { address, url: known, failed: false }));
    // A page left open for hours: its link is renewed when the student comes back to it.
    document.addEventListener("visibilitychange", askIfNeeded);
    return () => {
      wanted.current = null;
      document.removeEventListener("visibilitychange", askIfNeeded);
    };
  }, [address, ask]);

  const renew = useCallback(() => ask(true), [ask]);
  return state.address === address ? { url: state.url, failed: state.failed, renew } : { url: knownFileLink(address), failed: false, renew };
}
