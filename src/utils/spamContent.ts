import { spamCapsMinLetters, spamCapsShare, spamEmojiCount, spamLineCount } from "../config/staffManagement.js";

const customEmoji = /<a?:\w+:\d+>/g;
// Made from text, because TypeScript does not know the "v" flag for the target of this project.
const unicodeEmoji = new RegExp("\\p{RGI_Emoji}", "gv");
// Mentions, links and custom emojis are not written by hand, so their letters do not count.
const notWritten = /<[@#][!&]?\d+>|<a?:\w+:\d+>|<t:\d+(?::\w)?>|https?:\/\/\S+/gi;

function hasTooManyCaps(content: string): boolean {
  const letters = content.replace(notWritten, "").match(/\p{L}/gu) ?? [];
  const capitals = letters.filter((letter) => letter !== letter.toLowerCase()).length;

  return letters.length >= spamCapsMinLetters && capitals / letters.length >= spamCapsShare;
}

/** Returns the warning for a message that is spam by itself, or null when it is fine. */
export function findContentSpam(content: string): string | null {
  const emojis = (content.match(customEmoji)?.length ?? 0) + (content.replace(customEmoji, "").match(unicodeEmoji)?.length ?? 0);

  if (emojis >= spamEmojiCount) {
    return "please do not use so many emojis.";
  }

  if (content.split("\n").length >= spamLineCount) {
    return "please do not fill the chat with long messages.";
  }

  return hasTooManyCaps(content) ? "please do not write in all caps." : null;
}

/** Makes "HELLO  there" and "hello there" the same, to find repeated messages. */
export function normalizeMessage(content: string): string {
  return content.toLowerCase().replace(/\s+/g, " ").trim();
}
