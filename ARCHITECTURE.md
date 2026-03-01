# Architecture

## System Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                        Query Interface                          │
│                     (REST API / Next.js)                        │
└──────────────────────────┬──────────────────────────────────────┘
                           │
                           ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Trinity Pipeline (50)                         │
│                                                                 │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────────────┐  │
│  │   Level 1    │  │   Level 2    │  │      Level 3         │  │
│  │ Deterministic│→ │  Local LLM   │→ │    External LLM      │  │
│  │   Factory    │  │  (7B→32B)    │  │      (API)           │  │
│  │   ~0.1ms     │  │  ~200ms      │  │     ~1000ms          │  │
│  └──────────────┘  └──────────────┘  └──────────────────────┘  │
└──────────────────────────┬──────────────────────────────────────┘
                           │
              ┌────────────┼────────────┐
              ▼            ▼            ▼
     ┌──────────────┐ ┌────────┐ ┌──────────┐
     │Signal Cache  │ │ Corpus │ │  Proofs  │
     │(precomputed) │ │(versioned)│ │(Merkle)│
     └──────────────┘ └────────┘ └──────────┘
              │            │            │
              ▼            ▼            ▼
     ┌─────────────────────────────────────────┐
     │          Risk Gate (Witness Layer)       │
     │     PASS │ SANITIZE │ BLOCK             │
     └─────────────────────┬───────────────────┘
                           │
                           ▼
     ┌─────────────────────────────────────────┐
     │              Response                    │
     │  result + query_hash + result_hash       │
     │  + corpus_version + merkle_root          │
     │  + generation_mode + verification_status │
     └─────────────────────────────────────────┘
```

## Signal Cache Layers

At startup, the engine precomputes and caches signal data for all substances in the corpus. This eliminates runtime disk I/O for the hot path.

```
Startup sequence:

1. Load corpus version (latest versioned directory)
2. Load signal files:
   ├── velocity.json         →  cache.signals.velocity
   ├── pub_types.json        →  cache.signals.pub_types
   ├── regulatory.json       →  cache.signals.regulatory
   ├── drugage.json          →  cache.signals.drugage
   └── domain_velocity.json  →  cache.signals.domain_velocity
3. For each substance:
   ├── Extract study stats   →  cache.studyStats[id]
   ├── Compute score         →  cache.scores[id]
   ├── Compute S3            →  cache.s3[id]
   └── Compute domain relevance per domain →  cache.domainRelevance[id]
4. Load Merkle proof         →  cache.proofData
5. Load substance index      →  cache.substanceIndex
```

Query execution against cached data requires zero disk reads.

## Evidence Score Computation

```
Input: Study statistics for substance S
  total_studies, rct_count, meta_count, human_count,
  safety_mentions, retraction_mentions,
  distinct_first_authors, distinct_affiliations,
  year_min, year_max

Computation:
  vol       = log_normalize(total)                     # configurable saturation curve
  human     = clamp(human_ratio, 0, 1)
  rct       = clamp(rct_ratio, 0, 1)
  synthesis = clamp(meta_ratio / SYNTH_SAT, 0, 1)     # configurable saturation point
  repro     = α × diversity(authors) + β × diversity(affiliations)
  recency   = γ × span_01 + δ × recent_01
  safety_p  = clamp(safety_density / SAFETY_SAT, 0, 1)
  quality_p = clamp(retraction_density / QUALITY_SAT, 0, 1)

  positive  = Σ(w_i × dimension_i)
  penalty   = Σ(w_j × penalty_j)
  score     = clamp((positive - penalty) / max_positive, 0, 1) × 100

Output: score (0–100, one decimal), component breakdown

Determinism guarantee:
  Fixed weights + fixed corpus version → identical score → identical hash
