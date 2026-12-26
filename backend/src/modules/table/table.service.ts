import { db } from '@foodmart/database';
import { hasStaffPermission, StaffPermissionKey } from '@foodmart/shared';
import { TableRepository } from './table.repository';
import { redis } from '../../config/redis';
import { publish } from '../../lib/sse';
import { computeGstTotals } from '../../lib/invoice';
import { getIstDayRange } from '../../lib/dateIst';
import { evaluateCheckoutRewards, completeOrderLoyaltyRewards, signLoyaltyToken } from '../../lib/loyaltyEngine';

export interface SessionAuthContext {
  userId?: string;
  role?: string;
  guestToken?: string;
}

const STAFF_ROLES = ['OWNER', 'MANAGER', 'CASHIER', 'WAITER', 'CHEF'];

function buildThreeCodes(correctCode: string): string[] {
  const codes = [correctCode];
  while (codes.length < 3) {
    const code = Math.floor(10 + Math.random() * 90).toString();
    if (!codes.includes(code)) codes.push(code);
  }
  return codes.sort(() => Math.random() - 0.5);
}

type BillOrder = Omit<Awaited<ReturnType<typeof TableRepository.getActiveSessionOrders>>[number], 'items'>;
type Tender = { amount: number; method: 'CASH' | 'UPI' | 'CARD'; reference?: string };

export function calculateTableBill(orders: BillOrder[], tax: Parameters<typeof computeGstTotals>[1], discount: number) {
  const outstanding = orders.filter(o => !o.gatewayOrderId).reduce((sum, o) => sum + Number(o.subtotal), 0);
  const due = computeGstTotals(outstanding, tax, discount);
  const totals = {
    ...due, amountDue: due.grandTotal, unpaidDiscountAmount: due.discountAmount,
    prepaidAmount: 0, paymentPending: false,
  };
  const captured: Tender[] = [];
  for (const order of orders) {
    if (!order.gatewayOrderId) continue;
    const amount = Number(order.totalAmount);
    const payment = order.payment;
    if (!order.gatewayPaymentId || order.paymentStatus !== 'CONFIRMED' ||
        payment?.status !== 'CONFIRMED' || !payment.confirmedAt || Number(payment.amount) !== amount) {
      totals.paymentPending = true;
      continue;
    }
    // Captured rounds retain their booked charges even if restaurant tax settings change.
    // Historical rounds without a snapshot require explicit reconciliation.
    const subtotal = Number(order.subtotal);
    const applied = Number(order.discountAmount);
    const cgst = Number(order.cgstAmount);
    const sgst = Number(order.sgstAmount);
    const service = order.serviceCharge === null ? NaN : Number(order.serviceCharge);
    const roundOff = order.roundOff === null ? NaN : Number(order.roundOff);
    const bookedTotal = subtotal - applied + service + cgst + sgst + roundOff;
    if (![amount, subtotal, applied, cgst, sgst, service, roundOff].every(Number.isFinite) ||
        service < 0 || applied < 0 || Math.abs(roundOff) > 0.5 ||
        Number(bookedTotal.toFixed(2)) !== amount ||
        Number((cgst + sgst).toFixed(2)) !== Number(order.taxAmount)) {
      totals.paymentPending = true;
      continue;
    }
    totals.subtotal += subtotal;
    totals.discountAmount += applied;
    totals.serviceCharge += service;
    totals.cgstAmount += cgst;
    totals.sgstAmount += sgst;
    totals.taxAmount += cgst + sgst;
    totals.roundOff += roundOff;
    totals.grandTotal += amount;
    totals.prepaidAmount += amount;
    captured.push({ amount, method: payment.method, reference: order.gatewayPaymentId });
  }
  for (const key of ['subtotal', 'discountAmount', 'serviceCharge', 'cgstAmount',
    'sgstAmount', 'taxAmount', 'roundOff', 'grandTotal', 'prepaidAmount'] as const) {
    totals[key] = Number(totals[key].toFixed(2));
  }
  return { totals, captured };
}

export class TableService {
  static async assertStaffForRestaurant(
    userId: string | undefined,
    role: string | undefined,
    restaurantId: string,
    allowedRoles: string[] = STAFF_ROLES,
    requiredPerm?: StaffPermissionKey
  ) {
    if (role === 'ADMIN') return null;
    if (!userId) {
      throw new Error('Forbidden: Staff authentication required');
    }
    const staff = await TableRepository.findStaff(userId);
    const hasAccess = requiredPerm
      ? hasStaffPermission(
          staff?.role,
          requiredPerm,
          staff?.restaurant?.rolePermissions,
          staff?.permissionsOverride
        )
      : Boolean(staff && allowedRoles.includes(staff.role));

    if (!staff || !staff.isActive || staff.restaurantId !== restaurantId || !hasAccess) {
      throw new Error('Forbidden: Insufficient privileges for this restaurant');
    }
    return staff;
  }

