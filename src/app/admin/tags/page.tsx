import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/session";
import AdminTags from "@/components/admin/AdminTags";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

export default async function AdminTagsPage() {
  await requireAdmin();

  const [tags, total, sites] = await Promise.all([
    prisma.tag.findMany({
      orderBy: [{ name: "asc" }],
      take: PAGE_SIZE,
      include: {
        _count: { select: { videos: true } },
      },
    }),
    prisma.tag.count(),
    prisma.site.findMany({
      where: { kind: "TUBE" },
      select: { id: true, name: true, slug: true },
      orderBy: { name: "asc" },
    }),
  ]);

  const siteById = new Map(sites.map((s) => [s.id, s]));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white sm:text-2xl">
          Tags <span className="text-base font-normal text-zinc-500">({total})</span>
        </h1>
        <p className="mt-1 max-w-2xl text-sm text-zinc-400">
          Write short SEO hub descriptions for high-traffic tags. They appear on public{" "}
          <code className="text-zinc-500">/tags/…</code> pages. Descriptions are manual — not
          auto-generated.
        </p>
      </div>
      <AdminTags
        initialTags={tags.map((t) => ({
          id: t.id,
          name: t.name,
          slug: t.slug,
          description: t.description,
          icon: t.icon,
          videoCount: t._count.videos,
          site: siteById.get(t.siteId) ?? {
            id: t.siteId,
            name: t.siteId,
            slug: t.siteId,
          },
        }))}
        initialTotal={total}
        sites={sites}
        pageSize={PAGE_SIZE}
      />
    </div>
  );
}
