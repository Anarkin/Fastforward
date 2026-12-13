import type { HttpUiViewPatch } from './state';
import type { HttpUiView } from './tabView';

export const freshResponseView = ({
  responseMode,
}: HttpUiView): HttpUiViewPatch => ({
  headersScroll: undefined,
  imageScroll: undefined,
  imageScale: undefined,
  responseSideways: undefined,
  responsePlace: 0,
  responseMode: responseMode === 'hex' ? 'hex' : undefined,
  responseEncoding: undefined,
  responseLanguage: undefined,
});

export function mergeUiView(
  base: HttpUiView,
  change: HttpUiViewPatch,
): HttpUiView {
  const focus = 'focus' in change ? change.focus : base.focus;
  const leftScroll =
    'leftScroll' in change ? change.leftScroll : base.leftScroll;
  const headersScroll =
    'headersScroll' in change ? change.headersScroll : base.headersScroll;
  const imageScroll =
    'imageScroll' in change ? change.imageScroll : base.imageScroll;
  const imageScale =
    'imageScale' in change ? change.imageScale : base.imageScale;
  const responseSideways =
    'responseSideways' in change
      ? change.responseSideways
      : base.responseSideways;
  const responseMode =
    'responseMode' in change ? change.responseMode : base.responseMode;
  const responseEncoding =
    'responseEncoding' in change
      ? change.responseEncoding
      : base.responseEncoding;
  const responseLanguage =
    'responseLanguage' in change
      ? change.responseLanguage
      : base.responseLanguage;
  return {
    leftSection: change.leftSection ?? base.leftSection,
    rightSection: change.rightSection ?? base.rightSection,
    leftShare: change.leftShare ?? base.leftShare,
    ...(focus !== undefined && { focus }),
    ...(leftScroll !== undefined && { leftScroll }),
    ...(headersScroll !== undefined && { headersScroll }),
    ...(imageScroll !== undefined && { imageScroll }),
    ...(imageScale !== undefined && { imageScale }),
    ...(responseSideways !== undefined && { responseSideways }),
    ...(responseMode !== undefined && { responseMode }),
    ...(responseEncoding !== undefined && { responseEncoding }),
    ...(responseLanguage !== undefined && { responseLanguage }),
    responsePlace: change.responsePlace ?? base.responsePlace,
    responseFinding: change.responseFinding ?? base.responseFinding,
    responseQuery: change.responseQuery ?? base.responseQuery,
    responseOptions: change.responseOptions ?? base.responseOptions,
    responseCurrent: change.responseCurrent ?? base.responseCurrent,
    bodyFinding: change.bodyFinding ?? base.bodyFinding,
    bodyReplacing: change.bodyReplacing ?? base.bodyReplacing,
    bodyQuery: change.bodyQuery ?? base.bodyQuery,
    bodyOptions: change.bodyOptions ?? base.bodyOptions,
    bodyReplacement: change.bodyReplacement ?? base.bodyReplacement,
  };
}
