/**
 * Optional image resizing for project cards.
 *
 * Project banners and avatars are often multi-megabyte originals (e.g. a 1.8 MB
 * 1024x1024 PNG shown at 72x72). A hub operator can route them through a
 * resizer by setting `imageProxyUrl` in `window.__ANGOR_HUB_CONFIG__` (config.js),
 * as a template with `{url}` (URL-encoded original) and `{width}` placeholders:
 *
 *   imageProxyUrl: 'https://wsrv.nl/?url={url}&w={width}&output=webp&q=75'
 *
 * Disabled by default: using a third-party resizer lets that service see which
 * images visitors load, so it must be an explicit choice. A self-hosted
 * resizer (imgproxy, weserv) or thumbnails from the media server avoid that.
 */
export function resizedImageUrl(url: string | undefined | null, width: number, template?: string): string | undefined {
  if (!url) return undefined;
  const tpl = template ?? (window as { __ANGOR_HUB_CONFIG__?: { imageProxyUrl?: string } }).__ANGOR_HUB_CONFIG__?.imageProxyUrl;
  // Only proxy absolute http(s) URLs; data:, blob: and relative URLs stay untouched.
  if (!tpl || !/^https?:\/\//i.test(url)) return url;
  return tpl.replace('{url}', encodeURIComponent(url)).replace('{width}', String(width));
}
