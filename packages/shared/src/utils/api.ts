type ApiOptions = RequestInit & {
  params?: Record<string, string>;
  skipAuthRedirect?: boolean;
  _retried?: boolean;
};

export interface ApiError extends Error {
  status?: number;
  data?: any;
}

const getBaseUrl = (): string => {
  if (typeof window !== 'undefined' && process.env.NEXT_PUBLIC_USE_SAME_ORIGIN_PROXY !== 'false') {
    return '';
  }
  return typeof process !== 'undefined'
    ? process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000'
    : 'http://localhost:5000';
};

/** Direct unbuffered SSE URL (bypasses Vercel proxy when NEXT_PUBLIC_SSE_URL is set). */
export const getSseBaseUrl = (): string => {
  if (typeof process === 'undefined') return 'http://localhost:5000';
  return (
    process.env.NEXT_PUBLIC_SSE_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://localhost:5000'
  );
};

function resolveRoleFromEndpoint(endpoint: string): 'admin' | 'staff' | 'customer' {
  if (endpoint.startsWith('/api/v1/admin')) {
    return 'admin';
  }

  const isStaffEndpoint =
    endpoint.startsWith('/api/v1/owner') ||
    endpoint.startsWith('/api/v1/billing') ||
    endpoint.startsWith('/api/v1/inventory') ||
    endpoint.startsWith('/api/v1/hr') ||
    (endpoint.startsWith('/api/v1/offers') && !endpoint.includes('/public')) ||
    endpoint.startsWith('/api/v1/auth/staff') ||
    endpoint.startsWith('/api/v1/auth/sse-ticket') ||
    endpoint.startsWith('/api/v1/orders/counter') ||
    /^\/api\/v1\/orders\/[^/]+\/(void|status|restaurant)/.test(endpoint) ||
    endpoint.startsWith('/api/v1/orders/restaurant') ||
    endpoint.startsWith('/api/v1/sessions/restaurant') ||
    /^\/api\/v1\/sessions\/[^/]+\/(confirm-payment|transfer|merge|service-request\/[^/]+\/resolve)/.test(endpoint) ||
    endpoint.startsWith('/api/v1/queue/restaurant') ||
    endpoint.startsWith('/api/v1/reservations/restaurant') ||
    endpoint.startsWith('/api/v1/takeaway/restaurant') ||
    endpoint.startsWith('/api/v1/complaints/restaurant');

  if (isStaffEndpoint) {
    return 'staff';
  }

  if (typeof window !== 'undefined') {
    const appRole = process.env.NEXT_PUBLIC_APP_ROLE;
    if (appRole === 'admin' || window.location.port === '7070' || window.location.pathname.startsWith('/admin')) {
      return 'admin';
    }
    if (
      appRole === 'partner' ||
      window.location.port === '8000' ||
      ['/pos', '/manager', '/kitchen', '/owner'].some((p) => window.location.pathname.startsWith(p))
    ) {
      return 'staff';
    }
  }

  return 'customer';
}

// Single-flight refresh mutex per auth bucket so concurrent 401s never race token rotation
const refreshLocks: Record<'staff' | 'customer', Promise<boolean> | null> = {
  staff: null,
  customer: null,
};

export async function refreshAuthSession(role: 'admin' | 'staff' | 'customer'): Promise<boolean> {
  const bucket: 'staff' | 'customer' = role === 'customer' ? 'customer' : 'staff';
  if (refreshLocks[bucket]) {
    return refreshLocks[bucket]!;
  }

  const baseUrl = getBaseUrl();
  const refreshPath =
    bucket === 'staff' ? '/api/v1/auth/staff/refresh' : '/api/v1/auth/customer/refresh';

  const promise = fetch(`${baseUrl}${refreshPath}`, {
    method: 'POST',
    credentials: 'include',
  })
    .then((res) => res.ok)
    .catch(() => false)
    .finally(() => {
      refreshLocks[bucket] = null;
    });

  refreshLocks[bucket] = promise;
  return promise;
}

const request = async <T>(
  endpoint: string,
  options: ApiOptions = {}
): Promise<T> => {
  const { params, skipAuthRedirect, _retried, ...init } = options;

  let formattedEndpoint = endpoint;
  if (endpoint.startsWith('/') && !endpoint.startsWith('/api/v1') && !endpoint.startsWith('/sse')) {
    formattedEndpoint = `/api/v1${endpoint}`;
  }

  const baseUrl = getBaseUrl();
  let url = `${baseUrl}${formattedEndpoint}`;
  if (params) {
    url += '?' + new URLSearchParams(params).toString();
  }

  const role = resolveRoleFromEndpoint(formattedEndpoint);
  let legacyToken: string | null = null;
  let guestToken: string | null = null;

  if (typeof window !== 'undefined') {
    const getCookie = (name: string): string | null => {
      const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]*)'));
      return match ? decodeURIComponent(match[2]) : null;
    };

    if (role === 'admin') {
      legacyToken = getCookie('admin_token');
    } else if (role === 'staff') {
      legacyToken = getCookie('staff_token');
    } else {
      legacyToken = getCookie('foodmood_token');
    }

    try {
      guestToken = localStorage.getItem('foodmood_guest_token');
    } catch {
      guestToken = null;
    }
  }

  const headers = new Headers(init.headers);
  if (!headers.has('Content-Type') && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (legacyToken && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${legacyToken}`);
  }
  if (guestToken && role === 'customer' && !headers.has('X-Guest-Token')) {
    headers.set('X-Guest-Token', guestToken);
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  const isAuthLifecycleEndpoint =
    formattedEndpoint.includes('/login') ||
    formattedEndpoint.includes('/register') ||
    formattedEndpoint.includes('/refresh');

  if (res.status === 401 && !isAuthLifecycleEndpoint) {
    // Only attempt refresh once per call, and avoid refresh loops for pure anonymous QR guests
    const canAttemptRefresh =
      !_retried && (role !== 'customer' || !guestToken || formattedEndpoint.startsWith('/api/v1/auth/customer'));

    if (canAttemptRefresh) {
      const refreshed = await refreshAuthSession(role);
      if (refreshed) {
        return request<T>(formattedEndpoint, { ...options, _retried: true });
      }
    }

    if (typeof window !== 'undefined' && !skipAuthRedirect) {
      const pathname = window.location.pathname;
      if (role === 'admin' && pathname !== '/admin/login') {
        window.location.href = '/admin/login';
      } else if (role === 'staff' && pathname !== '/login') {
        window.location.href = '/login';
      } else if (role === 'customer' && !guestToken && pathname !== '/guest-login') {
        window.location.href = '/guest-login';
      }
    }

    const err: ApiError = new Error('Unauthorized');
    err.status = 401;
    throw err;
  }

  if (!res.ok) {
    const errorBody = await res.json().catch(() => ({ message: res.statusText }));
    const err: ApiError = new Error(errorBody.message || 'Request failed');
    err.status = res.status;
    err.data = errorBody;
    throw err;
  }

  return res.json();
};

export const api = {
  get: <T>(endpoint: string, options?: ApiOptions) =>
    request<T>(endpoint, { ...options, method: 'GET' }),
  post: <T>(endpoint: string, body?: any, options?: ApiOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'POST',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  put: <T>(endpoint: string, body?: any, options?: ApiOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'PUT',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  patch: <T>(endpoint: string, body?: any, options?: ApiOptions) =>
    request<T>(endpoint, {
      ...options,
      method: 'PATCH',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    }),
  delete: <T>(endpoint: string, options?: ApiOptions) =>
    request<T>(endpoint, { ...options, method: 'DELETE' }),
};
