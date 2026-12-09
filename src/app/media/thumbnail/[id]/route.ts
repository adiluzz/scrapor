import { NextResponse } from "next/server";
import { existsSync, createReadStream, statSync } from "fs";
import { join } from "path";
import { prisma } from "@/lib/db";
import { getSiteIdForAuth } from "@/lib/site";
import { isS3Configured } from "@/lib/storage";
import { mintAssetUrl } from "@/lib/cdn";
import { guardApiRoute } from "@/lib/admin-guard";
import { publicOnSite } from "@/lib/publication";

export const dynamic = "force-dynamic";

function cdnRedirect(url: string): NextResponse {
  const res = NextResponse.redirect(url, 302);
  res.headers.set("Cache-Control", "no-store");
  return res;
}

const DOWNLOADS_DIR = join(process.cwd(), "downloads");
const EXTENSIONS = ["thumbnail.jpg", "thumbnail.jpeg", "thumbnail.png", "thumbnail.webp"];

/**
 * Stable thumbnail URL for sitemaps and Open Graph.
 * Production redirects to a signed CloudFront image. This process does not
 * stream image bytes. Local dev still reads downloads/ when S3 is off.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await guardApiRoute(request, "GET");
  if (auth instanceof NextResponse) return auth;

  const { id } = await params;
  if (!id || id.includes("..") || id.includes("/")) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const siteId = await getSiteIdForAuth(auth);
  const video = await prisma.video.findFirst({
    where: {
      id,
      isDeleted: false,
      status: "READY",
      sites: publicOnSite(siteId),
    },
    select: { id: true, siteId: true, s3ThumbKey: true },
  });
  if (!video) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (isS3Configured()) {
    if (!video.s3ThumbKey) {
      return NextResponse.json({ error: "Thumbnail missing" }, { status: 404 });
    }
    return cdnRedirect(
      mintAssetUrl({ videoId: video.id, siteId: video.siteId, file: "thumbnail.jpg" })
    );
  }

  let found: string | null = null;
  let mimeType = "image/jpeg";
  for (const name of EXTENSIONS) {
    const candidate = join(DOWNLOADS_DIR, id, name);
    if (existsSync(candidate)) {
      found = candidate;
      mimeType = name.endsWith(".png") ? "image/png" : name.endsWith(".webp") ? "image/webp" : "image/jpeg";
      break;
    }
  }

  if (!found) {
    return NextResponse.json({ error: "Thumbnail image not found" }, { status: 404 });
  }

  const stat = statSync(found);
  return new NextResponse(createReadStream(found) as unknown as ReadableStream, {
    headers: {
      "Content-Length": String(stat.size),
      "Content-Type": mimeType,
      "Cache-Control": "public, max-age=86400",
    },
  });
}
