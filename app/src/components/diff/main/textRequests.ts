import type { TextRequest } from '../shared/protocol';

export function uniqueTexts(requests: readonly TextRequest[]): TextRequest[] {
  return [
    ...new Map(
      requests.map((request) => [`${request.side}\0${request.path}`, request]),
    ).values(),
  ];
}
