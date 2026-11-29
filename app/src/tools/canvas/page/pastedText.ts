export const pastedText = (text: string, oneLine: boolean): string =>
  oneLine ? text.replaceAll(/[\r\n]+/g, ' ') : text.replaceAll(/\r\n?/g, '\n');
