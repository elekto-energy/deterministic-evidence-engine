/**
 * merkle.js
 *
 * Deterministic Merkle Tree for corpus integrity verification.
 *
 * Design:
 *   Leaf = SHA-256(canonical_json({ content_hash, substance, pmid }))
 *   Leaves sorted lexicographically (deterministic ordering)
 *   Binary tree, odd leaf duplicated (standard padding)
 *   Per-substance proof paths for independent verification
 *   Timestamps excluded from hash inputs (determinism)
 *
 * Patent: EVE-PAT-2026-001
 */

const crypto = require('crypto');

// ============================================
// Canonical JSON (deterministic serialization)
// ============================================

/**
 * Produce a canonical JSON string with sorted keys.
 * Ensures identical objects produce identical hashes regardless
 * of property insertion order.
 */
function canonicalJson(obj) {
  return JSON.stringify(obj, Object.keys(obj).sort());
}

// ============================================
// Hash Functions
// ============================================

function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

/**
 * Create a deterministic leaf hash from a corpus article.
 *
 * Only content_hash, substance, and pmid are included.
 * Mutable fields (timestamps, ingest metadata) are excluded
 * to ensure determinism across rebuilds.
 *
 * @param {string} contentHash - SHA-256 of article content
 * @param {string} substance   - Normalized substance identifier
 * @param {string} pmid        - PubMed identifier
 * @returns {string} SHA-256 hex digest
 */
function createLeafHash(contentHash, substance, pmid) {
  const canonical = canonicalJson({
    content_hash: contentHash,
    pmid: String(pmid),
    substance: substance,
  });
  return sha256(canonical);
}

// ============================================
// Tree Construction
// ============================================

/**
 * Build a binary Merkle tree from an array of leaf hashes.
 *
 * @param {string[]} leaves - Hex-encoded leaf hashes (will be sorted)
 * @returns {{ root: string, levels: string[][] }}
 */
function buildTree(leaves) {
  if (leaves.length === 0) {
    return { root: sha256('EMPTY_CORPUS'), levels: [[]] };
  }

  // Sort leaves lexicographically for deterministic ordering
  const sorted = [...leaves].sort();
  const levels = [sorted];

  let current = sorted;
  while (current.length > 1) {
    const next = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i];
      // Odd leaf: duplicate (standard padding)
      const right = i + 1 < current.length ? current[i + 1] : current[i];
      next.push(sha256(left + right));
    }
    levels.push(next);
    current = next;
  }

  return {
    root: current[0],
    levels,
  };
}

// ============================================
// Proof Generation
// ============================================

/**
 * Generate a Merkle proof path for a specific leaf.
 *
 * @param {string} leafHash - The leaf hash to prove
 * @param {string[][]} levels - Tree levels from buildTree()
 * @returns {Array<{ sibling: string, direction: 'left'|'right' }>}
 */
function generateProof(leafHash, levels) {
  const proof = [];
  let index = levels[0].indexOf(leafHash);

  if (index === -1) return null; // Leaf not in tree

  for (let level = 0; level < levels.length - 1; level++) {
    const currentLevel = levels[level];
    const isLeft = index % 2 === 0;
    const siblingIndex = isLeft ? index + 1 : index - 1;

    // Handle odd leaf (duplicated)
    const sibling = siblingIndex < currentLevel.length
      ? currentLevel[siblingIndex]
      : currentLevel[index];

    proof.push({
      sibling,
      direction: isLeft ? 'right' : 'left',
    });

    index = Math.floor(index / 2);
  }

  return proof;
}

// ============================================
// Proof Verification
// ============================================

/**
 * Verify a Merkle proof against a known root hash.
 *
 * @param {string} leafHash   - The leaf hash being verified
 * @param {Array}  proof      - Proof path from generateProof()
 * @param {string} rootHash   - Expected root hash
 * @returns {boolean}
 */
function verifyProof(leafHash, proof, rootHash) {
  let current = leafHash;

  for (const step of proof) {
    if (step.direction === 'right') {
      current = sha256(current + step.sibling);
    } else {
      current = sha256(step.sibling + current);
    }
  }

  return current === rootHash;
}

module.exports = {
  canonicalJson,
  sha256,
  createLeafHash,
  buildTree,
  generateProof,
  verifyProof,
};
