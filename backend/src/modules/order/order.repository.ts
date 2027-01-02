import crypto from 'crypto';
import { db, Prisma } from '@foodmart/database';
import { formatInvoiceNumber } from '../../lib/invoice';
import { getIstDayRange } from '../../lib/dateIst';
import { enqueueInventoryOperation, inventoryPayloadForItems } from '../inventory/inventory-operations';

type MenuSnapshot = Array<{ id: string; name: string; price: string; modifiers: string }>;
export async function lockMenuSnapshot(tx: Prisma.TransactionClient, restaurantId: string, snapshot: MenuSnapshot) {
  const ids = snapshot.map(item => item.id).sort();
  if (!ids.length) throw new Error('Order has no menu items');
  try {
    await tx.$queryRaw`SELECT id FROM "MenuItem" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR SHARE NOWAIT`;
  } catch (error: any) {
    if (error?.code === 'P2010' && error?.meta?.code === '55P03') throw new Error('Menu is being updated. Please retry your order.');
    throw error;
  }
  const current = await tx.menuItem.findMany({
    where: { id: { in: ids }, isAvailable: true, category: { menu: { restaurantId } } },
    select: { id: true, name: true, price: true, modifiers: true },
  });
  const byId = new Map(current.map(item => [item.id, item]));
  if (current.length !== ids.length || snapshot.some(item => {
    const latest = byId.get(item.id);
    return !latest || latest.name !== item.name || latest.price.toString() !== item.price ||
      JSON.stringify(latest.modifiers) !== item.modifiers;
  })) throw new Error('Menu changed. Please refresh the menu and retry your order.');
}

