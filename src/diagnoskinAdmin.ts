/**
 * Accès admin à l'API Diagnoskin : depuis le cockpit, on fait tout ce que permet le dashboard admin
 * (pharmacies, catalogues, questionnaires, activité) en passant par ses routes, donc par ses règles.
 */
import { DomainError } from './core';
import { config } from './config';

let token: string | null = null;

const statusOf = (status: number) => (status === 400 || status === 422 ? 400 : status === 403 || status === 404 || status === 409 ? status : 502);

/** Les erreurs de l'API Diagnoskin arrivent sous la forme `{ message }`. */
const describe = (data: unknown) => (data && typeof data === 'object' && 'message' in data && typeof data.message === 'string' ? data.message : 'réponse inattendue');

const send = async (method: string, path: string, body: unknown, auth: string | null) => {
  try {
    return await fetch(`${config.diagnoskinApiUrl}${path}`, {
      method,
      headers: {
        ...(auth ? { authorization: `Bearer ${auth}` } : {}),
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    });
  } catch (err) {
    throw new DomainError(`API Diagnoskin injoignable : ${(err as Error).message}`, 502);
  }
};

const login = async () => {
  if (!config.diagnoskinAdminEmail || !config.diagnoskinAdminPassword)
    throw new DomainError('Compte admin Diagnoskin non configuré : renseignez DIAGNOSKIN_ADMIN_EMAIL et DIAGNOSKIN_ADMIN_PASSWORD dans backend/.env.', 503);
  const res = await send('POST', '/auth/login', { email: config.diagnoskinAdminEmail, password: config.diagnoskinAdminPassword }, null);
  const data = (await res.json().catch(() => null)) as { token?: string; user?: { role?: string } } | null;
  if (!res.ok || !data?.token) throw new DomainError('Connexion du compte admin Diagnoskin refusée : vérifiez DIAGNOSKIN_ADMIN_EMAIL et DIAGNOSKIN_ADMIN_PASSWORD.', 503);
  if (data.user?.role !== 'ADMIN') throw new DomainError('Le compte Diagnoskin configuré n’est pas un compte ADMIN.', 503);
  token = data.token;
  return token;
};

/** Appel authentifié ; jeton expiré : nouvelle connexion puis un seul nouvel essai. */
export const diagnoskinCall = async <T>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> => {
  let res = await send(method, path, body, token ?? (await login()));
  if (res.status === 401) res = await send(method, path, body, await login());
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new DomainError(`API Diagnoskin (${res.status}) : ${describe(data)}`, statusOf(res.status));
  return data as T;
};
