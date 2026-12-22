// Signing in to Google Drive, and the hidden Inkove folder there.
//
// Inkove asks only for its own folder in Drive (`drive.appdata`): it cannot see any other file.
// Sign-in gives a long-lasting key that stays on this device, so Inkove can keep syncing without
// asking again. The trial on the laptop has a stand-in for Drive, so syncing can be tried without Google.
import { saved } from '../data/db';

const SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export type CloudKind = 'google' | 'trial';
export interface GoogleConfig { id: string; secret: string }

const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const set = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* not kept */ } };

/** The Google project that Inkove uses, set in Settings or when the app is built. */
export function googleConfig(): GoogleConfig | null {
  const id = get('google-id') || (import.meta.env.VITE_GOOGLE_ID as string | undefined) || '', secret = get('google-secret') || (import.meta.env.VITE_GOOGLE_SECRET as string | undefined) || '';
  return id ? { id: id.trim(), secret: secret.trim() } : null;
}
export function setGoogleConfig(c: GoogleConfig | null) { set('google-id', c?.id.trim() || null); set('google-secret', c?.secret.trim() || null); }

/** Which cloud is in use, if any. */
export const cloudKind = (): CloudKind | null => { const k = get('cloud'); return k === 'google' || k === 'trial' ? k : null; };
/** Where the Drive API is: Google, or the stand-in on the trial laptop. */
export const cloudBase = () => cloudKind() === 'trial' ? `${location.origin}/fake-drive` : 'https://www.googleapis.com';
export function useTrialCloud() { set('cloud', 'trial'); }

const here = () => `${location.origin}${location.pathname.replace(/index\.html$/, "")}`;
const random = (n: number) => { const a = new Uint8Array(n); crypto.getRandomValues(a); return btoa(String.fromCharCode(...a)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const challenge = async (verifier: string) => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Goes to Google to sign in. Google sends the browser back here afterwards. */
export async function signIn() {
  const config = googleConfig();
  if (!config) throw new Error('Add the Google project first.');
  await saved();
  const verifier = random(48), state = `inkove-${random(12)}`;
  set('google-verifier', verifier); set('google-state', state); set('google-return', location.hash);
  const q = new URLSearchParams({
    client_id: config.id, redirect_uri: here(), response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent',
    include_granted_scopes: 'true', state, code_challenge: await challenge(verifier), code_challenge_method: 'S256',
  });
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
}

async function tokenCall(body: Record<string, string>) {
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  const data = await r.json().catch(() => ({})) as { access_token?: string; expires_in?: number; refresh_token?: string; error?: string; error_description?: string };
  if (!r.ok || !data.access_token) { const e = new Error(data.error_description || data.error || `Google said ${r.status}`); (e as Error & { code?: string }).code = data.error; throw e; }
  set('google-access', JSON.stringify({ token: data.access_token, until: Date.now() + (data.expires_in ?? 3600) * 1000 }));
  if (data.refresh_token) set('google-refresh', data.refresh_token);
  return data.access_token;
}

/** Finishes signing in after Google sent the browser back. Gives null when this was not a sign-in. */
export async function finishSignIn(): Promise<string | null> {
  const q = new URLSearchParams(location.search), state = q.get('state');
  if (!state?.startsWith('inkove-')) return null;
  const back = get('google-return') ?? '';
  history.replaceState(null, '', `${location.pathname}${back}`);
  if (back) dispatchEvent(new HashChangeEvent('hashchange'));
  if (state !== get('google-state')) return 'Signing in to Google did not finish. Try again.';
  set('google-state', null);
  if (q.get('error')) return q.get('error') === 'access_denied' ? 'Google Drive was not connected.' : `Google said: ${q.get('error')}`;
  const config = googleConfig(), code = q.get('code');
  if (!config || !code) return 'Signing in to Google did not finish. Try again.';
  try {
    await tokenCall({ code, client_id: config.id, ...(config.secret && { client_secret: config.secret }), redirect_uri: here(), grant_type: 'authorization_code', code_verifier: get('google-verifier') ?? '' });
    set('cloud', 'google');
    return '';
  } catch (e) { return `Google Drive could not be connected: ${(e as Error).message}`; }
  finally { set('google-verifier', null); }
}

/** Set when Google no longer accepts the key, so the person has to sign in again. */
export class SignInAgain extends Error {}

let refreshing: Promise<string> | null = null;
/** A key for the Drive API, renewed when it is about to run out. */
export async function accessToken(fresh = false): Promise<string> {
  if (cloudKind() === 'trial') return 'trial';
  try {
    const kept = JSON.parse(get('google-access') ?? 'null') as { token: string; until: number } | null;
    if (!fresh && kept && kept.until > Date.now() + 60_000) return kept.token;
  } catch { /* get a new one */ }
  const config = googleConfig(), refresh = get('google-refresh');
  if (!config || !refresh) throw new SignInAgain('Sign in to Google again.');
  return refreshing ??= tokenCall({ refresh_token: refresh, client_id: config.id, ...(config.secret && { client_secret: config.secret }), grant_type: 'refresh_token' })
    .catch((e: Error & { code?: string }) => { if (e.code === 'invalid_grant' || e.code === 'unauthorized_client' || e.code === 'invalid_client') { set('google-refresh', null); throw new SignInAgain('Sign in to Google again.'); } throw e; })
    .finally(() => { refreshing = null; });
}
export const signedIn = () => cloudKind() === 'trial' || (cloudKind() === 'google' && !!get('google-refresh'));

export async function signOut() {
  const refresh = get('google-refresh');
  for (const k of ['google-refresh', 'google-access', 'cloud', 'drive-read', 'drive-account', 'drive-files']) set(k, null);
  if (refresh) await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(refresh)}`, { method: 'POST' }).catch(() => {});
}
