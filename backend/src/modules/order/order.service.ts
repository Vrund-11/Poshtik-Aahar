import { hasStaffPermission } from '@foodmart/shared';
import { OrderRepository } from './order.repository';
import { publish } from '../../lib/sse';
import { computeGstTotals } from '../../lib/invoice';
import { resolveServerItemPricing } from '../../lib/pricing';
import { sendPushToRestaurantStaff } from '../../lib/push';

function sanitizeOrder(order: any) {
  return {
    ...order,
    // Replay lookups include minimal session metadata only for authorization.
    ...(order.session && Object.keys(order.session).length === 1 && 'tableId' in order.session ? { session: undefined } : {}),
    subtotal: Number(order.subtotal),
    taxAmount: Number(order.taxAmount),
    cgstAmount: Number(order.cgstAmount ?? 0),
    sgstAmount: Number(order.sgstAmount ?? 0),
    totalAmount: Number(order.totalAmount),
    items: (order.items || []).map((item: any) => ({
      ...item,
      unitPrice: Number(item.unitPrice),
      totalPrice: Number(item.totalPrice),
      selectedModifiers:
        typeof item.selectedModifiers === 'string'
          ? JSON.parse(item.selectedModifiers)
          : item.selectedModifiers,
    })),
  };
}

export class OrderService {
  static async verifyStaffMember(userId: string, restaurantId: string): Promise<boolean> {
    const staff = await OrderRepository.findStaff(userId);
    return !!staff && staff.restaurantId === restaurantId && staff.isActive;
  }

  static async placeOrder(
    auth: { userId?: string; guestToken?: string },
    data: {
      sessionId: string;
      items: any[];
      notes?: string;
      guestName?: string;
      guestPhone?: string;
      clientIdempotencyKey?: string;
    }
  ) {
    const { sessionId, items, notes, guestName, guestPhone, clientIdempotencyKey } = data;

    const session = await OrderRepository.findSessionWithTable(sessionId);
    if (!session) throw new Error('Forbidden: Invalid table session credentials');

    const authorizedByCustomer = Boolean(auth.userId && session.customerId && session.customerId === auth.userId);
    const authorizedByGuest = Boolean(auth.guestToken && session.guestToken === auth.guestToken);

    if (!authorizedByCustomer && !authorizedByGuest) {
      throw new Error('Forbidden: Invalid table session credentials');
    }

    const restaurantId = session.table.floor.branch.restaurantId;
    // Authorize before replaying any existing order. A key is not an access token.
    if (clientIdempotencyKey) {
      const existing = await OrderRepository.findOrderByIdempotencyKey(clientIdempotencyKey);
      if (existing) {
        if (existing.restaurantId !== restaurantId || existing.sessionId !== sessionId || existing.source !== 'QR_GUEST') {
          throw new Error('Forbidden: Order retry key belongs to a different order context');
        }
        return sanitizeOrder(existing);
      }
    }
    if (!['ACTIVE', 'BILL_REQUESTED'].includes(session.status)) {
      throw new Error('Table session is not active or has not been verified yet');
    }
    if (session.table.floor.branch.restaurant?.qrOrderingPaused) {
      throw new Error('QR ordering is temporarily paused by staff. Please call a waiter.');
    }

    // Guest contact details do not prove ownership of a customer account.
    // Keep existing session ownership unchanged and link an order only when the
    // authenticated customer owns the session.
    const customerId: string | null = authorizedByCustomer ? auth.userId! : null;

    const menuItemIds = items.map((i) => i.menuItemId);
    const dbMenuItems = await OrderRepository.findMenuItemsForRestaurant(menuItemIds, restaurantId);

    if (dbMenuItems.length !== new Set(menuItemIds).size) {
      throw new Error('One or more menu items are invalid or currently unavailable');
    }

    const menuItemsMap = new Map(dbMenuItems.map((item) => [item.id, item]));

    let subtotal = 0;
    const orderItemsData = items.map((item) => {
      const dbItem = menuItemsMap.get(item.menuItemId)!;
      const { unitPrice, normalizedModifiers } = resolveServerItemPricing(dbItem, item.selectedModifiers);
      const totalPrice = Number((unitPrice * item.quantity).toFixed(2));
      subtotal += totalPrice;

      return {
        menuItemId: item.menuItemId,
        name: dbItem.name,
        quantity: item.quantity,
        unitPrice,
        totalPrice,
        notes: item.notes,
        selectedModifiers: JSON.stringify(normalizedModifiers),
      };
    });

    const taxConfig = await OrderRepository.findTaxConfig(restaurantId);
    const { cgstAmount, sgstAmount, taxAmount, grandTotal: totalAmount } = computeGstTotals(
      subtotal,
      taxConfig
    );


    const order = await OrderRepository.createOrderTransaction(
      {
        sessionId,
        customerId,
        restaurantId,
        type: 'DINE_IN',
        source: 'QR_GUEST',
        status: 'RECEIVED',
        roundNumber: 1, // Allocated inside the session-locked transaction.
        clientIdempotencyKey,
        subtotal,
        orderedByName: (data as any).orderedByName || guestName || session.guestName || 'Guest',
        taxAmount,
        cgstAmount,
        sgstAmount,
        totalAmount,
        notes,
      },
      orderItemsData,
      session.tableId,
      null,
      guestPhone ? { guestName, guestPhone: guestPhone.replace(/\D/g, '').slice(-10) } : undefined,
      dbMenuItems.map(item => ({ id: item.id, name: item.name, price: item.price.toString(), modifiers: JSON.stringify(item.modifiers) })),
      JSON.stringify(taxConfig)
    );

    const sanitizedOrder = sanitizeOrder(order);

    publish(`table:${sessionId}`, 'ORDER_RECEIVED', sanitizedOrder);
    publish(`restaurant:${restaurantId}`, 'NEW_ORDER', {
      orderId: order.id,
      roundNumber: order.roundNumber,
      source: 'QR_GUEST',
      guestName: guestName || session.guestName || 'Guest',
      tableNumber: session.table.number,
      floorName: session.table.floor.name,
      totalAmount: sanitizedOrder.totalAmount,
      items: sanitizedOrder.items,
    });

    sendPushToRestaurantStaff(restaurantId, {
      title: `New Order · Table ${session.table.number}`,
      body: `Round ${order.roundNumber} · ₹${sanitizedOrder.totalAmount}`,
      url: '/kitchen',
    }).catch(() => {});

    return sanitizedOrder;
  }