  static async assertSessionAccess(auth: SessionAuthContext, session: any) {
    if (auth.role === 'ADMIN') return;

    const restaurantId = session.table?.floor?.branch?.restaurantId;
    if (auth.userId && auth.role && STAFF_ROLES.includes(auth.role) && restaurantId) {
      const staff = await TableRepository.findStaff(auth.userId);
      if (staff && staff.isActive && staff.restaurantId === restaurantId) {
        return;
      }
    }

    if (auth.userId && session.customerId && session.customerId === auth.userId) {
      return;
    }

    if (auth.guestToken && session.guestToken && session.guestToken === auth.guestToken) {
      return;
    }

    throw new Error('Forbidden: Invalid table session credentials');
  }

  static async initiateSession(
    qrCode: string,
    userId?: string,
    guestInfo?: { guestName?: string; guestPhone?: string; guestToken?: string }
  ) {
    const table = await TableRepository.findTableByQrCode(qrCode);
    if (!table) {
      throw new Error('Invalid QR code — table not found');
    }

    const restaurant = table.floor.branch.restaurant;
    if (restaurant.status === 'SUSPENDED' || restaurant.status === 'EXPIRED') {
      throw new Error('Restaurant access has been suspended or plan has expired');
    }

    if (!restaurant.allowDineIn) {
      throw new Error('Dine-in ordering is not supported by this restaurant');
    }

    // If table is already occupied, allow recovery/co-diner join where appropriate
    if (table.status !== 'AVAILABLE') {
      const existingSession = await TableRepository.findActiveSessionByTable(table.id);
      if (existingSession) {
        const canShareOpen = existingSession.status === 'ACTIVE' && restaurant.securityMode === 'OPEN';
        const isReturningGuest = Boolean(
          guestInfo?.guestToken && existingSession.guestToken === guestInfo.guestToken
        );
        const isReturningCustomer = Boolean(
          userId && existingSession.customerId && existingSession.customerId === userId
        );

        if (existingSession.status === 'PENDING_VERIFICATION') {
          return {
            session: {
              id: existingSession.id,
              tableId: table.id,
              status: existingSession.status,
              guestToken: existingSession.guestToken,
            },
            guestToken: existingSession.guestToken,
            securityMode: restaurant.securityMode,
            tableNumber: table.number,
            tableQrCode: table.qrCode,
            tableShortCode: table.shortCode,
            restaurantId: restaurant.id,
            restaurantName: restaurant.name,
            branchName: table.floor.branch.name,
            floorName: table.floor.name,
            verificationCodes: buildThreeCodes(existingSession.verifyCode),
          };
        }

        if (canShareOpen || isReturningGuest || isReturningCustomer) {
          return {
            session: {
              id: existingSession.id,
              tableId: table.id,
              status: existingSession.status,
              guestToken: existingSession.guestToken,
            },
            guestToken: existingSession.guestToken,
            securityMode: restaurant.securityMode,
            tableNumber: table.number,
            tableQrCode: table.qrCode,
            tableShortCode: table.shortCode,
            restaurantId: restaurant.id,
            restaurantName: restaurant.name,
            branchName: table.floor.branch.name,
            floorName: table.floor.name,
            verificationCodes: [],
          };
        }

        // Allow co-diner to join an already ACTIVE table in VERIFY_CODE mode by confirming the 2-digit code
        if (existingSession.status === 'ACTIVE' && restaurant.securityMode === 'VERIFY_CODE') {
          return {
            session: {
              id: existingSession.id,
              tableId: table.id,
              status: 'PENDING_VERIFICATION',
              joiningExisting: true,
            },
            securityMode: restaurant.securityMode,
            tableNumber: table.number,
            tableQrCode: table.qrCode,
            tableShortCode: table.shortCode,
            restaurantId: restaurant.id,
            restaurantName: restaurant.name,
            branchName: table.floor.branch.name,
            floorName: table.floor.name,
            verificationCodes: buildThreeCodes(existingSession.verifyCode),
          };
        }
      }
      throw new Error(`Table is currently not available (status: ${table.status})`);
    }

    let customerId: string | null = userId || null;
    if (!customerId && guestInfo?.guestPhone) {
      const guestCust = await TableRepository.upsertGuestCustomer(
        guestInfo.guestName || 'Guest',
        guestInfo.guestPhone
      );
      customerId = guestCust.id;
    }

    const requiresVerify = restaurant.securityMode === 'VERIFY_CODE';
    const codes: string[] = [];
    let correctCode = '00';

    if (requiresVerify) {
      while (codes.length < 3) {
        const code = Math.floor(10 + Math.random() * 90).toString();
        if (!codes.includes(code)) {
          codes.push(code);
        }
      }
      correctCode = codes[Math.floor(Math.random() * 3)];

      try {
        await redis.set(`table_verify:${table.id}`, correctCode, 'EX', 300);
      } catch (err) {
        console.error('Cache table verification code failed:', err);
      }
    }

    const session = await TableRepository.createTableSession({
      tableId: table.id,
      customerId,
      guestName: guestInfo?.guestName || null,
      guestPhone: guestInfo?.guestPhone || null,
      verifyCode: correctCode,
      status: requiresVerify ? 'PENDING_VERIFICATION' : 'ACTIVE',
      verifiedAt: requiresVerify ? null : new Date(),
    });

    if (requiresVerify) {
      publish(`restaurant:${restaurant.id}`, 'TABLE_VERIFY_PENDING', {
        sessionId: session.id,
        tableId: table.id,
        tableNumber: table.number,
        floorName: table.floor.name,
        verifyCode: correctCode,
        createdAt: session.createdAt,
      });
    } else {
      await TableRepository.updateTableStatus(table.id, 'SEATED');
      publish(`restaurant:${restaurant.id}`, 'TABLE_SEATED', {
        tableId: table.id,
        tableNumber: table.number,
        floorName: table.floor.name,
        sessionId: session.id,
      });
    }

    return {
      session: {
        id: session.id,
        tableId: table.id,
        status: session.status,
        guestToken: session.guestToken,
      },
      guestToken: session.guestToken,
      securityMode: restaurant.securityMode,
      tableNumber: table.number,
      tableQrCode: table.qrCode,
      tableShortCode: table.shortCode,
      restaurantId: restaurant.id,
      restaurantName: restaurant.name,
      branchName: table.floor.branch.name,
      floorName: table.floor.name,
      verificationCodes: codes,
    };
  }

