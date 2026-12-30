export interface BinVolume {
  readonly location: string;
  readonly items: number;
  readonly bytes: number | undefined;
}

export interface BinSummary {
  readonly items: number;
  readonly bytes: number | undefined;
  readonly volumes: readonly BinVolume[];
}
