export function toDiscordTimestamp(date: Date, style: "F" | "f" | "R" = "F"): string {
  return `<t:${Math.floor(date.getTime() / 1000)}:${style}>`;
}
