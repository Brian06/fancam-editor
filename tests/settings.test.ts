import { describe, expect, it } from 'vitest';
import { cleanSettings, DEFAULTS } from '../src/lib/settings';

describe('saved settings', () => {
  it('starts with the defaults', () => expect(cleanSettings(null)).toEqual(DEFAULTS));
  it('moves people who never set a name to the new style, and keeps their other choices', () =>
    expect(cleanSettings({ name: '@youraccount', look: 'shadow', x: 0.05, split: 'equal' })).toEqual({ ...DEFAULTS, split: 'equal' }));
  it('keeps an older watermark exactly where it was', () =>
    expect(cleanSettings({ name: '@me', look: 'tape', x: 0.3, y: 0.2 })).toMatchObject({ name: '@me', look: 'tape', align: 0, x: 0.3, y: 0.2 }));
  it('ignores an alignment that makes no sense', () => expect(cleanSettings({ name: '@me', x: 0.3, align: 7 }).align).toBe(0));
});
