# GA4 video engagement, search, and quality

Events are sent with `trackGaEvent` in [`src/lib/ad-events.ts`](../src/lib/ad-events.ts) after the age gate and analytics consent. Hits are dropped if `gtag` is missing. The helper never throws into the UI.

Admin playback and admin video grids do not send these events.

Day-to-day multi-site reporting uses **free Looker Studio** (Google-hosted). GA4 Explorations and Audiences stay the place for ad-hoc analysis and user-quality definitions.

## Custom dimensions to register

In each GA4 property: **Admin → Data display → Custom definitions → Create custom dimension**. Scope: **Event**.

| Dimension name | Event parameter | Used on |
|----------------|-----------------|---------|
| Video ID | `video_id` | watch, preview, preroll, errors |
| Video slug | `video_slug` | `video_select` |
| List name | `list_name` | `video_select` |
| Search term | `search_term` | search, pornstar, suggestions, results |
| Pornstar slug | `pornstar_slug` | `pornstar_search` |
| Suggestion type | `suggestion_type` | `suggest_select` |
| Search type | `search_type` | `search`, `pornstar_search` |
| Preview type | `preview_type` | preview start/stop |
| Skip method | `method` | `video_skip`, `video_seek` |
| Skip direction | `direction` | `video_skip` |
| Percent | `percent` | progress, pause, complete, preroll |
| Skip at seconds | `skip_at_sec` | `preroll_skip` |
| Error stage | `stage` | `playback_error` |

Numeric params (`percent`, `skip_at_sec`, `dwell_ms`, `result_count`, `delta_sec`, `list_position`, `page`) can be registered as **custom metrics** if you want them summed. For breakdowns (for example skip time buckets), a custom dimension on the same parameter is enough.

Dimensions appear in Explorations and Looker only after events with those parameters have been collected (often within 24 hours; DebugView is immediate).

## Event catalog

### Content watch (`VideoPlayer`, not admin preview)

| Event | When | Parameters |
|-------|------|------------|
| `video_play` | First content play in this mount | `video_id`, `position_sec`, `duration_sec`, `percent` |
| `video_pause` | Pause, unless the video just ended | same |
| `video_complete` | Playback ended | same, `percent` = 100 |
| `video_progress` | First time playback crosses 10, 25, 50, 75, 90% | same, `percent` is the milestone |
| `video_seek` | Timeline scrub or heatmap click, if the jump is at least 1 second | `method` `scrub` or `heatmap`, `from_sec`, `to_sec`, `delta_sec` |
| `video_skip` | ±7s double-tap or arrow keys | `direction` `forward` or `back`, `delta_sec`, `method` `double_tap` or `keyboard`, `position_sec` |

`timeupdate` is not streamed to GA.

### Grid preview (desktop hover only)

| Event | When | Parameters |
|-------|------|------------|
| `video_preview_start` | Hover starts a preview | `video_id`, `preview_type` `mp4` or `sprite` |
| `video_preview_stop` | Hover ends or the grid unmounts | `video_id`, `preview_type`, `dwell_ms` |

Touch autoplay of the in-view card is not sent (it would fire constantly while scrolling).

### Listing clicks

| Event | When | Parameters |
|-------|------|------------|
| `video_select` | Card click | `video_id`, `video_slug`, `list_name`, `list_position` |

`list_name` is one of `home`, `search`, `pornstar`, `tag`, `creator`, `related`.

### Search

| Event | When | Parameters |
|-------|------|------------|
| `search` | Free-text or “search” suggestion goes to `/search` | `search_term`, `search_type` = `query` |
| `pornstar_search` | Autocomplete pornstar | `search_term`, `pornstar_slug`, `search_type` = `pornstar` |
| `suggest_select` | Any suggestion click | `suggestion_type` `pornstar`, `tag`, or `search`, `search_term` |
| `view_search_results` | `/search` or home `?q=` results render | `search_term`, `result_count`, `page` |

Free-text search also POSTs `/api/search/track` so the existing `SearchQuery` table stays in sync. `/search` still records the query on the server.

### Preroll (existing names, richer skip)

| Event | Parameters |
|-------|------------|
| `preroll_shown` | `video_id` |
| `preroll_click` | `video_id` |
| `preroll_empty` | `video_id` |
| `preroll_complete` | `video_id`, `watched_sec`, `ad_duration_sec`, `percent` |
| `preroll_skip` | `video_id`, `skip_at_sec`, `ad_duration_sec`, `skip_offset_sec`, `percent` |
| `preroll_error` | `video_id` (creative failed; not the same as `preroll_empty`) |

### Playback errors

| Event | Parameters |
|-------|------------|
| `playback_error` | `video_id`, `stage`: `hls`, `mp4`, `grant`, `start`, or `play` |

One event per stage per player mount.

## Audiences (user quality)

**Admin → Audiences.** Membership is among people who accepted analytics (GA does not load before the age gate).

| Audience | Condition |
|----------|-----------|
| Engaged watchers | `video_progress` where `percent` ≥ 50, in the last 30 days |
| Completers | `video_complete` |
| Preview only | `video_preview_start` and exclude users who also triggered `video_play` (use an audience exclusion or a session segment in Explore) |
| Early preroll skippers | `preroll_skip` with `skip_at_sec` at or near `skip_offset_sec` |
| Preroll completers | `preroll_complete` |

