/**
 * Frozen plan-start baselines for the Growth dashboard (SEO compound plan).
 * Soft-pop gate and month targets are evaluated against these + live GA.
 */

export const GROWTH_BASELINES = {
  asOf: "2026-12-11",
  usersPerDayBoth: 620,
  sessionsPerDayBoth: 744,
  revenueUsdMo: 20,
  burnUsdMo: 110,
  cdnUsdMo: 15,
  s3UsdMoEst: 77,
  softPops: "off" as const,
  sites: {
    pisster: {
      bouncePct: 18.7,
      returningUsersPct: 10.6,
      returningSessionsPct: 16,
    },
    fbbtube: {
      bouncePct: 10.8,
      returningUsersPct: 17.3,
      returningSessionsPct: 27.9,
      tCoSessionsPerWeek: 412,
    },
  },
} as const;

/** Month targets from the SEO compound plan scorecard. */
export const GROWTH_TARGETS = {
  m1: { usersPerDay: 700, revenueUsdMo: 25, burnUsdMo: 100 },
  m3: { usersPerDay: 1200, revenueUsdMo: 80, burnUsdMo: 90 },
  m6: { usersPerDay: 2000, revenueUsdMo: 150, burnUsdMo: 90 },
} as const;

/** Soft-pop gate thresholds (plan Month 3). */
export const SOFT_POP_GATE = {
  fbbtubeReturningUsersPctMin: 17,
  fbbtubeReturningSessionsPctMin: 25,
  bounceIncreasePpMax: 5,
} as const;
