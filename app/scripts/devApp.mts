export interface QuittingApp {
  readonly exitCode: number | null;
  readonly signalCode: string | null;
  readonly connected: boolean;
  once(event: 'exit', listener: () => void): unknown;
  disconnect(): void;
  kill(): boolean;
}

export async function quitApp(app: QuittingApp, killAfterMs = 5000) {
  if (app.exitCode !== null || app.signalCode !== null) {
    return;
  }
  const exited = new Promise<void>((resolve) => app.once('exit', resolve));
  if (app.connected) {
    app.disconnect();
  }
  const killing = setTimeout(() => app.kill(), killAfterMs);
  await exited;
  clearTimeout(killing);
}
