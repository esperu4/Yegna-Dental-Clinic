import { describe, expect, it } from 'vitest';
import { suggestCode } from '../src/lib/procedures.ts';

describe('suggestCode', () => {
  it('uses the initials, then the first letters, then a digit, skipping taken codes', () => {
    expect(suggestCode('Implant check', new Set())).toBe('IC');
    expect(suggestCode('Scaling', new Set())).toBe('SC');
    expect(suggestCode('Scaling', new Set(['SC']))).toBe('SCA');
    expect(suggestCode('Scaling', new Set(['SC', 'SCA']))).toBe('SC1');
    expect(suggestCode('Deep cleaning of gums', new Set())).toBe('DCO');
    expect(suggestCode('  ', new Set())).toBe('');
  });
});
