import { labelTip } from '../../../lib/page/tips';
import type { DiffLayout } from '../shared/protocol';
import { strings } from '../../../lib/shared/strings';
import { Toolbar } from '../../../lib/page/toolbar';
import { Chips } from '../../../lib/page/chips';
import { bullet } from '../../../lib/page/chipTexts';

export function DiffToggles({
  language,
  entire,
  ignoreWhitespace,
  layout,
  wordWrap,
  showWhitespace,
  onEntire,
  onIgnoreWhitespace,
  onLayout,
  onWordWrap,
  onShowWhitespace,
}: {
  readonly language: React.ReactNode;
  readonly entire: boolean;
  readonly ignoreWhitespace: boolean;
  readonly layout: DiffLayout;
  readonly wordWrap: boolean;
  readonly showWhitespace: boolean;
  readonly onEntire: (entire: boolean) => void;
  readonly onIgnoreWhitespace: (ignore: boolean) => void;
  readonly onLayout: (layout: DiffLayout) => void;
  readonly onWordWrap: (wrap: boolean) => void;
  readonly onShowWhitespace: (show: boolean) => void;
}) {
  return (
    <Toolbar className="diff-options">
      <button
        className={`nav-button toggle worded ${entire ? 'active' : ''}`}
        {...labelTip(strings.diff.showEntireFile)}
        aria-pressed={entire}
        onClick={() => onEntire(!entire)}
      >
        {strings.diff.entireFace}
      </button>
      {language}
      <button
        className={`nav-button toggle worded ${showWhitespace ? 'active' : ''}`}
        {...labelTip(strings.common.showWhitespace)}
        aria-pressed={showWhitespace}
        onClick={() => onShowWhitespace(!showWhitespace)}
      >
        {strings.common.whitespaceFace}
      </button>
      <button
        className={`nav-button toggle worded ${ignoreWhitespace ? '' : 'active'}`}
        {...labelTip(strings.diff.showWhitespaceChanges)}
        aria-pressed={!ignoreWhitespace}
        onClick={() => onIgnoreWhitespace(!ignoreWhitespace)}
      >
        {strings.diff.whitespaceChangesFace}
      </button>
      <button
        className={`nav-button toggle worded ${wordWrap ? 'active' : ''}`}
        {...labelTip(strings.common.wrap)}
        aria-pressed={wordWrap}
        onClick={() => onWordWrap(!wordWrap)}
      >
        {strings.common.wrapFace}
      </button>
      <Chips chips={[bullet]} />
      <Toolbar role="group" aria-label={strings.diff.layout}>
        <button
          className={`nav-button toggle worded ${layout === 'inline' ? 'active' : ''}`}
          {...labelTip(strings.diff.inline)}
          aria-pressed={layout === 'inline'}
          onClick={() => onLayout('inline')}
        >
          {strings.diff.inline}
        </button>
        <button
          className={`nav-button toggle worded ${layout === 'sideBySide' ? 'active' : ''}`}
          {...labelTip(strings.diff.sideBySide)}
          aria-pressed={layout === 'sideBySide'}
          onClick={() => onLayout('sideBySide')}
        >
          {strings.diff.sideBySideFace}
        </button>
      </Toolbar>
    </Toolbar>
  );
}