  static async placeCounterOrder(
    staffUserId: string,
    data: {
      restaurantId: string;
      orderType: 'DINE_IN' | 'TAKEAWAY';
      tableId?: string;
      customerName?: string;
      customerPhone?: string;
      items: any[];
      notes?: string;
      paymentMethod?: 'CASH' | 'UPI' | 'CARD';
      markPaid?: boolean;
      clientIdempotencyKey?: string;
    }
  ) {
    const staff = await OrderRepository.findStaff(staffUserId);
    if (
      !staff ||
      staff.restaurantId !== data.restaurantId ||
      !staff.isActive ||
      !hasStaffPermission(
        staff.role,
        'POS',
        staff.restaurant?.rolePermissions,
        staff.permissionsOverride
      )
    ) {
      throw new Error('Forbidden: Staff member lacks POS permission for this restaurant');
    }

    if (data.clientIdempotencyKey) {
      const existing = await OrderRepository.findOrderByIdempotencyKey(data.clientIdempotencyKey);
      if (existing) {
        const expectedSource = data.orderType === 'DINE_IN' ? 'COUNTER_POS' : 'TAKEAWAY_COUNTER';
        if (existing.restaurantId !== data.restaurantId || existing.type !== data.orderType || existing.source !== expectedSource ||
            (data.orderType === 'DINE_IN' && existing.session?.tableId !== data.tableId)) {
          throw new Error('Forbidden: Order retry key belongs to a different order context');
        }
        return sanitizeOrder(existing);
      }
    }

    const menuItemIds = data.items.map((i) => i.menuItemId);
    const dbMenuItems = await OrderRepository.findMenuItemsForRestaurant(menuItemIds, data.restaurantId);
    if (dbMenuItems.length !== new Set(menuItemIds).size) {
      throw new Error('One or more menu items are invalid or currently unavailable');
    }

    const menuItemsMap = new Map(dbMenuItems.map((item) => [item.id, item]));
    let subtotal = 0;
    const orderItemsData = data.items.map((item) => {
      const dbItem = menuItemsMap.get(item.menuItemId)!;
      const { unitPrice, normalizedModifiers } = resolveServerItemPricing(dbItem, item.selectedModifiers);
      const totalPrice = Number((unitPrice * item.quantity).toFixed(2));
      subtotal += totalPrice;

      return {
        menuItemId: item.menuItemId,
        name: dbItem.name,
        quantity: item.quantity,
        unitPrice,
        totalPrice,
        notes: item.notes,
        selectedModifiers: JSON.stringify(normalizedModifiers),
      };
    });

    const taxConfig = await OrderRepository.findTaxConfig(data.restaurantId);
    const { cgstAmount, sgstAmount, taxAmount, grandTotal: totalAmount } = computeGstTotals(
      subtotal,
      taxConfig
    );

    const menuSnapshot = dbMenuItems.map(item => ({ id: item.id, name: item.name, price: item.price.toString(), modifiers: JSON.stringify(item.modifiers) }));
    // Staff-entered contact information does not authenticate a customer account.
    const guestPhone = data.customerPhone?.replace(/\D/g, '').slice(-10);

    if (data.orderType === 'DINE_IN') {
      if (!data.tableId) {
        throw new Error('tableId is required for Counter Dine-In orders');
      }

      const table = await OrderRepository.findTableWithRestaurant(data.tableId);
      if (!table || table.floor.branch.restaurantId !== data.restaurantId) {
        throw new Error('Table not found in this restaurant');
      }

      const activeSession = await OrderRepository.findActiveSessionByTable(table.id);
      if (activeSession) {
        const order = await OrderRepository.createOrderTransaction(
          {
            sessionId: activeSession.id,
            customerId: null, // The locked session supplies any authenticated association.
            restaurantId: data.restaurantId,
            type: 'DINE_IN',
            source: 'COUNTER_POS',
            status: 'RECEIVED',
            roundNumber: 1, // Allocated inside the session-locked transaction.
            clientIdempotencyKey: data.clientIdempotencyKey,
            subtotal,
            taxAmount,
            cgstAmount,
            sgstAmount,
            totalAmount,
            notes: data.notes,
          },
          orderItemsData,
          table.id,
          null,
          guestPhone ? { guestName: data.customerName, guestPhone } : undefined,
          menuSnapshot,
          JSON.stringify(taxConfig)
        );

        const sanitizedOrder = sanitizeOrder(order);
        publish(`table:${activeSession.id}`, 'ORDER_RECEIVED', sanitizedOrder);
        publish(`restaurant:${data.restaurantId}`, 'NEW_ORDER', {
          orderId: order.id,
          roundNumber: order.roundNumber,
          source: 'COUNTER_POS',
          tableNumber: table.number,
          floorName: table.floor.name,
          totalAmount: sanitizedOrder.totalAmount,
          items: sanitizedOrder.items,
        });

        return sanitizedOrder;
      }

      const { session, order } = await OrderRepository.createCounterDineInWithNewSession({
        tableId: table.id,
        restaurantId: data.restaurantId,
        customerId: null,
        guestName: data.customerName || 'Walk-In Guest',
        guestPhone: guestPhone || null,
        clientIdempotencyKey: data.clientIdempotencyKey,
        subtotal,
        taxAmount,
        cgstAmount,
        sgstAmount,
        totalAmount,
        notes: data.notes,
        itemsData: orderItemsData,
        menuSnapshot,
        taxSnapshot: JSON.stringify(taxConfig),
      });

      const sanitizedOrder = sanitizeOrder(order);
      publish(`restaurant:${data.restaurantId}`, 'TABLE_SEATED', {
        tableId: table.id,
        tableNumber: table.number,
        floorName: table.floor.name,
        sessionId: session.id,
      });
      publish(`restaurant:${data.restaurantId}`, 'NEW_ORDER', {
        orderId: order.id,
        roundNumber: 1,
        source: 'COUNTER_POS',
        tableNumber: table.number,
        floorName: table.floor.name,
        totalAmount: sanitizedOrder.totalAmount,
        items: sanitizedOrder.items,
      });

        return sanitizedOrder;
    }

    // TAKEAWAY / PARCEL ORDER
    const todayTakeawayCount = await OrderRepository.countTodayTakeawayOrders(data.restaurantId);
    const tokenNumber = `T-${String(todayTakeawayCount + 1).padStart(2, '0')}`;

    const order = await OrderRepository.createOrderTransaction(
      {
        sessionId: null,
        customerId: null,
        orderedByName: data.customerName,
        restaurantId: data.restaurantId,
        type: 'TAKEAWAY',
        source: 'TAKEAWAY_COUNTER',
        status: 'RECEIVED',
        roundNumber: 1,
        clientIdempotencyKey: data.clientIdempotencyKey,
        subtotal,
        taxAmount,
        cgstAmount,
        sgstAmount,
        totalAmount,
        tokenNumber,
        notes: data.notes,
      },
      orderItemsData,
      null,
      data.markPaid && data.paymentMethod
        ? { method: data.paymentMethod, confirmedBy: staff.id }
        : null,
      guestPhone ? { guestName: data.customerName, guestPhone } : undefined,
      menuSnapshot,
      JSON.stringify(taxConfig)
    );

    const sanitizedOrder = sanitizeOrder(order);
    publish(`restaurant:${data.restaurantId}`, 'NEW_TAKEAWAY', {
      orderId: order.id,
      tokenNumber,
      source: 'TAKEAWAY_COUNTER',
      totalAmount: sanitizedOrder.totalAmount,
      items: sanitizedOrder.items,
    });
    publish(`restaurant:${data.restaurantId}`, 'NEW_ORDER', {
      orderId: order.id,
      tokenNumber,
      source: 'TAKEAWAY_COUNTER',
      totalAmount: sanitizedOrder.totalAmount,
      items: sanitizedOrder.items,
    });

    sendPushToRestaurantStaff(data.restaurantId, {
      title: `New Counter Takeaway · ${tokenNumber}`,
      body: `₹${sanitizedOrder.totalAmount}`,
      url: '/kitchen',
    }).catch(() => {});

    return sanitizedOrder;
  }