  static async verifySession(sessionId: string, verifyCode: string) {
    const session = await TableRepository.findSessionWithTable(sessionId);
    if (!session || !['PENDING_VERIFICATION', 'ACTIVE'].includes(session.status)) {
      throw new Error('Session is invalid or already verified');
    }

    const attemptKey = `verify_attempts:${sessionId}`;
    const attempts = Number((await redis.get(attemptKey)) || '0');
    if (attempts >= 5) {
      throw new Error('Too many wrong code attempts. Please tap Request New Code.');
    }

    let correctCode: string | null = null;
    try {
      correctCode = await redis.get(`table_verify:${session.tableId}`);
    } catch (err) {
      console.error('Cache get verify code failed:', err);
    }

    if (!correctCode) {
      correctCode = session.verifyCode;
    }

    if (verifyCode !== correctCode) {
      const nextAttempts = await redis.incr(attemptKey, 180);
      if (nextAttempts >= 5) {
        throw new Error('Too many wrong code attempts. Please tap Request New Code.');
      }
      throw new Error(`Incorrect verification code (${5 - nextAttempts} attempts left)`);
    }

    await redis.del(attemptKey).catch(() => {});

    if (session.status === 'ACTIVE') {
      return {
        ...session,
        guestToken: session.guestToken,
      };
    }

    const updatedSession = await TableRepository.updateSessionStatus(sessionId, 'ACTIVE');
    await TableRepository.updateTableStatus(session.tableId, 'SEATED');

    const restaurantId = session.table.floor.branch.restaurantId;

    publish(`table:${sessionId}`, 'SESSION_ACTIVE', { sessionId });
    publish(`restaurant:${restaurantId}`, 'TABLE_VERIFIED', {
      sessionId,
      tableId: session.tableId,
      tableNumber: session.table.number,
    });
    publish(`restaurant:${restaurantId}`, 'TABLE_SEATED', {
      tableId: session.tableId,
      tableNumber: session.table.number,
      floorName: session.table.floor.name,
      sessionId,
    });

    return updatedSession;
  }

  static async regenerateVerifyCode(sessionId: string, auth: SessionAuthContext) {
    const session = await TableRepository.findSessionWithTable(sessionId);
    if (!session || session.status !== 'PENDING_VERIFICATION') {
      throw new Error('Session is invalid or already verified');
    }
    await TableService.assertSessionAccess(auth, session);

    const correctCode = Math.floor(10 + Math.random() * 90).toString();
    const codes = buildThreeCodes(correctCode);

    await TableRepository.updateVerifyCode(sessionId, correctCode);
    try {
      await redis.set(`table_verify:${session.tableId}`, correctCode, 'EX', 300);
      await redis.del(`verify_attempts:${sessionId}`);
    } catch (err) {
      console.error('Cache table verification code failed:', err);
    }

    const restaurantId = session.table.floor.branch.restaurantId;
    publish(`restaurant:${restaurantId}`, 'TABLE_VERIFY_PENDING', {
      sessionId: session.id,
      tableId: session.tableId,
      tableNumber: session.table.number,
      floorName: session.table.floor.name,
      verifyCode: correctCode,
      createdAt: session.createdAt,
    });

    return {
      sessionId: session.id,
      verificationCodes: codes,
    };
  }

  static async attachGuestProfile(
    sessionId: string,
    guestName: string,
    guestPhone: string,
    auth: SessionAuthContext
  ) {
    const session = await TableRepository.findSessionWithTable(sessionId);
    if (!session) {
      throw new Error('Session not found');
    }
    await TableService.assertSessionAccess(auth, session);

    const customer = await TableRepository.upsertGuestCustomer(guestName, guestPhone);
    const updated = await TableRepository.updateSessionGuest(
      sessionId,
      guestName,
      customer.phone,
      customer.id
    );

    return {
      sessionId: updated.id,
      guestName: updated.guestName,
      guestPhone: updated.guestPhone,
      customerId: customer.id,
    };
  }

