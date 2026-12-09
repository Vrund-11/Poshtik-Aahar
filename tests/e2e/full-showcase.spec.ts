import { test, expect, Browser } from '@playwright/test';
import { db } from '@foodmart/database';
import fs from 'fs';
import path from 'path';

const ARTIFACT_VIDEOS_DIR =
  process.env.SHOWCASE_OUT_DIR || path.resolve(process.cwd(), 'test-results/showcase-videos');

function createSignal<T = void>() {
  let resolve!: (val: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

test.describe('PostiKK Aaharr Full Simultaneous Multi-Dashboard E2E Showcase', () => {
  test.use({ actionTimeout: 15000 });

  test('Run Guest QR -> Bill, Manager/KDS/POS, Owner CRM/ERP, and Super Admin simultaneously', async ({
    browser,
  }) => {
    test.setTimeout(180000);
    fs.mkdirSync(ARTIFACT_VIDEOS_DIR, { recursive: true });

    // Pick a clean AVAILABLE table on Pizzeria Da Luigi Floor 1
    const staffOwner = await db.staff.findUniqueOrThrow({
      where: { email: 'owner@pizzeria.com' },
      select: { restaurantId: true },
    });
    const restaurantId = staffOwner.restaurantId;

    const firstFloor = await db.floor.findFirstOrThrow({
      where: { branch: { restaurantId } },
      orderBy: { sortOrder: 'asc' },
    });

    let targetTable = await db.table.findFirst({
      where: { floorId: firstFloor.id, isActive: true, status: 'AVAILABLE' },
      orderBy: { number: 'asc' },
    });

    if (!targetTable) {
      targetTable = await db.table.findFirstOrThrow({
        where: { floorId: firstFloor.id, isActive: true },
        orderBy: { number: 'asc' },
      });
      await db.tableSession.updateMany({
        where: { tableId: targetTable.id, status: { not: 'CLOSED' } },
        data: { status: 'CLOSED', closedAt: new Date() },
      });
      await db.table.update({ where: { id: targetTable.id }, data: { status: 'AVAILABLE' } });
    }

    const paddedTableNum = String(targetTable.number).padStart(2, '0');
    const guestOrderSent = createSignal<string>();
    const kitchenServed = createSignal();
    const guestOnBillPage = createSignal();
    const settledBillToken = createSignal<string>();

    // Spawn 4 isolated browser contexts simultaneously (distinct cookies + video recording)
    const [guestCtx, opsCtx, ownerCtx, adminCtx] = await Promise.all([
      browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: { dir: path.join(ARTIFACT_VIDEOS_DIR, 'raw-guest'), size: { width: 1280, height: 720 } },
      }),
      browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: { dir: path.join(ARTIFACT_VIDEOS_DIR, 'raw-ops'), size: { width: 1280, height: 720 } },
      }),
      browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: { dir: path.join(ARTIFACT_VIDEOS_DIR, 'raw-owner'), size: { width: 1280, height: 720 } },
      }),
      browser.newContext({
        viewport: { width: 1280, height: 720 },
        recordVideo: { dir: path.join(ARTIFACT_VIDEOS_DIR, 'raw-admin'), size: { width: 1280, height: 720 } },
      }),
    ]);

    const guestPage = await guestCtx.newPage();
    const opsPage = await opsCtx.newPage();
    const ownerPage = await ownerCtx.newPage();
    const adminPage = await adminCtx.newPage();

    const guestErrors: string[] = [];
    const opsErrors: string[] = [];
    const ownerErrors: string[] = [];
    const adminErrors: string[] = [];
    guestPage.on('pageerror', (e) => guestErrors.push(e.message));
    opsPage.on('pageerror', (e) => opsErrors.push(e.message));
    ownerPage.on('pageerror', (e) => ownerErrors.push(e.message));
    adminPage.on('pageerror', (e) => adminErrors.push(e.message));

    // Start Operations Login early so /manager is watching before QR scan arrives
    await opsPage.goto('/login');
    await opsPage.locator('input[type="email"]:visible').fill('manager@pizzeria.com');
    await opsPage.locator('input[type="password"]:visible').fill('password123');
    await opsPage.locator('button[type="submit"]:visible').click();
    await opsPage.waitForURL('**/manager**', { timeout: 20000 });
    await opsPage.waitForTimeout(800);

    // 1. GUEST JOURNEY: Public Marketing -> Discover -> QR Scan -> Menu (Hindi) -> Cart -> Waiter -> Tracking -> Settled Invoice
    const runGuest = async () => {
      await guestPage.goto('/');
      await guestPage.waitForTimeout(900);
      await guestPage.goto('/pricing');
      await guestPage.waitForTimeout(700);
      await guestPage.goto('/discover');
      await guestPage.waitForTimeout(700);

      // Scan QR URL
      console.log('[GUEST] scanning QR', targetTable!.qrCode);
      await guestPage.goto(`/t/${targetTable!.qrCode}`);
      await guestPage.waitForURL(/(\/scan\/confirm|\/dine-in\/.*\/menu)/, { timeout: 15000 });

      if (guestPage.url().includes('/scan/confirm')) {
        console.log('[GUEST] on /scan/confirm');
        const pending = await db.tableSession.findFirstOrThrow({
          where: { tableId: targetTable!.id, status: 'PENDING_VERIFICATION' },
          orderBy: { createdAt: 'desc' },
        });
        const codeNum = String(Number(pending.verifyCode));
        console.log('[GUEST] matching verify code', codeNum);
        await guestPage.locator('button:visible').filter({ hasText: new RegExp(`^${codeNum}$`) }).first().click();
        await guestPage.waitForURL(/\/dine-in\/[^/]+\/menu/, { timeout: 15000 });
      }
      console.log('[GUEST] reached menu:', guestPage.url());

      const menuUrlMatch = guestPage.url().match(/\/dine-in\/([^/]+)\/menu/);
      const sessionId = menuUrlMatch?.[1] || '';

      // Toggle Hindi & open first menu item
      await guestPage.waitForTimeout(900);
      const hiBtn = guestPage.locator('button:visible:has-text("हिंदी")').first();
      if (await hiBtn.isVisible()) {
        await hiBtn.click();
        await guestPage.waitForTimeout(600);
      }

      console.log('[GUEST] opening first dish modal');
      await guestPage.locator('button:visible:has-text("Customize & Add")').first().click();
      await guestPage.waitForTimeout(600);
      await guestPage.locator('button:visible:has-text("Add to basket")').first().click();
      await guestPage.waitForTimeout(600);

      // Call Waiter live on Menu so Manager receives SSE service request
      const callWaiterBtn = guestPage.locator('button:visible:has-text("Call Waiter")').first();
      if (await callWaiterBtn.isVisible()) {
        await callWaiterBtn.click();
        await guestPage.waitForTimeout(500);
      }

      // Go to Cart -> enter Name & Phone -> Send Order to Kitchen
      console.log('[GUEST] going to cart');
      await guestPage.goto(`/dine-in/${sessionId}/cart`);
      await guestPage.waitForTimeout(600);
      await guestPage.locator('input[name="guestName"]:visible').fill('Aarav Sharma');
      await guestPage.locator('input[name="guestPhone"]:visible').fill('9876543210');
      await guestPage.locator('button:visible:has-text("Send Order to Kitchen")').first().click();
      await guestPage.waitForURL(/\/dine-in\/[^/]+\/tracking/, { timeout: 15000 });
      console.log('[GUEST] order placed -> tracking');
      guestOrderSent.resolve(sessionId);

      // Wait while KDS advances order status live via SSE
      await kitchenServed.promise;
      await guestPage.waitForTimeout(1000);

      // Navigate to Bill & wait for Manager settlement SSE transition
      console.log('[GUEST] opening bill');
      await guestPage.goto(`/dine-in/${sessionId}/bill`);
      await expect(guestPage.locator('body')).toContainText(/GST|Total|Bill/i);
      guestOnBillPage.resolve();

      const token = await settledBillToken.promise;
      console.log('[GUEST] viewing settled public bill:', token);
      await guestPage.waitForTimeout(1500);
      if (!guestPage.url().includes(`/bill/${token}`)) {
        await guestPage.goto(`/bill/${token}`);
      }
      await expect(guestPage.locator('body')).toContainText(/INV-/i);
      await guestPage.waitForTimeout(1500);
    };

    // 2. MANAGER / KDS / POS OPERATIONS JOURNEY
    const runOps = async () => {
      const sessionId = await guestOrderSent.promise;
      await opsPage.waitForTimeout(1000);

      // Open KDS & advance Guest Round 1: PREPARING -> READY -> SERVED
      await opsPage.goto('/kitchen');
      await opsPage.waitForTimeout(1000);
      const acceptBtn = opsPage.locator('button:visible:has-text("Accept & Start Preparing")').first();
      await acceptBtn.waitFor({ state: 'visible', timeout: 15000 });
      await acceptBtn.click();
      await opsPage.waitForTimeout(900);

      const readyBtn = opsPage.locator('button:visible:has-text("Mark Food Ready")').first();
      await readyBtn.waitFor({ state: 'visible', timeout: 15000 });
      await readyBtn.click();
      await opsPage.waitForTimeout(900);

      const servedBtn = opsPage.locator('button:visible:has-text("Mark Served (Dispatch)")').first();
      await servedBtn.waitFor({ state: 'visible', timeout: 15000 });
      await servedBtn.click();
      await opsPage.waitForTimeout(700);
      kitchenServed.resolve();

      // Switch to Counter POS, add parcel dish, test offline mode briefly, send online KOT
      await opsPage.goto('/pos');
      await opsPage.waitForTimeout(900);
      await opsPage.locator('button:visible:has-text("Takeaway / Parcel")').click().catch(() => {});
      await opsPage.locator('button:visible:has-text("+ Add")').first().click();
      await opsPage.waitForTimeout(500);
      await opsCtx.setOffline(true);
      await opsPage.waitForTimeout(700);
      await opsCtx.setOffline(false);
      await opsPage.waitForTimeout(500);
      await opsPage.locator('button:visible:has-text("Send KOT to Kitchen")').click();
      await opsPage.waitForTimeout(1000);

      // Return to Floor Plan, resolve guest service alert if present, settle guest table bill with split Cash + UPI
      await guestOnBillPage.promise;
      console.log('[OPS] back to /manager to resolve alerts & settle T-' + targetTable!.number);
      await opsPage.goto('/manager');
      await opsPage.waitForTimeout(1200);

      const doneAlert = opsPage.locator('button:visible:has-text("Done")').first();
      if (await doneAlert.isVisible()) {
        await doneAlert.click();
        await opsPage.waitForTimeout(500);
      }

      await opsPage.locator(`[data-testid="table-card-${targetTable!.number}"]`).first().click();
      await opsPage.waitForTimeout(900);

      const settleBtn = opsPage.locator('button:visible:has-text("Settle & Split Payment")').first();
      await settleBtn.waitFor({ state: 'visible', timeout: 15000 });
      await settleBtn.click();
      await opsPage.waitForTimeout(600);

      await opsPage.locator('button:visible:has-text("+ Add Split")').click();
      const amountInputs = opsPage.locator('.fixed input[type="number"]:visible');
      // Inputs: [0]=discount, [1]=UPI leg, [2]=CASH leg
      await amountInputs.nth(1).fill('2000');
      await amountInputs.nth(2).fill('50');
      await opsPage.waitForTimeout(500);
      await opsPage.locator('button:visible:has-text("Confirm Settlement")').click();
      await opsPage.waitForTimeout(1200);

      const closed = await db.tableSession.findUniqueOrThrow({ where: { id: sessionId } });
      settledBillToken.resolve(closed.billToken);
      await opsPage.waitForTimeout(1500);
    };

    // 3. OWNER PORTAL JOURNEY (Offers, Inventory, Forecast, HR Attendance/Payroll, CRM, Z-Report, Billing)
    const runOwner = async () => {
      await ownerPage.goto('/login');
      await ownerPage.locator('input[type="email"]:visible').fill('owner@pizzeria.com');
      await ownerPage.locator('input[type="password"]:visible').fill('password123');
      await ownerPage.locator('button[type="submit"]:visible').click();
      await ownerPage.waitForURL('**/owner**', { timeout: 20000 });
      await ownerPage.waitForTimeout(1200);

      await ownerPage.goto('/owner/offers');
      await ownerPage.waitForTimeout(900);
      await ownerPage.locator('button:visible:has-text("Suggest From 60d Orders")').click().catch(() => {});
      await ownerPage.waitForTimeout(800);

      await ownerPage.goto('/owner/inventory');
      await ownerPage.waitForTimeout(900);
      await ownerPage.locator('button:visible:has-text("Tomorrow Prep Forecast")').click().catch(() => {});
      await ownerPage.waitForTimeout(900);

      await ownerPage.goto('/owner/hr');
      await ownerPage.waitForTimeout(900);
      const presentBtn = ownerPage.locator('button:visible:text-is("P")').first();
      if (await presentBtn.isVisible()) {
        await presentBtn.click();
      }
      await ownerPage.waitForTimeout(900);

      await ownerPage.goto('/owner/billing');
      await ownerPage.waitForTimeout(900);

      // After guest bill settlement, inspect Z-Report & CRM customer win-back list
      await settledBillToken.promise;
      console.log('[OWNER] checking /owner/customers & /owner/z-report');
      await ownerPage.goto('/owner/customers');
      await ownerPage.waitForTimeout(1200);
      await expect(ownerPage.locator('body')).toContainText(/Aarav Sharma/i);

      await ownerPage.goto('/owner/z-report');
      await ownerPage.waitForTimeout(1500);
    };

    // 4. SUPER ADMIN CONSOLE JOURNEY
    const runAdmin = async () => {
      console.log('[ADMIN] logging into /admin/login');
      await adminPage.goto('/admin/login');
      await adminPage.locator('input[type="email"]:visible').fill('admin@foodmart.com');
      await adminPage.locator('input[type="password"]:visible').fill('adminpassword');
      await adminPage.locator('button[type="submit"]:visible').click();
      await adminPage.waitForURL('**/admin', { timeout: 20000 });
      await adminPage.waitForTimeout(1500);

      for (const route of [
        '/admin/restaurants',
        '/admin/customers',
        '/admin/complaints',
        '/admin/analytics',
        '/admin/settings',
      ]) {
        await adminPage.goto(route);
        await expect(adminPage.locator('body')).not.toContainText('Application error');
        await adminPage.waitForTimeout(1400);
      }
    };

    await Promise.all([runGuest(), runOps(), runOwner(), runAdmin()]);

    expect(guestErrors).toEqual([]);
    expect(opsErrors).toEqual([]);
    expect(ownerErrors).toEqual([]);
    expect(adminErrors).toEqual([]);

    const guestVid = guestPage.video();
    const opsVid = opsPage.video();
    const ownerVid = ownerPage.video();
    const adminVid = adminPage.video();

    await Promise.all([guestCtx.close(), opsCtx.close(), ownerCtx.close(), adminCtx.close()]);

    const copyVideo = async (vid: any, targetName: string) => {
      if (!vid) return;
      const src = await vid.path();
      if (src && fs.existsSync(src)) {
        fs.copyFileSync(src, path.join(ARTIFACT_VIDEOS_DIR, targetName));
      }
    };

    await Promise.all([
      copyVideo(guestVid, '1-guest-qr-to-bill.webm'),
      copyVideo(opsVid, '2-manager-kds-pos.webm'),
      copyVideo(ownerVid, '3-owner-erp-crm.webm'),
      copyVideo(adminVid, '4-super-admin.webm'),
    ]);
  });
});