  static async voidOrder(userId: string, role: string, orderId: string, reason: string) {
    const order = await OrderRepository.findOrderWithSession(orderId);
    if (!order) {
      throw new Error('Order not found');
    }

    const staff = await OrderRepository.findStaff(userId);
    const allowed =
      role === 'ADMIN' ||
      (staff &&
        staff.restaurantId === order.restaurantId &&
        staff.isActive &&
        hasStaffPermission(
          staff.role,
          'VOID_KOT',
          staff.restaurant?.rolePermissions,
          staff.permissionsOverride
        ));

    if (!allowed) {
      throw new Error('Forbidden: Staff member lacks VOID_KOT permission');
    }

    const voided = await OrderRepository.voidOrder(orderId, reason, userId);
    const sanitized = sanitizeOrder(voided);

    if (order.sessionId) {
      publish(`table:${order.sessionId}`, 'ORDER_VOIDED', {
        orderId: order.id,
        reason,
      });
    }
    publish(`restaurant:${order.restaurantId}`, 'ORDER_VOIDED', {
      orderId: order.id,
      tableNumber: order.session?.table?.number || null,
      tokenNumber: order.tokenNumber || null,
      reason,
    });

    return sanitized;
  }

  static async updateOrderStatus(userId: string, role: string, id: string, status: any) {
    const order = await OrderRepository.findOrderWithSession(id);
    if (!order) {
      throw new Error('Order not found');
    }

    const isStaff = await OrderService.verifyStaffMember(userId, order.restaurantId);
    if (!isStaff && role !== 'ADMIN') {
      throw new Error('Forbidden: Insufficient privileges');
    }

    let newTableStatus: 'PREPARING' | 'READY' | 'SERVED' | null = null;
    if (order.session) {
      if (status === 'PREPARING') {
        newTableStatus = 'PREPARING';
      } else if (status === 'READY') {
        newTableStatus = 'READY';
      } else if (status === 'SERVED') {
        newTableStatus = 'SERVED';
      }
    }

    const updatedOrder = await OrderRepository.updateOrderStatusAndTable(
      id,
      status,
      order.session ? order.session.tableId : null,
      newTableStatus
    );

    const sanitizedOrder = sanitizeOrder(updatedOrder);

    if (order.sessionId) {
      publish(`table:${order.sessionId}`, 'ORDER_STATUS_CHANGED', sanitizedOrder);
      publish(`table:${order.sessionId}`, 'ORDER_STATUS_UPDATED', {
        orderId: order.id,
        status: order.status,
        ...sanitizedOrder,
      });
    } else if (order.type === 'TAKEAWAY') {
      publish(`takeaway:${order.id}`, 'ORDER_STATUS_UPDATED', sanitizedOrder);
      if (status === 'PREPARING') {
        publish(`takeaway:${order.id}`, 'ORDER_CONFIRMED', sanitizedOrder);
      } else if (status === 'READY') {
        publish(`takeaway:${order.id}`, 'ORDER_READY', sanitizedOrder);
      } else if (status === 'DELIVERED') {
        publish(`takeaway:${order.id}`, 'ORDER_COMPLETE', sanitizedOrder);
      } else if (status === 'CANCELLED') {
        publish(`takeaway:${order.id}`, 'ORDER_CANCELLED', sanitizedOrder);
      }
    }
    publish(`restaurant:${order.restaurantId}`, 'ORDER_STATUS_UPDATED', sanitizedOrder);

    return sanitizedOrder;
  }

