export interface Store {
  get(key: string): unknown;
  update(key: string, value: unknown): Promise<void>;
}
