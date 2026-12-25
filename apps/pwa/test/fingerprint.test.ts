import { describe, expect, it } from 'vitest';
import { type Expected, checkAnswer, checkSignature, derToRaw, toBase64url } from '../src/lib/fingerprint.ts';

const HOST = 'app.example';
const challenge = crypto.getRandomValues(new Uint8Array(32));
const want: Expected = { type: 'webauthn.get', challenge, origin: `https://${HOST}`, host: HOST };
const text = (s: string) => new Uint8Array(new TextEncoder().encode(s));

const client = (over: object = {}) =>
  text(
    JSON.stringify({
      type: 'webauthn.get',
      challenge: toBase64url(challenge),
      origin: `https://${HOST}`,
      ...over,
    }),
  );
async function auth(flags = 0x05, host = HOST) {
  const out = new Uint8Array(37);
  out.set(new Uint8Array(await crypto.subtle.digest('SHA-256', text(host))));
  out[32] = flags;
  return out;
}

describe('the answer of the fingerprint reader', () => {
  it('holds only for our challenge, our address and a recognised person', async () => {
    expect(await checkAnswer(client(), await auth(), want)).toBe(true);
    expect(await checkAnswer(client({ challenge: 'AAAA' }), await auth(), want)).toBe(false);
    expect(await checkAnswer(client({ origin: 'https://other.example' }), await auth(), want)).toBe(false);
    expect(await checkAnswer(client({ type: 'webauthn.create' }), await auth(), want)).toBe(false);
    expect(await checkAnswer(client(), await auth(0x05, 'other.example'), want)).toBe(false);
    // Touched, but nobody recognised (no "user verified" flag); and the other way round.
    expect(await checkAnswer(client(), await auth(0x01), want)).toBe(false);
    expect(await checkAnswer(client(), await auth(0x04), want)).toBe(false);
    expect(await checkAnswer(text('not json'), await auth(), want)).toBe(false);
    expect(await checkAnswer(client(), new Uint8Array(10), want)).toBe(false);
  });

  const signedBytes = async (a: Uint8Array, c: Uint8Array<ArrayBuffer>) =>
    new Uint8Array([...a, ...new Uint8Array(await crypto.subtle.digest('SHA-256', c))]);

  /** Two 32-byte numbers → DER, as phones send them. */
  function toDer(raw: Uint8Array) {
    const int = (n: Uint8Array) => {
      let v = [...n];
      while (v.length > 1 && v[0] === 0) v = v.slice(1);
      if (v[0]! & 0x80) v = [0, ...v];
      return [0x02, v.length, ...v];
    };
    const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
    return new Uint8Array([0x30, body.length, ...body]);
  }

  it('checks an ES256 signature (many, so short and long numbers both occur)', async () => {
    const algorithm = { name: 'ECDSA', namedCurve: 'P-256' };
    const mine = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
    const other = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
    const key = {
      publicKey: toBase64url(await crypto.subtle.exportKey('spki', mine.publicKey)),
      alg: -7,
    };
    for (let i = 0; i < 300; i++) {
      const c = client({ i });
      const a = await auth();
      const sign = async (k: CryptoKey) =>
        toDer(
          new Uint8Array(
            await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, await signedBytes(a, c)),
          ),
        );
      expect(await checkSignature(key, await sign(mine.privateKey), a, c)).toBe(true);
      expect(await checkSignature(key, await sign(other.privateKey), a, c)).toBe(false);
      expect(await checkSignature(key, await sign(mine.privateKey), a, client({ i: -1 }))).toBe(false);
    }
    expect(derToRaw(new Uint8Array([1, 2, 3]))).toBeNull();
  });

  it('checks an RS256 signature, and refuses any other kind of key', async () => {
    const pair = await crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: 'SHA-256',
      },
      true,
      ['sign', 'verify'],
    );
    const publicKey = toBase64url(await crypto.subtle.exportKey('spki', pair.publicKey));
    const a = await auth();
    const c = client();
    const signature = new Uint8Array(
      await crypto.subtle.sign('RSASSA-PKCS1-v1_5', pair.privateKey, await signedBytes(a, c)),
    );
    expect(await checkSignature({ publicKey, alg: -257 }, signature, a, c)).toBe(true);
    signature[5]! ^= 1;
    expect(await checkSignature({ publicKey, alg: -257 }, signature, a, c)).toBe(false);
    expect(await checkSignature({ publicKey, alg: -8 }, signature, a, c)).toBe(false);
  });
});
