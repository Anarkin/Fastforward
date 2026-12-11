import { bind } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';

export const captureGroups = ['Capturing'] as const;

export const captureKeymap = {
  startOrStop: bind('Capturing', strings.actions.startOrStopCapture, {
    'Ctrl+Í': true,
  }),
  selectArea: bind('Capturing', strings.actions.selectCaptureArea, {
    Drag: true,
  }),
  selectScreen: bind('Capturing', strings.actions.selectWholeScreen, {
    Click: true,
  }),
  copyImage: bind('Capturing', strings.actions.copyCaptureImage, {
    'Mod+C': true,
    C: true,
  }),
  openInPaint: bind('Capturing', strings.actions.openCaptureInPaint, {
    E: true,
  }),
  recordVideo: bind('Capturing', strings.actions.recordCaptureVideo, {
    V: true,
  }),
  cancel: bind('Capturing', strings.actions.cancelCapture, {
    Escape: true,
    RightClick: true,
  }),
};
