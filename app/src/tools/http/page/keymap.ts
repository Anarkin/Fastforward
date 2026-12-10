import { findBindings } from '../../../lib/page/findKeys';
import { zoomBindings } from '../../../lib/page/zoomKeys';
import { bind } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';

export const httpGroups = ['Requests', 'Zooming', 'Searching'] as const;

export const httpKeymap = {
  send: bind(
    'Requests',
    strings.actions.sendHttpRequest,
    { 'Mod+Enter': true },
    { fields: true },
  ),
  sendUrl: bind(
    undefined,
    strings.actions.sendHttpRequest,
    { Enter: true },
    { fields: true },
  ),
  chooseFileField: bind(
    undefined,
    strings.http.table.chooseFile,
    { Enter: true, Space: true },
    { fields: true },
  ),
  cancel: bind(
    'Requests',
    strings.actions.cancelHttpRequest,
    { Escape: true },
    { fields: true },
  ),
  focusUrl: bind(
    'Requests',
    strings.actions.focusHttpUrl,
    { 'Mod+L': true },
    { fields: true },
  ),
  find: bind(
    'Searching',
    strings.actions.find,
    { 'Mod+F': true },
    { fields: true },
  ),
  match: findBindings.match,
  stopFinding: findBindings.stopFinding,
  ...zoomBindings,
};
