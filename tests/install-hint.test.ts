import { describe, expect, it } from 'vitest';
import { iosTab } from '../src/ui/InstallHint';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15';
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const DROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

describe('Hinweis auf den Home-Bildschirm', () => {
  it('erscheint nur auf iPhone und iPad im Browserfenster', () => {
    expect(iosTab({ userAgent: IPHONE, maxTouchPoints: 5 }, false)).toBe('iPhone');
    expect(iosTab({ userAgent: MAC, maxTouchPoints: 5 }, false)).toBe('iPad');
    expect(iosTab({ userAgent: MAC, maxTouchPoints: 0 }, false)).toBeNull();
    expect(iosTab({ userAgent: WIN, maxTouchPoints: 10 }, false)).toBeNull();
    expect(iosTab({ userAgent: DROID, maxTouchPoints: 5 }, false)).toBeNull();
  });
  it('verschwindet, sobald die App vom Home-Bildschirm läuft', () => {
    expect(iosTab({ userAgent: IPHONE, maxTouchPoints: 5 }, true)).toBeNull();
    expect(iosTab({ userAgent: IPHONE, maxTouchPoints: 5, standalone: true }, false)).toBeNull();
  });
});
