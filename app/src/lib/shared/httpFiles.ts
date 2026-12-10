export function isHttpFile(name: string): boolean {
  return /\.(?:http|rest)$/i.test(name);
}
