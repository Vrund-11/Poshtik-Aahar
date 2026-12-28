import { db, Prisma } from '@foodmart/database';
import { formatInvoiceNumber } from '../../lib/invoice';
import { completeOrderLoyaltyRewards } from '../../lib/loyaltyEngine';

export const refundSaleOrderSelect = {
  status: true, type: true, gatewayPaymentId: true, paymentStatus: true,
  payment: { select: { status: true } },
  session: { select: { status: true, payment: { select: { status: true } } } },
} as const;

type RefundSaleOrder = {
  status: string; type: string; gatewayPaymentId: string | null; paymentStatus: string;
  payment: { status: string } | null;
  session: { status: string; payment: { status: string } | null } | null;
};

export function refundHasRecognizedSale(paymentId: string, order: RefundSaleOrder) {
  const confirmedCapture = order.gatewayPaymentId === paymentId &&
    order.paymentStatus === 'CONFIRMED' && order.payment?.status === 'CONFIRMED';
  if (!confirmedCapture || order.status === 'CANCELLED') return false;
  return order.type === 'TAKEAWAY' ||
    (order.type === 'DINE_IN' && order.session?.status === 'CLOSED' &&
      order.session.payment?.status === 'CONFIRMED');
}

export function refundIsLateCapture(paymentId: string, order: RefundSaleOrder) {
  return order.gatewayPaymentId !== paymentId || order.paymentStatus !== 'CONFIRMED' ||
    order.payment?.status !== 'CONFIRMED';
}

export class TableRepository {
  static async findSessionByIdempotencyKey(key: string) {
    return db.tableSession.findUnique({
      where: { clientIdempotencyKey: key },
      include: { customer: true },
    });
  }

  static async findUniqueTable(tableId: string) {
    return db.table.findUnique({
      where: { id: tableId },
      include: {
        floor: {
          include: {
            branch: {
              include: {
                restaurant: true,
              },
            },
          },
        },
      },
    });
  }

  static async findTableByQrCode(qrCode: string) {
    const clean = qrCode.trim();
    return db.table.findFirst({
      where: {
        OR: [{ qrCode: clean }, { shortCode: clean.toUpperCase() }],
      },
      include: {
        floor: {
          include: {
            branch: {
              include: {
                restaurant: true,
              },
            },
          },
        },
      },
    });
  }