Heavy skipping is easier as an Exploration than a single audience: users with many `video_skip` (`direction` = `forward`) or large positive `video_seek` `delta_sec`, and low max `video_progress`.

## GA4 Explorations

**Explore → Free form**

- Rows: **Event name**. Values: Event count, Total users. Filter Event name matches regex `video_|preroll_|search|pornstar_search|suggest_select|view_search_results|playback_error`.
- Top searches: filter Event name = `search`, rows = Search term.
- Top pornstars: filter Event name = `pornstar_search`, rows = Pornstar slug (or Search term).
- Most clicked from home: filter Event name = `video_select` and List name = `home`, rows = Video slug.
- Preroll skip timing: filter Event name = `preroll_skip`, rows = Skip at seconds.
- Errors: filter Event name = `playback_error`, rows = Error stage.

**Explore → Funnel exploration** (steps are ordered; do not chain mutually exclusive outcomes)

1. `video_preview_start` → `video_play` → `video_progress` (add parameter `percent` = 50) → `video_complete`
2. `preroll_shown` → `preroll_skip` (separate exploration)
3. `preroll_shown` → `preroll_complete` (separate exploration)
4. `search` → `video_select` → `video_play`

**Explore → Path exploration**

- Start at `video_play` or `preroll_shown` so ad-slot and scroll events do not drown the path.
- Node type: Event name.

## Bots and broken playback

GA only runs after **Enter** on the age gate (`age_verified` and `cookie_consent=analytics`). Crawlers that never do that are mostly absent from GA. A large gap between nginx/page volume and GA users is non-consent traffic plus bots, not a missing event.

Checklist:

1. **Admin → Data settings → Data filters → Bot filtering** — keep Google’s known-bot filter in Active state.
2. Compare engaged users (`video_progress` ≥ 50) with users who only have `page_view` / `slot_*` and no `video_play`. The second group is low-intent among people who did consent, not proof of bots.
3. A spike in `playback_error` / `video_play` means real viewers hitting breakage (`stage` says where). That is a product bug signal, not a bot signal.
4. VAST requests from a bot user agent or a rate-limited IP are refused. The server logs `vast gated` with `bot: true|false` (no IP). Playback continues with no ad, which shows up as `preroll_empty` when the player still runs and consent was granted. See [`src/lib/ad-traffic.ts`](../src/lib/ad-traffic.ts) and [`src/app/api/videos/[id]/vast/route.ts`](../src/app/api/videos/[id]/vast/route.ts).

## Looker Studio (free)

No Looker Studio Pro and no paid connectors. The report is hosted by Google. You need a Google account that can read **both** GA4 properties (the measurement IDs already configured per site).

1. Open [Looker Studio](https://lookerstudio.google.com) → **Create → Report**.
2. Add a data source: **Google Analytics** → pick the first streaming property. Add a second GA4 data source for the other site.
3. **Resource → Manage blends** (optional): blend both sources on Date, and add a calculated field `Site` with a constant (`pisster` / the other site) on each source before blending so charts can split by site.
4. Add a date-range control on the report.
5. Create one page per section below. For every chart, set the metric to **Event count** (or Total users) and add a filter **Event name** equals the event in the table. Breakdown dimensions are the custom dimensions registered above.

| Page | Charts |
|------|--------|
| Overview | Scorecards: users, sessions, `video_play` event count, `video_complete` / `video_play` (calculated field), `playback_error` / `video_play`. Optional bar by Site if blended. |
| Watch | Scorecards or a bar chart for `video_preview_start`, `video_play`, `video_progress` filtered to `percent` 25, 50, and 75, and `video_complete`. Table of `video_skip` by `direction` and `video_seek` by `method`. |
| Search | Table: `search_term`, event count, filter `search`. Optional bar of `view_search_results` by `result_count` to see empty searches. |
| Pornstars | Table: `pornstar_slug` and `search_term`, filter event name `pornstar_search`. Second table: `suggest_select` where `suggestion_type` = `pornstar`. |
| Video clicks | Table: `video_slug`, event count, filter `video_select` and `list_name` = `home`. Drop-down control on `list_name` for search, pornstar, tag, creator, related. |
| Preroll | Scorecards: `preroll_shown`, `preroll_skip`, `preroll_complete`, `preroll_empty`, `preroll_error`. Table or bar of `preroll_skip` by `skip_at_sec`. |
| Errors and quality | Table: `playback_error` by `stage`. Scorecard of error count vs `video_play`. Short text note: visitors who never pass the age gate do not appear in this report. |

Calculated completion rate (Looker field on a blended or single source):

```
SUM(CASE WHEN Event name = "video_complete" THEN Event count ELSE 0 END)
/
SUM(CASE WHEN Event name = "video_play" THEN Event count ELSE 0 END)
```

Share the report with the Google accounts that should see it. “Anyone with the link” is public; prefer specific accounts for traffic data.

Looker does not replace Audiences. Build the quality definitions in GA4, then use this report for the weekly view across both sites.
