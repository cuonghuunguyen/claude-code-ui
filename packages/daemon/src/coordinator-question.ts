import { QUESTION_ANSWER, type Question } from "@claude-ui/protocol";

/** The tool result of a coordinator's own AskUserQuestion: the card stays open for the user, the answer arrives later as a prompt. */
export const DETACHED_RESULT = `Not answered yet: the question was sent to the user. The answer arrives later as a new message starting with ${QUESTION_ANSWER}. Do not wait for it or guess it: continue only work that does not depend on it, else end your turn.`;

/** The prompt that delivers the user's answer (or dismissal) of a detached question; `answers`: question text -> answer, none = dismissed. */
export function answerPrompt(questions: Question[], answers?: Record<string, string>): string {
  if (!answers || !Object.keys(answers).length) return `${QUESTION_ANSWER} The user dismissed your question without an answer: ${questions.map((q) => `"${q.question}"`).join(", ")}.`;
  return `${QUESTION_ANSWER} The user answered your question: ${questions.map((q) => `"${q.question}"="${answers[q.question] ?? "(no answer)"}"`).join(", ")}.`;
}
