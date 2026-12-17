import { resizedImageUrl } from './image-url';

describe('resizedImageUrl', () => {
  const tpl = 'https://resizer.example/?url={url}&w={width}&output=webp';

  it('returns the original URL when no resizer is configured (default)', () => {
    expect(resizedImageUrl('https://blossom.angor.io/a.png', 640)).toBe('https://blossom.angor.io/a.png');
    expect(resizedImageUrl('https://blossom.angor.io/a.png', 640, '')).toBe('https://blossom.angor.io/a.png');
  });

  it('rewrites absolute http(s) URLs through the template', () => {
    expect(resizedImageUrl('https://blossom.angor.io/a.png?x=1&y=2', 160, tpl))
      .toBe('https://resizer.example/?url=https%3A%2F%2Fblossom.angor.io%2Fa.png%3Fx%3D1%26y%3D2&w=160&output=webp');
  });

  it('leaves data:, blob: and relative URLs untouched', () => {
    for (const u of ['data:image/png;base64,AAA', 'blob:http://x/1', '/images/a.png']) {
      expect(resizedImageUrl(u, 160, tpl)).toBe(u);
    }
  });

  it('returns undefined for missing URLs', () => {
    expect(resizedImageUrl(undefined, 160, tpl)).toBeUndefined();
    expect(resizedImageUrl(null, 160, tpl)).toBeUndefined();
    expect(resizedImageUrl('', 160, tpl)).toBeUndefined();
  });
});