  static async getRestaurantActiveOrders(userId: string, role: string, restaurantId: string) {
    const isStaff = await OrderService.verifyStaffMember(userId, restaurantId);
    if (!isStaff && role !== 'ADMIN') {
      throw new Error('Forbidden: Insufficient privileges');
    }

    const activeOrders = await OrderRepository.getActiveRestaurantOrders(restaurantId);
    return activeOrders.map(sanitizeOrder);
  }

  static async getCustomerOrderHistory(userId: string, page: number, limit: number) {
    const skip = (page - 1) * limit;

    const [orders, total] = await Promise.all([
      OrderRepository.getCustomerHistory(userId, skip, limit),
      OrderRepository.countCustomerOrders(userId),
    ]);

    return {
      orders: orders.map(sanitizeOrder),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  static async getOrderDetails(
    auth: { userId?: string; role?: string; guestToken?: string },
    id: string
  ) {
    const order = await OrderRepository.findOrderWithItems(id);
    if (!order) {
      throw new Error('Order not found');
    }

    const isStaff = auth.userId
      ? await OrderService.verifyStaffMember(auth.userId, order.restaurantId)
      : false;
    const isCustomer = Boolean(auth.userId && order.customerId === auth.userId);
    const isGuest = Boolean(
      auth.guestToken && order.session?.guestToken && order.session.guestToken === auth.guestToken
    );

    if (!isCustomer && !isGuest && !isStaff && auth.role !== 'ADMIN') {
      throw new Error('Forbidden: Unauthorized access to order details');
    }

    return sanitizeOrder(order);
  }

  static async getOrderUpsellPrompts(
    auth: { userId?: string; guestToken?: string },
    id: string
  ) {
    const order = await OrderRepository.findOrderOnly(id);
    if (!order) {
      throw new Error('Order not found');
    }

    const isCustomer = Boolean(!order.customerId || (auth.userId && order.customerId === auth.userId));
    const isGuest = Boolean(
      auth.guestToken && order.session?.guestToken && order.session.guestToken === auth.guestToken
    );
    if (!isCustomer && !isGuest) {
      throw new Error('Forbidden');
    }

    const configs = await OrderRepository.findActiveUpsellConfigs(order.restaurantId);
    if (configs.length === 0) {
      return { prompts: [] };
    }

    const menuItemIds = configs.filter((c) => c.menuItemId).map((c) => c.menuItemId as string);
    let suggestedItems: any[] = [];
    if (menuItemIds.length > 0) {
      const items = await OrderRepository.findMenuItemsByIds(menuItemIds);
      suggestedItems = items.map((item) => ({
        ...item,
        price: Number(item.price),
      }));
    }

    const prompts = configs.map((config) => ({
      id: config.id,
      triggerPhase: config.triggerPhase,
      promptText: config.promptText,
      suggestedItem: suggestedItems.find((i) => i.id === config.menuItemId) || null,
    }));

    return { prompts };
  }
}
