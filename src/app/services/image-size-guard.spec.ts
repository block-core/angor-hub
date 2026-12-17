import { isImageOversized, MAX_IMAGE_BYTES } from './image-size-guard';

describe('isImageOversized', () => {
  const respond = (status: number, length?: string) => async () =>
    new Response(null, { status, headers: length === undefined ? {} : { 'content-length': length } });

  it('flags files larger than 1 MB', async () => {
    expect(await isImageOversized('https://h/a.png', MAX_IMAGE_BYTES, respond(200, String(MAX_IMAGE_BYTES + 1)))).toBeTrue();
    expect(await isImageOversized('https://h/a.png', MAX_IMAGE_BYTES, respond(200, '6166000'))).toBeTrue();
  });

  it('accepts files at or under 1 MB', async () => {
    expect(await isImageOversized('https://h/a.png', MAX_IMAGE_BYTES, respond(200, String(MAX_IMAGE_BYTES)))).toBeFalse();
    expect(await isImageOversized('https://h/a.png', MAX_IMAGE_BYTES, respond(200, '42000'))).toBeFalse();
  });

  it('fails open when the size is unknown', async () => {
    expect(await isImageOversized('https://h/a.png', MAX_IMAGE_BYTES, respond(200))).toBeFalse(); // no header
    expect(await isImageOversized('https://h/a.png', MAX_IMAGE_BYTES, respond(404, '9999999'))).toBeFalse(); // error status
    expect(await isImageOversized('https://h/a.png', MAX_IMAGE_BYTES, async () => { throw new TypeError('CORS'); })).toBeFalse();
  });

  it('sends a cross-origin HEAD request', async () => {
    const fetchFn = jasmine.createSpy().and.callFake(respond(200, '1'));
    await isImageOversized('https://h/a.png', MAX_IMAGE_BYTES, fetchFn);
    expect(fetchFn.calls.mostRecent().args[0]).toBe('https://h/a.png');
    expect(fetchFn.calls.mostRecent().args[1]).toEqual(jasmine.objectContaining({ method: 'HEAD', mode: 'cors' }));
  });
});
