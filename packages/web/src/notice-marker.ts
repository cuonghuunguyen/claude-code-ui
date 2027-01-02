import { ASSISTANT_NOTICE, ORCHESTRATION_KEEPWARM, ORCHESTRATION_NOTICE, PEER_LINK, PEER_MESSAGE, QUESTION_ANSWER } from "@claude-ui/protocol";

/** The marker a coordinator's or Assistant's daemon-sent message starts with (a worker notice, keep-warm or assistant notice), else undefined. */
export const noticeMarker = (text: string) => [ORCHESTRATION_NOTICE, ORCHESTRATION_KEEPWARM, QUESTION_ANSWER, ASSISTANT_NOTICE].find((m) => text.startsWith(m));

/** A Peer message or Peer link line: from a worker or the daemon, not a prompt of the user. */
export const peerText = (text: string) => text.startsWith(PEER_MESSAGE) || text.startsWith(PEER_LINK);
