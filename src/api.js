export class ApiError extends Error {
  constructor(message, { code = 'error', status = 0, data = null } = {}) {
    super(message);
    this.code = code;
    this.status = status;
    this.data = data;
    this.configMissing = !!(data?.error?.configMissing);
    this.needsUpload = !!(data?.error?.needsUpload);
  }
}

export async function api(path, { method = 'GET', body, form, signal } = {}) {
  const opts = { method, credentials: 'same-origin', signal, headers: {} };
  if (form) {
    opts.body = form;
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`/api${path}`, opts);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError('Cannot reach the StudySprint server. Check your connection and try again.', { code: 'network', status: 0 });
  }
  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) {
    try { data = await res.json(); } catch { data = null; }
  }
  if (!res.ok) {
    const msg = data?.error?.message || `Request failed (${res.status}). Please try again.`;
    const err = new ApiError(msg, { code: data?.error?.code || 'http_error', status: res.status, data });
    if (res.status === 401 && !path.startsWith('/auth/')) {
      window.dispatchEvent(new CustomEvent('ss-unauthorized'));
    }
    throw err;
  }
  return data;
}

export const get = (p, o = {}) => api(p, { ...o, method: 'GET' });
export const post = (p, body, o = {}) => api(p, { ...o, method: 'POST', body });
export const patch = (p, body, o = {}) => api(p, { ...o, method: 'PATCH', body });
export const del = (p, body, o = {}) => api(p, { ...o, method: 'DELETE', body });

export function uploadFile(file, fields = {}) {
  const form = new FormData();
  form.append('file', file);
  for (const [k, v] of Object.entries(fields)) {
    if (v !== undefined && v !== null && v !== '') form.append(k, String(v));
  }
  return api('/uploads', { method: 'POST', form });
}
