export function inTurnOf<T>(
  turns: Map<string, Promise<unknown>>,
  tab: string,
  work: () => Promise<T>,
): Promise<T> {
  const before = turns.get(tab) ?? Promise.resolve();
  const turn = before.then(work);
  const ended = turn.catch(() => undefined);
  turns.set(tab, ended);
  void ended.then(() => {
    if (turns.get(tab) === ended) {
      turns.delete(tab);
    }
  });
  return turn;
}