  static async getPendingVerifications(restaurantId: string, userId?: string, role?: string) {
    await TableService.assertStaffForRestaurant(userId, role, restaurantId, STAFF_ROLES, 'FLOOR');
    const list = await TableRepository.findPendingVerifications(restaurantId);
    return list.map((s) => ({
      id: s.id,
      sessionId: s.id,
      tableId: s.tableId,
      tableNumber: s.table.number,
      floorName: s.table.floor.name,
      verifyCode: s.verifyCode,
      createdAt: s.createdAt,
    }));
  }

  static async getSessionDetails(id: string, auth: SessionAuthContext) {
    const session = await TableRepository.getSessionWithDetails(id);
    if (!session) {
      throw new Error('Session not found');
    }
    await TableService.assertSessionAccess(auth, session);

    const sanitizedOrders = session.orders.map((order) => ({
      ...order,
      subtotal: Number(order.subtotal),
      taxAmount: Number(order.taxAmount),
      cgstAmount: Number(order.cgstAmount),
      sgstAmount: Number(order.sgstAmount),
      totalAmount: Number(order.totalAmount),
      items: order.items.map((item) => ({
        ...item,
        unitPrice: Number(item.unitPrice),
        totalPrice: Number(item.totalPrice),
        selectedModifiers:
          typeof item.selectedModifiers === 'string'
            ? JSON.parse(item.selectedModifiers)
            : item.selectedModifiers,
      })),
    }));

    const sanitizedPayments = (session.billPayments || []).map((p) => ({
      ...p,
      amount: Number(p.amount),
    }));

    const taxConfig = await TableRepository.getTaxConfig(session.table.floor.branch.restaurantId);
    const active = session.orders.filter(o => o.status !== 'CANCELLED');
    const { totals: previewTotals } = calculateTableBill(active, taxConfig, Number(session.discountAmount || 0));
    if (session.status === 'CLOSED') {
      // Closed discounts already include the captured rounds.
      previewTotals.amountDue = 0;
      previewTotals.grandTotal = Number(session.grandTotal);
      previewTotals.discountAmount = Number(session.discountAmount);
      previewTotals.serviceCharge = Number(session.serviceCharge);
      previewTotals.cgstAmount = Number(session.cgstAmount);
      previewTotals.sgstAmount = Number(session.sgstAmount);
      previewTotals.taxAmount = Number((previewTotals.cgstAmount + previewTotals.sgstAmount).toFixed(2));
      previewTotals.roundOff = Number(session.roundOff);
    }

    return {
      ...session,
      discountAmount: Number(session.discountAmount),
      serviceCharge: Number(session.serviceCharge),
      cgstAmount: Number(session.cgstAmount),
      sgstAmount: Number(session.sgstAmount),
      roundOff: Number(session.roundOff),
      grandTotal: Number(session.grandTotal),
      previewTotals,
      orders: sanitizedOrders,
      billPayments: sanitizedPayments,
    };
  }

