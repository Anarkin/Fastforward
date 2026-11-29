export function lengthIn(element: Element, value: string): number {
  const measure = element.ownerDocument.createElement('span');
  measure.style.position = 'absolute';
  measure.style.width = value;
  element.append(measure);
  const width = measure.getBoundingClientRect().width;
  measure.remove();
  return width;
}
