import { NextRequest, NextResponse } from 'next/server';
import { getUser } from '@/lib/supabase-server';

import { createServerProfiler } from '@/lib/perf';
import prisma from '@/lib/prisma';
import { parseCostBasisMethod } from '@/lib/portfolio-aggregation';

// GET /api/portfolio — 返回用户所有 portfolios
export async function GET() {
  const perf = createServerProfiler('api/portfolio.GET');
  try {
    const user = await perf.time('getUser', () => getUser());
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const portfolios = await perf.time('portfolio.findMany', () => prisma.portfolio.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
    }));

    perf.flush(`user=${user.id} rows=${portfolios.length}`);
    return NextResponse.json({ portfolios });
  } catch (error) {
    console.error('Failed to fetch portfolios:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// POST /api/portfolio — 创建新 portfolio
export async function POST(request: NextRequest) {
  const perf = createServerProfiler('api/portfolio.POST');
  try {
    const user = await perf.time('getUser', () => getUser());
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const { name, currency } = await request.json();
    if (!name?.trim()) return NextResponse.json({ error: 'Name is required' }, { status: 400 });

    const portfolio = await perf.time('portfolio.create', () => prisma.portfolio.create({
      data: { userId: user.id, name: name.trim(), currency: currency ?? 'USD' },
    }));

    perf.flush(`user=${user.id} portfolio=${portfolio.id}`);
    return NextResponse.json({ portfolio }, { status: 201 });
  } catch (error) {
    console.error('Failed to create portfolio:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// PATCH /api/portfolio?id=xxx — 更新指定 portfolio
export async function PATCH(request: NextRequest) {
  const perf = createServerProfiler('api/portfolio.PATCH');
  try {
    const user = await perf.time('getUser', () => getUser());
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const id = request.nextUrl.searchParams.get('id');
    const body = await request.json();
    const { name, currency, costBasisMethod, appearanceOnly } = body;
    let { preferences } = body;
    const basisChange = costBasisMethod !== undefined;
    if (basisChange && (!id || !['FIFO', 'AVCO'].includes(costBasisMethod)
      || !['FIFO', 'AVCO'].includes(body.expectedMethod)
      || preferences !== undefined || name !== undefined || currency !== undefined || appearanceOnly)) {
      return NextResponse.json({ error: 'Invalid cost basis change' }, { status: 400 });
    }

    // 如果没有传 id，fallback 到旧行为（取第一个）
    const existing = id
      ? await perf.time('portfolio.findUnique', () => prisma.portfolio.findUnique({ where: { id } }))
      : await perf.time('portfolio.findFirst', () => prisma.portfolio.findFirst({
          where: { userId: user.id },
          orderBy: { createdAt: 'asc' },
        }));

    if (!existing || existing.userId !== user.id) {
      return NextResponse.json({ error: 'Portfolio not found' }, { status: 404 });
    }

    // Preserve legacy PATCH semantics for existing clients. New UI writes change
    // only the requested fields; a tab's cached preferences are not authoritative.
    if (basisChange || appearanceOnly === true) {
      if (basisChange && parseCostBasisMethod(existing.preferences) !== body.expectedMethod) {
        return NextResponse.json({ error: 'Cost basis changed. Refresh preview.' }, { status: 409 });
      }
      let stored;
      try {
        stored = existing.preferences ? JSON.parse(existing.preferences) : {};
      } catch {
        return NextResponse.json({ error: 'Invalid saved preferences' }, { status: 409 });
      }
      if (!stored || typeof stored !== 'object' || Array.isArray(stored)) {
        return NextResponse.json({ error: 'Invalid saved preferences' }, { status: 409 });
      }
      if (basisChange) {
        preferences = { ...stored, costBasisMethod };
      } else {
        const { theme, chartType, colorScheme } = preferences ?? {};
        preferences = {
          ...stored,
          ...(theme !== undefined && { theme }),
          ...(chartType !== undefined && { chartType }),
          ...(colorScheme !== undefined && { colorScheme }),
        };
      }
    }

    const updatedPortfolio = await perf.time('portfolio.update', () => prisma.portfolio.update({
      where: {
        id: existing.id,
        ...((basisChange || appearanceOnly === true) && { userId: user.id, preferences: existing.preferences }),
      },
      data: {
        ...(name !== undefined && { name }),
        ...(currency !== undefined && { currency }),
        ...(preferences !== undefined && { preferences: JSON.stringify(preferences) }),
        settingsUpdatedAt: new Date(),
      },
    }));

    perf.flush(`user=${user.id} portfolio=${updatedPortfolio.id}`);
    return NextResponse.json({ portfolio: updatedPortfolio });
  } catch (error) {
    if ((error as { code?: string })?.code === 'P2025') {
      return NextResponse.json({ error: 'Portfolio changed. Refresh preview.' }, { status: 409 });
    }
    console.error('Failed to update portfolio:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}

// DELETE /api/portfolio?id=xxx — 删除指定 portfolio（至少保留一个）
export async function DELETE(request: NextRequest) {
  const perf = createServerProfiler('api/portfolio.DELETE');
  try {
    const user = await perf.time('getUser', () => getUser());
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

    const id = request.nextUrl.searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });

    const existing = await perf.time('portfolio.findUnique', () => prisma.portfolio.findUnique({ where: { id } }));
    if (!existing || existing.userId !== user.id) {
      return NextResponse.json({ error: 'Portfolio not found' }, { status: 404 });
    }

    const count = await perf.time('portfolio.count', () => prisma.portfolio.count({ where: { userId: user.id } }));
    if (count <= 1) {
      return NextResponse.json({ error: 'Cannot delete the last portfolio' }, { status: 400 });
    }

    await perf.time('portfolio.delete', () => prisma.portfolio.delete({ where: { id } }));
    perf.flush(`user=${user.id} portfolio=${id}`);
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Failed to delete portfolio:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
