/**
 * whitespace.js
 *
 * White Space Detection Patterns — Deterministic Gap Analysis
 *
 * Identifies research development opportunities by correlating
 * existing signal dimensions. Pure math against cached signals.
 * No AI interpretation.
 *
 * Five detection patterns with versioned, locked thresholds.
 *
 * Patent: EVE-PAT-2026-001
 * Determinism: Same cache → same output → same hash
 */

// ============================================
// Pattern Thresholds (locked, versioned)
// ============================================

/**
 * Reference thresholds for demonstration purposes.
 * Production configurations use different values.
 *
 * The architecture guarantees: for any fixed threshold set,
 * identical signals → identical pattern matches → identical hash.
 */

const WHITESPACE_CONFIG = Object.freeze({
  version: 'WS_REF',

  /**
   * PRECLINICAL_GAP
   * Strong model organism signal but weak human evidence.
   * Indicates substances with promising preclinical data
   * that lack clinical translation.
   */
  preclinical_gap: Object.freeze({
    min_drugage_pct: 8,        // Reference: DrugAge lifespan extension threshold
    max_human_ratio: 0.25,     // Reference: human study ratio ceiling
    max_rct_ratio: 0.10,       // Reference: RCT ratio ceiling
    min_studies: 3,            // Reference: minimum corpus studies
  }),

  /**
   * DOMAIN_SPILLOVER
   * FDA-approved substance with active research in domains
   * outside its indication. Signals off-label research activity.
   */
  domain_spillover: Object.freeze({
    min_domain_pubs: 150,      // Reference: minimum domain publication count
    min_relevance: 0.10,       // Reference: corpus relevance floor
    min_divergent_domains: 2,  // Reference: minimum qualifying divergent domains
    min_recent_ratio: 0.30,    // Reference: recent publication ratio
    require_fda: true,
  }),

  /**
   * ACCELERATING_NEGLECT
   * Rising publication velocity with limited regulatory coverage.
   * Indicates growing research interest without FDA attention.
   */
  accelerating_neglect: Object.freeze({
    min_acceleration: 3,       // Reference: velocity acceleration floor
    min_velocity_12m: 15,      // Reference: minimum recent publications
    min_accel_ratio: 0.08,     // Reference: growth rate threshold
  }),

  /**
   * SAFETY_CLEARED
   * Known safety profile with active off-label research.
   * Substances where safety data exists but research extends
   * beyond approved indications.
   */
  safety_cleared: Object.freeze({
    require_fda: true,
    require_no_boxed: true,
    max_serious_ratio: 0.35,   // Reference: FAERS serious ratio ceiling
    max_faers_total: 40000,    // Reference: maximum total FAERS reports
    min_divergent_domains: 2,  // Reference: minimum non-indicated domains
    min_domain_relevance: 0.10,
  }),

  /**
   * MULTI_SPECIES
   * Lifespan extension reproduced across multiple model organisms.
   * Signals robust preclinical reproducibility.
   */
  multi_species: Object.freeze({
    min_species: 2,            // Reference: minimum organism species
    min_sig_positive_species: 2,
  }),

  /**
   * DOMAIN_PRECLINICAL_GAP
   * A specific research domain within a substance's profile
   * that is almost entirely preclinical despite the substance
   * having human evidence in other domains.
   */
  domain_preclinical_gap: Object.freeze({
    min_domain_articles: 15,   // Reference values
    max_domain_human_ratio: 0.08,
    min_domain_relevance: 0.08,
    min_total_studies: 30,
    min_global_human_ratio: 0.05,
    min_gap_domains: 1,
  }),

  /**
   * Rarity dampener: reduces gap score for substances
   * that already have strong human + RCT evidence.
   * Prevents well-studied substances from appearing as "gaps".
   */
  rarity_dampener: Object.freeze({
    human_ratio_threshold: 0.35,  // Reference values
    rct_ratio_threshold: 0.35,
    dampening_factor: 0.65,
  }),
});

// ============================================
// Pattern Matching
// ============================================

/**
 * Check if a substance matches a white space pattern.
 *
 * @param {string} pattern - Pattern name from WHITESPACE_CONFIG
 * @param {Object} signals - Precomputed signal data for the substance
 * @returns {{ matched: boolean, gap_score: number, dimensions: Object }}
 */
function matchPattern(pattern, signals) {
  const config = WHITESPACE_CONFIG[pattern];
  if (!config) return { matched: false, gap_score: 0, dimensions: {} };

  switch (pattern) {
    case 'preclinical_gap':
      return matchPreclinicalGap(config, signals);
    case 'domain_spillover':
      return matchDomainSpillover(config, signals);
    case 'accelerating_neglect':
      return matchAcceleratingNeglect(config, signals);
    case 'safety_cleared':
      return matchSafetyCleared(config, signals);
    case 'multi_species':
      return matchMultiSpecies(config, signals);
    default:
      return { matched: false, gap_score: 0, dimensions: {} };
  }
}

