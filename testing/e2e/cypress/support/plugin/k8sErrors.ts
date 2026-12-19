// Node.js process only (see README "Architecture").
import * as k8s from '@kubernetes/client-node';
import type { K8sApiError } from '../shared/k8s';

export function isNotFoundError(err: unknown): boolean {
  return err instanceof k8s.ApiException && err.code === 404;
}

export function isConflictError(err: unknown): boolean {
  return err instanceof k8s.ApiException && err.code === 409;
}

/**
 * True for errors worth retrying while polling: throttling (429), server errors (5xx),
 * and network failures (node-fetch `FetchError` or a Node system error like `ECONNRESET`).
 */
export function isTransientError(err: unknown): boolean {
  if (err instanceof k8s.ApiException) {
    return err.code === 429 || err.code >= 500;
  }
  return (
    err instanceof Error &&
    (err.name === 'FetchError' || typeof (err as NodeJS.ErrnoException).code === 'string')
  );
}

/** Normalizes a client error into the plain `K8sApiError` shape that can cross `cy.task`. */
export function toApiError(err: unknown): K8sApiError {
  if (err instanceof k8s.ApiException) {
    let status: { reason?: string; message?: string };
    try {
      status = typeof err.body === 'string' ? JSON.parse(err.body) : (err.body ?? {});
    } catch {
      status = { message: String(err.body) };
    }
    return { code: err.code, reason: status.reason, message: status.message ?? err.message };
  }
  throw err;
}

/** One-line description of any error, e.g. `409 Conflict: <message>`. */
export function describeError(err: unknown): string {
  if (err instanceof k8s.ApiException) {
    const { code, reason, message } = toApiError(err);
    return `${code}${reason ? ` ${reason}` : ''}: ${message}`;
  }
  return err instanceof Error ? err.message : String(err);
}
