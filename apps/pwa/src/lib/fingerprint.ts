/**
 * Opening the lock screen with the phone's own fingerprint or face check (ADR 0014), offline.
 *
 * WebAuthn with the built-in reader and user verification required. No fingerprint leaves the phone,
 * and the server knows nothing of this: the app keeps the public key and checks every answer itself
 * (challenge, origin, address, user-verified flag, signature). "No error" is never taken as success.
 * A key belongs to one web address, so one made on another address simply counts as not turned on.
 */
export interface FingerprintKey {
  /** Credential id and public key (SPKI), base64url. */
  id: string;
  publicKey: string;
  /** COSE algorithm: -7 (ES256) or -257 (RS256). */
  alg: number;
  /** The address the key was made for. */
  host: string;
}

const ALGORITHMS = [-7, -257];
const TIMEOUT_MS = 60_000;
/** Bits of the authenticator's flags byte: the person was there, and was recognised. */
const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;

type Bytes = Uint8Array<ArrayBuffer>;

const encoder = new TextEncoder();
const bytes = (b: ArrayBuffer | ArrayBufferView): Bytes =>
  new Uint8Array(
    b instanceof ArrayBuffer ? b : (b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer),
  );

export function toBase64url(b: ArrayBuffer | ArrayBufferView): string {
  return btoa(String.fromCharCode(...bytes(b)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}
export function fromBase64url(s: string): Bytes {
  return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
}
const same = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
const random = (n: number): Bytes => crypto.getRandomValues(new Uint8Array(n));
const sha256 = async (b: Bytes): Promise<Bytes> => new Uint8Array(await crypto.subtle.digest('SHA-256', b));

export interface Expected {
  type: 'webauthn.create' | 'webauthn.get';
  challenge: Uint8Array;
  origin: string;
  host: string;
}

/** Everything in an answer but the signature: our challenge, our address, and a recognised person. */
export async function checkAnswer(clientData: Bytes, authData: Bytes, want: Expected): Promise<boolean> {
  let client: { type?: string; challenge?: string; origin?: string };
  try {
    client = JSON.parse(new TextDecoder().decode(clientData)) as typeof client;
  } catch {
    return false;
  }
  if (client.type !== want.type || client.origin !== want.origin) return false;
  if (client.challenge !== toBase64url(want.challenge as Bytes)) return false;
  if (authData.length < 37) return false;
  if (!same(authData.slice(0, 32), await sha256(encoder.encode(want.host) as Bytes))) return false;
  const flags = authData[32]!;
  return (flags & USER_PRESENT) !== 0 && (flags & USER_VERIFIED) !== 0;
}

/** An ES256 signature comes in DER form; WebCrypto wants the two 32-byte numbers side by side. */
export function derToRaw(der: Bytes): Bytes | null {
  const out = new Uint8Array(64);
  if (der[0] !== 0x30) return null;
  let at = 2;
  for (const end of [32, 64]) {
    if (der[at] !== 0x02) return null;
    const length = der[at + 1]!;
    let n = der.slice(at + 2, at + 2 + length);
    while (n.length > 32 && n[0] === 0) n = n.slice(1);
    if (n.length > 32) return null;
    out.set(n, end - n.length);
    at += 2 + length;
  }
  return out;
}

export async function checkSignature(
  key: Pick<FingerprintKey, 'publicKey' | 'alg'>,
  signature: Bytes,
  authData: Bytes,
  clientData: Bytes,
): Promise<boolean> {
  const hash = await sha256(clientData);
  const signed = new Uint8Array(authData.length + hash.length);
  signed.set(authData);
  signed.set(hash, authData.length);
  const spki = fromBase64url(key.publicKey);
  if (key.alg === -7) {
    const raw = derToRaw(signature);
    if (!raw) return false;
    const pub = await crypto.subtle.importKey('spki', spki, { name: 'ECDSA', namedCurve: 'P-256' }, false, [
      'verify',
    ]);
    return crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, pub, raw, signed);
  }
  if (key.alg === -257) {
    const rsa = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
    return crypto.subtle.verify(
      rsa,
      await crypto.subtle.importKey('spki', spki, rsa, false, ['verify']),
      signature,
      signed,
    );
  }
  return false;
}

/** Whether this phone can do it at all. Screens skip the question silently when not. */
export async function fingerprintAvailable(): Promise<boolean> {
  try {
    return (
      typeof PublicKeyCredential !== 'undefined' &&
      typeof AuthenticatorAttestationResponse !== 'undefined' &&
      // Older browsers can't hand over the public key, so the app could not check anything.
      'getPublicKey' in AuthenticatorAttestationResponse.prototype &&
      (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
    );
  } catch {
    return false;
  }
}

/** Turns it on: null when the person cancelled or the answer does not hold. */
export async function createFingerprint(name: string): Promise<FingerprintKey | null> {
  const challenge = random(32);
  const host = location.hostname;
  try {
    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { id: host, name: 'Yegna' },
        // The phone shows the name when it asks; the id is random and means nothing elsewhere.
        user: { id: random(16), name, displayName: name },
        pubKeyCredParams: ALGORITHMS.map((alg) => ({ type: 'public-key' as const, alg })),
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
          residentKey: 'discouraged',
        },
        attestation: 'none',
        timeout: TIMEOUT_MS,
      },
    })) as PublicKeyCredential | null;
    if (!credential) return null;
    const answer = credential.response as AuthenticatorAttestationResponse;
    const publicKey = answer.getPublicKey();
    const alg = answer.getPublicKeyAlgorithm();
    if (!publicKey || !ALGORITHMS.includes(alg)) return null;
    const ok = await checkAnswer(bytes(answer.clientDataJSON), bytes(answer.getAuthenticatorData()), {
      type: 'webauthn.create',
      challenge,
      origin: location.origin,
      host,
    });
    if (!ok) return null;
    return { id: toBase64url(credential.rawId), publicKey: toBase64url(publicKey), alg, host };
  } catch {
    return null;
  }
}

/** Asks for the finger. True only when every check holds. */
export async function askFingerprint(key: FingerprintKey): Promise<boolean> {
  const challenge = random(32);
  try {
    const credential = (await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: key.host,
        allowCredentials: [{ type: 'public-key', id: fromBase64url(key.id), transports: ['internal'] }],
        userVerification: 'required',
        timeout: TIMEOUT_MS,
      },
    })) as PublicKeyCredential | null;
    if (!credential || toBase64url(credential.rawId) !== key.id) return false;
    const answer = credential.response as AuthenticatorAssertionResponse;
    const clientData = bytes(answer.clientDataJSON);
    const authData = bytes(answer.authenticatorData);
    return (
      (await checkAnswer(clientData, authData, {
        type: 'webauthn.get',
        challenge,
        origin: location.origin,
        host: key.host,
      })) && (await checkSignature(key, bytes(answer.signature), authData, clientData))
    );
  } catch {
    return false;
  }
}
