import test from 'node:test';
import assert from 'node:assert/strict';
import { validateSharedEditorPreview, assertNativeMetaSafeZone } from '../lib/nativeMetaSafeZone.mjs';

const video = { trackKind: 'video', assetKind: 'video', url: 'https://example.test/guide.mp4' };
const caption = { trackKind: 'caption', textContent: '장면 안내' };
const props = { width: 1920, height: 1080, clips: [video, caption] };
test('ordinary landscape video and captions open in the shared editor while native admission stays strict', () => {
  assert.doesNotThrow(() => validateSharedEditorPreview(props));
  assert.throws(() => assertNativeMetaSafeZone(props), { code: 'NATIVE_RENDER_UNSUPPORTED_FORMAT' });
});
test('plain imported portrait media previews while native or marked content keeps its strict validation', () => {
  assert.doesNotThrow(() => validateSharedEditorPreview({ ...props, width: 1080, height: 1920 }));
  assert.throws(() => assertNativeMetaSafeZone({ ...props, width: 1080, height: 1920 }), { code: 'ORGANIC_TEXT_MEASUREMENT_REQUIRED' });
  for (const clip of [
    { ...caption, attributes: { text_profile: 'organic-v2' } },
    { ...caption, attributes: { text_style: { layoutVersion: 'organic-v1' } } },
    { ...video, attributes: { native_style: {} } },
    { ...video, attributes: { branded_graphic_v1: {} } },
    { ...video, trackKind: 'overlay' },
    { ...video, effects: [{ kind: 'slow-zoom', contract: 'native-shot-effects-v1' }] },
    { ...video, effects: [{ kind: 'watermark' }] },
  ]) assert.throws(() => validateSharedEditorPreview({ ...props, clips: [clip] }), { code: 'NATIVE_RENDER_UNSUPPORTED_FORMAT' });
});
test('ordinary square and smaller portrait imports retain their own canvas and native measurements remain restricted', () => {
  for (const [width, height] of [[1080, 1080], [720, 1280], [1080, 1350]]) {
    assert.doesNotThrow(() => validateSharedEditorPreview({ ...props, width, height }));
    assert.throws(() => validateSharedEditorPreview({ ...props, width, height, clips: [{ ...caption, attributes: { text_profile: 'organic-v2' } }] }), { code: 'NATIVE_RENDER_UNSUPPORTED_FORMAT' });
  }
  for (const width of [0, -1, 1.5, Infinity, NaN]) assert.throws(() => validateSharedEditorPreview({ ...props, width }));
});
test('standalone image tracks use shared artwork but native overlays remain protected', () => {
  const image = { trackKind: 'image', assetKind: 'image', url: 'https://example.test/frame.jpg' };
  assert.doesNotThrow(() => validateSharedEditorPreview({ ...props, clips: [image] }));
  assert.throws(() => validateSharedEditorPreview({ ...props, clips: [{ ...image, trackKind: 'overlay' }] }), { code: 'NATIVE_RENDER_UNSUPPORTED_FORMAT' });
});