function matchPreclinicalGap(config, s) {
  const drugagePct = s.drugage_best_avg_pct || 0;
  const humanRatio = s.human_ratio || 0;
  const rctRatio = s.rct_ratio || 0;
  const totalStudies = s.total_studies || 0;

  const matched =
    drugagePct >= config.min_drugage_pct &&
    humanRatio < config.max_human_ratio &&
    rctRatio < config.max_rct_ratio &&
    totalStudies >= config.min_studies;

  if (!matched) return { matched: false, gap_score: 0, dimensions: {} };

  // Gap score: stronger DrugAge signal + lower human ratio = higher score
  let gap_score = (drugagePct / 30) * (1 - humanRatio / config.max_human_ratio);
  gap_score = Math.round(Math.min(gap_score, 1) * 100) / 100;

  // Apply rarity dampener
  if (humanRatio > WHITESPACE_CONFIG.rarity_dampener.human_ratio_threshold &&
      rctRatio > WHITESPACE_CONFIG.rarity_dampener.rct_ratio_threshold) {
    gap_score *= WHITESPACE_CONFIG.rarity_dampener.dampening_factor;
    gap_score = Math.round(gap_score * 100) / 100;
  }

  return {
    matched: true,
    gap_score,
    dimensions: {
      drugage_pct: drugagePct,
      human_ratio: humanRatio,
      rct_ratio: rctRatio,
      total_studies: totalStudies,
    },
  };
}

function matchDomainSpillover(config, s) {
  if (config.require_fda && !s.has_fda_data) {
    return { matched: false, gap_score: 0, dimensions: {} };
  }

  const divergentDomains = (s.divergent_domains || [])
    .filter(d => d.relevance >= config.min_relevance && d.recent_ratio >= config.min_recent_ratio);

  const matched = divergentDomains.length >= config.min_divergent_domains;

  if (!matched) return { matched: false, gap_score: 0, dimensions: {} };

  const gap_score = Math.round(Math.min(divergentDomains.length / 6, 1) * 100) / 100;

  return {
    matched: true,
    gap_score,
    dimensions: {
      divergent_count: divergentDomains.length,
      domains: divergentDomains.map(d => d.domain),
    },
  };
}

function matchAcceleratingNeglect(config, s) {
  const acceleration = s.velocity_acceleration || 0;
  const velocity12m = s.velocity_12m || 0;
  const prev12m = s.velocity_prev_12m || 0;
  const accelRatio = prev12m > 0 ? acceleration / prev12m : 0;

  const matched =
    acceleration >= config.min_acceleration &&
    velocity12m >= config.min_velocity_12m &&
    accelRatio >= config.min_accel_ratio;

  if (!matched) return { matched: false, gap_score: 0, dimensions: {} };

  const gap_score = Math.round(Math.min(accelRatio / 0.5, 1) * 100) / 100;

  return {
    matched: true,
    gap_score,
    dimensions: { acceleration, velocity_12m: velocity12m, accel_ratio: Math.round(accelRatio * 100) / 100 },
  };
}

function matchSafetyCleared(config, s) {
  if (config.require_fda && !s.has_fda_data) return { matched: false, gap_score: 0, dimensions: {} };
  if (config.require_no_boxed && s.has_boxed_warning) return { matched: false, gap_score: 0, dimensions: {} };
  if ((s.faers_serious_ratio || 0) >= config.max_serious_ratio) return { matched: false, gap_score: 0, dimensions: {} };
  if ((s.faers_total || 0) >= config.max_faers_total) return { matched: false, gap_score: 0, dimensions: {} };

  const divergentDomains = (s.divergent_domains || [])
    .filter(d => d.relevance >= config.min_domain_relevance);

  const matched = divergentDomains.length >= config.min_divergent_domains;

  if (!matched) return { matched: false, gap_score: 0, dimensions: {} };

  const safetyFactor = 1 - (s.faers_serious_ratio || 0);
  const gap_score = Math.round(Math.min(divergentDomains.length / 5, 1) * safetyFactor * 100) / 100;

  return {
    matched: true,
    gap_score,
    dimensions: {
      divergent_count: divergentDomains.length,
      faers_serious_ratio: s.faers_serious_ratio || 0,
      safety_factor: Math.round(safetyFactor * 100) / 100,
    },
  };
}

function matchMultiSpecies(config, s) {
  const speciesCount = s.drugage_organism_count || 0;
  const sigPositiveSpecies = s.drugage_sig_positive_species || 0;

  const matched =
    speciesCount >= config.min_species &&
    sigPositiveSpecies >= config.min_sig_positive_species;

  if (!matched) return { matched: false, gap_score: 0, dimensions: {} };

  const gap_score = Math.round(Math.min(sigPositiveSpecies / 4, 1) * 100) / 100;

  return {
    matched: true,
    gap_score,
    dimensions: { species_count: speciesCount, sig_positive_species: sigPositiveSpecies },
  };
}

module.exports = {
  WHITESPACE_CONFIG,
  matchPattern,
};