  static async getPublicBill(billToken: string) {
    const session = await TableRepository.getSessionByBillToken(billToken);
    if (!session) {
      const takeaway = await TableRepository.findOrderByBillToken(billToken);
      if (!takeaway) {
        throw new Error('Bill not found');
      }
      const rest = await TableRepository.findRestaurantWithBranch(takeaway.restaurantId);
      const branch = rest?.branches?.[0];
      const rewardCodes = takeaway.customerId
        ? await db.rewardCode.findMany({
            where: {
              restaurantId: takeaway.restaurantId,
              customerId: takeaway.customerId,
              status: 'ACTIVE',
              OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
            },
            orderBy: { createdAt: 'desc' },
            select: {
              code: true,
              title: true,
              sourceType: true,
              rewardType: true,
              rewardValue: true,
            },
          })
        : [];
      return {
        sessionId: takeaway.id,
        invoiceNumber: takeaway.invoiceNumber || `TK-${takeaway.id.slice(-6).toUpperCase()}`,
        billToken: takeaway.billToken,
        status: takeaway.status,
        tableNumber: 0,
        floorName: 'Takeaway',
        guestName: takeaway.customer?.name || 'Walk-In Guest',
        guestPhone: takeaway.customer?.phone || null,
        loyaltyToken: null,
        rewardCodes: [],
        closedAt: takeaway.createdAt,
        createdAt: takeaway.createdAt,
        restaurant: {
          id: rest?.id || takeaway.restaurantId,
          name: rest?.name || 'Restaurant',
          address: branch?.address || '',
          phone: branch?.phone || null,
          gstin: rest?.gstin || null,
          fssaiNumber: rest?.fssaiNumber || null,
          upiId: rest?.upiId || null,
          upiName: rest?.upiName || rest?.name || 'Restaurant',
        },
        orders: [
          {
            id: takeaway.id,
            roundNumber: 1,
            subtotal: Number(takeaway.subtotal),
            totalAmount: Number(takeaway.totalAmount),
            items: takeaway.items.map((i) => ({
              id: i.id,
              menuItemId: i.menuItemId,
              name: i.name,
              quantity: i.quantity,
              unitPrice: Number(i.unitPrice),
              totalPrice: Number(i.totalPrice),
              notes: i.notes,
            })),
          },
        ],
        subtotal: Number(takeaway.subtotal),
        discountAmount: Number(takeaway.discountAmount || 0),
        appliedRewardLabel: takeaway.appliedRewardLabel || null,
        serviceCharge: 0,
        cgstAmount: Number(takeaway.cgstAmount),
        sgstAmount: Number(takeaway.sgstAmount),
        roundOff: 0,
        grandTotal: Number(takeaway.totalAmount),
        payments: takeaway.payment
          ? [
              {
                id: takeaway.payment.id,
                amount: Number(takeaway.payment.amount),
                method: takeaway.payment.method,
                reference: null,
                createdAt: takeaway.payment.createdAt,
              },
            ]
          : [],
      };
    }

    const restaurant = session.table.floor.branch.restaurant;
    const rewardCodes = session.customerId
      ? await db.rewardCode.findMany({
          where: {
            restaurantId: restaurant.id,
            customerId: session.customerId,
            status: 'ACTIVE',
            OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
          },
          orderBy: { createdAt: 'desc' },
          select: {
            code: true,
            title: true,
            sourceType: true,
            rewardType: true,
            rewardValue: true,
          },
        })
      : [];
    const orders = session.orders.map((o) => ({
      id: o.id,
      roundNumber: o.roundNumber,
      subtotal: Number(o.subtotal),
      totalAmount: Number(o.totalAmount),
      items: o.items.map((i) => ({
        id: i.id,
        menuItemId: i.menuItemId,
        name: i.name,
        quantity: i.quantity,
        unitPrice: Number(i.unitPrice),
        totalPrice: Number(i.totalPrice),
        notes: i.notes,
      })),
    }));

    const computedSubtotal = orders.reduce((acc, o) => acc + o.subtotal, 0);

    return {
      sessionId: session.id,
      invoiceNumber: session.invoiceNumber || `DRAFT-${session.id.slice(-6).toUpperCase()}`,
      billToken: session.billToken,
      status: session.status,
      tableNumber: session.table.number,
      floorName: session.table.floor.name,
      guestName: session.guestName || session.customer?.name || 'Guest',
      guestPhone: session.guestPhone || session.customer?.phone || null,
      loyaltyToken: null,
      rewardCodes: [],
      closedAt: session.closedAt,
      createdAt: session.createdAt,
      restaurant: {
        id: restaurant.id,
        name: restaurant.name,
        address: session.table.floor.branch.address,
        phone: session.table.floor.branch.phone,
        gstin: restaurant.gstin,
        fssaiNumber: restaurant.fssaiNumber,
        upiId: restaurant.upiId,
        upiName: restaurant.upiName || restaurant.name,
      },
      orders,
      subtotal: Number(computedSubtotal.toFixed(2)),
      discountAmount: Number(session.discountAmount),
      appliedRewardLabel:
        session.appliedRewardLabel === '__SKIPPED__' ? null : (session.appliedRewardLabel || null),
      serviceCharge: Number(session.serviceCharge),
      cgstAmount: Number(session.cgstAmount),
      sgstAmount: Number(session.sgstAmount),
      roundOff: Number(session.roundOff),
      grandTotal: Number(session.grandTotal),
      payments: session.billPayments.map((p) => ({
        id: p.id,
        amount: Number(p.amount),
        method: p.method,
        reference: p.reference,
        createdAt: p.createdAt,
      })),
    };
  }

  static async createServiceRequest(
    sessionId: string,
    type: 'CALL_WAITER' | 'WATER' | 'BRING_BILL' | 'CLEAN_TABLE',
    note?: string,
    auth: SessionAuthContext = {}
  ) {
    const session = await TableRepository.findSessionWithTable(sessionId);
    if (!session || session.status === 'CLOSED') {
      throw new Error('Table session is closed or invalid');
    }
    await TableService.assertSessionAccess(auth, session);

    const restaurantId = session.table.floor.branch.restaurantId;
    const req = await TableRepository.createServiceRequest({
      restaurantId,
      sessionId,
      tableNumber: session.table.number,
      type,
      note,
    });

    publish(`restaurant:${restaurantId}`, 'SERVICE_REQUEST', {
      id: req.id,
      sessionId,
      tableNumber: session.table.number,
      floorName: session.table.floor.name,
      type: req.type,
      note: req.note,
      createdAt: req.createdAt,
    });

    publish(`table:${sessionId}`, 'SERVICE_REQUEST_ACK', {
      id: req.id,
      type: req.type,
    });

    return req;
  }

  static async getPendingServiceRequests(restaurantId: string, userId?: string, role?: string) {
    await TableService.assertStaffForRestaurant(userId, role, restaurantId, STAFF_ROLES, 'FLOOR');
    return TableRepository.getPendingServiceRequests(restaurantId);
  }

