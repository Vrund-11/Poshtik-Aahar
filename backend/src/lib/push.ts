import webpush from 'web-push';
import { db } from '@foodmart/database';
import { env } from '../config/env';

let vapidConfigured = false;
if (env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY) {
  try {
    webpush.setVapidDetails(env.VAPID_SUBJECT, env.VAPID_PUBLIC_KEY, env.VAPID_PRIVATE_KEY);
    vapidConfigured = true;
  } catch {
    vapidConfigured = false;
  }
}

export function getPublicVapidKey(): string {
  return env.VAPID_PUBLIC_KEY || '';
}

export async function sendPushToRestaurantStaff(
  restaurantId: string,
  payload: { title: string; body: string; url?: string }
) {
  if (!vapidConfigured) return;

  try {
    const subs = await db.pushSubscription.findMany({
      where: {
        staff: { restaurantId, isActive: true },
      },
    });
    if (subs.length === 0) return;

    const jsonPayload = JSON.stringify(payload);
    await Promise.all(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: { p256dh: sub.p256dh, auth: sub.auth },
            },
            jsonPayload
          );
        } catch (err: any) {
          if (err?.statusCode === 410 || err?.statusCode === 404) {
            await db.pushSubscription.delete({ where: { id: sub.id } }).catch(() => {});
          }
        }
      })
    );
  } catch {
    // Non-blocking background alert
  }
}
