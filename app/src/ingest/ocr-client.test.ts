import { describe, expect, it } from 'vitest';
import { ocrReachable } from './ocr-client';

describe('ocrReachable', () => {
  it('allows this computer and the extension, not a website', () => {
    expect(ocrReachable({ protocol: 'http:', hostname: 'localhost' })).toBe(true);
    expect(ocrReachable({ protocol: 'http:', hostname: '127.0.0.1' })).toBe(true);
    expect(ocrReachable({ protocol: 'chrome-extension:', hostname: 'abc' })).toBe(true);
    expect(ocrReachable({ protocol: 'https:', hostname: 'maze006.github.io' })).toBe(false);
  });
});
