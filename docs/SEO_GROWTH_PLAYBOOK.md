# SEO compound growth playbook

Operational cadence for pisster / fbbtube. Prefer the **Admin → Growth** dashboard
over chat reminders. Soft pops stay **off** until the Growth soft-pop gate shows
**PASS** (ideally for two stable weeks).

## Monday (30–45 min)

1. Open **Admin → Growth** for each site (7d or 28d).
2. Read **Preference summary** and **On-site searches** (coverage: have / thin / missing).
3. Note **Organic landings** marked `thin` and **Scrape suggestions**.
4. Write a 7-day manual scrape list from those suggestions. **Do not** expect auto-scrape.

## Daily (45–90 min)

1. Manually start scrapes in **Admin → Scrape runs** for 3–8 intent videos.
2. Attach correct tags / pornstars.
3. Fill tag hub copy in **Admin → Tags** for any high-traffic tag still empty.
4. fbbtube: post to X with `utm_source=x&utm_campaign=daily` when promoting a clip.

## Friday (20 min)

1. Refresh **Growth**: users/day, bounce, returning %, soft-pop gate PASS/FAIL.
2. Check TPDB enrich queue depth on Growth; re-run **Enrich missing / stale** if needed.
3. Drop suggestions that never convert; double down on terms that create organic landings.

## Soft-pop gate

Shown live on Growth. Requirements (fbbtube-focused):

- Returning users ≥ ~17% (and/or returning sessions ≥ ~25%)
- Bounce not worse than +5 pp vs plan baseline
- Traffic holding

When **PASS**: enable soft pops only (1/session, after video start, prefer Tier-1).  
Never stack Exo + Kadam pops. No entry / multi-pop aggression in this phase.

## Pornstar enrich-all

**Admin → Growth → Enrich missing / stale** queues all stars needing TPDB profile/image.
The worker processes **one at a time** with a delay (`PORNSTAR_TPDB_DELAY_SEC`, default 3s).
Public `/pornstars/[slug]` already shows bio, aliases, and stats from TPDB fields.

## Tag SEO copy

**Admin → Tags**: write 2–4 sentence descriptions manually for top tags. Shown on
public `/tags/[slug]` pages. Not auto-generated.

## S3 lifecycle (cost)

Lifecycle config: [`infra/s3-lifecycle-pisster-media.json`](../infra/s3-lifecycle-pisster-media.json).

- Objects under `sites/` **> 1 MB** → Standard-IA after **14 days**
- Objects under `sites/` **> 32 MB** → Standard-IA after **7 days**
- Incomplete multipart uploads aborted after 7 days

Apply to the `pisster-media` bucket (us-east-1):

```bash
aws s3api put-bucket-lifecycle-configuration \
  --bucket pisster-media \
  --lifecycle-configuration file://infra/s3-lifecycle-pisster-media.json \
  --region us-east-1
```

Playback from IA still works via CloudFront (no Glacier restore). Savings appear as
objects age into the rules over days–weeks.

## Related Admin pages

| Page | Purpose |
|------|---------|
| `/admin/growth` | Insights, gate, enrich, suggestions |
| `/admin/tags` | Tag SEO descriptions |
| `/admin/pornstars` | Per-star TPDB / images |
| `/admin/scrape-runs` | Manual scrapes only |
| `/admin/analytics` | Engagement / video events |