  static async resolveServiceRequest(reqId: string, staffId: string, role?: string) {
    const existing = await TableRepository.findServiceRequestById(reqId);
    if (!existing) {
      throw new Error('Service request not found');
    }
    await TableService.assertStaffForRestaurant(
      staffId,
      role,
      existing.restaurantId,
      ['OWNER', 'MANAGER', 'CASHIER', 'WAITER'],
      'FLOOR'
    );
    const resolved = await TableRepository.resolveServiceRequest(reqId, staffId);
    publish(`restaurant:${resolved.restaurantId}`, 'SERVICE_REQUEST_RESOLVED', {
      id: resolved.id,
      tableNumber: resolved.tableNumber,
    });
    publish(`table:${resolved.sessionId}`, 'SERVICE_REQUEST_ACK', {
      id: resolved.id,
      type: resolved.type,
      status: 'RESOLVED',
    });
    return resolved;
  }

  static async requestBill(id: string, auth: SessionAuthContext = {}) {
    const session = await TableRepository.findSessionWithTable(id);
    if (!session || !['ACTIVE', 'BILL_REQUESTED'].includes(session.status)) {
      throw new Error('Session must be ACTIVE to request a bill');
    }
    await TableService.assertSessionAccess(auth, session);

    const orders = await TableRepository.getActiveSessionOrders(id);
    const restaurantId = session.table.floor.branch.restaurantId;
    const taxConfig = await TableRepository.getTaxConfig(restaurantId);
    const { totals } = calculateTableBill(orders, taxConfig, Number(session.discountAmount || 0));
    if (totals.paymentPending) throw new Error('Resolve pending gateway payments before requesting a bill');

    await TableRepository.updateSessionStatus(id, 'BILL_REQUESTED');
    await TableRepository.updateTableStatus(session.tableId, 'BILL_REQUESTED');

    const payload = {
      sessionId: id,
      tableId: session.tableId,
      tableNumber: session.table.number,
      ...totals,
      totalAmount: totals.grandTotal,
    };

    publish(`table:${id}`, 'BILL_GENERATED', payload);
    publish(`table:${id}`, 'BILL_REQUESTED_ACK', payload);
    publish(`restaurant:${restaurantId}`, 'BILL_REQUESTED', payload);

    return payload;
  }

  static async claimPayment(
    id: string,
    method: 'CASH' | 'UPI' | 'CARD' = 'UPI',
    auth: SessionAuthContext = {}
  ) {
    const session = await TableRepository.findSessionWithTable(id);
    if (!session || !['ACTIVE', 'BILL_REQUESTED', 'PAYMENT_PENDING'].includes(session.status)) {
      throw new Error('Invalid session state for payment claim');
    }
    await TableService.assertSessionAccess(auth, session);

    await TableRepository.updateSessionStatus(id, 'PAYMENT_PENDING');
    await TableRepository.updateTableStatus(session.tableId, 'PAYMENT_PENDING');

    const restaurantId = session.table.floor.branch.restaurantId;

    publish(`table:${id}`, 'PAYMENT_SUBMITTED', { sessionId: id, method });
    publish(`restaurant:${restaurantId}`, 'PAYMENT_PENDING_CONFIRMATION', {
      sessionId: id,
      tableId: session.tableId,
      tableNumber: session.table.number,
      method,
    });
  }

  static async transferTable(sessionId: string, targetTableId: string, userId: string, role?: string) {
    const session = await TableRepository.findSessionWithTable(sessionId);
    if (!session || session.status === 'CLOSED') {
      throw new Error('Active session not found');
    }

    const restaurantId = session.table.floor.branch.restaurantId;
    await TableService.assertStaffForRestaurant(
      userId,
      role,
      restaurantId,
      ['OWNER', 'MANAGER', 'CASHIER', 'WAITER'],
      'FLOOR'
    );

    const { sourceTable, targetTable } = await TableRepository.transferTableTransaction(
      sessionId,
      session.tableId,
      targetTableId
    );
    publish(`restaurant:${restaurantId}`, 'TABLE_TRANSFERRED', {
      sessionId,
      fromTableId: sourceTable.id,
      fromTable: sourceTable.number,
      toTableId: targetTable.id,
      toTable: targetTable.number,
    });
    publish(`table:${sessionId}`, 'TABLE_TRANSFERRED', {
      sessionId,
      fromTableId: sourceTable.id,
      fromTable: sourceTable.number,
      toTableId: targetTable.id,
      toTable: targetTable.number,
    });
    publish(`restaurant:${restaurantId}`, 'TABLE_STATE_CHANGED', {
      sessionId,
      tableId: targetTable.id,
    });

    return {
      sessionId,
      fromTable: sourceTable.number,
      toTable: targetTable.number,
    };
  }

