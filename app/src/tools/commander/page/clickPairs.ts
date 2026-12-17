export function clickPairs(): (
  key: string | undefined,
  count: number,
) => boolean {
  let unpaired: string | undefined;
  return (key, count) => {
    if (key === undefined) {
      unpaired = undefined;
      return false;
    }
    const paired = count >= 2 && unpaired === key;
    unpaired = paired ? undefined : key;
    return paired;
  };
}
