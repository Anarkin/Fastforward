export interface HttpSettings {
  readonly followRedirects: boolean;
  readonly verifyTls: boolean;
  readonly timeoutSeconds: number;
}

export const timeoutSecondsBounds = [0, 600] as const;
