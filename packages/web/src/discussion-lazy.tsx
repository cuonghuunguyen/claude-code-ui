// The Discussion UI loads on first use (GH-775 size budget): these wrappers import it lazily; the reply stays as it is until the chunk is there.
import { lazy, Suspense, type ComponentProps } from "react";

const Panel = lazy(() => import("./discussion-panel.tsx").then((m) => ({ default: m.DiscussionPanel })));
const Banner = lazy(() => import("./discussion-panel.tsx").then((m) => ({ default: m.DiscussionBanner })));
const Banners = lazy(() => import("./discussion-panel.tsx").then((m) => ({ default: m.DiscussionBanners })));
const Row = lazy(() => import("./discussion-panel.tsx").then((m) => ({ default: m.DiscussionRow })));
const OutRow = lazy(() => import("./discussion-panel.tsx").then((m) => ({ default: m.OutcomeRow })));
const Draft = lazy(() => import("./discussion-panel.tsx").then((m) => ({ default: m.DraftPointBody })));
const Footer = lazy(() => import("./discussion-panel.tsx").then((m) => ({ default: m.PointFooter })));
const Switch = lazy(() => import("./discussion-panel.tsx").then((m) => ({ default: m.SwitchDiscussionDialog })));
const Anchor = lazy(() => import("./point-anchor.tsx").then((m) => ({ default: m.PointAnchor })));
const Selection = lazy(() => import("./point-anchor.tsx").then((m) => ({ default: m.DiscussSelection })));

export const DiscussionPanel = (p: ComponentProps<typeof Panel>) => <Suspense fallback={null}><Panel {...p} /></Suspense>;
export const DiscussionBanner = (p: ComponentProps<typeof Banner>) => <Suspense fallback={null}><Banner {...p} /></Suspense>;
export const DiscussionBanners = (p: ComponentProps<typeof Banners>) => <Suspense fallback={null}><Banners {...p} /></Suspense>;
export const DiscussionRow = (p: ComponentProps<typeof Row>) => <Suspense fallback={null}><Row {...p} /></Suspense>;
export const OutcomeRow = (p: ComponentProps<typeof OutRow>) => <Suspense fallback={null}><OutRow {...p} /></Suspense>;
export const DraftPointBody = (p: ComponentProps<typeof Draft>) => <Suspense fallback={null}><Draft {...p} /></Suspense>;
export const PointFooter = (p: ComponentProps<typeof Footer>) => <Suspense fallback={null}><Footer {...p} /></Suspense>;
export const SwitchDiscussionDialog = (p: ComponentProps<typeof Switch>) => <Suspense fallback={null}><Switch {...p} /></Suspense>;
/** The reply shows at once; the highlights and the selection button come with the chunk. */
export const PointAnchor = (p: ComponentProps<typeof Anchor>) => <Suspense fallback={p.children}><Anchor {...p} /></Suspense>;
export const DiscussSelection = (p: ComponentProps<typeof Selection>) => <Suspense fallback={null}><Selection {...p} /></Suspense>;