  static async upsertGuestCustomer(name: string, phone: string) {
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    const customer = await db.customer.upsert({
      where: { phone: cleanPhone },
      // Do not let an unverified phone number overwrite an existing profile.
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

  static async createTableSession(data: {
    tableId: string;
    customerId?: string | null;
    guestName?: string | null;
    guestPhone?: string | null;
    verifyCode: string;
    status: 'PENDING_VERIFICATION' | 'ACTIVE';
    verifiedAt?: Date | null;
  }) {
    return db.tableSession.create({
      data,
    });
  }

  static async findSessionWithTable(id: string) {
    return db.tableSession.findUnique({
      where: { id },
      include: {
        table: {
          include: {
            floor: {
              include: {
                branch: {
                  include: {
                    restaurant: true,
                  },
                },
              },
            },
          },
        },
      },
    });
  }

  static async findActiveSessionByTable(tableId: string) {
    return db.tableSession.findFirst({
      where: {
        tableId,
        status: {
          not: 'CLOSED',
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async findPendingVerifications(restaurantId: string) {
    return db.tableSession.findMany({
      where: {
        status: 'PENDING_VERIFICATION',
        table: {
          floor: {
            branch: {
              restaurantId,
            },
          },
        },
      },
      include: {
        table: {
          include: {
            floor: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async updateSessionStatus(
    id: string,
    status: 'ACTIVE' | 'BILL_REQUESTED' | 'PAYMENT_PENDING' | 'CLOSED'
  ) {
    return db.tableSession.update({
      where: { id },
      data: {
        status,
        ...(status === 'ACTIVE' ? { verifiedAt: new Date() } : {}),
      },
    });
  }

  static async updateVerifyCode(sessionId: string, verifyCode: string) {
    return db.tableSession.update({
      where: { id: sessionId },
      data: { verifyCode },
    });
  }

  static async updateSessionGuest(id: string, guestName: string, guestPhone: string) {
    return db.$transaction(async (tx) => {
      const updated = await tx.tableSession.updateMany({
        where: { id, status: { in: ['ACTIVE', 'BILL_REQUESTED', 'PENDING_VERIFICATION'] } },
        data: { guestName, guestPhone },
      });
      if (updated.count !== 1) throw new Error('Table session is no longer active');
      return tx.tableSession.findUniqueOrThrow({ where: { id } });
    });
  }

  static async updateTableStatus(id: string, status: any) {
    return db.table.update({
      where: { id },
      data: { status },
    });
  }

  static async getSessionWithDetails(id: string) {
    return db.tableSession.findUnique({
      where: { id },
      include: {
        table: {
          include: {
            floor: {
              include: {
                branch: {
                  include: {
                    restaurant: true,
                  },
                },
              },
            },
          },
        },
        customer: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
          },
        },
        orders: {
          include: {
            payment: true,
            items: {
              include: {
                menuItem: true,
              },
            },
          },
          orderBy: { createdAt: 'asc' },
        },
        payment: true,
        billPayments: true,
      },
    });
  }

  static async getSessionByBillToken(billToken: string) {
    return db.tableSession.findUnique({
      where: { billToken },
      include: {
        table: {
          include: {
            floor: {
              include: {
                branch: {
                  include: {
                    restaurant: true,
                  },
                },
              },
            },
          },
        },
        customer: {
          select: {
            id: true,
            name: true,
            phone: true,
          },
        },
        orders: {
          where: { status: { not: 'CANCELLED' } },
          include: {
            items: true,
          },
          orderBy: { createdAt: 'asc' },
        },
        billPayments: true,
      },
    });
  }

  static async getActiveSessionOrders(sessionId: string) {
    return db.order.findMany({
      where: {
        sessionId,
        status: { not: 'CANCELLED' },
      },
      include: {
        payment: true,
        items: {
          include: {
            menuItem: { select: { categoryId: true } },
          },
        },
      },
    });
  }

  static async getGrowthDiscountContext(restaurantId: string, customerId?: string | null) {
    const [offers, tierConfig, profile] = await Promise.all([
      db.offer.findMany({ where: { restaurantId, isActive: true } }),
      db.tierConfig.findUnique({ where: { restaurantId } }),
      customerId
        ? db.customerRestaurantProfile.findUnique({
            where: { restaurantId_customerId: { restaurantId, customerId } },
          })
        : Promise.resolve(null),
    ]);
    return { offers, tierConfig, profile };
  }

  static async recordCustomerVisitAndOfferUsage(params: {
    restaurantId: string;
    customerId?: string | null;
    grandTotal: number;
    appliedOfferId?: string | null;
  }) {
    const { restaurantId, customerId, grandTotal, appliedOfferId } = params;
    const ops: Promise<any>[] = [];

    if (appliedOfferId) {
      ops.push(
        db.offer.update({
          where: { id: appliedOfferId },
          data: { ordersApplied: { increment: 1 } },
        })
      );
    }

    if (customerId) {
      ops.push(
        db.customerRestaurantProfile.upsert({
          where: { restaurantId_customerId: { restaurantId, customerId } },
          update: {
            visitsCount: { increment: 1 },
            stampsCount: { increment: 1 },
            totalSpend: { increment: grandTotal },
            lastVisitAt: new Date(),
          },
          create: {
            restaurantId,
            customerId,
            visitsCount: 1,
            stampsCount: 1,
            totalSpend: grandTotal,
          },
        })
      );
    }

    if (ops.length > 0) await Promise.all(ops);
  }

  static async getTaxConfig(restaurantId: string) {
    return db.taxConfig.findUnique({
      where: { restaurantId },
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

  static async closeSessionTransaction(params: {
    sessionId: string;
    tableId: string;
    restaurantId: string;
    customerId?: string | null;
    staffId: string;
    expectedOrders: Array<{ id: string; updatedAt: Date }>;
    discountAmount: number;
    serviceCharge: number;
    cgstAmount: number;
    sgstAmount: number;
    roundOff: number;
    grandTotal: number;
    appliedRewardCodeId?: string | null;
    appliedRewardLabel?: string | null;
    appliedOfferId?: string | null;
    loyaltyPointsUsed?: number;
    loyalty?: { grandTotal: number; items: Array<{ menuItemId: string; quantity: number; name?: string }> };
    clientIdempotencyKey?: string;
    payments: Array<{ amount: number; method: 'CASH' | 'UPI' | 'CARD'; reference?: string }>;
  }) {
    const {
      sessionId,
      tableId,
      restaurantId,
      customerId,
      staffId,
      discountAmount,
      serviceCharge,
      cgstAmount,
      sgstAmount,
      roundOff,
      grandTotal,
      appliedRewardCodeId,
      appliedRewardLabel,
      loyaltyPointsUsed,
      clientIdempotencyKey,
      payments,
    } = params;

    return db.$transaction(async (tx) => {
      // Customer first: deactivation takes this lock before updating table sessions.
      if (params.loyalty && customerId) {
        const customers = await tx.$queryRaw<Array<{ isActive: boolean }>>`
          SELECT "isActive" FROM "Customer" WHERE id = ${customerId} FOR UPDATE`;
        if (!customers[0]?.isActive) {
          // A competing request may have closed this exact session before deactivation.
          // Preserve its authorized idempotent replay without reopening the bill.
          if (clientIdempotencyKey) {
            const replay = await tx.tableSession.findFirst({
              where: { id: sessionId, tableId, status: 'CLOSED', clientIdempotencyKey },
              select: { invoiceNumber: true, billToken: true, grandTotal: true },
            });
            if (replay?.invoiceNumber) {
              return { alreadyClosed: true, invoiceNumber: replay.invoiceNumber,
                billToken: replay.billToken, grandTotal: Number(replay.grandTotal || 0) };
            }
          }
          throw new Error('Customer changed. Refresh the bill.');
        }
      }
      // Capture and checkout creation take these same locks before touching order rows.
      await tx.$queryRaw`SELECT id FROM "Table" WHERE id = ${tableId} FOR UPDATE`;
      // Atomic conditional claim prevents concurrent cashier double-clicks from bumping invoiceSeq twice
      const claimed = await tx.tableSession.updateMany({
        where: { id: sessionId, tableId, status: { in: ['ACTIVE', 'BILL_REQUESTED', 'PAYMENT_PENDING'] } },
        data: {
          status: 'CLOSED',
          closedAt: new Date(),
        },
      });

      if (claimed.count === 0) {
        const existing = await tx.tableSession.findUniqueOrThrow({
          where: { id: sessionId },
          select: { status: true, invoiceNumber: true, billToken: true, grandTotal: true },
        });
        if (existing.status !== 'CLOSED' || !existing.invoiceNumber) throw new Error('Session changed. Refresh the bill.');
        return {
          alreadyClosed: true,
          invoiceNumber: existing.invoiceNumber || '',
          billToken: existing.billToken,
          grandTotal: Number(existing.grandTotal || 0),
        };
      }

      if (params.loyalty) {
        const currentSession = await tx.tableSession.findUniqueOrThrow({
          where: { id: sessionId }, select: { customerId: true },
        });
        if (currentSession.customerId !== (customerId ?? null)) {
          throw new Error('Customer changed. Refresh the bill.');
        }
        if ((loyaltyPointsUsed ?? 0) > 0) {
          if (!customerId) throw new Error('Customer changed. Refresh the bill.');
          const configs = await tx.$queryRaw<Array<{ isActive: boolean }>>`
            SELECT "isActive" FROM "LoyaltyConfig" WHERE "restaurantId" = ${restaurantId} FOR SHARE`;
          if (!configs[0]?.isActive) throw new Error('Loyalty configuration changed. Refresh the bill.');
          const wallets = await tx.$queryRaw<Array<{ totalPoints: Prisma.Decimal }>>`
            SELECT "totalPoints" FROM "LoyaltyAccount" WHERE "customerId" = ${customerId} FOR UPDATE`;
          if (!wallets[0] || Number(wallets[0].totalPoints) < Number(loyaltyPointsUsed)) {
            throw new Error('Loyalty balance changed. Refresh the bill.');
          }
        }
      }

      // Lock and verify the exact priced set. A new draft, changed capture or void
      // after the cashier preview must roll back the close before invoice allocation.
      const current = await tx.$queryRaw<Array<{ id: string; updatedAt: Date }>>`
        SELECT id, "updatedAt" FROM "Order"
        WHERE "sessionId" = ${sessionId} AND status <> 'CANCELLED'
        ORDER BY id FOR UPDATE`;
      const expected = new Map(params.expectedOrders.map(o => [o.id, o.updatedAt.getTime()]));
      if (current.length !== expected.size || current.some(o => expected.get(o.id) !== o.updatedAt.getTime())) {
        throw new Error('Order or payment changed. Refresh the bill.');
      }

      const updatedRestaurant = await tx.restaurant.update({
        where: { id: restaurantId },
        data: { invoiceSeq: { increment: 1 } },
      });

      const invoiceNumber = formatInvoiceNumber(updatedRestaurant.invoicePrefix, updatedRestaurant.invoiceSeq);

      const closedSession = await tx.tableSession.update({
        where: { id: sessionId },
        data: {
          invoiceNumber,
          discountAmount,
          serviceCharge,
          cgstAmount,
          sgstAmount,
          roundOff,
          grandTotal,
          ...(appliedRewardCodeId !== undefined ? { appliedRewardCodeId } : {}),
          ...(appliedRewardLabel !== undefined ? { appliedRewardLabel } : {}),
          ...(loyaltyPointsUsed !== undefined ? { loyaltyPointsUsed } : {}),
          ...(clientIdempotencyKey ? { clientIdempotencyKey } : {}),
        },
      });

      await tx.table.update({
        where: { id: tableId },
        data: { status: 'AVAILABLE' },
      });

      const primaryMethod = payments[0]?.method || 'UPI';
      await tx.sessionPayment.upsert({
        where: { sessionId },
        update: {
          totalAmount: grandTotal,
          method: primaryMethod,
          status: 'CONFIRMED',
          confirmedAt: new Date(),
          confirmedBy: staffId,
        },
        create: {
          sessionId,
          totalAmount: grandTotal,
          method: primaryMethod,
          status: 'CONFIRMED',
          confirmedAt: new Date(),
          confirmedBy: staffId,
        },
      });

      if (payments.length > 0) {
        await tx.billPayment.createMany({
          data: payments.map((p) => ({
            sessionId,
            amount: p.amount,
            method: p.method,
            reference: p.reference,
            confirmedBy: staffId,
          })),
        });
      }

      // Count an applied offer in the same transaction as the first successful close.
      // A replay exits above; a missing or foreign offer rolls the settlement back.
      if (params.appliedOfferId) {
        const counted = await tx.offer.updateMany({
          where: { id: params.appliedOfferId, restaurantId },
          data: { ordersApplied: { increment: 1 } },
        });
        if (counted.count !== 1) throw new Error('Offer changed. Refresh the bill.');
      }

      // Complete outstanding-round loyalty in the same transaction as the close;
      // already captured gateway rounds have their own immutable payment snapshots.
      const loyaltyResult = params.loyalty
        ? await completeOrderLoyaltyRewards({
            restaurantId, customerId, grandTotal: params.loyalty.grandTotal,
            items: params.loyalty.items, appliedRewardCodeId,
            pointsUsed: loyaltyPointsUsed, sessionId, tx,
          })
        : { loyaltyToken: null, newlyUnlockedCodes: [] };
      return { alreadyClosed: false, invoiceNumber, billToken: closedSession.billToken, grandTotal, loyaltyResult };
    });
  }

  static async transferTableTransaction(sessionId: string, sourceTableId: string, targetTableId: string) {
    return db.$transaction(async (tx) => {
      const sourceTable = await tx.table.findUnique({ where: { id: sourceTableId } });
      const targetTable = await tx.table.findUnique({ where: { id: targetTableId } });

      if (!sourceTable || !targetTable) {
        throw new Error('Source or target table not found');
      }
      if (targetTable.status !== 'AVAILABLE') {
        throw new Error(`Target Table ${targetTable.number} is not available`);
      }

      await tx.tableSession.update({
        where: { id: sessionId },
        data: { tableId: targetTableId },
      });

      await tx.table.update({
        where: { id: sourceTableId },
        data: { status: 'AVAILABLE' },
      });

      const updatedTarget = await tx.table.update({
        where: { id: targetTableId },
        data: { status: sourceTable.status === 'AVAILABLE' ? 'SEATED' : sourceTable.status },
      });

      return { sourceTable, targetTable: updatedTarget };
    });
  }

  static async mergeTablesTransaction(sourceSessionId: string, targetSessionId: string) {
    if (sourceSessionId === targetSessionId) {
      throw new Error('Source and target sessions must be different');
    }

    return db.$transaction(async (tx) => {
      const [source, target] = await Promise.all([
        tx.tableSession.findUnique({
          where: { id: sourceSessionId },
          include: { table: { include: { floor: { include: { branch: true } } } } },
        }),
        tx.tableSession.findUnique({
          where: { id: targetSessionId },
          include: { table: { include: { floor: { include: { branch: true } } } } },
        }),
      ]);

      if (!source || source.status === 'CLOSED' || !target || target.status === 'CLOSED') {
        throw new Error('Both table sessions must be open to merge');
      }

      if (source.table.floor.branch.restaurantId !== target.table.floor.branch.restaurantId) {
        throw new Error('Forbidden: Cannot merge tables across restaurants');
      }

      await tx.order.updateMany({
        where: { sessionId: sourceSessionId },
        data: { sessionId: targetSessionId },
      });

      await tx.serviceRequest.updateMany({
        where: { sessionId: sourceSessionId },
        data: { sessionId: targetSessionId, tableNumber: target.table.number },
      });

      await tx.tableSession.update({
        where: { id: sourceSessionId },
        data: { status: 'CLOSED', closedAt: new Date() },
      });

      await tx.table.update({
        where: { id: source.tableId },
        data: { status: 'AVAILABLE' },
      });

      return { source, target };
    });
  }

  static async findServiceRequestById(reqId: string) {
    return db.serviceRequest.findUnique({
      where: { id: reqId },
    });
  }

  static async findOrderByBillToken(billToken: string) {
    return db.order.findUnique({
      where: { billToken },
      include: {
        items: true,
        payment: true,
        customer: { select: { id: true, name: true, phone: true } },
      },
    });
  }

  static async findRestaurantWithBranch(restaurantId: string) {
    return db.restaurant.findUnique({
      where: { id: restaurantId },
      include: { branches: { take: 1, orderBy: { createdAt: 'asc' } } },
    });
  }

  static async createServiceRequest(data: {
    restaurantId: string;
    sessionId: string;
    tableNumber: number;
    type: 'CALL_WAITER' | 'WATER' | 'BRING_BILL' | 'CLEAN_TABLE';
    note?: string;
  }) {
    return db.serviceRequest.create({ data });
  }

  static async getPendingServiceRequests(restaurantId: string) {
    return db.serviceRequest.findMany({
      where: {
        restaurantId,
        status: { in: ['PENDING', 'ACKNOWLEDGED'] },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  static async resolveServiceRequest(reqId: string, staffId: string) {
    return db.serviceRequest.update({
      where: { id: reqId },
      data: {
        status: 'RESOLVED',
        resolvedBy: staffId,
        resolvedAt: new Date(),
      },
    });
  }

  static async getDailyZReport(restaurantId: string, startDate: Date, endDate: Date) {
    const [closedSessions, takeawayOrders, allOrders, processedRefunds] = await Promise.all([
      db.tableSession.findMany({
        where: {
          status: 'CLOSED',
          payment: { is: { status: 'CONFIRMED' } },
          closedAt: { gte: startDate, lte: endDate },
          table: { floor: { branch: { restaurantId } } },
        },
        include: {
          billPayments: true,
        },
      }),
      db.order.findMany({
        where: {
          restaurantId,
          type: 'TAKEAWAY',
          status: { not: 'CANCELLED' },
          payment: { is: { status: 'CONFIRMED', confirmedAt: { gte: startDate, lte: endDate } } },
        },
        include: { payment: true },
      }),
      db.order.findMany({
        where: {
          restaurantId,
          createdAt: { gte: startDate, lte: endDate },
        },
      }),
      db.paymentRefund.findMany({
        where: { restaurantId, state: 'PROCESSED', processedAt: { gte: startDate, lte: endDate } },
        select: { amountPaise: true, paymentId: true, order: { select: refundSaleOrderSelect } },
      }),
    ]);

    let cashTotal = 0;
    let upiTotal = 0;
    let cardTotal = 0;
    let discountTotal = 0;
    let serviceChargeTotal = 0;
    let cgstTotal = 0;
    let sgstTotal = 0;
    let dineInRevenue = 0;

    for (const s of closedSessions) {
      dineInRevenue += Number(s.grandTotal);
      discountTotal += Number(s.discountAmount);
      serviceChargeTotal += Number(s.serviceCharge);
      cgstTotal += Number(s.cgstAmount);
      sgstTotal += Number(s.sgstAmount);

      for (const p of s.billPayments) {
        const amt = Number(p.amount);
        if (p.method === 'CASH') cashTotal += amt;
        else if (p.method === 'UPI') upiTotal += amt;
        else if (p.method === 'CARD') cardTotal += amt;
      }
    }

    let takeawayRevenue = 0;
    for (const o of takeawayOrders) {
      const amt = Number(o.totalAmount);
      takeawayRevenue += amt;
      discountTotal += Number(o.discountAmount);
      cgstTotal += Number(o.cgstAmount);
      sgstTotal += Number(o.sgstAmount);

      if (o.payment && o.payment.status === 'CONFIRMED') {
        if (o.payment.method === 'CASH') cashTotal += amt;
        else if (o.payment.method === 'UPI') upiTotal += amt;
        else if (o.payment.method === 'CARD') cardTotal += amt;
      }
    }

    const refundAmount = processedRefunds.reduce((sum, row) => sum + row.amountPaise, 0) / 100;
    const exceptionRefundAmount = processedRefunds.filter(row =>
      !refundHasRecognizedSale(row.paymentId, row.order)
    ).reduce((sum, row) => sum + row.amountPaise, 0) / 100;
    const lateCaptureRefundAmount = processedRefunds.filter(row =>
      refundIsLateCapture(row.paymentId, row.order)
    ).reduce((sum, row) => sum + row.amountPaise, 0) / 100;
    const activeOrdersCount = allOrders.filter((o) => o.status !== 'CANCELLED').length;
    const voidedOrdersCount = allOrders.filter((o) => o.status === 'CANCELLED').length;

    return {
      date: new Date(startDate.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10),
      totalRevenue: Number((dineInRevenue + takeawayRevenue).toFixed(2)), // Gross settled sales
      refundAmount: Number(refundAmount.toFixed(2)),
      exceptionRefundAmount: Number(exceptionRefundAmount.toFixed(2)),
      lateCaptureRefundAmount: Number(lateCaptureRefundAmount.toFixed(2)),
      netRevenue: Number((dineInRevenue + takeawayRevenue - refundAmount).toFixed(2)),
      dineInRevenue: Number(dineInRevenue.toFixed(2)),
      takeawayRevenue: Number(takeawayRevenue.toFixed(2)),
      paymentBreakdown: {
        CASH: Number(cashTotal.toFixed(2)),
        UPI: Number(upiTotal.toFixed(2)),
        CARD: Number(cardTotal.toFixed(2)),
      },
      taxSummary: {
        cgst: Number(cgstTotal.toFixed(2)),
        sgst: Number(sgstTotal.toFixed(2)),
        totalGst: Number((cgstTotal + sgstTotal).toFixed(2)),
        serviceCharge: Number(serviceChargeTotal.toFixed(2)),
        discounts: Number(discountTotal.toFixed(2)),
      },
      counts: {
        closedTables: closedSessions.length,
        totalOrders: activeOrdersCount,
        voidedOrders: voidedOrdersCount,
      },
    };
  }
}
