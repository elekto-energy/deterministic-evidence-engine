/**
 * verify.js
 *
 * Query verification — deterministic hash generation for
 * reproducibility proofs.
 *
 * Every query response includes:
 *   query_hash:  SHA-256 of query parameters + corpus version
 *   result_hash: SHA-256 of ordered result set
 *
 * These hashes allow independent verification that:
 *   1. The same query was executed
 *   2. The same results were produced
 *   3. The corpus version is known
 *
 * Patent: EVE-PAT-2026-001
 */

const crypto = require('crypto');

/**
 * Generate a deterministic query hash.
 *
 * @param {Object} params
 * @param {string} params.domain         - Query domain (or 'all')
 * @param {Object} params.filters        - Applied filters
 * @param {string} params.corpus_version - Corpus version identifier
 * @returns {string} SHA-256 hex digest
 */
function queryHash(params) {
  const canonical = JSON.stringify({
    domain: params.domain || 'all',
    filters: params.filters || {},
    version: params.corpus_version,
  }, Object.keys({
    domain: null,
    filters: null,
    version: null,
  }).sort());

  return crypto.createHash('sha256').update(canonical).digest('hex');
}

/**
 * Generate a deterministic result hash.
 *
 * Only substance identifiers and scores are included.
 * This makes the hash stable across metadata changes
 * while still proving result integrity.
 *
 * @param {Array<{ substance: string, evidence_score: number }>} results
 * @returns {string} SHA-256 hex digest
 */
function resultHash(results) {
  const canonical = JSON.stringify(
    results.map(r => ({
      e: r.evidence_score,
      s: r.substance,
    }))
  );

  return crypto.createHash('sha256').update(canonical).digest('hex');
}

/**
 * Create a complete verification envelope for a query response.
 *
 * @param {Object} query   - Query parameters
 * @param {Array}  results - Result set
 * @param {string} corpusVersion - Corpus version
 * @param {string} [merkleRoot]  - Corpus Merkle root hash
 * @returns {Object} Verification metadata
 */
function createVerificationEnvelope(query, results, corpusVersion, merkleRoot) {
  const qHash = queryHash({
    domain: query.domain,
    filters: query.filters,
    corpus_version: corpusVersion,
  });

  const rHash = resultHash(results);

  return {
    query_hash: qHash,
    result_hash: rHash,
    reproducible: true,
    corpus: {
      version: corpusVersion,
      root_hash: merkleRoot || null,
    },
    generation_mode: 'VERIFIED_DETERMINISTIC',
    witness: {
      no_recommendation: true,
      output_type: 'EVIDENCE_SIGNAL_ONLY',
    },
  };
}

module.exports = {
  queryHash,
  resultHash,
  createVerificationEnvelope,
};
