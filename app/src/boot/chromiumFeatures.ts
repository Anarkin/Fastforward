interface CommandLine {
  getSwitchValue(name: string): string;
  appendSwitch(name: string, value: string): void;
}

const disableFeatures = 'disable-features';
const bounceTrackingMitigations = 'DIPS';
const directCompositionVideoOverlays = 'DirectCompositionVideoOverlays';

export function turnOffUnusedFeatures(commandLine: CommandLine): void {
  const turnedOff = commandLine
    .getSwitchValue(disableFeatures)
    .split(',')
    .filter((feature) => feature !== '');
  commandLine.appendSwitch(
    disableFeatures,
    [
      ...new Set([
        ...turnedOff,
        directCompositionVideoOverlays,
        bounceTrackingMitigations,
      ]),
    ].join(','),
  );
}
