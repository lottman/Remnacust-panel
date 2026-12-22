import { AxiosInstance } from 'axios';
import { decode, verify } from 'jsonwebtoken';
import { createPublicKey, type JsonWebKeyInput } from 'node:crypto';

const issuer = 'https://oauth.telegram.org';
const requestOptions = { maxRedirects: 0, timeout: 8000, maxContentLength: 64 * 1024 };

export async function exchangeTelegramCode(
    http: AxiosInstance,
    clientId: string,
    clientSecret: string,
    redirectUri: string,
    code: string,
    codeVerifier: string,
): Promise<string> {
    const form = new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: codeVerifier,
    });
    const { data } = await http.post<{ id_token?: unknown }>(`${issuer}/token`, form.toString(), {
        ...requestOptions,
        auth: { username: clientId, password: clientSecret },
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    if (typeof data?.id_token !== 'string') throw new Error('Telegram ID token missing.');
    return data.id_token;
}

export async function verifyTelegramIdToken(http: AxiosInstance, token: string, clientId: string) {
    const header = decode(token, { complete: true })?.header;
    if (!header?.kid || (header.alg !== 'RS256' && header.alg !== 'ES256')) {
        throw new Error('Unsupported Telegram ID token.');
    }
    const { data } = await http.get<{
        keys: (JsonWebKeyInput['key'] & { kid?: string; alg?: string })[];
    }>(`${issuer}/.well-known/jwks.json`, requestOptions);
    const key = Array.isArray(data?.keys)
        ? data.keys.find(
              (candidate) =>
                  candidate?.kid === header.kid && (!candidate.alg || candidate.alg === header.alg),
          )
        : undefined;
    if (!key) throw new Error('Telegram signing key unavailable.');
    verify(token, createPublicKey({ key, format: 'jwk' }), {
        algorithms: [header.alg],
        audience: clientId,
        issuer,
    });
}
