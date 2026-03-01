/**
 * scoring.test.js
 *
 * Determinism tests for evidence scoring.
 * Verifies: identical input → identical output.
 */

const { calculateEvidenceScore, volume01, diversity01, SCORING_WEIGHTS } = require('../src/scoring');

// ============================================
// Helpers
// ============================================

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    passed++;
  } else {
    failed++;
    console.error(`  FAIL: ${message}`);
  }
}

function assertClose(actual, expected, tolerance, message) {
  const diff = Math.abs(actual - expected);
  assert(diff <= tolerance, `${message} — expected ~${expected}, got ${actual} (diff: ${diff})`);
}

// ============================================
// Tests
// ============================================

console.log('scoring.test.js\n');

// Test 1: Determinism — same input → same output
console.log('Test 1: Determinism');
{
  const stats = {
    total_studies: 150,
    human_ratio: 0.45,
    rct_ratio: 0.12,
    meta_ratio: 0.05,
    distinct_first_authors: 35,
    distinct_affiliations: 20,
    safety_mentions: 8,
    retraction_mentions: 1,
    year_min: 2005,
    year_max: 2024,
  };

  const result1 = calculateEvidenceScore(stats);
  const result2 = calculateEvidenceScore(stats);

  assert(result1.score === result2.score, `Score determinism: ${result1.score} === ${result2.score}`);
  assert(
    JSON.stringify(result1.components) === JSON.stringify(result2.components),
    'Component determinism'
  );
}

// Test 2: Zero studies → zero score
console.log('Test 2: Zero input');
{
  const result = calculateEvidenceScore({
    total_studies: 0,
    human_ratio: 0,
    rct_ratio: 0,
    meta_ratio: 0,
    distinct_first_authors: 0,
    distinct_affiliations: 0,
    safety_mentions: 0,
    retraction_mentions: 0,
  });

  // Note: recency defaults to 0.5 when no year data is provided,
  // contributing a small positive score from the recency dimension alone.
  assert(result.score > 0, `Zero input with recency default → score > 0, got ${result.score}`);
  assert(result.score < 10, `Zero input → score < 10, got ${result.score}`);
  assert(result.components.volume === 0, 'Zero volume');
  assert(result.components.human === 0, 'Zero human');
  assert(result.components.rct === 0, 'Zero rct');
}

// Test 3: volume01 curve
console.log('Test 3: Volume normalization');
{
  assertClose(volume01(0), 0, 0.001, 'volume01(0)');
  assertClose(volume01(10), 0.5, 0.05, 'volume01(10)');
  assertClose(volume01(100), 1.0, 0.01, 'volume01(100)');
  assert(volume01(100000) <= 1.0, 'volume01 clamped at 1.0');
}

// Test 4: diversity01 saturation
console.log('Test 4: Diversity saturation');
{
  assert(diversity01(0) === 0, 'diversity01(0) = 0');
  assert(diversity01(1) > 0, 'diversity01(1) > 0');
  assert(diversity01(20) > diversity01(10), 'diversity01(20) > diversity01(10)');
  assert(diversity01(100) <= 1.0, 'diversity01 clamped');
}

// Test 5: Score range
console.log('Test 5: Score bounds');
{
  // Max reasonable input
  const maxResult = calculateEvidenceScore({
    total_studies: 10000,
    human_ratio: 1.0,
    rct_ratio: 1.0,
    meta_ratio: 0.5,
    distinct_first_authors: 100,
    distinct_affiliations: 50,
    safety_mentions: 0,
    retraction_mentions: 0,
    year_min: 1990,
    year_max: 2025,
  });

  assert(maxResult.score >= 0, `Score >= 0: ${maxResult.score}`);
  assert(maxResult.score <= 100, `Score <= 100: ${maxResult.score}`);
}

// Test 6: Weights version
console.log('Test 6: Weight version');
{
  assert(SCORING_WEIGHTS.version === 'SCORE_REF', `Version: ${SCORING_WEIGHTS.version}`);
  const totalWeight = SCORING_WEIGHTS.wVolume + SCORING_WEIGHTS.wHumanRatio +
    SCORING_WEIGHTS.wRctRatio + SCORING_WEIGHTS.wSynthesisRatio +
    SCORING_WEIGHTS.wRepro + SCORING_WEIGHTS.wRecency;
  assert(totalWeight === 90, `Positive weights sum to 90: ${totalWeight}`);
}

// Test 7: Penalty effect
console.log('Test 7: Penalties reduce score');
{
  const base = {
    total_studies: 100,
    human_ratio: 0.5,
    rct_ratio: 0.2,
    meta_ratio: 0.1,
    distinct_first_authors: 20,
    distinct_affiliations: 10,
    safety_mentions: 0,
    retraction_mentions: 0,
    year_min: 2010,
    year_max: 2024,
  };

  const withSafety = { ...base, safety_mentions: 20 };
  const withRetraction = { ...base, retraction_mentions: 5 };

  const baseScore = calculateEvidenceScore(base).score;
  const safetyScore = calculateEvidenceScore(withSafety).score;
  const retractionScore = calculateEvidenceScore(withRetraction).score;

  assert(safetyScore < baseScore, `Safety penalty reduces score: ${safetyScore} < ${baseScore}`);
  assert(retractionScore < baseScore, `Retraction penalty reduces score: ${retractionScore} < ${baseScore}`);
}

// ============================================
// Summary
// ============================================

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);
