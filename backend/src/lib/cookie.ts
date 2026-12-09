import { setCookie, deleteCookie } from 'hono/cookie';
import { Context } from 'hono';
import { env } from '../config/env';

const isProd = () => env.NODE_ENV === 'production';

export const setRefreshTokenCookie = (c: Context, name: string, token: string) => {
  setCookie(c, name, token, {
    httpOnly: true,
    secure: isProd(),
    sameSite: 'Lax',
    path: '/',
    maxAge: 30 * 24 * 60 * 60, // 30 days
  });
};

export const clearRefreshTokenCookie = (c: Context, name: string) => {
  deleteCookie(c, name, {
    path: '/',
  });
};

export const setAccessTokenCookie = (
  c: Context,
  name: 'staff_token' | 'admin_token' | 'foodmood_token',
  token: string,
  maxAgeSeconds = 15 * 60
) => {
  setCookie(c, name, token, {
    httpOnly: true,
    secure: isProd(),
    sameSite: 'Lax',
    path: '/',
    maxAge: maxAgeSeconds,
  });
};

export const clearAccessTokenCookie = (
  c: Context,
  name: 'staff_token' | 'admin_token' | 'foodmood_token'
) => {
  deleteCookie(c, name, {
    path: '/',
  });
};
