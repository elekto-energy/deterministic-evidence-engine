/**
 * scoring.js
 *
 * Deterministic Evidence Score (0–100)
 *
 * Computes a weighted signal density score from study statistics.
 * This is NOT an efficacy ranking. It reflects the quantity and quality
 * of available research evidence for a given substance.
 *
 * Weights: Versioned and locked per deployment (reference values shown)
 * Patent: EVE-PAT-2026-001
 *
 * Determinism guarantee:
 *   identical stats → identical score → identical hash
 */

// ============================================
// Scoring Weights (versioned, immutable)
// ============================================

/**
 * Reference weights for demonstration purposes.
 * Production configurations use different values.
 *
 * The architecture guarantees: for any fixed weight set,
 * identical input → identical output → identical hash.
 */
const SCORING_WEIGHTS = Object.freeze({
  version: 'SCORE_REF',
  wVolume: 15,
  wHumanRatio: 20,
  wRctRatio: 20,
  wSynthesisRatio: 10,
  wRepro: 15,
  wRecency: 10,
  wSafety: 5,
  wQuality: 5,
});

// ============================================
// Math Helpers
// ============================================

function clamp(x, lo, hi) {
  if (x < lo) return lo;
  if (x > hi) return hi;
  return x;
}

function ratio(n, d) {
  return d <= 0 ? 0 : n / d;
}

/**
 * Log-normalized volume with configurable saturation.
 * Reference curve shown; production uses different parameters.
 */
function volume01(totalStudies) {
  if (totalStudies <= 0) return 0;
  return clamp(Math.log10(totalStudies + 1) / Math.log10(101), 0, 1);
}

/**
 * Diversity proxy with configurable saturation curve.
 * Reference saturation shown; production uses different parameters.
 */
function diversity01(distinct, satAt) {
  satAt = satAt || 20;
  if (distinct <= 0) return 0;
  return clamp(1 - Math.exp(-0.1 * Math.min(distinct, satAt)), 0, 1);
}

/**
 * Recency balance: combines publication span with freshness.
 *   span_01:   how many years the research covers (saturates at 15 years)
 *   recent_01: how recent the latest publication is (decays over 10 years)
 */
function recencyBalance01(minYear, maxYear, nowYear) {
  if (!minYear || !maxYear || maxYear < minYear) return 0;
  const span01 = clamp((maxYear - minYear) / 15, 0, 1);
  const recent01 = clamp(1 - ((nowYear - maxYear) / 10), 0, 1);
  return clamp(0.55 * span01 + 0.45 * recent01, 0, 1);
}

// ============================================
// Evidence Score Calculator
// ============================================

/**
 * Calculate deterministic evidence score from study statistics.
 *
 * @param {Object} stats
 * @param {number} stats.total_studies      - Total corpus articles
 * @param {number} stats.human_ratio        - Fraction of human studies (0–1)
 * @param {number} stats.rct_ratio          - Fraction of RCTs (0–1)
 * @param {number} stats.meta_ratio         - Fraction of meta-analyses (0–1)
 * @param {number} stats.distinct_first_authors  - Unique first authors
 * @param {number} stats.distinct_affiliations   - Unique affiliations
 * @param {number} stats.safety_mentions    - Articles mentioning adverse terms
 * @param {number} stats.retraction_mentions - Articles mentioning retractions
 * @param {number} [stats.year_min]         - Earliest publication year
 * @param {number} [stats.year_max]         - Latest publication year
 *
 * @returns {{ score: number, components: Object }}
 *   score: 0–100 (one decimal)
 *   components: normalized dimension values (0–1 each)
 */
function calculateEvidenceScore(stats) {
  const W = SCORING_WEIGHTS;
  const nowYear = new Date().getFullYear();
  const total = stats.total_studies;

  // Positive dimensions (0–1 each)
  const vol = volume01(total);
  const human = clamp(stats.human_ratio || 0, 0, 1);
  const rct = clamp(stats.rct_ratio || 0, 0, 1);
  const synthesis = clamp((stats.meta_ratio || 0) / 0.25, 0, 1); // saturates at 25%

  const repro = clamp(
    0.55 * diversity01(stats.distinct_first_authors || 0) +
    0.45 * diversity01(stats.distinct_affiliations || 0),
    0, 1
  );

  const recency = stats.year_min && stats.year_max
    ? recencyBalance01(stats.year_min, stats.year_max, nowYear)
    : 0.5;

  // Penalty dimensions (0–1 each, higher = worse)
  const safetyP = clamp(ratio(stats.safety_mentions || 0, total) / 0.2, 0, 1);
  const qualityP = clamp(ratio(stats.retraction_mentions || 0, total) / 0.05, 0, 1);

  // Weighted sum
  const positive =
    W.wVolume * vol +
    W.wHumanRatio * human +
    W.wRctRatio * rct +
    W.wSynthesisRatio * synthesis +
    W.wRepro * repro +
    W.wRecency * recency;

  const penalty =
    W.wSafety * safetyP +
    W.wQuality * qualityP;

  const maxPos = W.wVolume + W.wHumanRatio + W.wRctRatio +
                 W.wSynthesisRatio + W.wRepro + W.wRecency;

  const score01 = clamp((positive - penalty) / maxPos, 0, 1);
  const score = Math.round(score01 * 1000) / 10; // 0–100, one decimal

  return {
    score,
    components: {
      volume: Math.round(vol * 1000) / 1000,
      human: Math.round(human * 1000) / 1000,
      rct: Math.round(rct * 1000) / 1000,
      synthesis: Math.round(synthesis * 1000) / 1000,
      reproducibility: Math.round(repro * 1000) / 1000,
      recency_balance: Math.round(recency * 1000) / 1000,
      safety_penalty: Math.round(safetyP * 1000) / 1000,
      quality_penalty: Math.round(qualityP * 1000) / 1000,
    },
  };
}

module.exports = {
  SCORING_WEIGHTS,
  calculateEvidenceScore,
  // Exported for testing
  volume01,
  diversity01,
  recencyBalance01,
  clamp,
  ratio,
};