```

Specific weights, saturation parameters, and mixing coefficients (α, β, γ, δ) are
configurable per deployment. Reference values are provided in `src/scoring.js`;
production configurations differ.

## White Space Detection

Five pattern detectors, each with versioned thresholds:

```
For each substance in corpus:

  PRECLINICAL_GAP:
    drugage_best_avg_pct ≥ PRECLINICAL_MIN_PCT
    AND human_ratio < PRECLINICAL_MAX_HUMAN
    AND rct_ratio < PRECLINICAL_MAX_RCT
    AND total_studies ≥ PRECLINICAL_MIN_STUDIES

  DOMAIN_SPILLOVER:
    has_fda_data = true
    AND divergent_domains ≥ SPILLOVER_MIN_DOMAINS (relevance ≥ SPILLOVER_MIN_REL)
    AND recent_ratio ≥ SPILLOVER_MIN_RECENT in divergent domains

  ACCELERATING_NEGLECT:
    velocity_acceleration ≥ NEGLECT_MIN_ACCEL
    AND velocity_12m ≥ NEGLECT_MIN_VELOCITY
    AND acceleration_ratio ≥ NEGLECT_MIN_RATIO

  SAFETY_CLEARED:
    has_fda_data = true
    AND no_boxed_warning
    AND faers_serious_ratio < SAFETY_MAX_SERIOUS
    AND faers_total < SAFETY_MAX_TOTAL
    AND divergent_domains ≥ SAFETY_MIN_DOMAINS

  MULTI_SPECIES:
    drugage_organism_count ≥ SPECIES_MIN_COUNT
    AND sig_positive_species ≥ SPECIES_MIN_POSITIVE

  DOMAIN_PRECLINICAL_GAP:
    domain_articles ≥ DOMAIN_GAP_MIN_ARTICLES
    AND domain_human_ratio < DOMAIN_GAP_MAX_HUMAN
    AND domain_relevance ≥ DOMAIN_GAP_MIN_REL
    AND total_studies ≥ DOMAIN_GAP_MIN_TOTAL
    AND global_human_ratio ≥ DOMAIN_GAP_MIN_GLOBAL_HUMAN

  Each matched pattern produces a gap_score.
  Rarity dampener applied for well-studied substances.
```

All threshold constants are configurable per deployment. Reference values are
provided in `src/whitespace.js`; production configurations differ.

## Merkle Tree

```
Corpus: N articles across M substances

Leaf construction:
  For each article:
    leaf = SHA-256(canonical_json({
      content_hash: article.content_hash,
      substance: article.substance_id,
      pmid: article.pmid
    }))

Tree construction:
  1. Sort all leaves lexicographically
  2. Build binary tree bottom-up
  3. Odd leaf → duplicate (standard padding)
  4. Root hash = corpus integrity proof

Per-substance proofs:
  For each substance:
    proof_path = [sibling hashes from substance leaf to root]

Verification:
  Given (leaf, proof_path, root_hash):
    Recompute root from leaf + path
    Compare against stored root_hash
```

## Query Flow

```
1. Receive query (domain, filters, parameters)

2. Route through Trinity Pipeline:
   Level 1: Check if query matches deterministic pattern
     → Discovery scan: iterate cached substances, apply filters, compute scores
     → Compare: load two substance profiles, compute overlap
     → White space: run pattern detectors against cache
   Level 2: If no deterministic match → local LLM with corpus context
   Level 3: If local insufficient → external LLM with corpus context

3. Compute verification:
   query_hash  = SHA-256(JSON.stringify({ domain, filters, version }))
   result_hash = SHA-256(JSON.stringify(results.map(r => ({ s: r.substance, e: r.score }))))

4. Pass through Risk Gate:
   Scan output for actionable language patterns
   Mode: PASS | SANITIZE | BLOCK

5. Return response with full metadata envelope
```

## Domain Classification

25+ research domains, each defined by explicit term clusters (no embeddings):

```
Domain relevance for substance S in domain D:
  matches = count of articles where any D.term appears in (title + abstract + mesh_terms)
  relevance = matches / total_articles

Research breadth index (Shannon entropy):
  H = -Σ(p_i × log2(p_i)) for each domain with relevance > 0
  breadth = H / log2(domain_count)    # 0 = hyper-specialized, 1 = maximally broad
```

## File Structure

```
apps/
  api/
    ├── query-server.js          # Express server, startup cache, routing
    ├── discovery-engine.js      # Evidence scoring, domain classification, S3
    ├── white-space-engine.js    # Gap detection patterns
    ├── compare-engine.js        # Side-by-side substance comparison
    ├── risk-gate.js             # Witness layer governance enforcement
    └── routes/                  # API route handlers
  web/
    ├── components/              # Next.js UI (6 panels, i18n)
    └── i18n/                    # 8 languages

scripts/
    ├── build-corpus.js          # Corpus assembly from PubMed ingest
    ├── rebuild-merkle.js        # Merkle tree construction
    ├── compute-signals.js       # Signal layer precomputation
    └── ...                      # Additional ingest/processing scripts

data/
    ├── corpus/{version}/        # Immutable versioned article objects
    ├── proofs/                  # Merkle proofs per version
    └── signals/                 # Precomputed signal files
```

## Patent References

- **EVE-PAT-2026-001** (PRV Sweden) — Witness-mode AI architecture, Trinity pipeline, deterministic factories, cryptographic verification
- **ELEKTO-X (SE 2530545-9)** (PRV Sweden) — Vault layer, tokenized reserves, WORM logging, snapshot/resync (related work by same inventor, different domain)
