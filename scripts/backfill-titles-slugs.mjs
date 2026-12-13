#!/usr/bin/env node
/**
 * SEO backfill: strip competitor tube names/URLs from video titles and
 * regenerate slugs. Mirrors worker/seo_text.clean_title + worker slugify.
 *
 * WARNING: slug changes break old /videos/{old-slug} URLs (no redirect table).
 * /watch/{id} still resolves to the new slug.
 *
 * Usage:
 *   node scripts/backfill-titles-slugs.mjs           # dry run
 *   node scripts/backfill-titles-slugs.mjs --apply   # write changes
 */

import { randomBytes } from "node:crypto";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const APPLY = process.argv.includes("--apply");

const SOURCE_PATTERNS = [
  "(?:en\\.)?paradisehill\\.cc",
  "paradise\\s*hill",
  "pornone(?:[\\s.]*com)?",
  "eporner(?:[\\s.]*com)?",
  "xhamster(?:[\\s.]*(?:com|desi))?",
  "xnxx(?:[\\s.]*com)?",
  "abxxx(?:[\\s.]*com)?",
  "xozilla(?:[\\s.]*(?:xxx|com))?",
  "pisshamster(?:[\\s.]*com)?",
  "redtube(?:[\\s.]*com)?",
  "spankbang(?:[\\s.]*com)?",
  "youporn(?:[\\s.]*com)?",
  "hqporner(?:[\\s.]*com)?",
  "pornhub(?:[\\s.]*com)?",
  "xvideos(?:red)?(?:[\\s.]*com)?",
  "tube8(?:[\\s.]*com)?",
];
const SOURCES = SOURCE_PATTERNS.join("|");
const SOURCE_RE = new RegExp(`(?:${SOURCES})`, "gi");
const URL_RE = /https?:\/\/\S+|www\.\S+/gi;
const DIRTY_TEST = new RegExp(`(?:${SOURCES})|https?:\\/\\/|www\\.`, "i");

function cleanTitle(text) {
  if (!text) return "video";
  let out = String(text);
  out = out.replace(URL_RE, " ").replace(SOURCE_RE, " ");
  out = out.replace(/\b(?:on|at|from|via)\s*(?=[.,!?]|$)/gi, "");
  out = out.replace(/\s+([.,!?;:])/g, "$1");
  out = out.replace(/([.,!?;:])\1+/g, "$1");
  out = out.replace(/\[\s*\]|\(\s*\)/g, " ");
  out = out.replace(/\s{2,}/g, " ").replace(/^[\s\-–—,;:|]+|[\s\-–—,;:|]+$/g, "").trim();
  return out || "video";
}

function slugify(input) {
  return (input || "")
    .toString()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "video";
}

async function uniqueSlug(siteId, title, excludeVideoId) {
  const base = slugify(title);
  let slug = base;
  const clash = await prisma.video.findFirst({
    where: {
      siteId,
      slug,
      ...(excludeVideoId ? { id: { not: excludeVideoId } } : {}),
    },
    select: { id: true },
  });
  if (clash) {
    slug = `${base}-${randomBytes(3).toString("hex")}`;
  }
  return slug;
}

async function main() {
  const videos = await prisma.video.findMany({
    where: { isDeleted: false },
    select: { id: true, siteId: true, title: true, slug: true },
  });

  let updated = 0;
  let samples = 0;
  for (const v of videos) {
    const titleDirty = DIRTY_TEST.test(v.title);
    const slugDirty = DIRTY_TEST.test(v.slug.replace(/-/g, " "));
    if (!titleDirty && !slugDirty) continue;

    const nextTitle = cleanTitle(v.title).slice(0, 400);
    const nextSlug = await uniqueSlug(v.siteId, nextTitle, v.id);
    if (nextTitle === v.title && nextSlug === v.slug) continue;

    updated++;
    if (!APPLY && samples < 15) {
      samples++;
      console.log(`--- ${v.id}`);
      console.log(`  title: ${v.title.slice(0, 100)}`);
      console.log(`     -> ${nextTitle.slice(0, 100)}`);
      console.log(`  slug:  ${v.slug}`);
      console.log(`     -> ${nextSlug}`);
    }

    if (APPLY) {
      await prisma.video.update({
        where: { id: v.id },
        data: { title: nextTitle, slug: nextSlug },
      });
    }
  }

  console.log(
    `${APPLY ? "Updated" : "[dry-run] Would update"} ${updated} titles/slugs (of ${videos.length} videos).`
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
