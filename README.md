# Deterministic Evidence Engine

A corpus-verified, deterministic evidence engine for structured research signal analysis.
Hash-verifiable outputs. No generative inference. No embeddings. No RAG.

**Patent Pending** — EVE-PAT-2026-001 (PRV Sweden)

> **Reference implementation.** This repository demonstrates the architecture and
> deterministic principles of the engine. Scoring weights, detection thresholds,
> and domain configurations shown here are reference values for illustration.
> Production configurations, corpus data, and proprietary signal tuning are not included in this repository.

---

## What This Does

The engine computes evidence signal scores from pre-verified corpus data using explicit, versioned scoring rules. Every query produces a deterministic result that can be independently reproduced and cryptographically verified.

Given the same corpus version and the same query parameters, the engine will always return the same result, the same score, and the same hash.

### Signal Dimensions

Evidence scores (0–100) are computed across eight weighted dimensions:

| Dimension | Source |
|-----------|--------|
| Volume (log-normalized) | Corpus article count |
| Human study ratio | Keyword classification of abstracts |
| RCT ratio | PubMed publication type metadata |
| Synthesis ratio | Meta-analysis + systematic review ratio |
| Reproducibility | Author and affiliation diversity |
| Recency balance | Publication span + freshness |
| Safety penalty | Adverse event mention density |
| Quality penalty | Retraction mention density |

Formula: `Score = Σ(dimension × weight) / max_positive − penalties`

All weights are versioned and locked per corpus snapshot. Reference weights are provided in `src/scoring.js`; Production configurations, corpus data, and proprietary signal tuning are not included in this repository.

---

## Architecture

```
Query
  │
  ├─ Cache hit? ──→ Precomputed signal layers ──→ Deterministic score
  │
  └─ Cache miss? ─→ Corpus scan ──→ Study stats extraction ──→ Score computation
                                                                      │
                                                                      ▼
                                                              Hash(query + result)
                                                                      │
                                                                      ▼
                                                              Merkle verification
                                                                      │
                                                                      ▼
                                                              Response + metadata
```

### Precomputed Signal Layers

The engine operates on startup-cached signal data. No runtime corpus scanning for cached substances.

```
signals/
  ├── velocity.json          # Publication velocity per substance (12m windows)
  ├── pub_types.json         # PubMed facet counts (RCT, meta, clinical trial)
  ├── regulatory.json        # FDA label data, FAERS adverse events, RDI
  ├── drugage.json           # Model organism lifespan data (DrugAge)
  └── domain_velocity.json   # Per-domain publication counts (base/recent split)

cache/ (computed at startup)
  ├── studyStats             # Extracted study statistics per substance
  ├── scores                 # Precomputed evidence scores
  ├── domainRelevance        # Domain overlap ratios
  └── s3                     # Secondary Signal Scores
```

### Corpus Structure

```
data/corpus/{version}/
  ├── {substance}_objects.json     # PubMed article objects (title, abstract, metadata)
  └── {substance}_manifest.json   # Substance metadata, classification, sources

data/proofs/{version}_proof.json              # Merkle root hash + tree metadata
data/proofs/{version}_substance_proofs.json   # Per-substance Merkle proof paths
```

Each corpus version is immutable. Articles are ingested from PubMed/MEDLINE via NCBI E-utilities, hashed at ingest time, and assembled into a binary Merkle tree with deterministic leaf ordering.

---

## Verification Model

Every query response includes:

| Field | Description |
|-------|-------------|
| `query_hash` | SHA-256 of query parameters + corpus version |
| `result_hash` | SHA-256 of ordered result set |
| `corpus.version` | Locked corpus version identifier |
| `corpus.root_hash` | Merkle root of the corpus snapshot |
| `reproducible` | Boolean — true if output is deterministic |
| `generation_mode` | `DETERMINISTIC` or `LLM_ASSISTED` |

Merkle tree construction:
- Leaf = `SHA-256(canonical_json(content_hash + substance + pmid))`
- Leaves sorted lexicographically (deterministic ordering)
- Binary tree, odd leaf duplicated (standard padding)
- Per-substance proof paths stored for independent verification

---

## Engines

### Discovery Engine

Scans the corpus for evidence signal density across 25+ research domains (cognitive, cardiovascular, longevity, oncology, etc.). Each domain is defined by explicit term clusters — no embedding similarity, no semantic search.

