// The Discuss button of a reply's action row (docs/spec.md "Discussion mode"). Kept apart from the panel: the panel and the rest of the Discussion UI load lazily.
import { MessageSquareDotIcon, MessagesSquareIcon } from "lucide-react";
import { MessageAction } from "@/components/ai-elements/message";
import { RING } from "./ring.ts";
import { useT } from "./i18n-react.ts";

/** The Discuss button of a reply's action row. With a Discussion on this reply it only goes to the panel (End and Cancel are in the banner and the panel). */
export function DiscussButton({ partId, points, onStart, onGo }: { partId: string; points: number; onStart: () => void; onGo: () => void }) {
  const tr = useT();
  const text = points ? tr("app.discussion.goPanel") : tr("app.discussion.discuss");
  return (
    <MessageAction data-discuss-button={partId} className={`max-md:size-11 max-md:ml-1 ${RING}`} title={text} label={text} onClick={points ? onGo : onStart}>
      {points ? <MessageSquareDotIcon className="text-foreground" /> : <MessagesSquareIcon />}
    </MessageAction>
  );
}