  static async mergeTables(
    sourceSessionId: string,
    targetSessionId: string,
    userId: string,
    role?: string
  ) {
    const sourceSession = await TableRepository.findSessionWithTable(sourceSessionId);
    if (!sourceSession || sourceSession.status === 'CLOSED') {
      throw new Error('Source table session not found or already closed');
    }
    const restaurantId = sourceSession.table.floor.branch.restaurantId;
    await TableService.assertStaffForRestaurant(
      userId,
      role,
      restaurantId,
      ['OWNER', 'MANAGER', 'CASHIER', 'WAITER'],
      'FLOOR'
    );

    const { source, target } = await TableRepository.mergeTablesTransaction(
      sourceSessionId,
      targetSessionId
    );

    publish(`table:${sourceSessionId}`, 'SESSION_CLOSED', {
      sessionId: sourceSessionId,
      mergedIntoSessionId: targetSessionId,
    });
    publish(`restaurant:${restaurantId}`, 'TABLE_STATE_CHANGED', {
      sessionId: targetSessionId,
      fromTable: source.table.number,
      toTable: target.table.number,
    });

    return {
      sourceSessionId,
      targetSessionId,
      fromTable: source.table.number,
      toTable: target.table.number,
    };
  }

  static async confirmPayment(
    id: string,
    userId: string,
    settleData?: {
      discountAmount?: number;
      rewardCode?: string;
      redeemPoints?: number;
      skipAuto?: boolean;
      clientIdempotencyKey?: string;
      payments?: Array<{ amount: number; method: 'CASH' | 'UPI' | 'CARD'; reference?: string }>;
    },
    role?: string
  ) {
    const session = await TableRepository.getSessionWithDetails(id);
    if (!session) throw new Error('Session is not in a payable state');
    const restaurantId = session.table.floor.branch.restaurantId;
    // Authorize the requested session before looking up a replay key or returning bill data.
    const staff = await TableService.assertStaffForRestaurant(
      userId,
      role,
      restaurantId,
      ['OWNER', 'MANAGER', 'CASHIER'],
      'SETTLE'
    );
    if (settleData?.clientIdempotencyKey) {
      const dup = await TableRepository.findSessionByIdempotencyKey(settleData.clientIdempotencyKey);
      if (dup && dup.id !== id) throw new Error('Settlement key already used');
      if (dup && dup.status === 'CLOSED') {
        return {
          sessionId: dup.id,
          invoiceNumber: dup.invoiceNumber,
          billToken: dup.billToken,
          grandTotal: Number(dup.grandTotal),
          changeToReturn: 0,
          guestName: dup.guestName || dup.customer?.name || null,
          guestPhone: dup.guestPhone || dup.customer?.phone || null,
        };
      }
    }
    if (!['ACTIVE', 'BILL_REQUESTED', 'PAYMENT_PENDING'].includes(session.status)) {
      throw new Error('Session is not in a payable state');
    }

    const activeOrders = await TableRepository.getActiveSessionOrders(id);
    const orders = activeOrders.filter(o => !o.gatewayOrderId);
    const subtotal = orders.reduce((sum, o) => sum + Number(o.subtotal), 0);

    const evalItems = orders.flatMap((o) =>
      o.items.map((it) => ({
        menuItemId: it.menuItemId,
        categoryId: it.menuItem?.categoryId || null,
        unitPrice: Number(it.unitPrice),
        quantity: it.quantity,
        totalPrice: Number(it.totalPrice),
      }))
    );

    let autoDiscount = Number(settleData?.discountAmount || 0);
    let appliedOfferId: string | null = null;
    let appliedRewardCodeId: string | null = null;
    let appliedRewardLabel: string | null = null;
    let pointsUsed = 0;

    if (
      autoDiscount > 0 &&
      !settleData?.rewardCode &&
      !settleData?.redeemPoints
    ) {
      appliedRewardLabel = 'Manual Discount';
    } else if (subtotal > 0) {
      let existingCodeStr: string | null = null;
      if (!settleData?.rewardCode && session.appliedRewardCodeId) {
        const rc = await db.rewardCode.findUnique({
          where: { id: session.appliedRewardCodeId },
          select: { code: true },
        });
        existingCodeStr = rc?.code || null;
      }
      const manualCode = settleData?.rewardCode || existingCodeStr;
      const effPoints = settleData?.redeemPoints ?? Number(session.loyaltyPointsUsed || 0);
      const effSkip =
        settleData?.skipAuto ??
        (session.appliedRewardLabel === '__SKIPPED__' && !manualCode && effPoints <= 0);

      const evalRes = await evaluateCheckoutRewards({
        restaurantId,
        customerId: session.customerId,
        items: evalItems,
        subtotal,
        manualRewardCode: manualCode,
        skipAuto: effSkip,
        redeemPoints: effPoints,
      });

      autoDiscount = evalRes.discountAmount;
      appliedOfferId = evalRes.appliedOfferId;
      appliedRewardCodeId = evalRes.appliedRewardCode?.id || null;
      appliedRewardLabel = evalRes.summaryLabel;
      pointsUsed = evalRes.pointsUsed;
    }

    const taxConfig = await TableRepository.getTaxConfig(restaurantId);
    const { totals, captured } = calculateTableBill(activeOrders, taxConfig, autoDiscount);
    if (totals.paymentPending) throw new Error('Resolve pending gateway payments before closing the table');
    const { discountAmount, serviceCharge, cgstAmount, sgstAmount, roundOff, grandTotal, amountDue } = totals;
    const tendered = settleData?.payments || [];
    if (captured.length && amountDue === 0 && tendered.length) {
      throw new Error('Already prepaid. Do not collect another payment.');
    }
    if (captured.length && amountDue > 0 && !tendered.length) {
      throw new Error('Enter payment for the outstanding balance');
    }
    const remaining: Tender[] = tendered.length
      ? tendered.map(p => ({ ...p }))
      : captured.length ? [] : [{ amount: amountDue, method: 'UPI' }];
    const paid = remaining.reduce((sum, line) => sum + Math.round(line.amount * 100), 0);
    const change = paid - Math.round(amountDue * 100);
    if (change < 0) throw new Error(`Payment is below outstanding balance (₹${amountDue})`);
    if (captured.length && change > 0) {
      throw new Error(`Enter only the outstanding balance (₹${amountDue}) for a partially prepaid bill`);
    }
    const changeToReturn = change / 100;
    const payments = [...captured, ...remaining];

    const txRes = await TableRepository.closeSessionTransaction({
      sessionId: id,
      tableId: session.tableId,
      restaurantId,
      customerId: session.customerId,
      staffId: staff?.id || userId,
      expectedOrders: activeOrders,
      discountAmount,
      serviceCharge,
      cgstAmount,
      sgstAmount,
      roundOff,
      grandTotal,
      appliedRewardCodeId,
      appliedRewardLabel,
      loyaltyPointsUsed: pointsUsed,
      clientIdempotencyKey: settleData?.clientIdempotencyKey,
      payments,
    });

    const { invoiceNumber, billToken, alreadyClosed } = txRes;

    if (alreadyClosed) {
      return {
        sessionId: id,
        invoiceNumber,
        billToken,
        grandTotal: txRes.grandTotal,
        changeToReturn: 0,
        guestName: session.guestName || session.customer?.name || null,
        guestPhone: session.guestPhone || session.customer?.phone || null,
        loyaltyToken: null,
        newlyUnlockedCodes: [],
      };
    }

    const loyaltyResult = !orders.length ? { newlyUnlockedCodes: [] } : await completeOrderLoyaltyRewards({
      restaurantId,
      customerId: session.customerId,
      grandTotal: amountDue,
      items: orders.flatMap((o) =>
        o.items.map((it) => ({ menuItemId: it.menuItemId, quantity: it.quantity, name: it.name }))
      ),
      appliedRewardCodeId,
      appliedOfferId,
      pointsUsed,
      sessionId: id,
    }).catch(() => ({ loyaltyToken: null, newlyUnlockedCodes: [] }));

    if (appliedOfferId) {
      await db.offer
        .update({
          where: { id: appliedOfferId },
          data: { ordersApplied: { increment: 1 } },
        })
        .catch(() => {});
    }

    publish(`table:${id}`, 'PAYMENT_CONFIRMED', {
      sessionId: id,
      invoiceNumber,
      billToken,
      grandTotal,
      loyaltyToken: null,
      newlyUnlockedCodes: loyaltyResult.newlyUnlockedCodes,
    });
    publish(`table:${id}`, 'SESSION_CLOSED', {
      sessionId: id,
      invoiceNumber,
      billToken,
    });
    publish(`restaurant:${restaurantId}`, 'TABLE_COMPLETED', {
      tableId: session.tableId,
      tableNumber: session.table.number,
      sessionId: id,
      invoiceNumber,
      grandTotal,
    });

    return {
      sessionId: id,
      invoiceNumber,
      billToken,
      grandTotal,
      changeToReturn,
      loyaltyToken: null,
      newlyUnlockedCodes: loyaltyResult.newlyUnlockedCodes,
      guestName: session.guestName || session.customer?.name || null,
      guestPhone: session.guestPhone || session.customer?.phone || null,
    };
  }

  static async getActiveTableSession(tableId: string, userId?: string, role?: string) {
    const table = await TableRepository.findUniqueTable(tableId);
    if (!table) {
      throw new Error('Table not found');
    }
    await TableService.assertStaffForRestaurant(userId, role, table.floor.branch.restaurantId);
    const session = await TableRepository.findActiveSessionByTable(tableId);
    if (!session) {
      throw new Error('No active session found for this table');
    }
    return session;
  }

  static async getDailyZReport(
    restaurantId: string,
    dateStr?: string,
    userId?: string,
    role?: string
  ) {
    await TableService.assertStaffForRestaurant(
      userId,
      role,
      restaurantId,
      ['OWNER', 'MANAGER', 'CASHIER'],
      'REPORTS'
    );
    const { startDate, endDate } = getIstDayRange(dateStr);

    return TableRepository.getDailyZReport(restaurantId, startDate, endDate);
  }
}
