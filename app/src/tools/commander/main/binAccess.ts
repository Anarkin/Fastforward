import type { BinSummary } from '../shared/bin';

export interface BinEmptyResult {
  readonly remaining: BinSummary | undefined;
  readonly failedReason?: string;
}

export interface BinAccess {
  readonly query: () => Promise<BinSummary>;
  readonly empty: () => Promise<BinEmptyResult>;
}
