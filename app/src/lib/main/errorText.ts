import { messageOf } from '../shared/errors';
import { SentenceError, type Sentence } from '../shared/sentences';

export function gitErrorText(error: unknown): string {
  if (typeof error === 'object' && error !== null && 'stderr' in error) {
    const { stderr } = error;
    if (typeof stderr === 'string' && stderr.trim()) {
      return stderr
        .split('\n')
        .filter((line) => !line.startsWith('hint:'))
        .join('\n')
        .trim();
    }
  }
  return messageOf(error);
}

export function gitErrorSentence(error: unknown): Sentence {
  return error instanceof SentenceError ? error.sentence : gitErrorText(error);
}
