import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { turnOffUnusedFeatures } from '../../../boot/chromiumFeatures';

const commandLineWith = (disabled: string) => {
  const switches = new Map([['disable-features', disabled]]);
  return {
    switches,
    getSwitchValue: (name: string) => switches.get(name) ?? '',
    appendSwitch: (name: string, value: string) => {
      switches.set(name, value);
    },
  };
};

suite('Features of Chromium', () => {
  test('turns off bounce tracking mitigations, whose database Chromium makes at background priority on macOS, which quitting waits on, for seconds while another program writes to the disk, and DirectComposition hardware video overlays, which prevent screenshot tools from reading video frames', () => {
    const commandLine = commandLineWith('');
    turnOffUnusedFeatures(commandLine);
    assert.strictEqual(
      commandLine.switches.get('disable-features'),
      'DirectCompositionVideoOverlays,DIPS',
    );
  });

  test('keeps the features turned off on the command line, as the last switch of a name is the one Chromium reads, leaving DIPS last when it was not already earlier in the list', () => {
    const fromPlaywright = commandLineWith('CalculateNativeWinOcclusion');
    turnOffUnusedFeatures(fromPlaywright);
    assert.strictEqual(
      fromPlaywright.switches.get('disable-features'),
      'CalculateNativeWinOcclusion,DirectCompositionVideoOverlays,DIPS',
    );

    const alreadyHasDips = commandLineWith('CalculateNativeWinOcclusion,DIPS');
    turnOffUnusedFeatures(alreadyHasDips);
    assert.strictEqual(
      alreadyHasDips.switches.get('disable-features'),
      'CalculateNativeWinOcclusion,DIPS,DirectCompositionVideoOverlays',
    );
  });
});
