export function isNode(value: unknown): value is Node {
  return (
    typeof value === 'object' &&
    value !== null &&
    'nodeType' in value &&
    typeof value.nodeType === 'number'
  );
}

export function isElement(value: unknown): value is Element {
  return isNode(value) && value.nodeType === 1;
}
