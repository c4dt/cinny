/*
 * The discovery file (`/.well-known/matrix/client`), read from the homeserver's own
 * address. Cinny asks the server name of the user id (`epfl.ch`), which may redirect
 * without CORS headers; the browser then blocks the request and logs an error on every
 * start. The homeserver's address is known from the session and usually serves the same
 * file with the headers a browser needs.
 */

export type WellKnown = Record<string, unknown> & {
  'm.homeserver': { base_url: string };
};

const trimSlash = (url: string): string => url.replace(/\/+$/, '');

/** The parsed file if it is a usable discovery file, else undefined. */
export const parseWellKnown = (content: unknown): WellKnown | undefined => {
  if (typeof content !== 'object' || content === null) return undefined;
  const hs = (content as Record<string, unknown>)['m.homeserver'];
  if (typeof hs !== 'object' || hs === null) return undefined;
  const baseUrl = (hs as Record<string, unknown>).base_url;
  if (typeof baseUrl !== 'string' || !/^https?:\/\//.test(baseUrl)) return undefined;
  return {
    ...(content as Record<string, unknown>),
    'm.homeserver': { ...(hs as Record<string, unknown>), base_url: trimSlash(baseUrl) },
  };
};

/** The homeserver's own discovery file, or undefined if it has none. */
export const homeserverWellKnown = async (
  request: typeof fetch,
  baseUrl: string
): Promise<WellKnown | undefined> => {
  try {
    const response = await request(`${trimSlash(baseUrl)}/.well-known/matrix/client`, {
      method: 'GET',
    });
    if (response.status !== 200) return undefined;
    return parseWellKnown(await response.json());
  } catch {
    return undefined;
  }
};
