import { ASSISTANT_NOTICE, ORCHESTRATION_KEEPWARM, ORCHESTRATION_NOTICE, QUESTION_ANSWER } from "@claude-ui/protocol";

/** The marker a coordinator's or Assistant's daemon-sent message starts with (a worker notice, keep-warm or assistant notice), else undefined. */
export const noticeMarker = (text: string) => [ORCHESTRATION_NOTICE, ORCHESTRATION_KEEPWARM, QUESTION_ANSWER, ASSISTANT_NOTICE].find((m) => text.startsWith(m));