### White Space Engine

Identifies research gaps through five deterministic pattern detectors:

| Pattern | Detection Logic |
|---------|----------------|
| Preclinical Gap | Strong DrugAge signal AND low human evidence ratio AND low RCT ratio |
| Domain Spillover | FDA-approved + multiple divergent research domains with active publication |
| Accelerating Neglect | Publication acceleration above threshold, limited regulatory coverage |
| Safety-Cleared Repurposing | Known safety profile + multiple off-label research domains |
| Multi-Species Convergence | Lifespan extension reproduced across multiple model organism species |

All thresholds are versioned and locked. Reference thresholds are provided in `src/whitespace.js`; Production configurations, corpus data, and proprietary signal tuning are not included in this repository.

### Compare Engine

Side-by-side evidence signal comparison between 2–5 substances. Computes Jaccard similarity on MeSH topic overlap, publication timeline alignment, and score decomposition deltas. No synthesis, no ranking, no recommendation.

### Secondary Signal Score (S3)

Detects emerging research domain shifts using publication share dynamics:

`S3 = VolumeFactor × (w₁ × ShareShift + w₂ × Velocity + w₃ × Quality)`

Weights are configurable and versioned. Operates on PubMed domain velocity data (preferred) or corpus fallback.

---

## Risk Gate

All outputs pass through a witness-layer risk gate that enforces governance constraints:

- **PASS** — Clean signal data, no changes
- **SANITIZE** — Redact actionable language, preserve signal data
- **BLOCK** — Block dosage/instruction requests, still allow evidence signals

Signal data (numbers, ratios, PMIDs) always passes. Only actionable language (dosage instructions, timing recommendations, combination advice) is redacted.

The engine never generates medical advice, treatment recommendations, or efficacy rankings.

---

## How This Differs from RAG

|  | RAG | This Engine |
|--|-----|-------------|
| Retrieval | Embedding similarity | Explicit term matching against corpus |
| Generation | LLM synthesizes from retrieved chunks | Deterministic scoring formulas |
| Verification | None (LLM output is opaque) | SHA-256 hashes + Merkle proofs |
| Reproducibility | Non-deterministic | Identical input → identical output |
| Hallucination | Possible (LLM can fabricate beyond retrieved context) | Structurally impossible for signal outputs |
| Corpus binding | Loose (retrieved chunks are suggestions) | Strict (all outputs derived from versioned corpus) |

---

## Trinity Pipeline (Patent: EVE-PAT-2026-001)

For queries that exceed deterministic signal computation, the engine uses a hierarchical processing pipeline:

| Level | Processor | Latency | Output Type |
|-------|-----------|---------|-------------|
| 1 | Deterministic factory | ~0.1ms | `VERIFIED_DETERMINISTIC` |
| 2 | Local LLM (7B → 32B) | ~200ms | `LOCAL_LLM_UNVERIFIED` |
| 3 | External LLM (API) | ~1000ms | `EXTERNAL_LLM_UNVERIFIED` |

Every response is explicitly marked with its generation mode. The AI component operates in **witness mode** — it may observe, cite, and summarize, but is architecturally prevented from generating recommendations or making decisions.

---

## Governance

- All outputs include machine-readable generation mode and verification status
- No medical advice, no efficacy claims, no treatment recommendations
- Corpus changes require explicit human authorization
- Every authorization is logged with user identity and timestamp
- AI component has read-only access to the knowledge core

---

## Data Sources

- **PubMed/MEDLINE** — Article metadata via NCBI E-utilities
- **FDA** — Drug labels, indications, boxed warnings via openFDA
- **FAERS** — Adverse event reports via FDA FAERS public dashboard
- **DrugAge** — Model organism lifespan data (Human Ageing Genomic Resources)
- **MeSH** — Medical Subject Headings for topic classification

This engine does not constitute medical advice.

---

## Status

- Evidence scoring engine: Production
- White space detection: Production
- Merkle verification: Production
- Compare engine: Production
- Secondary Signal Score (S3): Production
- Risk gate: Production
- Frontend (Next.js): Production, 8-language i18n

---

## License

Apache 2.0

---

**Organiq Sweden AB** — Stockholm, 2026

