import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";

export const dynamic = "force-dynamic";

/** List tags with video counts, optionally filtered by site / search. */
export async function GET(req: Request) {
  await requireAdmin();
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") || "").trim();
  const siteId = (url.searchParams.get("siteId") || "").trim() || undefined;
  const page = Math.max(1, Number(url.searchParams.get("page") || 1));
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit") || 50)));
  const missingDesc = url.searchParams.get("missingDesc") === "1";

  const where = {
    ...(siteId ? { siteId } : {}),
    ...(missingDesc ? { OR: [{ description: null }, { description: "" }] } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" as const } },
            { slug: { contains: q, mode: "insensitive" as const } },
          ],
        }
      : {}),
  };

  const [tags, total, sites] = await Promise.all([
    prisma.tag.findMany({
      where,
      orderBy: [{ name: "asc" }],
      skip: (page - 1) * limit,
      take: limit,
      include: {
        _count: { select: { videos: true } },
      },
    }),
    prisma.tag.count({ where }),
    prisma.site.findMany({
      select: { id: true, name: true, slug: true },
    }),
  ]);

  const siteById = new Map(sites.map((s) => [s.id, s]));

  return NextResponse.json({
    tags: tags.map((t) => ({
      id: t.id,
      name: t.name,
      slug: t.slug,
      description: t.description,
      icon: t.icon,
      videoCount: t._count.videos,
      site: siteById.get(t.siteId) ?? { id: t.siteId, name: t.siteId, slug: t.siteId },
    })),
    total,
    page,
    limit,
  });
}

const patchSchema = z.object({
  id: z.string().min(1),
  description: z.string().max(4000).nullable().optional(),
});

/** Update tag SEO hub description. */
export async function PATCH(req: Request) {
  await requireAdmin();
  const body = await req.json().catch(() => null);
  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 });
  }

  const description =
    parsed.data.description === undefined
      ? undefined
      : parsed.data.description?.trim() || null;

  const tag = await prisma.tag.update({
    where: { id: parsed.data.id },
    data: { ...(description !== undefined ? { description } : {}) },
    select: {
      id: true,
      name: true,
      slug: true,
      description: true,
      icon: true,
      siteId: true,
    },
  });

  return NextResponse.json({ tag });
}
