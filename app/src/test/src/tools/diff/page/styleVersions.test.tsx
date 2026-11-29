import { suite, test } from 'vitest';
import { rendered } from '../../../../helpers/markup';
import { looks } from '../../../shell/page/stylesheetFixtures';

suite('Compared versions', () => {
  test('puts the versions of an inline diff after the last Chip of its bar, in its flow rather than centered over it, so they never cover what the bar says', () => {
    looks(rendered(<div className="compare-versions" />), {
      position: 'static',
      order: '1',
      flex: 'none',
      gap: 'var(--bar-space)',
    });
  });
});
