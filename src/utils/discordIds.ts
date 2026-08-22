export function parseDiscordIds(input: string, limit = 10): string[] {
  const ids = input.match(/\d{17,20}/g) ?? [];
  return [...new Set(ids)].slice(0, limit);
}
