/** Largest image the hub will load for a project card (1 MB). */
export const MAX_IMAGE_BYTES = 1024 * 1024;

/**
 * Asks the image host for the file size (cross-origin HEAD, `Content-Length`)
 * without downloading it, and reports whether it is over the limit.
 *
 * Fails open: if the size cannot be determined (host blocks CORS, no length
 * header, error status, timeout) the image is treated as acceptable, so a
 * host that hides sizes is never blocked. Hosts that do report sizes (e.g.
 * blossom.angor.io, nostr.build, twimg, primal) are enforced.
 */
export async function isImageOversized(
  url: string,
  maxBytes = MAX_IMAGE_BYTES,
  fetchFn: typeof fetch = (input, init) => fetch(input, init),
  timeoutMs = 3000,
): Promise<boolean> {
  try {
    const response = await fetchFn(url, { method: 'HEAD', mode: 'cors', signal: AbortSignal.timeout(timeoutMs) });
    if (!response.ok) return false;
    const length = Number(response.headers.get('content-length'));
    return Number.isFinite(length) && length > maxBytes;
  } catch {
    return false;
  }
}
