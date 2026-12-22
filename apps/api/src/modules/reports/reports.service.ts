import { BadRequestException, Injectable } from '@nestjs/common';
import { AuthUser } from '../../shared/auth/current-user.decorator';
import { PrismaService } from '../../shared/prisma/prisma.service';

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async getDashboard(user: AuthUser) {
    if (!user.branchId) {
      throw new BadRequestException('User is not assigned to a branch');
    }

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);

    return this.prisma.withTenant(user.organizationId, async (tx) => {
      const [tables, sessionsToday, billsToday, paymentsToday, ordersToday, comandasToday] =
        await Promise.all([
          tx.diningTable.findMany({
            where: { branchId: user.branchId!, isActive: true },
            select: { id: true, occupancyStatus: true },
          }),
          tx.tableSession.findMany({
            where: {
              branchId: user.branchId!,
              openedAt: { gte: startOfDay },
            },
            select: { id: true, guestCount: true },
          }),
          tx.bill.findMany({
            where: {
              branchId: user.branchId!,
              createdAt: { gte: startOfDay },
            },
            select: { totalCents: true, paidCents: true, status: true },
          }),
          tx.payment.findMany({
            where: {
              branchId: user.branchId!,
              paidAt: { gte: startOfDay },
            },
            select: { method: true, amountCents: true },
          }),
          tx.order.findMany({
            where: {
              branchId: user.branchId!,
              submittedAt: { gte: startOfDay },
              status: { notIn: ['REJECTED', 'CANCELED'] },
            },
            include: { items: true },
          }),
          tx.comanda.findMany({
            where: {
              branchId: user.branchId!,
              receivedAt: { gte: startOfDay },
              readyAt: { not: null },
            },
            select: { receivedAt: true, readyAt: true },
          }),
        ]);

      const salesTodayCents = billsToday.reduce((s, b) => s + b.totalCents, 0);
      const collectedTodayCents = paymentsToday.reduce(
        (s, p) => s + p.amountCents,
        0,
      );
      const pendingCollectionCents = billsToday
        .filter((b) => b.status !== 'CLOSED')
        .reduce((s, b) => s + Math.max(0, b.totalCents - b.paidCents), 0);

      const guestsServedToday = sessionsToday.reduce(
        (s, sess) => s + sess.guestCount,
        0,
      );
      const averageTicketCents =
        billsToday.length > 0
          ? Math.round(salesTodayCents / billsToday.length)
          : 0;

      const prepDurationsMin = comandasToday
        .filter((c) => c.readyAt !== null)
        .map(
          (c) => (c.readyAt!.getTime() - c.receivedAt.getTime()) / 1000 / 60,
        );
      const averagePrepMinutes =
        prepDurationsMin.length > 0
          ? Math.round(
              prepDurationsMin.reduce((a, b) => a + b, 0) /
                prepDurationsMin.length,
            )
          : 0;

      const qrOrders = ordersToday.filter((o) => o.source === 'CLIENT_QR').length;
      const qrOrderPercentage =
        ordersToday.length > 0
          ? Math.round((qrOrders / ordersToday.length) * 100)
          : 0;

      const occupiedCount = tables.filter(
        (t) => t.occupancyStatus === 'OCCUPIED',
      ).length;
      const occupancyPercentage =
        tables.length > 0 ? Math.round((occupiedCount / tables.length) * 100) : 0;

      // Payment breakdown by method
      const paymentMap = new Map<string, number>();
      for (const p of paymentsToday) {
        paymentMap.set(p.method, (paymentMap.get(p.method) ?? 0) + p.amountCents);
      }
      const paymentBreakdown = [...paymentMap.entries()].map(
        ([method, amountCents]) => ({ method, amountCents }),
      );

      // Top products
      const productMap = new Map<
        string,
        { name: string; quantity: number; revenueCents: number }
      >();
      for (const ord of ordersToday) {
        for (const item of ord.items) {
          if (item.status === 'CANCELED') continue;
          const prev = productMap.get(item.productNameSnapshot) ?? {
            name: item.productNameSnapshot,
            quantity: 0,
            revenueCents: 0,
          };
          prev.quantity += item.quantity;
          prev.revenueCents += item.unitPriceCents * item.quantity;
          productMap.set(item.productNameSnapshot, prev);
        }
      }
      const topProducts = [...productMap.values()]
        .sort((a, b) => b.revenueCents - a.revenueCents)
        .slice(0, 8);

      return {
        salesTodayCents,
        collectedTodayCents,
        pendingCollectionCents,
        guestsServedToday,
        averageTicketCents,
        averagePrepMinutes,
        qrOrderPercentage,
        occupancyPercentage,
        paymentBreakdown,
        topProducts,
      };
    });
  }
}
