import { NextResponse } from 'next/server';
import { requireAuthenticatedUser } from '@/lib/ownership';
import prisma from '@/lib/prisma';
import { parseCostBasisMethod, type AggregationTransaction } from '@/lib/portfolio-aggregation';
import { previewCostBasis } from '@/lib/cost-basis-preview';

export async function GET(request: Request) {
  try {
    const user = await requireAuthenticatedUser();
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    const id = new URL(request.url).searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Portfolio ID required' }, { status: 400 });

    const portfolio = await prisma.portfolio.findFirst({
      where: { id, userId: user.id },
      select: {
        preferences: true,
        transactions: {
          orderBy: [{ date: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }],
          select: {
            portfolioId: true, type: true, date: true, quantity: true, price: true, fee: true, currency: true,
            asset: { select: { ticker: true, name: true, currency: true, lastPrice: true } },
          },
        },
      },
    });
    if (!portfolio) return NextResponse.json({ error: 'Portfolio not found' }, { status: 404 });
    return NextResponse.json({
      id, method: parseCostBasisMethod(portfolio.preferences),
      rows: previewCostBasis(portfolio.transactions as AggregationTransaction[]),
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    return NextResponse.json({ error: 'Preview unavailable' }, { status: 500 });
  }
}
