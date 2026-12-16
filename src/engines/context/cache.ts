import type { AssetAnalysis } from "../../contracts/analysis";

const MAX_ENTRIES = 12;
const TTL_MS = 15 * 60 * 1000;

interface CacheEntry {
  analysis: AssetAnalysis;
  expiresAt: number;
}

export class AnalysisCache {
  private entries = new Map<string, CacheEntry>();

  get(
    key: string,
    assetId: string
  ): AssetAnalysis | undefined {
    const entry = this.entries.get(key);

    if (!entry) return undefined;

    if (Date.now() >= entry.expiresAt) {
      this.entries.delete(key);
      return undefined;
    }

    // Update least-recently-used ordering.
    this.entries.delete(key);
    this.entries.set(key, entry);

    // Rebind the analysis to the current asset ID.
    return structuredClone({
      ...entry.analysis,
      assetId,
    });
  }

  set(
    key: string,
    analysis: AssetAnalysis
  ): void {
    this.entries.delete(key);

    this.entries.set(key, {
      analysis: structuredClone(analysis),
      expiresAt: Date.now() + TTL_MS,
    });

    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next().value;

      if (oldest === undefined) break;

      this.entries.delete(oldest);
    }
  }

  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}

export const analysisCache = new AnalysisCache();