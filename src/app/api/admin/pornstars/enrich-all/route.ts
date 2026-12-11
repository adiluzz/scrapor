import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import { isTpdbConfigured } from "@/lib/theporndb";
import {
  redis,
  PORNSTAR_TPDB_QUEUE_KEY,
  PORNSTAR_TPDB_ENRICH_STATUS_KEY,
} from "@/lib/redis";

export const dynamic = "force-dynamic";

const STALE_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Enqueue every pornstar that still needs TPDB enrichment.
 * Worker processes one at a time with delay (see worker tpdb_busy).
 * Does not start video scrape runs.
 */
export async function POST(req: Request) {
  await requireAdmin();
  if (!isTpdbConfigured()) {
    return NextResponse.json(
      { error: "TPDB_API_KEY not configured" },
      { status: 503 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as { force?: boolean };
  const force = Boolean(body.force);
  const cutoff = new Date(Date.now() - STALE_MS);

  const stars = await prisma.pornstar.findMany({
    where: force
      ? {}
      : {
          OR: [
            { tpdbId: null },
            { tpdbSyncedAt: null },
            { tpdbSyncedAt: { lt: cutoff } },
            { bio: null },
            { bio: "" },
            { s3Image: null },
            { s3Image: "" },
          ],
        },
    select: { id: true },
    orderBy: { name: "asc" },
  });

  const ids = stars.map((s) => s.id);
  if (ids.length === 0) {
    const status = {
      state: "idle",
      enqueued: 0,
      startedAt: new Date().toISOString(),
      message: "Nothing to enrich",
    };
    await redis.set(PORNSTAR_TPDB_ENRICH_STATUS_KEY, JSON.stringify(status), "EX", 86400);
    return NextResponse.json({ enqueued: 0, status });
  }

  const pipeline = redis.pipeline();
  for (const id of ids) {
    pipeline.rpush(PORNSTAR_TPDB_QUEUE_KEY, id);
  }
  const status = {
    state: "queued",
    enqueued: ids.length,
    startedAt: new Date().toISOString(),
    force,
    message: `Queued ${ids.length} pornstars for throttled TPDB enrich`,
  };
  pipeline.set(PORNSTAR_TPDB_ENRICH_STATUS_KEY, JSON.stringify(status), "EX", 86400);
  await pipeline.exec();

  return NextResponse.json({ enqueued: ids.length, status });
}

export async function GET() {
  await requireAdmin();
  let enrichStatus: Record<string, unknown> | null = null;
  let queueLen = 0;
  try {
    const raw = await redis.get(PORNSTAR_TPDB_ENRICH_STATUS_KEY);
    if (raw) enrichStatus = JSON.parse(raw) as Record<string, unknown>;
    queueLen = await redis.llen(PORNSTAR_TPDB_QUEUE_KEY);
  } catch {
    /* ignore */
  }
  return NextResponse.json({ enrichStatus, queueLen, tpdbConfigured: isTpdbConfigured() });
}
