import crypto from 'node:crypto';
import { describe, expect, it } from '@jest/globals';
import { decryptText, encryptText, safeCompare, sha256 } from '../../src/utils/crypto.js';

describe('Crypto utilities (AES-256-GCM & hashing)', () => {
  const testKey = crypto.randomBytes(32).toString('hex');

  it('encrypts and decrypts sensitive tokens accurately', () => {
    const secret = 'gho_example_secret_token_value_12345';
    const encrypted = encryptText(secret, testKey);

    expect(encrypted.iv).toBeTruthy();
    expect(encrypted.content).not.toBe(secret);
    expect(encrypted.tag).toBeTruthy();

    const decrypted = decryptText(encrypted, testKey);
    expect(decrypted).toBe(secret);
  });

  it('rejects tampered ciphertext or authentication tag', () => {
    const encrypted = encryptText('gho_sensitive_token', testKey);
    const tampered = {
      ...encrypted,
      tag: '0'.repeat(encrypted.tag.length),
    };

    expect(() => decryptText(tampered, testKey)).toThrow();
  });

  it('performs constant-time comparison and deterministic sha256', () => {
    expect(safeCompare('abc123', 'abc123')).toBe(true);
    expect(safeCompare('abc123', 'abc124')).toBe(false);
    expect(safeCompare('short', 'longer-string')).toBe(false);
    expect(sha256('hello')).toBe(sha256('hello'));
    expect(sha256('hello')).not.toBe(sha256('world'));
  });
});