export class OrderRepository {
  static async findSessionWithTable(sessionId: string) {
    return db.tableSession.findUnique({
      where: { id: sessionId },
      include: {
        table: {
          include: {
            floor: {
              include: {
                branch: {
                  include: {
                    restaurant: {
                      select: {
                        id: true,
                        qrOrderingPaused: true,
                        allowDineIn: true,
                        allowTakeaway: true,
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });
  }

  static async findTableWithRestaurant(tableId: string) {
    return db.table.findUnique({
      where: { id: tableId },
      include: {
        floor: {
          include: {
            branch: true,
          },
        },
      },
    });
  }

  static async findActiveSessionByTable(tableId: string) {
    return db.tableSession.findFirst({
      where: {
        tableId,
        status: { not: 'CLOSED' },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async findOrderByIdempotencyKey(key: string) {
    return db.order.findUnique({
      where: { clientIdempotencyKey: key },
      include: { items: true, session: { select: { tableId: true } } },
    });
  }

  static async countSessionOrders(sessionId: string) {
    return db.order.count({
      where: {
        sessionId,
        status: { not: 'CANCELLED' },
      },
    });
  }

  static async countTodayTakeawayOrders(restaurantId: string) {
    const { startDate } = getIstDayRange();
    return db.order.count({
      where: {
        restaurantId,
        type: 'TAKEAWAY',
        createdAt: { gte: startDate },
      },
    });
  }

  static async upsertGuestCustomer(name: string, phone: string) {
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    const customer = await db.customer.upsert({
      where: { phone: cleanPhone },
      // A supplied phone number is not proof of ownership of an existing profile.
      update: {},
      create: {
        name,
        phone: cleanPhone,
        isActive: true,
      },
      select: { id: true, phone: true },
    });
    // Keep the provided display name private from the stored account profile.
    return { ...customer, name };
  }

  static async attachCustomerToSession(sessionId: string, customerId: string, guestName?: string, guestPhone?: string) {
    return db.tableSession.update({
      where: { id: sessionId },
      data: {
        customerId,
        ...(guestName ? { guestName } : {}),
        ...(guestPhone ? { guestPhone } : {}),
      },
    });
  }

  static async findMenuItemsForRestaurant(menuItemIds: string[], restaurantId: string) {
    return db.menuItem.findMany({
      where: {
        id: { in: menuItemIds },
        category: {
          menu: { restaurantId },
        },
        isAvailable: true,
      },
    });
  }

  static async findTaxConfig(restaurantId: string) {
    return db.taxConfig.findUnique({
      where: { restaurantId },
    });
  }

  static async createOrderTransaction(
    orderData: {
      sessionId?: string | null;
      customerId?: string | null;
      restaurantId: string;
      type: 'DINE_IN' | 'TAKEAWAY';
      source: 'QR_GUEST' | 'COUNTER_POS' | 'TAKEAWAY_COUNTER' | 'TAKEAWAY_ONLINE';
      status: 'RECEIVED';
      roundNumber: number;
      clientIdempotencyKey?: string;
      subtotal: number;
      discountAmount?: number;
      appliedRewardCodeId?: string;
      appliedRewardLabel?: string;
      loyaltyPointsUsed?: number;
      orderedByName?: string;
      taxAmount: number;
      cgstAmount: number;
      sgstAmount: number;
      totalAmount: number;
      tokenNumber?: string;
      notes?: string;
    },
    itemsData: Array<{
      menuItemId: string;
      name: string;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
      notes?: string;
      selectedModifiers: string;
    }>,
    tableId?: string | null,
    takeawayPayment?: {
      method: 'CASH' | 'UPI' | 'CARD';
      confirmedBy: string;
    } | null,
    guestContact?: { guestName?: string; guestPhone: string },
    menuSnapshot?: Array<{ id: string; name: string; price: string; modifiers: string }>,
    taxSnapshot?: string
  ) {
    return db.$transaction(async (tx) => {
      let sessionCustomerId: string | null = null;
      if (orderData.sessionId) {
        const sessions = await tx.$queryRaw<Array<{ id: string; customerId: string | null }>>`
          SELECT s.id, s."customerId" FROM "TableSession" s
          JOIN "Table" t ON t.id = s."tableId"
          WHERE s.id = ${orderData.sessionId}
            AND s.status IN ('ACTIVE', 'BILL_REQUESTED')
            AND t."isActive" = true
          FOR UPDATE OF t, s
        `;
        if (sessions.length !== 1) throw new Error('Table session is no longer active');
        sessionCustomerId = sessions[0].customerId;
        if (guestContact) {
          await tx.tableSession.update({
            where: { id: orderData.sessionId },
            data: {
              ...(guestContact.guestName ? { guestName: guestContact.guestName } : {}),
              guestPhone: guestContact.guestPhone,
            },
          });
        }
      }
      if (menuSnapshot) await lockMenuSnapshot(tx, orderData.restaurantId, menuSnapshot);
      // Session lock serializes all table entry paths, including prepaid drafts.
      // Retain cancelled rounds so a later order never reuses an existing number.
      const roundNumber = orderData.sessionId
        ? ((await tx.order.aggregate({ where: { sessionId: orderData.sessionId }, _max: { roundNumber: true } }))._max.roundNumber || 0) + 1
        : orderData.roundNumber;
      const rest = await tx.restaurant.update({
        where: { id: orderData.restaurantId },
        data: {
          kotSeq: { increment: 1 },
          ...(orderData.type === 'TAKEAWAY' ? { invoiceSeq: { increment: 1 } } : {}),
        },
        select: { kotSeq: true, invoiceSeq: true, invoicePrefix: true },
      });

      // Tax writers lock the restaurant first; compare after acquiring that lock.
      if (taxSnapshot !== undefined) {
        const currentTax = await tx.taxConfig.findUnique({ where: { restaurantId: orderData.restaurantId } });
        if (JSON.stringify(currentTax) !== taxSnapshot) throw new Error('Tax settings changed. Please refresh and retry your order.');
      }

      const takeawayBillFields =
        orderData.type === 'TAKEAWAY'
          ? {
              invoiceNumber: formatInvoiceNumber(rest.invoicePrefix, rest.invoiceSeq),
              billToken: crypto.randomUUID(),
            }
          : {};

      const newOrder = await tx.order.create({
        data: {
          ...orderData,
          ...(orderData.source === 'COUNTER_POS' && orderData.sessionId ? { customerId: sessionCustomerId } : {}),
          ...(orderData.type === 'TAKEAWAY' && guestContact ? { guestContact: { create: { phone: guestContact.guestPhone } } } : {}),
          roundNumber,
          kotNumber: rest.kotSeq,
          ...takeawayBillFields,
          items: {
            create: itemsData,
          },
          ...(takeawayPayment
            ? {
                payment: {
                  create: {
                    amount: orderData.totalAmount,
                    method: takeawayPayment.method,
                    status: 'CONFIRMED',
                    confirmedAt: new Date(),
                    confirmedBy: takeawayPayment.confirmedBy,
                  },
                },
              }
            : {}),
        },
        include: {
          items: true,
        },
      });

      const inventoryPayload = await inventoryPayloadForItems(tx, orderData.restaurantId, itemsData);
      await enqueueInventoryOperation(tx, { orderId: newOrder.id, restaurantId: orderData.restaurantId, operation: 'DEDUCT', payload: inventoryPayload });

      if (tableId) {
        await tx.table.update({
          where: { id: tableId },
          data: { status: 'ORDER_PENDING' },
        });
      }

      return newOrder;
    });
  }

  static async createCounterDineInWithNewSession(params: {
    tableId: string;
    restaurantId: string;
    customerId?: string | null;
    guestName?: string | null;
    guestPhone?: string | null;
    clientIdempotencyKey?: string;
    subtotal: number;
    taxAmount: number;
    cgstAmount: number;
    sgstAmount: number;
    totalAmount: number;
    notes?: string;
    menuSnapshot?: MenuSnapshot;
    taxSnapshot?: string;
    itemsData: Array<{
      menuItemId: string;
      name: string;
      quantity: number;
      unitPrice: number;
      totalPrice: number;
      notes?: string;
      selectedModifiers: string;
    }>;
  }) {
    return db.$transaction(async (tx) => {
      const tables = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT t.id FROM "Table" t
        JOIN "Floor" f ON f.id = t."floorId"
        JOIN "Branch" b ON b.id = f."branchId"
        WHERE t.id = ${params.tableId}
          AND b."restaurantId" = ${params.restaurantId}
          AND t."isActive" = true
        FOR UPDATE OF t
      `;
      if (tables.length !== 1) throw new Error('Table is inactive or not in this restaurant');
      const openSession = await tx.tableSession.findFirst({
        where: { tableId: params.tableId, status: { not: 'CLOSED' } },
        select: { id: true },
      });
      if (openSession) throw new Error('Table already has an active session; retry the order');
      if (params.menuSnapshot) await lockMenuSnapshot(tx, params.restaurantId, params.menuSnapshot);
      const rest = await tx.restaurant.update({
        where: { id: params.restaurantId },
        data: { kotSeq: { increment: 1 } },
        select: { kotSeq: true },
      });
      if (params.taxSnapshot !== undefined) {
        const currentTax = await tx.taxConfig.findUnique({ where: { restaurantId: params.restaurantId } });
        if (JSON.stringify(currentTax) !== params.taxSnapshot) throw new Error('Tax settings changed. Please refresh and retry your order.');
      }

      const session = await tx.tableSession.create({
        data: {
          tableId: params.tableId,
          customerId: params.customerId || null,
          guestName: params.guestName || null,
          guestPhone: params.guestPhone || null,
          verifyCode: '00',
          status: 'ACTIVE',
          verifiedAt: new Date(),
        },
      });

      const newOrder = await tx.order.create({
        data: {
          sessionId: session.id,
          customerId: params.customerId || null,
          restaurantId: params.restaurantId,
          type: 'DINE_IN',
          source: 'COUNTER_POS',
          status: 'RECEIVED',
          roundNumber: 1,
          kotNumber: rest.kotSeq,
          clientIdempotencyKey: params.clientIdempotencyKey,
          subtotal: params.subtotal,
          taxAmount: params.taxAmount,
          cgstAmount: params.cgstAmount,
          sgstAmount: params.sgstAmount,
          totalAmount: params.totalAmount,
          notes: params.notes,
          items: {
            create: params.itemsData,
          },
        },
        include: {
          items: true,
        },
      });

      const inventoryPayload = await inventoryPayloadForItems(tx, params.restaurantId, params.itemsData);
      await enqueueInventoryOperation(tx, { orderId: newOrder.id, restaurantId: params.restaurantId, operation: 'DEDUCT', payload: inventoryPayload });

      await tx.table.update({
        where: { id: params.tableId },
        data: { status: 'ORDER_PENDING' },
      });

      return { session, order: newOrder };
    });
  }

  static async voidOrder(orderId: string, reason: string, staffId: string) {
    return db.$transaction(async (tx) => {
      const changed = await tx.order.updateMany({
        where: {
          id: orderId, status: { not: 'CANCELLED' },
          OR: [{ gatewayOrderId: null }, { paymentStatus: 'CONFIRMED' }],
        },
        data: { status: 'CANCELLED', cancelReason: reason, cancelledBy: staffId },
      });
      if (changed.count !== 1) throw new Error('Payment pending or order already cancelled; reconcile before voiding');
      const order = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { items: true, session: { include: { table: true } } },
      });
      await enqueueInventoryOperation(tx, {
        orderId,
        restaurantId: order.restaurantId,
        operation: 'REVERSE',
      });
      return order;
    });
  }

  static async findOrderWithSession(id: string) {
    return db.order.findUnique({
      where: { id },
      include: {
        session: {
          include: {
            table: true,
          },
        },
        items: true,
      },
    });
  }

  static async findStaff(id: string) {
    return db.staff.findUnique({
      where: { id },
      include: {
        restaurant: {
          select: { rolePermissions: true },
        },
      },
    });
  }

  static async updateOrderStatusAndTable(
    orderId: string,
    status: 'RECEIVED' | 'PREPARING' | 'READY' | 'SERVED' | 'DELIVERED' | 'CANCELLED',
    tableId: string | null,
    newTableStatus: 'PREPARING' | 'READY' | 'SERVED' | null
  ) {
    if (status === 'CANCELLED') throw new Error('Use the authorized void flow to cancel an order');
    return db.$transaction(async (tx) => {
      const changed = await tx.order.updateMany({
        where: {
          id: orderId, status: { not: 'CANCELLED' },
          OR: [{ gatewayOrderId: null }, { paymentStatus: 'CONFIRMED' }],
        },
        data: { status },
      });
      if (changed.count !== 1) throw new Error('Payment pending or order already cancelled; status cannot change');
      const updatedOrder = await tx.order.findUniqueOrThrow({
        where: { id: orderId },
        include: { items: true },
      });

      if (tableId && newTableStatus) {
        await tx.table.update({
          where: { id: tableId },
          data: { status: newTableStatus },
        });
      }

      return updatedOrder;
    });
  }

  static async getActiveRestaurantOrders(restaurantId: string) {
    return db.order.findMany({
      where: {
        restaurantId,
        paymentStatus: 'CONFIRMED',
        status: {
          notIn: ['DELIVERED', 'CANCELLED'],
        },
      },
      include: {
        items: true,
        session: {
          include: {
            table: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  static async getCustomerHistory(customerId: string, skip: number, limit: number) {
    return db.order.findMany({
      where: { customerId },
      include: {
        items: {
          include: {
            menuItem: {
              select: { id: true, name: true, imageUrl: true, isVeg: true },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      skip,
      take: limit,
    });
  }

  static async countCustomerOrders(customerId: string) {
    return db.order.count({
      where: { customerId },
    });
  }

  static async findOrderWithItems(id: string) {
    return db.order.findUnique({
      where: { id },
      include: {
        session: {
          select: {
            guestToken: true,
            table: { select: { number: true } },
          },
        },
        items: {
          include: {
            menuItem: true,
          },
        },
      },
    });
  }

  static async findOrderOnly(id: string) {
    return db.order.findUnique({
      where: { id },
      include: {
        session: { select: { guestToken: true } },
        items: true,
      },
    });
  }

  static async findActiveUpsellConfigs(restaurantId: string) {
    return db.upsellConfig.findMany({
      where: {
        restaurantId,
        isActive: true,
      },
    });
  }

  static async findMenuItemsByIds(ids: string[]) {
    return db.menuItem.findMany({
      where: {
        id: { in: ids },
        isAvailable: true,
      },
    });
  }
}
