import { ORCHESTRATION_KEEPWARM, ORCHESTRATION_NOTICE, QUESTION_ANSWER } from "@claude-ui/protocol";

/** The marker a coordinator's daemon-sent message starts with (a worker notice or a keep-warm message), else undefined. */
export const noticeMarker = (text: string) => [ORCHESTRATION_NOTICE, ORCHESTRATION_KEEPWARM, QUESTION_ANSWER].find((m) => text.startsWith(m));
