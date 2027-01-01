export type SupportQuestion = {
  /** Used by the bot. Never use the same one twice. */
  id: string;
  /** Shown in the menu, at most 100 characters. */
  question: string;
  answer: string;
};

// The questions in Automated Support, shown before a ticket is opened. At most 25.
export const supportQuestions: SupportQuestion[] = [
  {
    id: "join",
    question: "How do I join the game server?",
    answer: "Use `/erlc info` and press the join button."
  },
  {
    id: "session",
    question: "When is the next session?",
    answer: "Our sessions are posted in this channel: <#1538272045958439002>."
  },
  {
    id: "apply",
    question: "How do I apply for staff?",
    answer: "You can apply by going to this channel: <#1501263124081152111>."
  },
  {
    id: "verify",
    question: "How do I get verified?",
    answer: "You can verify by going to this channel: <#1517161386961014835>."
  },
  {
    id: "report",
    question: "How do I report a player or a staff member?",
    answer: "Open a ticket and tell us who it is about and what happened. We will help you in the ticket."
  },
  {
    id: "partnership",
    question: "How do I make a partnership?",
    answer: "Open a ticket and tell us about your server. We will help you in the ticket."
  }
];
